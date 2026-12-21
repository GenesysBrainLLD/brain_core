// A double of the release's destination at its port (model/port.ts, ReleasePort), as chatDouble.ts is the chat model's: it answers each
// call as its script says -- the model's answer read as JSON, none, or a failure by its class -- and keeps every call for the suites to
// read. The adapter itself, on the client, is held by tools/model-calls/maskerRelease.test.ts.

import type { ReleaseAnswered, ReleasePort } from '../port.ts';

type ReleaseCall = Parameters<ReleasePort['complete']>[0];

/**
 * An answer as a model held to the call's schema writes it: a chat's turn's `remembers` the script leaves out written false, as a strict
 * schema has its model write every member; any other answer as the script wrote it.
 */
function held(call: ReleaseCall, answered: ReleaseAnswered): ReleaseAnswered {
    const asked = Object.hasOwn(((call.schema.schema as { readonly properties?: object }).properties ?? {}), 'remembers');
    if (!asked || !('answer' in answered) || answered.answer === null || typeof answered.answer !== 'object' || Array.isArray(answered.answer)) return answered;
    return Object.hasOwn(answered.answer, 'remembers') ? answered : { ...answered, answer: { ...answered.answer, remembers: false } };
}

/** A release on its double: its declared destination, the script's answers, and the calls it was sent. */
export function releaseDouble(script: (call: ReleaseCall) => ReleaseAnswered | Promise<ReleaseAnswered>, retentionDays = 30): ReleasePort & { readonly calls: ReleaseCall[] } {
    const calls: ReleaseCall[] = [];
    return {
        destination: 'test-destination', model: 'test-release-model', cache: 'in_request', retentionDays, calls,
        async complete(call) {
            calls.push(call);
            return held(call, await script(call));
        },
    };
}
