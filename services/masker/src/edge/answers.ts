// What the edge answers: a value of an operation's, or a problem of the one table (packages/surface/src/problems.ts, which reaches no
// schema library), application/problem+json with its type, title, status, code, action and retryable and the extras its code carries,
// as the core's boundary writes one (services/core/src/http/problem.ts). Every answer carries its request's id, cache-control: no-store and
// nosniff, and no Access-Control-* header: CORS comes with the console. Never the core's body: what the core refused passes as its code when the edge's
// operation declares it, rebuilt here from the table (core.ts says what else becomes).

import type { ServerResponse } from 'node:http';
import { REQUEST_ID_HEADER } from '../../../../packages/line-writer/src/index.ts';
import type { MarkRefusal } from '../../../../packages/masker-wire/src/index.ts';
import { markIssue } from '../../../../packages/surface/src/payloadForms.ts';
import { PROBLEMS, problemOf, waits, type ProblemCode } from '../../../../packages/surface/src/problems.ts';

/** The seconds a client waits before asking again, where a refusal's step has it wait and nothing says how long: a model busy, a core unavailable, a deadline, a rekeying. Provisional. */
export const EDGE_RETRY_AFTER_SECONDS = 5;

/**
 * An issue of a request's, as a problem names it: in the body by a JSON Pointer, the form it takes where one says it, or a parameter by where
 * it is and its name; a name the operation does not declare by its place alone (position), its name empty, never as written.
 */
export type EdgeIssue = { readonly path: string; readonly code: string; readonly message?: string; readonly position?: number }
    | { readonly in: 'path' | 'query' | 'header'; readonly name: string; readonly code: string; readonly message?: string; readonly position?: number };

/** The extras a refusal of the edge's carries: its issues, a version open, the positions, in the Spaces the request named, of those a read gate refused. */
export type EdgeExtras = { readonly issues?: readonly EdgeIssue[]; readonly openVersion?: string; readonly spacePositions?: readonly number[]; readonly detail?: string };

/** An answer of the edge's: its status, its headers, its body (JSON, or bytes as they are), and for a refusal its code and the masker's refusal behind it, a line's. */
export type EdgeAnswer = {
    readonly status: number;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: unknown;
    readonly bytes?: Uint8Array;
    readonly problem?: ProblemCode;
    readonly refusal?: string;
    /** Of a payload off its form, the place of it that the line names, one of the table's (packages/surface/src/payloadForms.ts). */
    readonly place?: string;
    /** A JSON-RPC message of the hosted MCP's, application/json whatever its status. */
    readonly rpc?: true;
    /** The audit line the core wrote for a request released to be rendered in clear: what the line of a rendering or a delivery that fails names. */
    readonly released?: string;
    /**
     * A refusal of an ingest whose write may have been made all the same: its enqueue sent, and no answer of the core's to say so or to say no
     * (work.ts). Never on the wire: a REST client asks again under its own key, and the hosted MCP's host, which holds none, is told in its step.
     */
    readonly unconfirmed?: true;
};

/** Whether a text is a code of the table. */
export const isProblemCode = (code: unknown): code is ProblemCode => typeof code === 'string' && Object.hasOwn(PROBLEMS, code);

/** The problem of `code`, with its extras and headers: one whose step has its caller wait for a Retry-After carries one, by the table (waits). */
export function problem(code: ProblemCode, extras: EdgeExtras = {}, headers?: Readonly<Record<string, string>>): EdgeAnswer {
    const body = { ...problemOf(code), ...extras };
    const sent = waits(code) ? { 'retry-after': String(EDGE_RETRY_AFTER_SECONDS), ...headers } : headers;
    return { status: body.status, body, problem: code, ...(sent === undefined ? {} : { headers: sent }) };
}

/** A 503 a retry may answer, with the seconds to wait. */
export const unavailable = (refusal?: string, extras: EdgeExtras = {}): EdgeAnswer => ({ ...problem('unavailable', extras), ...(refusal === undefined ? {} : { refusal }) });

/** The 503 of a request whose deadline passed, with the seconds to wait. */
export const DEADLINE_PASSED: EdgeAnswer = Object.freeze(problem('deadline_exceeded'));

/** The 400 of a request wrong in the issues given. */
export const invalidRequest = (issues: readonly EdgeIssue[]): EdgeAnswer => problem('invalid_request', { issues });

/** A search's mark refused (calls/mark.ts): `clear_refused`, its issue the reason, as the core answers it on the sealed door. */
export const markRefused = (refusal: MarkRefusal): EdgeAnswer => ({ ...problem('clear_refused', { issues: [markIssue(refusal.slice('clear_'.length))] }), refusal });

/** Writes an answer with its request's id, HEAD's without its body; nothing once an answer is out or the connection gone. */
export function write(res: ServerResponse, answer: EdgeAnswer, requestId: string, head = false): void {
    if (res.headersSent || res.destroyed) return;
    res.statusCode = answer.status;
    for (const [name, value] of Object.entries(answer.headers ?? {})) res.setHeader(name, value);
    res.setHeader(REQUEST_ID_HEADER, requestId);
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    const bytes = answer.bytes !== undefined ? Buffer.from(answer.bytes) : answer.body === undefined ? undefined : Buffer.from(JSON.stringify(answer.body), 'utf8');
    if (bytes === undefined) {
        res.setHeader('content-length', '0');
        res.end();
        return;
    }
    res.setHeader('content-type', answer.status >= 400 && answer.rpc !== true ? 'application/problem+json' : 'application/json; charset=utf-8');
    res.setHeader('content-length', String(bytes.length));
    res.end(head ? undefined : bytes);
}
