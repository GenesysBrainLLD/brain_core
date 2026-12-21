// TEST MATERIAL ONLY. What the custody's suites start a masker from: fresh key pairs for the two uses, certificates
// signed by packages/anchor's test roots (packages/anchor/src/testing/testAnchor.ts), K_wrap and K_cont rings, the
// `gbsecrets/1` document that holds them, and a clock and a scheduler a suite moves by hand. Nothing here is a
// production key: every key is made fresh by a call and held in memory, or in a file a suite writes and removes.

import { generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto';
import { USES, type Env, type Use } from '../../../../../packages/anchor/src/index.ts';
import { certify, mintTestAnchor, type CertificateTerms, type TestAnchor, type TestRoot } from '../../../../../packages/anchor/src/testing/testAnchor.ts';
import type { Random } from '../../codec/gbc1.ts';
import type { Clock, Scheduler } from '../cache.ts';
import type { Custody } from '../custody.ts';
import { WRAP_KID_LABEL } from '../gbwrap.ts';
import { CONTINUATION_KID_LABEL, freshSymmetricKey, type SymmetricKey } from '../keyring.ts';
import { keyEntryOf, secretsText, textSecretStore, type KeyState, type SecretStore, type SecretsDocument } from '../secretStore.ts';
import { startCustody } from '../start.ts';
import { MASKER_SECRETS_FORMAT } from '../types.ts';

/** The suites' now, in seconds: 2027-01-15. */
export const NOW_S = 1_800_000_000;
export const DAY_S = 86_400;
export const TEST_NOTE = 'TEST MATERIAL ONLY: made by the custody\'s suites; never a production key';

const testRandom: Random = (n) => new Uint8Array(randomBytes(n));

export type ManualClock = Clock & { readonly advance: (ms: number) => void };

/** A clock that moves only when told: milliseconds, from `startMs`. */
export function manualClock(startMs: number = NOW_S * 1000): ManualClock {
    let now = startMs;
    return Object.assign(() => now, { advance: (ms: number) => { now += ms; } });
}

export type ManualScheduler = Scheduler & {
    /** Runs every task not cancelled, once, and says how many ran. */
    readonly run: () => number;
    /** The periods tasks were registered with, cancelled ones included. */
    readonly periods: () => readonly number[];
    readonly live: () => number;
};

/** A scheduler whose tasks run when the suite says so, never on a timer. */
export function manualScheduler(): ManualScheduler {
    const tasks: { readonly everyMs: number; readonly task: () => void; cancelled: boolean }[] = [];
    return {
        repeat: (everyMs, task) => {
            const entry = { everyMs, task, cancelled: false };
            tasks.push(entry);
            return { cancel: () => { entry.cancelled = true; } };
        },
        run: () => {
            const live = tasks.filter((t) => !t.cancelled);
            for (const t of live) t.task();
            return live.length;
        },
        periods: () => tasks.map((t) => t.everyMs),
        live: () => tasks.filter((t) => !t.cancelled).length,
    };
}

/** A key pair of the masker, as a suite holds it. */
export type TestKey = { readonly use: Use; readonly state: KeyState; readonly privateKey: KeyObject; readonly publicKey: KeyObject };

/** The terms of a key's certificate, and the root that signs it; null writes none for it. */
export type TermsFor = (key: TestKey, index: number) => (Partial<CertificateTerms> & { readonly root?: TestRoot }) | null;

export type MaterialOptions = {
    readonly env?: Env;
    /** Keys in service per use: one unless said. */
    readonly inService?: Partial<Record<Use, number>>;
    /** Retired keys per use, after those in service: none unless said. */
    readonly retired?: Partial<Record<Use, number>>;
    /** Each key's certificate: by default one per key in service, ver 1, valid a day ago to 90 days on. */
    readonly terms?: TermsFor;
    /** The K_wrap ring, the first current: one fresh key unless given. */
    readonly wrapKeys?: readonly SymmetricKey[];
    readonly continuationKeys?: readonly SymmetricKey[];
    /** The index, among the reply-signing keys in service, of the one that signs: the last unless said. */
    readonly signer?: number;
    readonly extraCertificates?: readonly string[];
};

export type Material = {
    readonly anchor: TestAnchor;
    readonly document: SecretsDocument;
    readonly text: string;
    readonly keys: Readonly<Record<Use, readonly TestKey[]>>;
    readonly wrapKeys: readonly SymmetricKey[];
    readonly continuationKeys: readonly SymmetricKey[];
};

const pairOf = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });

