// What both services' starts make of the files their settings name, one judgment for the core's and the masker's. A FILE is opened
// without waiting, a FIFO being no file, judged on the descriptor opened and read from it; a secret's is opened without following a link,
// and refused where another than its owner may reach it: another owner than the process's user, a permission of its group's or others' --
// which on Linux carries an ACL's mask --, or on macOS an entry of its ACL that allows another (aclOf). A TLS IDENTITY is judged as the
// handshake its peers make judges it: each certificate read in any BER; the chain built from the leaf as a handshake builds it, names
// compared as it compares them, each link within its dates, signed by the next, an authority where it issues; a channel's to a root its
// authority file holds, or to the leaf itself there; no key or signature under the start's own level (MD5, SHA-1, the small keys); no
// curve written out; a listener's leaf the host's its clients ask for. Then that handshake itself, made in memory by the identity with
// itself (heldToItsHandshake), a listener's verified from its chain's top. A refusal names its setting and a closed reason (SettingRefused).

import { execFileSync } from 'node:child_process';
import { X509Certificate, createPrivateKey, type KeyObject } from 'node:crypto';
import { duplexPair } from 'node:stream';
import { checkServerIdentity, connect, createServer, type PeerCertificate, type TLSSocket } from 'node:tls';
// Through the module's object, not its names: a suite gives a file another owner by replacing fstatSync on it, which a name imported alone
// sees only once node:module syncs it, a module the masker's suites may not reach.
import fs from 'node:fs';

/** Why a file a setting names is refused, or what it holds: nothing a value held. */
export const FILE_REASONS = Object.freeze([
    'unreadable', 'exposed', 'linked', 'malformed', 'expired', 'not_yet_valid', 'another_service', 'another_key', 'another_authority', 'no_root',
    'not_a_chain', 'not_an_authority', 'weak_signature', 'weak_key', 'explicit_curve', 'refused_by_handshake',
] as const);
export type FileReason = typeof FILE_REASONS[number];

/** A setting refused: its name and why, never what it held. A service throws it with reasons of its own beside FILE_REASONS. */
export class SettingRefused<Reason extends string = FileReason> extends Error {
    readonly setting: string;
    readonly reason: Reason;
    constructor(setting: string, reason: Reason) {
        super(`the setting ${setting} is refused: ${reason}`);
        this.name = 'SettingRefused';
        this.setting = setting;
        this.reason = reason;
    }
}

/** Any of a file's permissions that is not its owner's. */
const REACHED_BY_OTHERS = 0o077;

/** The largest file a setting may name: past it, a mistake. */
export const FILE_MOST_BYTES = 1024 * 1024;

/** A secret's file, or one anyone may read. */
export type FileKind = 'secret' | 'public';

/** macOS's own list of a file's ACL, by the system's ls: its first line the file's, its inode first, then one line an entry. */
const LS = '/bin/ls';
/** An entry of that list: its number, its principal -- a user's or a group's name, or an id where none is known --, inherited or not, and allow or deny. */
const ACL_ENTRY = /^ *\d+: (\S+)(?: inherited)? (allow|deny) \S+$/;

/** What a file's ACL tells, as macOS lists it: the file's inode, and whether an entry allows another than its owner anything. None where it lists none. */
type Acl = { readonly inode: string; readonly allowsOthers: boolean } | null;

/**
 * The ACL of the file at `path` on macOS, read before the file is opened, whose mode carries none of it: an entry that allows a group,
 * everyone, an id or another user than its owner is another's reach, as a permission of the group's or others' is. None where the list
 * cannot be read, a file absent among them; a list it cannot read in its form, refused. Elsewhere the mode carries the ACL's mask: none.
 */
function aclOf(setting: string, path: string): Acl | undefined {
    if (process.platform !== 'darwin') return undefined;
    let listed: string;
    try {
        listed = execFileSync(LS, ['-lied', '--', path], { encoding: 'utf8', env: { LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'ignore'], timeout: 5_000, maxBuffer: 1 << 20 });
    } catch {
        return null;
    }
    const [first = '', ...entries] = listed.split('\n').filter((line) => line !== '');
    const [inode = '', , , owner] = first.trim().split(/ +/);
    if (!/^\d+$/.test(inode) || owner === undefined) throw new SettingRefused(setting, 'unreadable');
    return {
        inode,
        allowsOthers: entries.some((line) => {
            const entry = ACL_ENTRY.exec(line);
            if (entry === null) throw new SettingRefused(setting, 'unreadable');
            return entry[2] === 'allow' && entry[1] !== `user:${owner}`;
        }),
    };
}

