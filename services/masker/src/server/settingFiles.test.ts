// The files the masker's start reads -- its secrets', its anchor's, its channel's certificate, key and authority, its edge's certificate and key,
// the chat model's key --,
// judged as the core's start judges its own (packages/masker-wire, settingFiles.ts), in the process's composition run in this one
// (compose.ts, runMasker): a secret's that is a link, another user's or within its group's or others' reach; a file absent, no file, a
// FIFO, refused without waiting on it, or past its bound; a certificate out of its dates, of another service, a key of another; the
// chains a handshake refuses. Each is refused in one closed line, by its file and its reason, exit 1, nothing listening and no path in
// it. And the control: the files every refusal is taken from start the masker and its edge, and so do chains of an authority between.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import fs, { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import { keyPem, testIdentity, type CertificateTerms, type TestIdentity } from '../../../../packages/masker-wire/src/testing/certificates.ts';
import { provisionDev, writeDevProvision } from '../custody/testing/provision.ts';
import { MASKER_SECRETS_FILE_ENV } from '../custody/types.ts';
import { JUDGE_DOUBLE_IDENTITY } from '../judge/testing/judgeDouble.ts';
import { CHAT_TEST_KEY, CHAT_TEST_MODELS } from '../model/testing/settings.ts';
import { MASKER_ENV, runMasker } from './compose.ts';

const UID = process.getuid!();

const SECRETS = MASKER_SECRETS_FILE_ENV;
/** The code a line names each file by, by the setting that names it. */
const REFUSAL: Readonly<Record<string, string>> = {
    [SECRETS]: 'secrets_file_refused', [MASKER_ENV.tlsCertFile]: 'tls_cert_refused', [MASKER_ENV.tlsKeyFile]: 'tls_key_refused', [MASKER_ENV.tlsCaFile]: 'tls_ca_refused',
    [MASKER_ENV.edgeTlsCertFile]: 'edge_tls_cert_refused', [MASKER_ENV.edgeTlsKeyFile]: 'edge_tls_key_refused', [MASKER_ENV.modelKeyFile]: 'model_key_refused',
    [MASKER_ENV.releaseKeyFile]: 'release_key_refused',
};
const SECRET_FILES = [SECRETS, MASKER_ENV.tlsKeyFile, MASKER_ENV.edgeTlsKeyFile, MASKER_ENV.modelKeyFile, MASKER_ENV.releaseKeyFile];
const PUBLIC_FILES = [MASKER_ENV.tlsCertFile, MASKER_ENV.tlsCaFile, MASKER_ENV.edgeTlsCertFile];

let folder = '';
let valid: Readonly<Record<string, string>>;
let files = 0;

/** A file of the folder, written for its owner alone unless told, whatever the umask: its path. */
function file(text: string, mode = 0o600): string {
    files += 1;
    const path = join(folder, 'files', String(files));
    writeFileSync(path, text, { mode: 0o600 });
    chmodSync(path, mode);
    return path;
}

const pem = (identities: readonly TestIdentity[]): string => identities.map(({ certificate }) => certificate).join('');

/** The channel's files of a chain and its authorities, its leaf's key beside it. */
const channel = (chain: readonly TestIdentity[], authorities: readonly TestIdentity[]) => ({
    [MASKER_ENV.tlsCertFile]: file(pem(chain), 0o644), [MASKER_ENV.tlsKeyFile]: file(keyPem(chain[0]!)), [MASKER_ENV.tlsCaFile]: file(pem(authorities), 0o644),
});
/** The edge's files of a chain, its leaf's key beside it. */
const edge = (chain: readonly TestIdentity[]) => ({ [MASKER_ENV.edgeTlsCertFile]: file(pem(chain), 0o644), [MASKER_ENV.edgeTlsKeyFile]: file(keyPem(chain[0]!)) });

