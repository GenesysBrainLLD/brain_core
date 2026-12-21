// The masker's computations of an operation's classes and of an erasure's rows of the identity step's archives, run in the caller's
// process on what the core's statements hand them, as the masker's own calls compute them (services/masker/src/calls/identityClasses.ts,
// identityArchives.ts): for the suites that run both services, which live outside both (.dependency-cruiser.cjs, core-reaches-no-masker),
// and for gate 13. Its custody opens any root the core carries to the keys of the test root, so that a state sealed under them opens.

import type { WireWrap } from '../../../packages/masker-wire/src/index.ts';
import type { MaskerChannel } from '../../../services/core/src/masker/channel.ts';
import { identityArchivesCall } from '../../../services/masker/src/calls/identityArchives.ts';
import { identityClassesCall } from '../../../services/masker/src/calls/identityClasses.ts';
import { createStaging } from '../../../services/masker/src/calls/identityStage.ts';
import type { Custody } from '../../../services/masker/src/custody/custody.ts';
import { readIdentityArchives, readIdentityClasses, readIdentityStage } from '../../../services/masker/src/server/readers.ts';
import { deriveTagKeys } from '../../../services/masker/src/tags/keys.ts';

/** The root the calls are read with, whatever the core carried: a wrap of the reader's grammar that the custody below opens. */
const ROOT: WireWrap = { purpose: 1, space: null, counter: 0, kid: 'A'.repeat(43), blob: Buffer.alloc(60).toString('base64url') };

const CUSTODY = {
    openRoot: () => deriveTagKeys(Uint8Array.from({ length: 32 }, (_, i) => i)),
    wrapKid: () => ROOT.kid,
    holdsWrapKey: () => true,
} as unknown as Custody;

/** The calls, the classes' and the archives' each counted where `calls` is given; a call's identities in parts held as the masker holds them. */
export function classesMasker(calls?: { classes: number; archives: number }): Pick<MaskerChannel, 'identityClasses' | 'identityStage' | 'identityArchives'> {
    const staging = createStaging(() => performance.now());
    return {
        identityStage: async (request) => ({ held: staging.stage(readIdentityStage(request)) }),
        identityClasses: async (request) => {
            if (calls !== undefined) calls.classes += 1;
            const { staged, ...read } = readIdentityClasses({ ...request, roots: [ROOT] });
            const call = staged === null ? read : { ...read, identities: [...staging.takeIdentities(read.workspace, staged), ...read.identities] };
            return identityClassesCall(call, { custody: CUSTODY, random: (n) => new Uint8Array(n).fill(5), clock: () => performance.now(), yieldToQuestions: async () => {} },
                new AbortController().signal);
        },
        identityArchives: async (request) => {
            if (calls !== undefined) calls.archives += 1;
            return identityArchivesCall(readIdentityArchives({ ...request, roots: [ROOT] }), { custody: CUSTODY });
        },
    };
}
