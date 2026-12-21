// The step's archives as the core keeps them (identity/archives.ts): a row's key an HMAC under K_judge of its parts, each part prefixed
// by its length; its content sealed under K_archive, opened only as the row it was sealed as -- its workspace, its kind and its key --,
// padded to the least power of two that holds it under a bound, past it to the bound's multiple, and refused, never misread, once a byte
// is touched; sealed in pieces, a pause after each, the row AES-256-GCM gives its JSON sealed at once, paced or not; a kept canonical one
// length whatever it says, opened as its own identity's alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv } from 'node:crypto';
import { decodeBase64url, encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { ARCHIVE_FIXED_BYTES, CANONICAL_BYTES, KEPT_CANONICAL_BYTES } from '../../../../packages/masker-wire/src/index.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import {
    ARCHIVE_PAD_BOUND, ArchiveUnopenable, SEAL_PACE_BYTES, SEAL_PACE_ITEMS, judgeMac, openArchive, openCanonical, paddedBytes, sealArchive, sealArchivePaced, sealCanonical,
    type ArchiveKind,
} from './archives.ts';

const random = (n: number) => new Uint8Array(n).fill(9);
const KEY = 'ab'.repeat(32);

/** A deterministic source of numbers (mulberry32), so that a failing content is the same at every run. */
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** A row sealed at once: AES-256-GCM over its JSON's length, its JSON and its padding, under the row's associated data, after its version and nonce. */
function sealedAtOnce(kind: ArchiveKind, content: unknown): string {
    const part = (text: string) => Buffer.concat([Buffer.from(`${Buffer.byteLength(text, 'utf8')}:`, 'ascii'), Buffer.from(text, 'utf8')]);
    const json = Buffer.from(JSON.stringify(content), 'utf8');
    const plain = Buffer.alloc(paddedBytes(4 + json.byteLength));
    plain.writeUInt32BE(json.byteLength, 0);
    json.copy(plain, 4);
    const nonce = Buffer.from(random(12));
    const cipher = createCipheriv('aes-256-gcm', TEST_KEYS.archive, nonce);
    cipher.setAAD(Buffer.concat([part('gbarchive/1'), part('prj_a'), part(kind), part(KEY)]));
    const sealed = Buffer.concat([cipher.update(plain), cipher.final()]);
    return encodeBase64url(Buffer.concat([Buffer.from([1]), nonce, sealed, cipher.getAuthTag()]));
}

/**
 * A content drawn of the shapes JSON.stringify writes: members of every kind, some it writes as nothing, keys it puts in another order,
 * an object of no prototype, arrays about SEAL_PACE_ITEMS long, strings of every plane and of its escapes, numbers of each of its forms.
 */
function contentOf(draw: () => number): unknown {
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(draw() * xs.length)]!;
    const text = () => Array.from({ length: Math.floor(draw() * 5) }, () => pick(['a', 'é', '\u{1F600}', '"', '\\', '\n', '\u0001', '\u2028', '\ud800', ' '])).join('');
    const leaf = (): unknown => pick<() => unknown>([text, () => pick([0, -0, 7, -1.5, 1e21, 1e-7, NaN, Infinity, draw()]), () => draw() < 0.5, () => null,
        () => undefined, () => () => 1, () => Symbol('s'), () => new Date(Math.floor(draw() * 1e12))])();
    const items = () => Array.from({ length: pick([0, 1, 3, SEAL_PACE_ITEMS, SEAL_PACE_ITEMS + 1, 2 * SEAL_PACE_ITEMS + 5]) }, () => (draw() < 0.9 ? [text(), leaf()] : leaf()));
    const object = (depth: number): Record<string, unknown> => {
        const members = Object.fromEntries(Array.from({ length: Math.floor(draw() * 5) },
            (_, i): [string, unknown] => [pick([`m${i}`, `${i}`, '"x"', '\u{1F600}']), depth > 0 && draw() < 0.3 ? object(depth - 1) : draw() < 0.4 ? items() : leaf()]));
        return draw() < 0.8 ? members : Object.assign(Object.create(null) as Record<string, unknown>, members);
    };
    return { ...object(2), last: items() };
}

