// The copies' encryption (age.ts): what it seals opens with the key alone, at every length about a chunk's edges; a byte changed in its
// header, its key's line or a chunk, a chunk taken away or added, a key of another, each refused by its own reason, never read in part;
// its format age's own, read and written by a second implementation of the specification here; a copy read a chunk at a time.
//
// @lesson -- red where a copy opens without its key, where a copy cut at a chunk's edge opens as if whole, where a byte changed anywhere
// opens rather than being refused, where a header of another form is read, a stanza's body no key reads among them, where a header is held
// to more or less than 64 KiB while its end is sought or judged before its line of --- has ended, where a copy given a byte at a time does
// not open, or where either side departs from age's specification, its chunks of 64 KiB among it.

import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHmac, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, type KeyObject } from 'node:crypto';
import { test } from 'node:test';
import { CHUNK, COPIES_KEY_TYPE, CopyRefused, identityOf, opened, recipientOf, sealed, sourceOf, whole } from './age.ts';

const pair = () => {
    const { privateKey, publicKey } = generateKeyPairSync(COPIES_KEY_TYPE);
    return { identity: identityOf(privateKey.export({ type: 'pkcs8', format: 'pem' }) as string), recipient: recipientOf(publicKey.export({ type: 'spki', format: 'pem' }) as string) };
};
const bytes = (n: number): Buffer => Buffer.from(Array.from({ length: n }, (_, i) => (i * 131 + 7) % 251));
const seal = async (plain: Buffer, recipient = pair().recipient): Promise<Buffer> => whole(sealed(sourceOf(plain), recipient));
const refusal = async (copy: Buffer, identity: ReturnType<typeof pair>['identity']): Promise<string> => {
    try {
        await whole(opened(sourceOf(copy), identity));
    } catch (error) {
        assert.ok(error instanceof CopyRefused, String(error));
        return error.reason;
    }
    return 'opened';
};
/** The copy's bytes after its header: the nonce, then the chunks. */
const headerEnd = (copy: Buffer): number => copy.indexOf('\n', copy.indexOf('\n---') + 1) + 1;

test('what is sealed opens whole with its key, at every length about the chunks\' edges, and in pieces of any size', async () => {
    const { identity, recipient } = pair();
    for (const n of [0, 1, 31, CHUNK - 1, CHUNK, CHUNK + 1, 2 * CHUNK, 3 * CHUNK + 7]) {
        const plain = bytes(n);
        const copy = await whole(sealed(sourceOf(plain), recipient));
        const chunks = Math.max(1, Math.ceil(n / CHUNK));
        assert.equal(copy.length, headerEnd(copy) + 16 + n + chunks * 16, `${n} bytes: one tag a chunk, the last one never empty but for nothing`);
        assert.deepEqual(await whole(opened(sourceOf(copy), identity)), plain, `${n} bytes`);
        const pieces = async function* () { for (let at = 0; at < copy.length; at += 1000) yield copy.subarray(at, at + 1000); };
        assert.deepEqual(await whole(opened(pieces(), identity)), plain, `${n} bytes, read a thousand at a time`);
    }
});

test('the copy says nothing of what it holds: its header names the format and a key\'s share, and two copies of one text differ', async () => {
    const { recipient } = pair();
    const plain = Buffer.from('the canary project, its document and its words '.repeat(100));
    const [a, b] = [await seal(plain, recipient), await seal(plain, recipient)];
    const lines = a.subarray(0, headerEnd(a)).toString('latin1').split('\n');
    assert.equal(lines[0], 'age-encryption.org/v1');
    assert.match(lines[1] as string, /^-> X25519 [A-Za-z0-9+/]{43}$/);
    assert.match(lines.at(-2) as string, /^--- [A-Za-z0-9+/]{43}$/);
    assert.equal(a.includes('canary'), false);
    assert.notDeepEqual(a, b);
});

