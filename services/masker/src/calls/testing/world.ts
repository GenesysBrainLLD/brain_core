// TEST MATERIAL ONLY. What the masker's suites run a sealed call in: a masker started on fresh test material with its clock in the suite's hand, a workspace's root and
// a Space's epoch key minted by it, a client's key, and an honest envelope, its proof, its context and its wraps, each of which a suite changes to reach one refusal. What
// the core would carry, built as the core carries it: the wraps as rows, the key the proof verifies with, the Space's current epoch. And
// a custody that tells each key it opens, and writes past a computation's counts, for the suites of a guard before any key.

import { randomBytes } from 'node:crypto';
import { createHash } from 'node:crypto';
import { encodeBase64url, type EcPublicJwk } from '../../../../../packages/anchor/src/index.ts';
import { MAX_COMPUTE_DICTIONARY_BYTES, MAX_COMPUTE_WRITES, NO_VETOES, RELEASE_FAMILIES, UNSET_PROFILE, type WireWrap } from '../../../../../packages/masker-wire/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../../../../packages/seal/src/testing/ids.ts';
import type { Custody } from '../../custody/custody.ts';
import { manualClock, NOW_S, testCustody, type ManualClock, type Material, type MaterialOptions } from '../../custody/testing/material.ts';
import type { MintedWrap, SelfWrap } from '../../custody/types.ts';
import type { AdmissionContext } from '../../envelope/admission.ts';
import { clientKey, honestHeader, proofOf, sealEnvelope, sealToKey, type ClientKey, type SealTo } from '../../envelope/testing/seal.ts';
import type { DerivedSourceWriteCall } from '../derivedMask.ts';
import type { IngestFingerprintCall } from '../ingestFingerprint.ts';
import type { IngestMaskCall } from '../ingestMask.ts';
import type { QuestionMaskCall } from '../questionMask.ts';

export const WORKSPACE = projectIdOf('quern');
export const SPACE = spaceIdOf('ops');
export const MEMORY_ID = '0123456789abcdef0123456789abcdef';
export const IDEMPOTENCY_KEY = '01234567-89ab-4cde-8f01-23456789abcd';
export const BEARER_DIGEST = createHash('sha256').update('TEST bearer').digest('hex');
/** The world's invented names, which the content and the question write and the suites' doubles read: a person, a company, a city. */
export const PERSON = 'Oriel Vantry';
export const ORGANIZATION = 'Quern Corp';
export const CITY = 'Quellby';
export const CONTENT = `${PERSON} paid $1,250.75 to ${ORGANIZATION} in ${CITY}.`;
export const QUESTION = `Did ${PERSON} pay ${ORGANIZATION} in ${CITY}?`;
export const SUBJECT = 'subject_oriel';

export type World = {
    readonly custody: Custody;
    readonly material: Material;
    readonly clock: ManualClock;
    readonly client: ClientKey;
    /** The reply key a search's envelope names (`rpk`), in either mode: a P-256 key of its own, never the client's ES256 key. */
    readonly reply: ClientKey;
    readonly ingress: SealTo;
    readonly root: MintedWrap;
    readonly epoch: MintedWrap;
    /** An envelope of this world, its header over the honest one, its payload over the honest one. */
    envelope(terms?: { readonly header?: Readonly<Record<string, unknown>>; readonly payload?: unknown; readonly raw?: Uint8Array; readonly plaintext?: Uint8Array; readonly to?: SealTo; readonly encryptedKey?: string }): string;
    /** The honest context, members over it. */
    context(over?: Partial<AdmissionContext & { readonly currentEpoch: number | undefined }>): AdmissionContext & { readonly currentEpoch: number | undefined };
    /** A whole ingest.mask call: an honest envelope and its proof, the context, the wraps, as the server's reader makes them. */
    maskCall(over?: Partial<IngestMaskCall>): IngestMaskCall;
    fingerprintCall(over?: Partial<IngestFingerprintCall>): IngestFingerprintCall;
    /**
     * A whole question.mask call: an honest search envelope -- operation `search`, its consent masked, its reply key `reply`'s, no
     * idempotency key -- and its proof, its payload `{ question, spaces }` over the honest one, the context of a search, the root, an empty registry
     * at its generation 0, the default profile, no person asking and an empty vocabulary, members over it.
     */
    questionCall(over?: Partial<QuestionMaskCall>, terms?: { readonly header?: Readonly<Record<string, unknown>>; readonly payload?: unknown }): QuestionMaskCall;
};

