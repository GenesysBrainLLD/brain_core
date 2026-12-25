// The settings of the core's two processes, each composition read as its process runs it (api.ts, worker.ts): a setting absent, empty,
// malformed or another's, a secret's file absent, unreadable, a link or within another user's reach, the environment's own file among
// them, a certificate out of its dates, a chain a handshake refuses, each refused by its name and its reason in one closed line and exit 1,
// with nothing that listens or connects by then, and no value in what was written. And the control: the environment they are all taken
// from starts, the settings with a default left out.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs, { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import { keyPem, testAuthority, testIdentity, type TestIdentity } from '../../../../packages/masker-wire/src/testing/certificates.ts';
import { MODEL_SETTINGS, RELEASE_SETTINGS } from '../../../../packages/model-client/src/index.ts';
import { TICKET_KEY_BYTES } from '../http/admissionTicket.ts';
import { createCoreLogger } from '../log/coreLogger.ts';
import { CORE_SETTINGS, ENVIRONMENT_FILE, IDENTITY_SECRET, IDENTITY_SETTINGS, MODEL_KEY, MODEL_NAMES, SCHEMA_SETTINGS, SETTING_NAMES, ZONE, type ProcessName } from './names.ts';
import { runApi } from './api.ts';
import type { Owned } from './own.ts';
import { runSchema } from './schema.ts';
import { POOL_SIZE, TICKET_KEY_LEAST_BYTES, readApiSettings, readWorkerSettings } from './settings.ts';
import { testEnvironment, type TestEnvironment } from './testing/environment.ts';
import { runWorker } from './worker.ts';

process.env.TZ = 'UTC';

let folder = '';
let valid: TestEnvironment;
before(() => {
    folder = mkdtempSync(join(tmpdir(), 'gb-settings-'));
    valid = testEnvironment(folder);
});
after(() => rmSync(folder, { recursive: true, force: true }));

const PROCESSES: Readonly<Record<ProcessName, (owned: Owned) => Promise<number>>> = { api: runApi, worker: runWorker, schema: runSchema };

type Ran = { readonly exit: number; readonly lines: ReadonlyArray<Record<string, unknown>>; readonly text: string; readonly opened: readonly string[] };

/** A process run on `environment`, told to stop as soon as it is up: its exit, its lines, and what it opened on the network. */
async function ran(t: TestContext, name: ProcessName, environment: Readonly<Record<string, string | undefined>>, environmentFile: string | null = null, named = true): Promise<Ran> {
    const opened: string[] = [];
    const listen = t.mock.method(Server.prototype, 'listen');
    const connect = t.mock.method(Socket.prototype, 'connect');
    const told = new AbortController();
    let text = '';
    const sink = { write: (line: string) => {
        text += line;
        if (line.includes('"core_started"')) told.abort('SIGTERM');
    } };
    const exit = await PROCESSES[name]({ environment, environmentFile: environmentFile === null ? null : { path: environmentFile, named }, logger: createCoreLogger({ sink }), told: told.signal });
    if (listen.mock.callCount() > 0) opened.push('listened');
    if (connect.mock.callCount() > 0) opened.push('connected');
    listen.mock.restore();
    connect.mock.restore();
    return { exit, text, opened, lines: text.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Record<string, unknown>) };
}

/** Held to one closed line that names the setting and the reason, exit 1, nothing opened, no value written. */
function refused(what: string, { exit, lines, text, opened }: Ran, name: ProcessName, setting: string, reason: string): void {
    assert.deepEqual(lines.map(({ message, process, setting: named, reason: why, severity }) => [severity, message, process, named, why]),
        [['CRITICAL', 'core_start_refused', name, setting, reason]], `${what}: ${text}`);
    assert.deepEqual([exit, opened, Object.keys(lines[0] ?? {})], [1, [], ['severity', 'message', 'timestamp', 'process', 'setting', 'reason']], what);
    assert.ok(!text.includes(valid.mark), `${what}: a value in its line: ${text}`);
}

const without = (name: string): Record<string, string> => Object.fromEntries(Object.entries(valid.environment).filter(([key]) => key !== name));
const withValue = (name: string, value: string): Record<string, string> => ({ ...valid.environment, [name]: value });

const SHARED = [CORE_SETTINGS.databaseUrlFile, CORE_SETTINGS.maskerOrigin, CORE_SETTINGS.tlsCertFile, CORE_SETTINGS.tlsKeyFile, CORE_SETTINGS.tlsCaFile,
    CORE_SETTINGS.modelKeyFile, CORE_SETTINGS.ownerKeyFile, MODEL_SETTINGS.extraction, MODEL_SETTINGS.brief, MODEL_SETTINGS.schema, MODEL_SETTINGS.embeddingModel];
const API_ALONE = [CORE_SETTINGS.publicPort, CORE_SETTINGS.internalPort, CORE_SETTINGS.publicOrigins, CORE_SETTINGS.maskerCertificatesFile, CORE_SETTINGS.ticketKeyFile,
    CORE_SETTINGS.authorizationIssuer, CORE_SETTINGS.authorizationResource, CORE_SETTINGS.identityClientSecretFile, CORE_SETTINGS.identityAuthorizationUri,
    CORE_SETTINGS.identityUserStateUriTemplate, IDENTITY_SETTINGS.issuer, IDENTITY_SETTINGS.audience, IDENTITY_SETTINGS.jwksUri, IDENTITY_SETTINGS.algorithms,
    IDENTITY_SETTINGS.introspectionUri, IDENTITY_SETTINGS.tokenUri, IDENTITY_SETTINGS.endSessionsUriTemplate, IDENTITY_SETTINGS.clientId];
