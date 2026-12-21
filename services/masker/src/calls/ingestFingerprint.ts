// The call ingest.fingerprint: a retry the core found a job for. The same checks as ingest.mask, then
// K_idem from the root: an ECDH and an HMAC, no NER, no epoch key touched, so that a retry of a job already written costs one call and no model,
// and with no epoch in the core's hand for it. What it answers tells nothing but F and the key's digest: the core compares, 202 with the first
// job or 422.

import type { IngestFingerprintAnswer } from '../../../../packages/masker-wire/src/index.ts';
import type { Clock } from '../custody/cache.ts';
import type { Custody } from '../custody/custody.ts';
import type { SelfWrap } from '../custody/types.ts';
import { admitIngest, type AdmissionContext } from '../envelope/admission.ts';
import { idempotencyFingerprint, idempotencyKeyDigest, type FingerprintInput } from '../envelope/fingerprint.ts';
import { forgetTagKeys } from '../tags/keys.ts';
import { openRootHeld } from './wraps.ts';

export type IngestFingerprintCall = {
    readonly envelope: string;
    readonly proof: string;
    readonly context: AdmissionContext;
    readonly roots: readonly SelfWrap[];
};

export function ingestFingerprint(call: IngestFingerprintCall, deps: { readonly custody: Custody; readonly clock: Clock }): IngestFingerprintAnswer {
    const admitted = admitIngest(call, deps);
    const { workspace, space, idempotencyKey, payload } = admitted;
    return {
        fingerprint: fingerprintWithoutEnvelope(deps.custody, { workspace, space, idempotencyKey, operation: admitted.header.op, payload, roots: call.roots }),
        idempotencyKeyDigest: idempotencyKeyDigest(idempotencyKey),
    };
}

/** F of a request with no envelope, the edge's retry (services/masker/src/edge/): K_idem from the root the masker holds, no NER. */
export function fingerprintWithoutEnvelope(custody: Custody, input: FingerprintInput & { readonly roots: readonly SelfWrap[] }): string {
    const { keys } = openRootHeld(custody, input.workspace, input.roots);
    try {
        return idempotencyFingerprint(keys.idem, input);
    } finally {
        forgetTagKeys(keys);
    }
}
