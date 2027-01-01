// A refusal as the wire carries it: application/problem+json (RFC 9457), built from the problem table (packages/surface/src/problems.ts)
// -- the code's type, title, status, action and retryable -- and the extras its code carries, `issues`, `spacePositions`, `readSpacePositions`,
// `writerPositions`, `currentEpoch`, `state`, `detail`, `openVersion` and `heir`. The one maker of a refusal's body: the boundary and every route answer through it, and the
// boundary answers 500 for a refusal that is not a problem of the table (services/core/src/http/server.ts). AN ISSUE says where the request
// is wrong and the code of what is wrong: in the body by a JSON Pointer (RFC 6901), in a parameter by where it is and its name; a name the
// operation does not declare by its place alone (position), never as written. Its message is the schema's words or the place's, never a
// value the request carried -- masked content on these routes, or a credential pasted in the wrong place --, which a zod issue can hold. An
// answer names the first MAX_ISSUES, each cut at MAX_ISSUE_TEXT code units, and only while their JSON stays within MAX_ISSUES_BYTES: a
// count alone bounds no bytes.

import { Buffer } from 'node:buffer';
import type { PayloadRefusal } from '../../../../packages/masker-wire/src/index.ts';
import type { EnvelopeRefusal } from '../../../../packages/seal/src/index.ts';
import { problemOf, schemaIssueList, waits, type ProblemCode, type SchemaIssueText } from '../../../../packages/surface/src/index.ts';
import { payloadIssue, placeLogged, type PayloadName } from '../../../../packages/surface/src/payloadForms.ts';

/**
 * The codes of the issues the core writes itself, each the outcome's reason of an invalid_request whose first issue it is: the boundary's, the
 * scope's headers', the routes'. One list, which the log's closed set reads (services/core/src/log/events.ts, REFUSALS), so that no route's code
 * reaches its line as "unlisted". A schema's issue carries its library's code, never a reason: invalidRequest's second form names its own.
 */
export const ISSUE_CODES = Object.freeze([
    'no_host', 'malformed_parameter', 'unknown_parameter', 'repeated_parameter', 'query_too_long', 'unknown_field',
    'no_project', 'one_space_a_write', 'no_scope', 'malformed_space_id',
    'malformed_subject', 'end_user_of_a_key', 'unsupported_field', 'invalid_cursor',
    'malformed_end_user', 'publication_unrepresentable', 'malformed_document_page', 'page_mismatch', 'end_user_required', 'end_user_with_a_page',
    'malformed_replaces', 'replaces_mismatch',
    'speaker_undeclarable', 'writing_mismatch', 'fact_not_found', 'fact_published', 'fact_not_publishable', 'fact_unmaskable',
] as const);
export type IssueCode = typeof ISSUE_CODES[number];

/** Every reason an invalid_request's outcome names: an issue's code of the core's own, or the reason given beside a schema's issues. */
export const INVALID_REQUEST_REASONS = Object.freeze([...ISSUE_CODES, 'invalid_body', 'invalid_request'] as const);
export type InvalidRequestReason = typeof INVALID_REQUEST_REASONS[number];

/** Where a body is wrong: a JSON Pointer into it, the empty pointer for the body itself; a member its object does not declare by its place. */
export type BodyIssue = { readonly path: string; readonly code: string; readonly message?: string; readonly position?: number };

/**
 * Where a parameter is wrong: in the path, the query or a header, by its name; one the operation does not declare by its place, its name
 * empty. Every one is the core's own.
 */
export type ParameterIssue = { readonly in: 'path' | 'query' | 'header'; readonly name: string; readonly code: IssueCode; readonly message?: string; readonly position?: number };

export type Issue = BodyIssue | ParameterIssue;

/** An issue the core writes itself: its code may stand as the reason of the invalid_request it opens. */
export type NamedIssue = ParameterIssue | (BodyIssue & { readonly code: IssueCode });

/** The extras a refusal carries, each of the codes that carry it. */
export type ProblemExtras = {
    readonly issues?: readonly Issue[];
    /** The positions, from 0, in the Spaces the request named -- an adoption's, the key's own -- of those a refusal of the read gate or of a key's Spaces is about: never one, its text the client's. */
    readonly spacePositions?: readonly number[];
    /** The positions, from 0, in a key's read cone, readSpaces, of the Spaces a key's space_not_found is about. */
    readonly readSpacePositions?: readonly number[];
    /** The positions, from 0, in a closing grant's writers, of those its app_not_found or key_not_found is about. */
    readonly writerPositions?: readonly number[];
    /** The Space's epoch, for space_rekeying and stale_epoch. */
    readonly currentEpoch?: number;
    readonly state?: 'active' | 'rekeying';
    /** The version open on a document, for version_open: its id, the client's own. */
    readonly openVersion?: string;
    /** The key that replaced the one a replacement named, for key_already_replaced. */
    readonly heir?: string;
    /** A constant explanation of the code's, never a value of the request. */
    readonly detail?: string;
};

/** A refusal's answer, as the boundary writes it: a route's answer of this shape is a RouteAnswer (server.ts). */
export type ProblemAnswer = {
    readonly status: number;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body: Readonly<Record<string, unknown>>;
    readonly outcome?: Readonly<Record<string, unknown>>;
};

