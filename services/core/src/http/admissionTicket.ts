// The admission's ticket: what the core gives the masker at an edge's admission, and what the call after it verifies in its place, so
// that the call takes no second verification of the credential and the masker, which verifies none, names no subject of its own: the
// subject is the core's, under the core's MAC, checked before a byte of the payload is parsed. An ingest's carries the project's
// incarnation, the erasure mark its page's held job names and the logout clock the enqueue compares with the subject's logout epoch
// (services/core/src/repositories/logoutEpoch.ts); a search's carries the Spaces the read gate admitted, the one read its search runs,
// and the registry's generation the admission read, the one every statement and masking of that search reads. Its life,
// TICKET_LIFETIME_SECONDS (server.ts); its refusals, ingestRoute.test.ts and edgeSearchRoutes.test.ts; its key never named with the
// masker's secret prefix, tools/custody/coreHoldsNoKey.test.ts.

import { Buffer } from 'node:buffer';
import { createHmac, createSecretKey, hkdfSync, timingSafeEqual, type KeyObject } from 'node:crypto';
import { DOCUMENT_ID, EDGE_AUDIENCES, SHA256_HEX, isCopies, isMaskingProfile, type EdgeAudience, type MaskingProfile } from '../../../../packages/masker-wire/src/index.ts';

/** The ticket's form, its first segment. */
export const TICKET_FORM = 'gbtk1';
/** What the MAC covers before the payload: the form's name, so that no other MAC of the key is a ticket's. */
const MAC_DOMAIN = 'gbtk/1';
/** The key's length at the least. */
export const TICKET_KEY_BYTES = 32;

/** What an ingest's ticket says: the admission's subject, credential and scope, and its end. */
export type AdmissionTicket = {
    readonly v: 1;
    readonly sub: string;
    readonly cred: string;
    readonly aud: EdgeAudience;
    readonly ws: string;
    readonly inc: string;
    readonly sp: string;
    readonly op: 'ingest';
    readonly idk: string;
    readonly exp: number;
    /** The logout clock as the admission read it: an ingest admitted before a kill of its subject is enqueued by no ticket of before it. */
    readonly lo: number;
    /** The project's erasure mark as the admission read it, before the masking: what the page's held job names. */
    readonly em: number;
    /** The registry's published generation the admission read with the vetoes the page is masked with: what the page's held job names too. */
    readonly rg: number;
    /** The receipt's ticket the admission took before the masking, what orders the write (maskedIngest.ts); 0 where it named its key's job, which no enqueue takes. */
    readonly rt: number;
    /** The MCP host that writes for its person, its digest keyed by the project (hostDigestOf), which its job and its version keep; none at the REST edge. */
    readonly hc: string | null;
    /** Whether its subject held the project's mandate on the facts the admission read (administersProject): what its job and its version keep. */
    readonly ad: boolean;
    /** The memory the admission named as replaced, its document, whose Space it read its subject's candidate of; none for a write that names none. */
    readonly rd: string | null;
    /** That memory's Space, where the request gate admitted it: the one Space its enqueue reads the memory in; none where it did not. */
    readonly rs: string | null;
    /** The tags the edge read the payload holds, each once (packages/masker-wire, copies.ts): what its enqueue admits a copy's mark of; none, null. */
    readonly cp: readonly string[] | null;
};

/** What a search's ticket says: the admission's subject and credential, the project and its incarnation, the Spaces its gate admitted, its end. */
export type SearchTicket = {
    readonly v: 1;
    readonly sub: string;
    readonly cred: string;
    readonly aud: EdgeAudience;
    readonly ws: string;
    readonly inc: string;
    readonly sps: readonly string[];
    readonly op: 'search';
    readonly exp: number;
    /** The registry's published generation the admission read: what the search's statements expand by and its maskings name. */
    readonly rg: number;
    /** The project's masking profile the admission read beside it: what the question's masking ran under and its answer's run under. */
    readonly pf: MaskingProfile;
    /** The credential's client, an MCP host's, whose apps' levels a search in clear reads again; none at the REST edge. */
    readonly cl: string | null;
};

/** The core's key of the tickets, as the composition holds it: a secret key object, never its bytes in a value a line could print. */
export type TicketKey = KeyObject;

