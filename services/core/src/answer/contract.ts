// What the answer of a search is made of, between its parts: the reply a client opens, the computation's tool's dependencies,
// and the request's results. The route, the direct answer, the agent and the computation's tool read these types; none holds a value.

import type { Executor } from '../../../../packages/db/src/index.ts';
import type { EcPublicJwk } from '../../../../packages/anchor/src/index.ts';
import type { AnswerFrom, AnswerPartialRead, AnswerUnitStatedTwice, ComputeRequest, ExitPolicy, NoAnswer, ResultKind, SealedResult, WireWrap } from '../../../../packages/masker-wire/src/index.ts';
import type { MaskerChannel } from '../masker/channel.ts';
import type { ClearRead } from '../repositories/clearMaterial.ts';
import type { StoreRead } from '../repositories/storeReads.ts';
import type { Fragment } from '../search/written.ts';

/**
 * A row an answer rests on: a passage by its document and ordinal, a record by its Space and id, a table's line by its address; a document by
 * its id, what the agent's first context lists of it or a reply showed of its brief; a version of the catalog that context lists, by its type's
 * id and number; or a computation the agent's step answered in clear, by that step.
 */
export type RestingRow =
    | { readonly documentId: string; readonly ordinal: number }
    | { readonly spaceId: string; readonly recordId: string }
    | { readonly documentId: string; readonly table: number; readonly line: number }
    | { readonly documentId: string }
    | { readonly typeId: string; readonly version: number }
    | { readonly step: number };

/** The answer member of a search's reply when it asked for an answer or its reason: masked, its handles where computed values stand. */
export type AnswerMember = {
    readonly want: 'answer' | 'reason';
    readonly text: string;
    /**
     * True where the model said the answer comes from the memory and its rows resolved to rows the request showed, or its handles name
     * computations of the request that read the memory. False otherwise: the text is the model's, from what it knows or that it does not,
     * resting on no row; or, where no answer came, why (noAnswer).
     */
    readonly stated: boolean;
    /** Where an answer came, where its model says it comes from (packages/masker-wire, ANSWER_FROM): the memory's exactly where it is stated. */
    readonly from?: AnswerFrom;
    /** True where the answer rests on a read and every read it rests on read its set whole (reads.ts); a direct answer, on the first search, never. */
    readonly complete: boolean;
    /** The reads it rests on that did not read their set whole, by the agent's step, 0 the first search and the first context's summaries. */
    readonly partialReads: readonly AnswerPartialRead[];
    /** Whether the agent answered: always for `reason`; for `answer`, where the direct answer said the context does not suffice. */
    readonly reasoned: boolean;
    /** The agent's steps, each one completion of the masker's; 0 for a direct answer. */
    readonly steps: number;
    readonly restsOn: readonly RestingRow[];
    /** The handles the text cites, each one this request's computation returned. */
    readonly handles: readonly string[];
    /** Each unit stated twice in a computation the answer rests on, which took none of its lines, each value; absent where none. */
    readonly unitsStatedTwice?: readonly AnswerUnitStatedTwice[];
    /** How many such units in all, where those computations count more than they show; absent otherwise. */
    readonly unitsStatedTwiceTotal?: number;
    /** Where no answer came: why, and what to do next, which its text says; absent where an answer came. */
    readonly noAnswer?: NoAnswer;
    /** Where its request marks names: how many no completion showed its model, where they tied to no tag shown or none was shown. */
    readonly marksUnused?: number;
    /**
     * Where the direct answer's release came to no answer of the whole question: the tags of the prompt its model was shown, the slots of the
     * place where the masker puts what it found, which the core never reads.
     */
    readonly part?: { readonly tags: readonly string[] };
};

