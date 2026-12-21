// What the edge reads of a request before the core is asked, each from the request alone: the fields a request may send once, two Host or
// two Authorization fields 400, and an HTTP/1.1 request with no Host; the credential's form, an edge credential's alone -- none or of no
// edge credential's form 401, a session's or a key's 401 bound_credential_requires_request_proof by its prefix, before a byte of the body
// is read and before any call --, its bearer's SHA-256 the one thing the core is handed of it, whether it is live the core's to say;
// whether it names an end user, which an API key alone does and no edge credential; the body's media, JSON in UTF-8 alone,
// application/jose 415 before the body; the operation's key in the channel's grammar (packages/masker-wire, IDEMPOTENCY_KEY), its quotes
// off as the core reads it. The ingest's body and the search's: the consent split off -- none masked, { mode: masked } masked, the
// search's { mode: clear } too, anything else 400 consent_invalid --, then the payload read by the envelope's own reader, its rules the
// same (envelope/payload.ts), before any call. A list's: its consent, as the search's, and its pairs; its page's size and cursor off its query.

import { createHash } from 'node:crypto';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
import {
    BEARER_AUTHORIZATION, BEARER_PREFIXES, BEARER_SECRET, IDEMPOTENCY_KEY, IDENTITY_CURSOR, LIST_PAIRS_MOST, MEMORY_ID, PAGE_CURSOR_MOST, PAGE_MOST, SEARCH_MOST_SPACES, SOURCES,
    REPLACES_BECAUSE, SPEAKERS, WRITER, WRITERS_MOST, isReplaces, isSource, namesPage, provenanceTravels,
} from '../../../../packages/masker-wire/src/index.ts';
import { MINTED_SPACE_ID } from '../../../../packages/seal/src/index.ts';
import { unknownMember } from '../../../../packages/surface/src/problems.ts';
import { MaskerRefused } from '../calls/refusal.ts';
import { readIngestPayload, readQuestionPayload, type IngestPayload, type QuestionPayload } from '../envelope/payload.ts';
import { invalidRequest, markRefused, problem, type EdgeAnswer, type EdgeIssue } from './answers.ts';

