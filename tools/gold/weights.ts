// A model's weights, fetched at the revision its manifest pins, never a branch, each file checked against the size and the sha256 the
// manifest gives before a runtime is started on it, one a cache restored as much as one just fetched: the NER's for the CI job, the judge's
// on a developer's machine. A runtime checks them again as it loads them; this check is the fetch's own, so that a wrong file is named
// before minutes go into starting on it. The cache's key is the weights' alone, so that nothing else of the manifest changed fetches them
// again. The Hub limits the rate of anonymous downloads, which a runner's shared address meets: its 429 and its servers' errors are tried
// again after the wait the answer names, else a doubling one, each said in the log with the answer's rate-limit headers.
//
// usage: weights.ts key                        -- the NER's weights' cache key, and `key=` to GITHUB_OUTPUT
//        weights.ts fetch <dir> [<manifest>]   -- each file in <dir>/<path>, kept when it is right, fetched when it is not; the
//                                                 manifest a path of the repository's, services/masker/ner-runtime/model.json unless named

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { invokedAsScript } from '../script.ts';

export const MANIFEST = 'services/masker/ner-runtime/model.json';

/** Where the weights are fetched from: the Hub, by model and revision. */
export const HUB = 'https://huggingface.co';

export type WeightsFile = { readonly path: string; readonly sha256: string; readonly bytes: number };
/** The weights a manifest pins, and the manifest's path, which every refusal of them names. */
export type Weights = { readonly model: string; readonly revision: string; readonly files: readonly WeightsFile[]; readonly manifest: string };

const SHA256 = /^[0-9a-f]{64}$/;
const REVISION = /^[0-9a-f]{40}$/;

/** The weights the manifest at `manifest` pins, its text `text`: its model, its revision (a commit, never a branch), and each file's size and sha256. */
export function readWeights(text: string, manifest: string): Weights {
    const m = JSON.parse(text) as { model?: unknown; revision?: unknown; files?: unknown };
    if (typeof m.model !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(m.model)) throw new Error(`${manifest}: no model`);
    if (typeof m.revision !== 'string' || !REVISION.test(m.revision)) throw new Error(`${manifest}: the revision is no commit`);
    if (!Array.isArray(m.files) || m.files.length === 0) throw new Error(`${manifest}: no file`);
    const files = m.files.map((f: { path?: unknown; sha256?: unknown; bytes?: unknown }) => {
        if (typeof f.path !== 'string' || f.path === '' || f.path.split('/').some((p) => p === '' || p === '.' || p === '..')) {
            throw new Error(`${manifest}: a file's path is not a relative one: ${JSON.stringify(f.path)}`);
        }
        if (typeof f.sha256 !== 'string' || !SHA256.test(f.sha256)) throw new Error(`${manifest}: ${f.path} has no sha256`);
        if (typeof f.bytes !== 'number' || !Number.isSafeInteger(f.bytes) || f.bytes < 0) throw new Error(`${manifest}: ${f.path} has no size`);
        return { path: f.path, sha256: f.sha256, bytes: f.bytes };
    });
    return { model: m.model, revision: m.revision, files, manifest };
}

/** The cache's key: the revision and the digest of every file's path, size and sha256, in the manifest's order. */
export function cacheKey(w: Weights): string {
    const digest = createHash('sha256').update(w.files.map((f) => `${f.path}\0${f.bytes}\0${f.sha256}\n`).join('')).digest('hex');
    return `ner-weights-${w.revision}-${digest.slice(0, 16)}`;
}

async function sha256Of(file: string): Promise<string> {
    const hash = createHash('sha256');
    await pipeline(createReadStream(file), hash);
    return hash.digest('hex');
}

/** Whether `file` is the one the manifest names: its size, then its sha256. */
async function holds(file: string, f: WeightsFile): Promise<boolean> {
    return existsSync(file) && statSync(file).size === f.bytes && (await sha256Of(file)) === f.sha256;
}

/** The answers worth another attempt: the Hub's rate limit, and its servers' errors. */
const RETRIED = new Set([429, 500, 502, 503, 504]);

/** How many times a file is asked for at most. */
export const ATTEMPTS = 8;

/** The wait before the attempt after attempt `n` (from 1): Retry-After when it names seconds, else 5 s doubling; at most 120 s. */
export function backoff(n: number, retryAfter: string | null): number {
    const named = retryAfter !== null && /^\s*\d+\s*$/.test(retryAfter) ? Number(retryAfter) : null;
    return Math.min(named ?? 5 * 2 ** (n - 1), 120) * 1000;
}

