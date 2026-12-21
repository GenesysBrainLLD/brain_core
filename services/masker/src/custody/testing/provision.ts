// TEST MATERIAL ONLY. The development provisioning tool: it writes a `gbsecrets/1` file with fresh ingress and reply-signing keys and
// their certificates, signed by a TEST root it mints (packages/anchor/src/testing/testAnchor.ts), fresh K_wrap and K_cont rings, the test
// anchor's public half that the masker's start is given, and a backup copy of K_wrap sealed for a TEST recovery key, whose private half
// it writes into another directory: the sealed copy and the recovery key are never in one place, test material included. It starts no
// process, touches no network, and prints the paths it writes, never a key. A production key is never made here: a production root
// lives in a hardware token.
// Usage: ./tools/node services/masker/src/custody/testing/provision.ts <masker directory> <recovery directory> [env]
// The masker directory receives test-secrets.json (mode 600), test-backup.jwe (600) and test-anchor.json (644); the recovery directory
// test-recovery-key.json (600). One directory for both, one inside the other, or a file already there is refused. Every certificate is
// valid for the provisional 90 days (VALIDITY_DAYS).

import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import { chmod, mkdir, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { ENVS, type AnchorSpec, type EcPublicJwk, type Env, type Use } from '../../../../../packages/anchor/src/index.ts';
import { certify, mintTestAnchor, type TestAnchor } from '../../../../../packages/anchor/src/testing/testAnchor.ts';
import { invokedAsScript } from '../../../../../tools/script.ts';
import { systemRandom, type Random } from '../../codec/gbc1.ts';
import { backupOf, sealBackup } from '../backup.ts';
import { WRAP_KID_LABEL } from '../gbwrap.ts';
import { CONTINUATION_KID_LABEL, freshSymmetricKey } from '../keyring.ts';
import { keyEntryOf, parseSecrets, secretsText, type PrivateJwk, type SecretsDocument } from '../secretStore.ts';
import { MASKER_SECRETS_FORMAT } from '../types.ts';

const DAY_S = 86_400;
/** The provisional validities, in days. */
export const VALIDITY_DAYS: Readonly<Record<Use, number>> = Object.freeze({ 'ingress-p256': 90, 'reply-sign-p256': 90 });
export const PROVISION_NOTE = 'TEST MATERIAL ONLY: written by the development provisioning tool (services/masker/src/custody/testing/provision.ts); never a production key';

/** What one provisioning makes. */
export type DevProvision = {
    readonly secrets: SecretsDocument;
    /** The test anchor's public half, which the masker's start compiles. */
    readonly anchor: AnchorSpec;
    /** The backup copy, a JWE compact text sealed for the recovery key. */
    readonly backup: string;
    /** The TEST recovery key's private half. */
    readonly recoveryKey: PrivateJwk;
};

const ringOf = (key: { readonly kid: string; readonly key: Uint8Array }) => ({ current: key.kid, keys: [{ kid: key.kid, key: Buffer.from(key.key).toString('base64url') }] });

/** Fresh test material for a masker of `env`, certified from `now`, in seconds. */
export function provisionDev(options: { readonly now: number; readonly env?: Env; readonly testAnchor?: TestAnchor; readonly random?: Random }): DevProvision {
    const env = options.env ?? 'dev';
    if (!ENVS.includes(env)) throw new TypeError(`no environment ${String(env)}`);
    if (!Number.isSafeInteger(options.now) || options.now < 0) throw new TypeError('now is a whole number of seconds');
    const anchor = options.testAnchor ?? mintTestAnchor();
    const random = options.random ?? systemRandom;
    const pairs: Record<Use, { readonly privateKey: KeyObject; readonly publicKey: KeyObject }> = {
        'ingress-p256': generateKeyPairSync('ec', { namedCurve: 'P-256' }),
        'reply-sign-p256': generateKeyPairSync('ec', { namedCurve: 'P-256' }),
    };
    const entries = Object.fromEntries((Object.keys(pairs) as Use[]).map((use) => [use, [keyEntryOf(pairs[use].privateKey, 'in_service')]])) as unknown as SecretsDocument['keys'];
    const certificates = (Object.keys(pairs) as Use[]).map((use) => certify(anchor.principal, pairs[use].publicKey, {
        env, use, ver: 1, minVer: 1, nbf: options.now, exp: options.now + VALIDITY_DAYS[use] * DAY_S,
    }));
    const secrets: SecretsDocument = {
        format: MASKER_SECRETS_FORMAT,
        note: PROVISION_NOTE,
        env,
        keys: entries,
        replySigner: entries['reply-sign-p256'][0].kid,
        wrapKeys: ringOf(freshSymmetricKey(WRAP_KID_LABEL, random)),
        continuationKeys: ringOf(freshSymmetricKey(CONTINUATION_KID_LABEL, random)),
        certificates,
    };
    const recovery = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const recoveryJwk = recovery.privateKey.export({ format: 'jwk' });
    const publicHalf: EcPublicJwk = { kty: 'EC', crv: 'P-256', x: recoveryJwk.x as string, y: recoveryJwk.y as string };
    return {
        secrets,
        anchor: { principal: anchor.spec.principal, recovery: anchor.spec.recovery },
        backup: sealBackup(backupOf(parseSecrets(secretsText(secrets)), options.now), publicHalf, { random }),
        recoveryKey: { kty: 'EC', crv: 'P-256', x: publicHalf.x, y: publicHalf.y, d: recoveryJwk.d as string },
    };
}

/** The four paths one provisioning writes. */
export type ProvisionPaths = { readonly secrets: string; readonly anchor: string; readonly backup: string; readonly recoveryKey: string };

function inside(parent: string, child: string): boolean {
    const r = relative(parent, child);
    return r === '' || (r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r));
}