/** A field the edge takes once: two of it, or none of Host, is the request's issue. */
export function repeatedField(req: IncomingMessage): EdgeAnswer | null {
    const counts = new Map<string, number>();
    for (let at = 0; at < req.rawHeaders.length; at += 2) {
        const name = (req.rawHeaders[at] as string).toLowerCase();
        if (name === 'host' || name === 'authorization') counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    for (const name of ['host', 'authorization']) {
        if ((counts.get(name) ?? 0) > 1) return invalidRequest([{ in: 'header', name, code: 'repeated_field' }]);
    }
    if (req.httpVersion === '1.1' && !counts.has('host')) return invalidRequest([{ in: 'header', name: 'host', code: 'no_host' }]);
    return null;
}

/** The credential a request presents: a bearer of an edge credential's form and its digest, or the 401 that ends the request. */
export type Presented = { readonly ok: true; readonly bearer: string; readonly digest: string } | { readonly ok: false; readonly answer: EdgeAnswer };

/**
 * The SHA-256 of a text in UTF-8, in lowercase hex: a bearer's digest as the core derives it, the whole bearer as presented, its prefix
 * included (services/core/src/bearer/bearerSecret.ts, bearerSecretHash; tools/edge/ holds the two to one vector), and a key's as the core
 * digests the header's (services/core/src/http/ingestOperation.ts).
 */
export const sha256Hex = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * The bearer a request presents, held to an edge credential's form -- its prefix and its grammar, never whether it is live or of the
 * route's audience, which the core says --, or its 401: `challenge` the WWW-Authenticate a 401 of the route's carries.
 */
export function presentedCredential(headers: IncomingHttpHeaders, challenge: string): Presented {
    const unauthorized = (code: 'unauthorized' | 'bound_credential_requires_request_proof'): Presented => ({ ok: false, answer: problem(code, {}, { 'www-authenticate': challenge }) });
    const field = headers.authorization;
    const bearer = typeof field === 'string' ? BEARER_AUTHORIZATION.exec(field)?.[1] : undefined;
    if (bearer === undefined) return unauthorized('unauthorized');
    if (bearer.startsWith(BEARER_PREFIXES.session) || bearer.startsWith(BEARER_PREFIXES.apiKey)) return unauthorized('bound_credential_requires_request_proof');
    if (!bearer.startsWith(BEARER_PREFIXES.edge) || !BEARER_SECRET.test(bearer.slice(BEARER_PREFIXES.edge.length))) return unauthorized('unauthorized');
    return { ok: true, bearer, digest: sha256Hex(bearer) };
}

/**
 * Whether a request names an end user, GB-End-User of any value, empty or sent twice: an end user is an API key's app's, and an edge
 * credential is a person's, never a key, so the edge refuses the header before any call, as the core refuses it beside any credential
 * that is no key (end_user_of_a_key).
 */
export const namesEndUser = (headers: IncomingHttpHeaders): boolean => headers['gb-end-user'] !== undefined;

/** A body's media, from its Content-Type alone: JSON in UTF-8, or the 415. */
export function refusedMedia(contentType: string | undefined): EdgeAnswer | null {
    if (contentType === undefined) return problem('unsupported_media_type');
    const [type, ...parameters] = contentType.split(';').map((part) => part.trim().toLowerCase());
    const json = type === 'application/json' && parameters.every((parameter) => !parameter.startsWith('charset=') || parameter === 'charset=utf-8');
    return json ? null : problem('unsupported_media_type');
}

/** The operation's key the request names, in the channel's grammar, its quotes off as the core reads it, or the 400. */
export function idempotencyKeyOf(headers: IncomingHttpHeaders): { readonly ok: true; readonly key: string } | { readonly ok: false; readonly answer: EdgeAnswer } {
    const value = headers['idempotency-key'];
    if (value === undefined || value === '') return { ok: false, answer: problem('idempotency_key_required') };
    const match = typeof value === 'string' ? IDEMPOTENCY_KEY.exec(value) : null;
    return match === null ? { ok: false, answer: problem('malformed_idempotency_key') } : { ok: true, key: (match[1] ?? match[2]) as string };
}

/** A body's first member its operation does not take, by its place among the body's members alone, never its name; null where none is. */
function strangerOf(body: Readonly<Record<string, unknown>>, takes: (member: string) => boolean): EdgeIssue | null {
    const position = Object.keys(body).findIndex((member) => !takes(member));
    return position === -1 ? null : { path: '', code: 'unrecognized_keys', position, message: unknownMember(position) };
}

const EDGE_MEMBERS: ReadonlySet<string> = new Set(['memoryId', 'content', 'provenance', 'publishToSpace', 'speaker', 'source', 'zone', 'replaces', 'consent']);

/** The forms of an ingest's own members an issue names: its publication, its writing, its memory id, its provenance and its content. */
const PUBLICATION_FORM = 'true, published to its Space for its members to read; false or none, its writer\'s alone';
const SPEAKER_FORM = `One of ${SPEAKERS.join(', ')}`;
const MEMORY_ID_FORM = '32 lowercase hex';
const PROVENANCE_FORM = 'A document\'s page alone, each member a string as the PDF client writes it: sourceDoc, pageNumber, docType, pages, version, closes';
const CONTENT_FORM = 'A string, empty only on a document\'s page, whose provenance names its sourceDoc and pageNumber';
const REPLACES_FORM = `A memory's write alone, no provenance: {document: doc_ and 32 lowercase hex, because: ${REPLACES_BECAUSE.join(' or ')}, version: a whole number from 1, if you name the one you read}`;

/** Why an ingest's payload was refused, where its publication or its writing is why, by its place with the form it takes; else the payload whole. */
function ingestIssue(rest: Readonly<Record<string, unknown>>): EdgeIssue {
    if (rest.publishToSpace !== undefined && typeof rest.publishToSpace !== 'boolean') return { path: '/publishToSpace', code: 'payload_invalid', message: PUBLICATION_FORM };
    if (rest.speaker !== undefined && !(SPEAKERS as readonly unknown[]).includes(rest.speaker)) return { path: '/speaker', code: 'payload_invalid', message: SPEAKER_FORM };
    if (rest.source !== undefined && !isSource(rest.source)) return { path: '/source', code: 'payload_invalid', message: SOURCE_FORM };
    if (typeof rest.memoryId !== 'string' || !MEMORY_ID.test(rest.memoryId)) return { path: '/memoryId', code: 'payload_invalid', message: MEMORY_ID_FORM };
    if (rest.provenance !== undefined && !provenanceTravels(rest.provenance)) return { path: '/provenance', code: 'payload_invalid', message: PROVENANCE_FORM };
    if (rest.replaces !== undefined && (!isReplaces(rest.replaces) || rest.provenance !== undefined)) return { path: '/replaces', code: 'payload_invalid', message: REPLACES_FORM };
    const page = namesPage(rest.provenance as Readonly<Record<string, unknown>> | undefined);
    if (typeof rest.content !== 'string' || (rest.content === '' && !page)) return { path: '/content', code: 'payload_invalid', message: CONTENT_FORM };
    return { path: '', code: 'payload_invalid' };
}

/** The edge's ingest body read: its payload, the envelope's rules but the consent, which is the edge's; or the 400. */
export function readEdgeIngest(value: unknown): { readonly ok: true; readonly payload: IngestPayload } | { readonly ok: false; readonly answer: EdgeAnswer } {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false, answer: invalidRequest([{ path: '', code: 'invalid_type' }]) };
    const body = value as Readonly<Record<string, unknown>>;
    const stranger = strangerOf(body, (member) => EDGE_MEMBERS.has(member));
    if (stranger !== null) return { ok: false, answer: invalidRequest([stranger]) };
    const { consent, ...rest } = body;
    // None is masked: at the edge no SDK writes one. { mode: masked } is; anything else is the edge's 400.
    const masked = consent === undefined || (consent !== null && typeof consent === 'object' && !Array.isArray(consent)
        && Object.keys(consent).length === 1 && (consent as { readonly mode?: unknown }).mode === 'masked');
    if (!masked) return { ok: false, answer: invalidRequest([{ path: '/consent', code: 'consent_invalid' }]) };
    try {
        return { ok: true, payload: readIngestPayload(Buffer.from(JSON.stringify(rest), 'utf8')) };
    } catch (error) {
        if (error instanceof MaskerRefused && (error.code === 'memory_id_reserved' || error.code === 'zone_invalid')) return { ok: false, answer: problem(error.code) };
        if (error instanceof MaskerRefused) return { ok: false, answer: invalidRequest([ingestIssue(rest)]) };
        throw error;
    }
}

