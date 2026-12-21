// The watch's settings (settings.ts): each part's address, the certificates' files, the volumes and their fills, the core's role's URL from
// its file and the database's own address, and each bound, its default where it is not given; each setting missing where it must be, or
// malformed, refused by its name and never by its value.
//
// @lesson -- red where a malformed address, list, name or bound is taken, where a bound outside its range is kept or one at its edge
// refused, where a pair's value of one character is refused, where a default is not the guide's, or where a refusal says the setting's
// value.

import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SettingRefused } from '../../packages/masker-wire/src/settingFiles.ts';
import { BOUND_NAMES, WATCH_NAMES, boundsOf, hostPortOf, pairsOf, urlOf, watchSettingsOf } from './settings.ts';
import { DEFAULT_BOUNDS, type Bounds } from './states.ts';

const refused = (run: () => unknown, setting: string, reason = 'malformed'): void => {
    assert.throws(run, (error: unknown) => error instanceof SettingRefused && error.setting === setting && error.reason === reason
        && !/TESTPASSWORD|TESTVALUE/.test(error.message), setting);
};

test('@lesson the defaults are the guide\'s: every minute, two processes of the API, the GPU read, the status on 9189, the bounds the watch\'s own', () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-watch-settings-'));
    try {
        const url = join(root, 'database-url');
        writeFileSync(url, 'postgresql://svc_core:TESTPASSWORD@pooler:6432/genesysbrain\n');
        chmodSync(url, 0o600);
        const s = watchSettingsOf({ [WATCH_NAMES.databaseUrl]: url });
        assert.deepEqual([s.installation, s.everyMs, s.statusPort, s.corePort, s.coreProcesses, s.gpu], ['genesysbrain', 60_000, 9189, 8080, 2, true]);
        assert.deepEqual([s.corePods, s.maskerEdge, s.runtimes, s.pooler, s.front, s.coreHost, s.edgeHost, s.issuer], Array(8).fill(null));
        assert.deepEqual([s.certificateFiles, s.volumes, s.fills, s.copies], [[], [], [], []], 'no copies read where the installation names none');
        assert.deepEqual(s.bounds, DEFAULT_BOUNDS);
        assert.deepEqual([s.bounds.unprotectedMostSeconds, s.bounds.lockWaitMostSeconds], [300, 10], 'the owner\'s five minutes; half the core\'s statement bound');
        assert.deepEqual([BOUND_NAMES.unprotectedMostSeconds, BOUND_NAMES.lockWaitMostSeconds], ['GENESYSBRAIN_WATCH_UNPROTECTED_MOST_SECONDS', 'GENESYSBRAIN_WATCH_LOCK_WAIT_MOST_SECONDS']);
        assert.deepEqual(s.database, { PGHOST: 'pooler', PGPORT: '6432', PGUSER: 'svc_core', PGPASSWORD: 'TESTPASSWORD', PGDATABASE: 'genesysbrain' });
        // The database's own address in the place of the pooler's, the role and its password the file's.
        const direct = watchSettingsOf({ [WATCH_NAMES.databaseUrl]: url, [WATCH_NAMES.databaseHost]: 'database', [WATCH_NAMES.databasePort]: '5432' });
        assert.deepEqual([direct.database['PGHOST'], direct.database['PGPORT'], direct.database['PGUSER']], ['database', '5432', 'svc_core']);
        refused(() => watchSettingsOf({ [WATCH_NAMES.databaseUrl]: url, [WATCH_NAMES.databasePort]: '54x2' }), WATCH_NAMES.databasePort);
        refused(() => watchSettingsOf({}), WATCH_NAMES.databaseUrl, 'missing');
        chmodSync(url, 0o644);
        refused(() => watchSettingsOf({ [WATCH_NAMES.databaseUrl]: url }), WATCH_NAMES.databaseUrl, 'exposed');
        chmodSync(url, 0o600);
        // Each part's address read, each list by its pairs.
        const full = watchSettingsOf({
            [WATCH_NAMES.databaseUrl]: url, [WATCH_NAMES.installation]: 'TEST installation', [WATCH_NAMES.everySeconds]: '30', [WATCH_NAMES.corePods]: 'watch-core-api',
            [WATCH_NAMES.coreProcesses]: '3', [WATCH_NAMES.maskerEdge]: 'https://masker-edge:9443/x', [WATCH_NAMES.pooler]: 'pooler:6432', [WATCH_NAMES.gpu]: 'off',
            [WATCH_NAMES.volumes]: 'node=/run/watch/node', [WATCH_NAMES.fills]: 'database=http://watch-database:9190/', [WATCH_NAMES.coreHost]: 'core.installation.test',
            [WATCH_NAMES.copies]: 'database=http://watch-database:9187/status,issuer=http://keycloak-db.identity:9187/status',
        });
        assert.deepEqual(full.copies, [['database', 'http://watch-database:9187/status'], ['issuer', 'http://keycloak-db.identity:9187/status']]);
        assert.deepEqual([full.installation, full.everyMs, full.corePods, full.coreProcesses, full.maskerEdge, full.pooler, full.gpu, full.volumes, full.fills, full.coreHost],
            ['TEST installation', 30_000, 'watch-core-api', 3, 'https://masker-edge:9443/x', { host: 'pooler', port: 6432 }, false, [['node', '/run/watch/node']],
                [['database', 'http://watch-database:9190/']], 'core.installation.test']);
        for (const [name, value] of [[WATCH_NAMES.installation, '-TESTVALUE'], [WATCH_NAMES.gpu, 'TESTVALUE'], [WATCH_NAMES.coreHost, 'TESTVALUE/x'],
            [WATCH_NAMES.everySeconds, '9'], [WATCH_NAMES.coreProcesses, '0'], [WATCH_NAMES.statusPort, '65536'], [WATCH_NAMES.fills, 'database=ftp://TESTVALUE/'],
            [WATCH_NAMES.copies, 'TESTVALUE'], [WATCH_NAMES.copies, 'database=TESTVALUE'], [WATCH_NAMES.pooler, 'TESTVALUE']] as const) {
            refused(() => watchSettingsOf({ [WATCH_NAMES.databaseUrl]: url, [name]: value }), name);
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson each bound read by its name within its range, refused outside it or malformed; a list of pairs, a URL and an address by their forms', () => {
    const ranges: Readonly<Record<keyof Bounds, readonly [number, number]>> = {
        rounds: [1, 60], returnRounds: [1, 1_440], diskFreeLeast: [0, 99], memoryFreeLeast: [0, 99], gpuMemoryMost: [1, 100], gpuTemperatureMost: [30, 120],
        certificateDaysLeast: [0, 3_650], copyAgeMostHours: [1, 1_440], unprotectedMostSeconds: [30, 86_400], deletionLateMostSeconds: [0, 2_592_000],
        erasureMostSeconds: [60, 2_592_000], queueWaitMostSeconds: [60, 2_592_000], lockWaitMostSeconds: [1, 3_600], remindHours: [1, 720],
    };
    for (const key of Object.keys(DEFAULT_BOUNDS) as Array<keyof Bounds>) {
        const name = BOUND_NAMES[key];
        const [least, most] = ranges[key];
        assert.equal(boundsOf({ [name]: String(least) })[key], least, name);
        assert.equal(boundsOf({ [name]: ` ${most} ` })[key], most, name);
        assert.equal(boundsOf({ [name]: '' })[key], DEFAULT_BOUNDS[key], `${name}: empty is its default`);
        if (least > 0) refused(() => boundsOf({ [name]: String(least - 1) }), name);
        refused(() => boundsOf({ [name]: String(most + 1) }), name);
        refused(() => boundsOf({ [name]: '1.5' }), name);
    }
    assert.equal(new Set(Object.values(BOUND_NAMES)).size, Object.keys(DEFAULT_BOUNDS).length, 'a name for each bound, none twice');
    // The pairs: each a lowercase name and a value, comma separated, each name once.
    const list = 'GENESYSBRAIN_WATCH_TEST_LIST';
    assert.deepEqual(pairsOf({ [list]: ' a=/x , b-2=/y,' }, list), [['a', '/x'], ['b-2', '/y']]);
    assert.deepEqual(pairsOf({}, list), []);
    for (const text of ['a', 'a=', '=x', 'A=/x', 'a=/x,a=/y', '2a=/x']) refused(() => pairsOf({ [list]: text }, list), list);
    // A URL of http or https alone; an address a host and a port, of a name, an IPv4 or a bracketed IPv6.
    const one = 'GENESYSBRAIN_WATCH_TEST_ONE';
    assert.equal(urlOf({ [one]: 'http://watch-database:9187/status' }, one), 'http://watch-database:9187/status');
    assert.equal(urlOf({}, one), null);
    for (const text of ['ftp://x/', 'watch-database:9187', 'http//x']) refused(() => urlOf({ [one]: text }, one), one);
    assert.deepEqual(hostPortOf({ [one]: '[::1]:6432' }, one), { host: '::1', port: 6432 });
    assert.deepEqual(hostPortOf({ [one]: '10.0.0.1:1' }, one), { host: '10.0.0.1', port: 1 });
    assert.equal(hostPortOf({}, one), null);
    for (const text of ['pooler', 'pooler:0', 'pooler:65536', 'pooler:x', ':6432']) refused(() => hostPortOf({ [one]: text }, one), one);
});

test('@lesson the round\'s period, each port and the API\'s processes read at each edge of their ranges, refused past either', () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-watch-settings-'));
    try {
        const url = join(root, 'database-url');
        writeFileSync(url, 'postgresql://svc_core:TESTPASSWORD@pooler:6432/genesysbrain\n');
        chmodSync(url, 0o600);
        for (const [name, least, most, key, scale] of [[WATCH_NAMES.everySeconds, 10, 3_600, 'everyMs', 1000], [WATCH_NAMES.statusPort, 1, 65_535, 'statusPort', 1],
            [WATCH_NAMES.corePort, 1, 65_535, 'corePort', 1], [WATCH_NAMES.coreProcesses, 1, 64, 'coreProcesses', 1]] as const) {
            for (const edge of [least, most]) assert.equal(watchSettingsOf({ [WATCH_NAMES.databaseUrl]: url, [name]: String(edge) })[key], edge * scale, `${name}: ${edge}`);
            for (const past of [least - 1, most + 1]) refused(() => watchSettingsOf({ [WATCH_NAMES.databaseUrl]: url, [name]: String(past) }), name);
        }
        assert.deepEqual(watchSettingsOf({ [WATCH_NAMES.databaseUrl]: url, [WATCH_NAMES.pooler]: 'pooler:65535' }).pooler, { host: 'pooler', port: 65_535 });
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a pair\'s value of one character read, a volume at the root; a name with no value refused', () => {
    const list = 'GENESYSBRAIN_WATCH_TEST_LIST';
    assert.deepEqual(pairsOf({ [list]: 'root=/,node=/run/watch/node' }, list), [['root', '/'], ['node', '/run/watch/node']]);
    refused(() => pairsOf({ [list]: 'node' }, list), list);
});