/**
 * The descriptor of the file a setting names, judged before anything is read of it, null where there is none: opened without waiting, a FIFO
 * being no file; a secret's without following a link, refused, and refused where another than its owner may reach it -- another owner, a
 * permission of its group's or others', an ACL that allows another, listed before the open and of the descriptor's file by its inode.
 */
export function judgedFile(setting: string, path: string, kind: FileKind): number | null {
    const acl = kind === 'secret' ? aclOf(setting, path) : undefined;
    let descriptor: number;
    try {
        descriptor = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | (kind === 'secret' ? fs.constants.O_NOFOLLOW : 0));
    } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        if (code === 'ENOENT') return null;
        throw new SettingRefused(setting, code === 'ELOOP' && kind === 'secret' ? 'linked' : 'unreadable');
    }
    try {
        const stat = fs.fstatSync(descriptor);
        if (!stat.isFile()) throw new SettingRefused(setting, 'unreadable');
        if (kind === 'secret' && (stat.uid !== process.getuid?.() || (stat.mode & REACHED_BY_OTHERS) !== 0)) throw new SettingRefused(setting, 'exposed');
        if (stat.size > FILE_MOST_BYTES) throw new SettingRefused(setting, 'malformed');
        if (acl === null || (acl !== undefined && acl.inode !== String(stat.ino))) throw new SettingRefused(setting, 'unreadable');
        if (acl?.allowsOthers === true) throw new SettingRefused(setting, 'exposed');
        return descriptor;
    } catch (error) {
        fs.closeSync(descriptor);
        throw error instanceof SettingRefused ? error : new SettingRefused(setting, 'unreadable');
    }
}

/** The bytes of the file a setting names, read from the descriptor it was judged on (judgedFile), never past its bound; null where there is none. */
export function settingFileBytes(setting: string, path: string, kind: FileKind): Buffer | null {
    const descriptor = judgedFile(setting, path, kind);
    if (descriptor === null) return null;
    try {
        const bytes = Buffer.alloc(FILE_MOST_BYTES + 1);
        let length = 0;
        for (let read = -1; read !== 0 && length < bytes.length; length += read) read = fs.readSync(descriptor, bytes, length, bytes.length - length, null);
        if (length > FILE_MOST_BYTES) throw new SettingRefused(setting, 'malformed');
        return bytes.subarray(0, length);
    } catch (error) {
        throw error instanceof SettingRefused ? error : new SettingRefused(setting, 'unreadable');
    } finally {
        fs.closeSync(descriptor);
    }
}

/** Its text, as UTF-8. */
export const settingFileText = (setting: string, path: string, kind: FileKind): string | null => settingFileBytes(setting, path, kind)?.toString('utf8') ?? null;

/** A secret's one line, from the file a setting names, the newline it may end with taken off; the setting refused by its name otherwise. */
export function secretFileLine(setting: string, path: string | undefined): string {
    if (path === undefined || path === '') throw new SettingRefused<FileReason | 'missing'>(setting, 'missing');
    const text = settingFileText(setting, path, 'secret');
    if (text === null) throw new SettingRefused(setting, 'unreadable');
    const line = text.replace(/\r?\n$/, '');
    if (line === '') throw new SettingRefused<FileReason | 'missing'>(setting, 'missing');
    if (/[\r\n]/.test(line)) throw new SettingRefused(setting, 'malformed');
    return line;
}

/** A file a setting names: the setting, and the path it holds. */
export type NamedFile = { readonly setting: string; readonly path: string };

/** The text of a file a setting names, one that is not there refused. */
function textOf(file: NamedFile, kind: FileKind): string {
    const text = settingFileText(file.setting, file.path, kind);
    if (text === null) throw new SettingRefused(file.setting, 'unreadable');
    return text;
}

/** A file's certificates, by the setting that names it. */
type Held = { readonly setting: string; readonly certificates: readonly X509Certificate[] };

/**
 * The certificates a PEM text holds and nothing else of its form, each one the start's walk reads (readOf), or its setting's refusal: their
 * dates are the chain's to judge, as a handshake judges those it uses.
 */