test('another\'s key is refused, and so is every byte changed, in the header, its line, its mac, the nonce or a chunk', async () => {
    const { identity, recipient } = pair();
    const copy = await seal(bytes(2 * CHUNK + 10), recipient);
    assert.equal(await refusal(copy, pair().identity), 'recipient');
    const end = headerEnd(copy);
    const changed = (at: number): Buffer => { const c = Buffer.from(copy); c[at] = (c[at] as number) ^ 1; return c; };
    // A character of the header's base64 changed into another of its alphabet, never one outside it, which the header refuses as a form.
    const otherCharacter = (at: number): Buffer => { const c = Buffer.from(copy); c[at] = c[at] === 0x41 ? 0x42 : 0x41; return c; };
    assert.equal(await refusal(changed(3), identity), 'header', 'the version line');
    assert.equal(await refusal(otherCharacter(copy.indexOf('\n') + 12), identity), 'recipient', 'the key\'s share');
    assert.equal(await refusal(otherCharacter(copy.indexOf('\n---') - 2), identity), 'recipient', 'the wrapped key');
    const mac = copy.indexOf('\n---') + 1;
    const another = Buffer.concat([copy.subarray(0, mac), Buffer.from('-> grease x\nAAAA\n'), copy.subarray(mac)]);
    assert.equal(await refusal(another, identity), 'mac', 'a stanza more, of a kind no key reads');
    assert.equal(await refusal(otherCharacter(end - 3), identity), 'mac', 'the mac itself');
    assert.equal(await refusal(Buffer.from(copy.toString('latin1').replace(/\n-> X25519 ./, (m) => `${m.slice(0, -1)}*`), 'latin1'), identity), 'header', 'a character outside the alphabet');
    assert.equal(await refusal(changed(end + 2), identity), 'chunk', 'the nonce');
    assert.equal(await refusal(changed(end + 16 + 5), identity), 'chunk', 'the first chunk');
    assert.equal(await refusal(changed(copy.length - 1), identity), 'chunk', 'the last chunk\'s tag');
});

test('a copy cut short is refused, at a chunk\'s edge as within one, and so is one longer than its last chunk', async () => {
    const { identity, recipient } = pair();
    const copy = await seal(bytes(2 * CHUNK), recipient);
    const end = headerEnd(copy);
    assert.equal(await refusal(copy.subarray(0, end + 16 + CHUNK + 16), identity), 'truncated', 'its first chunk alone, at the edge');
    assert.equal(await refusal(copy.subarray(0, copy.length - 7), identity), 'chunk', 'within the last chunk');
    assert.equal(await refusal(copy.subarray(0, end + 10), identity), 'truncated', 'the nonce cut');
    assert.equal(await refusal(copy.subarray(0, end - 5), identity), 'header', 'the header cut');
    assert.equal(await refusal(Buffer.concat([copy, Buffer.from('x')]), identity), 'chunk', 'a byte after the last chunk');
    const empty = await seal(Buffer.alloc(0), recipient);
    assert.equal(await refusal(empty.subarray(0, headerEnd(empty) + 16), identity), 'truncated', 'nothing\'s copy with no chunk');
});

test('a key is taken in its own form alone: a public key to seal for, a private one to open with, each of the copies\' kind', () => {
    const { privateKey, publicKey } = generateKeyPairSync(COPIES_KEY_TYPE);
    const other = generateKeyPairSync('ed25519');
    assert.throws(() => recipientOf(privateKey.export({ type: 'pkcs8', format: 'pem' }) as string), /no public key in PEM/);
    assert.throws(() => identityOf(publicKey.export({ type: 'spki', format: 'pem' }) as string), /no private key in PEM/);
    assert.throws(() => recipientOf(other.publicKey.export({ type: 'spki', format: 'pem' }) as string));
    assert.throws(() => identityOf(other.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string));
});