/** The default terms of a key's certificate in `env`: version 1, valid from a day before NOW_S. */
export function defaultTerms(env: Env, use: Use): CertificateTerms {
    return { env, use, ver: 1, minVer: 1, nbf: NOW_S - DAY_S, exp: NOW_S + 90 * DAY_S };
}

/** A masker's secrets and certificates under a test anchor. */
export function testMaterial(anchor: TestAnchor = mintTestAnchor(), options: MaterialOptions = {}): Material {
    const env = options.env ?? 'dev';
    const keys = Object.fromEntries(USES.map((use) => {
        const list: TestKey[] = [];
        for (let i = 0; i < (options.inService?.[use] ?? 1); i++) list.push({ use, state: 'in_service', ...pairOf() });
        for (let i = 0; i < (options.retired?.[use] ?? 0); i++) list.push({ use, state: 'retired', ...pairOf() });
        return [use, list];
    })) as Record<Use, TestKey[]>;
    const certificates: string[] = [];
    for (const use of USES) {
        keys[use].forEach((key, i) => {
            const chosen = options.terms ? options.terms(key, i) : key.state === 'in_service' ? {} : null;
            if (chosen === null) return;
            const { root, ...terms } = chosen;
            certificates.push(certify(root ?? anchor.principal, key.publicKey, { ...defaultTerms(env, use), ...terms }));
        });
    }
    certificates.push(...(options.extraCertificates ?? []));
    const wrapKeys = options.wrapKeys ?? [freshSymmetricKey(WRAP_KID_LABEL, testRandom)];
    const continuationKeys = options.continuationKeys ?? [freshSymmetricKey(CONTINUATION_KID_LABEL, testRandom)];
    const signers = keys['reply-sign-p256'].filter((k) => k.state === 'in_service');
    const signer = signers[options.signer ?? signers.length - 1] ?? keys['reply-sign-p256'][0];
    const ring = (list: readonly SymmetricKey[]) => ({ current: list[0].kid, keys: list.map((k) => ({ kid: k.kid, key: Buffer.from(k.key).toString('base64url') })) });
    const document: SecretsDocument = {
        format: MASKER_SECRETS_FORMAT,
        note: TEST_NOTE,
        env,
        keys: Object.fromEntries(USES.map((use) => [use, keys[use].map((k) => keyEntryOf(k.privateKey, k.state))])) as unknown as SecretsDocument['keys'],
        replySigner: signer === undefined ? 'A'.repeat(43) : keyEntryOf(signer.privateKey, signer.state).kid,
        wrapKeys: ring(wrapKeys),
        continuationKeys: ring(continuationKeys),
        certificates,
    };
    return { anchor, document, text: secretsText(document), keys, wrapKeys, continuationKeys };
}

/** A store that hands out a text: what a suite starts a masker from without a file. */
export function storeOf(text: string): SecretStore {
    return textSecretStore(async () => text);
}

/** A masker started on fresh test material, its clock in the suite's hand. */
export async function testCustody(options: MaterialOptions & { readonly anchor?: TestAnchor; readonly clock?: ManualClock; readonly random?: Random } = {}): Promise<{
    readonly custody: Custody; readonly material: Material; readonly clock: ManualClock;
}> {
    const material = testMaterial(options.anchor ?? mintTestAnchor(), options);
    const clock = options.clock ?? manualClock();
    const custody = await startCustody({ store: storeOf(material.text), anchor: material.anchor.spec, clock, random: options.random });
    return { custody, material, clock };
}