/** What a fetch of the weights is handed: the Hub, the fetch, how to wait, where to say it; the suite hands its own. */
export type Fetching = {
    readonly hub?: string;
    readonly fetchImpl?: typeof fetch;
    readonly wait?: (ms: number) => Promise<void>;
    readonly log?: (line: string) => void;
};

const RATE_HEADERS = ['retry-after', 'ratelimit', 'ratelimit-policy', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset'];

/** The answer to `url`, asked again on a 429 or a server's error as the header says; the last answer, or the last error. */
async function fetchRetried(url: string, fetchImpl: typeof fetch, wait: (ms: number) => Promise<void>, log: (line: string) => void): Promise<Response> {
    for (let n = 1; ; n++) {
        let res: Response | undefined;
        let error: unknown;
        try {
            res = await fetchImpl(url, { redirect: 'follow' });
        } catch (e) {
            error = e;
        }
        if (res !== undefined && !RETRIED.has(res.status)) return res;
        if (n === ATTEMPTS) {
            if (res !== undefined) return res;
            throw error;
        }
        const ms = backoff(n, res?.headers.get('retry-after') ?? null);
        const headers = res === undefined ? '' : RATE_HEADERS.filter((h) => res.headers.has(h)).map((h) => ` ${h}: ${res.headers.get(h)}`).join(';');
        log(`${url} answered ${res?.status ?? (error as Error).message}${headers === '' ? '' : ` (${headers.trim()})`}: attempt ${n} of ${ATTEMPTS}, again in ${ms / 1000} s`);
        await res?.body?.cancel();
        await wait(ms);
    }
}

/**
 * Each file of `w` in `dir`, kept when it is the one the manifest names, else fetched from the Hub at the pinned revision
 * and checked before it takes its place; a file that is not the one pinned, fetched or not, is an error that names it.
 */
export async function ensureWeights(w: Weights, dir: string, fetching: Fetching = {}): Promise<{ path: string; how: 'kept' | 'fetched' }[]> {
    const hub = fetching.hub ?? HUB;
    const fetchImpl = fetching.fetchImpl ?? fetch;
    const wait = fetching.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const log = fetching.log ?? ((line: string) => process.stdout.write(`${line}\n`));
    const done: { path: string; how: 'kept' | 'fetched' }[] = [];
    for (const f of w.files) {
        const target = join(dir, f.path);
        if (await holds(target, f)) {
            done.push({ path: f.path, how: 'kept' });
            continue;
        }
        mkdirSync(dirname(target), { recursive: true });
        const part = `${target}.part`;
        rmSync(part, { force: true });
        const url = `${hub}/${w.model}/resolve/${w.revision}/${f.path.split('/').map(encodeURIComponent).join('/')}`;
        const res = await fetchRetried(url, fetchImpl, wait, log);
        if (!res.ok || res.body === null) throw new Error(`${f.path}: ${url} answered ${res.status}`);
        const hash = createHash('sha256');
        let bytes = 0;
        const count = new Transform({
            transform(chunk: Buffer, _enc, next) {
                bytes += chunk.length;
                hash.update(chunk);
                next(null, chunk);
            },
        });
        await pipeline(Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]), count, createWriteStream(part));
        const sha = hash.digest('hex');
        if (bytes !== f.bytes || sha !== f.sha256) {
            rmSync(part, { force: true });
            throw new Error(`${f.path}: fetched ${bytes} bytes of sha256 ${sha}, where ${w.manifest} pins ${f.bytes} bytes of ${f.sha256}`);
        }
        renameSync(part, target);
        done.push({ path: f.path, how: 'fetched' });
    }
    return done;
}

// Run as a script, not when imported, compared as real paths (../script.ts).
if (invokedAsScript(import.meta.filename)) {
    const repo = join(import.meta.dirname, '../..');
    const [verb, dir, manifest = MANIFEST, ...more] = process.argv.slice(2);
    const weights = readWeights(readFileSync(resolve(repo, manifest), 'utf8'), manifest);
    if (verb === 'key' && dir === undefined) {
        const key = cacheKey(weights);
        process.stdout.write(`${key}\n`);
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `key=${key}\n`);
    } else if (verb === 'fetch' && dir !== undefined && more.length === 0) {
        const t0 = performance.now();
        for (const { path, how } of await ensureWeights(weights, dir)) process.stdout.write(`${how}, its size and sha256 as pinned: ${path}\n`);
        process.stdout.write(`the weights of ${weights.model} at ${weights.revision}, in ${((performance.now() - t0) / 1000).toFixed(1)} s\n`);
    } else {
        process.stderr.write('usage: weights.ts key | weights.ts fetch <dir> [<manifest>]\n');
        process.exitCode = 2;
    }
}
