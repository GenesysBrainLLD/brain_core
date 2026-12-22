// The masker's secret store, without a TEE: what the masker loads its keys from at its start, the
// JSON document `gbsecrets/1` (MASKER_SECRETS_FORMAT), read from any text source or from the file MASKER_SECRETS_FILE_ENV names, that
// file judged as every file a setting names is (packages/masker-wire, settingFiles.ts) and refused by the setting with the judgment's
// reason. It holds the environment the masker serves (gbkey/1's `env`); its P-256 key pairs as private JWKs, several of each use, each
// in service or retired -- the key the envelopes are sealed to (`ingress-p256`) and the key that signs a reply's head
// (`reply-sign-p256`), the one that signs named by `replySigner` --; the rings of K_wrap and K_cont (keyring.ts); and the certificates
// the start's check verifies (start.ts). An entry's kid is its key's: an RFC 7638 thumbprint for a key pair, keyring.ts's HMAC for a
// symmetric key. A private key is read from its d alone, and the public key the library computes from it is held to the one written:
// the runtimes part ways on a JWK whose public part is another key's. Its refusals: secrets_malformed, secrets_kid_mismatch. load()
// returns a promise, for a store's source may be a network call. No module logs.

import { createPrivateKey, type JsonWebKey, type KeyObject } from 'node:crypto';
import {
    ENVS, USES, decodeBase64url, ecPublicKey, encodeBase64url, isKid, thumbprint, type EcPublicJwk, type Env, type Use,
} from '../../../../packages/anchor/src/index.ts';
import { FILE_MOST_BYTES, SettingRefused, settingFileBytes } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { WRAP_KID_LABEL } from './gbwrap.ts';
import { CONTINUATION_KID_LABEL, SYMMETRIC_KEY_BYTES, symmetricKid, symmetricRing, type SymmetricKey, type SymmetricRing } from './keyring.ts';
import { MASKER_SECRETS_FILE_ENV, MASKER_SECRETS_FORMAT } from './types.ts';

/** Whether a key pair serves, or is kept retired: a retired key is known by its kid and used for nothing. */
export type KeyState = 'in_service' | 'retired';
export const KEY_STATES: readonly KeyState[] = Object.freeze(['in_service', 'retired']);

/** One of the masker's key pairs, as loaded. */
export type MaskerKey = {
    readonly use: Use;
    readonly kid: string;
    readonly state: KeyState;
    readonly privateKey: KeyObject;
    readonly publicJwk: EcPublicJwk;
};

/** What the masker starts from. */
export type MaskerSecrets = {
    readonly env: Env;
    readonly keys: Readonly<Record<Use, readonly MaskerKey[]>>;
    /** The kid of the reply-signing key that signs; the start's check requires it in service and certified. */
    readonly replySigner: string;
    readonly wrapKeys: SymmetricRing;
    readonly continuationKeys: SymmetricRing;
    readonly certificates: readonly string[];
};

/** Where the masker's secrets come from: a promise, for a store's source may be a network call. */
export interface SecretStore {
    load(): Promise<MaskerSecrets>;
}

export type SecretsCode = 'secrets_malformed' | 'secrets_kid_mismatch';

/** A store the masker will not start from, with its code. The detail names a member, never a key's bytes. */
export class SecretsRefused extends Error {
    readonly code: SecretsCode;
    constructor(code: SecretsCode, detail: string) {
        super(`${code}: ${detail}`);
        this.name = 'SecretsRefused';
        this.code = code;
    }
}

function refuse(code: SecretsCode, detail: string): never {
    throw new SecretsRefused(code, detail);
}

// ---------------------------------------------------------------- the document

/** A private JWK as the document holds it: a P-256 key's RFC 7638 members and `d`, nothing else. */
export type PrivateJwk = { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string; readonly d: string };
export type KeyEntry = { readonly kid: string; readonly state: KeyState; readonly jwk: PrivateJwk };
export type RingDocument = { readonly current: string; readonly keys: readonly { readonly kid: string; readonly key: string }[] };

/** The document `gbsecrets/1`. */
export type SecretsDocument = {
    readonly format: typeof MASKER_SECRETS_FORMAT;
    /** Free text for whoever opens the file: the provisioning tool marks its output TEST MATERIAL ONLY here. */
    readonly note?: string;
    readonly env: Env;
    readonly keys: Readonly<Record<Use, readonly KeyEntry[]>>;
    readonly replySigner: string;
    readonly wrapKeys: RingDocument;
    readonly continuationKeys: RingDocument;
    readonly certificates: readonly string[];
};