before(async () => {
    // Short and this user's: the NER's socket and the judge's are bound under it.
    folder = realpathSync(mkdtempSync(join(tmpdir(), 'gbm-')));
    chmodSync(folder, 0o700);
    for (const name of ['ner', 'judge', 'files']) mkdirSync(join(folder, name), { mode: 0o700 });
    const paths = await writeDevProvision(join(folder, 'm'), join(folder, 'r'), provisionDev({ now: Math.floor(Date.now() / 1000) }));
    const authority = testIdentity({ commonName: 'TEST channel authority' });
    const localhost = testIdentity({ commonName: 'TEST localhost authority' });
    valid = Object.freeze({
        [SECRETS]: paths.secrets, [MASKER_ENV.anchorFile]: paths.anchor,
        ...channel([testIdentity({ commonName: SERVICE_IDENTITY.masker, issuer: authority })], [authority]),
        [MASKER_ENV.nerSocket]: join(folder, 'ner', 's'), [MASKER_ENV.nerRuntime]: 'TEST runtime of the start\'s suite', [MASKER_ENV.port]: '0',
        [MASKER_ENV.judgeSocket]: join(folder, 'judge', 's'), [MASKER_ENV.judgeRuntime]: JUDGE_DOUBLE_IDENTITY.fingerprint,
        ...edge([testIdentity({ commonName: 'localhost', issuer: localhost, dnsName: 'localhost' })]), [MASKER_ENV.edgePort]: '0',
        [MASKER_ENV.edgeOrigin]: 'https://localhost', [MASKER_ENV.edgeIssuer]: 'https://api.suite.example', [MASKER_ENV.coreOrigin]: 'https://127.0.0.1:9',
        [MASKER_ENV.modelKeyFile]: file(`${CHAT_TEST_KEY}\n`), ...CHAT_TEST_MODELS,
        // The release's destination, its key a secret's file judged as the chat model's is.
        [MASKER_ENV.releaseKeyFile]: file('sk-TEST-release-0123456789abcdefghijklmnop\n'), GENESYSBRAIN_RELEASE_DESTINATION: 'suite-destination',
        GENESYSBRAIN_RELEASE_BASE_URL: 'https://release.suite.example/v1', GENESYSBRAIN_RELEASE_MODEL: 'gpt-5.6-terra', GENESYSBRAIN_RELEASE_CACHE: 'none_declared',
        GENESYSBRAIN_RELEASE_RETENTION_DAYS: '30',
    });
});
after(() => rmSync(folder, { recursive: true, force: true }));

type Ran = { readonly exit: number; readonly lines: ReadonlyArray<Record<string, unknown>>; readonly text: string; readonly listened: boolean };

/** The masker started on `environment`, told to stop as soon as it is up: its exit, its lines, and whether anything listened. */
async function ran(t: TestContext, environment: Readonly<Record<string, string>>): Promise<Ran> {
    const listen = t.mock.method(Server.prototype, 'listen');
    let text = '';
    const exit = await runMasker({ environment, uid: UID, sink: { write: (line: string) => { text += line; } }, started: (server) => { void server.close(); } });
    const listened = listen.mock.callCount() > 0;
    listen.mock.restore();
    return { exit, text, listened, lines: text.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Record<string, unknown>) };
}

/** Held to one closed line that names the file by its code and the reason, exit 1, nothing listening, no path written. */
function refused(what: string, { exit, lines, text, listened }: Ran, setting: string, reason: string): void {
    assert.deepEqual(lines.map(({ severity, message, refusal, reason: why }) => [severity, message, refusal, why]), [['CRITICAL', 'masker_start_refused', REFUSAL[setting], reason]], `${what}: ${text}`);
    assert.deepEqual([exit, listened, Object.keys(lines[0] ?? {})], [1, false, ['severity', 'message', 'timestamp', 'refusal', 'reason']], what);
    assert.ok(!text.includes(folder), `${what}: a path in its line: ${text}`);
}

/** Started, its channel's listener and its edge's, and stopped. */
function taken(what: string, { exit, lines, text }: Ran): void {
    assert.deepEqual([exit, lines.map(({ message }) => message)], [0, ['masker_started', 'masker_edge_started', 'masker_stopped']], `${what}: ${text}`);
}

const withValue = (setting: string, value: string): Record<string, string> => ({ ...valid, [setting]: value });

test('the control: the files every refusal is taken from start the masker, its channel and its edge, and it stops', async (t) => {
    taken('the control', await ran(t, valid));
});

test('@lesson a secret\'s file that is a link -- the secrets\', the channel\'s key, the edge\'s key, the chat model\'s key, the release\'s key --: refused, linked, wherever it leads; a certificate\'s may be', async (t) => {
    const linked = (setting: string) => {
        const link = join(folder, 'files', `link-${setting}`);
        symlinkSync(valid[setting] as string, link);
        return link;
    };
    for (const setting of SECRET_FILES) refused(setting, await ran(t, withValue(setting, linked(setting))), setting, 'linked');
    for (const setting of PUBLIC_FILES) taken(`the control: ${setting}'s link`, await ran(t, withValue(setting, linked(setting))));
});

