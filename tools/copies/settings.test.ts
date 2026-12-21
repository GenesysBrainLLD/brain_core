// The copies' settings and places (settings.ts, place.ts): a bucket named by its endpoint of https, its region, its credentials' profile and
// its own authority, or a folder by its absolute path; each setting missing or malformed refused by its name, never by its value; a key
// file another may read refused; a bucket's place and a folder's holding the same names under their prefix.
//
// @lesson -- red where an endpoint of http or a relative folder is taken, where a credentials file another may read is read, where a
// refusal says a setting's value, where a place lists another prefix's objects, or where a path left out is not as the archive names it.

import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SettingRefused } from '../../packages/masker-wire/src/settingFiles.ts';
import { COPIES_KEY_TYPE } from './age.ts';
import { bucketPlace, folderPlace } from './place.ts';
import { NAMES, credentialsOf, databaseOf, identityFrom, keptDaysOf, leavesOutOf, placeOf, recipientFrom } from './settings.ts';
import { s3Double } from './testing/s3Double.ts';

const folder = (): string => mkdtempSync(join(tmpdir(), 'gb-settings-'));
const refused = (run: () => unknown, setting: string, reason?: string): void => {
    assert.throws(run, (error: unknown) => error instanceof SettingRefused && error.setting === setting && (reason === undefined || error.reason === reason)
        && !/TESTSECRET|AKIDTEST/.test(error.message));
};
const CREDENTIALS = '[default]\naws_access_key_id = AKIDTEST\naws_secret_access_key = TESTSECRET\n\n[restore]\naws_access_key_id=AKIDREAD\naws_secret_access_key=TESTREAD\naws_session_token=TOKEN\n';