function certificatesOf(file: NamedFile): Held {
    let found: X509Certificate[] = [];
    const text = textOf(file, 'public');
    try {
        found = [...text.matchAll(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g)].map(([pem]) => new X509Certificate(pem));
    } catch {
        // refused below, as a text that holds none
    }
    if (found.length === 0 || found.length !== text.split('-----BEGIN').length - 1 || found.some((each) => readOf(each) === null)) throw new SettingRefused(file.setting, 'malformed');
    return { setting: file.setting, certificates: found };
}

/** Certificates as TLS takes them all, however their file parts one from the next. */
const pemOf = (certificates: readonly X509Certificate[]): string => certificates.map(String).join('');

/** Whether `issuer` issued and signed `certificate`: its name the one the certificate names as its issuer, as a handshake compares two, and its signature. Whether it may is checkChain's. */
const issued = (certificate: X509Certificate, issuer: X509Certificate): boolean => named(certificate, issuer) && certificate.verify(issuer.publicKey);

/** The kinds of key each signature's algorithm is made with, as OpenSSL ties a signature to its key; an algorithm named by none, any. */
const SIGNED_BY: ReadonlyArray<readonly [RegExp, readonly string[]]> = [[/rsa/i, ['rsa', 'rsa-pss']], [/ecdsa/i, ['ec']], [/^dsa|dsa_with|dsaWith/i, ['dsa']],
    [/ed25519/i, ['ed25519']], [/ed448/i, ['ed448']]];

/**
 * A root, as a handshake takes a trust anchor without verifying its own signature (X509_self_signed): a certificate that names itself its
 * issuer, its authority's key identifier none or its own, its signature's algorithm of its key's kind.
 */
function isRoot(certificate: X509Certificate): boolean {
    const read = readOf(certificate);
    const kinds = SIGNED_BY.find(([name]) => name.test(certificate.signatureAlgorithm ?? ''))?.[1];
    return read !== null && read.issuer === read.subject && (read.authorityKeyId === null || read.keyId === null || read.authorityKeyId === read.keyId)
        && (kinds === undefined || kinds.includes(certificate.publicKey.asymmetricKeyType ?? ''));
}

/** Within its dates as the process starts. */
const current = (certificate: X509Certificate, now: number): boolean => certificate.validFromDate.getTime() <= now && certificate.validToDate.getTime() >= now;

/** The names OpenSSL gives a signature made with MD2, MD4, MD5, MDC-2, SHA-0, SHA-1 or RIPEMD-160, whatever its key: a handshake verifies none at its level. */
const WEAK_DIGEST = /md[245]|mdc2|sha1|sha(?![0-9])|ripemd/i;

/**
 * RSASSA-PSS's OID, whose digest is in its parameters, SHA-1 where they name none (RFC 4055); the strong digests', those of SHA-2 and SHA-3,
 * of SM3, and of RSA's signatures over SHA-2, which OpenSSL takes for their digests; id-ecPublicKey's; a subject's and an authority's key ids.
 */
const RSASSA_PSS = '2a864886f70d01010a';
const STRONG_DIGEST_IDS = new Set([...['01', '02', '03', '04', '05', '06', '07', '08', '09', '0a'].map((last) => `6086480165030402${last}`),
    ...['0b', '0c', '0d', '0e', '0f', '10'].map((last) => `2a864886f70d0101${last}`), '2a811ccf55018311']);
const EC_PUBLIC_KEY = '2a8648ce3d0201';
const [SUBJECT_KEY_ID, AUTHORITY_KEY_ID] = ['551d0e', '551d23'];

/**
 * The fewest bytes of an RSA signature, its signer's modulus, and the most of an ECDSA or DSA signature's two numbers, its signer's order,
 * under which its key is certainly under the handshake's level, 112 bits: a modulus of 1963 bits, an order of 224.
 */
const RSA_SIGNATURE_LEAST_BYTES = 246;
const ORDER_SIGNATURE_MOST_BYTES = 24;

/** An element of BER, which a certificate's parser reads: its tag (class, form and a number under 31), where it starts, where its content starts and ends, and where the element after it starts. */
type Element = { readonly tag: number; readonly head: number; readonly start: number; readonly end: number; readonly after: number };

/** The deepest a walk goes in elements of indefinite length, each within the one before: past it, the bytes are no certificate's to judge. */
const DEPTH_MOST = 1000;

