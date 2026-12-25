// What the server's reader makes of a call of reply.render (server/readers.ts, readReplyRender) and of a release (readRelease), and the
// calls read (replyRender.ts, releaseCall.ts): a module of its own, so that the reader reaches no module of the rendering.

import type { SelfWrap } from '../custody/types.ts';
import type { EcPublicJwk } from '../../../../packages/anchor/src/index.ts';
import type {
    ClearRendering, HistoryRendering, KeptReleased, LedgerSummary, ReleasedAnswerMember, ReleasedCandidates, RenderedOperation, ResultKind, SearchAnswerMember,
    OpenedToolName, ToolOperationId,
} from '../../../../packages/masker-wire/src/index.ts';
import type { CompletionCall } from './completion.ts';
import type { ToolMaskCall } from './toolMask.ts';
import type { TurnMaskCall } from './turnMask.ts';

/**
 * The masked result as the call reads it off its text: the rows, each an object, and the answer member where there is one; a turn asked
 * again whose answer was released, its released member.
 */
export type RenderedResult = { readonly data: ReadonlyArray<Readonly<Record<string, unknown>>>; readonly answer?: SearchAnswerMember; readonly released?: ReleasedAnswerMember };

/** The call's members but what binds it, the reply key in the anchor's one grammar, the result's text and what it holds. */
export type RenderedCall = {
    readonly replyKey: EcPublicJwk;
    readonly proof: string;
    readonly operationId: RenderedOperation;
    readonly result: string;
    readonly read: RenderedResult;
    readonly rendering: ClearRendering;
    /** An answer's handles, each its result's kind and size: none for rows. */
    readonly handles: ReadonlyArray<{ readonly handle: string; readonly kind: ResultKind; readonly of: number }>;
};

/**
 * What binds a rendering: its request's continuation, or the envelope of a turn asked again, which the masker admits in its place, beside
 * the released answer its thread kept where its answer was released.
 */
export type ReplyRenderCall = RenderedCall & ({ readonly continuation: string; readonly kept?: KeptReleased }
    | { readonly envelope: string; readonly context: TurnMaskCall['context']; readonly kept?: KeptReleased });

/** A message of a history's page as the call reads it: its text, and its member where it has one, a masked answer's or a released one's it opens. */
export type HistoryMessage = { readonly text: string; readonly answer?: SearchAnswerMember | ReleasedAnswerMember };

/**
 * A history's page's rendering, read: what binds it, the envelope the masker admits in place of a continuation and its context; the reply
 * key, the proof, the masked page's text and its messages; what each message's rendering reads (HistoryRendering).
 */
export type HistoryRenderCall = {
    readonly envelope: string; readonly context: TurnMaskCall['context'];
    readonly replyKey: EcPublicJwk; readonly proof: string; readonly operationId: 'readHistory'; readonly result: string;
    readonly read: { readonly data: readonly HistoryMessage[] };
    readonly rendering: HistoryRendering;
};

/**
 * An opened tool's reply's rendering, read: the envelope the masker admits again in place of a continuation and its context, the tool it
 * names; the reply key, the proof, the masked reply's text and its tags, each once (packages/masker-wire, toolTagsIn), one at the least.
 */
export type ToolRenderCall = {
    readonly envelope: string; readonly context: ToolMaskCall['context']; readonly tool: OpenedToolName;
    readonly replyKey: EcPublicJwk; readonly proof: string; readonly operationId: ToolOperationId; readonly result: string;
    readonly tags: readonly string[];
    readonly rendering: ClearRendering;
};

/** A sealed reply a release completes: a rendering's members, the release's binding holding its continuation, its result's rows read. */
export type SealedReply = Omit<RenderedCall, 'read'> & { readonly read: { readonly data: RenderedResult['data'] } };

/**
 * A release's call (packages/masker-wire, ReleaseRequest): its completion's binding, source and prompt, the tags the core wrote its audit
 * line of, the read ledger frozen, the answer's candidates, and the sealed reply it completes or, at the edge, the masker's own edge.
 */
export type ReleaseCall = CompletionCall & {
    readonly release: {
        readonly tags: readonly string[]; readonly ledger: LedgerSummary; readonly candidates: ReleasedCandidates; readonly reply: SealedReply | { readonly edge: true };
        /** A chat's turn's: what the released answer its thread keeps is sealed with, the Space's epoch keys read, its current epoch, the answer's id. */
        readonly keep?: { readonly epochKeys: readonly SelfWrap[]; readonly currentEpoch: number; readonly answerId: string; readonly owner: string };
        /** A chat's turn offered the remember tool: its model says whether the turn asks to keep anything. */
        readonly remembers?: true;
    };
};
