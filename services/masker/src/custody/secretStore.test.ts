// The secret store: a `gbsecrets/1` file of mode 600 or 400 loads as written; the file is judged as every file a setting names is
// (packages/masker-wire, settingFiles.ts), a link, another user's, one the group or others may reach, no file, a FIFO, which is refused
// without waiting on it, or one past its bound refused by the setting that names it; a document out of its grammar is refused member by
// member; an entry whose kid is not its key's is refused, the pair whose private half is another key's among them; the environment names
// the file; and a refusal names a member, never a key's bytes.

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, generateKeyPairSync } from 'node:crypto';
import fs, { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { USES } from '../../../../packages/anchor/src/index.ts';
import { FILE_MOST_BYTES, SettingRefused } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { WRAP_KID_LABEL } from './gbwrap.ts';
import { CONTINUATION_KID_LABEL, freshSymmetricKey } from './keyring.ts';
import {
    MAX_CERTIFICATE_CHARS, MAX_NOTE_CHARS, SecretsRefused, fileSecretStore, fileSecretStoreFromEnvironment, keyEntryOf, parseSecrets,
    secretsText,
    type SecretsDocument,
} from './secretStore.ts';
import { testMaterial } from './testing/material.ts';
import { MASKER_SECRETS_FILE_ENV } from './types.ts';

type Json = Record<string, unknown>;

/** A document's refusal by its code, its file's by the setting that names it and the reason. */
const codeOfError = (error: unknown): string => {
    if (error instanceof SecretsRefused) return error.code;
    if (error instanceof SettingRefused) return `${error.setting} ${error.reason}`;
    throw error;
};

function codeOf(f: () => unknown): string {
    try {
        f();
        return 'loaded';
    } catch (error) {
        return codeOfError(error);
    }
}

async function loadCode(load: () => Promise<unknown>): Promise<string> {
    try {
        await load();
        return 'loaded';
    } catch (error) {
        return codeOfError(error);
    }
}

/** A refusal of the secrets' file, by the setting that names it. */
const fileRefused = (reason: string): string => `${MASKER_SECRETS_FILE_ENV} ${reason}`;

function withDir<T>(run: (dir: string) => Promise<T>): Promise<T> {
    const dir = mkdtempSync(join(tmpdir(), 'gbsecrets-'));
    return run(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

function writeAt(path: string, text: string | Uint8Array, mode: number): string {
    writeFileSync(path, text);
    chmodSync(path, mode);
    return path;
}

const material = testMaterial(undefined, { inService: { 'ingress-p256': 2 }, retired: { 'reply-sign-p256': 1 } });
const copy = (): Json => JSON.parse(material.text) as Json;
const text = (doc: Json) => JSON.stringify(doc);

test('a well-formed file of mode 600 or 400 loads as written', () => withDir(async (dir) => {
    for (const mode of [0o600, 0o400]) {
        const path = writeAt(join(dir, `secrets-${mode.toString(8)}.json`), material.text, mode);
        const secrets = await fileSecretStore(path).load();
        assert.equal(secrets.env, 'dev');
        for (const use of USES) assert.deepEqual(secrets.keys[use].map((k) => [k.kid, k.state]), material.document.keys[use].map((k) => [k.kid, k.state]), use);
        assert.equal(secrets.replySigner, material.document.replySigner);
        assert.equal(secrets.wrapKeys.current, material.wrapKeys[0].kid);
        assert.deepEqual(secrets.wrapKeys.keys.get(material.wrapKeys[0].kid), material.wrapKeys[0].key);
        assert.equal(secrets.continuationKeys.current, material.continuationKeys[0].kid);
        assert.deepEqual(secrets.certificates, material.document.certificates);
    }
}));

test('@lesson a file that is a link, wherever it leads, another user\'s, or one the group or others may reach: refused, linked or exposed, by the setting that names it', () => withDir(async (dir) => {
    const path = writeAt(join(dir, 'secrets.json'), material.text, 0o600);
    symlinkSync(path, join(dir, 'link.json'));
    assert.equal(await loadCode(() => fileSecretStore(join(dir, 'link.json')).load()), fileRefused('linked'), 'a link to a file of its owner\'s alone');
    for (const mode of [0o640, 0o604, 0o644, 0o660, 0o620, 0o602, 0o610, 0o601, 0o700 | 0o007]) {
        const exposed = writeAt(join(dir, `s-${mode.toString(8)}.json`), material.text, mode);
        assert.equal(await loadCode(() => fileSecretStore(exposed).load()), fileRefused('exposed'), mode.toString(8));
    }
    const owned = fs.fstatSync;
    const { ino, dev } = statSync(path);
    const mocked = mock.method(fs, 'fstatSync', (descriptor: number) => {
        const stat = owned(descriptor);
        return stat.ino === ino && stat.dev === dev ? Object.assign(stat, { uid: stat.uid + 1 }) : stat;
    });
    try {
        assert.equal(await loadCode(() => fileSecretStore(path).load()), fileRefused('exposed'), 'another user\'s');
    } finally {
        mocked.mock.restore();
    }
    assert.equal(await loadCode(() => fileSecretStore(path).load()), 'loaded', 'the control: the same file, this user\'s');
}));

test('@lesson a file that is not there, no regular file -- a directory, a FIFO, refused without waiting on it --, or past its bound: refused by the setting that names it; one not UTF-8, malformed', () => withDir(async (dir) => {
    assert.equal(await loadCode(() => fileSecretStore(join(dir, 'missing.json')).load()), fileRefused('unreadable'));
    mkdirSync(join(dir, 'a-directory'), { mode: 0o700 });
    assert.equal(await loadCode(() => fileSecretStore(join(dir, 'a-directory')).load()), fileRefused('unreadable'));
    execFileSync('mkfifo', ['-m', '600', join(dir, 'a-fifo')]);
    assert.equal(await loadCode(() => fileSecretStore(join(dir, 'a-fifo')).load()), fileRefused('unreadable'));
    const big = writeAt(join(dir, 'big.json'), ' '.repeat(FILE_MOST_BYTES + 1), 0o600);
    assert.equal(await loadCode(() => fileSecretStore(big).load()), fileRefused('malformed'));
    const latin1 = writeAt(join(dir, 'latin1.json'), Uint8Array.from([0x7b, 0x22, 0xe9, 0x22, 0x7d]), 0o600);
    assert.equal(await loadCode(() => fileSecretStore(latin1).load()), 'secrets_malformed');
}));

test('a document out of its grammar is refused, member by member; the control, the document as written, loads', () => {
    assert.equal(codeOf(() => parseSecrets(material.text)), 'loaded');
    const variants: [string, (d: Json) => unknown][] = [
        ['not JSON', () => '{'],
        ['a list', () => [copy()]],
        ...['format', 'env', 'keys', 'replySigner', 'wrapKeys', 'continuationKeys', 'certificates'].map((m): [string, (d: Json) => unknown] => [`no ${m}`, (d) => { delete d[m]; return d; }]),
        ['a member gbsecrets/1 does not name', (d) => ({ ...d, extra: 1 })],
        ['another format', (d) => ({ ...d, format: 'gbsecrets/2' })],
        ['an environment of no certificate', (d) => ({ ...d, env: 'production' })],
        ['a note past 1024 characters', (d) => ({ ...d, note: 'x'.repeat(1025) })],
        ['keys without a use', (d) => { delete (d.keys as Json)['reply-sign-p256']; return d; }],
        ['keys with a use gbkey/1 does not name', (d) => ({ ...d, keys: { ...(d.keys as Json), 'sign-ed25519': [] } })],
        ['an entry with a member more', (d) => { ((d.keys as Json)['ingress-p256'] as Json[])[0].note = 'x'; return d; }],
        ['an entry in no state', (d) => { ((d.keys as Json)['ingress-p256'] as Json[])[0].state = 'active'; return d; }],
        ['a JWK with a member more', (d) => { (((d.keys as Json)['ingress-p256'] as Json[])[0].jwk as Json).use = 'sig'; return d; }],
        ['a coordinate of 31 bytes', (d) => { (((d.keys as Json)['ingress-p256'] as Json[])[0].jwk as Json).d = Buffer.alloc(31, 1).toString('base64url'); return d; }],
        ['a P-256 point off the curve', (d) => {
            const jwk = ((d.keys as Json)['ingress-p256'] as Json[])[0].jwk as Json;
            jwk.y = Buffer.alloc(32, 2).toString('base64url');
            return d;
        }],
        ['a kid twice in a use', (d) => { const list = (d.keys as Json)['ingress-p256'] as Json[]; list[1] = list[0]; return d; }],
        ['one key in two uses', (d) => { ((d.keys as Json)['reply-sign-p256'] as Json[]).push(((d.keys as Json)['ingress-p256'] as Json[])[0]); return d; }],
        ['a ring of no key', (d) => ({ ...d, wrapKeys: { current: (d.wrapKeys as Json).current, keys: [] } })],
        ['a ring whose current is none of its keys', (d) => ({ ...d, wrapKeys: { ...(d.wrapKeys as Json), current: 'A'.repeat(43) } })],
        ['a ring key of 31 bytes', (d) => { ((d.wrapKeys as Json).keys as Json[])[0].key = Buffer.alloc(31).toString('base64url'); return d; }],
        ['one key in both rings', (d) => {
            const k = Buffer.from(((d.wrapKeys as Json).keys as Json[])[0].key as string, 'base64url');
            const kid = freshFrom(k, CONTINUATION_KID_LABEL);
            return { ...d, continuationKeys: { current: kid, keys: [{ kid, key: k.toString('base64url') }] } };
        }],
        ['a reply signer that is no kid', (d) => ({ ...d, replySigner: 'signer' })],
        ['certificates that are no list', (d) => ({ ...d, certificates: 'x.y' })],
        ['an empty certificate', (d) => ({ ...d, certificates: [''] })],
    ];
    for (const [name, change] of variants) {
        const changed = change(copy());
        assert.equal(codeOf(() => parseSecrets(typeof changed === 'string' ? changed : text(changed as Json))), 'secrets_malformed', name);
    }
});

/** The kid a key has under a label, through the ring's own function. */
function freshFrom(key: Uint8Array, label: string): string {
    return freshSymmetricKey(label, () => Uint8Array.from(key)).kid;
}

test('an entry whose kid is not its key\'s is refused: another key\'s thumbprint, a ring key under another kid, a K_cont key in the K_wrap ring', () => {
    const otherKid = keyEntryOf(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey, 'in_service').kid;
    const variants: [string, (d: Json) => Json][] = [
        ['another key\'s thumbprint', (d) => { ((d.keys as Json)['ingress-p256'] as Json[])[0].kid = otherKid; return d; }],
        ['a ring key under another key\'s kid', (d) => { ((d.wrapKeys as Json).keys as Json[])[0].kid = freshSymmetricKey(WRAP_KID_LABEL, (n) => new Uint8Array(n).fill(3)).kid; return d; }],
        ['a K_cont key in the K_wrap ring, under its K_cont kid', (d) => ({ ...d, wrapKeys: d.continuationKeys })],
    ];
    for (const [name, change] of variants) assert.equal(codeOf(() => parseSecrets(text(change(copy())))), 'secrets_kid_mismatch', name);
});

test('@lesson a private key whose public part is another key\'s is refused alike on every runtime: the key read from d alone, the public key it gives held to the one written', () => {
    // Measured: Node 24.21.0 and BoringSSL (the repository's Node) import a private JWK whose x and y are another key's
    // and report them as the key's own, so without the check the masker would hold a key under the thumbprint, and the
    // certificate, of a key it is not; Node 24.22.1, which CI runs, refuses that JWK itself. The store reads the key from
    // d alone, so the outcome is one here and in CI.
    for (const use of USES) {
        const doc = copy();
        const entry = ((doc.keys as Json)[use] as Json[])[0];
        const other = generateKeyPairSync('ec', { namedCurve: 'P-256' });
        const otherJwk = other.publicKey.export({ format: 'jwk' });
        const jwk = entry.jwk as Json;
        jwk.x = otherJwk.x;
        jwk.y = otherJwk.y;
        entry.kid = keyEntryOf(other.privateKey, 'in_service').kid;
        assert.equal(codeOf(() => parseSecrets(text(doc))), 'secrets_kid_mismatch', use);
    }
});

test('@lesson a P-256 private scalar is from 1 to n - 1, refused outside it before any library reads it: there the runtimes part ways', () => {
    // Measured: BoringSSL refuses n + 1 and 2^256 - 1, which OpenSSL takes as the key d mod n; Node 24.22.1 imports 0
    // and n, fails their export, and leaves an error behind that fails the next import. Each is written here beside the
    // public key of d mod n where there is one, so that only the store's own check refuses it on every runtime; the
    // controls run after the refusals, 1 and n - 1, load, so no error was left behind.
    const n = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
    const bytes = (v: bigint) => Buffer.from(v.toString(16).padStart(64, '0'), 'hex');
    const pkcs8 = Buffer.from('3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420', 'hex');
    const withScalar = (d: bigint): string => {
        const doc = copy();
        const list = (doc.keys as Json)['ingress-p256'] as Json[];
        if (d % n !== 0n) {
            const entry = keyEntryOf(createPrivateKey({ key: Buffer.concat([pkcs8, bytes(d % n)]), format: 'der', type: 'pkcs8' }), 'in_service');
            list[0] = { ...entry, jwk: { ...entry.jwk, d: bytes(d).toString('base64url') } };
        } else {
            (list[0].jwk as Json).d = bytes(d).toString('base64url');
        }
        return text(doc);
    };
    for (const [name, d] of [['0', 0n], ['n', n], ['n + 1', n + 1n], ['2^256 - 1', (1n << 256n) - 1n]] as const) {
        assert.equal(codeOf(() => parseSecrets(withScalar(d))), 'secrets_malformed', name);
    }
    for (const [name, d] of [['1', 1n], ['n - 1', n - 1n]] as const) assert.equal(codeOf(() => parseSecrets(withScalar(d))), 'loaded', name);
});

test('a refusal names a member, never a key\'s bytes', () => {
    const doc = copy();
    const ring = doc.wrapKeys as { current: string; keys: { kid: string; key: string }[] };
    ring.keys[0].kid = 'A'.repeat(43);
    ring.current = ring.keys[0].kid;
    try {
        parseSecrets(text(doc));
        assert.fail('refused');
    } catch (error) {
        assert.ok(error instanceof SecretsRefused);
        assert.equal(error.code, 'secrets_kid_mismatch');
        assert.match(error.message, /wrapKeys\.keys\[0\]/);
        assert.equal(error.message.includes(ring.keys[0].key), false);
    }
});

test('the environment names the file: MASKER_SECRETS_FILE_ENV, and without it nothing loads', () => withDir(async (dir) => {
    const path = writeAt(join(dir, 'secrets.json'), material.text, 0o600);
    assert.equal(MASKER_SECRETS_FILE_ENV, 'GENESYSBRAIN_MASKER_SECRETS_FILE');
    assert.equal(await loadCode(() => fileSecretStoreFromEnvironment({ [MASKER_SECRETS_FILE_ENV]: path }).load()), 'loaded');
    assert.equal(codeOf(() => fileSecretStoreFromEnvironment({})), fileRefused('unreadable'));
    assert.equal(codeOf(() => fileSecretStoreFromEnvironment({ [MASKER_SECRETS_FILE_ENV]: '' })), fileRefused('unreadable'));
}));

test('what a writer leaves on disk is what the reader takes back: secretsText of a document parses to its entries', () => {
    const doc: SecretsDocument = JSON.parse(material.text);
    assert.equal(secretsText(doc), material.text);
    assert.ok(material.text.endsWith('}\n'));
    assert.equal(parseSecrets(secretsText(doc)).keys['reply-sign-p256'].length, 2);
});

test('@lesson a member named twice in one object is refused, wherever it stands; the document as written loads', () => {
    // JSON.parse keeps the last of two members of one name: the store read one key where the text held two.
    assert.equal(codeOf(() => parseSecrets(material.text)), 'loaded', 'the control');
    assert.equal(codeOf(() => parseSecrets(material.text.replace('{\n', '{\n "env": "prod",\n'))), 'secrets_malformed', 'the top object');
    const ring = material.text.indexOf('"wrapKeys": {');
    assert.ok(ring > 0);
    const twice = `${material.text.slice(0, ring)}"wrapKeys": {"current": "x", "keys": []},\n ${material.text.slice(ring)}`;
    assert.equal(codeOf(() => parseSecrets(twice)), 'secrets_malformed', 'a ring written twice');
    // A string that holds a quote, a colon or a brace is a value, not a member.
    const note = JSON.parse(material.text) as Json;
    assert.equal(codeOf(() => parseSecrets(JSON.stringify({ ...note, note: 'a "note": {with} \\"quotes\\" and: colons' }))), 'loaded');
});

// @lesson -- an X25519 key pair in the document is a key the masker would load, hold and use for nothing: the store refuses it wherever it
// stands, and the document of the two keys gbkey/1 certifies is what it takes.
test('@lesson a document holding an X25519 key pair is refused, in a list of its own, retired or among the P-256 keys; the ingress and reply-signing keys alone load', () => {
    const doc = copy();
    const keys = doc.keys as Record<string, Json[]>;
    const two = { 'ingress-p256': keys['ingress-p256'], 'reply-sign-p256': keys['reply-sign-p256'] };
    assert.equal(codeOf(() => parseSecrets(text({ ...doc, keys: two }))), 'loaded', 'the ingress and reply-signing keys alone');
    const { x, d } = generateKeyPairSync('x25519').privateKey.export({ format: 'jwk' });
    const kid = createHash('sha256').update(JSON.stringify({ crv: 'X25519', kty: 'OKP', x })).digest('base64url');
    const pair = { kid, state: 'in_service', jwk: { kty: 'OKP', crv: 'X25519', x, d } };
    for (const [name, held] of [
        ['in a list of its own', { ...two, 'wrap-x25519': [pair] }],
        ['retired, in a list of its own', { ...two, 'wrap-x25519': [{ ...pair, state: 'retired' }] }],
        ['among the ingress keys', { ...two, 'ingress-p256': [...two['ingress-p256'], pair] }],
        ['among the reply-signing keys', { ...two, 'reply-sign-p256': [...two['reply-sign-p256'], pair] }],
    ] as const) assert.equal(codeOf(() => parseSecrets(text({ ...doc, keys: held }))), 'secrets_malformed', name);
});

test('@lesson a prod document refuses a ring key of a test key\'s pattern: one byte, or bytes rising by one, as the vectors\' keys', () => {
    const prod = testMaterial(undefined, { env: 'prod' });
    assert.equal(codeOf(() => parseSecrets(prod.text)), 'loaded', 'the control: a prod document of random keys');
    const ringOf = (bytes: Uint8Array, label: string) => {
        const kid = freshSymmetricKey(label, () => bytes).kid;
        return { current: kid, keys: [{ kid, key: Buffer.from(bytes).toString('base64url') }] };
    };
    const rising = Uint8Array.from({ length: 32 }, (_, i) => i);
    const zeros = new Uint8Array(32);
    const base = JSON.parse(prod.text) as Json;
    for (const [name, doc] of [
        ['the vectors\' K_wrap', { ...base, wrapKeys: ringOf(rising, WRAP_KID_LABEL) }],
        ['a K_wrap of zeros', { ...base, wrapKeys: ringOf(zeros, WRAP_KID_LABEL) }],
        ['a K_cont rising from 0x60', { ...base, continuationKeys: ringOf(Uint8Array.from({ length: 32 }, (_, i) => 0x60 + i), CONTINUATION_KID_LABEL) }],
    ] as const) {
        assert.equal(codeOf(() => parseSecrets(text(doc))), 'secrets_malformed', name);
        assert.equal(codeOf(() => parseSecrets(text({ ...doc, env: 'dev' }))), 'loaded', `${name}, in a dev document`);
    }
});

test('@lesson what the writer leaves is what the store reads back, or nothing: a document past the file store\'s bound, a note or a certificate past its own, refused at writing as malformed, as the reader refuses them; the largest is written and read', async () => {
    const doc = testMaterial().document;
    const written = (document: SecretsDocument): string => {
        try {
            secretsText(document);
            return 'written';
        } catch (error) {
            if (error instanceof SecretsRefused) return error.code;
            throw error;
        }
    };
    assert.equal(written({ ...doc, note: 'n'.repeat(MAX_NOTE_CHARS) }), 'written');
    assert.equal(written({ ...doc, note: 'n'.repeat(MAX_NOTE_CHARS + 1) }), 'secrets_malformed');
    assert.equal(written({ ...doc, certificates: [...doc.certificates, 'c'.repeat(MAX_CERTIFICATE_CHARS)] }), 'written');
    assert.equal(written({ ...doc, certificates: [...doc.certificates, 'c'.repeat(MAX_CERTIFICATE_CHARS + 1)] }), 'secrets_malformed');
    // Past the file store's bound: texts of the longest a document holds, as many as it takes.
    const withTexts = (n: number): SecretsDocument => ({ ...doc, certificates: [...doc.certificates, ...new Array<string>(n).fill('c'.repeat(MAX_CERTIFICATE_CHARS))] });
    let low = 0;
    let high = Math.ceil(FILE_MOST_BYTES / MAX_CERTIFICATE_CHARS) + 1;
    assert.deepEqual([written(withTexts(low)), written(withTexts(high))], ['written', 'secrets_malformed']);
    while (high - low > 1) {
        const mid = (low + high) >> 1;
        if (written(withTexts(mid)) === 'written') low = mid;
        else high = mid;
    }
    // The largest written: on disk at 0600, and the file store reads it back whole.
    const text = secretsText(withTexts(low));
    assert.ok(Buffer.byteLength(text) <= FILE_MOST_BYTES && Buffer.byteLength(text) > FILE_MOST_BYTES - MAX_CERTIFICATE_CHARS - 16, `${Buffer.byteLength(text)} bytes`);
    const dir = mkdtempSync(join(tmpdir(), 'secrets-bound-'));
    try {
        const path = join(dir, 'secrets.json');
        writeFileSync(path, text, { mode: 0o600 });
        assert.equal((await fileSecretStore(path).load()).certificates.length, doc.certificates.length + low);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
