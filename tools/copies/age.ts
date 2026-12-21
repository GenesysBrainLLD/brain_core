// The copies' encryption: age's format, version 1 (age-encryption.org/v1), to one X25519 recipient, so that a copy is read by whoever
// holds the copies' key and by no one else, the storage among them. A header wraps a file key of 16 random bytes to the recipient and ends
// in its MAC; then the payload, in chunks of 64 KiB each sealed by ChaCha20-Poly1305 under a key drawn from the file key and a nonce of its
// own, the last marked as the last, so that a copy cut short, reordered or altered is refused. The machine that makes copies holds the
// recipient alone, a public key: the key that reads them is the restore's. Both are openssl's, of the kind below, in PEM.

import {
    createCipheriv, createDecipheriv, createHmac, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes,
    timingSafeEqual, type KeyObject,
} from 'node:crypto';

const VERSION_LINE = 'age-encryption.org/v1';
/** The recipient's kind, as the header's stanza names it, and as node:crypto does. */
const STANZA = 'X25519';
export const COPIES_KEY_TYPE = STANZA.toLowerCase() as 'x25519';
const LABEL = `${VERSION_LINE}/${STANZA}`;
/** A chunk's plaintext, and the tag each sealed chunk carries: age v1's 64 KiB, ChaCha20-Poly1305's 16 bytes. */
export const CHUNK = 64 * 1024;
const TAG = 16;
/** The longest header read before its end is found, one recipient's being some 200 bytes: a prudent bound of our own, fixed in the code. */
const HEADER_MOST = 64 * 1024;

/** Why a copy is not read: its header's form, no stanza of the key's, its MAC, a chunk altered or out of its place, its end missing. */
export type RefusedReason = 'header' | 'recipient' | 'mac' | 'chunk' | 'truncated';
export class CopyRefused extends Error {
    readonly reason: RefusedReason;
    constructor(reason: RefusedReason) {
        super(`the copy is refused: ${reason}`);
        this.reason = reason;
    }
}

/** Whom a copy is made for: the copies' public key. */
export type Recipient = { readonly key: KeyObject; readonly raw: Buffer };
/** Who reads one: the copies' key, with its public half's bytes. */
export type Identity = { readonly key: KeyObject; readonly raw: Buffer };

const rawOf = (key: KeyObject): Buffer => Buffer.from(String(key.export({ format: 'jwk' }).x), 'base64url');

/** The recipient a file holds: a PUBLIC KEY of the kind in PEM, never the key itself, which a machine that makes copies does not hold. */
export function recipientOf(pem: string): Recipient {
    if (!/^-----BEGIN PUBLIC KEY-----\r?\n/.test(pem)) throw new Error('the recipient is no public key in PEM');
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== COPIES_KEY_TYPE) throw new Error('the recipient is no key of the copies\' kind');
    return { key, raw: rawOf(key) };
}

/** The copies' key a file holds: a PRIVATE KEY of the kind in PEM. */
export function identityOf(pem: string): Identity {
    if (!/^-----BEGIN PRIVATE KEY-----\r?\n/.test(pem)) throw new Error('the copies\' key is no private key in PEM');
    const key = createPrivateKey(pem);
    if (key.asymmetricKeyType !== COPIES_KEY_TYPE) throw new Error('the copies\' key is no key of their kind');
    return { key, raw: rawOf(createPublicKey(key)) };
}

/** Base64 as age writes it: the standard alphabet, no padding; read back only in that one form. */
const b64 = (bytes: Buffer): string => bytes.toString('base64').replace(/=+$/, '');
function unb64(text: string): Buffer {
    const bytes = Buffer.from(text, 'base64');
    if (!/^[A-Za-z0-9+/]*$/.test(text) || b64(bytes) !== text) throw new CopyRefused('header');
    return bytes;
}

const hkdf = (ikm: Buffer, salt: Buffer, info: string): Buffer => Buffer.from(hkdfSync('sha256', ikm, salt, info, 32));