// A second implementation of age's specification (age-encryption.org/v1, its X25519 recipient), written from the specification alone.
const SPEC_LINE = 'age-encryption.org/v1';
const specB64 = (b: Buffer): string => b.toString('base64').replace(/=+$/, '');
const rawKey = (k: KeyObject): Buffer => Buffer.from(String(k.export({ format: 'jwk' }).x), 'base64url');
const specHkdf = (ikm: Buffer, salt: Buffer, info: string): Buffer => Buffer.from(hkdfSync('sha256', ikm, salt, info, 32));
const chacha = (key: Buffer, nonce: Buffer, plain: Buffer): Buffer => {
    const c = createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 });
    return Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
};
const unchacha = (key: Buffer, nonce: Buffer, box: Buffer): Buffer => {
    const d = createDecipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 });
    d.setAuthTag(box.subarray(box.length - 16));
    return Buffer.concat([d.update(box.subarray(0, box.length - 16)), d.final()]);
};
/** The payload's nonce for a chunk: its counter as 11 bytes big-endian, then 0x01 for the last chunk, 0x00 for any other. */
const specNonce = (counter: number, last: boolean): Buffer => Buffer.concat([Buffer.from(counter.toString(16).padStart(22, '0'), 'hex'), Buffer.from([last ? 1 : 0])]);
type SpecOptions = { readonly before?: string; readonly after?: string; readonly chunks?: readonly Buffer[] };
function specSeal(plain: Buffer, recipient: KeyObject, options: SpecOptions = {}): Buffer {
    const fileKey = randomBytes(16);
    const ephemeral = generateKeyPairSync('x25519');
    const share = rawKey(ephemeral.publicKey);
    const wrap = specHkdf(diffieHellman({ privateKey: ephemeral.privateKey, publicKey: recipient }), Buffer.concat([share, rawKey(recipient)]), 'age-encryption.org/v1/X25519');
    const text = `${SPEC_LINE}\n${options.before ?? ''}-> X25519 ${specB64(share)}\n${specB64(chacha(wrap, Buffer.alloc(12), fileKey))}\n${options.after ?? ''}---`;
    const mac = createHmac('sha256', specHkdf(fileKey, Buffer.alloc(0), 'header')).update(text).digest();
    const nonce = randomBytes(16);
    const key = specHkdf(fileKey, nonce, 'payload');
    const pieces = options.chunks ?? (plain.length === 0 ? [plain] : Array.from({ length: Math.ceil(plain.length / CHUNK) }, (_, i) => plain.subarray(i * CHUNK, (i + 1) * CHUNK)));
    return Buffer.concat([Buffer.from(`${text} ${specB64(mac)}\n`), nonce, ...pieces.map((p, i) => chacha(key, specNonce(i, i === pieces.length - 1), p))]);
}
function specOpen(copy: Buffer, identity: KeyObject): Buffer {
    const end = copy.indexOf('\n', copy.indexOf('\n---') + 1) + 1;
    const lines = copy.subarray(0, end).toString('latin1').split('\n');
    const share = Buffer.from((lines[1] as string).split(' ')[2] as string, 'base64');
    const peer = createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x: share.toString('base64url') }, format: 'jwk' });
    const wrap = specHkdf(diffieHellman({ privateKey: identity, publicKey: peer }), Buffer.concat([share, rawKey(createPublicKey(identity))]), 'age-encryption.org/v1/X25519');
    const fileKey = unchacha(wrap, Buffer.alloc(12), Buffer.from(lines[2] as string, 'base64'));
    const mac = createHmac('sha256', specHkdf(fileKey, Buffer.alloc(0), 'header')).update(`${lines.slice(0, 3).join('\n')}\n---`).digest();
    assert.equal((lines[3] as string).slice(4), specB64(mac), 'the header\'s MAC, as the specification draws it');
    const key = specHkdf(fileKey, copy.subarray(end, end + 16), 'payload');
    const rest = copy.subarray(end + 16);
    const out: Buffer[] = [];
    for (let i = 0; ; i += 1) {
        const last = (i + 1) * (CHUNK + 16) >= rest.length;
        out.push(unchacha(key, specNonce(i, last), rest.subarray(i * (CHUNK + 16), (i + 1) * (CHUNK + 16))));
        if (last) return Buffer.concat(out);
    }
}
const keys = () => {
    const { privateKey, publicKey } = generateKeyPairSync(COPIES_KEY_TYPE);
    return { privateKey, publicKey, identity: identityOf(privateKey.export({ type: 'pkcs8', format: 'pem' }) as string), recipient: recipientOf(publicKey.export({ type: 'spki', format: 'pem' }) as string) };
};