test('a row\'s key is an HMAC of its parts, each prefixed by its length: two lists of parts that join alike give two keys', () => {
    assert.match(judgeMac(TEST_KEYS, 'word', 'alice'), /^[0-9a-f]{64}$/u);
    assert.notEqual(judgeMac(TEST_KEYS, 'ab', 'c'), judgeMac(TEST_KEYS, 'a', 'bc'));
    assert.notEqual(judgeMac(TEST_KEYS, 'word', 'alice'), judgeMac({ ...TEST_KEYS, judge: new Uint8Array(32) }, 'word', 'alice'), 'under the workspace\'s own key');
});

test('a row opens as the row it was sealed as, and as no other: another workspace, kind or key is unopenable', () => {
    const sealed = sealArchive(TEST_KEYS, random, 'prj_a', 'judgment', KEY, { score: 0.75 });
    assert.deepEqual(openArchive(TEST_KEYS, 'prj_a', 'judgment', KEY, sealed), { score: 0.75 });
    for (const [workspace, kind, key] of [['prj_b', 'judgment', KEY], ['prj_a', 'proposal', KEY], ['prj_a', 'judgment', 'cd'.repeat(32)]] as const) {
        assert.throws(() => openArchive(TEST_KEYS, workspace, kind, key, sealed), ArchiveUnopenable);
    }
});

// @lesson -- red with a row padded to a multiple of 32 bytes, or to the least power of two past the bound (archives.ts, paddedBytes).
test('@lesson a row\'s content is padded to a power of two, 64 bytes at least, under the bound, past it to its multiple; a touched byte is unopenable', () => {
    const fixed = ARCHIVE_FIXED_BYTES;
    const sealedBytes = (c: unknown) => decodeBase64url(sealArchive(TEST_KEYS, random, 'prj_a', 'node', KEY, c))!.byteLength - fixed;
    assert.deepEqual([{}, { pairs: [['a', 'b']] }, { text: 'x'.repeat(100) }, { text: 'x'.repeat(200) }].map(sealedBytes), [64, 64, 128, 256]);
    assert.deepEqual([1, 64, 65, 1_000, ARCHIVE_PAD_BOUND, ARCHIVE_PAD_BOUND + 1, 3 * ARCHIVE_PAD_BOUND - 1].map(paddedBytes),
        [64, 64, 128, 1_024, ARCHIVE_PAD_BOUND, 2 * ARCHIVE_PAD_BOUND, 3 * ARCHIVE_PAD_BOUND]);
    const large = { text: 'x'.repeat(ARCHIVE_PAD_BOUND + 10) };
    assert.equal(sealedBytes(large), 2 * ARCHIVE_PAD_BOUND, 'past the bound, its multiple');
    assert.deepEqual(openArchive(TEST_KEYS, 'prj_a', 'node', KEY, sealArchive(TEST_KEYS, random, 'prj_a', 'node', KEY, large)), large);
    const bytes = decodeBase64url(sealArchive(TEST_KEYS, random, 'prj_a', 'node', KEY, { id: 'x' }))!;
    bytes[20] = bytes[20]! ^ 1;
    assert.throws(() => openArchive(TEST_KEYS, 'prj_a', 'node', KEY, encodeBase64url(bytes)), ArchiveUnopenable);
    assert.throws(() => openArchive(TEST_KEYS, 'prj_a', 'node', KEY, 'not a blob'), ArchiveUnopenable);
});

