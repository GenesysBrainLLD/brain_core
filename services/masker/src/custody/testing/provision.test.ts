// The development provisioning tool, test material only: the masker starts from what it writes -- the secrets file of
// mode 600 and the test anchor --, mints and opens; the backup it seals opens with the recovery key it writes apart, and
// restores the K_wrap ring; every certificate carries its provisional validity (VALIDITY_DAYS); one directory for both, one inside the
// other, or a file already there is refused; and its command line writes the four files and prints their paths, never a
// key. And the same keys certified again, by renewDev, which writes nothing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { USES, compileAnchor, memoryAnchorState, parseCertificate, verifyCertificate, type AnchorSpec } from '../../../../../packages/anchor/src/index.ts';
import { certify, mintTestAnchor } from '../../../../../packages/anchor/src/testing/testAnchor.ts';
import { openBackup, softwareRecipient } from '../backup.ts';
import { fileSecretStore, keyEntryOf, secretsText, textSecretStore } from '../secretStore.ts';
import { startCustody } from '../start.ts';
import { manualClock, NOW_S } from './material.ts';
import { PROVISION_NOTE, VALIDITY_DAYS, provisionDev, renewDev, writeDevProvision, type DevCertified } from './provision.ts';

function withDirs<T>(run: (a: string, b: string) => Promise<T>): Promise<T> {
    const root = mkdtempSync(join(tmpdir(), 'gbprovision-'));
    return run(join(root, 'masker'), join(root, 'recovery')).finally(() => rmSync(root, { recursive: true, force: true }));
}

test('the masker starts from what the tool writes, and the backup it seals opens with the recovery key it writes apart', () => withDirs(async (maskerDir, recoveryDir) => {
    const provision = provisionDev({ now: NOW_S });
    const paths = await writeDevProvision(maskerDir, recoveryDir, provision);
    assert.deepEqual([paths.secrets, paths.backup, paths.recoveryKey].map((p) => statSync(p).mode & 0o777), [0o600, 0o600, 0o600]);
    assert.equal(statSync(paths.anchor).mode & 0o777, 0o644);
    const anchor = JSON.parse(readFileSync(paths.anchor, 'utf8')) as AnchorSpec;
    const custody = await startCustody({ store: fileSecretStore(paths.secrets), anchor, clock: manualClock(NOW_S * 1000) });
    const root = custody.mintWorkspaceRoot('prj_dev');
    assert.equal(custody.openRoot('prj_dev', root).tag.length, 32);
    const secrets = JSON.parse(readFileSync(paths.secrets, 'utf8'));
    assert.equal(secrets.note, PROVISION_NOTE);
    assert.match(secrets.note, /^TEST MATERIAL ONLY/);
    for (const c of secrets.certificates as string[]) {
        const { body } = parseCertificate(c);
        assert.equal(body.exp - body.nbf, VALIDITY_DAYS[body.use] * 86_400, body.use);
        assert.equal(body.iss, anchor.principal[0].kid);
    }
    const recovery = JSON.parse(readFileSync(paths.recoveryKey, 'utf8'));
    const content = openBackup(readFileSync(paths.backup, 'utf8').trim(), softwareRecipient(createPrivateKey({ key: recovery.jwk, format: 'jwk' })));
    assert.equal(content.wrapKeys.current, custody.wrapKid());
    assert.equal(content.wrapKeys.current, root.kid);
}));