const SECRET_FILES = [CORE_SETTINGS.databaseUrlFile, CORE_SETTINGS.tlsKeyFile, CORE_SETTINGS.modelKeyFile, CORE_SETTINGS.ownerKeyFile];
const API_SECRET_FILES = [CORE_SETTINGS.ticketKeyFile, CORE_SETTINGS.identityClientSecretFile];

test('the control: the environment every refusal is taken from starts the API, its two listeners on ports of their own, no connection opened, and ends it at SIGTERM', async (t) => {
    const { exit, lines, opened, text } = await ran(t, 'api', valid.environment);
    assert.deepEqual([exit, opened, lines.map(({ message }) => message)], [0, ['listened'], ['core_started', 'core_stopped']], text);
    const [started, stopped] = lines as [Record<string, unknown>, Record<string, unknown>];
    assert.ok(Number(started.publicPort) > 0 && Number(started.internalPort) > 0 && started.publicPort !== started.internalPort, text);
    assert.deepEqual([stopped.process, stopped.signal, stopped.severity], ['api', 'SIGTERM', 'NOTICE']);
    assert.ok(!text.includes(valid.mark), text);
});

test('a setting with no default absent or empty: refused by its name, missing, each in the processes that read it; one of the API\'s own is nothing to the worker', async (t) => {
    for (const name of [...SHARED, ...API_ALONE]) {
        for (const environment of [without(name), withValue(name, '')]) refused(name, await ran(t, 'api', environment), 'api', name, 'missing');
    }
    for (const name of SHARED) refused(name, await ran(t, 'worker', without(name)), 'worker', name, 'missing');
    // The worker goes past every setting of the API's: what it meets then is the database, which nothing stands at.
    const { exit, lines, text } = await ran(t, 'worker', Object.fromEntries(Object.entries(valid.environment).filter(([key]) => !API_ALONE.includes(key as never))));
    assert.deepEqual([exit, lines.map(({ message, why, codeClass }) => [message, why, codeClass])], [1, [['core_failed', 'start', 'connection']]], text);
    assert.ok(!text.includes(valid.mark), text);
});