/** A masker and an honest sealed call, on the suite's clock. */
export async function sealedWorld(options: MaterialOptions & { readonly clock?: ManualClock } = {}): Promise<World> {
    const clock = options.clock ?? manualClock();
    const { custody, material } = await testCustody({ ...options, clock });
    const client = clientKey();
    const reply = clientKey();
    const key = material.keys['ingress-p256'].find((k) => k.state === 'in_service')!;
    const ingress = sealToKey(key.publicKey);
    const root = custody.mintWorkspaceRoot(WORKSPACE);
    const epoch = custody.mintSpaceEpochKey(WORKSPACE, SPACE);
    const envelope: World['envelope'] = (terms = {}) => sealEnvelope({
        to: terms.to ?? ingress,
        header: { ...honestHeader({ ws: WORKSPACE, sp: [SPACE], sid: BEARER_DIGEST, idk: IDEMPOTENCY_KEY, now: Math.floor(clock() / 1000) }), ...terms.header },
        payload: terms.payload ?? { memoryId: MEMORY_ID, content: CONTENT },
        ...(terms.raw === undefined ? {} : { raw: terms.raw }),
        ...(terms.plaintext === undefined ? {} : { plaintext: terms.plaintext }),
        ...(terms.encryptedKey === undefined ? {} : { encryptedKey: terms.encryptedKey }),
    });
    const context: World['context'] = (over = {}) => ({ workspace: WORKSPACE, spaces: [SPACE], operation: 'ingest', phase: 'create', sid: BEARER_DIGEST, clientKey: client.jwk as EcPublicJwk, currentEpoch: epoch.counter, ...over });
    return {
        custody, material, clock, client, reply, ingress, root, epoch, envelope, context,
        maskCall(over = {}) {
            const sealed = over.envelope ?? envelope();
            return { envelope: sealed, proof: proofOf(sealed, client), context: context(), roots: [root], epochKeys: [epoch], knownIdentities: [], vetoes: NO_VETOES, registryGeneration: 0, profile: UNSET_PROFILE, ...over };
        },
        fingerprintCall(over = {}) {
            const sealed = over.envelope ?? envelope();
            return { envelope: sealed, proof: proofOf(sealed, client), context: context(), roots: [root], ...over };
        },
        questionCall(over = {}, terms = {}) {
            const sealed = over.envelope ?? envelope({ header: { op: 'search', idk: undefined, rpk: reply.jwk, ...terms.header }, payload: terms.payload ?? { question: QUESTION, spaces: [SPACE] } });
            return {
                envelope: sealed, proof: proofOf(sealed, client),
                context: { ...context({ operation: 'search' }), subject: SUBJECT, policy: { forbidden: [], released: [...RELEASE_FAMILIES], key: null, app: null, host: null } },
                roots: [root], knownIdentities: [], vetoes: NO_VETOES, registryGeneration: 0, profile: UNSET_PROFILE, vocabulary: { entries: new Set(), keys: new Set(), ids: new Set() }, ...over,
            };
        },
    };
}

/** A wrap's row as the channel carries it. */
export function wireWrap(wrap: SelfWrap): WireWrap {
    return { purpose: wrap.purpose, space: wrap.space, counter: wrap.counter, kid: wrap.kid, blob: encodeBase64url(wrap.blob) };
}

/** The suites' source of randomness, never the masker's in a suite that compares bytes. */
export const random = (n: number) => new Uint8Array(randomBytes(n));

export { NOW_S };

/** A custody whose openings of a key -- K_cont's, a Space's epoch key, a root -- are told, each by its name. */
export function told(custody: Custody, opened: string[]): Custody {
    return {
        ...custody,
        continuationKey: (kid) => { opened.push('continuation'); return custody.continuationKey(kid); },
        openEpochKey: (...args) => { opened.push('epoch'); return custody.openEpochKey(...args); },
        openRoot: (...args) => { opened.push('root'); return custody.openRoot(...args); },
    };
}

/** Writes past a computation's counts: one more than MAX_COMPUTE_WRITES, or one whose dictionary's text reads past their bytes at the most. */
export function pastTheCounts(write: DerivedSourceWriteCall): ReadonlyArray<readonly [string, readonly DerivedSourceWriteCall[]]> {
    const namespaced = (n: number) => ({ ...write, namespace: n.toString(16).padStart(16, '0') });
    return [
        ['a write more than the counts', Array.from({ length: MAX_COMPUTE_WRITES + 1 }, (_, n) => namespaced(n))],
        ['a dictionary past their bytes', [{ ...write, dictionary: ['A'.repeat(Math.ceil(((MAX_COMPUTE_DICTIONARY_BYTES + 3) * 4) / 3))] }]],
    ];
}
