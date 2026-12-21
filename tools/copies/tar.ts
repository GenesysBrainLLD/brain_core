// A tar stream read entry by entry, as GNU tar and bsdtar write it: each header block, a POSIX or GNU long name before it, its data padded
// to 512 bytes; passed on as its own bytes, so that what a copy keeps of the installation's folder is the operator's archive, byte for byte,
// less the entries it leaves out. Nothing is extracted here: the restore hands the archive to the host's tar.

/** A block of the archive, 512 bytes, and each header's fields at their offsets below: POSIX's ustar format, a size in GNU's base-256 beside. */
const BLOCK = 512;

export type TarEntry = {
    /** Its path as the archive names it, read as a filesystem resolves it (normal). */
    readonly path: string;
    /** Its type flag: `0` a file, `5` a folder, `2` a link... */
    readonly type: string;
    /** The path a link names, as its path is given; empty for an entry that is no link. */
    readonly link: string;
    readonly data: Buffer;
    /** Every block of it as read: its long name's, its header, its data. */
    readonly blocks: Buffer;
};

export class TarRefused extends Error {}

const field = (block: Buffer, at: number, length: number): string => {
    const end = block.indexOf(0, at);
    return block.toString('utf8', at, end < 0 || end > at + length ? at + length : end);
};

function sizeOf(block: Buffer): number {
    if ((block[124]! & 0x80) !== 0) {
        let size = 0;
        for (let i = 125; i < 136; i += 1) size = size * 256 + block[i]!;
        return size;
    }
    const text = field(block, 124, 12).trim();
    if (!/^[0-7]*$/.test(text)) throw new TarRefused('a size not read');
    return text === '' ? 0 : Number.parseInt(text, 8);
}

function checked(block: Buffer): boolean {
    let sum = 0;
    for (let i = 0; i < BLOCK; i += 1) sum += i >= 148 && i < 156 ? 32 : block[i]!;
    return Number.parseInt(field(block, 148, 8).trim(), 8) === sum;
}

/** A path as a filesystem resolves it: each `.` and each empty part between two `/` taken out, a trailing `/` too; a `..` and a leading `/` kept. */
const normal = (path: string): string => `${path.startsWith('/') ? '/' : ''}${path.split('/').filter((part) => part !== '' && part !== '.').join('/')}`;

/**
 * A POSIX extended header's path and link, where it names them: its records `<length> <key>=<value>` and a line's end, each length in
 * decimal digits -- ten at most, a bound of our own past any entry's -- counting its whole record, which ends within the header at that
 * line's end; else the header is not read.
 */
function paxOf(data: Buffer): { path: string | null; link: string | null } {
    const named: { path: string | null; link: string | null } = { path: null, link: null };
    for (let at = 0; at < data.length;) {
        const space = data.indexOf(32, at);
        const digits = space < 0 ? '' : data.toString('latin1', at, space);
        const length = /^[1-9][0-9]{0,9}$/.test(digits) ? Number(digits) : 0;
        if (length <= space - at + 1 || at + length > data.length || data[at + length - 1] !== 0x0a) throw new TarRefused('an extended header not read');
        const record = data.toString('utf8', space + 1, at + length - 1);
        if (record.startsWith('path=')) named.path = record.slice(5);
        if (record.startsWith('linkpath=')) named.link = record.slice(9);
        at += length;
    }
    return named;
}

/** Each entry of an archive, in its order; the archive refused where a header is not one, and where it ends before its trailer. */
export async function* tarEntries(source: AsyncIterable<Buffer>, mostBytes: number): AsyncGenerator<TarEntry> {
    let held: Buffer = Buffer.alloc(0);
    const pieces = source[Symbol.asyncIterator]();
    const fill = async (n: number): Promise<boolean> => {
        while (held.length < n) {
            const next = await pieces.next();
            if (next.done === true) return false;
            held = held.length === 0 ? next.value : Buffer.concat([held, next.value]);
        }
        return true;
    };
    let longName: string | null = null;
    let longLink: string | null = null;
    let before: Buffer[] = [];
    for (;;) {
        if (!(await fill(BLOCK))) throw new TarRefused('the archive ends before its trailer');
        const header = held.subarray(0, BLOCK);
        if (header.every((b) => b === 0)) return;
        if (!checked(header)) throw new TarRefused('a header not read');
        const size = sizeOf(header);
        if (size > mostBytes) throw new TarRefused('an entry past its bound');
        const padded = Math.ceil(size / BLOCK) * BLOCK;
        if (!(await fill(BLOCK + padded))) throw new TarRefused('the archive ends inside an entry');
        const blocks = Buffer.from(held.subarray(0, BLOCK + padded));
        const data = blocks.subarray(BLOCK, BLOCK + size);
        held = held.subarray(BLOCK + padded);
        const type = String.fromCharCode(header[156]!);
        if (type === 'x') {
            const named = paxOf(data);
            longName = named.path ?? longName;
            longLink = named.link ?? longLink;
            before.push(blocks);
            continue;
        }
        if (type === 'L' || type === 'K') {
            if (type === 'L') longName = field(data, 0, data.length);
            else longLink = field(data, 0, data.length);
            before.push(blocks);
            continue;
        }
        if (type === 'g') {
            before.push(blocks);
            continue;
        }
        const prefix = field(header, 257, 6) === 'ustar' ? field(header, 345, 155) : '';
        const name = longName ?? (prefix === '' ? field(header, 0, 100) : `${prefix}/${field(header, 0, 100)}`);
        const link = type === '1' || type === '2' ? normal(longLink ?? field(header, 157, 100)) : '';
        yield { path: normal(name), type: type === '\0' ? '0' : type, link, data, blocks: Buffer.concat([...before, blocks]) };
        longName = null;
        longLink = null;
        before = [];
    }
}

/** The trailer an archive ends with, as POSIX's format says: two blocks of zeros. */
export const TRAILER = Buffer.alloc(2 * BLOCK);