/**
 * The element at `at` as BER encodes it -- a tag's number in one byte or in the bytes after it, a length short, long in any number of bytes,
 * or, for a constructed one, indefinite to its end of contents --, or none where the bytes hold none. DER is one of its forms.
 */
function elementAt(der: Uint8Array, at: number, depth = 0): Element | null {
    if (at >= der.length || depth > DEPTH_MOST) return null;
    let number = der[at]! & 0x1f;
    let cursor = at + 1;
    if (number === 0x1f) {
        number = 0;
        do {
            if (cursor >= der.length || number > 0xffffff) return null;
            number = number * 128 + (der[cursor]! & 0x7f);
        } while ((der[cursor++]! & 0x80) !== 0);
    }
    const tag = (der[at]! & 0xe0) | Math.min(number, 0x1f);
    if (cursor >= der.length) return null;
    const first = der[cursor++]!;
    if (first === 0x80) {
        if ((tag & 0x20) === 0) return null;
        for (let inner = cursor; ;) {
            if (inner + 2 > der.length) return null;
            if (der[inner] === 0 && der[inner + 1] === 0) return { tag, head: at, start: cursor, end: inner, after: inner + 2 };
            const child = elementAt(der, inner, depth + 1);
            if (child === null) return null;
            inner = child.after;
        }
    }
    let length = first;
    if (first > 0x80) {
        length = 0;
        for (let i = 0; i < first - 0x80; i++) {
            length = length * 256 + (der[cursor + i] ?? 0x100);
            if (length > der.length) return null;
        }
        cursor += first - 0x80;
    }
    return first === 0xff || cursor + length > der.length ? null : { tag, head: at, start: cursor, end: cursor + length, after: cursor + length };
}

/** The elements inside a constructed one, in order; none where one of them cannot be read. */
function childrenOf(der: Uint8Array, parent: Element | null): Element[] | null {
    if (parent === null) return null;
    const found: Element[] = [];
    for (let cursor = parent.start; cursor < parent.end;) {
        const child = elementAt(der, cursor);
        if (child === null || child.after > parent.end) return null;
        found.push(child);
        cursor = child.after;
    }
    return found;
}

const hexOf = (der: Uint8Array, element: Element | undefined): string => (element === undefined ? '' : Buffer.from(der.subarray(element.start, element.end)).toString('hex'));

/**
 * A certificate as the walk reads it: its issuer's and its subject's names as a handshake compares two, its key's algorithm, its signature's
 * as its body names it and as it stands outside, its signature, and its key ids, a subject's and an authority's, none where it names none.
 */
type Read = {
    readonly issuer: string; readonly subject: string; readonly key: readonly Element[]; readonly signature: readonly Element[]; readonly inner: string;
    readonly outer: string; readonly value: Element; readonly keyId: string | null; readonly authorityKeyId: string | null; readonly der: Uint8Array;
};
const reads = new WeakMap<X509Certificate, Read | null>();

/** The string types a name's value is compared by its text in, as OpenSSL compares them: UTF8, Printable, T61, IA5, Visible, Universal and BMP. */
const STRING_TYPES = new Set([0x0c, 0x13, 0x14, 0x16, 0x1a, 0x1c, 0x1e]);

/** A string's bytes, a constructed one's pieces collected in order; none where a piece cannot be read. */
function collected(der: Uint8Array, value: Element): Buffer | null {
    if ((value.tag & 0x20) === 0) return Buffer.from(der.subarray(value.start, value.end));
    const pieces = (childrenOf(der, value) ?? [null]).map((piece) => (piece === null ? null : collected(der, piece)));
    return pieces.includes(null) ? null : Buffer.concat(pieces as Buffer[]);
}

/** An algorithm as a handshake compares a body's with the signature's (X509_ALGOR_cmp): its OID and its parameters' content. */
const algorithmOf = (der: Uint8Array, parts: readonly Element[]): string => parts.map((part) => `${part.tag & 0xdf}:${hexOf(der, part)}`).join(' ');

/**
 * A value of a name as OpenSSL compares two (X509_NAME_cmp): a string by its text, its pieces collected, as UTF-8, its ASCII spaces trimmed
 * and each run of them one, its ASCII letters lowered; a BIT STRING by its bits; another as encoded. None where it cannot be read.
 */