test('a setting malformed, out of its range or another\'s: refused by its name and its reason', async (t) => {
    const { authority, file, mark } = valid;
    const masker = authority.issue(SERVICE_IDENTITY.masker);
    const again = authority.issue(SERVICE_IDENTITY.core);
    const url = (name: string, text: string) => file(name, text);
    const cases: ReadonlyArray<readonly [setting: string, value: string, reason: string]> = [
        [CORE_SETTINGS.databaseUrlFile, url('u1', `not a url ${mark}`), 'malformed'],
        [CORE_SETTINGS.databaseUrlFile, url('u2', `mysql://svc_core:${mark}@db/${mark}`), 'malformed'],
        [CORE_SETTINGS.databaseUrlFile, url('u3', `postgresql://svc_core:${mark}@db/`), 'malformed'],
        [CORE_SETTINGS.databaseUrlFile, url('u4', `postgresql://postgres:${mark}@db/${mark}`), 'another_role'],
        [CORE_SETTINGS.databaseUrlFile, url('u5', `postgresql://svc_core:${mark}@db/${mark}?search_path=public`), 'malformed'],
        [CORE_SETTINGS.databaseUrlFile, url('u6', '\n'), 'missing'], [CORE_SETTINGS.databaseUrlFile, url('u7', `postgresql://svc_core:${mark}@db/${mark}\nmore\n`), 'malformed'],
        [CORE_SETTINGS.databaseUrlFile, url('u8', `postgresql://svc_core:%${mark}@db/${mark}`), 'malformed'],
        [CORE_SETTINGS.databaseUrlFile, url('u9', `postgresql://svc_core:${mark}@db/${mark}?target_session_attrs=${mark}`), 'malformed'],
        [CORE_SETTINGS.poolSize, '0', 'out_of_range'], [CORE_SETTINGS.poolSize, '1001', 'out_of_range'], [CORE_SETTINGS.poolSize, `10${mark}`, 'not_a_whole_number'],
        [CORE_SETTINGS.maskerOrigin, mark, 'malformed'], [CORE_SETTINGS.maskerOrigin, `http://${mark}:4443`, 'not_https'],
        [CORE_SETTINGS.maskerOrigin, `https://${mark}:4443/`, 'not_an_origin'], [CORE_SETTINGS.maskerOrigin, `https://${mark}:4443/v1`, 'not_an_origin'],
        [CORE_SETTINGS.tlsCertFile, file('c1', mark), 'malformed'], [CORE_SETTINGS.tlsCertFile, file('c2', masker.cert), 'another_service'],
        [CORE_SETTINGS.tlsKeyFile, file('k1', mark), 'malformed'], [CORE_SETTINGS.tlsKeyFile, file('k2', again.key), 'another_key'],
        [CORE_SETTINGS.tlsCaFile, file('a1', mark), 'malformed'], [CORE_SETTINGS.tlsCaFile, file('a2', testAuthority().ca), 'another_authority'],
        [CORE_SETTINGS.tlsCaFile, file('a3', `${authority.ca}-----BEGIN CERTIFICATE-----\n${mark}\n`), 'malformed'],
        [CORE_SETTINGS.tlsCertFile, file('c4', `${readFileSync(valid.environment[CORE_SETTINGS.tlsCertFile] as string, 'utf8')}${again.key}`), 'malformed'],
        [CORE_SETTINGS.tlsCertFile, file('c3', `${readFileSync(valid.environment[CORE_SETTINGS.tlsCertFile] as string, 'utf8')}-----BEGIN CERTIFICATE-----\n${mark}\n`), 'malformed'],
        [CORE_SETTINGS.publicPort, '65536', 'out_of_range'], [CORE_SETTINGS.publicPort, '-1', 'not_a_whole_number'], [CORE_SETTINGS.internalPort, mark, 'not_a_whole_number'],
        [CORE_SETTINGS.publicHost, mark, 'not_an_address'], [CORE_SETTINGS.internalHost, 'localhost', 'not_an_address'],
        [CORE_SETTINGS.publicOrigins, `http://${mark}.example`, 'not_an_origin'], [CORE_SETTINGS.publicOrigins, `https://${mark}.example/`, 'not_an_origin'],
        [CORE_SETTINGS.publicOrigins, `https://${mark}.example,,`, 'not_an_origin'], [CORE_SETTINGS.publicOrigins, `https://${mark}.example,https://${mark}.example`, 'repeated'],
        [CORE_SETTINGS.maskerCertificatesFile, file('m1', mark), 'malformed'], [CORE_SETTINGS.maskerCertificatesFile, file('m2', JSON.stringify({ certificates: [mark] })), 'malformed'],
        [CORE_SETTINGS.maskerCertificatesFile, file('m3', JSON.stringify({ certificates: [], [mark]: 1 })), 'malformed'],
        [CORE_SETTINGS.ticketKeyFile, file('t1', `${mark} ${'A'.repeat(43)}`), 'malformed'], [CORE_SETTINGS.ticketKeyFile, file('t2', 'A'.repeat(42)), 'too_short'],
        [CORE_SETTINGS.ownerKeyFile, file('w1', `${mark} ${'A'.repeat(43)}`), 'malformed'], [CORE_SETTINGS.ownerKeyFile, file('w2', 'A'.repeat(42)), 'too_short'],
        [CORE_SETTINGS.accountsUrl, `http://${mark}.example`, 'not_https'], [CORE_SETTINGS.accountsUrl, mark, 'not_a_url'], [CORE_SETTINGS.accountsUrl, `https://a:${mark}@accounts.example`, 'not_a_url'],
        [CORE_SETTINGS.accountsUrl, `https://${mark}.example/?a=1`, 'not_a_url'], [CORE_SETTINGS.accountsUrl, `https://${mark}.example:25`, 'unusable_port'],
        [CORE_SETTINGS.authorizationIssuer, `https://other.${mark}.example`, 'another_origin'],
        [CORE_SETTINGS.authorizationResource, mark, 'malformed'], [CORE_SETTINGS.authorizationResource, `http://${mark}.example/mcp`, 'not_https'],
        [CORE_SETTINGS.authorizationResource, `https://${mark}.example`, 'malformed'], [CORE_SETTINGS.authorizationResource, `https://${mark}.example/`, 'malformed'],
        [CORE_SETTINGS.authorizationResource, `https://${mark}.example/mcp?a=1`, 'malformed'],
        [CORE_SETTINGS.authorizationResource, `https://${mark}@edge.example/mcp`, 'malformed'], [CORE_SETTINGS.authorizationResource, `https://:${mark}@edge.example/mcp`, 'malformed'],
        [CORE_SETTINGS.authorizationResource, `https://${mark}.example/mcp#a`, 'malformed'], [CORE_SETTINGS.authorizationResource, `https://${mark}.EXAMPLE/mcp`, 'malformed'],
        [CORE_SETTINGS.identityClientSecretFile, file('s1', ` ${mark}`), 'malformed'], [CORE_SETTINGS.identityClientSecretFile, file('s2', '\n'), 'missing'],
        [CORE_SETTINGS.identityClientSecretFile, file('s3', `${mark}\r${mark}\n`), 'malformed'],
        [CORE_SETTINGS.identityAuthorizationUri, `http://${mark}.example`, 'malformed'], [CORE_SETTINGS.identityUserStateUriTemplate, `https://${mark}.example/users`, 'malformed'],
        [IDENTITY_SETTINGS.issuer, `http://${mark}.example`, 'malformed'], [IDENTITY_SETTINGS.audience, ` ${mark}`, 'malformed'], [IDENTITY_SETTINGS.jwksUri, mark, 'malformed'],
        [IDENTITY_SETTINGS.algorithms, `ES256,${mark}`, 'malformed'], [IDENTITY_SETTINGS.introspectionUri, `https://a:b@${mark}.example`, 'malformed'],
        [IDENTITY_SETTINGS.tokenUri, mark, 'malformed'], [IDENTITY_SETTINGS.endSessionsUriTemplate, `https://${mark}.example/{subject}{subject}`, 'malformed'],
        [IDENTITY_SETTINGS.clientId, `${mark} `, 'malformed'], [IDENTITY_SETTINGS.clockSkewSeconds, `${mark}`, 'malformed'], [IDENTITY_SETTINGS.maxTokenAgeSeconds, '3601', 'malformed'],
        [IDENTITY_SETTINGS.keySetFreshSeconds, '0', 'malformed'], [IDENTITY_SETTINGS.keySetRefetchCooldownSeconds, '1.5', 'malformed'],
        [MODEL_SETTINGS.baseUrl, `http://${mark}.example`, 'not_https'], [MODEL_SETTINGS.baseUrl, mark, 'not_a_url'],
        [CORE_SETTINGS.modelKeyFile, file('o1', `${mark} `), 'malformed'], [CORE_SETTINGS.modelKeyFile, file('o2', '\n'), 'missing'], [CORE_SETTINGS.modelKeyFile, file('o3', `${mark}\n${mark}\n`), 'malformed'],
        [MODEL_SETTINGS.brief, `${mark} model`, 'not_a_model'], [MODEL_SETTINGS.schema, 'text-embedding-3-large', 'wrong_surface'], [MODEL_SETTINGS.embeddingModel, `${mark}-embeddings`, 'not_the_space'],
        [MODEL_SETTINGS.embeddingDimensions, '1024', 'not_the_columns'], [MODEL_SETTINGS.attempts, '9', 'out_of_range'], [MODEL_SETTINGS.extractionFast, mark, 'not_on_or_off'],
    ];
    for (const [setting, value, reason] of cases) refused(`${setting}, ${reason}`, await ran(t, 'api', withValue(setting, value)), 'api', setting, reason);
    for (const [setting, value, reason] of cases.filter(([name]) => SHARED.includes(name as never) || name === CORE_SETTINGS.poolSize)) {
        refused(`${setting}, ${reason}`, await ran(t, 'worker', withValue(setting, value)), 'worker', setting, reason);
    }
    // The two listeners on one port: the second could not be up beside the first.
    refused('one port', await ran(t, 'api', { ...valid.environment, [CORE_SETTINGS.publicPort]: '4443', [CORE_SETTINGS.internalPort]: '4443' }), 'api', CORE_SETTINGS.internalPort, 'same_port');
});