test('@lesson a secret\'s file whose owner is another user: refused, exposed, its permissions its owner\'s alone; a certificate\'s is anyone\'s', async (t) => {
    const owned = fs.fstatSync;
    /** The file at `path` read as another user's, every other as it is. */
    const anotherOwns = (path: string) => {
        const { ino, dev } = statSync(path);
        return t.mock.method(fs, 'fstatSync', (descriptor: number) => {
            const stat = owned(descriptor);
            return stat.ino === ino && stat.dev === dev ? Object.assign(stat, { uid: stat.uid + 1 }) : stat;
        });
    };
    for (const setting of [...SECRET_FILES, ...PUBLIC_FILES]) {
        const mocked = anotherOwns(valid[setting] as string);
        const outcome = await ran(t, valid);
        mocked.mock.restore();
        if (SECRET_FILES.includes(setting)) refused(setting, outcome, setting, 'exposed');
        else taken(`the control: ${setting}, another's`, outcome);
    }
});

// @lesson -- red with the anchor's file refused as one, whatever its cause (services/masker/src/server/compose.ts, readAnchor): a file absent
// and a file of no anchor said alike to the operator.
test('@lesson a file absent, a directory, a FIFO -- refused without waiting on it --, or past its bound: refused by its file; the anchor\'s by its own code and why, a file absent unreadable, one of no anchor malformed; a secret\'s within its group\'s or others\' reach refused, exposed, whoever may read it', async (t) => {
    const fifo = join(folder, 'files', 'fifo');
    execFileSync('mkfifo', ['-m', '600', fifo]);
    for (const setting of [...SECRET_FILES, ...PUBLIC_FILES]) {
        refused(`${setting}, absent`, await ran(t, withValue(setting, join(folder, 'files', 'none'))), setting, 'unreadable');
        refused(`${setting}, a directory`, await ran(t, withValue(setting, join(folder, 'files'))), setting, 'unreadable');
        refused(`${setting}, a FIFO`, await ran(t, withValue(setting, fifo)), setting, 'unreadable');
        refused(`${setting}, past its bound`, await ran(t, withValue(setting, file(' '.repeat(1024 * 1024 + 1)))), setting, 'malformed');
    }
    // The anchor's file, the installation's and public, judged alike and refused by its own code and why: a FIFO without waiting on it, a file
    // absent apart from a file of no anchor.
    const padded = file(`${readFileSync(valid[MASKER_ENV.anchorFile] as string, 'utf8')}${' '.repeat(1024 * 1024)}`, 0o644);
    for (const [what, path, reason] of [['absent', join(folder, 'files', 'none'), 'unreadable'], ['an anchor past the bound, spaces after it', padded, 'malformed'],
        ['a FIFO', fifo, 'unreadable'], ['a file of no anchor', valid[MASKER_ENV.tlsCertFile]!, 'malformed']] as const) {
        const { exit, lines, listened } = await ran(t, withValue(MASKER_ENV.anchorFile, path));
        assert.deepEqual([exit, listened, lines.map(({ message, refusal, reason: why }) => [message, refusal, why])], [1, false, [['masker_start_refused', 'anchor_refused', reason]]],
            `the anchor's file, ${what}`);
    }
    for (const setting of SECRET_FILES) {
        for (const mode of [0o640, 0o604, 0o620, 0o601, 0o660, 0o666]) {
            refused(`${setting}, ${mode.toString(8)}`, await ran(t, withValue(setting, file(readFileSync(valid[setting] as string, 'utf8'), mode))), setting, 'exposed');
        }
        // The control: the same text for its owner alone, whatever its owner may do to it.
        for (const mode of [0o600, 0o400]) taken(`${setting}, ${mode.toString(8)}`, await ran(t, withValue(setting, file(readFileSync(valid[setting] as string, 'utf8'), mode))));
    }
});

// @lesson -- red with a secret's ACL unread on macOS (packages/masker-wire/src/settingFiles.ts, aclOf): the masker starts on a
// secret another user reads through an entry of its ACL, its mode its owner's alone.
test('@lesson a secret another user may read through an entry of its ACL, its mode 0600 all the same, refused at the masker\'s start, exposed: each of its secrets\' files', { skip: process.platform === 'darwin' ? false : 'macOS\'s ACL, which its mode does not carry' }, async (t) => {
    for (const setting of SECRET_FILES) {
        const path = file(readFileSync(valid[setting] as string, 'utf8'));
        execFileSync('/bin/chmod', ['+a', 'group:staff allow read', path]);
        refused(`${setting}, its group's through its ACL`, await ran(t, withValue(setting, path)), setting, 'exposed');
    }
});