const SEARCH_MEMBERS: ReadonlySet<string> = new Set(['question', 'spaces', 'want', 'limit', 'fields', 'writers', 'source', 'clear', 'consent']);

/** A Space's form as an issue says it, and the list's. */
const SPACE_FORM = "A Space's id, space_ and 24 lowercase hex, as the server mints it";
const SPACES_FORM = `A list of 1 to ${SEARCH_MOST_SPACES} Spaces' ids, each once, each space_ and 24 lowercase hex, as the server mints it`;
/** A writer's form, the list's and the source's, as an issue says them. */
const WRITER_FORM = "mine, for your own rows, or an app's id, app_ and 24 lowercase hex";
const WRITERS_FORM = `A list of 1 to ${WRITERS_MOST} writers, each once, each ${WRITER_FORM}`;
const SOURCE_FORM = `One of ${SOURCES.join(', ')}`;

/** Why a list of names was refused, by its place: the list, or its first name off `form`; none where the list holds. */
function listIssue(path: string, list: unknown, most: number, form: RegExp, forms: { readonly list: string; readonly one: string }): EdgeIssue | null {
    if (!Array.isArray(list) || list.length < 1 || list.length > most) return { path, code: 'payload_invalid', message: forms.list };
    const off = list.findIndex((name) => typeof name !== 'string' || !form.test(name));
    if (off >= 0) return { path: `${path}/${off}`, code: 'payload_invalid', message: forms.one };
    return new Set(list).size === list.length ? null : { path, code: 'payload_invalid', message: forms.list };
}

/**
 * Why a search's payload was refused, read once the reader refused it: its Spaces, its writers or its source, each by its place with the
 * form it takes and never its text; the payload whole where none of them is why.
 */
function payloadIssue(rest: Readonly<Record<string, unknown>>): EdgeIssue {
    return listIssue('/spaces', rest.spaces, SEARCH_MOST_SPACES, MINTED_SPACE_ID, { list: SPACES_FORM, one: SPACE_FORM })
        ?? (rest.writers === undefined ? null : listIssue('/writers', rest.writers, WRITERS_MOST, WRITER, { list: WRITERS_FORM, one: WRITER_FORM }))
        ?? (rest.source === undefined || isSource(rest.source) ? null : { path: '/source', code: 'payload_invalid', message: SOURCE_FORM })
        ?? { path: '', code: 'payload_invalid' };
}

/** A read's consent, a search's or a list's: none masked, { mode: masked } or { mode: clear }; anything else none of them. */
function consentOf(consent: unknown): 'masked' | 'clear' | null {
    const one = consent !== null && typeof consent === 'object' && !Array.isArray(consent) && Object.keys(consent).length === 1;
    const mode = consent === undefined ? 'masked' : one ? (consent as { readonly mode?: unknown }).mode : undefined;
    return mode === 'masked' || mode === 'clear' ? mode : null;
}