test('the account port: off with both its settings empty, on with both, its path kept; one without the other, or a credential no header holds, refused by its name in both processes', async (t) => {
    const { file, mark } = valid;
    const { accountsUrl, accountsKeyFile } = CORE_SETTINGS;
    const url = 'https://accounts.example/internal/v1';
    const on = (key: string) => ({ ...valid.environment, [accountsUrl]: url, [accountsKeyFile]: key });
    assert.equal(readWorkerSettings(valid.environment).accounts, null);
    assert.equal(readApiSettings({ ...valid.environment, [accountsUrl]: '', [accountsKeyFile]: '' }).accounts, null);
    for (const read of [readWorkerSettings, readApiSettings]) assert.deepEqual(read(on(file('ak1', `${mark}\n`))).accounts, { baseUrl: url, key: mark });
    for (const name of ['api', 'worker'] as const) {
        refused('no key', await ran(t, name, withValue(accountsUrl, url)), name, accountsKeyFile, 'missing');
        refused('no address', await ran(t, name, withValue(accountsKeyFile, file('ak2', mark))), name, accountsUrl, 'missing');
        refused('a key with a blank', await ran(t, name, on(file('ak3', `${mark} ${mark}`))), name, accountsKeyFile, 'malformed');
    }
});

test('the account service\'s public address: told as it is given, byte for byte, none when empty; alone, not https or written otherwise than a URL is, refused by its name; the worker reads none', async (t) => {
    const { file, mark } = valid;
    const { accountsUrl, accountsKeyFile, accountsPublicUrl } = CORE_SETTINGS;
    const on = { ...valid.environment, [accountsUrl]: 'https://accounts.example/internal/v1', [accountsKeyFile]: file('ak4', mark) };
    const read = (value: string) => readApiSettings({ ...on, [accountsPublicUrl]: value }).accountsPublicUrl;
    assert.equal(readApiSettings(on).accountsPublicUrl, null);
    for (const [given, held] of [['', null], ['https://api.accounts.example', 'https://api.accounts.example'], ['https://api.accounts.example/', 'https://api.accounts.example/'],
        ['https://accounts.example/people', 'https://accounts.example/people'], ['http://127.0.0.1:8080', 'http://127.0.0.1:8080']] as const) assert.equal(read(given), held);
    refused('the port off', await ran(t, 'api', withValue(accountsPublicUrl, `https://${mark}.example`)), 'api', accountsUrl, 'missing');
    for (const [value, reason] of [[mark, 'not_a_url'], [`http://${mark}.example`, 'not_https'], [`https://${mark}.example/?a=1`, 'not_a_url'], [`https://a:${mark}@accounts.example`, 'not_a_url'],
        [`https://${mark}.EXAMPLE`, 'malformed'], [`https://${mark}.example:443`, 'malformed'], [`https://${mark}.example/a/../b`, 'malformed']] as const) {
        refused(reason, await ran(t, 'api', { ...on, [accountsPublicUrl]: value }), 'api', accountsPublicUrl, reason);
    }
    assert.doesNotThrow(() => readWorkerSettings({ ...on, [accountsPublicUrl]: mark }));
});

test('a zone that is not UTC: refused by the variable that sets it, whatever the rest', async (t) => {
    t.after(() => { process.env.TZ = 'UTC'; });
    process.env.TZ = 'Europe/Rome';
    for (const name of ['api', 'worker'] as const) refused(name, await ran(t, name, valid.environment), name, ZONE, 'not_utc');
    refused('schema', await ran(t, 'schema', { ...valid.environment, [SCHEMA_SETTINGS.installerUrlFile]: valid.file('zone-installer', `postgresql://postgres:${valid.mark}@127.0.0.1:1/${valid.mark}\n`) }),
        'schema', ZONE, 'not_utc');
});