function seal(key: Buffer, nonce: Buffer, plain: Buffer): Buffer {
    const cipher = createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: TAG });
    return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

function open(key: Buffer, nonce: Buffer, sealed: Buffer): Buffer | null {
    if (sealed.length < TAG) return null;
    const decipher = createDecipheriv('chacha20-poly1305', key, nonce, { authTagLength: TAG });
    decipher.setAuthTag(sealed.subarray(sealed.length - TAG));
    try {
        return Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - TAG)), decipher.final()]);
    } catch {
        return null;
    }
}

/** A chunk's nonce: its counter in 11 bytes, big-endian, then 1 for the last chunk and 0 for every other. */
function chunkNonce(counter: number, last: boolean): Buffer {
    const nonce = Buffer.alloc(12);
    nonce.writeUIntBE(counter, 5, 6);
    nonce[11] = last ? 1 : 0;
    return nonce;
}

/** The share's secret with a peer, refused where it is all zeros, as a peer's low-order point gives: OpenSSL 3 refuses its derivation. */
function shared(privateKey: KeyObject, publicKey: KeyObject): Buffer {
    let secret: Buffer;
    try {
        secret = diffieHellman({ privateKey, publicKey });
    } catch {
        throw new CopyRefused('recipient');
    }
    if (secret.every((byte) => byte === 0)) throw new CopyRefused('recipient');
    return secret;
}

/** A stanza's body as age writes it: lines of 64 characters, the last shorter, empty where the body fills its last line. */
const bodyLines = (text: string): string => `${(text.match(/.{1,64}/g) ?? []).join('\n')}${text.length % 64 === 0 ? '\n' : ''}\n`;

/** The header for one recipient: the file key wrapped to it, then the MAC under a key drawn from the file key. */
function header(fileKey: Buffer, recipient: Recipient): Buffer {
    const ephemeral = generateKeyPairSync(COPIES_KEY_TYPE);
    const share = rawOf(ephemeral.publicKey);
    const wrapKey = hkdf(shared(ephemeral.privateKey, recipient.key), Buffer.concat([share, recipient.raw]), LABEL);
    const text = `${VERSION_LINE}\n-> ${STANZA} ${b64(share)}\n${bodyLines(b64(seal(wrapKey, Buffer.alloc(12), fileKey)))}---`;
    const mac = createHmac('sha256', hkdf(fileKey, Buffer.alloc(0), 'header')).update(text).digest();
    return Buffer.from(`${text} ${b64(mac)}\n`);
}

/** A copy of what `source` yields, made for `recipient`: the header, the payload's nonce, then each chunk, the last marked. */
export async function* sealed(source: AsyncIterable<Buffer>, recipient: Recipient): AsyncGenerator<Buffer> {
    const fileKey = randomBytes(16);
    const nonce = randomBytes(16);
    const key = hkdf(fileKey, nonce, 'payload');
    yield Buffer.concat([header(fileKey, recipient), nonce]);
    let held: Buffer = Buffer.alloc(0);
    let counter = 0;
    for await (const piece of source) {
        held = held.length === 0 ? piece : Buffer.concat([held, piece]);
        for (; held.length > CHUNK; counter += 1, held = held.subarray(CHUNK)) yield seal(key, chunkNonce(counter, false), held.subarray(0, CHUNK));
    }
    yield seal(key, chunkNonce(counter, true), held);
}

/** Bytes read from a source as asked: `more` takes the next piece, false at its end. */
class Reader {
    private held: Buffer = Buffer.alloc(0);
    private ended = false;
    private readonly pieces: AsyncIterator<Buffer>;
    constructor(source: AsyncIterable<Buffer>) {
        this.pieces = source[Symbol.asyncIterator]();
    }
    get bytes(): Buffer {
        return this.held;
    }
    take(n: number): Buffer {
        const taken = this.held.subarray(0, n);
        this.held = this.held.subarray(n);
        return taken;
    }
    async more(): Promise<boolean> {
        if (this.ended) return false;
        const next = await this.pieces.next();
        if (next.done === true) this.ended = true;
        else this.held = this.held.length === 0 ? next.value : Buffer.concat([this.held, next.value]);
        return next.done !== true;
    }
}

