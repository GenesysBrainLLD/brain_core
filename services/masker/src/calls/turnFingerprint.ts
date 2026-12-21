// The call turn.fingerprint: a turn the core found written under its operation's key, asked again. The same admission as turn.mask's,
// then K_idem from the root: an ECDH and an HMAC, no NER, no epoch key, so that a turn asked again costs one call and no model. It answers
// F of what the turn asks (envelope/fingerprint.ts), which the core compares with the one its row keeps -- the first outcome or 422 --, and
// the exits of its consent under the policy its call carries, which the replay is presented and rendered by.

import { SEALED_CLEAR, type TurnFingerprintAnswer } from '../../../../packages/masker-wire/src/index.ts';
import type { Clock } from '../custody/cache.ts';
import type { Custody } from '../custody/custody.ts';
import type { SelfWrap } from '../custody/types.ts';
import { admitTurn, type AdmissionContext } from '../envelope/admission.ts';
import { turnFingerprintInput } from '../envelope/fingerprint.ts';
import { exitsOf } from './exit.ts';
import { fingerprintWithoutEnvelope } from './ingestFingerprint.ts';
import type { TurnMaskCall } from './turnMask.ts';

export type TurnFingerprintCall = {
    readonly envelope: string;
    readonly proof: string;
    readonly context: AdmissionContext & Pick<TurnMaskCall['context'], 'policy'>;
    readonly roots: readonly SelfWrap[];
};

export function turnFingerprint(call: TurnFingerprintCall, deps: { readonly custody: Custody; readonly clock: Clock }): TurnFingerprintAnswer {
    const admitted = admitTurn(call, deps);
    return {
        fingerprint: fingerprintWithoutEnvelope(deps.custody, { ...turnFingerprintInput(admitted), roots: call.roots }),
        presentation: exitsOf(admitted.consent.mode, call.context.policy, SEALED_CLEAR, true).presentation,
    };
}
