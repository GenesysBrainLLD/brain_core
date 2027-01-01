// What the edge reads of a request before the core is asked, each from the request alone: the fields a request may send once, two Host or
// two Authorization fields 400, and an HTTP/1.1 request with no Host; the credential's form, an edge credential's alone -- none or of no
// edge credential's form 401, a session's or a key's 401 bound_credential_requires_request_proof by its prefix, before a byte of the body
// is read and before any call --, its bearer's SHA-256 the one thing the core is handed of it, whether it is live the core's to say;
// whether it names an end user, which an API key alone does and no edge credential; the body's media, JSON in UTF-8 alone,
// application/jose 415 before the body; the operation's key in the channel's grammar (packages/masker-wire, IDEMPOTENCY_KEY), its quotes
// off as the core reads it. The ingest's body and the search's: the consent split off -- none masked, { mode: masked } masked, the
// search's { mode: clear } too, anything else 400 consent_invalid --, then the payload read by the envelope's own reader, its rules and the
// place it refuses one at the same (envelope/payload.ts), before any call. A list's: its consent, as the search's, and its pairs; its page's
// size and cursor off its query.

import { createHash } from 'node:crypto';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
import {
    BEARER_AUTHORIZATION, BEARER_PREFIXES, BEARER_SECRET, IDEMPOTENCY_KEY, IDENTITY_CURSOR, LIST_PAIRS_MOST, PAGE_CURSOR_MOST, PAGE_MOST, placesOf, type PayloadRefusal,
} from '../../../../packages/masker-wire/src/index.ts';
import { payloadIssue, placeLogged, type PayloadName } from '../../../../packages/surface/src/payloadForms.ts';
import { unknownMember } from '../../../../packages/surface/src/jsonSchema.ts';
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

/** The 400 of a payload refused at a place, said in the table's words (packages/surface/src/payloadForms.ts), the sealed door's own. */
const offForm = (of: PayloadName, places: readonly PayloadRefusal[]): EdgeAnswer =>
    ({ ...invalidRequest(places.flatMap((place) => payloadIssue(of, place) ?? [])), ...(places[0] === undefined ? {} : { place: placeLogged(places[0]) }) });

/** What the envelope's reader refused of a payload, as the edge answers it: a code of its own, a mark's, or its place; a throw of anything else thrown on. */
function payloadRefused(of: PayloadName, error: unknown): EdgeAnswer {
    if (!(error instanceof MaskerRefused)) throw error;
    if (error.code === 'memory_id_reserved' || error.code === 'zone_invalid') return problem(error.code);
    if (error.code === 'clear_invalid') return markRefused(error.code);
    // A search's fields keep the code the edge has always said of them.
    return offForm(of, (placesOf(error.code, error.issues) ?? []).map((place) => (place.code === 'fields_invalid' ? { ...place, code: 'payload_invalid' } : place)));
}

/** A consent the operation does not take, by its place. */
const CONSENT_OFF: readonly PayloadRefusal[] = [{ path: '/consent', code: 'consent_invalid' }];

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
    if (!masked) return { ok: false, answer: offForm('ingest', CONSENT_OFF) };
    try {
        return { ok: true, payload: readIngestPayload(Buffer.from(JSON.stringify(rest), 'utf8')) };
    } catch (error) {
        return { ok: false, answer: payloadRefused('ingest', error) };
    }
}

const SEARCH_MEMBERS: ReadonlySet<string> = new Set(['question', 'spaces', 'want', 'limit', 'fields', 'writers', 'source', 'clear', 'consent']);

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
    if (mode === null) return { ok: false, answer: offForm('search', CONSENT_OFF) };
    try {
        return { ok: true, consent: mode, payload: readQuestionPayload(Buffer.from(JSON.stringify(rest), 'utf8'), 'edge') };
    } catch (error) {
        return { ok: false, answer: payloadRefused('search', error) };
    }
}

/** The edge's list body read: its consent, masked or clear, and how many pairs, none where it names none; any other member the 400. */
export function readEdgeIdentityList(value: unknown):
    { readonly ok: true; readonly consent: 'masked' | 'clear'; readonly pairs: number } | { readonly ok: false; readonly answer: EdgeAnswer } {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false, answer: invalidRequest([{ path: '', code: 'invalid_type' }]) };
    const body = value as Readonly<Record<string, unknown>>;
    const stranger = strangerOf(body, (member) => member === 'consent' || member === 'pairs');
    if (stranger !== null) return { ok: false, answer: invalidRequest([stranger]) };
    const mode = consentOf(body.consent);
    if (mode === null) return { ok: false, answer: offForm('identities', CONSENT_OFF) };
    const { pairs = 0 } = body;
    if (!Number.isSafeInteger(pairs) || (pairs as number) < 0 || (pairs as number) > LIST_PAIRS_MOST) {
        return { ok: false, answer: offForm('identities', [{ path: '/pairs', code: 'payload_invalid' }]) };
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