/** The longest note a document holds. */
export const MAX_NOTE_CHARS = 1024;
/** The longest certificate text a document holds; a gbkey/1 certificate is about 600 characters. */
export const MAX_CERTIFICATE_CHARS = 8192;
const TOP_MEMBERS = ['certificates', 'continuationKeys', 'env', 'format', 'keys', 'replySigner', 'wrapKeys'] as const;

type Json = Record<string, unknown>;

function object(value: unknown, at: string): Json {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) refuse('secrets_malformed', `${at} is an object`);
    return value as Json;
}

function members(value: Json, required: readonly string[], optional: readonly string[], at: string): void {
    for (const name of required) if (!Object.hasOwn(value, name)) refuse('secrets_malformed', `${at} lacks ${name}`);
    for (const name of Object.keys(value)) {
        if (!required.includes(name) && !optional.includes(name)) refuse('secrets_malformed', `${at} holds ${name}, which gbsecrets/1 does not name`);
    }
}

function list(value: unknown, at: string): readonly unknown[] {
    if (!Array.isArray(value)) refuse('secrets_malformed', `${at} is a list`);
    return value;
}

function kidAt(value: unknown, at: string): string {
    if (!isKid(value)) refuse('secrets_malformed', `${at} is a kid, the base64url of 32 bytes`);
    return value;
}

function coordinate(value: unknown, at: string): string {
    if (decodeBase64url(value, 32) === null) refuse('secrets_malformed', `${at} is the base64url of 32 bytes`);
    return value as string;
}

// A P-256 private key's PKCS#8 text with no public part, before its 32 bytes (an RFC 5915 key inside RFC 5208): the library
// computes the public key from d alone.
const PKCS8_P256_PREFIX = Buffer.from('3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420', 'hex');
// The order of P-256's group. A private scalar is from 1 to n - 1, checked here before any library reads it: outside
// that range the libraries part ways -- BoringSSL refuses n + 1, which OpenSSL takes, and Node 24.24.0 leaves an error
// behind for 0 and for n that fails the next call (measured).
const P256_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

/** A P-256 private key and its public JWK, checked to be one key: the public key its d gives, in its one text, is the one written. */
function keyPair(value: unknown, use: Use, at: string): { readonly privateKey: KeyObject; readonly publicJwk: EcPublicJwk } {
    const jwk = object(value, at);
    members(jwk, ['crv', 'd', 'kty', 'x', 'y'], [], at);
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-256') refuse('secrets_malformed', `${at} is an EC P-256 key, as ${use} is`);
    const publicJwk: EcPublicJwk = { kty: 'EC', crv: 'P-256', x: coordinate(jwk.x, `${at}.x`), y: coordinate(jwk.y, `${at}.y`) };
    // A P-256 public part in the anchor's one grammar of a P-256 key, below the field's prime and on the curve, before any
    // library reads the pair.
    if (ecPublicKey(publicJwk) === null) refuse('secrets_malformed', `${at} is a P-256 key below the field's prime, a point of the curve`);
    const d = Buffer.from(decodeBase64url(coordinate(jwk.d, `${at}.d`), 32) as Uint8Array);
    const scalar = BigInt(`0x${d.toString('hex')}`);
    if (scalar === 0n || scalar >= P256_ORDER) refuse('secrets_malformed', `${at}.d is a P-256 scalar from 1 to n - 1`);
    let privateKey: KeyObject;
    let given: JsonWebKey;
    try {
        privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_P256_PREFIX, d]), format: 'der', type: 'pkcs8' });
        given = privateKey.export({ format: 'jwk' });
    } catch {
        refuse('secrets_malformed', `${at} is not a key node:crypto imports`);
    }
    // The public part written is the one d gives, in its one text: a pair that is two keys is refused alike on every runtime.
    if (given.x !== publicJwk.x || given.y !== publicJwk.y) refuse('secrets_kid_mismatch', `${at}: the private key is not the one its public part names`);
    return { privateKey, publicJwk };
}

