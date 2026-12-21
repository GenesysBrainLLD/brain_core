// The masker's custody sealed again for a new recovery key (resealBackup.ts, tools/custody/resealMasker.ts): from a live masker's
// secrets document and the new key's public part, a backup of that document's K_wrap ring, whole, which the new key opens and the old
// one does not, and from which a restored masker reads a project's text the live one sealed. The live document's bytes, mode and inode
// stay; nothing of it, nor any private key, in what the command says; a private key given as the public part, a document another may
// reach, a link to it and a path already there, refused, nothing written.
//
// @lesson -- red where the command seals another ring, its current key alone, or at another instant; where it writes over a file or for
// others to read, writes the document, reads one another may reach, takes a private key for the public part, or says a key; where a
// restore reads no PEM openssl writes; or where a module importing the command seals.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { encodeBase64url, thumbprint } from '../../../../packages/anchor/src/index.ts';
import { SettingRefused } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { openRegistryValue, sealRegistryValue, systemRandom } from '../codec/gbc1.ts';
import { BackupRefused, openBackup, softwareRecipient } from './backup.ts';
import { WRAP_KID_LABEL } from './gbwrap.ts';
import { freshSymmetricKey } from './keyring.ts';
import { recoveryPublicKeyOf, writeResealedBackup } from './resealBackup.ts';
import { recoveryKeyOf, writeRestoredSecrets } from './restoreDocument.ts';
import { fileSecretStore, ringDocumentOf, secretsText, type SecretsDocument } from './secretStore.ts';
import { startCustody } from './start.ts';
import { NOW_S, manualClock } from './testing/material.ts';
import { provisionDev, writeDevProvision, type DevProvision, type ProvisionPaths } from './testing/provision.ts';

const COMMAND = join(import.meta.dirname, '..', '..', '..', '..', 'tools', 'custody', 'resealMasker.ts');
const PRIVATE = /^a private key where the recovery key's public part goes: its public part alone reaches the host$/;
const NOT_PUBLIC = /^the recovery key's public part is a P-256 key, as one PEM block of SPKI or as a public JWK of exactly crv, kty, x and y$/;

/** The document after a rotation of K_wrap: a new key the current one, the one before kept to open what it wrapped. */
function rotated(document: SecretsDocument): SecretsDocument {
    const next = freshSymmetricKey(WRAP_KID_LABEL, systemRandom);
    return { ...document, wrapKeys: { current: next.kid, keys: [...document.wrapKeys.keys, { kid: next.kid, key: encodeBase64url(next.key) }] } };
}

type LiveMasker = { readonly provision: DevProvision; readonly paths: ProvisionPaths; readonly document: SecretsDocument; readonly live: string };

/** A live masker's TEST material as an installation holds it, under `root`: its provisioning, and its document once K_wrap rotated. */
async function liveMasker(root: string): Promise<LiveMasker> {
    const provision = provisionDev({ now: NOW_S });
    const paths = await writeDevProvision(join(root, 'live'), join(root, 'lost-recovery'), provision);
    const document = rotated(provision.secrets);
    const live = join(root, 'live', 'secrets.json');
    writeFileSync(live, secretsText(document), { mode: 0o600, flag: 'wx' });
    return { provision, paths, document, live };
}

/** A new recovery pair, made off the host as its holder makes it, and the file of its public part, as PEM or as a JWK. */
function newRecoveryKey(path: string, form: 'pem' | 'jwk'): { readonly privateKey: KeyObject; readonly publicKey: KeyObject; readonly path: string } {
    const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    writeFileSync(path, form === 'pem' ? pair.publicKey.export({ format: 'pem', type: 'spki' }) : JSON.stringify(pair.publicKey.export({ format: 'jwk' })));
    return { ...pair, path };
}

