// The masker's custody restored offline (restoreDocument.ts, tools/custody/restoreMasker.ts): from the lost masker's backup, its recovery
// key and a new masker's fresh document, a document the new masker starts from -- its own keys and certificates, the lost one's K_wrap
// ring -- which reopens what the lost one wrapped; a TEST restore's under the new anchor, the old refusing its certificates. Refused: a
// recovery key not the backup's, another environment, a file another may read, a document already where it would be written.
//
// @lesson -- red where the restored masker starts but reopens nothing written before, where the command overwrites a document, reads a
// recovery key another may read, reads none as a PKCS#8 PEM, or prints a key; where the backup is opened before the fresh document is
// checked, or a module importing the command restores.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createPrivateKey, generateKeyPairSync } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { BackupRefused } from './backup.ts';
import { SettingRefused } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { recoveryKeyOf, writeRestoredSecrets } from './restoreDocument.ts';
import { fileSecretStore } from './secretStore.ts';
import { MaskerKeyUncertified, startCustody } from './start.ts';
import { NOW_S, manualClock } from './testing/material.ts';
import { provisionDev, writeDevProvision, type ProvisionPaths } from './testing/provision.ts';

const COMMAND = join(import.meta.dirname, '..', '..', '..', '..', 'tools', 'custody', 'restoreMasker.ts');

