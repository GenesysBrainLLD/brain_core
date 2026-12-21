// identity.runtime: the judge's runtime as the masker reads it, its fingerprint alone, so that a runner of the identity steps asks, at its
// start, a step of each project that runtime did not compute (services/core/src/worker/identityRunner.ts). It reads no text, opens
// no key and takes no turn: the runtime's health answers it.

import type { IdentityRuntimeAnswer } from '../../../../packages/masker-wire/src/index.ts';
import { JudgeTimedOut, JudgeUnavailable, type JudgePort } from '../judge/port.ts';
import { refused } from './refusal.ts';

/** The judge's fingerprint, as its health gives it; the judge down or late, the refusal the step's call gives for it. */
export async function identityRuntimeCall(judge: JudgePort, signal: AbortSignal): Promise<IdentityRuntimeAnswer> {
    try {
        return { fingerprint: (await judge.identity(signal)).fingerprint };
    } catch (error) {
        if (error instanceof JudgeUnavailable) refused('judge_unavailable');
        if (error instanceof JudgeTimedOut) refused('judge_timeout');
        throw error;
    }
}