/** Writes a provisioning into two separate directories, made if missing; a file already there is refused, never overwritten. */
export async function writeDevProvision(maskerDir: string, recoveryDir: string, provision: DevProvision): Promise<ProvisionPaths> {
    await mkdir(maskerDir, { recursive: true, mode: 0o700 });
    await mkdir(recoveryDir, { recursive: true, mode: 0o700 });
    const [masker, recovery] = [await realpath(maskerDir), await realpath(recoveryDir)];
    if (inside(masker, recovery) || inside(recovery, masker)) {
        throw new Error('provision: the backup and the recovery key are never in one place: give two directories, neither inside the other');
    }
    const paths: ProvisionPaths = {
        secrets: join(masker, 'test-secrets.json'),
        anchor: join(masker, 'test-anchor.json'),
        backup: join(masker, 'test-backup.jwe'),
        recoveryKey: join(recovery, 'test-recovery-key.json'),
    };
    const files: [string, string, number][] = [
        [paths.secrets, secretsText(provision.secrets), 0o600],
        [paths.backup, `${provision.backup}\n`, 0o600],
        [paths.anchor, `${JSON.stringify(provision.anchor, null, 1)}\n`, 0o644],
        [paths.recoveryKey, `${JSON.stringify({ note: PROVISION_NOTE, jwk: provision.recoveryKey }, null, 1)}\n`, 0o600],
    ];
    for (const [path, text, mode] of files) {
        await writeFile(path, text, { mode: 0o600, flag: 'wx' });
        await chmod(path, mode);
    }
    return paths;
}

if (invokedAsScript(import.meta.filename)) {
    const [maskerDir, recoveryDir, env] = process.argv.slice(2);
    if (maskerDir === undefined || recoveryDir === undefined || (env !== undefined && !ENVS.includes(env as Env))) {
        process.stderr.write(`usage: provision.ts <masker directory> <recovery directory> [${ENVS.join('|')}]\n`);
        process.exit(2);
    }
    try {
        const paths = await writeDevProvision(maskerDir, recoveryDir, provisionDev({ now: Math.floor(Date.now() / 1000), env: env as Env | undefined }));
        process.stdout.write(`${Object.values(paths).join('\n')}\n`);
    } catch (error) {
        process.stderr.write(`provision: ${(error as Error).message}\n`);
        process.exit(1);
    }
}