test('the same keys certified again, whether their certificates have ended or not: each key in service and no retired one, a version past the highest of its use wherever it is held, the floor 1, under a fresh root; the masker starts on them and opens what it wrapped; the anchor pins the roots of the certificates found beside the fresh one, and no other', async () => {
    const DAY_S = 86_400;
    const first = provisionDev({ now: NOW_S });
    const [ingress, reply] = first.secrets.certificates as readonly [string, string];
    const retired = keyEntryOf(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey, 'retired');
    const secrets = { ...first.secrets, keys: { ...first.secrets.keys, 'ingress-p256': [retired, ...first.secrets.keys['ingress-p256']] } };
    const custodyOf = (of: Pick<DevCertified, 'secrets' | 'anchor'>, now: number) => startCustody({ store: textSecretStore(async () => secretsText(of.secrets)), anchor: of.anchor, clock: manualClock(now * 1000) });
    const wrapped = (await custodyOf({ ...first, secrets }, NOW_S)).mintWorkspaceRoot('prj_dev');
    // Of one use the masker holds a later version than the core serves, and of the other the core serves the later one.
    const later = mintTestAnchor();
    const laterOf = (use: typeof USES[number], ver: number) => certify(later.principal, createPublicKey({ key: first.secrets.keys[use][0]!.jwk, format: 'jwk' }), { env: 'dev', use, ver, minVer: 1, nbf: NOW_S, exp: NOW_S + DAY_S });
    const served = [ingress, laterOf('reply-sign-p256', 4)];
    const own = laterOf('ingress-p256', 2);
    const found: DevCertified = { secrets: { ...secrets, certificates: [own, reply] }, anchor: { principal: [...first.anchor.principal, ...later.spec.principal, ...mintTestAnchor().spec.principal], recovery: first.anchor.recovery }, served };
    for (const now of [NOW_S + DAY_S, NOW_S + 400 * DAY_S]) {
        const renewed = renewDev(found, { now });
        const bodies = renewed.secrets.certificates.map((certificate) => parseCertificate(certificate).body);
        assert.deepEqual(bodies.map(({ use, kid, env, ver, min_ver: floor, nbf, exp, replaces }) => [use, kid, env, ver, floor, nbf, exp, replaces]), USES.map((use, index) => [
            use, first.secrets.keys[use][0]!.kid, 'dev', [3, 5][index], 1, now, now + VALIDITY_DAYS[use] * DAY_S, null,
        ]));
        const fresh = bodies[0]!.iss;
        assert.deepEqual([bodies[1]!.iss, renewed.anchor.principal.map(({ kid }) => kid)], [fresh, [fresh, first.anchor.principal[0]!.kid, later.principal.kid]]);
        assert.ok(![...found.anchor.principal, ...found.anchor.recovery].some(({ kid }) => kid === fresh || kid === renewed.anchor.recovery[0]!.kid));
        assert.deepEqual([{ ...renewed.secrets, certificates: [] }, renewed.served], [{ ...secrets, certificates: [] }, renewed.secrets.certificates]);
        assert.equal((await custodyOf(renewed, now)).openRoot('prj_dev', wrapped).tag.length, 32);
        const next = renewDev(renewed, { now });
        assert.deepEqual(next.anchor.principal.slice(1).map(({ kid }) => kid), [fresh], 'the roots before it signed nothing of what is found');
    }
    // Before their end, the certificates found stand under the anchor that is written first.
    const between = renewDev(found, { now: NOW_S + 1 }).anchor;
    for (const [certificate, use] of [[ingress, 'ingress-p256'], [own, 'ingress-p256'], [reply, 'reply-sign-p256'], [served[1], 'reply-sign-p256']] as const) {
        assert.doesNotThrow(() => verifyCertificate(compileAnchor(between), memoryAnchorState(), certificate!, { env: 'dev', use, now: NOW_S + 2 }));
    }
});

test('the backup and the recovery key are never in one place: one directory, or one inside the other, is refused; so is a file already there', () => withDirs(async (maskerDir, recoveryDir) => {
    const provision = provisionDev({ now: NOW_S });
    await assert.rejects(writeDevProvision(maskerDir, maskerDir, provision), /never in one place/);
    await assert.rejects(writeDevProvision(maskerDir, join(maskerDir, 'inner'), provision), /never in one place/);
    await assert.rejects(writeDevProvision(join(maskerDir, 'inner'), maskerDir, provision), /never in one place/);
    await writeDevProvision(maskerDir, recoveryDir, provision);
    await assert.rejects(writeDevProvision(maskerDir, recoveryDir, provisionDev({ now: NOW_S })), /EEXIST/);
}));

test('its command line writes the four files and prints their paths, never a key; without its arguments it says how to call it', () => withDirs(async (maskerDir, recoveryDir) => {
    const tool = join(import.meta.dirname, 'provision.ts');
    const run = spawnSync(process.execPath, [tool, maskerDir, recoveryDir, 'staging'], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, run.stderr);
    const printed = run.stdout.trim().split('\n');
    assert.equal(printed.length, 4);
    for (const path of printed) assert.ok(statSync(path).isFile(), path);
    const secrets = JSON.parse(readFileSync(printed[0], 'utf8'));
    assert.equal(secrets.env, 'staging');
    const recovery = JSON.parse(readFileSync(printed[3], 'utf8'));
    const keys = [recovery.jwk.d, secrets.wrapKeys.keys[0].key, secrets.continuationKeys.keys[0].key, ...Object.values(secrets.keys).flatMap((l) => (l as { jwk: { d: string } }[]).map((k) => k.jwk.d))];
    assert.equal(keys.length, 5);
    for (const key of keys) assert.equal(run.stdout.includes(key) || run.stderr.includes(key), false);
    const usage = spawnSync(process.execPath, [tool], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(usage.status, 2);
    assert.match(usage.stderr, /^usage: provision\.ts <masker directory> <recovery directory>/);
}));