function canonicalOf(der: Uint8Array, value: Element): unknown {
    const type = value.tag & 0xdf;
    if (STRING_TYPES.has(type)) {
        const bytes = collected(der, value);
        if (bytes === null) return null;
        let text = type === 0x0c ? bytes.toString('utf8') : type === 0x1e ? Buffer.from(bytes).swap16().toString('utf16le') : type === 0x1c ? '' : bytes.toString('latin1');
        for (let i = 0; type === 0x1c && i < bytes.length; i += 4) text += String.fromCodePoint(bytes.readUInt32BE(i));
        // The end's run tried where it begins alone: tried from each of its places, a long run costs its length squared.
        return ['text', text.replace(/^[\t\n\v\f\r ]+|(?<=[^\t\n\v\f\r ])[\t\n\v\f\r ]+$/g, '').replace(/[\t\n\v\f\r ]+/g, ' ')
            .replace(/[A-Z]/g, (letter) => letter.toLowerCase())];
    }
    if (value.tag === 0x03 && value.end > value.start) {
        const bits = Buffer.from(der.subarray(value.start, value.end));
        if (bits.length > 1) bits[bits.length - 1]! &= 0xff << (bits[0]! & 7);
        return ['bits', bits.toString('hex')];
    }
    return ['as encoded', Buffer.from(der.subarray(value.head, value.after)).toString('hex')];
}

/** A name as OpenSSL compares two: each of its sets of attributes but an empty one, each attribute its type and its value made canonical, a set's in one order. */
function nameOf(der: Uint8Array, name: Element | undefined): string | null {
    const sets = childrenOf(der, name ?? null);
    if (sets === null) return null;
    const parts: string[][] = [];
    for (const set of sets) {
        const attributes = childrenOf(der, set);
        if (attributes === null) return null;
        const each: string[] = [];
        for (const [type, value] of attributes.map((attribute) => childrenOf(der, attribute) ?? [])) {
            const canonical = value === undefined ? null : canonicalOf(der, value);
            if (canonical === null) return null;
            each.push(JSON.stringify([hexOf(der, type), canonical]));
        }
        if (each.length > 0) parts.push(each.sort());
    }
    return JSON.stringify(parts);
}

/** A certificate read in any BER, once; none where the walk cannot read it, or throws on it, which a start then refuses (certificatesOf). */
function readOf(certificate: X509Certificate): Read | null {
    if (reads.has(certificate)) return reads.get(certificate)!;
    let read: Read | null;
    try {
        read = walked(certificate.raw);
    } catch {
        read = null;
    }
    reads.set(certificate, read);
    return read;
}

/** The walk of a certificate's bytes: its names, its key's algorithm, its signature's two, its signature, its key ids. */
function walked(der: Uint8Array): Read | null {
    const [body, algorithm, value] = childrenOf(der, elementAt(der, 0)) ?? [];
    const fields = childrenOf(der, body ?? null) ?? [];
    const at = fields[0]?.tag === 0xa0 ? 1 : 0;
    const [issuer, subject] = [nameOf(der, fields[at + 2]), nameOf(der, fields[at + 4])];
    const key = childrenOf(der, childrenOf(der, fields[at + 5] ?? null)?.[0] ?? null);
    const [signature, named] = [childrenOf(der, algorithm ?? null), childrenOf(der, fields[at + 1] ?? null)];
    if (issuer === null || subject === null || key === null || signature === null || named === null || value?.tag !== 0x03) return null;
    let [keyId, authorityKeyId]: Array<string | null> = [null, null];
    for (const extension of childrenOf(der, childrenOf(der, fields.slice(at + 6).find((field) => field.tag === 0xa3) ?? null)?.[0] ?? null) ?? []) {
        const parts = childrenOf(der, extension) ?? [];
        const content = childrenOf(der, parts.at(-1) ?? null)?.[0];
        if (hexOf(der, parts[0]) === SUBJECT_KEY_ID) keyId = hexOf(der, content);
        if (hexOf(der, parts[0]) === AUTHORITY_KEY_ID) authorityKeyId = hexOf(der, (childrenOf(der, content ?? null) ?? []).find((part) => part.tag === 0x80)) || null;
    }
    return { issuer, subject, key, signature, inner: algorithmOf(der, named), outer: algorithmOf(der, signature), value, keyId, authorityKeyId, der };
}