// @lesson -- red with a database's name of one character or none taken in a Postgres address (settings.ts, postgresUrlOf): the installer's
// address naming no database went on to be compared, refused for another reason, or connected to the server's default.
test('the schema\'s process: its installer\'s address absent, no URL, of another protocol, naming no database or another than the core\'s, or the core\'s own wrong, refused by its name and its reason; the control, both right, goes on to connect', async (t) => {
    const { file, mark } = valid;
    const installer = (name: string, text: string) => ({ ...valid.environment, [SCHEMA_SETTINGS.installerUrlFile]: file(name, `${text}\n`) });
    const right = `postgresql://postgres:${mark}@127.0.0.1:1/${mark}`;
    const cases: ReadonlyArray<readonly [environment: Record<string, string>, setting: string, reason: string]> = [
        [valid.environment, SCHEMA_SETTINGS.installerUrlFile, 'missing'],
        [installer('i1', `not a url ${mark}`), SCHEMA_SETTINGS.installerUrlFile, 'malformed'],
        [installer('i2', `mysql://postgres:${mark}@127.0.0.1:1/${mark}`), SCHEMA_SETTINGS.installerUrlFile, 'malformed'],
        [installer('i3', `postgresql://postgres:${mark}@127.0.0.1:1/`), SCHEMA_SETTINGS.installerUrlFile, 'malformed'],
        [installer('i4', `postgresql://postgres:${mark}@127.0.0.1:1`), SCHEMA_SETTINGS.installerUrlFile, 'malformed'],
        [installer('i5', `postgresql://postgres:${mark}@127.0.0.1:1/other${mark}`), SCHEMA_SETTINGS.installerUrlFile, 'another_database'],
        [{ ...installer('i6', right), [CORE_SETTINGS.databaseUrlFile]: file('d1', `postgresql://svc_core:${mark}@127.0.0.1:1/\n`) }, CORE_SETTINGS.databaseUrlFile, 'malformed'],
        [{ ...installer('i7', right), [CORE_SETTINGS.databaseUrlFile]: file('d2', `postgresql://postgres:${mark}@127.0.0.1:1/${mark}\n`) }, CORE_SETTINGS.databaseUrlFile, 'another_role'],
    ];
    for (const [environment, setting, reason] of cases) refused(`${setting}, ${reason}`, await ran(t, 'schema', environment), 'schema', setting, reason);
    const { exit, lines, text, opened } = await ran(t, 'schema', installer('i8', right));
    assert.deepEqual([exit, opened, lines.map(({ message, process, why }) => [message, process, why])], [1, ['connected'], [['core_failed', 'schema', 'start']]], text);
    assert.ok(!text.includes(mark), text);
});

test('@lesson the channel\'s chain as the handshake will take it (packages/masker-wire/src/settingFiles.test.ts): a leaf, its authority between and the root the authority file holds, taken; refused by its file in both processes an issuer that is no authority, the authority file of the authority between alone, a signature made with SHA-1, RSA-PSS\'s naming no digest among them, a key of 1024 bits, a leaf its own handshake refuses, a link its issuer did not sign, a leaf no root of the authority file\'s issued', async (t) => {
    const root = testIdentity({ commonName: 'TEST root' });
    const between = testIdentity({ commonName: 'TEST authority between', issuer: root, authority: true });
    const leaf = testIdentity({ commonName: SERVICE_IDENTITY.core, issuer: between });
    const noAuthority = testIdentity({ commonName: 'TEST no authority', issuer: root, signsCertificates: true });
    const rsaRoot = testIdentity({ commonName: 'TEST root of RSA', key: 'rsa' });
    const pssBetween = testIdentity({ commonName: 'TEST between of PSS', issuer: rsaRoot, authority: true, pss: 'default' });
    const weakRoot = testIdentity({ commonName: 'TEST root of 1024 bits', key: 'rsa', rsaBits: 1024 });
    const pem = (identities: readonly TestIdentity[]) => identities.map(({ certificate }) => certificate).join('');
    let files = 0;
    const under = (chain: readonly TestIdentity[], authorities: readonly TestIdentity[]) => {
        files += 1;
        return {
            ...valid.environment, [CORE_SETTINGS.tlsCertFile]: valid.file(`chain-${files}`, pem(chain)), [CORE_SETTINGS.tlsKeyFile]: valid.file(`chain-key-${files}`, keyPem(chain[0]!)),
            [CORE_SETTINGS.tlsCaFile]: valid.file(`chain-root-${files}`, pem(authorities)),
        };
    };
    assert.equal((await ran(t, 'api', under([leaf, between], [root]))).exit, 0, 'the control: a leaf, its authority between, its root');
    for (const name of ['api', 'worker'] as const) {
        for (const [what, environment, setting, reason] of [
            ['an issuer that is no authority', under([testIdentity({ commonName: SERVICE_IDENTITY.core, issuer: noAuthority }), noAuthority], [root]), CORE_SETTINGS.tlsCertFile, 'not_an_authority'],
            ['the authority between alone', under([leaf], [between]), CORE_SETTINGS.tlsCaFile, 'no_root'],
            ['a leaf signed with SHA-1', under([testIdentity({ commonName: SERVICE_IDENTITY.core, issuer: between, digest: 'sha1' }), between], [root]), CORE_SETTINGS.tlsCertFile, 'weak_signature'],
            ['an authority between signed with RSA-PSS, naming no digest', under([testIdentity({ commonName: SERVICE_IDENTITY.core, issuer: pssBetween }), pssBetween], [rsaRoot]), CORE_SETTINGS.tlsCertFile, 'weak_signature'],
            ['a root of an RSA key of 1024 bits', under([testIdentity({ commonName: SERVICE_IDENTITY.core, issuer: weakRoot })], [weakRoot]), CORE_SETTINGS.tlsCaFile, 'weak_key'],
            ['a leaf for servers alone, refused by its own handshake', under([testIdentity({ commonName: SERVICE_IDENTITY.core, issuer: between, usage: 'serverAuth' }), between], [root]), CORE_SETTINGS.tlsCertFile, 'refused_by_handshake'],
            ['a link its issuer did not sign', under([leaf, testIdentity({ commonName: between.commonName, issuer: root, authority: true })], [root]), CORE_SETTINGS.tlsCertFile, 'not_a_chain'],
            ['a leaf no root of the authority file\'s issued', under([leaf], [root]), CORE_SETTINGS.tlsCaFile, 'another_authority'],
        ] as const) refused(`${name}: ${what}`, await ran(t, name, environment), name, setting, reason);
    }
});

