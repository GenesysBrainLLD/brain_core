// The copies' place, as the installation names it: a bucket of any store that speaks S3's protocol, or a folder the host mounts (another
// disk, a NAS), for an installation in house with no object storage. Both hold the same objects by the same names under the place's
// prefix, each put whole or not at all: a folder's is written beside its name, flushed, then moved to it.

import { createReadStream, createWriteStream, type WriteStream } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { dirname, join, relative } from 'node:path';
import { sourceOf } from './age.ts';
import { Store, type Bucket } from './s3.ts';

export type Held = { readonly name: string; readonly bytes: number; readonly modifiedAt: string };

export interface Place {
    /** Where it is, for a line: the bucket's name or the folder's path, never a credential. */
    readonly where: string;
    put(name: string, bytes: Buffer): Promise<void>;
    putStream(name: string, source: AsyncIterable<Buffer>): Promise<number>;
    get(name: string): Promise<AsyncIterable<Buffer> | null>;
    has(name: string): Promise<boolean>;
    list(prefix: string): Promise<Held[]>;
    remove(name: string): Promise<void>;
    close(): void;
}

/** A bucket's place: each name the object's key under the prefix. */
export function bucketPlace(bucket: Bucket, prefix: string): Place {
    const store = new Store(bucket);
    const key = (name: string): string => `${prefix}${name}`;
    return {
        where: `s3://${bucket.bucket}/${prefix}`,
        put: (name, bytes) => store.put(key(name), bytes),
        putStream: (name, source) => store.putStream(key(name), source),
        get: (name) => store.get(key(name)),
        has: (name) => store.has(key(name)),
        list: async (start) => (await store.list(key(start))).map((o) => ({ name: o.key.slice(prefix.length), bytes: o.size, modifiedAt: o.modifiedAt })),
        remove: (name) => store.remove(key(name)),
        close: () => store.close(),
    };
}

const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT';

/** Bytes written to a file beside `path`, flushed, then moved to it, its folder flushed after: a reader finds the whole file or none. */
async function writeWhole(path: string, source: AsyncIterable<Buffer>): Promise<number> {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const beside = `${path}.${randomBytes(6).toString('hex')}.part`;
    let total = 0;
    const out: WriteStream = createWriteStream(beside, { mode: 0o600 });
    // Its close, which comes once its open has ended, whether the open made the file or failed.
    const closed = new Promise<void>((resolve) => { out.once('close', () => resolve()); });
    // The file's own error, a folder shut or a disk full, is the copy's failure: never an error no one listens to, which ends the process.
    let failed: unknown = null;
    out.on('error', (error) => { failed ??= error; });
    try {
        for await (const piece of source) {
            if (failed !== null) break;
            total += piece.length;
            if (!out.write(piece)) await once(out, 'drain');
        }
        if (failed === null) await new Promise<void>((resolve, reject) => out.end((error?: Error | null) => (error ? reject(error) : resolve())));
        if (failed !== null) throw failed;
        const file = await open(beside, 'r');
        await file.sync().finally(() => file.close());
        await rename(beside, path);
        const folder = await open(dirname(path), 'r');
        await folder.sync().finally(() => folder.close());
        return total;
    } catch (error) {
        // The failure is the first error, the source's or the file's, taken before the stream is destroyed: a write it cuts short errs too.
        const why = failed ?? error;
        // Its part removed once the file is closed: an open still under way when the source failed would make the file after its removal.
        out.destroy();
        await closed;
        await rm(beside, { force: true });
        throw why;
    }
}

/** A mounted folder's place: each name a file's path under the folder and the prefix. */
export function folderPlace(root: string, prefix: string): Place {
    const path = (name: string): string => join(root, prefix, name);
    const walk = async (folder: string): Promise<string[]> => {
        let entries;
        try {
            entries = await readdir(folder, { withFileTypes: true });
        } catch (error) {
            if (missing(error)) return [];
            throw error;
        }
        const found = await Promise.all(entries.map((e) => (e.isDirectory() ? walk(join(folder, e.name)) : Promise.resolve(e.name.endsWith('.part') ? [] : [join(folder, e.name)]))));
        return found.flat();
    };
    return {
        where: join(root, prefix),
        put: async (name, bytes) => { await writeWhole(path(name), sourceOf(bytes)); },
        putStream: (name, source) => writeWhole(path(name), source),
        get: async (name) => {
            try {
                await stat(path(name));
            } catch (error) {
                if (missing(error)) return null;
                throw error;
            }
            return createReadStream(path(name));
        },
        has: async (name) => stat(path(name)).then(() => true, (error: unknown) => (missing(error) ? false : Promise.reject(error))),
        list: async (start) => {
            const base = join(root, prefix);
            const files = await walk(dirname(join(base, `${start}x`)));
            const held = await Promise.all(files.map(async (file) => ({ file, info: await stat(file) })));
            return held.map(({ file, info }) => ({ name: relative(base, file), bytes: info.size, modifiedAt: info.mtime.toISOString() }))
                .filter((h) => h.name.startsWith(start)).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        },
        remove: (name) => rm(path(name), { force: true }),
        close: () => undefined,
    };
}