test('a bucket is named by an https endpoint, a region and a credentials file of its user\'s alone; its profile the one named', () => {
    const root = folder();
    try {
        const file = join(root, 'aws');
        writeFileSync(file, CREDENTIALS, { mode: 0o600 });
        const env = { [NAMES.place]: 's3://copies-bucket/gb/', [NAMES.endpoint]: 'https://s3.test-1.example', [NAMES.region]: 'test-1', [NAMES.credentials]: file };
        const place = placeOf(env);
        assert.equal(place.where, 's3://copies-bucket/gb/');
        place.close();
        assert.deepEqual(credentialsOf(CREDENTIALS, 'x'), { accessKeyId: 'AKIDTEST', secretAccessKey: 'TESTSECRET', sessionToken: null });
        assert.deepEqual(credentialsOf(CREDENTIALS, 'x', 'restore'), { accessKeyId: 'AKIDREAD', secretAccessKey: 'TESTREAD', sessionToken: 'TOKEN' });
        refused(() => credentialsOf(CREDENTIALS, 'x', 'none'), 'x', 'malformed');
        refused(() => placeOf({ ...env, [NAMES.endpoint]: 'http://s3.test-1.example' }), NAMES.endpoint, 'malformed');
        refused(() => placeOf({ ...env, [NAMES.endpoint]: 'https://s3.test-1.example/path' }), NAMES.endpoint, 'malformed');
        refused(() => placeOf({ ...env, [NAMES.region]: 'Test 1' }), NAMES.region, 'malformed');
        refused(() => placeOf({ ...env, [NAMES.region]: '' }), NAMES.region, 'missing');
        refused(() => placeOf({ ...env, [NAMES.pathStyle]: 'yes' }), NAMES.pathStyle, 'malformed');
        refused(() => placeOf({ ...env, [NAMES.profile]: 'a b' }), NAMES.profile, 'malformed');
        refused(() => placeOf({ ...env, [NAMES.credentials]: join(root, 'none') }), NAMES.credentials);
        chmodSync(file, 0o644);
        refused(() => placeOf(env), NAMES.credentials, 'exposed');
        refused(() => placeOf({}), NAMES.place, 'missing');
        refused(() => placeOf({ [NAMES.place]: 'relative/folder' }), NAMES.place, 'malformed');
        refused(() => placeOf({ [NAMES.place]: 's3://' }), NAMES.place, 'malformed');
        assert.equal(placeOf({ [NAMES.place]: root }).where, root);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the recipient a copy is made for, the key that reads it, of its user\'s alone; the days kept; what the folder\'s copy leaves out', () => {
    const root = folder();
    try {
        const { privateKey, publicKey } = generateKeyPairSync(COPIES_KEY_TYPE);
        writeFileSync(join(root, 'key'), privateKey.export({ type: 'pkcs8', format: 'pem' }) as string, { mode: 0o600 });
        writeFileSync(join(root, 'recipient'), publicKey.export({ type: 'spki', format: 'pem' }) as string, { mode: 0o644 });
        assert.deepEqual(recipientFrom({ [NAMES.recipient]: join(root, 'recipient') }).raw, identityFrom({ [NAMES.key]: join(root, 'key') }).raw);
        refused(() => recipientFrom({ [NAMES.recipient]: join(root, 'key') }), NAMES.recipient, 'malformed');
        chmodSync(join(root, 'key'), 0o640);
        refused(() => identityFrom({ [NAMES.key]: join(root, 'key') }), NAMES.key, 'exposed');
        refused(() => identityFrom({}), NAMES.key, 'missing');
        assert.equal(keptDaysOf({}), 30);
        assert.equal(keptDaysOf({ [NAMES.keptDays]: '7' }), 7);
        for (const days of ['0', '-1', '30d', '99999']) refused(() => keptDaysOf({ [NAMES.keptDays]: days }), NAMES.keptDays, 'malformed');
        assert.deepEqual(leavesOutOf({ [NAMES.leavesOut]: ' secrets/model-key , secrets/masker/test-secrets.json,./notes/' }), ['secrets/model-key', 'secrets/masker/test-secrets.json', 'notes']);
        assert.deepEqual(leavesOutOf({}), ['secrets/model-key'], 'the provider\'s key left out though no setting names it');
        for (const path of ['/etc/passwd', 'secrets/../..', '.', './/']) refused(() => leavesOutOf({ [NAMES.leavesOut]: path }), NAMES.leavesOut, 'malformed');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the folder\'s paths the settings leave out, each as the archive names it: `.` and repeated slashes, anywhere in it, taken out', () => {
    assert.deepEqual(leavesOutOf({ [NAMES.leavesOut]: 'secrets//masker/./test-secrets.json,./keys/./,notes///,secrets/./model-key' }),
        ['secrets/model-key', 'secrets/masker/test-secrets.json', 'keys', 'notes']);
});

test('the restore\'s database by its URL file: libpq\'s environment, the password in none of its arguments', () => {
    const root = folder();
    try {
        const file = join(root, 'url');
        writeFileSync(file, 'postgresql://postgres:TESTSECRET%2Fx@database:5432/genesysbrain\n', { mode: 0o600 });
        assert.deepEqual(databaseOf({ [NAMES.restoreDatabaseUrl]: file }), { PGHOST: 'database', PGPORT: '5432', PGUSER: 'postgres', PGPASSWORD: 'TESTSECRET/x', PGDATABASE: 'genesysbrain' });
        writeFileSync(file, 'postgresql://postgres@database/genesysbrain?sslmode=disable\n', { mode: 0o600 });
        refused(() => databaseOf({ [NAMES.restoreDatabaseUrl]: file }), NAMES.restoreDatabaseUrl, 'malformed');
        writeFileSync(file, 'mysql://postgres@database/genesysbrain\n', { mode: 0o600 });
        refused(() => databaseOf({ [NAMES.restoreDatabaseUrl]: file }), NAMES.restoreDatabaseUrl, 'malformed');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a bucket\'s place and a folder\'s hold the same names under their prefix, list their own alone, and leave nothing half written', async () => {
    const credentials = { accessKeyId: 'TESTKEY', secretAccessKey: 'TEST secret', sessionToken: null };
    const double = await s3Double({ bucket: 'copies', region: 'test-1', credentials });
    const root = folder();
    const places = [
        bucketPlace({ endpoint: double.endpoint, region: 'test-1', bucket: 'copies', pathStyle: true, credentials, ca: double.ca }, 'gb/'),
        folderPlace(root, 'gb/'),
    ];
    try {
        double.objects.set('other/7001/wal/x', { body: Buffer.from('another prefix'), modifiedAt: new Date().toISOString() });
        writeFileSync(join(root, 'outside'), 'another prefix');
        for (const place of places) {
            await place.put('7001/wal/000000010000000000000001', Buffer.from('a'));
            await place.putStream('7001/base/20261218T100000Z-000000010000000000000001/data', (async function* () { yield Buffer.from('b'); yield Buffer.from('c'); })());
            await place.put('folder/20261218T100000Z', Buffer.from('d'));
            assert.deepEqual((await place.list('')).map((h) => [h.name, h.bytes]), [
                ['7001/base/20261218T100000Z-000000010000000000000001/data', 2], ['7001/wal/000000010000000000000001', 1], ['folder/20261218T100000Z', 1]], place.where);
            assert.deepEqual((await place.list('7001/wal/')).map((h) => h.name), ['7001/wal/000000010000000000000001'], place.where);
            assert.ok((await place.list('')).every((h) => !Number.isNaN(Date.parse(h.modifiedAt))), place.where);
            await assert.rejects(place.putStream('folder/broken', (async function* () { yield Buffer.from('x'); throw new Error('the source failed'); })()), /the source failed/);
            assert.equal(await place.has('folder/broken'), false, place.where);
            await place.remove('folder/20261218T100000Z');
            assert.equal(await place.get('folder/20261218T100000Z'), null, place.where);
        }
        assert.deepEqual((await places[1]!.list('')).map((h) => h.name).filter((n) => n.endsWith('.part')), []);
    } finally {
        places.forEach((p) => p.close());
        await double.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson each setting of the place refused by its own reason; a bucket\'s prefix as a folder\'s, a folder by its absolute path alone', () => {
    const root = folder();
    try {
        refused(() => credentialsOf('[default]\naws_access_key_id = AKIDTEST\n', 'C'), 'C', 'malformed');
        refused(() => credentialsOf('[default]\naws_secret_access_key = TESTSECRET\n', 'C'), 'C', 'malformed');
        const url = join(root, 'url');
        const database = (text: string): Readonly<Record<string, string>> => {
            writeFileSync(url, `${text}\n`, { mode: 0o600 });
            return databaseOf({ [NAMES.restoreDatabaseUrl]: url });
        };
        assert.equal(database('postgresql://postgres@database/genesysbrain')['PGPORT'], '5432');
        assert.equal(database('postgres://postgres@database:6543/genesysbrain')['PGPORT'], '6543');
        for (const text of ['no url', 'http://postgres@database/genesysbrain', 'postgresql:///genesysbrain', 'postgresql://database/genesysbrain',
            'postgresql://postgres@database/']) refused(() => database(text), NAMES.restoreDatabaseUrl, 'malformed');
        writeFileSync(join(root, 'aws'), CREDENTIALS, { mode: 0o600 });
        const bucket = { [NAMES.endpoint]: 'https://s3.test.example/', [NAMES.region]: 'test-1', [NAMES.credentials]: join(root, 'aws') };
        const where = (place: string, more: Readonly<Record<string, string>> = {}): string => {
            const opened = placeOf({ ...bucket, [NAMES.place]: place, ...more });
            opened.close();
            return opened.where;
        };
        assert.deepEqual([where('s3://copies'), where('s3://copies/gb'), where('s3://copies/gb/'), where('s3://copies/gb', { [NAMES.pathStyle]: 'true' })],
            ['s3://copies/', 's3://copies/gb/', 's3://copies/gb/', 's3://copies/gb/']);
        for (const endpoint of ['no url', 'http://s3.test.example/', 'https://s3.test.example/copies', 'https://s3.test.example/?a=1', 'https://user@s3.test.example/']) {
            refused(() => where('s3://copies', { [NAMES.endpoint]: endpoint }), NAMES.endpoint, 'malformed');
        }
        refused(() => where('s3://copies', { [NAMES.pathStyle]: 'yes' }), NAMES.pathStyle, 'malformed');
        assert.equal(placeOf({ [NAMES.place]: root }).where, root);
        for (const place of ['/srv/copies/../instance', 'copies', 's3://C']) refused(() => placeOf({ [NAMES.place]: place }), NAMES.place, 'malformed');
        // A key file that holds no key: refused malformed, as the setting; a recipient's file not named: missing, not malformed.
        writeFileSync(join(root, 'key'), 'no key\n', { mode: 0o600 });
        refused(() => identityFrom({ [NAMES.key]: join(root, 'key') }), NAMES.key, 'malformed');
        refused(() => recipientFrom({}), NAMES.recipient, 'missing');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a bucket reached through the authority its settings name, and refused where they name none it trusts', async () => {
    const credentials = { accessKeyId: 'AKIDTEST', secretAccessKey: 'TESTSECRET', sessionToken: null };
    const double = await s3Double({ bucket: 'copies', region: 'test-1', credentials });
    const root = folder();
    try {
        writeFileSync(join(root, 'aws'), CREDENTIALS, { mode: 0o600 });
        writeFileSync(join(root, 'ca'), double.ca, { mode: 0o644 });
        const env = { [NAMES.place]: 's3://copies/gb', [NAMES.endpoint]: double.endpoint.toString(), [NAMES.region]: 'test-1', [NAMES.pathStyle]: 'true',
            [NAMES.credentials]: join(root, 'aws') };
        const trusted = placeOf({ ...env, [NAMES.ca]: join(root, 'ca') });
        await trusted.put('folder/20261218T100000Z', Buffer.from('d'));
        assert.deepEqual([...double.objects.keys()], ['gb/folder/20261218T100000Z']);
        trusted.close();
        const untrusted = placeOf(env);
        await assert.rejects(untrusted.put('folder/20261218T110000Z', Buffer.from('e')), /certificate/);
        untrusted.close();
    } finally {
        await double.close();
        rmSync(root, { recursive: true, force: true });
    }
});