/** The file key a header wraps to `identity`, its MAC verified; refused where its form is not age's, or no stanza is the identity's. */
function fileKeyOf(text: string, identity: Identity): Buffer {
    const lines = text.split('\n');
    if (lines[0] !== VERSION_LINE) throw new CopyRefused('header');
    let fileKey: Buffer | null = null;
    let at = 1;
    for (; lines[at]?.startsWith('-> ') === true; ) {
        const args = (lines[at] as string).slice(3).split(' ');
        let body = '';
        for (at += 1; ; at += 1) {
            const line = lines[at];
            if (line === undefined || line.length > 64 || line.startsWith('-> ') || line.startsWith('---')) throw new CopyRefused('header');
            body += line;
            if (line.length < 64) break;
        }
        at += 1;
        if (args[0] !== STANZA || fileKey !== null) continue;
        if (args.length !== 2) throw new CopyRefused('header');
        const share = unb64(args[1] as string);
        const sealedKey = unb64(body);
        if (share.length !== 32 || sealedKey.length !== 32) throw new CopyRefused('header');
        const peer = createPublicKey({ key: { kty: 'OKP', crv: STANZA, x: share.toString('base64url') }, format: 'jwk' });
        fileKey = open(hkdf(shared(identity.key, peer), Buffer.concat([share, identity.raw]), LABEL), Buffer.alloc(12), sealedKey);
    }
    const footer = /^--- ([A-Za-z0-9+/]{43})$/.exec(lines[at] ?? '');
    if (footer === null || at !== lines.length - 1) throw new CopyRefused('header');
    if (fileKey === null) throw new CopyRefused('recipient');
    const mac = createHmac('sha256', hkdf(fileKey, Buffer.alloc(0), 'header')).update(text.slice(0, text.lastIndexOf(' '))).digest();
    if (!timingSafeEqual(mac, unb64(footer[1] as string))) throw new CopyRefused('mac');
    return fileKey;
}

/** What a copy holds, read with the copies' key: refused, before or between the chunks it yields, wherever it is not whole and its own. */
export async function* opened(source: AsyncIterable<Buffer>, identity: Identity): AsyncGenerator<Buffer> {
    const reader = new Reader(source);
    let end = -1;
    while ((end = reader.bytes.indexOf('\n---', 0)) < 0 || reader.bytes.indexOf('\n', end + 4) < 0) {
        if (reader.bytes.length > HEADER_MOST || !(await reader.more())) throw new CopyRefused('header');
    }
    const fileKey = fileKeyOf(reader.take(reader.bytes.indexOf('\n', end + 4)).toString('latin1'), identity);
    reader.take(1);
    while (reader.bytes.length < 16) if (!(await reader.more())) throw new CopyRefused('truncated');
    const key = hkdf(fileKey, reader.take(16), 'payload');
    for (let counter = 0; ; counter += 1) {
        while (reader.bytes.length <= CHUNK + TAG && (await reader.more()));
        const last = reader.bytes.length <= CHUNK + TAG;
        const chunk = reader.take(CHUNK + TAG);
        if (last && chunk.length < TAG) throw new CopyRefused('truncated');
        const plain = open(key, chunkNonce(counter, last), chunk);
        if (plain === null) throw new CopyRefused(last && open(key, chunkNonce(counter, false), chunk) !== null ? 'truncated' : 'chunk');
        if (last && plain.length === 0 && counter > 0) throw new CopyRefused('chunk');
        yield plain;
        if (last) return;
    }
}

/** The whole of an async source, as one buffer. */
export async function whole(source: AsyncIterable<Buffer>): Promise<Buffer> {
    const pieces: Buffer[] = [];
    for await (const piece of source) pieces.push(piece);
    return Buffer.concat(pieces);
}

/** A buffer as a source. */
export async function* sourceOf(bytes: Buffer): AsyncGenerator<Buffer> {
    yield bytes;
}