/** Whether `certificate` names `issuer` its issuer, as a handshake compares the two names; never where either cannot be read. */
function named(certificate: X509Certificate, issuer: X509Certificate): boolean {
    const [own, its] = [readOf(certificate), readOf(issuer)];
    return own !== null && its !== null && own.issuer === its.subject;
}

/**
 * Why a link's own signature is one the start refuses, or none: an algorithm the handshake verifies none with -- one it knows none of, its
 * body's other than its own, over MD2, MD4, MD5, SHA-0, SHA-1 or RIPEMD-160, RSASSA-PSS's read in any BER, SHA-1 where its parameters name
 * none, any digest but a strong one, a trailer but 1 --; and where no file holds its signer, a key certainly under the handshake's level.
 */
function signatureRefused(certificate: X509Certificate, read: Read, signerOutside: boolean): FileReason | null {
    const name = certificate.signatureAlgorithm;
    if (name === undefined || WEAK_DIGEST.test(name) || read.inner !== read.outer) return 'weak_signature';
    const [id, parameters] = read.signature;
    if (hexOf(read.der, id) === RSASSA_PSS) {
        const members = parameters === undefined ? [] : childrenOf(read.der, parameters);
        if (members === null) return 'weak_signature';
        const [digest] = members[0]?.tag === 0xa0 ? childrenOf(read.der, members[0]) ?? [] : [];
        const [digestId] = childrenOf(read.der, digest ?? null) ?? [];
        if (digestId?.tag !== 0x06 || !STRONG_DIGEST_IDS.has(hexOf(read.der, digestId))) return 'weak_signature';
        const trailer = members.find((member) => member.tag === 0xa3);
        if (trailer !== undefined && hexOf(read.der, childrenOf(read.der, trailer)?.[0]) !== '01') return 'weak_signature';
    }
    return signerOutside && signerSmall(name, read) ? 'weak_key' : null;
}

/** Whether a signature, by its length, is certainly of a key under the handshake's level: an RSA modulus, an ECDSA or DSA order, too short. */
function signerSmall(name: string, read: Read): boolean {
    if (/rsa/i.test(name)) return read.value.end - read.value.start - 1 < RSA_SIGNATURE_LEAST_BYTES;
    if (!/dsa/i.test(name)) return false;
    const numbers = childrenOf(read.der, elementAt(read.der, read.value.start + 1)) ?? [];
    const length = (part: Element) => {
        let start = part.start;
        while (start < part.end - 1 && read.der[start] === 0) start += 1;
        return part.end - start;
    };
    return numbers.length === 2 && numbers.every((part) => length(part) <= ORDER_SIGNATURE_MOST_BYTES);
}

/** Whether a certificate's key is of a curve its parameters write out, which a verifying peer refuses, rather than name (RFC 5480). */
const explicitCurve = (read: Read): boolean => hexOf(read.der, read.key[0]) === EC_PUBLIC_KEY && read.key[1]?.tag === 0x30;

/** The curves of an order under 224 bits, whose keys a handshake of this Node refuses. */
const WEAK_CURVE = /^(?:prime192v[123]|secp(?:112|128|160|192)[rk][12]?|sect(?:113|131|163|193)[rk][12]?|brainpoolP(?:160|192)[rt]1)$/;

/**
 * Whether a certificate's key is certainly under the security level a handshake of this Node runs at, 112 bits: an RSA or DSA modulus
 * under 1536 bits, a DSA divisor under 224, a curve of the order under 224. Any other is left to the handshake.
 */
function weakKey(certificate: X509Certificate): boolean {
    const { asymmetricKeyType: type, asymmetricKeyDetails: details } = certificate.publicKey;
    if (type === 'rsa' || type === 'rsa-pss' || type === 'dsa') return (details?.modulusLength ?? 0) < 1536 || (type === 'dsa' && (details?.divisorLength ?? 0) < 224);
    return type === 'ec' && WEAK_CURVE.test(details?.namedCurve ?? '');
}

/** A link of a chain: its certificate, the setting of the file it came from, and whether that file is the authority file a peer trusts. */
type Link = { readonly certificate: X509Certificate; readonly setting: string; readonly trusted: boolean };

/**
 * The chain a handshake builds from the certificate file's leaf: each issuer looked for in the authority file first, then among the
 * certificate file's others, one within its dates before one past them, up to a root of the authority file; a certificate of either file
 * no link needs is left out, as a peer leaves it.
 */