/** The edge's search body read: its consent, masked or clear, and the question's payload by the envelope's reader; or the 400. */
export function readEdgeSearch(value: unknown): { readonly ok: true; readonly consent: 'masked' | 'clear'; readonly payload: QuestionPayload } | { readonly ok: false; readonly answer: EdgeAnswer } {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false, answer: invalidRequest([{ path: '', code: 'invalid_type' }]) };
    const body = value as Readonly<Record<string, unknown>>;
    const stranger = strangerOf(body, (member) => SEARCH_MEMBERS.has(member));
    if (stranger !== null) return { ok: false, answer: invalidRequest([stranger]) };
    const { consent, ...rest } = body;
    const mode = consentOf(consent);
    if (mode === null) return { ok: false, answer: invalidRequest([{ path: '/consent', code: 'consent_invalid' }]) };
    try {
        return { ok: true, consent: mode, payload: readQuestionPayload(Buffer.from(JSON.stringify(rest), 'utf8'), 'edge') };
    } catch (error) {
        if (error instanceof MaskerRefused && error.code === 'fields_invalid') return { ok: false, answer: invalidRequest([{ path: '/fields', code: 'payload_invalid' }]) };
        if (error instanceof MaskerRefused && error.code === 'clear_invalid') return { ok: false, answer: markRefused(error.code) };
        if (error instanceof MaskerRefused) return { ok: false, answer: invalidRequest([payloadIssue(rest)]) };
        throw error;
    }
}

/** The form a list's pairs take, as an issue says it. */
const PAIRS_FORM = `A whole number of 0 to ${LIST_PAIRS_MOST}, the pairs the judge is unsure of the rendering holds, read asked in clear alone`;

/** The edge's list body read: its consent, masked or clear, and how many pairs, none where it names none; any other member the 400. */
export function readEdgeIdentityList(value: unknown):
    { readonly ok: true; readonly consent: 'masked' | 'clear'; readonly pairs: number } | { readonly ok: false; readonly answer: EdgeAnswer } {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false, answer: invalidRequest([{ path: '', code: 'invalid_type' }]) };
    const body = value as Readonly<Record<string, unknown>>;
    const stranger = strangerOf(body, (member) => member === 'consent' || member === 'pairs');
    if (stranger !== null) return { ok: false, answer: invalidRequest([stranger]) };
    const mode = consentOf(body.consent);
    if (mode === null) return { ok: false, answer: invalidRequest([{ path: '/consent', code: 'consent_invalid' }]) };
    const { pairs = 0 } = body;
    if (!Number.isSafeInteger(pairs) || (pairs as number) < 0 || (pairs as number) > LIST_PAIRS_MOST) {
        return { ok: false, answer: invalidRequest([{ path: '/pairs', code: 'payload_invalid', message: PAIRS_FORM }]) };
    }
    return { ok: true, consent: mode, pairs: pairs as number };
}

/** A page's size as a query writes it, the core's boundary's grammar of an integer: its digits, no sign and no leading zero. */
const PAGE_SIZE = /^[1-9][0-9]*$/;

/**
 * A list's page off its query: its size, 1 to PAGE_MOST, and its cursor, PAGE_CURSOR_MOST characters at most and one a list of identities
 * writes (IDENTITY_CURSOR), each none where the query names none; or the 400 naming the parameter, never its text.
 */
export function pageOf(query: URLSearchParams): { readonly ok: true; readonly limit: number | null; readonly cursor: string | null } | { readonly ok: false; readonly answer: EdgeAnswer } {
    const limit = query.get('limit');
    if (limit !== null && !(PAGE_SIZE.test(limit) && Number(limit) <= PAGE_MOST)) return { ok: false, answer: invalidRequest([{ in: 'query', name: 'limit', code: 'malformed_parameter' }]) };
    const cursor = query.get('cursor');
    if (cursor !== null && [...cursor].length > PAGE_CURSOR_MOST) return { ok: false, answer: invalidRequest([{ in: 'query', name: 'cursor', code: 'malformed_parameter' }]) };
    if (cursor !== null && !IDENTITY_CURSOR.test(cursor)) return { ok: false, answer: invalidRequest([{ in: 'query', name: 'cursor', code: 'invalid_cursor' }]) };
    return { ok: true, limit: limit === null ? null : Number(limit), cursor };
}
