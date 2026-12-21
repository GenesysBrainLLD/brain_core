// How a statement of the repositories fails, declared in a module that imports nothing: the read rule's two refusals, which every
// read under it raises (readRule.ts, storeReads.ts), and the rule that reads a failed statement's code -- whether the way to the
// database failed, and whether the same statement asked again may answer. A route maps a failure to its answer by these
// (http/answers.ts), the logger classes a code by them (log/), and the worker tells a job's lasting failure from a passing one.

/** A read no caller should build: a name it binds missing, or holding a character a column cannot hold (readRule.ts, checkNames). */
export class InvalidCandidateQuery extends Error {
    constructor(detail: string) {
        super(`invalid candidate query: ${detail}`);
        this.name = 'InvalidCandidateQuery';
    }
}

/**
 * A statement read under the read rule returned a row the kernel's rule refuses: the two copies of the rule disagree, and the read
 * answers nothing (storeReads.ts, readableRows). It carries no row, no id and no reason, so a line that prints it learns nothing.
 */
export class ReadRuleDisagreement extends Error {
    constructor() {
        super('a statement read under the read rule returned a row the rule refuses');
        this.name = 'ReadRuleDisagreement';
    }
}

/** The search's one statement failed (passageSearch.ts): its code alone -- a SQLSTATE, or the driver's for the way to the database. */
export class PassageSearchFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`the passage search failed${code === null ? '' : `, ${code}`}`);
        this.name = 'PassageSearchFailure';
        this.code = code;
    }
}

/** The project's vocabulary summary was not read (vocabularySummary.ts): its code alone, never an entry, an id or the project. */
export class VocabularySummaryFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`the vocabulary summary was not read${code === null ? '' : `, ${code}`}`);
        this.name = 'VocabularySummaryFailure';
        this.code = code;
    }
}

/**
 * The codes of a failure of the way to the database rather than of the statement: the driver's own and Node's for a socket. None
 * is a SQLSTATE, though EPIPE has a SQLSTATE's form, so they are looked for by name before a code is read as a SQLSTATE.
 */
export const CONNECTION_FAILURE_CODES: ReadonlySet<string> = new Set([
    'CONNECTION_CLOSED', 'CONNECTION_DESTROYED', 'CONNECTION_ENDED', 'CONNECT_TIMEOUT',
    'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN',
]);

/**
 * Outside classes 08 and 53, the SQLSTATEs a retry may answer: a statement cancelled, a server stopping or starting, a conflict; and
 * GB013, the generation a request fixed gone past its bound (passageSearch.ts), which the same statement meets again and the request
 * asked again, its generation read anew, does not.
 */
const TRANSIENT_SQLSTATES: ReadonlySet<string> = new Set(['57014', '57P01', '57P02', '57P03', '40001', '40P01', '55P03', 'GB013']);

/**
 * Whether a failed statement's code is of a failure a retry may not meet -- the request's, for GB013 --: a connection code, a SQLSTATE
 * of class 08 or 53, or one of the SQLSTATEs above. Any other code, or none, is the statement's own, which a retry meets again.
 */
export function isTransientStatementFailure(code: string | null): boolean {
    if (code === null) return false;
    if (isConnectionFailure(code)) return true;
    if (!/^[0-9A-Z]{5}$/.test(code)) return false;
    return code.startsWith('53') || TRANSIENT_SQLSTATES.has(code);
}

/**
 * Whether a failed statement's code is the way to the database's -- a connection code, or a SQLSTATE of class 08 --, under which the
 * statement may have run and its answer been lost; any other code is the server's answer to a statement that took no effect.
 */
export function isConnectionFailure(code: string | null): boolean {
    if (code === null) return false;
    return CONNECTION_FAILURE_CODES.has(code) || (/^[0-9A-Z]{5}$/.test(code) && code.startsWith('08'));
}