function chainOf(own: Held, authorities: Held | null): Link[] {
    const now = Date.now();
    const leaf = own.certificates[0]!;
    // The leaf the authority file holds, byte for byte, a root: the chain a handshake builds is that one certificate, trusted.
    if (isRoot(leaf) && authorities?.certificates.some((each) => each.raw.equals(leaf.raw)) === true) return [{ certificate: leaf, setting: own.setting, trusted: true }];
    const links: Link[] = [{ certificate: leaf, setting: own.setting, trusted: false }];
    const issuerIn = (pool: readonly X509Certificate[], top: X509Certificate) => {
        const found = pool.filter((each) => links.every((link) => link.certificate !== each) && issued(top, each));
        return found.find((each) => current(each, now)) ?? found[0];
    };
    for (let top = links[0]!; !(top.trusted && isRoot(top.certificate));) {
        const trusted = authorities === null ? undefined : issuerIn(authorities.certificates, top.certificate);
        const next = trusted ?? (isRoot(top.certificate) ? undefined : issuerIn(own.certificates.slice(1), top.certificate));
        if (next === undefined) break;
        top = { certificate: next, setting: next === trusted ? authorities!.setting : own.setting, trusted: next === trusted };
        links.push(top);
    }
    return links;
}

/**
 * A chain held to its peers' handshake and the start's own level: each link in its dates; each issuer but its anchor (a channel's root of its
 * authority file or the leaf it holds, a listener's top root) an authority; no small key; no signature refused (signatureRefused) and no curve
 * written out but the anchor's own; a left-out certificate naming the top's issuer, or holding the key that signed it: a link not signed by it.
 */
function checkChain(links: readonly Link[], own: Held, authorities: Held | null): void {
    const now = Date.now();
    const top = links.at(-1)!;
    const anchored = isRoot(top.certificate) && (authorities === null || top.trusted);
    for (const [i, { certificate, setting }] of links.entries()) {
        const anchor = anchored && i === links.length - 1;
        const read = readOf(certificate)!;
        if (certificate.validToDate.getTime() < now) throw new SettingRefused(setting, 'expired');
        if (certificate.validFromDate.getTime() > now) throw new SettingRefused(setting, 'not_yet_valid');
        if (i > 0 && !anchor && !certificate.ca) throw new SettingRefused(setting, 'not_an_authority');
        if (weakKey(certificate)) throw new SettingRefused(setting, 'weak_key');
        const refused = anchor ? null : signatureRefused(certificate, read, i === links.length - 1);
        if (refused !== null) throw new SettingRefused(setting, refused);
        if (!anchor && explicitCurve(read)) throw new SettingRefused(setting, 'explicit_curve');
    }
    if (anchored) return;
    const left = own.certificates.filter((each) => links.every((link) => link.certificate !== each));
    if (left.some((each) => named(top.certificate, each) || top.certificate.verify(each.publicKey))) throw new SettingRefused(own.setting, 'not_a_chain');
    if (authorities !== null) throw new SettingRefused(authorities.setting, authorities.certificates.some(isRoot) ? 'another_authority' : 'no_root');
}

/** What TLS takes of an identity: its key and its chain; on a channel the authorities its peer's chain ends at, on a listener its chain's top. */
export type TlsIdentity = { readonly key: string; readonly cert: string };
export type ChannelIdentity = TlsIdentity & { readonly ca: string };
export type ListenerIdentity = TlsIdentity & { readonly top: string };

/**
 * A TLS identity from the files its settings name, or the first refused: the certificate file's chain, its leaf the service's `name`; the key
 * file's key, the leaf's; the authority file's certificates; the chain as a handshake builds and checks it (chainOf, checkChain). A listener,
 * its clients' roots their own, names no authority file, its leaf the host's `name` as such a client checks it, its chain's top carried.
 */
