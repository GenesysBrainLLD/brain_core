// The masker's computations of an operation's classes and of an erasure's rows of the identity step's archives, as a double for the
// core's suites, which reach no module of the masker (.dependency-cruiser.cjs, core-reaches-no-masker): an operation's outcome is the one
// function the masker computes it with (packages/identity-classes/src/operation.ts), on no state, since no step runs in them -- no pair
// has a score, the classes are the manual links' and no node has a key --; an erasure's rows are none, since no step wrote any. A state
// handed to it is refused: a suite that runs a step runs the masker's own calls (tools/identity/testing/classesMasker.ts).

import { operationOutcome } from '../../../../../packages/identity-classes/src/testing/whole.ts';
import type { MaskerChannel } from '../channel.ts';

/** The calls, the classes' and the archives' each counted where `calls` is given; a part of a call's identities held as the masker holds one. */
export function classesDouble(calls?: { classes: number; archives: number }): Pick<MaskerChannel, 'identityClasses' | 'identityStage' | 'identityArchives'> {
    return {
        identityStage: async (request) => ({ held: request.part }),
        identityClasses: async (request) => {
            if (calls !== undefined) calls.classes += 1;
            if (request.state !== null) throw new Error('the classes\' double computes on no state');
            const outcome = operationOutcome({
                types: new Map(request.types.map((t) => [t.id, t.type])), scores: [], apart: [], threshold: Number.MAX_VALUE,
                inputs: request.inputs, version: request.version, operation: request.operation,
            });
            return { ...outcome, state: null, names: [] };
        },
        identityArchives: async () => {
            if (calls !== undefined) calls.archives += 1;
            return { keys: [], judgments: [], proposals: [] };
        },
    };
}