/** The key pairs of a use, each entry checked: its grammar, its state, its pair one key, its kid the key's thumbprint. */
export function readKeyEntries(value: unknown, use: Use, at: string): MaskerKey[] {
    const out: MaskerKey[] = [];
    list(value, at).forEach((item, i) => {
        const where = `${at}[${i}]`;
        const entry = object(item, where);
        members(entry, ['jwk', 'kid', 'state'], [], where);
        const kid = kidAt(entry.kid, `${where}.kid`);
        if (!KEY_STATES.includes(entry.state as KeyState)) refuse('secrets_malformed', `${where}.state is in_service or retired`);
        const { privateKey, publicJwk } = keyPair(entry.jwk, use, `${where}.jwk`);
        if (thumbprint(publicJwk) !== kid) refuse('secrets_kid_mismatch', `${where}: ${kid} is not the thumbprint of its key`);
        if (out.some((k) => k.kid === kid)) refuse('secrets_malformed', `${at} holds ${kid} twice`);
        out.push({ use, kid, state: entry.state as KeyState, privateKey, publicJwk });
    });
    return out;
}

/** A ring's document read into a ring, each kid checked against its key under the ring's label. */
export function readRing(value: unknown, label: string, at: string): SymmetricRing {
    const doc = object(value, at);
    members(doc, ['current', 'keys'], [], at);
    const keys: SymmetricKey[] = [];
    list(doc.keys, `${at}.keys`).forEach((item, i) => {
        const where = `${at}.keys[${i}]`;
        const entry = object(item, where);
        members(entry, ['key', 'kid'], [], where);
        const kid = kidAt(entry.kid, `${where}.kid`);
        const key = decodeBase64url(entry.key, SYMMETRIC_KEY_BYTES);
        if (key === null) refuse('secrets_malformed', `${where}.key is the base64url of ${SYMMETRIC_KEY_BYTES} bytes`);
        if (symmetricKid(key, label) !== kid) refuse('secrets_kid_mismatch', `${where}: ${kid} is not the kid of its key under "${label}"`);
        if (keys.some((k) => k.kid === kid)) refuse('secrets_malformed', `${at} holds ${kid} twice`);
        keys.push({ kid, key });
    });
    if (keys.length === 0) refuse('secrets_malformed', `${at} holds a key`);
    const current = kidAt(doc.current, `${at}.current`);
    if (!keys.some((k) => k.kid === current)) refuse('secrets_malformed', `${at}.current is one of its keys`);
    return symmetricRing(label, keys, current);
}

/**
 * Whether a JSON text names a member twice in one object: JSON.parse keeps the last in silence, so a document holding two
 * keys under one name would load the second and never check the first. Run on a text JSON.parse has read: between a
 * member's name and its colon there is nothing but JSON's whitespace.
 */
function namesAMemberTwice(text: string): boolean {
    const open: (Set<string> | null)[] = [];
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '"') {
            let end = i + 1;
            while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
            let after = end + 1;
            while (text[after] === ' ' || text[after] === '\n' || text[after] === '\r' || text[after] === '\t') after += 1;
            const names = open[open.length - 1];
            if (text[after] === ':' && names) {
                const name = JSON.parse(text.slice(i, end + 1)) as string;
                if (names.has(name)) return true;
                names.add(name);
            }
            i = end;
        } else if (c === '{') {
            open.push(new Set());
        } else if (c === '[') {
            open.push(null);
        } else if (c === '}' || c === ']') {
            open.pop();
        }
    }
    return false;
}

/**
 * Whether a key is one of the patterns the published test keys are made of -- one byte repeated, or bytes that rise by one
 * (custody/vectors.json's K_wrap and K_cont keys) --, which a production document refuses. A random key is neither, but
 * with odds no deployment meets.
 */
function patterned(key: Uint8Array): boolean {
    return key.every((b) => b === key[0]) || key.every((b, i) => i === 0 || b === ((key[i - 1] + 1) & 0xff));
}