test('a certificate out of its dates, expired or not yet valid, the channel\'s own, one of its chain or its authority: refused by its file\'s name in both processes; within them, taken', async (t) => {
    const [past, now, future] = [['200101000000Z', '210101000000Z'], ['200101000000Z', '490101000000Z'], ['480101000000Z', '490101000000Z']] as const;
    const dated = (dates: readonly [string, string], terms: Parameters<typeof testIdentity>[0]) => testIdentity({ ...terms, notBefore: dates[0], notAfter: dates[1] });
    let files = 0;
    const under = (rootDates: readonly [string, string], betweenDates: readonly [string, string], leafDates: readonly [string, string]) => {
        const root = dated(rootDates, { commonName: 'TEST root' });
        const between = dated(betweenDates, { commonName: 'TEST authority between', issuer: root, authority: true });
        const leaf = dated(leafDates, { commonName: SERVICE_IDENTITY.core, issuer: between });
        files += 1;
        return {
            ...valid.environment, [CORE_SETTINGS.tlsCertFile]: valid.file(`dated-${files}`, `${leaf.certificate}${between.certificate}`),
            [CORE_SETTINGS.tlsKeyFile]: valid.file(`dated-key-${files}`, keyPem(leaf)), [CORE_SETTINGS.tlsCaFile]: valid.file(`dated-root-${files}`, root.certificate),
        };
    };
    for (const name of ['api', 'worker'] as const) {
        for (const [what, environment, setting, reason] of [
            ['its own, expired', under(now, now, past), CORE_SETTINGS.tlsCertFile, 'expired'], ['its own, not yet valid', under(now, now, future), CORE_SETTINGS.tlsCertFile, 'not_yet_valid'],
            ['its chain\'s, expired', under(now, past, now), CORE_SETTINGS.tlsCertFile, 'expired'], ['its chain\'s, not yet valid', under(now, future, now), CORE_SETTINGS.tlsCertFile, 'not_yet_valid'],
            ['its authority, expired', under(past, now, now), CORE_SETTINGS.tlsCaFile, 'expired'], ['its authority, not yet valid', under(future, now, now), CORE_SETTINGS.tlsCaFile, 'not_yet_valid'],
        ] as const) refused(`${name}: ${what}`, await ran(t, name, environment), name, setting, reason);
    }
    assert.equal((await ran(t, 'api', under(now, now, now))).exit, 0, 'the control: every one within its dates');
});

test('a secret\'s file that is a link, the environment\'s among them: refused, linked, wherever it leads; a public one may be', async (t) => {
    const linked = (setting: string) => {
        const link = join(folder, valid.mark, `link-${setting}`);
        symlinkSync(valid.environment[setting] as string, link);
        return link;
    };
    for (const setting of [...SECRET_FILES, ...API_SECRET_FILES]) {
        const link = linked(setting);
        refused(setting, await ran(t, 'api', withValue(setting, link)), 'api', setting, 'linked');
        if (SECRET_FILES.includes(setting as never)) refused(setting, await ran(t, 'worker', withValue(setting, link)), 'worker', setting, 'linked');
    }
    const environmentFile = join(folder, valid.mark, 'environment-file');
    writeFileSync(environmentFile, '', { mode: 0o600 });
    const link = join(folder, valid.mark, 'environment-link');
    symlinkSync(environmentFile, link);
    for (const named of [true, false]) refused(`the environment's, named: ${named}`, await ran(t, 'api', valid.environment, link, named), 'api', ENVIRONMENT_FILE, 'linked');
    assert.equal((await ran(t, 'api', withValue(CORE_SETTINGS.tlsCaFile, linked(CORE_SETTINGS.tlsCaFile)))).exit, 0, 'the control: a public file\'s link');
});

test('a secret\'s file whose owner is another user, the environment\'s among them: refused, exposed, its permissions its owner\'s alone', async (t) => {
    const owned = fs.fstatSync;
    /** The file at `path` read as another user's, every other as it is. */
    const anotherOwns = (path: string) => {
        const { ino, dev } = statSync(path);
        t.mock.method(fs, 'fstatSync', (descriptor: number) => {
            const stat = owned(descriptor);
            return stat.ino === ino && stat.dev === dev ? Object.assign(stat, { uid: stat.uid + 1 }) : stat;
        });
        syncBuiltinESMExports();
    };
    t.after(() => syncBuiltinESMExports());
    for (const setting of [...SECRET_FILES, ...API_SECRET_FILES]) {
        anotherOwns(valid.environment[setting] as string);
        refused(setting, await ran(t, 'api', valid.environment), 'api', setting, 'exposed');
        t.mock.restoreAll();
        syncBuiltinESMExports();
    }
    const environmentFile = join(folder, valid.mark, 'another-s-environment');
    writeFileSync(environmentFile, '', { mode: 0o600 });
    anotherOwns(environmentFile);
    refused('the environment\'s', await ran(t, 'api', valid.environment, environmentFile), 'api', ENVIRONMENT_FILE, 'exposed');
    t.mock.restoreAll();
    syncBuiltinESMExports();
    assert.equal((await ran(t, 'api', valid.environment, environmentFile)).exit, 0, 'the control: the same files, this user\'s');
});

test('a secret\'s file and the environment\'s read from the descriptor they were judged on: another file put at the path once judged is not what is read', async (t) => {
    const owned = fs.fstatSync;
    /** Once the file at `path` is judged, another of `text` put at its path, the judged one moved aside. */
    const swappedOnceJudged = (path: string, text: string) => {
        const { ino, dev } = statSync(path);
        t.mock.method(fs, 'fstatSync', (descriptor: number) => {
            const stat = owned(descriptor);
            if (stat.ino === ino && stat.dev === dev) {
                fs.renameSync(path, `${path}.judged`);
                writeFileSync(path, text, { mode: 0o600 });
            }
            return stat;
        });
        syncBuiltinESMExports();
    };
    t.after(() => syncBuiltinESMExports());
    const database = valid.file('judged-database-url', readFileSync(valid.environment[CORE_SETTINGS.databaseUrlFile] as string, 'utf8'));
    swappedOnceJudged(database, `postgresql://postgres:${valid.mark}@db/${valid.mark}\n`);
    assert.equal((await ran(t, 'api', withValue(CORE_SETTINGS.databaseUrlFile, database))).exit, 0, 'the judged address, the core\'s role\'s');
    t.mock.restoreAll();
    const environmentFile = join(folder, valid.mark, 'judged-environment');
    writeFileSync(environmentFile, 'GENESYSBRAIN_SUITE_JUDGED=yes\n', { mode: 0o600 });
    t.after(() => { delete process.env.GENESYSBRAIN_SUITE_JUDGED; delete process.env.GENESYSBRAIN_SUITE_SWAPPED; });
    swappedOnceJudged(environmentFile, 'GENESYSBRAIN_SUITE_SWAPPED=yes\n');
    assert.equal((await ran(t, 'api', valid.environment, environmentFile)).exit, 0);
    t.mock.restoreAll();
    syncBuiltinESMExports();
    assert.deepEqual([process.env.GENESYSBRAIN_SUITE_JUDGED, process.env.GENESYSBRAIN_SUITE_SWAPPED], ['yes', undefined]);
});