test('@lesson the format is age\'s own: a copy the specification\'s second implementation writes opens, and ours opens by it, at every chunk\'s edge', async () => {
    const { privateKey, publicKey, identity, recipient } = keys();
    for (const n of [0, 1, CHUNK - 1, CHUNK, CHUNK + 1, 2 * CHUNK, 2 * CHUNK + 5]) {
        const plain = bytes(n);
        assert.deepEqual(await whole(opened(sourceOf(specSeal(plain, publicKey)), identity)), plain, `theirs, ${n} bytes`);
        assert.deepEqual(specOpen(await seal(plain, recipient), privateKey), plain, `ours, ${n} bytes`);
    }
    // Sealed from many pieces of odd sizes, the same bytes.
    const plain = bytes(2 * CHUNK + 333);
    const pieces = async function* () { for (let at = 0, size = 1; at < plain.length; at += size, size = (size * 7 + 3) % 9001 + 1) yield plain.subarray(at, at + size); };
    assert.deepEqual(specOpen(await whole(sealed(pieces(), recipient)), privateKey), plain, 'sealed from pieces');
    // An empty last chunk after a full one is no copy of age's; a stanza of another kind is passed over, and a second of ours too.
    assert.equal(await refusal(specSeal(Buffer.alloc(0), publicKey, { chunks: [bytes(CHUNK), Buffer.alloc(0)] }), identity), 'chunk');
    const other = keys();
    const grease = `-> other-kind abc\n${specB64(randomBytes(48))}\n\n`;
    assert.deepEqual(await whole(opened(sourceOf(specSeal(bytes(10), publicKey, { before: grease })), identity)), bytes(10), 'a stanza of another kind, its body a whole line and an empty one');
    const second = specSeal(bytes(1), other.publicKey).toString('latin1').split('\n').slice(1, 3).join('\n');
    assert.deepEqual(await whole(opened(sourceOf(specSeal(bytes(10), publicKey, { after: `${second}\n` })), identity)), bytes(10), 'ours, then another\'s');
});

test('@lesson a header of another form is refused before any key is tried: its lines, its arguments, its lengths, its base64 and its end', async () => {
    const { identity, recipient } = keys();
    const copy = await seal(bytes(100), recipient);
    const end = headerEnd(copy);
    const [version, stanza, body, footer] = copy.subarray(0, end).toString('latin1').split('\n') as [string, string, string, string];
    const share = stanza.slice('-> X25519 '.length);
    const withHeader = (lines: readonly string[]): Buffer => Buffer.concat([Buffer.from(`${lines.join('\n')}\n`, 'latin1'), copy.subarray(end)]);
    const last = share.at(-1) as string;
    const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const nonCanonical = `${share.slice(0, -1)}${ALPHABET[ALPHABET.indexOf(last) + 1]}`;
    const cases: ReadonlyArray<readonly [string, readonly string[]]> = [
        ['a body line longer than 64', [version, stanza, `${body}${'A'.repeat(22)}`, footer]],
        ['a stanza with no body, another after it', [version, stanza, '-> other x', body, footer]],
        ['a stanza with no body before the end', [version, stanza, footer]],
        ['an argument more', [version, `${stanza} more`, body, footer]],
        ['a share of 31 bytes', [version, `-> X25519 ${specB64(randomBytes(31))}`, body, footer]],
        ['a wrapped key of 31 bytes', [version, stanza, specB64(randomBytes(31)), footer]],
        ['a share in base64 of another form', [version, `-> X25519 ${nonCanonical}`, body, footer]],
        ['a mac of 42 characters', [version, stanza, body, footer.slice(0, -1)]],
        ['a line between the stanzas and the end', [version, stanza, body, 'junk', footer]],
    ];
    for (const [what, lines] of cases) assert.equal(await refusal(withHeader(lines), identity), 'header', what);
    // A share of the low order, all zeros: refused as no recipient of ours, whichever side refuses its secret.
    assert.equal(await refusal(withHeader([version, `-> X25519 ${specB64(Buffer.alloc(32))}`, body, footer]), identity), 'recipient');
    // A header that never ends is refused once past its bound, never read on.
    const endless = async function* () { yield Buffer.from(`${version}\n`); for (;;) yield Buffer.from(`-> grease ${'x'.repeat(1000)}\n`); };
    await assert.rejects(whole(opened(endless(), identity)), (e: unknown) => e instanceof CopyRefused && e.reason === 'header');
});