test('a row sealed in pieces is the row sealed at once: on drawn contents, paced or not, the bytes AES-256-GCM gives JSON.stringify\'s for one nonce', async () => {
    // @lesson -- a piece written otherwise than JSON.stringify writes it, an array's items cut out of place, a member it leaves out written
    // or one it writes left out, seals another content than the one the row is read as.
    const draw = seeded(2_291);
    const turn = () => new Promise<void>((resolve) => { setImmediate(resolve); });
    for (let k = 0; k < 24; k++) {
        const content = contentOf(draw);
        const once = sealedAtOnce('state', content);
        assert.equal(sealArchive(TEST_KEYS, random, 'prj_a', 'state', KEY, content), once, `content ${k}`);
        assert.equal(await sealArchivePaced(TEST_KEYS, random, 'prj_a', 'state', KEY, content, turn), once, `content ${k}, paced`);
    }
});

test('a state\'s seal paces itself: a pause after each SEAL_PACE_ITEMS items of an array its JSON writes and after the rest, after each of those pieces encrypted, and after each SEAL_PACE_BYTES of its base64url', async () => {
    // @lesson -- a seal in one stretch holds the masker's event loop for the whole state: 25 to 28 ms at 228,884 scores, growing with the project.
    const draw = seeded(2_292);
    const id = () => Math.floor(draw() * 2 ** 32).toString(16).padStart(8, '0').repeat(2);
    const state = {
        threshold: 0.5, types: Array.from({ length: SEAL_PACE_ITEMS + 1 }, () => [id(), 'PERSON']),
        scores: Array.from({ length: 3 * SEAL_PACE_ITEMS + 1 }, () => [id(), id(), draw()]),
    };
    let paces = 0;
    const sealed = await sealArchivePaced(TEST_KEYS, random, 'prj_a', 'state', KEY, state, async () => { paces += 1; });
    const encoded = Math.ceil(decodeBase64url(sealed)!.byteLength / SEAL_PACE_BYTES);
    // Its JSON in seven pieces: the types' two, the scores' four and the rest; each of them encrypted; its base64url in pieces too.
    assert.ok(encoded > 1, `${encoded} pieces of its base64url`);
    assert.equal(paces, 2 * (2 + 4 + 1) + encoded);
});

const HERS = '0123456789abcdef';

// @lesson -- red with the filler after a kept canonical left out (archives.ts, sealCanonical): a name of one character seals 93 bytes, one of
// 1,024 bytes 2,077, and a row's length says the class of its name's size; red with a character JSON escapes written into the row as it stands.
test('@lesson a kept canonical is KEPT_CANONICAL_BYTES whatever it says -- one character, a word, the widest, in letters of one byte and of three, in characters JSON escapes -- and opens as it was sealed', () => {
    const names = ['o', 'ines varga', 'a'.repeat(CANONICAL_BYTES), '\u6f22'.repeat(Math.floor(CANONICAL_BYTES / 3)), '"\\'.repeat(CANONICAL_BYTES / 2), '\u0001'.repeat(CANONICAL_BYTES)];
    const rows = names.map((canonical) => sealCanonical(TEST_KEYS, random, 'prj_a', HERS, canonical));
    assert.deepEqual(rows.map((row) => decodeBase64url(row)!.byteLength), names.map(() => KEPT_CANONICAL_BYTES));
    assert.deepEqual(rows.map((row) => openCanonical(TEST_KEYS, 'prj_a', HERS, row)), names);
});

// @lesson -- red with a kept canonical keyed by no identity, or sealed as another kind of row (archives.ts, sealCanonical): it opens under
// any id, and a row of one identity handed as another's is read as hers.
test('@lesson a kept canonical opens as its own identity\'s alone: under another id, another workspace or another kind of row it is unopenable, and so is a row of another kind under its id', () => {
    const row = sealCanonical(TEST_KEYS, random, 'prj_a', HERS, 'ines varga');
    for (const open of [() => openCanonical(TEST_KEYS, 'prj_a', 'f'.repeat(16), row), () => openCanonical(TEST_KEYS, 'prj_b', HERS, row), () => openArchive(TEST_KEYS, 'prj_a', 'node', HERS, row),
        () => openCanonical(TEST_KEYS, 'prj_a', HERS, sealArchive(TEST_KEYS, random, 'prj_a', 'node', HERS, 'ines varga'))]) {
        assert.throws(open, ArchiveUnopenable);
    }
});