export function tlsIdentity(files: { readonly cert: NamedFile; readonly key: NamedFile; readonly ca: NamedFile }, name: string): ChannelIdentity;
export function tlsIdentity(files: { readonly cert: NamedFile; readonly key: NamedFile }, name: string): ListenerIdentity;
export function tlsIdentity(files: { readonly cert: NamedFile; readonly key: NamedFile; readonly ca?: NamedFile }, name: string): ChannelIdentity | ListenerIdentity {
    const chain = certificatesOf(files.cert);
    const leaf = chain.certificates[0] as X509Certificate;
    // A URL's host, an address's brackets aside, held to the leaf as a verifying client of this Node holds it.
    const served = files.ca !== undefined ? leaf.toLegacyObject().subject?.CN === name
        : checkServerIdentity(name.replace(/^\[(.*)\]$/u, '$1'), leaf.toLegacyObject() as PeerCertificate) === undefined;
    if (!served) throw new SettingRefused(files.cert.setting, 'another_service');
    const key = textOf(files.key, 'secret');
    let parsed: KeyObject;
    try {
        parsed = createPrivateKey(key);
    } catch {
        throw new SettingRefused(files.key.setting, 'malformed');
    }
    if (!leaf.checkPrivateKey(parsed)) throw new SettingRefused(files.key.setting, 'another_key');
    const authorities = files.ca === undefined ? null : certificatesOf(files.ca);
    const links = chainOf(chain, authorities);
    checkChain(links, chain, authorities);
    const cert = pemOf(chain.certificates);
    return authorities === null ? { key, cert, top: pemOf([links.at(-1)!.certificate]) } : { key, cert, ca: pemOf(authorities.certificates) };
}

/** An identity as a service holds it: a channel's with its authorities, a listener's with its chain's top. */
type HeldIdentity = { readonly key: string | Uint8Array; readonly cert: string | Uint8Array } & ({ readonly ca: string | Uint8Array } | { readonly top: string });

/** How long a start waits on the handshake it makes with itself, in memory: past it, refused. */
const HANDSHAKE_MOST_MS = 5_000;

/** Why a context or a handshake refused an identity: a key or a signature under the security level, else the handshake's refusal. */
function handshakeReason(error: unknown): FileReason {
    const text = error instanceof Error ? error.message : '';
    return /key too small/i.test(text) ? 'weak_key' : /md too weak/i.test(text) ? 'weak_signature' : 'refused_by_handshake';
}

/**
 * The handshake its peers make, made by an identity with itself at the start, in memory, no listener and no network: a channel's chain
 * presented by a server and by a client, each verified by the other end against the authority file; a listener's verified by its client as
 * a verifying client does, from its chain's top. Refused by the certificate file's setting where an end refuses.
 */
export function heldToItsHandshake(identity: HeldIdentity, setting: string): Promise<void> {
    const text = (part: string | Uint8Array) => (typeof part === 'string' ? part : Buffer.from(part));
    const [key, cert] = [text(identity.key), text(identity.cert)];
    const ca = 'ca' in identity ? text(identity.ca) : undefined;
    return new Promise<void>((resolve, reject) => {
        let server: ReturnType<typeof createServer>;
        try {
            server = createServer({ key, cert, ...(ca === undefined ? {} : { ca, requestCert: true }), rejectUnauthorized: false });
        } catch (error) {
            reject(new SettingRefused(setting, handshakeReason(error)));
            return;
        }
        const [near, far] = duplexPair();
        let accepted: TLSSocket | null = null;
        let client: TLSSocket | null = null;
        let connected = false;
        const finish = (error?: unknown) => {
            clearTimeout(timer);
            for (const end of [accepted, client, near, far]) end?.destroy();
            if (error === undefined) resolve();
            else reject(new SettingRefused(setting, handshakeReason(error)));
        };
        const timer = setTimeout(() => finish(new Error('the handshake past its bound')), HANDSHAKE_MOST_MS);
        const settle = () => {
            if (accepted === null || client === null || !connected) return;
            finish(!client.authorized || (ca !== undefined && !accepted.authorized) ? new Error('an end not authorized') : undefined);
        };
        server.on('secureConnection', (socket: TLSSocket) => { accepted = socket; settle(); });
        server.on('tlsClientError', (error: Error) => finish(error));
        server.emit('connection', near);
        try {
            client = connect({
                socket: far, rejectUnauthorized: false, checkServerIdentity: () => undefined,
                ...(ca === undefined ? { ca: (identity as { readonly top: string }).top, allowPartialTrustChain: true } : { key, cert, ca }),
            });
        } catch (error) {
            finish(error);
            return;
        }
        client.on('secureConnect', () => { connected = true; settle(); });
        client.on('error', (error: Error) => finish(error));
    });
}