/** The secrets a `gbsecrets/1` text holds, every entry checked; or a SecretsRefused. */
export function parseSecrets(text: string): MaskerSecrets {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        refuse('secrets_malformed', 'the document is not JSON');
    }
    if (namesAMemberTwice(text)) refuse('secrets_malformed', 'the document names a member twice in one object');
    const doc = object(value, 'the document');
    members(doc, TOP_MEMBERS, ['note'], 'the document');
    if (doc.format !== MASKER_SECRETS_FORMAT) refuse('secrets_malformed', `format is ${MASKER_SECRETS_FORMAT}`);
    if (doc.note !== undefined && (typeof doc.note !== 'string' || doc.note.length > MAX_NOTE_CHARS)) refuse('secrets_malformed', `note is text of at most ${MAX_NOTE_CHARS} characters`);
    if (!ENVS.includes(doc.env as Env)) refuse('secrets_malformed', `env is one of ${ENVS.join(', ')}`);
    const byUse = object(doc.keys, 'keys');
    members(byUse, USES, [], 'keys');
    const keys = Object.fromEntries(USES.map((use) => [use, readKeyEntries(byUse[use], use, `keys.${use}`)])) as Record<Use, MaskerKey[]>;
    const seen = new Set<string>();
    for (const use of USES) {
        for (const k of keys[use]) {
            if (seen.has(k.kid)) refuse('secrets_malformed', `the key ${k.kid} serves two uses: a key serves one`);
            seen.add(k.kid);
        }
    }
    const replySigner = kidAt(doc.replySigner, 'replySigner');
    const wrapKeys = readRing(doc.wrapKeys, WRAP_KID_LABEL, 'wrapKeys');
    const continuationKeys = readRing(doc.continuationKeys, CONTINUATION_KID_LABEL, 'continuationKeys');
    for (const key of wrapKeys.keys.values()) {
        for (const other of continuationKeys.keys.values()) {
            if (Buffer.from(key).equals(other)) refuse('secrets_malformed', 'a key is in both rings: a key serves one');
        }
    }
    if (doc.env === 'prod') {
        for (const [name, ring] of [['wrapKeys', wrapKeys], ['continuationKeys', continuationKeys]] as const) {
            for (const key of ring.keys.values()) if (patterned(key)) refuse('secrets_malformed', `${name} holds a test key's pattern in a prod document`);
        }
    }
    const certificates = list(doc.certificates, 'certificates').map((c, i) => {
        if (typeof c !== 'string' || c.length === 0 || c.length > MAX_CERTIFICATE_CHARS) refuse('secrets_malformed', `certificates[${i}] is a gbkey/1 text`);
        return c;
    });
    return Object.freeze({ env: doc.env as Env, keys: Object.freeze(keys), replySigner, wrapKeys, continuationKeys, certificates: Object.freeze(certificates) });
}

/** A store over any source of a `gbsecrets/1` text, the file's or another's. */
export function textSecretStore(read: () => Promise<string>): SecretStore {
    return { load: async () => parseSecrets(await read()) };
}

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** The file's text, read from the descriptor it was judged on, a secret's; refused by the setting that names it, or malformed where it is no UTF-8. */
function readSecretsFile(path: string): string {
    const bytes = settingFileBytes(MASKER_SECRETS_FILE_ENV, path, 'secret');
    if (bytes === null) throw new SettingRefused(MASKER_SECRETS_FILE_ENV, 'unreadable');
    try {
        return strict.decode(bytes);
    } catch {
        refuse('secrets_malformed', 'the secrets file is not UTF-8');
    }
}

/** The development and test store: a `gbsecrets/1` file, judged as a secret's file. */
export function fileSecretStore(path: string): SecretStore {
    return textSecretStore(async () => readSecretsFile(path));
}

/** The file store of the file the environment names (MASKER_SECRETS_FILE_ENV); the caller hands its environment in. */
export function fileSecretStoreFromEnvironment(environment: Readonly<Record<string, string | undefined>>): SecretStore {
    const path = environment[MASKER_SECRETS_FILE_ENV];
    if (typeof path !== 'string' || path === '') throw new SettingRefused(MASKER_SECRETS_FILE_ENV, 'unreadable');
    return fileSecretStore(path);
}

// ---------------------------------------------------------------- writing one

/** A P-256 key pair's entry, its kid computed: what a writer of the document puts in it. */
export function keyEntryOf(privateKey: KeyObject, state: KeyState): KeyEntry {
    const j = privateKey.export({ format: 'jwk' });
    const jwk: PrivateJwk = { kty: 'EC', crv: 'P-256', x: j.x as string, y: j.y as string, d: j.d as string };
    return { kid: thumbprint({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }), state, jwk };
}

/** A ring's document. */
export function ringDocumentOf(ring: SymmetricRing): RingDocument {
    return { current: ring.current, keys: [...ring.keys].map(([kid, key]) => ({ kid, key: encodeBase64url(key) })) };
}

/**
 * The text of a document as a writer leaves it on disk: JSON, one space of indent, a newline at the end. Refused where the store would
 * refuse to read it back: past the bound of a file a setting names (FILE_MOST_BYTES), malformed as the store refuses it, or anything
 * parseSecrets refuses -- a note or a certificate past its bound among them --, the reader's checks run on the very text.
 */
export function secretsText(document: SecretsDocument): string {
    const text = `${JSON.stringify(document, null, 1)}\n`;
    if (Buffer.byteLength(text, 'utf8') > FILE_MOST_BYTES) refuse('secrets_malformed', `the document is past the ${FILE_MOST_BYTES} bytes the file store reads`);
    parseSecrets(text);
    return text;
}