/** A file's bytes and what its stat tells: what writing it in place, or putting another in its place, changes. */
function fileState(path: string): Record<string, unknown> {
    const stat = statSync(path);
    return { bytes: readFileSync(path).toString('base64'), mode: stat.mode, ino: stat.ino, size: stat.size, mtimeMs: stat.mtimeMs };
}

const backupText = (path: string): string => readFileSync(path, 'utf8').trim();

test('@lesson the backup sealed again opens with the new key to the live document\'s ring whole, at its new created; the old key and another refused, the old backup left as it was', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-masker-reseal-'));
    try {
        const masker = await liveMasker(root);
        const oldBackup = fileState(masker.paths.backup);
        const oldKey = softwareRecipient(recoveryKeyOf(readFileSync(masker.paths.recoveryKey, 'utf8')));
        for (const form of ['pem', 'jwk'] as const) {
            const recovery = newRecoveryKey(join(root, `recovery-public.${form}`), form);
            const backup = join(root, `backup-${form}.jwe`);
            const done = await writeResealedBackup({ live: masker.live, recoveryPublicKey: recovery.path, backup }, NOW_S + 3600);
            const holder = softwareRecipient(recovery.privateKey);
            assert.deepEqual(done, { kid: holder.kid, env: 'dev', ringKeys: 2 }, form);
            const content = openBackup(backupText(backup), holder);
            assert.deepEqual([content.env, content.created, ringDocumentOf(content.wrapKeys)], ['dev', NOW_S + 3600, masker.document.wrapKeys], `${form}: the live ring, its current key and the one before`);
            assert.equal(statSync(backup).mode & 0o777, 0o600, `${form}: its holder's alone`);
            for (const other of [oldKey, softwareRecipient(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey)]) {
                assert.throws(() => openBackup(backupText(backup), other), (e: unknown) => e instanceof BackupRefused && e.code === 'backup_key_unknown', `${form}: another recovery key`);
            }
            const another = softwareRecipient(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey);
            assert.throws(() => openBackup(backupText(backup), { kid: holder.kid, agree: another.agree }),
                (e: unknown) => e instanceof BackupRefused && e.code === 'backup_unopenable', `${form}: another key under the new key's kid`);
        }
        assert.deepEqual(fileState(masker.paths.backup), oldBackup, 'the old backup as it was');
        assert.equal(openBackup(backupText(masker.paths.backup), oldKey).wrapKeys.current, masker.provision.secrets.wrapKeys.current, 'which the old key opens still');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a project\'s text the live masker sealed, under each key of its ring, reads in a masker restored from the backup sealed again, by the new key\'s PKCS#8 PEM', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-masker-reseal-'));
    try {
        const clock = manualClock();
        const masker = await liveMasker(root);
        const ops = { workspace: 'prj_canary', space: 'space_ops', entity: '0123456789abcdef' };
        const legal = { workspace: 'prj_canary', space: 'space_legal', entity: 'fedcba9876543210' };
        // Before the rotation, under the ring's first key: a project's root, a Space's epoch key, a text sealed under it.
        const first = await startCustody({ store: fileSecretStore(masker.paths.secrets), anchor: masker.provision.anchor, clock });
        const root0 = first.mintWorkspaceRoot(ops.workspace);
        const opsKey = first.mintSpaceEpochKey(ops.workspace, ops.space);
        const opsText = sealRegistryValue(first.openEpochKey(ops.workspace, ops.space, opsKey, 'encrypt'), opsKey.counter, ops, 'Ada Lovelace', systemRandom);
        // The masker that lives: started from the document after the rotation, another Space's text under its current key.
        const live = await startCustody({ store: fileSecretStore(masker.live), anchor: masker.provision.anchor, clock });
        const legalKey = live.mintSpaceEpochKey(legal.workspace, legal.space);
        const legalText = sealRegistryValue(live.openEpochKey(legal.workspace, legal.space, legalKey, 'encrypt'), legalKey.counter, legal, 'Grace Hopper', systemRandom);
        assert.notEqual(legalKey.kid, opsKey.kid, 'the two texts under two keys of the ring');

        // The recovery key lost: a new pair off the host, its public part alone given to the command, its private part kept as PEM.
        const recovery = newRecoveryKey(join(root, 'recovery-public.pem'), 'pem');
        const backup = join(root, 'live', 'backup-resealed.jwe');
        await writeResealedBackup({ live: masker.live, recoveryPublicKey: recovery.path, backup }, NOW_S + 60);
        mkdirSync(join(root, 'holder'), { mode: 0o700 });
        const recoveryKey = join(root, 'holder', 'recovery-key.pem');
        writeFileSync(recoveryKey, recovery.privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600, flag: 'wx' });

        // The masker lost: a new one provisioned under a new TEST anchor, its document given the ring from the backup sealed again.
        const fresh = provisionDev({ now: NOW_S });
        const freshPaths = await writeDevProvision(join(root, 'fresh'), join(root, 'fresh-recovery'), fresh);
        const restored = join(root, 'restored-secrets.json');
        assert.deepEqual(writeRestoredSecrets({ backup, recoveryKey, fresh: freshPaths.secrets, restored }), { env: 'dev', wrapKid: live.wrapKid() });
        const after = await startCustody({ store: fileSecretStore(restored), anchor: fresh.anchor, clock });
        assert.equal(openRegistryValue(after.openEpochKey(ops.workspace, ops.space, opsKey, 'decrypt'), ops, opsText), 'Ada Lovelace');
        assert.equal(openRegistryValue(after.openEpochKey(legal.workspace, legal.space, legalKey, 'decrypt'), legal, legalText), 'Grace Hopper');
        assert.deepEqual(after.openRoot(ops.workspace, root0), first.openRoot(ops.workspace, root0));
        // The old recovery key opens not the backup sealed again, nor the new one the old backup.
        for (const [b, key] of [[backup, masker.paths.recoveryKey], [masker.paths.backup, recoveryKey]] as const) {
            assert.throws(() => writeRestoredSecrets({ backup: b, recoveryKey: key, fresh: freshPaths.secrets, restored: join(root, 'refused.json') }),
                (e: unknown) => e instanceof BackupRefused && e.code === 'backup_key_unknown');
        }
        assert.equal(existsSync(join(root, 'refused.json')), false);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the command says the new backup\'s path, its kid, the environment and the ring\'s size, nothing of the document nor any private key, refused or not; the live document\'s bytes, mode and inode as they were', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-masker-reseal-'));
    try {
        const masker = await liveMasker(root);
        const recovery = newRecoveryKey(join(root, 'recovery-public.pem'), 'pem');
        const before = fileState(masker.live);
        const backup = join(root, 'backup.jwe');
        const from = Math.floor(Date.now() / 1000);
        const ran = spawnSync(process.execPath, [COMMAND, masker.live, recovery.path, backup], { encoding: 'utf8' });
        const to = Math.floor(Date.now() / 1000);
        assert.equal(ran.status, 0, ran.stderr);
        assert.equal(ran.stderr, '');
        const holder = softwareRecipient(recovery.privateKey);
        assert.deepEqual(ran.stdout.split('\n').map((line) => (line === '' ? line : JSON.parse(line))),
            [{ severity: 'INFO', event: 'masker_custody_resealed', backup, kid: holder.kid, env: 'dev', ringKeys: 2 }, '']);
        const content = openBackup(backupText(backup), holder);
        assert.ok(content.created >= from && content.created <= to, 'sealed at the command\'s own instant');
        assert.deepEqual(ringDocumentOf(content.wrapKeys), masker.document.wrapKeys);

        // A refusal says no more: the private key given as the public part.
        const privatePem = recovery.privateKey.export({ format: 'pem', type: 'pkcs8' }) as string;
        writeFileSync(join(root, 'recovery-key.pem'), privatePem, { mode: 0o600 });
        const refused = spawnSync(process.execPath, [COMMAND, masker.live, join(root, 'recovery-key.pem'), join(root, 'refused.jwe')], { encoding: 'utf8' });
        assert.deepEqual([refused.status, refused.stdout, existsSync(join(root, 'refused.jwe'))], [1, '', false]);
        const line = JSON.parse(refused.stderr) as { severity: string; event: string; why: string };
        assert.deepEqual([line.severity, line.event, PRIVATE.test(line.why)], ['ERROR', 'masker_custody_reseal_refused', true]);

        const document = masker.document;
        const secrets = [
            ...document.wrapKeys.keys.map((k) => k.key), ...document.continuationKeys.keys.map((k) => k.key),
            ...Object.values(document.keys).flat().map((k) => k.jwk.d),
            (JSON.parse(readFileSync(masker.paths.recoveryKey, 'utf8')) as { jwk: { d: string } }).jwk.d,
            recovery.privateKey.export({ format: 'jwk' }).d as string,
            ...privatePem.split('\n').filter((l) => l !== '' && !l.startsWith('-----')),
        ];
        assert.equal(secrets.length, 2 + 1 + 2 + 1 + 1 + privatePem.split('\n').length - 3, 'the positive control: every secret value listed');
        const said = `${ran.stdout}${ran.stderr}${refused.stdout}${refused.stderr}`;
        for (const secret of secrets) assert.equal(said.includes(secret), false, 'no secret said');
        assert.deepEqual(fileState(masker.live), before, 'the live document as it was');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson refused, nothing written: a private key given as the public part, in each of its forms; a public key not P-256, or beside other text; a live document another may read or write, a link to it, none, or no document', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-masker-reseal-'));
    try {
        const masker = await liveMasker(root);
        const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
        const publicPem = pair.publicKey.export({ format: 'pem', type: 'spki' }) as string;
        const pkcs8 = pair.privateKey.export({ format: 'pem', type: 'pkcs8' }) as string;
        const privateForms: Readonly<Record<string, string>> = {
            'a PKCS#8 PEM': pkcs8,
            'a SEC1 PEM': pair.privateKey.export({ format: 'pem', type: 'sec1' }) as string,
            'a private JWK': JSON.stringify(pair.privateKey.export({ format: 'jwk' })),
            'the TEST provisioning\'s recovery key': readFileSync(masker.paths.recoveryKey, 'utf8'),
            'the public block beside the private one': `${publicPem}${pkcs8}`,
        };
        const notPublic: Readonly<Record<string, string>> = {
            'a P-384 key': generateKeyPairSync('ec', { namedCurve: 'P-384' }).publicKey.export({ format: 'pem', type: 'spki' }) as string,
            'an Ed25519 key': generateKeyPairSync('ed25519').publicKey.export({ format: 'pem', type: 'spki' }) as string,
            'a public JWK with a member besides its four': JSON.stringify({ ...pair.publicKey.export({ format: 'jwk' }), kid: 'recovery' }),
            'the public block with other text before it': `Public-Key: (256 bit)\n${publicPem}`,
            'the public block under another label': publicPem.replaceAll('PUBLIC KEY', 'EC PUBLIC KEY'),
            'no key': 'recovery\n',
        };
        let n = 0;
        for (const [what, text] of Object.entries({ ...privateForms, ...notPublic })) {
            const [key, out] = [join(root, `key-${n}`), join(root, `out-${n}.jwe`)];
            n += 1;
            writeFileSync(key, text, { mode: 0o600 });
            await assert.rejects(writeResealedBackup({ live: masker.live, recoveryPublicKey: key, backup: out }, NOW_S),
                (e: unknown) => e instanceof TypeError && (Object.hasOwn(privateForms, what) ? PRIVATE : NOT_PUBLIC).test(e.message), what);
            assert.equal(existsSync(out), false, `${what}: nothing written`);
        }
        // The positive control: the public part, as PEM and as a JWK, reads to the private key's own kid.
        for (const text of [publicPem, JSON.stringify(pair.publicKey.export({ format: 'jwk' }))]) assert.equal(thumbprint(recoveryPublicKeyOf(text)), softwareRecipient(pair.privateKey).kid);

        const key = join(root, 'recovery-public.pem');
        writeFileSync(key, publicPem);
        const out = join(root, 'refused.jwe');
        const refusedAs = (reason: string) => (e: unknown) => e instanceof SettingRefused && e.reason === reason;
        for (const mode of [0o640, 0o620, 0o604, 0o602]) {
            chmodSync(masker.live, mode);
            await assert.rejects(writeResealedBackup({ live: masker.live, recoveryPublicKey: key, backup: out }, NOW_S), refusedAs('exposed'), mode.toString(8));
        }
        chmodSync(masker.live, 0o600);
        symlinkSync(masker.live, join(root, 'link.json'));
        await assert.rejects(writeResealedBackup({ live: join(root, 'link.json'), recoveryPublicKey: key, backup: out }, NOW_S), refusedAs('linked'));
        await assert.rejects(writeResealedBackup({ live: join(root, 'none.json'), recoveryPublicKey: key, backup: out }, NOW_S), refusedAs('unreadable'));
        await assert.rejects(writeResealedBackup({ live: masker.paths.backup, recoveryPublicKey: key, backup: out }, NOW_S), (e: unknown) => (e as { code?: string }).code === 'secrets_malformed');
        assert.equal(existsSync(out), false, 'nothing written');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the backup written where nothing is: a file there, a link there to nothing, the live document\'s own path, each refused and left as it was', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-masker-reseal-'));
    try {
        const masker = await liveMasker(root);
        const recovery = newRecoveryKey(join(root, 'recovery-public.pem'), 'pem');
        const there = join(root, 'there.jwe');
        writeFileSync(there, 'an earlier backup\n', { mode: 0o600 });
        await assert.rejects(writeResealedBackup({ live: masker.live, recoveryPublicKey: recovery.path, backup: there }, NOW_S), /EEXIST/);
        assert.equal(readFileSync(there, 'utf8'), 'an earlier backup\n');
        symlinkSync(join(root, 'target.jwe'), join(root, 'dangling.jwe'));
        await assert.rejects(writeResealedBackup({ live: masker.live, recoveryPublicKey: recovery.path, backup: join(root, 'dangling.jwe') }, NOW_S), /EEXIST/);
        assert.equal(existsSync(join(root, 'target.jwe')), false, 'nothing written through the link');
        const before = fileState(masker.live);
        await assert.rejects(writeResealedBackup({ live: masker.live, recoveryPublicKey: recovery.path, backup: masker.live }, NOW_S), /EEXIST/);
        assert.deepEqual(fileState(masker.live), before, 'the live document as it was');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson the command seals only as the script it was started as, given its three arguments: a module importing it writes and prints nothing, another count is its usage', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-masker-reseal-'));
    try {
        const masker = await liveMasker(root);
        const recovery = newRecoveryKey(join(root, 'recovery-public.pem'), 'pem');
        const backup = join(root, 'backup.jwe');
        const importer = join(root, 'importer.mjs');
        writeFileSync(importer, `import ${JSON.stringify(pathToFileURL(COMMAND).href)};\n`);
        const ran = spawnSync(process.execPath, [importer, masker.live, recovery.path, backup], { encoding: 'utf8' });
        assert.deepEqual([ran.status, ran.stdout, existsSync(backup)], [0, '', false], ran.stderr);
        for (const args of [[masker.live, recovery.path], [masker.live, recovery.path, backup, 'more']]) {
            const usage = spawnSync(process.execPath, [COMMAND, ...args], { encoding: 'utf8' });
            assert.deepEqual([usage.status, usage.stdout, usage.stderr, existsSync(backup)], [2, '', 'usage: resealMasker.ts <live secrets document> <new recovery public key> <new backup>\n', false]);
        }
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