test('@lesson a certificate out of its dates, expired or not yet valid -- the channel\'s own, its authority between, its authority\'s, the edge\'s --: refused by its file; within them, taken', async (t) => {
    const [past, now, future] = [['200101000000Z', '210101000000Z'], ['200101000000Z', '490101000000Z'], ['480101000000Z', '490101000000Z']] as const;
    const dated = (dates: readonly [string, string], terms: CertificateTerms) => testIdentity({ ...terms, notBefore: dates[0], notAfter: dates[1] });
    const under = (rootDates: readonly [string, string], betweenDates: readonly [string, string], leafDates: readonly [string, string]) => {
        const root = dated(rootDates, { commonName: 'TEST root' });
        const between = dated(betweenDates, { commonName: 'TEST authority between', issuer: root, authority: true });
        return { ...valid, ...channel([dated(leafDates, { commonName: SERVICE_IDENTITY.masker, issuer: between }), between], [root]) };
    };
    const edgeDated = (dates: readonly [string, string]) => ({ ...valid, ...edge([dated(dates, { commonName: 'localhost', issuer: testIdentity({ commonName: 'TEST localhost authority' }) })]) });
    for (const [what, environment, setting, reason] of [
        ['its own, expired', under(now, now, past), MASKER_ENV.tlsCertFile, 'expired'], ['its own, not yet valid', under(now, now, future), MASKER_ENV.tlsCertFile, 'not_yet_valid'],
        ['its authority between, expired', under(now, past, now), MASKER_ENV.tlsCertFile, 'expired'], ['its authority between, not yet valid', under(now, future, now), MASKER_ENV.tlsCertFile, 'not_yet_valid'],
        ['its authority, expired', under(past, now, now), MASKER_ENV.tlsCaFile, 'expired'], ['its authority, not yet valid', under(future, now, now), MASKER_ENV.tlsCaFile, 'not_yet_valid'],
        ['the edge\'s, expired', edgeDated(past), MASKER_ENV.edgeTlsCertFile, 'expired'], ['the edge\'s, not yet valid', edgeDated(future), MASKER_ENV.edgeTlsCertFile, 'not_yet_valid'],
    ] as const) refused(what, await ran(t, environment), setting, reason);
    taken('the control: every one within its dates', await ran(t, under(now, now, now)));
    taken('the control: the edge\'s within its dates', await ran(t, edgeDated(now)));
});

test('@lesson the channel\'s certificate another service\'s, the edge\'s another host\'s than its origin\'s, a key another certificate\'s, the channel\'s or the edge\'s, a file of no PEM: refused by its file', async (t) => {
    const authority = testIdentity({ commonName: 'TEST channel authority' });
    const other = testIdentity({ commonName: SERVICE_IDENTITY.masker, issuer: authority });
    for (const [what, environment, setting, reason] of [
        ['the core\'s certificate', { ...valid, ...channel([testIdentity({ commonName: SERVICE_IDENTITY.core, issuer: authority })], [authority]) }, MASKER_ENV.tlsCertFile, 'another_service'],
        ['the edge\'s certificate another host\'s', { ...valid, ...edge([testIdentity({ commonName: 'localhost', issuer: authority, dnsName: 'elsewhere.example' })]) }, MASKER_ENV.edgeTlsCertFile, 'another_service'],
        ['the channel\'s key, another\'s', withValue(MASKER_ENV.tlsKeyFile, file(keyPem(other))), MASKER_ENV.tlsKeyFile, 'another_key'],
        ['the edge\'s key, another\'s', withValue(MASKER_ENV.edgeTlsKeyFile, file(keyPem(other))), MASKER_ENV.edgeTlsKeyFile, 'another_key'],
        ['a key of no PEM', withValue(MASKER_ENV.tlsKeyFile, file('TEST no key')), MASKER_ENV.tlsKeyFile, 'malformed'],
        ['a certificate of no PEM', withValue(MASKER_ENV.tlsCertFile, file('TEST no certificate', 0o644)), MASKER_ENV.tlsCertFile, 'malformed'],
        ['an authority of no PEM', withValue(MASKER_ENV.tlsCaFile, file('TEST no certificate', 0o644)), MASKER_ENV.tlsCaFile, 'malformed'],
        ['the edge\'s certificate of no PEM', withValue(MASKER_ENV.edgeTlsCertFile, file('TEST no certificate', 0o644)), MASKER_ENV.edgeTlsCertFile, 'malformed'],
    ] as const) refused(what, await ran(t, environment), setting, reason);
});