test('a file absent, a directory, a FIFO, or past its bound refused; a secret\'s within its group\'s or others\' reach refused, exposed, whoever may read it, where a public one is taken', async (t) => {
    const files = [...SECRET_FILES, ...API_SECRET_FILES, CORE_SETTINGS.tlsCertFile, CORE_SETTINGS.tlsCaFile, CORE_SETTINGS.maskerCertificatesFile];
    const fifo = join(folder, valid.mark, 'fifo');
    execFileSync('mkfifo', ['-m', '600', fifo]);
    for (const setting of files) {
        refused(setting, await ran(t, 'api', withValue(setting, join(folder, valid.mark, 'none'))), 'api', setting, 'unreadable');
        refused(setting, await ran(t, 'api', withValue(setting, join(folder, valid.mark))), 'api', setting, 'unreadable');
        refused(setting, await ran(t, 'api', withValue(setting, fifo)), 'api', setting, 'unreadable');
        refused(setting, await ran(t, 'api', withValue(setting, valid.file('long', valid.mark.repeat(100_000)))), 'api', setting, 'malformed');
    }
    for (const setting of [...SECRET_FILES, ...API_SECRET_FILES]) {
        for (const mode of [0o640, 0o604, 0o620, 0o601, 0o660, 0o666]) {
            const path = valid.file('exposed', readFileSync(valid.environment[setting] as string, 'utf8'));
            chmodSync(path, mode);
            refused(`${setting}, ${mode.toString(8)}`, await ran(t, 'api', withValue(setting, path)), 'api', setting, 'exposed');
            if (SECRET_FILES.includes(setting as never)) refused(`${setting}, ${mode.toString(8)}`, await ran(t, 'worker', withValue(setting, path)), 'worker', setting, 'exposed');
        }
        // The control: the same text for its owner alone, whatever its owner may do to it.
        for (const mode of [0o600, 0o400]) {
            const path = valid.file(`held-${mode.toString(8)}-${setting}`, readFileSync(valid.environment[setting] as string, 'utf8'));
            chmodSync(path, mode);
            assert.equal((await ran(t, 'api', withValue(setting, path))).exit, 0, setting);
        }
    }
});

// @lesson -- red with a secret's ACL unread on macOS (packages/masker-wire/src/settingFiles.ts, aclOf): the core starts on a
// secret another user reads through an entry of its ACL, its mode its owner's alone.
test('@lesson a secret another user may read through an entry of its ACL, its mode 0600 all the same, refused at the core\'s start, exposed: each of its secrets\' files, the API\'s among them', { skip: process.platform === 'darwin' ? false : 'macOS\'s ACL, which its mode does not carry' }, async (t) => {
    for (const setting of [...SECRET_FILES, ...API_SECRET_FILES]) {
        const path = valid.file(`acl-${setting}`, readFileSync(valid.environment[setting] as string, 'utf8'));
        chmodSync(path, 0o600);
        execFileSync('/bin/chmod', ['+a', 'group:staff allow read', path]);
        refused(`${setting}, its group's through its ACL`, await ran(t, 'api', withValue(setting, path)), 'api', setting, 'exposed');
    }
});

test('an address the system does not give: refused by its port\'s setting, or its host\'s where it is not this machine\'s; nothing left listening', async (t) => {
    const { listen } = Server.prototype;
    for (const [code, internal, publicOne, reason] of [
        ['EADDRINUSE', CORE_SETTINGS.internalPort, CORE_SETTINGS.publicPort, 'address_in_use'], ['EACCES', CORE_SETTINGS.internalPort, CORE_SETTINGS.publicPort, 'address_refused'],
        ['EADDRNOTAVAIL', CORE_SETTINGS.internalHost, CORE_SETTINGS.publicHost, 'address_refused'],
    ] as const) {
        for (const [i, setting] of [internal, publicOne].entries()) {
            const servers: Server[] = [];
            const mocked = t.mock.method(Server.prototype, 'listen', function (this: Server, ...given: Parameters<typeof listen>) {
                servers.push(this);
                if (servers.length - 1 < i) return listen.apply(this, given);
                process.nextTick(() => this.emit('error', Object.assign(new Error('refused'), { code })));
                return this;
            });
            let text = '';
            const exit = await runApi({ environment: valid.environment, environmentFile: null, logger: createCoreLogger({ sink: { write: (line) => { text += line; } } }), told: new AbortController().signal });
            mocked.mock.restore();
            const [line, ...more] = text.trim().split('\n').map((each) => JSON.parse(each) as Record<string, unknown>);
            assert.deepEqual([exit, line?.message, line?.setting, line?.reason, more], [1, 'core_start_refused', setting, reason, []], `${code}: ${text}`);
            assert.deepEqual([servers.length, servers.filter((server) => server.listening)], [i + 1, []]);
        }
    }
});

