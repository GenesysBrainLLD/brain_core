// A refusal as the SDK hands it to its caller: one class, its problem's code, status, action and whether a retry may answer, read off the
// answer (application/problem+json); or a refusal of the client's own, made before any request or after the answer, with an action from the
// same table. Its next step is its code's, as the core said it or by the clients' tables (generated.ts), or the client's own where it knows
// more, never its operation's. A document stopped partway carries
// where it stopped (`document`), what its resumption gives back, so that no page the core admitted is sent again; and a write that may have
// been made, what it was sent under (`write`), which makes it the same write again. A REFUSAL HOLDS NO SECRET
// THE PROCESS KNOWS: every text it is made with -- its code, title, detail, the core's request id, every string of its problem and of its
// document's stop, a member's name among them -- is redacted of each value a Secret wrapped (secret.ts) before the Error is made, so that its
// message, its stack and every form it prints in hold none. The peer's text is otherwise kept whole here, for a program: the CLI and the MCP
// server bound it, its next step too, and write its control characters as escapes where they print it (apps/cli/src/output.ts).

import type { Source, Speaker } from '../../masker-wire/src/index.ts';
import { CLIENT_PROBLEMS, PROBLEMS, type ClientProblemCode, type ProblemCode } from './generated.ts';
import { redact, redactJson } from './secret.ts';

/** The actions a problem names (packages/surface/src/schemas/common.ts, ACTIONS), the client's own refusals among them. */
export type ProblemAction =
    | 'fix_request' | 'retry' | 'use_new_idempotency_key' | 'reauthenticate' | 'sign_request' | 'use_edge' | 'seal_request' | 'reseal'
    | 'refresh_certificates' | 'restart_login' | 'ask_admin' | 'use_admin_session' | 'use_data_session' | 'close_version' | 'use_new_memory_id' | 'list_spaces' | 'ask_rows' | 'none';

/** A page of a document the core admitted: its number, what it was sent with, its job, whether that job was the first time's, its sends. */
export type DocumentPageAdmitted = {
    readonly number: number; readonly memoryId: string; readonly idempotencyKey: string; readonly jobId: string; readonly repeated: boolean; readonly attempts: number;
    /** The document and the version its 202 named it received into, 0 for a page a newer one overtook; both where it named them. */
    readonly documentId?: string; readonly version?: number;
};

/**
 * Where a document stopped, as the client's flow names it (packages/client/src/document.ts, DocumentStopped): what a resumption gives
 * back (DocumentInput.resume), so that the stopped page is sent again as it was sent, under its memory id and Idempotency-Key, and no
 * page admitted before it is sent again.
 */
export type DocumentStop = {
    readonly sourceDoc: string;
    readonly version: { readonly id: string; readonly pages: string } | null;
    readonly closes: string | null;
    readonly page: number;
    readonly memoryId: string;
    readonly idempotencyKey: string;
    /** The sends of the stopped page, its last among them. */
    readonly attempts: number;
    /** The pages admitted before it, in their order: across every run that resumed the document. */
    readonly ingested: readonly DocumentPageAdmitted[];
    /** The speaker and the source its pages declared, which its resumption declares again; null, or missing, for none. */
    readonly speaker?: Speaker | null;
    readonly source?: Source | null;
};

/**
 * What a write was sent under, by the names its operation takes: its Idempotency-Key, the memory's id or the turn's (`memoryId`, `message`), and
 * the speaker's zone, which the call sends too -- each given by the caller or made by the call, which nobody else holds. Given back beside the same
 * input, `client.ingestMemory({ ...input, ...error.write })`, it is the same write, for as long as its operation keeps its key
 * (docs/guide/promises.md).
 */
export type WriteSent = { readonly idempotencyKey: string; readonly memoryId?: string; readonly message?: string; readonly zone?: number };

/** A code the clients' tables hold: one that travels on the wire, or one a client alone makes. */
export type RefusalCode = ProblemCode | ClientProblemCode;

/**
 * The next step of a refusal of `code` by the clients' tables: a problem a peer answered by the table's alone, so that no peer has the
 * client say its own words; or null for a code they do not hold, a core's newer than the client.
 */
export function stepOfCode(code: string, answered: boolean): string | null {
    if (Object.hasOwn(PROBLEMS, code)) return PROBLEMS[code]!.nextStep;
    return !answered && Object.hasOwn(CLIENT_PROBLEMS, code) ? CLIENT_PROBLEMS[code]!.nextStep : null;
}

/**
 * A refusal's step with what it says of a write, `said`, a sentence of the clients' table (CLIENT_STEPS) at a sentence's start or inside one, said
 * as a door that knows more says it, `instead`; null where it says none of it.
 */
export function saidInstead(step: string | null, said: string, instead: string): string | null {
    const at = (step ?? '').indexOf(said.slice(1)) - 1;
    return at < 0 ? null : `${step!.slice(0, at)}${step![at] === said[0] ? instead : `${instead.slice(0, 1).toLowerCase()}${instead.slice(1)}`}`;
}

