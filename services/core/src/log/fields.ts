// What the core's lines hold of what their hooks are handed: a route's outcome, a job's outcome, the pool's state, a failure's name and
// code. Each reduced to the fields of its event (events.ts): a code to its class, an error's name to the closed set or UNLISTED, a list
// to its count, the rest as it is, for the writer to hold to its kind (writer.ts). Nothing here reads a request, a row's text or a
// message.

import type { PoolState } from '../../../../packages/db/src/index.ts';
import { UNLISTED } from '../../../../packages/kernel-contract/src/index.ts';
import type { ModelCallFailure } from '../../../../packages/model-client/src/index.ts';
import { isTransientStatementFailure } from '../repositories/statementFailures.ts';
import { CONNECTION_CODES, ERROR_NAMES, FAILURES, SQLSTATE_CLASSES, type CodeClass, type ErrorName } from './events.ts';

const SQLSTATE_CLASS: ReadonlySet<string> = new Set(SQLSTATE_CLASSES);
const ERROR_NAME: ReadonlySet<string> = new Set(ERROR_NAMES);
const FAILURE: ReadonlySet<string> = new Set(FAILURES);

/** The class of a failure's code (events.ts, CODE_CLASSES). */
export function codeClassOf(code: unknown): CodeClass {
    if (code === null || code === undefined) return 'none';
    if (typeof code !== 'string') return UNLISTED;
    if (CONNECTION_CODES.has(code)) return 'connection';
    if (!/^[0-9A-Z]{5}$/.test(code)) return UNLISTED;
    const head = code.slice(0, 2);
    return SQLSTATE_CLASS.has(head) ? head as CodeClass : UNLISTED;
}

/** An error's name, or the type of a throw of no error: one of the closed set, else UNLISTED. */
export function errorNameOf(error: unknown): ErrorName | typeof UNLISTED {
    const name = error instanceof Error ? error.name : typeof error;
    return ERROR_NAME.has(name) ? name as ErrorName : UNLISTED;
}

/** A failure's fields: its name, one of the failures' set else UNLISTED; its code's class; whether a retry may answer it. */
export function failureFields(failure: unknown, code: unknown): { failure: string; codeClass: CodeClass; transient: boolean } {
    return {
        failure: typeof failure === 'string' && FAILURE.has(failure) ? failure : UNLISTED,
        codeClass: codeClassOf(code),
        transient: typeof code === 'string' && isTransientStatementFailure(code),
    };
}

/** What a call of the models' provider that did not answer came to, as a line holds it (events.ts, PROVIDER): no status where no answer came, no code where it gave none. */
export function providerFields({ outcome, status, code }: Pick<ModelCallFailure, 'outcome' | 'status' | 'code'>): { outcome: ModelCallFailure['outcome']; status?: number; code?: string } {
    return { outcome, ...(status === null ? {} : { status }), ...(code === null ? {} : { code }) };
}

/**
 * A route's outcome as its answer's line holds it: a failure's code as its class and whether a retry may answer it, a
 * failure's or a throw's name within its set or UNLISTED, the rest as it is -- a name the line does not hold is the
 * writer's to refuse.
 */
export function answerOutcome(outcome: Readonly<Record<string, unknown>>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(outcome)) {
        if (name === 'code') {
            const { codeClass, transient } = failureFields(undefined, value);
            out.codeClass = codeClass;
            out.transient = transient;
        } else if (name === 'failure') {
            out.failure = failureFields(value, undefined).failure;
        } else if (name === 'thrown') {
            out.thrown = typeof value === 'string' && ERROR_NAME.has(value) ? value : UNLISTED;
        } else {
            out[name] = value;
        }
    }
    return out;
}

/**
 * A job's outcome as its attempt's line holds it: its counts -- the rows written, the values redacted, the records a third stage dropped,
 * the pages a first stage refused --, a refusal's or an abandonment's reason, a failure by its name and its code's class; never a JSON
 * Pointer into the client's body (their count instead), a field's name, or a memory's id, which the client mints (events.ts, LINE_IDS).
 */
export function jobOutcomeFields(outcome: object | undefined): Record<string, unknown> | undefined {
    if (outcome === undefined) return undefined;
    const given = outcome as Readonly<Record<string, unknown>>;
    const out: Record<string, unknown> = {};
    for (const name of ['written', 'redactedLarge', 'recordsDropped', 'pagesRefused', 'reason']) {
        if (given[name] !== undefined) out[name] = given[name];
    }
    if (Array.isArray(given.paths)) out.paths = given.paths.length;
    if (given.failure !== undefined) Object.assign(out, failureFields(given.failure, given.code));
    return out;
}

/** The pool's state, as a line holds it. */
export function poolFields(state: PoolState): { held: number; idle: number; waiting: number; letGo: number } {
    return { held: state.held, idle: state.idle, waiting: state.waiting, letGo: state.letGo };
}