/** The key from its bytes, or the composition refused: absent, or shorter than TICKET_KEY_BYTES. */
export function ticketKeyOf(bytes: Uint8Array | undefined): TicketKey {
    if (!(bytes instanceof Uint8Array) || bytes.length < TICKET_KEY_BYTES) throw new TypeError(`the admission ticket's key is ${TICKET_KEY_BYTES} bytes at least, and the composition has none of them`);
    return createSecretKey(Buffer.from(bytes));
}

/** The derivation's label of the hosts' digests' root, so that no ticket's MAC, no state's cookie and no host's digest share a key. */
const HOST_DIGEST_LABEL = 'gb/1/host-digest';

/** The root the projects' keys of the hosts' digests derive from, as the composition holds it: a secret key object, never its bytes. */
export type HostDigestRoot = KeyObject;

/** The hosts' digests' root, derived from the tickets' key by HKDF-SHA256 once, when the edge's routes are made. */
export function hostDigestRootOf(ticketKey: TicketKey): HostDigestRoot {
    return createSecretKey(Buffer.from(hkdfSync('sha256', ticketKey, Buffer.alloc(0), HOST_DIGEST_LABEL, 32)));
}

/**
 * An MCP host as a write keeps it, whole, in lowercase hex: the HMAC-SHA256 of its OAuth client's id under its project's key, the root's
 * HMAC of the project's id; never the id, which may be an address, nor its length. One client is two hosts in two projects, and whoever
 * holds no key matches no client of a list to a row, which shows six of its digits (search/written.ts).
 */
export function hostDigestOf(root: HostDigestRoot, projectId: string, clientId: string): string {
    const projectKey = createHmac('sha256', root).update(projectId, 'utf8').digest();
    return createHmac('sha256', projectKey).update(clientId, 'utf8').digest('hex');
}

const MEMBERS = ['ad', 'aud', 'cp', 'cred', 'em', 'exp', 'hc', 'idk', 'inc', 'lo', 'op', 'rd', 'rg', 'rs', 'rt', 'sp', 'sub', 'v', 'ws'] as const;
const SEARCH_MEMBERS = ['aud', 'cl', 'cred', 'exp', 'inc', 'op', 'pf', 'rg', 'sps', 'sub', 'v', 'ws'] as const;

/** The claims in canonical JSON: their members in their order by name, no space. */
const canonicalOf = (ticket: AdmissionTicket | SearchTicket): string => {
    const claims = ticket as Readonly<Record<string, unknown>>;
    return `{${(ticket.op === 'search' ? SEARCH_MEMBERS : MEMBERS).map((name) => `${JSON.stringify(name)}:${JSON.stringify(claims[name])}`).join(',')}}`;
};

const macOf = (key: TicketKey, payload: string): Buffer => createHmac('sha256', key).update(MAC_DOMAIN, 'utf8').update(payload, 'utf8').digest();

/** A ticket for these claims, under `key`. */
export function mintTicket(key: TicketKey, ticket: AdmissionTicket | SearchTicket): string {
    const payload = Buffer.from(canonicalOf(ticket), 'utf8').toString('base64url');
    return `${TICKET_FORM}.${payload}.${macOf(key, payload).toString('base64url')}`;
}

/** Why a ticket is no admission's: not the core's MAC, or of no claims' shape under it -- forged; or past its end. */
export type TicketRefusal = 'ticket_forged' | 'ticket_expired';

const B64URL = /^[A-Za-z0-9_-]+$/;
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/** The claims under the core's MAC: the form, then the MAC, then an object of JSON; null where any is not the core's. */
function claimsOf(key: TicketKey, text: string): Readonly<Record<string, unknown>> | null {
    const parts = text.split('.');
    if (parts.length !== 3 || parts[0] !== TICKET_FORM || !B64URL.test(parts[1] as string) || !B64URL.test(parts[2] as string)) return null;
    const [, payload, mac] = parts as [string, string, string];
    const given = Buffer.from(mac, 'base64url');
    const want = macOf(key, payload);
    if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
    let claims: unknown;
    try {
        claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
        return null;
    }
    return claims !== null && typeof claims === 'object' && !Array.isArray(claims) ? claims as Readonly<Record<string, unknown>> : null;
}