test('@lesson the chains a handshake refuses (packages/masker-wire/src/settingFiles.test.ts), refused by their file -- an issuer that is no authority, the channel\'s or the edge\'s; the authority file of the authority between alone; a signature made with SHA-1, RSA-PSS\'s naming no digest among them; a key of 1024 bits; a leaf its own handshake refuses --; and a leaf, its authority between and its root, taken', async (t) => {
    const root = testIdentity({ commonName: 'TEST root' });
    const between = testIdentity({ commonName: 'TEST authority between', issuer: root, authority: true });
    const leaf = (terms: Omit<CertificateTerms, 'commonName'> = {}) => testIdentity({ commonName: SERVICE_IDENTITY.masker, issuer: between, ...terms });
    const noAuthority = testIdentity({ commonName: 'TEST no authority', issuer: root, signsCertificates: true });
    const underNoAuthority = testIdentity({ commonName: SERVICE_IDENTITY.masker, issuer: noAuthority });
    const rsaRoot = testIdentity({ commonName: 'TEST root of RSA', key: 'rsa' });
    const pssBetween = testIdentity({ commonName: 'TEST between of PSS', issuer: rsaRoot, authority: true, pss: 'default' });
    const underPss = testIdentity({ commonName: SERVICE_IDENTITY.masker, issuer: pssBetween });
    const weakRoot = testIdentity({ commonName: 'TEST root of 1024 bits', key: 'rsa', rsaBits: 1024 });
    const underWeakRoot = testIdentity({ commonName: SERVICE_IDENTITY.masker, issuer: weakRoot });
    // The edge's leaves, of the host its origin names.
    const edgeLeaf = (terms: Omit<CertificateTerms, 'commonName'> = {}) => leaf({ dnsName: 'localhost', ...terms });
    const edgeUnderNoAuthority = testIdentity({ commonName: 'localhost', issuer: noAuthority });
    for (const [what, environment, setting, reason] of [
        ['the channel\'s issuer, no authority', { ...valid, ...channel([underNoAuthority, noAuthority], [root]) }, MASKER_ENV.tlsCertFile, 'not_an_authority'],
        ['the edge\'s issuer, no authority', { ...valid, ...edge([edgeUnderNoAuthority, noAuthority]) }, MASKER_ENV.edgeTlsCertFile, 'not_an_authority'],
        ['the authority between alone', { ...valid, ...channel([leaf()], [between]) }, MASKER_ENV.tlsCaFile, 'no_root'],
        ['the channel\'s leaf signed with SHA-1', { ...valid, ...channel([leaf({ digest: 'sha1' }), between], [root]) }, MASKER_ENV.tlsCertFile, 'weak_signature'],
        ['the edge\'s leaf signed with SHA-1', { ...valid, ...edge([edgeLeaf({ digest: 'sha1' }), between]) }, MASKER_ENV.edgeTlsCertFile, 'weak_signature'],
        ['the channel\'s authority between signed with RSA-PSS, naming no digest', { ...valid, ...channel([underPss, pssBetween], [rsaRoot]) }, MASKER_ENV.tlsCertFile, 'weak_signature'],
        ['the channel\'s root of an RSA key of 1024 bits', { ...valid, ...channel([underWeakRoot], [weakRoot]) }, MASKER_ENV.tlsCaFile, 'weak_key'],
        ['the edge\'s leaf of an RSA key of 1024 bits', { ...valid, ...edge([edgeLeaf({ key: 'rsa', rsaBits: 1024 }), between]) }, MASKER_ENV.edgeTlsCertFile, 'weak_key'],
        ['the channel\'s leaf for servers alone, refused by its own handshake', { ...valid, ...channel([leaf({ usage: 'serverAuth' }), between], [root]) }, MASKER_ENV.tlsCertFile, 'refused_by_handshake'],
        ['the edge\'s leaf of a curve of 224 bits, refused by its own handshake', { ...valid, ...edge([edgeLeaf({ key: generateKeyPairSync('ec', { namedCurve: 'P-224' }).privateKey }), between]) }, MASKER_ENV.edgeTlsCertFile, 'refused_by_handshake'],
    ] as const) refused(what, await ran(t, environment), setting, reason);
    taken('the control: a leaf, its authority between and its root, the channel\'s and the edge\'s', await ran(t, { ...valid, ...channel([leaf(), between], [root]), ...edge([edgeLeaf(), between]) }));
});