test('the environment\'s file: read where it is there, under what the environment says; refused where its group or others may reach it, where it is no file, or none where it was named; none is none otherwise', async (t) => {
    const path = join(folder, '.env-suite');
    const name = 'GENESYSBRAIN_SUITE_READS_THE_FILE';
    t.after(() => { delete process.env[name]; });
    writeFileSync(path, `${name}=${valid.mark}\n`, { mode: 0o600 });
    assert.equal((await ran(t, 'api', valid.environment, path)).exit, 0);
    assert.equal(process.env[name], valid.mark, 'read into the process\'s environment');
    assert.equal((await ran(t, 'api', valid.environment, join(folder, 'none'), false)).exit, 0, 'none where none was named');
    refused('none where it was named', await ran(t, 'api', valid.environment, join(folder, 'none')), 'api', ENVIRONMENT_FILE, 'unreadable');
    for (const mode of [0o644, 0o640, 0o604]) {
        chmodSync(path, mode);
        for (const each of ['api', 'worker'] as const) refused(mode.toString(8), await ran(t, each, valid.environment, path), each, ENVIRONMENT_FILE, 'exposed');
    }
    mkdirSync(join(folder, 'a-folder'), { mode: 0o755 });
    refused('a folder', await ran(t, 'api', valid.environment, join(folder, 'a-folder')), 'api', ENVIRONMENT_FILE, 'unreadable');
    refused('under a file', await ran(t, 'api', valid.environment, join(path, 'env'), false), 'api', ENVIRONMENT_FILE, 'unreadable');
    const fifo = join(folder, 'a-fifo');
    execFileSync('mkfifo', ['-m', '600', fifo]);
    refused('a FIFO', await ran(t, 'api', valid.environment, fifo), 'api', ENVIRONMENT_FILE, 'unreadable');
    chmodSync(path, 0o200);
    if (process.getuid?.() !== 0) refused('one its process may not read', await ran(t, 'api', valid.environment, path, false), 'api', ENVIRONMENT_FILE, 'unreadable');
});

test('each default: the pool of ten connections, the loopback, the models\' own; and the sign-in\'s callback under the issuer; the identity\'s secret and the models\' key their files\', never the environment\'s', async () => {
    const optional = [CORE_SETTINGS.poolSize, CORE_SETTINGS.publicHost, CORE_SETTINGS.internalHost, MODEL_SETTINGS.baseUrl];
    const settings = readApiSettings({
        ...Object.fromEntries(Object.entries(valid.environment).filter(([key]) => !optional.includes(key as never))), [IDENTITY_SECRET]: ' a secret the port refuses', [MODEL_KEY]: ' a key the client refuses',
    });
    assert.deepEqual([settings.database.max, POOL_SIZE, settings.public.host, settings.internal.host, settings.models.baseUrl], [10, 10, '127.0.0.1', '127.0.0.1', 'https://api.openai.com/v1']);
    assert.equal(settings.identity.signIn.redirectUri, `https://api.${valid.mark}.example/oauth/callback`);
    assert.ok(!JSON.stringify(settings.identity).includes(`TEST${valid.mark}`), 'the secret is no member of what was read');
    assert.equal(settings.models.apiKey.authorization(), `Bearer TEST-${valid.mark}`, 'the key its file\'s');
    assert.deepEqual([new URL(settings.database.url).username, TICKET_KEY_LEAST_BYTES], ['svc_core', TICKET_KEY_BYTES]);
});

test('each setting the API reads is read once at its start, held or not, the models\' among them, and nothing beside them', () => {
    const reads = new Map<string, number>();
    readApiSettings(new Proxy(valid.environment, { get(target, key) {
        if (typeof key === 'string') reads.set(key, (reads.get(key) ?? 0) + 1);
        return Reflect.get(target, key);
    } }));
    const settings = SETTING_NAMES.filter((name) => name !== ENVIRONMENT_FILE && name !== ZONE && !Object.values<string>(SCHEMA_SETTINGS).includes(name));
    assert.deepEqual([settings.filter((name) => reads.get(name) !== 1), [...reads.keys()].filter((name) => !settings.includes(name))], [[], []]);
    // @lesson -- red where the core's start reads a model of a search's answer, which the masker completes: the core holds none.
    assert.deepEqual([MODEL_SETTINGS.answer, MODEL_SETTINGS.reason, MODEL_SETTINGS.answerFast, MODEL_SETTINGS.reasonFast].filter((name) => reads.has(name)), []);
});

test('every setting the processes read is said once in .env.example, with nothing after its name, and no other is but the masker\'s models, under its own heading; the zone has its one value', () => {
    const example = readFileSync(join(import.meta.dirname, '..', '..', '..', '..', '.env.example'), 'utf8');
    const said = [...example.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, name, value]) => [name as string, value as string] as const);
    assert.deepEqual(said.filter(([, value]) => value !== ''), [[ZONE, 'UTC']]);
    // @lesson -- red where .env.example lists the answer's models among the core's: a deployment names them for a core that reads none.
    const masker = example.slice(example.indexOf('\n# -- The masker:'));
    const maskers = [...masker.matchAll(/^([A-Z_]+)=/gm)].map(([, name]) => name as string);
    assert.deepEqual(maskers.filter((name) => SETTING_NAMES.includes(name)), [], 'the masker\'s heading names none of the core\'s');
    assert.deepEqual(said.map(([name]) => name).filter((name) => !maskers.includes(name)).sort(), SETTING_NAMES.filter((name) => name !== ENVIRONMENT_FILE).sort());
    assert.deepEqual(maskers.sort(), [...Object.values(MODEL_SETTINGS).filter((name) => name !== MODEL_KEY && !MODEL_NAMES.includes(name)), ...Object.values(RELEASE_SETTINGS)].sort(),
        'the models and the release\'s destination no process of the core\'s reads');
});