/** The results the request's computations returned, by handle: what a later plan names and what an answer may cite. */
export type ResultLedger = {
    readonly results: Map<string, SealedResult>;
    /** The namespaces of the writes each result's computation read, those of the results it read among them: what an answer in clear hands on by. */
    readonly writes: Map<string, readonly string[]>;
    /** The documents whose table lines each result's computation took, those of the results it read among them, by the version read: held as its writes are. */
    readonly documents: Map<string, ReadonlyArray<readonly [string, number]>>;
    /** Every document a computation of the request read lines of, by the version read: what an answer's counts past those it shows are held to. */
    readonly lines: Map<string, number>;
    /** The next result's number in the request: the results so far, plus one. */
    next(): number;
};

/**
 * The lines a computation's result is made of: the version of the document of each one it counted, whatever a count says of it -- taken, repeating a unit, of a
 * later day --, since a number of lines is nobody's words; and the write of each whose value it took into the result, a count of lines none.
 */
export type MadeOf = { readonly versions: ReadonlyArray<readonly [documentId: string, version: number]>; readonly writes: readonly string[] };

/** What the computation's tool works with: the request's read, its continuation, what results are sealed under, and the masker. */
export type PrivateDeps = {
    readonly db: Executor;
    readonly read: StoreRead;
    /** The request's day, taken once: a unit's lines are read on it, as the records are (search/tools.ts, todayOf). */
    readonly day: string;
    readonly workspace: string;
    readonly continuation: string;
    /** The masked question's Tier 3 namespace, whose values the continuation carries; null where the question holds none. */
    readonly questionNamespace: string | null;
    /** The scope's first Space's current epoch and its wraps in service: what a result is sealed under. */
    readonly sealing: { readonly currentEpoch: number; readonly epochKeys: readonly WireWrap[] };
    readonly masker: Pick<MaskerChannel, 'compute'>;
    readonly signal: AbortSignal;
    readonly traceId?: string;
    /** The milliseconds the masker may take for the call: the request's time left, less the agent's own. */
    readonly budgetMs: () => number;
    /** Told, once the reply is written, of what it shows of tables' lines (search/written.ts, Fragment): of every line, first line or label it writes a cell of. */
    readonly onFragments?: (fragments: readonly Fragment[]) => void;
    /** And of the lines its result is made of, whether it shows them or not. */
    readonly onMadeOf?: (lines: MadeOf) => void;
    /**
     * A plan's step (private.ts, planTool), its number: its computation held for the plan's one call, answered its handle and its form's kind
     * and size; the tags the plan's steps name so far, by namespace, each with where it stands, which a step's count of writes adds to and its
     * own join, their writes read once after the last step. None, the agent's: the masker's compute, and the writes read for the call.
     */
    readonly deferred?: {
        readonly step: number;
        readonly compute: (request: ComputeRequest, form: { readonly kind: ResultKind; readonly of: number }) => SealedResult;
        readonly tags: Map<string, string>;
    };
};

/** What a plan works with: the request's read, the call's continuation and results namespace as its opening minted them, and the masker. */
export type PlanDeps = {
    readonly db: Executor;
    readonly read: StoreRead;
    readonly workspace: string;
    readonly computation: { readonly continuation: string; readonly results: string };
    /** The current epoch of the call's first Space, which the continuation's is never past. */
    readonly currentEpoch: number;
    readonly masker: Pick<MaskerChannel, 'planCompute'>;
    readonly signal: AbortSignal;
    readonly traceId?: string;
    /** The milliseconds the masker may take for the plan's computation: the request's time left, less the reply's. */
    readonly budgetMs: () => number;
    /** The route's clock: a plan asked in clear reads its levels again at the instant its writes are read. */
    readonly now: () => number;
    /** Asked in clear and let out by the masker: released in the statement that reads its writes, its handles rendered as they are computed. */
    readonly clear?: PlanClear;
    /** Told the audit line's id once the writes' statement wrote it: what names it where the computation fails after it. */
    readonly onReleased?: (id: string) => void;
};

/**
 * A plan asked in clear: the read its audit line names, its instant the one its writes are read at; the levels the first statement read,
 * which those read again narrow; its reply's key and proof.
 */
export type PlanClear = { readonly read: Omit<ClearRead, 'at'>; readonly policy: ExitPolicy; readonly replyKey: EcPublicJwk; readonly proof: string };