test('@lesson a copy is read a chunk at a time: its first chunk given before the rest is read, however its bytes come', async () => {
    const { identity, recipient } = keys();
    const plain = bytes(5 * CHUNK + 9);
    const copy = await seal(plain, recipient);
    const end = headerEnd(copy);
    let taken = 0;
    const counted = async function* () { for (let at = 0; at < copy.length; at += 4096) { taken = Math.min(copy.length, at + 4096); yield copy.subarray(at, at + 4096); } };
    const reading = opened(counted(), identity);
    const first = await reading.next();
    assert.equal(first.done, false);
    assert.ok(taken < end + 16 + 2 * (CHUNK + 16) + 4096, `the first chunk given at ${taken} bytes read of ${copy.length}`);
    // The bytes in pieces that end at each chunk's edge, and in pieces of seven: the same text.
    const atEdges = async function* () { yield copy.subarray(0, end + 16); for (let at = end + 16; at < copy.length; at += CHUNK + 16) yield copy.subarray(at, at + CHUNK + 16); };
    assert.deepEqual(await whole(opened(atEdges(), identity)), plain, 'pieces at the chunks\' edges');
    const small = await seal(bytes(40), recipient);
    const sevens = async function* () { for (let at = 0; at < small.length; at += 7) yield small.subarray(at, at + 7); };
    assert.deepEqual(await whole(opened(sevens(), identity)), bytes(40), 'pieces of seven bytes, the header split among them');
});

test('@lesson a header is held to 64 KiB while its end is sought: at the bound exactly the next piece is read, a byte past it the copy is refused', async () => {
    const { publicKey, identity } = keys();
    // A stanza of another kind whose body brings the header's end to 24 bytes past 64 KiB.
    const copy = specSeal(bytes(10), publicKey, { before: `-> grease\n${`${'A'.repeat(64)}\n`.repeat(1005)}${'A'.repeat(56)}\n` });
    assert.equal(headerEnd(copy), 64 * 1024 + 24);
    const cut = (at: number) => async function* () { yield copy.subarray(0, at); yield copy.subarray(at); };
    assert.deepEqual(await whole(opened(cut(64 * 1024)(), identity)), bytes(10), '64 KiB held, its end not among them');
    await assert.rejects(whole(opened(cut(64 * 1024 + 1)(), identity)), (e: unknown) => e instanceof CopyRefused && e.reason === 'header');
});

test('@lesson a chunk holds 64 KiB, as age\'s specification fixes it: its chunks of 65536 bytes and of 1 open, and ours of 65537 bytes are those two', async () => {
    const { publicKey, identity, recipient } = keys();
    const plain = bytes(64 * 1024 + 1);
    assert.deepEqual(await whole(opened(sourceOf(specSeal(plain, publicKey, { chunks: [plain.subarray(0, 64 * 1024), plain.subarray(64 * 1024)] })), identity)), plain, 'theirs');
    const ours = await seal(plain, recipient);
    assert.equal(ours.length, headerEnd(ours) + 16 + (64 * 1024 + 16) + (1 + 16), 'ours: a full chunk and its tag, then a byte and its tag');
});

test('@lesson a stanza\'s body of another form is refused though no key reads its stanza: a line of 65 characters, a line that opens a stanza', async () => {
    const { publicKey, identity } = keys();
    for (const body of [`${'A'.repeat(65)}\n\n`, '-> x\n']) assert.equal(await refusal(specSeal(bytes(10), publicKey, { before: `-> grease\n${body}` }), identity), 'header', JSON.stringify(body));
});

test('@lesson a header is judged once its first line opening with --- has ended: nothing past it is asked of the source first', async () => {
    const { identity } = keys();
    for (const head of ['\n--- x\n', 'age-encryption.org/v1\n---\n']) {
        const failing = async function* () { yield Buffer.from(head, 'latin1'); throw new Error('the place failed'); };
        await assert.rejects(whole(opened(failing(), identity)), (e: unknown) => e instanceof CopyRefused && e.reason === 'header', JSON.stringify(head));
    }
});

test('@lesson a copy given a byte at a time opens whole', async () => {
    const { identity, recipient } = keys();
    const copy = await seal(bytes(40), recipient);
    const ones = async function* () { for (let at = 0; at < copy.length; at += 1) yield copy.subarray(at, at + 1); };
    assert.deepEqual(await whole(opened(ones(), identity)), bytes(40));
});