export type GenesysBrainErrorInit = {
    readonly code: string;
    readonly action: ProblemAction;
    readonly retryable: boolean;
    readonly title: string;
    /** The HTTP status, or null for a refusal the client made itself. */
    readonly status: number | null;
    readonly detail?: string | null;
    /** The id its answer's GB-Request-Id named, by which whoever runs the installation finds its line; none of a refusal no answer came with, or of a core of 1.0.x. */
    readonly requestId?: string | null;
    /**
     * What the core answered, each member the declaration names, as it came; or, of an input that the client refuses by itself, the `issues` it
     * found: the status, null of a refusal made before any request, tells the two apart.
     */
    readonly problem?: Readonly<Record<string, unknown>> | null;
    /** Whether the client spent its retries on it: a retryable refusal or a conflict left after them. */
    readonly exhausted?: boolean;
    /** Where a document stopped, for a refusal of one of its pages. */
    readonly document?: DocumentStop | null;
    /** What a write was sent under, for a refusal after which it may have been made. */
    readonly write?: WriteSent | null;
    /** Its next step, where the core said it or the client knows more than its code's; else its code's, by the clients' tables. */
    readonly nextStep?: string;
};

export class GenesysBrainError extends Error {
    readonly code: string;
    readonly action: ProblemAction;
    readonly retryable: boolean;
    readonly title: string;
    readonly status: number | null;
    readonly detail: string | null;
    readonly requestId: string | null;
    /** What the core answered, or the `issues` that the client found by itself, where `status` is null; null of any other refusal. */
    readonly problem: Readonly<Record<string, unknown>> | null;
    readonly exhausted: boolean;
    readonly document: DocumentStop | null;
    /** Of a write that may have been made, what it was sent under, which makes it the same write again; null of any other refusal. */
    readonly write: WriteSent | null;
    /** What its caller does next: its code's step, or the client's own where it knows more; null where there is none (stepOfCode). */
    readonly nextStep: string | null;

    constructor(init: GenesysBrainErrorInit) {
        // Redacted before super(): the stack is captured there, its first line the message, which says the next step to whoever reads it.
        const code = redact(init.code);
        const title = redact(init.title);
        const detail = init.detail === undefined || init.detail === null ? null : redact(init.detail);
        const problem = init.problem === undefined || init.problem === null ? null : redactJson(init.problem) as Readonly<Record<string, unknown>>;
        const step = init.nextStep ?? stepOfCode(code, problem !== null);
        const nextStep = step === null ? null : redact(step);
        super(`${code}: ${detail ?? title}${nextStep === null ? '' : `; next step: ${nextStep}`}`);
        this.name = 'GenesysBrainError';
        this.code = code;
        this.action = init.action;
        this.retryable = init.retryable;
        this.title = title;
        this.status = init.status;
        this.detail = detail;
        this.requestId = init.requestId === undefined || init.requestId === null ? null : redact(init.requestId);
        this.problem = problem;
        this.exhausted = init.exhausted ?? false;
        this.document = init.document === undefined || init.document === null ? null : redactJson(init.document) as DocumentStop;
        this.write = init.write === undefined || init.write === null ? null : redactJson(init.write) as WriteSent;
        this.nextStep = nextStep;
    }

    /**
     * The refusal as a problem a program reads: what the CLI prints and the MCP tool's result carries, its next step among it, no stack
     * and no secret the process knows (a credential it never held, or one quoted cut in pieces, it cannot tell from the text around it:
     * secret.ts); a document's stop in `document`, the pages admitted and the page to send again; what a write was sent under in `write`.
     */
    toProblem(): Readonly<Record<string, unknown>> {
        return {
            ...(this.problem ?? {}),
            code: this.code, action: this.action, retryable: this.retryable, title: this.title, status: this.status,
            ...(this.detail === null ? {} : { detail: this.detail }),
            ...(this.requestId === null ? {} : { requestId: this.requestId }),
            ...(this.nextStep === null ? {} : { nextStep: this.nextStep }),
            ...(this.exhausted ? { exhausted: true } : {}),
            ...(this.document === null ? {} : { document: this.document }),
            ...(this.write === null ? {} : { write: this.write }),
        };
    }
}

/**
 * A refusal of the client's own, made before any request or after an answer it cannot take: its code one the clients' tables hold, and
 * its next step its cause's where the code's reads what it does not carry (CLIENT_STEPS); the answer's request id where one came; and the
 * issues of an input off its form, in `problem`, as the core's refusal of it would name them.
 */
export function refusedHere(code: RefusalCode, action: ProblemAction, title: string, detail?: string, more: Pick<GenesysBrainErrorInit, 'nextStep' | 'requestId' | 'problem'> = {}): GenesysBrainError {
    return new GenesysBrainError({ code, action, retryable: false, title, status: null, ...(detail === undefined ? {} : { detail }), ...more });
}
