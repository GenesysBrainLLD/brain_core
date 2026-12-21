// What the server's reader makes of a call of plan.compute (server/readers.ts, readPlanCompute) and the call reads (planCompute.ts): a
// module of its own, so that the reader reaches no module of the computation or the rendering.

import type { EcPublicJwk } from '../../../../packages/anchor/src/index.ts';
import type { ExitPolicy, ResultKind } from '../../../../packages/masker-wire/src/index.ts';
import type { SelfWrap } from '../custody/types.ts';
import type { DerivedSourceWriteCall } from './derivedMask.ts';

export type PlanComputeCall = {
    readonly workspace: string;
    readonly continuation: string;
    readonly currentEpoch: number | undefined;
    readonly sourceKeys: readonly SelfWrap[];
    readonly writes: readonly DerivedSourceWriteCall[];
    /** The plan's steps as the call's opening masked them, which the continuation binds by its digest. */
    readonly plan: readonly unknown[];
    /** Each step that depends on a value, in order: its number in the plan and its computation, as the core sent them: their form is read here. */
    readonly steps: ReadonlyArray<{ readonly step: number; readonly plan: unknown }>;
    readonly rendering?: PlanRenderingCall;
};

/** What the server's reader made of a plan's rendering: the reply key, the proof, the reply's text, the levels, its text's handles in order, the writes held back. */
export type PlanRenderingCall = {
    readonly replyKey: EcPublicJwk;
    readonly proof: string;
    readonly result: string;
    readonly policy: ExitPolicy;
    readonly handles: ReadonlyArray<{ readonly handle: string; readonly kind: ResultKind; readonly of: number }>;
    readonly heldBack: readonly string[];
};