/** The most issues an answer names: the Problem schema's own bound. */
export const MAX_ISSUES = 16;

/** The most code units of an issue's path, name and message. The Problem schema bounds a message at 200. */
export const MAX_ISSUE_TEXT = 200;

/** The most bytes of JSON an answer's issues hold. */
export const MAX_ISSUES_BYTES = 2048;

/** The seconds a refusal has its client wait before it asks again, where nothing says how long. Provisional, as the deadline is. */
export const RETRY_AFTER_SECONDS = 5;

/**
 * The problem of `code`, with its extras; `headers` beside it -- Allow, WWW-Authenticate, a Retry-After longer than the boundary's --: one whose step
 * has its caller wait for a Retry-After carries one, by the table (packages/surface, waits).
 */
export function problem(code: ProblemCode, extras: ProblemExtras = {}, headers?: Readonly<Record<string, string>>): ProblemAnswer {
    const body = { ...problemOf(code), ...extras };
    const sent = waits(code) ? { 'retry-after': String(RETRY_AFTER_SECONDS), ...headers } : headers;
    return { status: body.status, body, ...(sent === undefined ? {} : { headers: sent }) };
}

/** A route's refusal: the problem of `code`, and the outcome a log line will hold, the request's own reason, never the wire's. */
export function refused(code: ProblemCode, extras: ProblemExtras = {}, outcome: Readonly<Record<string, unknown>> = { refusal: code }): ProblemAnswer {
    return { ...problem(code, extras), outcome };
}

/** The place of a consent that is none, among what the client gives. */
const CONSENT: PayloadRefusal = { path: '/consent', code: 'consent_invalid' };

/**
 * An envelope its header's reader refused (packages/seal, readEnvelope), as the sealed route of the payload `of` answers it, its reason the
 * outcome: a kid of no ingress key served, the key rotated; a turn's zone off its bounds by its own code, as the masker refuses a payload's; any
 * other, envelope_invalid, its issue a consent's place, which the header says in the clear, as the edge names it.
 */
export function refusedEnvelope(code: EnvelopeRefusal, of: PayloadName): ProblemAnswer {
    if (code === 'consent_invalid') return refused('envelope_invalid', { issues: [payloadIssue(of, CONSENT)!] }, { refusal: code, place: placeLogged(CONSENT) });
    return refused(code === 'ingress_key_unknown' ? 'ingress_key_rotated' : code === 'zone_invalid' ? 'zone_invalid' : 'envelope_invalid', {}, { refusal: code });
}

/** A text cut at MAX_ISSUE_TEXT code units, never between the two halves of a pair: a surrogate alone is no text. */
const cut = (text: string): string => {
    const kept = text.slice(0, MAX_ISSUE_TEXT);
    const last = kept.charCodeAt(kept.length - 1);
    return last >= 0xd800 && last <= 0xdbff && text.length > kept.length ? kept.slice(0, -1) : kept;
};

/** The first issues an answer names: each cut, at most MAX_ISSUES, within MAX_ISSUES_BYTES of JSON. */
export function boundedIssues(issues: readonly Issue[]): Issue[] {
    const kept: Issue[] = [];
    let bytes = 2;
    for (const issue of issues.slice(0, MAX_ISSUES)) {
        const message = issue.message === undefined ? {} : { message: cut(issue.message) };
        const place = issue.position === undefined ? {} : { position: issue.position };
        const bounded: Issue = 'in' in issue
            ? { in: issue.in, name: cut(issue.name), code: issue.code, ...message, ...place }
            : { path: cut(issue.path), code: cut(issue.code), ...message, ...place };
        const size = Buffer.byteLength(JSON.stringify(bounded), 'utf8') + 1;
        if (bytes + size > MAX_ISSUES_BYTES) break;
        bytes += size;
        kept.push(bounded);
    }
    return kept;
}

/**
 * A schema's issues of the parse of `body` as an answer names them: each by its JSON Pointer into the body and its code, with the schema's
 * words, a member its object does not declare by its place (packages/surface, schemaIssueList).
 */
export function schemaIssues(issues: readonly SchemaIssueText[], body: unknown): BodyIssue[] {
    return schemaIssueList(issues.slice(0, MAX_ISSUES), body).slice(0, MAX_ISSUES);
}

/**
 * The 400 of a request wrong in the issues given, its outcome naming `reason`: the first issue's code when the core wrote every issue, else the
 * reason given, a schema's code being no reason a line holds; `detail`, where given, a constant of what the issue's place requires.
 */
export function invalidRequest(issues: readonly NamedIssue[]): ProblemAnswer;
export function invalidRequest(issues: readonly Issue[], reason: InvalidRequestReason, detail?: string): ProblemAnswer;
export function invalidRequest(issues: readonly Issue[], reason?: InvalidRequestReason, detail?: string): ProblemAnswer {
    return refused('invalid_request', { issues: boundedIssues(issues), ...(detail === undefined ? {} : { detail }) }, { refusal: reason ?? issues[0]?.code ?? 'invalid_request' });
}
