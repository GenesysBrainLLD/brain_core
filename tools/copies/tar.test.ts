// The tar reader (tar.ts) on archives made here a block at a time, each form a writer uses: a ustar name and its prefix, a name of a
// hundred bytes, a POSIX extended header's path and a GNU long name, a global header and a long link passed on before their entry, a size
// in octal, empty or in base 256, an old header's file type, a checksum of six digits or eight, a link's path in each of its three places;
// and the archives it refuses, an extended header's records read strictly.
//
// @lesson -- red where an entry is read under another path or size, its name at the edges of its fields or past an extended header that
// names none among them, where an entry's blocks lose what came before it, where pieces of any length are read otherwise than whole, or
// where a truncated, oversized or misread archive is taken for one, or a link names another path than its own.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TRAILER, tarEntries, type TarEntry } from './tar.ts';

type Header = { prefix?: string; magic?: 'ustar' | 'gnu' | 'none'; base256?: boolean; sizeText?: string; sumDigits?: 6 | 8; at345?: string; link?: string };
/** A header block as a writer makes it, its checksum over itself with the checksum's field as spaces. */
function header(name: string, size: number, type: string, options: Header = {}): Buffer {
    const b = Buffer.alloc(512);
    b.write(name, 0, 100, 'utf8');
    b.write('0000644\0', 100);
    if (options.base256 === true) {
        b[124] = 0x80;
        for (let i = 135, s = size; i >= 125; i -= 1, s = Math.floor(s / 256)) b[i] = s % 256;
    } else if (options.sizeText !== undefined) b.write(options.sizeText, 124);
    else b.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
    b.write('15131232120\0', 136);
    b.write(type, 156, 'latin1');
    if (options.link !== undefined) b.write(options.link, 157, 100, 'utf8');
    if (options.magic === 'gnu') b.write('ustar  \0', 257);
    else if (options.magic !== 'none') b.write('ustar\u000000', 257);
    if (options.prefix !== undefined) b.write(options.prefix, 345, 155, 'utf8');
    if (options.at345 !== undefined) b.write(options.at345, 345);
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += i >= 148 && i < 156 ? 32 : b[i]!;
    b.write(options.sumDigits === 8 ? sum.toString(8).padStart(8, '0') : `${sum.toString(8).padStart(6, '0')}\0 `, 148);
    return b;
}
const padded = (data: Buffer): Buffer => Buffer.concat([data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
const entry = (name: string, data: Buffer | string, type = '0', options: Header = {}): Buffer => {
    const bytes = Buffer.from(data);
    return Buffer.concat([header(name, bytes.length, type, options), padded(bytes)]);
};
/** A POSIX extended header's records, each `<length> <key>=<value>\n`, its length counting its own digits. */
const pax = (records: ReadonlyArray<readonly [string, string]>): Buffer => Buffer.from(records.map(([k, v]) => {
    const body = ` ${k}=${v}\n`;
    let length = body.length + 1;
    while (String(length).length + Buffer.byteLength(body) !== length) length = String(length).length + Buffer.byteLength(body);
    return `${length}${body}`;
}).join(''));
async function* pieces(archive: Buffer, size: number): AsyncGenerator<Buffer> {
    for (let at = 0; at < archive.length; at += size) yield archive.subarray(at, at + size);
}
const read = async (archive: Buffer, size = archive.length, most = 1 << 20): Promise<TarEntry[]> => {
    const out: TarEntry[] = [];
    for await (const e of tarEntries(pieces(archive, size), most)) out.push(e);
    return out;
};
const shown = (entries: readonly TarEntry[]): Array<[string, string, string]> => entries.map((e) => [e.path, e.type, e.data.toString('latin1')]);

test('@lesson each writer\'s forms read: names, prefixes, long names before their entry, sizes of every form, the old file type', async () => {
    const hundred = `${'n'.repeat(96)}.txt`;
    const longPath = `deep/${'d'.repeat(120)}/file.env`;
    const xHeader = entry('./PaxHeaders/file.env', pax([['mtime', '1766059200.5'], ['path', longPath], ['atime', '1766059200']]), 'x');
    const gnuLong = entry('././@LongLink', `${longPath}.gnu\0`, 'L');
    const global = entry('pax_global_header', pax([['comment', 'made here']]), 'g');
    const longLink = entry('././@LongLink', 'some/where/far\0', 'K');
    const archive = Buffer.concat([
        entry('./', '', '5'), entry('./core.env', 'GENESYSBRAIN_TEST=1\n'), entry(hundred, 'a hundred'), entry(hundred, 'prefixed', '0', { prefix: 'secrets' }),
        xHeader, entry('./PaxHeaders/ignored', 'the pax path\'s data'), gnuLong, entry('./ignored-too', 'the long name\'s data'),
        entry('./PaxHeaders/nopath', pax([['mtime', '1']]), 'x'), entry('./own-name', 'kept its name'),
        global, longLink, entry('./link', '', '2'),
        entry('./big', 'x'.repeat(1000), '0', { base256: true }), entry('./empty-size', '', '5', { sizeText: '\0'.repeat(12) }),
        entry('./old', 'an old file', '\0', { magic: 'none' }), entry('./gnu', 'a gnu header', '0', { magic: 'gnu', at345: '15131232120\0' }),
        entry('./eight', 'eight digits', '0', { sumDigits: 8 }), entry(`${'€'.repeat(33)}`, 'high bytes', '0', { prefix: '€'.repeat(51) }),
        TRAILER,
    ]);
    const expected: Array<[string, string, string]> = [['', '5', ''], ['core.env', '0', 'GENESYSBRAIN_TEST=1\n'], [hundred, '0', 'a hundred'],
        [`secrets/${hundred}`, '0', 'prefixed'], [longPath, '0', 'the pax path\'s data'], [`${longPath}.gnu`, '0', 'the long name\'s data'],
        ['own-name', '0', 'kept its name'], ['link', '2', ''], ['big', '0', 'x'.repeat(1000)], ['empty-size', '5', ''], ['old', '0', 'an old file'],
        ['gnu', '0', 'a gnu header'], ['eight', '0', 'eight digits'], [`${'€'.repeat(51)}/${'€'.repeat(33)}`, '0', 'high bytes']];
    for (const size of [archive.length, 512, 7, 1]) assert.deepEqual(shown(await read(archive, size)), expected, `pieces of ${size}`);
    const entries = await read(archive);
    const at = (path: string): TarEntry => entries.find((e) => e.path === path)!;
    assert.deepEqual(at(longPath).blocks, Buffer.concat([xHeader, entry('./PaxHeaders/ignored', 'the pax path\'s data')]), 'its extended header before it');
    assert.deepEqual(at(`${longPath}.gnu`).blocks, Buffer.concat([gnuLong, entry('./ignored-too', 'the long name\'s data')]));
    assert.deepEqual(at('link').blocks, Buffer.concat([global, longLink, entry('./link', '', '2')]), 'a global header and a long link before it');
    assert.equal(Buffer.concat(entries.map((e) => e.blocks)).length, archive.length - TRAILER.length, 'every block of the archive in one entry');
    // A GNU long name with no NUL is read whole; the first zero block ends the archive, as GNU tar reads a lone one.
    assert.deepEqual(shown(await read(Buffer.concat([entry('././@LongLink', 'no/nul/at/its/end', 'L'), entry('./x', 'y'), Buffer.alloc(512)]), 512)),
        [['no/nul/at/its/end', '0', 'y']]);
});

test('@lesson a truncated, oversized or misread archive refused, each by its own reason; an entry of the bound exactly, read', async () => {
    const one = entry('./a', 'abc');
    const refused = async (archive: Buffer, why: RegExp, most = 1 << 20): Promise<void> => {
        for (const size of [archive.length || 1, 7]) await assert.rejects(read(archive, size, most), why, `${why} in pieces of ${size}`);
    };
    await refused(one, /ends before its trailer/);
    await refused(Buffer.alloc(0), /ends before its trailer/);
    await refused(Buffer.concat([entry('./a', 'x'.repeat(600)).subarray(0, 900)]), /ends inside an entry/);
    const misread = header('./a', 3, '0');
    misread[0] = 0x62;
    await refused(Buffer.concat([misread, padded(Buffer.from('abc')), TRAILER]), /a header not read/);
    await refused(Buffer.concat([entry('./a', 'x'.repeat(11)), TRAILER]), /an entry past its bound/, 10);
    assert.equal((await read(Buffer.concat([entry('./a', 'x'.repeat(10)), TRAILER]), 7, 10))[0]?.data.length, 10);
    await refused(Buffer.concat([header('./a', 1, '0', { sizeText: '0000000001x\0' }), padded(Buffer.from('a')), TRAILER]), /a size not read/);
    // A size whose first byte is octal's 1, a gibibyte: past the archive's end, not read as base 256.
    await refused(Buffer.concat([header('./a', 0, '0', { sizeText: '10000000000\0' }), TRAILER]), /ends inside an entry/, 2 ** 31);
    const highByte = header('./a', 0, '0', { base256: true });
    highByte[125] = 1;
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += i >= 148 && i < 156 ? 32 : highByte[i]!;
    highByte.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    await refused(Buffer.concat([highByte, TRAILER]), /an entry past its bound/, 2 ** 40);
    // A record's length in decimal digits alone, no zero before them, counting a record that holds more than its length and ends within the
    // header at a line's end: the first record and each after it.
    for (const records of ['abc path=x\n', '0 path=x\n', 'path=x\n', '0.01e2 path=x\n', '012 path=xy\n', '1 path=x\n', '2 path=x\n', '9 path=xy', '99 path=x\n', '\n', '11 path=xy\n0 \n']) {
        await refused(Buffer.concat([entry('./h', records, 'x'), entry('./b', 'b'), TRAILER]), /an extended header not read/);
    }
    assert.deepEqual(shown(await read(Buffer.concat([entry('./h', '11 path=xy\n3 \n', 'x'), entry('./b', 'b'), TRAILER]))), [['xy', '0', 'b']], 'a record of no key, at its least');
});

test('@lesson a link\'s path as each writer gives it: its header\'s, an extended header\'s, a GNU long link\'s, each for its entry alone; none for an entry that is no link', async () => {
    const longLink = `deep/${'l'.repeat(120)}/key`;
    const gnuLink = `gnu/${'g'.repeat(120)}/key`;
    const archive = Buffer.concat([
        entry('./secrets/model-key', 'k'), entry('./secrets/chat-key', '', '1', { link: './secrets/model-key' }), entry('./secrets/alias', '', '2', { link: 'model-key' }),
        entry('./PaxHeaders/x', pax([['linkpath', longLink]]), 'x'), entry('./pax-link', '', '1', { link: 'cut' }),
        entry('././@LongLink', `${gnuLink}\0`, 'K'), entry('./gnu-link', '', '1', { link: 'cut' }),
        entry('./plain-link', '', '1', { link: 'plain' }), entry('./file', 'f', '0', { link: 'ignored' }),
        entry('./PaxHeaders/y', pax([['path', 'renamed-link'], ['mtime', '1']]), 'x'), entry('./cut-name', '', '1', { link: 'from-header' }),
        entry('././@LongLink', `${gnuLink}2\0`, 'K'), entry('./PaxHeaders/z', pax([['mtime', '1']]), 'x'), entry('./gnu-link-2', '', '1', { link: 'cut' }),
        entry('./full-link', '', '1', { link: 'f'.repeat(100) }),
        TRAILER,
    ]);
    // An extended header's other records name no link, nor take away a long link before it; a link field of its full 100 bytes.
    assert.deepEqual((await read(archive, 7)).map((e) => [e.path, e.type, e.link]), [
        ['secrets/model-key', '0', ''], ['secrets/chat-key', '1', 'secrets/model-key'], ['secrets/alias', '2', 'model-key'],
        ['pax-link', '1', longLink], ['gnu-link', '1', gnuLink], ['plain-link', '1', 'plain'], ['file', '0', ''],
        ['renamed-link', '1', 'from-header'], ['gnu-link-2', '1', `${gnuLink}2`], ['full-link', '1', 'f'.repeat(100)]]);
});

test('@lesson names at their edges: an empty name field read as nothing, a prefix of its full 155 bytes read without the pad after it, a long name kept past an extended header that names no path', async () => {
    // A prefix filling its 155 bytes, then a byte of the header's pad that is not zero: the pad is none of the prefix.
    const full = header('x', 1, '0', { prefix: 'p'.repeat(155) });
    full[500] = 0x41;
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += i >= 148 && i < 156 ? 32 : full[i]!;
    full.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    const archive = Buffer.concat([
        entry('', '', '5', { prefix: 'secrets/masker' }), full, padded(Buffer.from('a')),
        entry('././@LongLink', 'long/name/kept\0', 'L'), entry('./PaxHeaders/kept', pax([['mtime', '1']]), 'x'), entry('./short', 'b'),
        TRAILER,
    ]);
    assert.deepEqual(shown(await read(archive)), [['secrets/masker', '5', ''], [`${'p'.repeat(155)}/x`, '0', 'a'], ['long/name/kept', '0', 'b']]);
});

test('@lesson a name read as a filesystem resolves it, a link\'s path too: a repeated slash, a `.` part and a trailing slash taken out; a `..` and a leading slash kept, the copy\'s to refuse', async () => {
    const archive = Buffer.concat([
        entry('secrets//model-key', 'a'), entry('./secrets/./chat-key', 'b'), entry('deep//./er/', '', '5'), entry('.', '', '5'), entry('a/../b', 'c'),
        entry('/abs', 'd'), entry('hard', '', '1', { link: './secrets//./model-key' }), entry('soft', '', '2', { link: '..//keys/./k' }),
        TRAILER,
    ]);
    assert.deepEqual((await read(archive)).map((e) => [e.path, e.link]), [['secrets/model-key', ''], ['secrets/chat-key', ''], ['deep/er', ''], ['', ''],
        ['a/../b', ''], ['/abs', ''], ['hard', 'secrets/model-key'], ['soft', '../keys/k']]);
});