test('@lesson a new masker started from the restored document reopens what the lost one wrapped, its own keys and certificates beside', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-masker-restore-'));
    try {
        const lost = provisionDev({ now: NOW_S });
        const lostPaths = await writeDevProvision(join(root, 'lost'), join(root, 'lost-recovery'), lost);
        const clock = manualClock();
        const before = await startCustody({ store: fileSecretStore(lostPaths.secrets), anchor: lost.anchor, clock });
        const workspaceRoot = before.mintWorkspaceRoot('prj_canary');
        const epoch = before.mintSpaceEpochKey('prj_canary', 'space_ops');
        const opened = { root: before.openRoot('prj_canary', workspaceRoot), epoch: before.openEpochKey('prj_canary', 'space_ops', epoch, 'encrypt') };

        // The masker is lost; a new one is provisioned under a new TEST anchor, and its document given the lost one's ring.
        const fresh = provisionDev({ now: NOW_S });
        const freshPaths: ProvisionPaths = await writeDevProvision(join(root, 'fresh'), join(root, 'fresh-recovery'), fresh);
        const restored = join(root, 'restored-secrets.json');
        const done = writeRestoredSecrets({ backup: lostPaths.backup, recoveryKey: lostPaths.recoveryKey, fresh: freshPaths.secrets, restored });
        assert.deepEqual(done, { env: 'dev', wrapKid: before.wrapKid() });
        assert.equal((readFileSync(restored).length > 0) && (spawnSync('stat', [process.platform === 'darwin' ? '-f' : '-c', process.platform === 'darwin' ? '%Lp' : '%a', restored]).stdout.toString().trim()), '600');

        const after = await startCustody({ store: fileSecretStore(restored), anchor: fresh.anchor, clock });
        assert.equal(after.wrapKid(), before.wrapKid());
        assert.deepEqual(after.openRoot('prj_canary', workspaceRoot), opened.root);
        assert.deepEqual(after.openEpochKey('prj_canary', 'space_ops', epoch, 'encrypt'), opened.epoch);
        assert.notEqual(after.currentReplySigner().kid, before.currentReplySigner().kid, 'a new masker: its own reply key');
        await assert.rejects(startCustody({ store: fileSecretStore(restored), anchor: lost.anchor, clock }), MaskerKeyUncertified, 'its certificates are the new anchor\'s');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('refused: a recovery key not the backup\'s, another environment, a key another may read, a document already there; the command prints no key', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-masker-restore-'));
    try {
        const lost = await writeDevProvision(join(root, 'lost'), join(root, 'lost-recovery'), provisionDev({ now: NOW_S }));
        const fresh = await writeDevProvision(join(root, 'fresh'), join(root, 'fresh-recovery'), provisionDev({ now: NOW_S }));
        const staging = await writeDevProvision(join(root, 'staging'), join(root, 'staging-recovery'), provisionDev({ now: NOW_S, env: 'staging' }));
        const out = (name: string): string => join(root, name);
        assert.throws(() => writeRestoredSecrets({ backup: lost.backup, recoveryKey: fresh.recoveryKey, fresh: fresh.secrets, restored: out('a') }),
            (e: unknown) => e instanceof BackupRefused && e.code === 'backup_key_unknown');
        assert.throws(() => writeRestoredSecrets({ backup: lost.backup, recoveryKey: lost.recoveryKey, fresh: staging.secrets, restored: out('b') }),
            (e: unknown) => e instanceof BackupRefused && e.code === 'backup_env_mismatch');
        assert.equal(existsSync(out('a')) || existsSync(out('b')), false, 'nothing written where it was refused');
        writeFileSync(out('there'), 'an earlier document\n', { mode: 0o600 });
        assert.throws(() => writeRestoredSecrets({ backup: lost.backup, recoveryKey: lost.recoveryKey, fresh: fresh.secrets, restored: out('there') }), /EEXIST/);
        assert.equal(readFileSync(out('there'), 'utf8'), 'an earlier document\n');
        chmodSync(lost.recoveryKey, 0o644);
        assert.throws(() => writeRestoredSecrets({ backup: lost.backup, recoveryKey: lost.recoveryKey, fresh: fresh.secrets, restored: out('c') }), /exposed/);
        chmodSync(lost.recoveryKey, 0o600);
        const ran = spawnSync(process.execPath, [COMMAND, lost.backup, lost.recoveryKey, fresh.secrets, out('d')], { encoding: 'utf8' });
        assert.equal(ran.status, 0, ran.stderr);
        const said = JSON.parse(ran.stdout);
        assert.equal(said.event, 'masker_custody_restored');
        const secrets = [JSON.parse(readFileSync(lost.recoveryKey, 'utf8')).jwk.d, ...JSON.parse(readFileSync(out('d'), 'utf8')).wrapKeys.keys.map((k: { key: string }) => k.key)];
        for (const secret of secrets) assert.equal(`${ran.stdout}${ran.stderr}`.includes(secret), false, 'no key printed');
        assert.equal(spawnSync(process.execPath, [COMMAND, lost.backup], { encoding: 'utf8' }).status, 2);
        assert.equal(spawnSync(process.execPath, [COMMAND, lost.backup, fresh.recoveryKey, fresh.secrets, out('e')], { encoding: 'utf8' }).status, 1);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the recovery key as its holder keeps it, the fresh document checked first, every file read; the command\'s usage and its refusal\'s words', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-masker-restore-'));
    try {
        const lost = await writeDevProvision(join(root, 'lost'), join(root, 'lost-recovery'), provisionDev({ now: NOW_S }));
        const fresh = await writeDevProvision(join(root, 'fresh'), join(root, 'fresh-recovery'), provisionDev({ now: NOW_S }));
        const out = (name: string): string => join(root, name);
        const jwk = JSON.parse(readFileSync(lost.recoveryKey, 'utf8')).jwk as Record<string, string>;
        assert.equal(recoveryKeyOf(JSON.stringify(jwk)).asymmetricKeyDetails?.namedCurve, 'prime256v1', 'a private JWK alone, as its holder may keep it');
        const held = createPrivateKey({ key: jwk, format: 'jwk' });
        assert.equal(recoveryKeyOf(held.export({ format: 'pem', type: 'pkcs8' }) as string).export({ format: 'jwk' }).d, jwk.d, 'a PKCS#8 PEM, as openssl genpkey writes one');
        assert.throws(() => recoveryKeyOf('no JSON'), /the recovery key's file is no PKCS#8 PEM and no JSON/);
        assert.throws(() => recoveryKeyOf(held.export({ format: 'pem', type: 'sec1' }) as string), /the recovery key's file is no PKCS#8 PEM and no JSON/, 'SEC1\'s PEM is another form');
        assert.throws(() => recoveryKeyOf('-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n'), /the recovery key's PEM is no PKCS#8 key node:crypto reads/);
        for (const other of [generateKeyPairSync('ec', { namedCurve: 'P-384' }).privateKey, generateKeyPairSync('ed25519').privateKey]) {
            assert.throws(() => recoveryKeyOf(JSON.stringify({ jwk: other.export({ format: 'jwk' }) })), /a recovery key is a P-256 private key/);
            assert.throws(() => recoveryKeyOf(other.export({ format: 'pem', type: 'pkcs8' }) as string), /a recovery key is a P-256 private key/);
        }
        writeFileSync(out('other-format'), JSON.stringify({ ...JSON.parse(readFileSync(fresh.secrets, 'utf8')), format: 'gbsecrets/0' }), { mode: 0o600 });
        assert.throws(() => writeRestoredSecrets({ backup: lost.backup, recoveryKey: lost.recoveryKey, fresh: out('other-format'), restored: out('a') }),
            (e: unknown) => (e as { code?: string }).code === 'secrets_malformed', 'the fresh document checked before it is used');
        assert.throws(() => writeRestoredSecrets({ backup: out('none'), recoveryKey: lost.recoveryKey, fresh: fresh.secrets, restored: out('b') }),
            (e: unknown) => e instanceof SettingRefused && e.setting === 'backup' && e.reason === 'unreadable');
        const usage = spawnSync(process.execPath, [COMMAND, lost.backup, lost.recoveryKey, fresh.secrets, out('c'), 'more'], { encoding: 'utf8' });
        assert.deepEqual([usage.status, usage.stderr.startsWith('usage: restoreMasker.ts <backup>')], [2, true], 'a fifth argument is a wrong usage');
        // A refusal's words whole, cut at 300: a document already where the restored one would go, under a long path.
        const deep = join(root, 'd'.repeat(200), 'e'.repeat(150));
        mkdirSync(deep, { recursive: true });
        writeFileSync(join(deep, 'there'), 'an earlier document\n', { mode: 0o600 });
        const refused = spawnSync(process.execPath, [COMMAND, lost.backup, lost.recoveryKey, fresh.secrets, join(deep, 'there')], { encoding: 'utf8' });
        assert.equal(refused.status, 1);
        const line = JSON.parse(refused.stderr) as { event: string; why: string };
        assert.deepEqual([line.event, line.why.length, line.why.startsWith('EEXIST: file already exists, open \'')], ['masker_custody_refused', 300, true]);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the fresh document refused before the backup is opened: in another format, beside a recovery key not the backup\'s, the refusal is the document\'s', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-masker-restore-'));
    try {
        const lost = await writeDevProvision(join(root, 'lost'), join(root, 'lost-recovery'), provisionDev({ now: NOW_S }));
        const fresh = await writeDevProvision(join(root, 'fresh'), join(root, 'fresh-recovery'), provisionDev({ now: NOW_S }));
        const out = (name: string): string => join(root, name);
        writeFileSync(out('other-format'), JSON.stringify({ ...JSON.parse(readFileSync(fresh.secrets, 'utf8')), format: 'gbsecrets/0' }), { mode: 0o600 });
        assert.throws(() => writeRestoredSecrets({ backup: lost.backup, recoveryKey: fresh.recoveryKey, fresh: out('other-format'), restored: out('a') }),
            (e: unknown) => (e as { code?: string }).code === 'secrets_malformed', 'the fresh document\'s refusal, not the backup\'s');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the command restores only as the script it was started as: a module importing it, given a restore\'s four arguments, writes and prints nothing', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-masker-restore-'));
    try {
        const lost = await writeDevProvision(join(root, 'lost'), join(root, 'lost-recovery'), provisionDev({ now: NOW_S }));
        const fresh = await writeDevProvision(join(root, 'fresh'), join(root, 'fresh-recovery'), provisionDev({ now: NOW_S }));
        const importer = join(root, 'importer.mjs');
        writeFileSync(importer, `import ${JSON.stringify(pathToFileURL(COMMAND).href)};\n`);
        const restored = join(root, 'restored-secrets.json');
        const ran = spawnSync(process.execPath, [importer, lost.backup, lost.recoveryKey, fresh.secrets, restored], { encoding: 'utf8' });
        assert.deepEqual([ran.status, ran.stdout, existsSync(restored)], [0, '', false], ran.stderr);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
