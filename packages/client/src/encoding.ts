// Base64url and UTF-8 as WebCrypto's platforms have them: no Buffer, which a browser does not have. The anchor's own pair
// is on Buffer (packages/anchor/src/gbkey.ts) and the server's readers keep to it; this writes the same text, and the
// suite holds the two to one another on every vector (packages/client/src/vectors.test.ts).

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Base64url without padding, as RFC 7515 writes it. */
export function toBase64url(bytes: Uint8Array): string {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i] as number;
        const b = i + 1 < bytes.length ? bytes[i + 1] as number : 0;
        const c = i + 2 < bytes.length ? bytes[i + 2] as number : 0;
        out += ALPHABET[a >> 2];
        out += ALPHABET[((a & 3) << 4) | (b >> 4)];
        if (i + 1 < bytes.length) out += ALPHABET[((b & 15) << 2) | (c >> 6)];
        if (i + 2 < bytes.length) out += ALPHABET[c & 63];
    }
    return out;
}

const VALUES = new Map([...ALPHABET].map((character, value) => [character, value]));

/** The bytes of a base64url text in its one spelling, or null: only the alphabet, no padding, the unused low bits zero. */
export function fromBase64url(text: string): Uint8Array | null {
    if (text.length % 4 === 1) return null;
    const out = new Uint8Array(Math.floor((text.length * 3) / 4));
    let bits = 0;
    let held = 0;
    let at = 0;
    for (const character of text) {
        const value = VALUES.get(character);
        if (value === undefined) return null;
        bits = (bits << 6) | value;
        held += 6;
        if (held >= 8) {
            held -= 8;
            out[at++] = (bits >> held) & 0xff;
            bits &= (1 << held) - 1;
        }
    }
    return bits === 0 ? out : null;
}

const encoder = new TextEncoder();

/** A text's UTF-8 bytes. */
export const utf8 = (text: string): Uint8Array<ArrayBuffer> => encoder.encode(text) as Uint8Array<ArrayBuffer>;

/** Bytes as WebCrypto takes them: a view of an ArrayBuffer of its own. */
export function buffered(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(new ArrayBuffer(bytes.byteLength));
    out.set(bytes);
    return out;
}

/** The SHA-256 of some bytes. */
export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
    return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', buffered(bytes)));
}

/** The SHA-256 of a value in base64url: `ath`, `bh`, `eu` and `hh`. */
export async function digest(value: string | Uint8Array): Promise<string> {
    return toBase64url(await sha256(typeof value === 'string' ? utf8(value) : value));
}

/** The credential's digest as an envelope's `sid` names it, and the core's `token_hash`: 64 lowercase hex. */
export async function credentialDigest(bearer: string): Promise<string> {
    return [...await sha256(utf8(bearer))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