/** The claims of an ingest's ticket of the core's MAC, at `nowMs`: the MAC first, then the claims' shape, then the end. */
export function verifyTicket(key: TicketKey, text: string, nowMs: number): { readonly ok: true; readonly ticket: AdmissionTicket } | { readonly ok: false; readonly reason: TicketRefusal } {
    const claims = claimsOf(key, text);
    if (claims === null) return { ok: false, reason: 'ticket_forged' };
    const shaped = Object.keys(claims).sort().join() === MEMBERS.join()
        && claims.v === 1 && isText(claims.sub) && isText(claims.cred) && (EDGE_AUDIENCES as readonly unknown[]).includes(claims.aud) && isText(claims.ws)
        && isText(claims.inc) && isText(claims.sp) && claims.op === 'ingest' && typeof claims.idk === 'string' && SHA256_HEX.test(claims.idk)
        && Number.isSafeInteger(claims.exp) && Number.isSafeInteger(claims.lo) && (claims.lo as number) >= 0 && Number.isSafeInteger(claims.em) && (claims.em as number) >= 0
        && Number.isSafeInteger(claims.rg) && (claims.rg as number) >= 0 && Number.isSafeInteger(claims.rt) && (claims.rt as number) >= 1
        && (claims.hc === null || (typeof claims.hc === 'string' && SHA256_HEX.test(claims.hc))) && typeof claims.ad === 'boolean'
        && (claims.rd === null || (typeof claims.rd === 'string' && DOCUMENT_ID.test(claims.rd))) && (claims.rs === null || (isText(claims.rs) && claims.rd !== null))
        && (claims.cp === null || isCopies(claims.cp));
    if (!shaped) return { ok: false, reason: 'ticket_forged' };
    const ticket = claims as unknown as AdmissionTicket;
    if (nowMs >= ticket.exp * 1000) return { ok: false, reason: 'ticket_expired' };
    return { ok: true, ticket };
}

/** Whether a ticket names this write: its project, its Space and its operation the ticket's; the operation's key is the ticket's own digest. */
export function ticketNames(ticket: AdmissionTicket, scope: { readonly projectId: string; readonly spaceId: string }): boolean {
    return ticket.ws === scope.projectId && ticket.sp === scope.spaceId && ticket.op === 'ingest';
}

/** Whether a ticket is this request's: it names the write, and its key's digest is the ticket's. */
export function ticketHolds(ticket: AdmissionTicket, request: { readonly projectId: string; readonly spaceId: string; readonly idempotencyKeyDigest: string }): boolean {
    return ticketNames(ticket, request) && ticket.idk === request.idempotencyKeyDigest;
}

/**
 * The claims of a search's ticket of the core's MAC, at `nowMs`: the MAC first, then its kind -- an ingest's ticket admits a write, never
 * a read, and is another request's --, then the claims' shape, then the end.
 */
export function verifySearchTicket(key: TicketKey, text: string, nowMs: number): { readonly ok: true; readonly ticket: SearchTicket } | { readonly ok: false; readonly reason: TicketRefusal | 'ticket_scope' } {
    const claims = claimsOf(key, text);
    if (claims === null) return { ok: false, reason: 'ticket_forged' };
    if (claims.op !== 'search') return { ok: false, reason: 'ticket_scope' };
    const { sps } = claims;
    const shaped = Object.keys(claims).sort().join() === SEARCH_MEMBERS.join()
        && claims.v === 1 && isText(claims.sub) && isText(claims.cred) && (EDGE_AUDIENCES as readonly unknown[]).includes(claims.aud) && isText(claims.ws)
        && isText(claims.inc) && Array.isArray(sps) && sps.length >= 1 && sps.every(isText) && new Set(sps).size === sps.length && Number.isSafeInteger(claims.exp)
        && Number.isSafeInteger(claims.rg) && (claims.rg as number) >= 0 && isMaskingProfile(claims.pf) && (claims.cl === null || isText(claims.cl));
    if (!shaped) return { ok: false, reason: 'ticket_forged' };
    const ticket = claims as unknown as SearchTicket;
    if (nowMs >= ticket.exp * 1000) return { ok: false, reason: 'ticket_expired' };
    return { ok: true, ticket };
}

/** Whether a search's ticket is this request's: its project, and its Spaces in their order, the ticket's. */
export function searchTicketHolds(ticket: SearchTicket, request: { readonly projectId: string; readonly spaceIds: readonly string[] }): boolean {
    return ticket.ws === request.projectId && ticket.sps.length === request.spaceIds.length && ticket.sps.every((spaceId, at) => spaceId === request.spaceIds[at]);
}
