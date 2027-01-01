// The TypeScript SDK's client: every operation the core serves, called from the generated table
// (generated.ts), none written by hand. One call, driven by what the declaration says of the operation: its path, its query and
// effect headers, its credential and the session's use it wants, its proof, its body -- JSON, or sealed for the masker -- and the
// keys its body binds; its answers held to the types, the required members and the forms their schemas declare, and handed back as they
// came, whatever a later release's hold beside (READ_SCHEMAS), a secret in a Secret. What the client adds to an operation is this alone:
// the masker's certificates verified with the anchor before anything is sealed; a retry, on a retryable answer or a transport's failure,
// of a request safe, keyed -- one Idempotency-Key for every try -- or a write declared repeatable; the clock a request signs at
// corrected once by a stale answer's Date; a sealed request sealed again on `reseal`, and after the certificates are read again on
// `refresh_certificates`; a reply key the call mints, its public half under the request's proof, its private half never leaving the call
// (gbcrep/1); and the client's name and release in each request's User-Agent, outside every proof (userAgent.ts). Every other request is
// the operation's own; what the client cannot send it refuses before any request. The bytes go to the endpoint, the origin every proof
// names, or to the loopback address `connect` names.

import {
    DocumentStopped, PageAttemptsSpent, PageUnsendable, envelopeProof, exchangeProof, generateReplyKey, ingestDocument, keyProof, newDocumentId, newMemoryId, openReply,
    originProblem, requestProof, rotationProofs, sealEnvelope,
    type DocumentAnswer, type DocumentIngested, type DocumentPage, type DocumentVersion, type EnvelopeRequest, type IngressKey, type KeyHeld, type PageIngested, type PublicKeyJwk, type ReplyRefusal,
} from '../../client/src/index.ts';
import {
    AnchorRefused, ReplyKeyDirectory, SharedRereads, acceptRevocation, compileAnchor, memoryAnchorState, parseCertificate, unraisedState, verifyCertificate, withinDepth,
    type AnchorSpec, type AnchorState, type AnchorStateSnapshot, type CertificateDocument, type CompiledAnchor, type Env, type VerifiedKey,
} from '../../client/src/anchor.ts';
import { rendered } from '../../client/src/rendering.ts';
import { CLIENT_MEMORY_ID, COPIES_MOST, DOCUMENT_VERSION, MAX_CONTENT_UNITS, PDF_DOCUMENT_ID, REPLACES_HEADER, copiedTags, inPageList, inside, parsePageList, payloadTexts, selectorOf } from '../../masker-wire/src/index.ts';
import { CONVERSATION_HEADERS, CONVERSATION_OPTIONS, conversationMemberHolds, type ConversationMember } from '../../seal/src/conversation.ts';
import { ANSWER_MOST_DEPTH, CLEAR_NAME_BYTES, CLEAR_WIDTH, IDEMPOTENCY_KEY, MINTED_SPACE_ID } from '../../seal/src/formats.ts';
import { ACTIONS, NOTHING_WRITTEN } from '../../surface/src/actions.ts';
import { atPlace, faultIn, resolverOf, validate, type Json } from '../../surface/src/jsonSchema.ts';
import { markIssue, payloadIssue, payloadPlace, type PayloadName } from '../../surface/src/payloadForms.ts';
import { USER_AGENT, userAgentOf } from '../../surface/src/userAgent.ts';
import { GenesysBrainError, refusedHere, saidInstead, type DocumentPageAdmitted, type DocumentStop, type GenesysBrainErrorInit, type ProblemAction, type RefusalCode, type WriteSent } from './errors.ts';
import { CLIENT_STEPS, OPERATIONS, READ_SCHEMAS, RELEASE, SCHEMAS, type Certificates, type Inputs, type OperationId, type OperationMethodsOf, type Outputs } from './generated.ts';
import { Secret, knowSecret } from './secret.ts';
import type { ClientInput, ClientOperation, ClientResponse } from './table.ts';

/** A credential the client calls with: a bound session's bearer or an API key's, and the client's key it is bound to. */
export type Credential = {
    readonly kind: 'session' | 'apiKey';
    readonly bearer: Secret | string;
    readonly clientKey: KeyHeld;
    /** A session's use, when the caller knows it (the exchange's answer says it): an operation of the other use is refused here. */
    readonly use?: 'data' | 'admin';
};

/**
 * Where the anchor's hot state is kept between clients: the CLI's in a file, a process's in memory. A save never lowers a floor the store
 * holds nor forgets a revocation: the client reads the store before it verifies, a floor another client saved since among it, and saves
 * the merge of both (mergedAnchorState); a store two clients write at once merges in its save, atomically (apps/cli/src/profile.ts).
 */
export type AnchorStateStore = { load(): AnchorStateSnapshot | null; save(snapshot: AnchorStateSnapshot): void };

/**
 * The anchor's hot states merged: each slot's highest floor and every root any of them saw revoked, each snapshot first held to what a
 * state writes (memoryAnchorState: a TypeError otherwise), its slots and its roots sorted.
 */
export function mergedAnchorState(...snapshots: ReadonlyArray<AnchorStateSnapshot | null | undefined>): AnchorStateSnapshot {
    const floors = new Map<string, number>();
    const revoked = new Set<string>();
    for (const given of snapshots) {
        if (given === null || given === undefined) continue;
        const read = memoryAnchorState(given).snapshot();
        for (const [slot, floor] of Object.entries(read.minVer) as Array<[string, number]>) if (floor > (floors.get(slot) ?? -1)) floors.set(slot, floor);
        for (const root of read.revoked) revoked.add(root);
    }
    return { minVer: Object.fromEntries([...floors].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))), revoked: [...revoked].sort() };
}

/** `state` raised to `snapshot`: each of its floors, each of its revoked roots. */
function raised(state: AnchorState, snapshot: AnchorStateSnapshot): void {
    const read = mergedAnchorState(snapshot);
    for (const [slot, floor] of Object.entries(read.minVer) as Array<[Parameters<AnchorState['raiseMinVer']>[0], number]>) state.raiseMinVer(slot, floor);
    for (const root of read.revoked) state.markRevoked(root);
}

/**
 * Where the masker's certificates are kept between clients, the CLI's state folder: given what the anchor admits of what the core served
 * and of what it held, a key still valid kept where a core leaves it out; what it gives back verified again. One two processes keep at once
 * keeps what either saved that the other never read, as the CLI's file does, or the save of one drops a key the other kept.
 */
export type CertificateStore = { load(): Certificates | null; save(document: Certificates): void };

/** The title of an answer nested past what a client reads. */
const NESTED_TITLE = 'The core\'s answer is nested deeper than a client reads';

/** A JSON text of the core's nested past ANSWER_MOST_DEPTH, read as one that does not parse. */
class NestedPastBound extends Error {
    constructor() {
        super(`nested past ${ANSWER_MOST_DEPTH} lists and objects`);
        this.name = 'NestedPastBound';
    }
}

/**
 * A JSON text of the core's as a client reads one: at most ANSWER_MOST_DEPTH lists and objects deep, its own the first, held to it before it
 * is parsed (withinDepth), as the Python SDK reads the same text -- a member written twice counted where each is written; deeper, NestedPastBound.
 */
function answerJson(text: string): unknown {
    if (!withinDepth(text, ANSWER_MOST_DEPTH)) throw new NestedPastBound();
    return JSON.parse(text);
}

/** Whether a store gave back a document of texts: a list of certificates, and a list of revocations or none. */
function keptDocument(kept: unknown): kept is Certificates {
    if (kept === null || typeof kept !== 'object' || Array.isArray(kept)) return false;
    const { certificates, rootRevocations } = kept as { readonly certificates?: unknown; readonly rootRevocations?: unknown };
    const texts = (list: unknown): boolean => Array.isArray(list) && list.every((entry) => typeof entry === 'string');
    return texts(certificates) && (rootRevocations === undefined || texts(rootRevocations));
}

/**
 * The rereads the clients of this process share where none is handed them: one coordinator a transport, an origin and an address the
 * bytes go to, so that a run of forged heads across the clients of one core costs one fetch (docs/architecture/formats/anchor.md).
 */
const SHARED_REREADS = new WeakMap<object, Map<string, SharedRereads>>();

function sharedRereads(transport: object, endpoint: string, connect: string): SharedRereads {
    let places = SHARED_REREADS.get(transport);
    if (places === undefined) {
        places = new Map();
        SHARED_REREADS.set(transport, places);
    }
    const place = `${endpoint} ${connect}`;
    let rereads = places.get(place);
    if (rereads === undefined) {
        rereads = new SharedRereads();
        places.set(place, rereads);
    }
    return rereads;
}

export type ClientOptions = {
    /** The core's canonical origin, `https://host[:port]`: what the proofs name. */
    readonly endpoint: string;
    readonly credential?: Credential | null;
    /** The deployment's environment, which the masker's certificates must name: required to seal. */
    readonly environment?: Env;
    /** The installation's anchor (docs/architecture/formats/anchor.md): its roots, floors and revocations. Required to seal. */
    readonly anchor?: AnchorSpec;
    readonly anchorState?: AnchorStateStore;
    readonly certificates?: CertificateStore;
    /** The rereads of the certificates this client shares, each client taking what one read: its process's for its transport and origin unless given. */
    readonly rereads?: SharedRereads;
    /** The client's clock, in epoch milliseconds: Date.now unless given. */
    readonly now?: () => number;
    /** A loopback URL the bytes go to in place of the endpoint: `http://127.0.0.1:port`, `http://[::1]:port`, `http://localhost:port`. */
    readonly connect?: string;
    readonly fetch?: typeof globalThis.fetch;
    /** The wait before a retry: a timer unless given. */
    readonly sleep?: (ms: number) => Promise<void>;
    /** The most retries of one request after its first try: 3 unless given. */
    readonly retries?: number;
    /** The jitter's randomness, in [0, 1). */
    readonly random?: () => number;
};

/**
 * What one call may add: a credential of its own in place of the client's, a signal that aborts it, and a listener told the status
 * and the headers of the answer the call ends on -- a dry run's 200 or an issue's 201, a job's Retry-After.
 */
export type CallOptions = { readonly credential?: Credential | null; readonly signal?: AbortSignal; readonly answered?: (status: number, headers: Headers) => void };

/**
 * The option by which the CLI is told each page of a document as the core took it, before the next is sent: what it throws ends the document
 * there, and is the caller's own. Nothing that the package exports: a program reads each page's version in what ingestDocument gives back.
 */
export const PAGE_TAKEN: unique symbol = Symbol('page taken');

/** A document's call as the CLI makes it: a call's options, and who is told each page. */
export type DocumentCallOptions = CallOptions & { readonly [PAGE_TAKEN]?: (page: PageIngested) => void };

/** A request as the client sends it. */
type Prepared = { readonly method: string; readonly target: string; readonly headers: Readonly<Record<string, string>>; readonly body?: string };

/** An answer as the client reads it. */
type Answer = { readonly status: number; readonly headers: Headers; readonly text: string };

/** The longest wait a Retry-After is honoured for: a longer one ends the call, the refusal its caller's. */
const MAX_RETRY_AFTER_MS = 60_000;
/**
 * The backoff's bounds: retry n waits from half to the whole of a ceiling of 1 s doubled n - 1 times and
 * stopped at 10 s, the jitter placing it, so that no wait is below 0.5 s nor above 10 s.
 */
const BACKOFF_FIRST_MS = 500;
const BACKOFF_LAST_MS = 10_000;

/** What a refusal of an encrypted reply says, by its code: a code of the client's, after the answer, which the core made. */
const REPLY_TITLES: Readonly<Record<ReplyRefusal, string>> = Object.freeze({
    reply_malformed: 'The answer is not an encrypted reply of its profile\'s form',
    reply_alg_unsupported: 'The encrypted reply is of an algorithm or a profile the client does not open',
    reply_not_for_request: 'The encrypted reply is not for this request',
    reply_unauthentic: 'The encrypted reply does not open under the reply key',
    reply_not_for_result: 'The rendering beside the reply is not of the masked result it came with',
    reply_signing_key_unknown: 'The rendering is signed by no reply-signing key the anchor verifies',
    reply_signature_invalid: 'The rendering\'s signature does not hold under the masker\'s reply-signing key',
});

/** What a call's answer is opened with, where it is encrypted: the reply key the call minted, and the proof its request was sent with. */
type Opening = { readonly replyKey: KeyHeld; readonly proof: string };

const fatalUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** An answer's text as UTF-8's decoder reads it, one byte-order mark dropped as the Python SDK drops one: Response.text drops two. */
const answerUtf8 = new TextDecoder();

/** The refusals of a sealed request whose answer's Date corrects the clock, as client_proof_stale's does a request proof's. */
const SEALED_CLOCK_CODES: ReadonlySet<string> = new Set(['envelope_not_yet_valid', 'envelope_expired']);

/** A header value the client sends: visible ASCII, spaces within it alone, none around it, which a transport trims. */
const HEADER_VALUE = /^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/;

/** A bearer a header carries: visible ASCII and nothing else, no white space. */
const BEARER = /^[\x21-\x7e]+$/;

/** An error's code a failure is named by: a system call's, EACCES; a resolver's, ENOTFOUND; Node's own, ERR_FS_FILE_TOO_LARGE. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;

/** The code `error` carries where it is of the platform's form (ERROR_CODE), or null: never a text a library or a peer put in its place. */
export function platformCodeOf(error: unknown): string | null {
    const code = error !== null && typeof error === 'object' ? (error as { readonly code?: unknown }).code : undefined;
    return typeof code === 'string' && ERROR_CODE.test(code) ? code : null;
}

/** What each request names the SDK by: nothing of the system, the runtime nor the person. */
const SELF = userAgentOf('genesysbrain-typescript', RELEASE);

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost']);
const LOOPBACK_IPV4 = /^127\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$/;
/** A URL as connect takes one: its scheme, an authority, and what may follow, each read by connectProblem. */
const CONNECT_URL = /^(?<scheme>[A-Za-z][A-Za-z0-9+.-]*):\/\/(?<authority>[^/?#]*)(?<path>[^?#]*)(?<query>\?[^#]*)?(?<fragment>#.*)?$/s;

/** A loopback URL the client may connect to, or why not. */
export function connectProblem(connect: string): string | null {
    // Read as written, not through the URL parser: the parser normalizes first -- `127.1`, a `/.` path, an empty query or fragment,
    // which leave no trace in the URL it returns -- and the client would then send `${connect}${target}`, the target in a query. The
    // Python SDK reads the same rule the same way (connect_problem), and the clients' common vectors hold both to its verdicts.
    const match = CONNECT_URL.exec(connect);
    if (match === null || /[\s\\]/.test(connect)) return 'connect is a URL';
    const { scheme, authority, path, query, fragment } = match.groups as Record<string, string | undefined>;
    if (scheme!.toLowerCase() !== 'http' && scheme!.toLowerCase() !== 'https') return 'connect is http or https';
    if (authority!.includes('@')) return 'connect is an origin alone';
    let host: string;
    let rest: string;
    if (authority!.startsWith('[')) {
        const end = authority!.indexOf(']');
        if (end < 0) return 'connect is a URL';
        try {
            host = new URL(`http://${authority!.slice(0, end + 1)}/`).hostname;
        } catch {
            return 'connect is a URL';
        }
        rest = authority!.slice(end + 1);
    } else {
        const name = authority!.split(':')[0]!;
        host = name.toLowerCase();
        rest = authority!.slice(name.length);
    }
    const port = rest.slice(1);
    if (rest !== '' && (!rest.startsWith(':') || !/^[0-9]*$/.test(port) || (port !== '' && Number(port) > 65535))) return 'connect is a URL';
    if (!LOOPBACK_HOSTS.has(host) && !LOOPBACK_IPV4.test(host)) return 'connect names a loopback address alone';
    if (query !== undefined || fragment !== undefined || (path !== '' && path !== '/')) return 'connect is an origin alone';
    return null;
}

const SCHEMA_ROOT = { components: { schemas: SCHEMAS } } as unknown as Json;
const resolveSchema = resolverOf(SCHEMA_ROOT);
/** The same components as an answer and a refusal are read by, opened: never a request's, whose typing error is said. */
const resolveRead = resolverOf({ components: { schemas: READ_SCHEMAS } } as unknown as Json);

const reveal = (secret: Secret | string): string => (typeof secret === 'string' ? secret : secret.reveal());

/** The methods of the client, one an operation, each its call, each with its operation's help: its summary and its next step. */
export type OperationMethods = OperationMethodsOf<CallOptions>;

/** The operations whose answer is a page, `{ data, nextCursor }`. */
export type PagedOperationId = { [K in OperationId]: Outputs[K] extends { readonly data: readonly unknown[]; readonly nextCursor: string | null } ? K : never }[OperationId];
type ItemOf<K extends PagedOperationId> = Outputs[K] extends { readonly data: readonly (infer T)[] } ? T : never;

/** A walk's options (paginate): a call's, and `page`, told each page whole as its call answered it, an empty one among them. */
export type PageOptions<K extends PagedOperationId = PagedOperationId> = CallOptions & { readonly page?: (page: Outputs[K]) => void };

/** A document ingested page by page through the client (packages/client/src/document.ts): the caller's part of it. */
export type DocumentInput = {
    readonly projectId: string;
    readonly spaceId: string;
    readonly pages: ReadonlyArray<string | DocumentPage>;
    readonly sourceDoc?: string;
    readonly whole?: boolean;
    readonly version?: DocumentVersion | null;
    readonly closes?: string | null;
    /**
     * Whether other pages of the document follow the last one given, sent by a later call: the document's brief is then asked for after the
     * pages of the call that gives none of it, or, where none comes, five minutes later, if the key that sent the page still holds. Each page
     * before a call's last says so by itself. Only for pages sent alone; false unless given, in a resumption too.
     */
    readonly pagesFollow?: boolean;
    readonly maxAttempts?: number;
    /** The writer's option to publish the document to its Space, every page alike, its resumption's too: false unless given. */
    readonly publishToSpace?: boolean;
    /**
     * Who spoke the pages and what they are, every page alike, as one memory's ingest declares them: a resumption's the stop's, which a
     * value given beside it may not change. Unless given, or null, the door's default.
     */
    readonly speaker?: 'person' | 'agent' | null;
    readonly source?: 'document' | 'said' | null;
    /**
     * Where a stop left the document (GenesysBrainError.document), given back to resume it: the pages given are the document's whole,
     * and the client sends the stopped page again with its memory id and its key, and the pages after it, none before, its version and
     * the version it closes the stop's; the pages the stop names admitted are the result's first.
     */
    readonly resume?: DocumentStop | null;
};

/** The members a document takes, every one of its type's: another is refused, as a call refuses an input its operation does not take. */
const DOCUMENT_MEMBERS: ReadonlySet<string> = new Set(Object.keys({
    projectId: true, spaceId: true, pages: true, sourceDoc: true, whole: true, version: true, closes: true, pagesFollow: true, maxAttempts: true, publishToSpace: true, speaker: true,
    source: true, resume: true,
} satisfies Record<keyof DocumentInput, true>));

/** What a sealed request's header takes of its inputs beyond the envelope's own: an ingest's selector and copies, a conversation's members. */
type SealedHeader = Pick<EnvelopeRequest, 'selector' | 'copies' | 'conversation'>;

/** The input each member of a conversation's header is written from. */
const CONVERSATION_INPUTS: Readonly<Record<ConversationMember, string>> = Object.freeze({
    conv: 'conversationId', csp: 'spaceId', msg: 'message', want: 'want', pub: 'publish', zone: 'zone', lim: 'limit', cur: 'cursor',
});

/**
 * What the header takes of the inputs, before any request, each refused by the input it is read off: an ingest's type restated, the tags its
 * content and records copy, COPIES_MOST at most, an untyped content copying none within MAX_CONTENT_UNITS as the masker counts it; a turn's
 * or a history's members, each held to the form the header holds it in (conversationMemberHolds), which a declared schema may not say whole.
 */
function sealedHeader(operation: ClientOperation, values: ReadonlyMap<string, unknown>): SealedHeader {
    const op = operation.envelopeOp;
    if (op === 'chat' || op === 'history') {
        const members = [...CONVERSATION_HEADERS[op], ...CONVERSATION_OPTIONS[op].filter((member) => values.has(CONVERSATION_INPUTS[member]))];
        const off = members.find((member) => !conversationMemberHolds(member, values.get(CONVERSATION_INPUTS[member])));
        if (off !== undefined) {
            throw refusedHere('invalid_request', 'fix_request', 'An input the client does not seal', `${operation.operationId}'s ${CONVERSATION_INPUTS[off]}: not of the form its envelope's header holds`,
                { nextStep: CLIENT_STEPS.input_not_sealed });
        }
        return { conversation: Object.fromEntries(members.map((member) => [member, values.get(CONVERSATION_INPUTS[member])])) as SealedHeader['conversation'] };
    }
    if (op !== 'ingest') return {};
    const copies = copiedTags(payloadTexts({ content: values.get('content'), records: values.get('records') }));
    if (copies.length > COPIES_MOST) {
        const holding = (['content', 'records'] as const).filter((name) => copiedTags(payloadTexts({ [name]: values.get(name) })).length > 0);
        throw refusedHere('invalid_request', 'fix_request', 'A write copying more tags than its envelope declares',
            `${operation.operationId}'s ${holding.join(' and ')}: ${COPIES_MOST} tags copied from masked reads at the most`, { nextStep: CLIENT_STEPS.copies_past_most });
    }
    const content = values.get('content');
    if (copies.length === 0 && !values.has('type') && !values.has('records') && typeof content === 'string' && content.length > MAX_CONTENT_UNITS) {
        throw refusedHere('content_too_long', 'fix_request', 'A content past the masker\'s bound',
            `${operation.operationId}'s content is ${content.length} UTF-16 code units, past the bound of ${MAX_CONTENT_UNITS}`);
    }
    const type = values.get('type') as { readonly id: string; readonly version: number } | undefined;
    return { ...(type === undefined ? {} : { selector: selectorOf(type.id, type.version) }), ...(copies.length === 0 ? {} : { copies }) };
}

/** The members a page given as more than its text takes, every one of its type's. */
const PAGE_MEMBERS: ReadonlySet<string> = new Set(Object.keys({ content: true, number: true, memoryId: true, idempotencyKey: true } satisfies Record<keyof DocumentPage, true>));

/** The members a stop given back takes, every one of its type's. */
export const STOP_MEMBERS: ReadonlySet<string> = new Set(Object.keys({
    sourceDoc: true, version: true, closes: true, page: true, memoryId: true, idempotencyKey: true, attempts: true, ingested: true, speaker: true, source: true,
} satisfies Record<keyof DocumentStop, true>));

/** The members a page a stop admitted takes, every one of its type's. */
export const ADMITTED_MEMBERS: ReadonlySet<string> = new Set(Object.keys({
    number: true, memoryId: true, idempotencyKey: true, jobId: true, repeated: true, attempts: true, documentId: true, version: true,
} satisfies Record<keyof DocumentPageAdmitted, true>));

/** A document's pages and the stop given back as the call sends them, each read once; or what it gives that it does not take, by its place. */
type HeldDocument = { readonly refused: string } | { readonly pages: DocumentInput['pages']; readonly resume: DocumentStop | null };

/** The first of an object's own members a set does not hold, by its place among them, never its name; null where it holds each. */
function strayPlace(given: object, takes: ReadonlySet<string>): string | null {
    const place = Object.keys(given).findIndex((name) => !takes.has(name));
    return place === -1 ? null : atPlace(place);
}

/** The members a client's options take, every one of its type's: another refused by its place among them, as a call's input is. */
const CLIENT_OPTIONS: ReadonlySet<string> = new Set(Object.keys({
    endpoint: true, credential: true, environment: true, anchor: true, anchorState: true, certificates: true, rereads: true, now: true, connect: true, fetch: true,
    sleep: true, retries: true, random: true,
} satisfies Record<keyof ClientOptions, true>));

/** The members a call's options take, every one of its type's. */
const CALL_OPTIONS: ReadonlySet<string> = new Set(Object.keys({ credential: true, signal: true, answered: true } satisfies Record<keyof CallOptions, true>));

/** The members a walk's options take: a call's, which each of its calls is made with, and the page each call answers. */
const PAGE_OPTIONS: ReadonlySet<string> = new Set(Object.keys({ credential: true, signal: true, answered: true, page: true } satisfies Record<keyof PageOptions, true>));

/** The members a credential takes, every one of its type's. */
const CREDENTIAL_MEMBERS: ReadonlySet<string> = new Set(Object.keys({ kind: true, bearer: true, clientKey: true, use: true } satisfies Record<keyof Credential, true>));

/** A value the client is made with, or a call's own, of another form than its help says: refused by what it is and its form, never the value. */
function offForm(detail: string): GenesysBrainError {
    return refusedHere('invalid_request', 'fix_request', 'A client made of a value of another form', detail, { nextStep: CLIENT_STEPS.option_off_form });
}

/** Whether a value given -- neither undefined nor null, which the client takes as none -- is of another form than `holds` takes. */
function givenOff(value: unknown, holds: (given: unknown) => boolean): boolean {
    return value !== undefined && value !== null && !holds(value);
}

/** The form of each option the client calls: its clock, its wait, its randomness, its fetch, a call's listener and a walk's page. */
const isFunction = (value: unknown): boolean => typeof value === 'function';

/** A store as the client calls one, whatever its class: its load and its save functions. */
const isStore = (store: unknown): boolean => isFunction((store as { readonly load?: unknown }).load) && isFunction((store as { readonly save?: unknown }).save);

/**
 * Rereads as the client reads them, whatever their class (an install of the anchor's own, or another's): the reread running, none or a
 * promise; when the last began, none or a number; what it read, none or a document of texts, as a store's is read (keptDocument).
 */
function isRereads(rereads: unknown): boolean {
    const { reading, readAt, document } = rereads as { readonly reading?: unknown; readonly readAt?: unknown; readonly document?: unknown };
    return (reading === null || isFunction((reading as { readonly then?: unknown } | undefined)?.then)) && (readAt === null || typeof readAt === 'number')
        && (document === null || keptDocument(document));
}

/** Options as an object of the members `takes` alone, or refused: of another form, or a member it does not take by its place, never its name. */
function heldOptions(options: unknown, takes: ReadonlySet<string>, named: string): void {
    if (options === null || typeof options !== 'object') throw offForm(`${named}s are an object of the members its help lists`);
    const stray = strayPlace(options, takes);
    if (stray !== null) throw refusedHere('invalid_request', 'fix_request', 'An option it does not take', `${named} ${stray}, is none it takes`, { nextStep: CLIENT_STEPS.keyword_unknown });
}

/**
 * A credential as the client takes one, or its refusal by what is off, never a value: a session's or an API key's, its bearer a string or
 * a Secret, its key one the SDK made or loaded, a session's use data or admin, and no member past them.
 */
function heldCredential(credential: unknown): Credential | null {
    if (credential === null) return null;
    heldOptions(credential, CREDENTIAL_MEMBERS, "a credential's member");
    const { kind, bearer, clientKey, use } = credential as { readonly kind?: unknown; readonly bearer?: unknown; readonly clientKey?: unknown; readonly use?: unknown };
    if (kind !== 'session' && kind !== 'apiKey') throw offForm("a credential is a session's or an API key's");
    if (typeof bearer !== 'string' && !(bearer instanceof Secret)) throw offForm("a credential's bearer is a string or a Secret");
    if (!isKeyHeld(clientKey)) throw offForm("a credential's client key is the key it is bound to, made or loaded by the SDK");
    if (use !== undefined && use !== 'data' && use !== 'admin') throw offForm("a session's use is data or admin");
    return credential as Credential;
}

/**
 * The credential a call is made with: its options' own, held, or the client's; its options a call's members alone, its signal an
 * AbortSignal and its listener a function, each of another form refused before any request, never by the language's error after one.
 */
function credentialOfCall(options: CallOptions, client: Credential | null): Credential | null {
    heldOptions(options, CALL_OPTIONS, "the call's option");
    if (givenOff(options.signal, (signal) => signal instanceof AbortSignal)) throw offForm("a call's signal is an AbortSignal");
    if (givenOff(options.answered, isFunction)) throw offForm("a call's answered is a function");
    return options.credential === undefined ? client : heldCredential(options.credential);
}

/** The anchor a client is made with, compiled, or refused in the compiler's own words (docs/architecture/formats/anchor.md) as an option of another form. */
function compiledAnchor(anchor: AnchorSpec): CompiledAnchor {
    try {
        return compileAnchor(anchor);
    } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        throw offForm(`the anchor is of another form: ${error.message}`);
    }
}

/**
 * The document's pages and its stop, each read once, refused where it, a page, the stop or a page it admitted holds a member outside their
 * types' or an end user read as a call reads an input -- inherited, a getter's, one no key lists among them --, which no page of it would
 * carry, and where the pages are no array, none, or one no text nor object; each page held as its text or its own members, as it is sent.
 */
function heldDocument(input: DocumentInput): HeldDocument {
    const endUserOf = (given: object): unknown => (given as { readonly endUser?: unknown }).endUser;
    const stray = strayPlace(input, DOCUMENT_MEMBERS);
    if (stray !== null) return { refused: `ingestDocument's member ${stray}, is none it takes` };
    if (endUserOf(input) !== undefined) return { refused: 'ingestDocument takes no endUser' };
    const given: unknown = input.pages;
    if (!Array.isArray(given)) return { refused: 'a document is one page at least' };
    const pages: unknown[] = [];
    for (const [at, page] of (Array.prototype.slice.call(given) as unknown[]).entries()) {
        if (typeof page === 'string') {
            pages.push(page);
            continue;
        }
        if (page === null || typeof page !== 'object') return { refused: `ingestDocument's page ${atPlace(at)}, is no text nor a page of its members` };
        const stray = strayPlace(page, PAGE_MEMBERS);
        if (stray !== null) return { refused: `ingestDocument's page ${atPlace(at)}: its member ${stray}, is none a page takes` };
        if (endUserOf(page) !== undefined) return { refused: 'a page of ingestDocument takes no endUser' };
        const { content, number, memoryId, idempotencyKey } = page as DocumentPage;
        pages.push(Object.freeze({ content, ...(number === undefined ? {} : { number }), ...(memoryId === undefined ? {} : { memoryId }),
            ...(idempotencyKey === undefined ? {} : { idempotencyKey }) }));
    }
    if (pages.length === 0) return { refused: 'a document is one page at least' };
    const stop: unknown = input.resume ?? null;
    if (stop === null) return { pages: Object.freeze(pages) as DocumentInput['pages'], resume: null };
    if (typeof stop !== 'object') return { refused: 'a stop of ingestDocument is an object, as the SDK gives it' };
    const strayOfStop = strayPlace(stop, STOP_MEMBERS);
    if (strayOfStop !== null) return { refused: `ingestDocument's stop: its member ${strayOfStop}, is none a stop takes` };
    if (endUserOf(stop) !== undefined) return { refused: 'a stop of ingestDocument takes no endUser' };
    const held: Record<string, unknown> = { ...stop };
    if (held.version !== null && typeof held.version === 'object') held.version = Object.freeze({ ...held.version });
    if (Array.isArray(held.ingested)) {
        const admitted: unknown[] = [];
        for (const [at, page] of (Array.prototype.slice.call(held.ingested) as unknown[]).entries()) {
            if (page === null || typeof page !== 'object') {
                admitted.push(page);
                continue;
            }
            const stray = strayPlace(page, ADMITTED_MEMBERS);
            if (stray !== null) return { refused: `ingestDocument's stop, its page admitted ${atPlace(at)}: its member ${stray}, is none such a page takes` };
            if (endUserOf(page) !== undefined) return { refused: 'a page a stop of ingestDocument admitted takes no endUser' };
            admitted.push(Object.freeze({ ...page }));
        }
        held.ingested = Object.freeze(admitted);
    }
    return { pages: Object.freeze(pages) as DocumentInput['pages'], resume: Object.freeze(held) as DocumentStop };
}

// The class and its methods by declaration merging: an instance has a method for each operation, made in the constructor from the table.
export interface GenesysBrain extends OperationMethods {}

export class GenesysBrain {
    readonly endpoint: string;
    readonly environment: Env | null;
    #credential: Credential | null;
    readonly #connect: string;
    readonly #fetch: typeof globalThis.fetch;
    readonly #now: () => number;
    readonly #sleep: (ms: number) => Promise<void>;
    readonly #retries: number;
    readonly #random: () => number;
    readonly #anchor: CompiledAnchor | null;
    readonly #anchorState: ReturnType<typeof memoryAnchorState>;
    readonly #anchorStore: AnchorStateStore | null;
    readonly #certificates: CertificateStore | null;
    /** The masker's reply-signing keys, by kid, from the certificates the anchor verified: what a rendering's head is opened with. */
    readonly #replyKeys: ReplyKeyDirectory | null;
    #offsetMs = 0;
    #ingress: IngressKey | null = null;

    constructor(options: ClientOptions) {
        // Its options held here, each refused as a request's input is, by its name and its form, one it does not take by its place.
        heldOptions(options, CLIENT_OPTIONS, "GenesysBrain's option");
        const problem = originProblem(options.endpoint);
        if (problem !== null) throw offForm(`the endpoint is not a canonical origin: ${problem}`);
        if (options.connect !== undefined) {
            const refused = connectProblem(options.connect);
            if (refused !== null) throw offForm(refused);
        }
        if (options.anchor !== undefined && options.environment === undefined) throw offForm('an anchor verifies certificates of one environment, which the client names');
        if (options.retries !== undefined && !(Number.isSafeInteger(options.retries) && options.retries >= 0)) throw offForm('retries is a whole number from 0');
        for (const [name, value] of [['fetch', options.fetch], ['now', options.now], ['sleep', options.sleep], ['random', options.random]] as const) {
            if (givenOff(value, isFunction)) throw offForm(`${name} is a function`);
        }
        // What it keeps and shares, held to what it calls and reads of each, never to a class.
        if (givenOff(options.anchorState, isStore)) throw offForm('the anchor\'s state is kept in a store: its load and its save functions');
        if (givenOff(options.certificates, isStore)) throw offForm('the certificates are kept in a store: its load and its save functions');
        if (givenOff(options.rereads, isRereads)) {
            throw offForm('the rereads shared hold none or the reread running, none or when the last began, a number, and none or what it read, a document of texts');
        }
        this.endpoint = options.endpoint;
        this.environment = options.environment ?? null;
        this.#credential = heldCredential(options.credential ?? null);
        this.#connect = (options.connect ?? options.endpoint).replace(/\/$/, '');
        this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
        this.#now = options.now ?? Date.now;
        this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => { setTimeout(resolve, ms); }));
        this.#retries = options.retries ?? 3;
        this.#random = options.random ?? Math.random;
        this.#anchor = options.anchor === undefined ? null : compiledAnchor(options.anchor);
        this.#anchorStore = options.anchorState ?? null;
        this.#certificates = options.certificates ?? null;
        // Empty until a take raises it from the store, which every take reads before it verifies: a read here would be one more.
        this.#anchorState = memoryAnchorState();
        // A kid the client holds no key of is read once more off the certificates the core serves now, never a store's (packages/anchor), and
        // what a reread brings, this client's or another's, is taken as the ingress read's is: the stores hold it once verified.
        this.#replyKeys = this.#anchor === null || this.environment === null ? null
            : new ReplyKeyDirectory(this.#anchor, this.#anchorState, this.environment, () => this.call('getMaskerCertificates', {}),
                options.rereads ?? sharedRereads(options.fetch ?? globalThis.fetch, this.endpoint, this.#connect), (document, now) => { this.#took(document, now, this.#kept()); });
        for (const operationId of Object.keys(OPERATIONS) as OperationId[]) {
            Object.defineProperty(this, operationId, {
                value: (input: unknown, callOptions?: CallOptions) => this.call(operationId, input as never, callOptions),
                enumerable: false,
            });
        }
    }

    /** The credential the client calls with, or null. */
    get credential(): Credential | null {
        return this.#credential;
    }

    set credential(credential: Credential | null) {
        this.#credential = heldCredential(credential);
    }

    /** The correction the clock the client signs at carries, in milliseconds, from a stale answer's Date: 0 until one came. */
    get clockOffsetMs(): number {
        return this.#offsetMs;
    }

    /**
     * The clock the client signs at: its own, corrected by a stale answer's Date -- a request proof's iat, an envelope's, whose age the
     * core judges. Never the clock a certificate's term is read at, which is the client's own (#took).
     */
    now(): number {
        return this.#now() + this.#offsetMs;
    }

    /** One operation, by its operationId: the request its declaration makes, its answer read and checked. */
    async call<K extends OperationId>(operationId: K, input: Inputs[K], options: CallOptions = {}): Promise<Outputs[K]> {
        const operation = operationOf(operationId);
        if (operation === undefined) throw refusedHere('invalid_request', 'fix_request', 'No such operation', NO_OPERATION, { nextStep: CLIENT_STEPS.no_operation });
        const given = (input ?? {}) as Readonly<Record<string, unknown>>;
        const credential = this.#credentialFor(operation, credentialOfCall(options, this.#credential));
        const values = inputsOf(operation, given);
        // What the call mints, it mints once: a retry carries the same operation's key and the same memory id.
        const idempotencyKey = values.get('idempotencyKey') ?? (operation.idempotency === 'required' ? globalThis.crypto.randomUUID() : undefined);
        if (idempotencyKey !== undefined) values.set('idempotencyKey', idempotencyKey);
        for (const input of operation.inputs) if ((input.in === 'payload' || input.in === 'envelope') && input.minted && !values.has(input.name)) values.set(input.name, newMemoryId());
        // The speaker's zone, where the operation takes one and the caller gives none: the machine's at the call, read once.
        if (operation.inputs.some(isZoneInput) && !values.has('zone')) values.set('zone', zoneAt(this.now()));
        // The reply key, the call's own: never exported, gone with the call.
        for (const input of operation.inputs) if (input.in === 'reply') values.set(input.name, await generateReplyKey());
        const header = sealedHeader(operation, values);
        const tries: Tries = { open: false, own: false };
        try {
            return await this.#tried(operation, values, credential, header, options, tries) as Outputs[K];
        } catch (error) {
            // The core may have made the write of a try left open, whatever refused the tries after it: a refusal of the last says so. A dry run made none.
            throw !operation.safe && error instanceof GenesysBrainError ? ofItsWrite(error, values.get('dryRun') === true ? UNSENT : tries, sentUnder(operation, values)) : error;
        }
    }

    /**
     * A call's tries, each its request prepared anew from what the call minted, to the answer of the last or its refusal; and in `tries` whether
     * one was left open, its write perhaps made: no answer came, or a success the client refuses, or, another try following it, a retryable
     * refusal whose code is none of NOTHING_WRITTEN; and whether what is thrown is of the request itself, sent, or of what came before it. The
     * last one's own refusal is told by its code's step.
     */
    async #tried(operation: ClientOperation, values: ReadonlyMap<string, unknown>, credential: Credential | null, header: SealedHeader, options: CallOptions,
        tries: Tries): Promise<unknown> {
        const repeatable = operation.safe || operation.repeatable || values.get('idempotencyKey') !== undefined;
        let attempt = 0;
        let corrected = false;
        let refreshed = false;
        for (;;) {
            attempt += 1;
            const prepared = await this.#prepare(operation, values, credential, header);
            tries.own = true;
            let answer: Answer;
            try {
                answer = await this.#send(prepared, options.signal);
            } catch (error) {
                if (options.signal?.aborted === true) throw error;
                tries.open = true;
                if (repeatable && attempt <= this.#retries) {
                    await this.#sleep(this.#backoff(attempt));
                    continue;
                }
                throw transportFailed(error, repeatable);
            }
            if (answer.status >= 200 && answer.status < 300) {
                // The reply is opened against the proof that covered its key: the envelope's for a sealed body, the request's for a JSON one.
                const replyKey = operation.inputs.find((input) => input.in === 'reply');
                const proof = prepared.headers[operation.body === 'sealed' ? 'gb-envelope-proof' : 'gb-request-proof'] ?? '';
                const done = await this.#accepted(operation, answer, replyKey === undefined ? null : { replyKey: values.get(replyKey.name) as KeyHeld, proof })
                    .catch((error: unknown) => { tries.open = true; throw error; });
                options.answered?.(answer.status, answer.headers);
                const binding = operation.keyBinding;
                if (binding?.form === 'rotation' && credential !== null) {
                    this.#credential = { ...credential, clientKey: values.get(binding.key) as unknown as KeyHeld };
                }
                return done;
            }
            const refusal = problemOf(answer);
            const stale = refusal.code === 'client_proof_stale' || (operation.body === 'sealed' && SEALED_CLOCK_CODES.has(refusal.code));
            if (stale && !corrected && this.#corrects(answer)) {
                corrected = true;
                attempt -= 1;
                continue;
            }
            if (refusal.action === 'reseal' && operation.body === 'sealed' && attempt <= this.#retries) continue;
            if (refusal.action === 'refresh_certificates' && operation.body === 'sealed' && !refreshed) {
                refreshed = true;
                tries.own = false;
                await this.refreshCertificates();
                continue;
            }
            if (refusal.retryable && repeatable && attempt <= this.#retries) {
                const after = retryAfterMs(answer.headers.get('retry-after'));
                if (after === null || after <= MAX_RETRY_AFTER_MS) {
                    // The next try's answer speaks of the next try alone: of a write this one may have made it says nothing.
                    if (!NOTHING_WRITTEN.has(refusal.code)) tries.open = true;
                    await this.#sleep(after ?? this.#backoff(attempt));
                    continue;
                }
            }
            throw new GenesysBrainError({ ...refusal, exhausted: attempt > 1 && (refusal.retryable || refusal.action === 'reseal' || refusal.action === 'refresh_certificates') });
        }
    }

    /**
     * Every item of a paged operation (answersPage), page after page, each page one call: an encrypted page opened as its call opens it,
     * under a reply key of its own and its request's proof. The members beside a page's `data` -- a list's generation, pairs and
     * presentation -- are that page's alone, told with it to `page`; a walk is no snapshot, each page read as the core holds it when asked.
     */
    async *paginate<K extends PagedOperationId>(operationId: K, input: Inputs[K], options: PageOptions<K> = {}): AsyncGenerator<ItemOf<K>> {
        const operation = operationOf(operationId);
        if (operation === undefined) throw refusedHere('invalid_request', 'fix_request', 'No such paged operation', NO_OPERATION, { nextStep: CLIENT_STEPS.no_page });
        if (!answersPage(operation)) {
            throw refusedHere('invalid_request', 'fix_request', 'No such paged operation', `${operation.operationId} answers no page of data and nextCursor`, { nextStep: CLIENT_STEPS.no_page });
        }
        // The walk's options held once, its page apart, a function where given: each call is made with the call's members alone.
        heldOptions(options, PAGE_OPTIONS, "the call's option");
        const { page: told, ...call } = options;
        if (givenOff(told, isFunction)) throw offForm("a walk's page is a function");
        let cursor = (input as { readonly cursor?: string }).cursor;
        for (;;) {
            const answered = await this.call(operationId, { ...input, ...(cursor === undefined ? {} : { cursor }) } as Inputs[K], call);
            told?.(answered);
            const page = answered as unknown as { readonly data: readonly ItemOf<K>[]; readonly nextCursor: string | null };
            for (const item of page.data) yield item;
            if (page.nextCursor === null || page.nextCursor === undefined) return;
            cursor = page.nextCursor;
        }
    }

    /**
     * A document ingested page by page, one sealed request a page, through the client's own flow (packages/client/src/document.ts):
     * its stop is this SDK's refusal, the stopped page's last answer or transport_failed, with where it stopped (`document`) for
     * `resume`; a certificate refreshed or a clock corrected resumes it once, as a single ingest is sealed again.
     */
    async ingestDocument(input: DocumentInput, options: CallOptions = {}): Promise<DocumentIngested> {
        const operation = OPERATIONS.ingestMemory;
        const credential = this.#credentialFor(operation, credentialOfCall(options, this.#credential));
        if (credential === null) throw missingCredential();
        const { [PAGE_TAKEN]: taken } = options as DocumentCallOptions;
        // The pages and the stop held, each read once; a member they or the document do not take -- an end user, whom none of its pages
        // names -- is refused, never dropped.
        const held = heldDocument(input);
        if ('refused' in held) throw refusedHere('invalid_request', 'fix_request', 'An input the operation does not take', held.refused, { nextStep: CLIENT_STEPS.document_off_form });
        const { pages: given, resume } = held;
        // The document's project and Space, held to their paths' grammars as a call's are, before its certificates are read or a page sent.
        for (const path of operation.inputs) if (path.in === 'path') checkPathValue(operation, path, path.name === 'projectId' ? input.projectId : input.spaceId, 'ingestDocument');
        // A page's key of another form, given with its page or in the stop given back -- a quote in it among them, which a header alone may
        // wrap a key in --, is refused by the name every reader of a key refuses one with, before anything of the document is read or sent.
        const malformed = malformedPageKey(given, resume);
        if (malformed !== null) throw refusedHere('malformed_idempotency_key', 'fix_request', 'The Idempotency-Key is malformed', malformed);
        if (resume !== null && input.sourceDoc !== undefined && input.sourceDoc !== resume.sourceDoc) {
            throw refusedHere('invalid_request', 'fix_request', 'A resumption of another document', 'the stop given is of another document than the sourceDoc given',
                { nextStep: CLIENT_STEPS.stop_of_another_document });
        }
        // A stop that does not hold together with the pages is refused before any page is sent, never followed: followed, it would skip a
        // page no run sent, or send one under another page's memory id, and call the document whole.
        if (resume !== null) {
            const problem = resumptionProblem(given, resume);
            if (problem !== null) throw refusedHere('invalid_request', 'fix_request', 'A resumption that does not hold together', problem, { nextStep: CLIENT_STEPS.stop_off });
        }
        // What every page declares, a resumption's what its stop's pages declared, for the core refuses a page that declares otherwise than
        // its version's: a value given beside the stop that is not the stop's is refused before any request, and none given is the stop's.
        const asked = { speaker: input.speaker ?? null, source: input.source ?? null };
        const writing = resume === null ? asked : { speaker: resume.speaker ?? null, source: resume.source ?? null };
        const otherwise = (['speaker', 'source'] as const).find((name) => asked[name] !== null && asked[name] !== writing[name]);
        if (otherwise !== undefined) {
            throw refusedHere('invalid_request', 'fix_request', 'A resumption that declares otherwise than its stop', `the stop's pages declared another ${otherwise}`,
                { nextStep: CLIENT_STEPS.stop_declared_otherwise });
        }
        const sourceDoc = resume?.sourceDoc ?? input.sourceDoc ?? newDocumentId();
        let stop: DocumentStop | null = resume;
        let refreshed = false;
        const clock = { corrected: false };
        for (;;) {
            const ingressKey = await this.ingressKey();
            let last: Answer | null = null;
            let unaccepted: GenesysBrainError | null = null;
            const pages = stop === null ? given : remainingPages(given, stop);
            try {
                const done = await ingestDocument({
                    origin: this.endpoint, projectId: input.projectId, spaceId: input.spaceId, bearer: reveal(credential.bearer), clientKey: credential.clientKey, ingressKey,
                    sourceDoc, pages,
                    ...(stop === null
                        ? { ...(input.whole === undefined ? {} : { whole: input.whole }), ...(input.version === undefined ? {} : { version: input.version }), ...(input.closes === undefined ? {} : { closes: input.closes }) }
                        : { whole: (stop.version ?? null) !== null, version: stop.version ?? null, closes: stop.closes ?? null }),
                    ...(input.pagesFollow === undefined ? {} : { pagesFollow: input.pagesFollow }),
                    ...(input.maxAttempts === undefined ? {} : { maxAttempts: input.maxAttempts }),
                    ...(input.publishToSpace === undefined ? {} : { publishToSpace: input.publishToSpace }),
                    ...writing,
                    send: async (request) => {
                        last = null;
                        unaccepted = null;
                        const answer = await this.#send({ method: request.method, target: request.target, headers: request.headers, body: request.body }, options.signal);
                        last = answer;
                        // A page's acceptance holds its declared answer, as a single ingest's does: one that does not is no acceptance,
                        // its page refused as the client's own response_invalid, never a 202 with any jobId taken as the page's job.
                        if (answer.status >= 200 && answer.status < 300) {
                            try {
                                await this.#accepted(operation, answer, null);
                            } catch (error) {
                                if (!(error instanceof GenesysBrainError)) throw error;
                                unaccepted = error;
                                return { status: answer.status, headers: answer.headers, body: null };
                            }
                        }
                        const corrected = clock.corrected;
                        const read = this.#documentAnswer(answer, clock);
                        // The clock this answer corrected: the flow stops at the page, which is sent again from that stop at the corrected
                        // clock, as a fresh send -- none of the page's attempts, as a single ingest's resend is none of its retries.
                        if (!corrected && clock.corrected) throw new ClockCorrected();
                        return read;
                    },
                    wait: this.#sleep, now: () => this.now(), ...(taken === undefined ? {} : { accepted: taken }),
                });
                const admitted = [...(stop?.ingested ?? []), ...done.pages];
                // No success but the document whole: every page given admitted once, in its order, under the memory id given for it.
                const incomplete = wholeProblem(given, admitted);
                if (incomplete !== null) throw refusedHere('document_incomplete', 'none', 'The document is not whole', incomplete);
                return { sourceDoc: done.sourceDoc, version: done.version, pages: admitted };
            } catch (error) {
                if (error instanceof PageUnsendable || (error instanceof TypeError && !(error instanceof DocumentStopped))) {
                    throw refusedHere('invalid_request', 'fix_request', 'A document the client does not send', error.message, { nextStep: CLIENT_STEPS.document_unsendable });
                }
                if (!(error instanceof DocumentStopped)) throw error;
                const reached: DocumentStop = {
                    sourceDoc, version: error.version, closes: error.closes, page: error.page, memoryId: error.memoryId, idempotencyKey: error.idempotencyKey,
                    attempts: error.attempts, ingested: [...(stop?.ingested ?? []), ...error.ingested], speaker: error.speaker, source: error.source,
                };
                if (error.cause instanceof ClockCorrected) {
                    stop = reached;
                    continue;
                }
                const answered = last as Answer | null;
                if (answered === null) throw transportFailed(error.cause, false, reached);
                // A success the flow takes for no acceptance is an answer off its schema, as one #accepted refused, and never a refusal of the core's.
                const invalid = (unaccepted as GenesysBrainError | null) ?? (answered.status < 200 || answered.status >= 300 ? null
                    : refusedHere('response_invalid', 'none', 'The core\'s answer does not hold its declared schema',
                        `${operation.operationId} ${answered.status}: an answer that names its document or its version alone, or one the client cannot read`,
                        { requestId: requestIdOf(answered.headers) }));
                if (invalid !== null) {
                    throw new GenesysBrainError({ code: invalid.code, action: invalid.action, retryable: false, title: invalid.title, status: null, detail: invalid.detail, requestId: invalid.requestId, document: reached });
                }
                const refusal = problemOf(answered);
                if (refusal.action === 'refresh_certificates' && !refreshed) {
                    refreshed = true;
                    await this.refreshCertificates();
                    stop = reached;
                    continue;
                }
                throw new GenesysBrainError({
                    ...refusal, exhausted: error instanceof PageAttemptsSpent || (refreshed && refusal.action === 'refresh_certificates'), document: reached,
                });
            }
        }
    }

    /**
     * The masker's ingress key, as the anchor's verifier returned it from the certificates the core serves: read once -- or kept by the
     * store, and verified again here --, the document's revocations accepted before its certificates, the anchor's hot state raised and
     * saved; the newest key of the ones that verify. Nothing is sealed to another.
     */
    async ingressKey(): Promise<IngressKey> {
        if (this.#ingress !== null) return this.#ingress;
        if (this.#anchor === null || this.environment === null) {
            throw refusedHere('anchor_missing', 'none', 'No anchor to verify the masker\'s certificates with', 'the client seals to no key its anchor has not verified');
        }
        const kept = this.#kept();
        if (kept !== null) {
            const { key } = this.#took(kept, Math.floor(this.#now() / 1000), kept);
            if (key !== null) {
                this.#ingress = { kid: key.kid, jwk: key.pub as PublicKeyJwk };
                return this.#ingress;
            }
        }
        return this.#readCertificates();
    }

    /** The certificates read from the core, verified, and kept by the store when they hold. */
    async #readCertificates(): Promise<IngressKey> {
        await this.certificates();
        return this.#ingress as IngressKey;
    }

    /**
     * The masker's certificates as the core serves them now, never a store's: verified by the anchor,
     * its revocations first, the hot state raised and saved, the document kept by the store; or the anchor's refusal. What `gb masker
     * certificates` prints is this document, the one the anchor verified.
     */
    async certificates(options: CallOptions = {}): Promise<Certificates> {
        if (this.#anchor === null || this.environment === null) {
            throw refusedHere('anchor_missing', 'none', 'No anchor to verify the masker\'s certificates with', 'the client seals to no key its anchor has not verified');
        }
        const document = await this.call('getMaskerCertificates', {}, options);
        const { key, refusal } = this.#took(document, Math.floor(this.#now() / 1000), this.#kept());
        if (key === null) {
            throw refusedHere(refusal?.code ?? 'anchor_malformed', 'none', 'The anchor refused every certificate of the masker\'s ingress key', refusal?.message ?? 'the core served no certificate of an ingress key');
        }
        this.#ingress = { kid: key.kid, jwk: key.pub as PublicKeyJwk };
        return document;
    }

    /** What the certificates' store holds, where it is a document of texts: none else, as a store that lost it. */
    #kept(): Certificates | null {
        const kept: unknown = this.#certificates?.load() ?? null;
        return keptDocument(kept) ? kept : null;
    }

    /**
     * A document taken at `now`, the client's own clock in seconds: the state's store read first; the revocations, the reply-signing keys and
     * the ingress keys verified; the state saved at once, merged with the store's; the certificates' store left with what the anchor admits.
     * The newest ingress key admitted, and the refusal reported of one, an ingress certificate's where there is one.
     */
    #took(document: CertificateDocument, now: number, kept: Certificates | null): { readonly key: VerifiedKey | null; readonly refusal: AnchorRefused | null } {
        const anchor = this.#anchor as CompiledAnchor;
        const held = this.#anchorStore?.load() ?? null;
        if (held !== null) raised(this.#anchorState, held);
        for (const revocation of document.rootRevocations ?? []) {
            try {
                acceptRevocation(anchor, this.#anchorState, revocation);
            } catch (error) {
                if (!(error instanceof AnchorRefused)) throw error;
            }
        }
        this.#replyKeys?.add(document, now);
        let key: VerifiedKey | null = null;
        let refusal: AnchorRefused | null = null;
        for (const certificate of document.certificates) {
            try {
                const verified = verifyCertificate(anchor, this.#anchorState, certificate, { env: this.environment as Env, use: 'ingress-p256', now });
                if (key === null || verified.ver > key.ver) key = verified;
            } catch (error) {
                if (!(error instanceof AnchorRefused)) throw error;
                if (refusal === null || refusal.code === 'anchor_use_mismatch') refusal = error;
            }
        }
        if (this.#anchorStore !== null) this.#anchorStore.save(mergedAnchorState(this.#anchorStore.load(), this.#anchorState.snapshot()));
        if (this.#certificates !== null) this.#keep(this.#certificates, document, now, kept);
        return { key, refusal };
    }

    /**
     * `store` left with what the anchor admits now, of `document` and of what the store held, weighed against the state as the document
     * left it and raising none: each certificate valid for its use, each revocation its recovery root signed. Written where it moved.
     */
    #keep(store: CertificateStore, document: CertificateDocument, now: number, kept: Certificates | null): void {
        const anchor = this.#anchor as CompiledAnchor;
        const state = unraisedState(this.#anchorState);
        const certificates: string[] = [];
        for (const text of new Set([...document.certificates, ...(kept?.certificates ?? [])])) {
            try {
                verifyCertificate(anchor, state, text, { env: this.environment as Env, use: parseCertificate(text).body.use, now });
                certificates.push(text as string);
            } catch (error) {
                if (!(error instanceof AnchorRefused)) throw error;
            }
        }
        const rootRevocations: string[] = [];
        for (const text of new Set([...(document.rootRevocations ?? []), ...(kept?.rootRevocations ?? [])])) {
            try {
                acceptRevocation(anchor, state, text);
                rootRevocations.push(text as string);
            } catch (error) {
                if (!(error instanceof AnchorRefused)) throw error;
            }
        }
        // Compared as sets: a reread lists what the store holds in another order, and nothing came or went.
        const same = (texts: readonly string[], held: readonly string[]) => new Set(held).size === texts.length && texts.every((text) => held.includes(text));
        if (kept === null || !same(certificates, kept.certificates) || !same(rootRevocations, kept.rootRevocations ?? [])) store.save({ certificates, rootRevocations });
    }

    /** The certificates read again from the core, never the store's, and verified again: after the masker's key was rotated (refresh_certificates). */
    async refreshCertificates(): Promise<IngressKey> {
        this.#ingress = null;
        if (this.#anchor === null || this.environment === null) return this.ingressKey();
        return this.#readCertificates();
    }

    #credentialFor(operation: ClientOperation, credential: Credential | null): Credential | null {
        if (operation.credentials.length === 0) return null;
        if (credential === null) throw missingCredential();
        // A bearer the caller handed as a string is known to the process before it is sent, as a Secret's is: a refusal that quotes
        // it back is redacted of it (secret.ts).
        if (typeof credential.bearer === 'string') knowSecret(credential.bearer);
        if (credential.kind === 'apiKey' && !operation.credentials.includes('apiKey')) {
            throw refusedHere('key_not_accepted', operation.sessionUse === 'admin' ? 'use_admin_session' : 'reauthenticate', 'An API key does not call this operation',
                `${operation.operationId} takes a session alone: a key does the data plane, and issues no keys, apps or policies`);
        }
        if (credential.kind === 'session' && !operation.credentials.includes('session')) {
            throw refusedHere('api_key_required', 'fix_request', "The operation is an app's: its API key alone asks it", `${operation.operationId} takes an API key alone, never a session`);
        }
        if (credential.kind === 'session' && credential.use !== undefined) {
            if (operation.sessionUse === 'admin' && credential.use !== 'admin') {
                throw refusedHere('admin_session_required', 'use_admin_session', 'An administrator\'s session is required', `${operation.operationId} is a write of the administration`);
            }
            if (operation.sessionUse === 'data' && credential.use !== 'data') {
                throw refusedHere('data_session_required', 'use_data_session', 'A session of the data plane is required', `${operation.operationId} is of the data plane`);
            }
        }
        // A bearer no header carries is refused here, never sent: the transport's refusal would quote it in its message.
        if (!BEARER.test(reveal(credential.bearer))) {
            throw refusedHere('credential_invalid', 'reauthenticate', 'The credential\'s bearer is no value a header carries',
                'it holds white space, a control character or a character out of ASCII, as a key file read whole keeps its newline: the credential is never printed');
        }
        return credential;
    }

    async #prepare(operation: ClientOperation, values: ReadonlyMap<string, unknown>, credential: Credential | null, header: SealedHeader): Promise<Prepared> {
        const iat = Math.floor(this.now() / 1000);
        const target = targetOf(operation, values);
        const headers: Record<string, string> = {};
        for (const input of operation.inputs) {
            if (input.in === 'header' && values.has(input.name)) headers[(input.header as string).toLowerCase()] = String(values.get(input.name));
        }
        const bearer = credential === null ? null : reveal(credential.bearer);
        let body: string | undefined;
        if (operation.body === 'json') {
            const object: Record<string, unknown> = {};
            for (const input of operation.inputs) {
                if (input.in === 'body' && values.has(input.name)) object[input.name] = values.get(input.name);
                if (input.in === 'reply') object[input.name] = (values.get(input.name) as KeyHeld).publicJwk;
            }
            const binding = operation.keyBinding;
            if (binding !== null) {
                const key = values.get(binding.key) as KeyHeld;
                object[binding.key] = key.publicJwk;
                if (binding.form === 'exchange') {
                    // The identity provider's token is a credential the client holds for the exchange: known before it is sent, so that
                    // a refusal that quotes it back is redacted of it.
                    knowSecret(String(values.get('providerToken')));
                    object[binding.proof] = await exchangeProof(key, {
                        origin: this.endpoint, target, iat, providerToken: String(values.get('providerToken')), closeCompromise: values.get('closeCompromise') === true,
                    });
                } else if (binding.form === 'key') {
                    if (bearer === null) throw missingCredential();
                    object[binding.proof] = await keyProof(key, { method: operation.method, origin: this.endpoint, target, iat, bearer });
                } else {
                    if (credential === null || bearer === null) throw missingCredential();
                    const proofs = await rotationProofs(credential.clientKey, key, { origin: this.endpoint, target, iat, bearer });
                    object[binding.oldProof] = proofs.oldKeyProof;
                    object[binding.newProof] = proofs.newKeyProof;
                }
            }
            body = JSON.stringify(object);
            // Past what its route takes (x-gb-body-most), a transport's choice: refused here, as the core would refuse it, before it is sent.
            if (operation.bodyMost !== null && new TextEncoder().encode(body).length > operation.bodyMost) {
                throw refusedHere('body_too_large', 'fix_request', "The body is past the route's bound", `${operation.operationId}'s body: ${operation.bodyMost} bytes at the most`);
            }
            headers['content-type'] = 'application/json';
        } else if (operation.body === 'sealed') {
            if (credential === null || bearer === null) throw missingCredential();
            const payload: Record<string, unknown> = {};
            for (const input of operation.inputs) {
                if (input.in === 'payload' && values.has(input.name)) payload[input.name] = values.get(input.name);
            }
            // An ingest's Space is its path's, and a turn's or a history's; a read's -- a search's, a tool's --, the first its payload names, the
            // one whose epoch and consent the envelope binds. Every input the header holds is held before any request, by its name.
            const spaceId = header.conversation?.csp ?? (operation.envelopeOp === 'ingest' ? values.get('spaceId') : (values.get('spaces') as readonly string[])[0]);
            const idempotencyKey = values.get('idempotencyKey');
            const replyKey = operation.inputs.find((input) => input.in === 'reply');
            const ingressKey = await this.ingressKey();
            body = await sealEnvelope({
                ingressKey, workspace: String(values.get('projectId')), spaces: [String(spaceId)], bearer,
                operation: operation.envelopeOp as EnvelopeRequest['operation'], consent: (values.get('consent') as EnvelopeRequest['consent'] | undefined) ?? { mode: 'masked' },
                iat, payload: JSON.stringify(padded(operation, payload)),
                ...(idempotencyKey === undefined ? {} : { idempotencyKey: String(idempotencyKey) }),
                ...(replyKey === undefined ? {} : { replyKey: (values.get(replyKey.name) as KeyHeld).publicJwk }),
                ...header,
            });
            const endUser = values.get('endUser');
            headers['gb-envelope-proof'] = await envelopeProof(credential.clientKey, body, { origin: this.endpoint, target, ...(endUser === undefined ? {} : { endUser: String(endUser) }) });
            headers['content-type'] = 'application/jose';
            // A memory's write that replaces another names its document in clear too, what the core reads its writer's candidate of its
            // Space by before the masking (REPLACES_HEADER), and holds the masked payload's to.
            const replaced = operation.envelopeOp === 'ingest' ? (payload.replaces as { readonly document?: unknown } | undefined)?.document : undefined;
            if (typeof replaced === 'string') headers[REPLACES_HEADER] = replaced;
        }
        if (bearer !== null) headers.authorization = `Bearer ${bearer}`;
        if (operation.proof === 'request' && credential !== null && bearer !== null) {
            headers['gb-request-proof'] = await requestProof(credential.clientKey, { method: operation.method, origin: this.endpoint, target, iat, bearer, ...(body === undefined ? {} : { body }), headers });
        }
        return { method: operation.method, target, headers, ...(body === undefined ? {} : { body }) };
    }

    async #send(prepared: Prepared, signal: AbortSignal | undefined): Promise<Answer> {
        const response = await this.#fetch(`${this.#connect}${prepared.target}`, {
            method: prepared.method, headers: { ...prepared.headers, [USER_AGENT]: SELF }, redirect: 'manual', ...(prepared.body === undefined ? {} : { body: prepared.body }),
            ...(signal === undefined ? {} : { signal }),
        });
        return { status: response.status, headers: response.headers, text: answerUtf8.decode(await response.arrayBuffer()) };
    }

    /**
     * A page's answer as the document flow reads it: its body parsed; an envelope refused for the clock correcting it once, by its Date.
     * A refusal's body reaches the flow only as a problem the client reads (problemFault), since the flow reads its retryable and its
     * action: one it does not is no body, the page refused, and the stop read as problemOf reads it -- response_invalid.
     */
    #documentAnswer(answer: Answer, clock: { corrected: boolean }): DocumentAnswer {
        let body: unknown = null;
        try {
            body = answer.text === '' ? null : answerJson(answer.text);
        } catch {
            body = null;
        }
        const refusal = answer.status < 200 || answer.status >= 300;
        if (refusal && body !== null && typeof body === 'object' && !Array.isArray(body) && problemFault(body as Record<string, unknown>, answer.status) !== null) body = null;
        const code = body !== null && typeof body === 'object' ? (body as { readonly code?: unknown }).code : undefined;
        if (!clock.corrected && typeof code === 'string' && SEALED_CLOCK_CODES.has(code) && this.#corrects(answer)) clock.corrected = true;
        return { status: answer.status, headers: answer.headers, body };
    }

    /** The clock corrected by an answer's Date, when it is a second or more from the client's: whether it was. */
    #corrects(answer: Answer): boolean {
        const date = httpDateMs(answer.headers.get('date'));
        const offset = Number.isFinite(date) ? date - this.now() : 0;
        // A Date is whole seconds: a clock within a second of the core's is the core's, and the request was refused for another reason.
        if (Math.abs(offset) < 1_000) return false;
        this.#offsetMs += offset;
        return true;
    }

    async #accepted(operation: ClientOperation, answer: Answer, opening: Opening | null): Promise<unknown> {
        // Each refusal of the answer carries its request's id, which its code's step has its caller report it with.
        const said = { requestId: requestIdOf(answer.headers) };
        const response = operation.responses.find((r) => r.status === String(answer.status));
        if (response === undefined) {
            throw refusedHere('response_invalid', 'none', 'The core answered a status the operation does not declare', `${operation.operationId} answered ${answer.status}`, said);
        }
        if (response.schema === null) return null;
        let body: Json;
        let frame: Parameters<typeof rendered>[2] = null;
        if (response.reply !== undefined) {
            // Encrypted: the reply's form is the opener's to hold, never the envelope's schema's, so that one in clear is reply_malformed. Its
            // key is the call's: the generator refuses an encrypted answer whose request carries no reply key, which every call mints.
            const { replyKey, proof } = opening as Opening;
            const rendering = response.reply.rendered === 'gbreply/1' ? { signingKey: (kid: string) => this.#replyKey(kid) } : undefined;
            const opened = await openReply(answer.text, { replyKey, operationId: operation.operationId, proof, ...(rendering === undefined ? {} : { rendering }) });
            if (!opened.ok) throw refusedHere(opened.code, 'none', REPLY_TITLES[opened.code], `${operation.operationId} answered ${answer.status} with a reply the client refuses: ${opened.code}`, said);
            try {
                body = answerJson(fatalUtf8.decode(opened.plaintext)) as Json;
            } catch (error) {
                if (error instanceof NestedPastBound) throw refusedHere('response_invalid', 'none', NESTED_TITLE, `${operation.operationId} answered ${answer.status} with a plaintext ${error.message}`, said);
                throw refusedHere('response_invalid', 'none', 'The core\'s answer is not JSON', `${operation.operationId} answered ${answer.status} with a plaintext that does not parse`, said);
            }
            // Its secrets known before anything quotes the plaintext: a refusal of its schema's says no value of them.
            if (body !== null && typeof body === 'object' && !Array.isArray(body)) {
                for (const name of response.secrets) if (typeof (body as Record<string, unknown>)[name] === 'string') knowSecret((body as Record<string, string>)[name] as string);
            }
            frame = opened.frame;
        } else {
            try {
                body = answerJson(answer.text) as Json;
            } catch (error) {
                if (error instanceof NestedPastBound) throw refusedHere('response_invalid', 'none', NESTED_TITLE, `${operation.operationId} answered ${answer.status} with a body ${error.message}`, said);
                throw refusedHere('response_invalid', 'none', 'The core\'s answer is not JSON', `${operation.operationId} answered ${answer.status} with a body that does not parse`, said);
            }
        }
        // Read within the validator's levels, which the generator holds every schema of the table to, however deep the answer.
        const errors = validate(body, readSchema(response) as Json, resolveRead);
        if (errors.length > 0) {
            throw refusedHere('response_invalid', 'none', 'The core\'s answer does not hold its declared schema', `${operation.operationId} ${answer.status}: an answer ${offSchema(errors)}`, said);
        }
        // An encrypted reply: no value beside a tag the core wrote; one the masker rendered, each place's values beside its tags, its frame
        // held to the places the masked result has.
        if (response.reply !== undefined) {
            const beside = rendered(operation.operationId, body, frame);
            if (!beside.ok) throw refusedHere(beside.code, 'none', REPLY_TITLES[beside.code], `${operation.operationId} answered ${answer.status} with a rendering the client refuses: ${beside.code}`, said);
            body = beside.result as Json;
        }
        if (response.secrets.length === 0 || body === null || typeof body !== 'object' || Array.isArray(body)) return body;
        const held: Record<string, unknown> = { ...body };
        for (const name of response.secrets) if (typeof held[name] === 'string') held[name] = new Secret(held[name] as string);
        return held;
    }

    /** The reply-signing key of a kid, from a certificate the anchor verified, with one reread of the certificates at the most; none for a kid none names. */
    async #replyKey(kid: string): Promise<PublicKeyJwk | null> {
        if (this.#replyKeys === null) return null;
        try {
            return (await this.#replyKeys.resolve(kid, Math.floor(this.#now() / 1000))).pub as PublicKeyJwk;
        } catch (error) {
            if (error instanceof AnchorRefused && error.code === 'reply_signing_key_unknown') return null;
            throw error;
        }
    }

    #backoff(attempt: number): number {
        const ceiling = Math.min(BACKOFF_LAST_MS, 2 * BACKOFF_FIRST_MS * 2 ** (attempt - 1));
        return Math.round(ceiling / 2 + (this.#random() * ceiling) / 2);
    }
}

/** What a document's send throws once an answer corrected the clock: the page sent again from that stop, a send none of its attempts. */
class ClockCorrected extends Error {
    constructor() {
        super('the clock was corrected by the answer\'s Date: the page is sent again at the corrected clock');
        this.name = 'ClockCorrected';
    }
}

/**
 * A request that did not reach the core, or whose answer did not come back: named by the error's name and its code alone -- a message
 * may quote the request it failed on, a header's value and the bearer among it.
 */
function transportFailed(error: unknown, exhausted: boolean, document: DocumentStop | null = null): GenesysBrainError {
    const name = error instanceof Error ? error.name : typeof error;
    const code = platformCodeOf(error) ?? platformCodeOf(error instanceof Error ? error.cause : undefined);
    return new GenesysBrainError({
        code: 'transport_failed' satisfies RefusalCode, action: 'retry', retryable: true, status: null, title: 'The request did not reach the core, or its answer did not come back',
        detail: code === null ? name : `${name} ${code}`, exhausted, document,
    });
}

/** The actions whose step has a call asked again, or made as another. */
const ASKED_ANEW: ReadonlySet<ProblemAction> = new Set<ProblemAction>(['retry', 'use_new_idempotency_key', 'use_new_memory_id', 'ask_rows']);

/** What a call's write is sent under (WriteSent): its key, and what the call mints or adds, by its operation's names; null for one that takes no key. */
function sentUnder(operation: ClientOperation, values: ReadonlyMap<string, unknown>): WriteSent | null {
    if (values.get('idempotencyKey') === undefined) return null;
    const names = operation.inputs.filter((input) => input.name === 'idempotencyKey' || (input.minted && (input.in === 'payload' || input.in === 'envelope')) || isZoneInput(input));
    return Object.fromEntries(names.map(({ name }) => [name, values.get(name)])) as WriteSent;
}

/**
 * What a call's tries tell of its write: `open`, one of them left it perhaps made; `own`, the last was sent, so that what it ended with is of the
 * write itself, and not of what came before it, as the read of the certificates it is sealed to.
 */
type Tries = { open: boolean; own: boolean };

/** What no try tells of: a write none was sent of, or its dry run, which makes none whatever became of its answer. */
const UNSENT: Tries = Object.freeze({ open: false, own: false });

/**
 * Whether the core's last answer leaves its own write perhaps made: its deadline, what it needs down, a failure inside it, each of whose steps
 * has it asked again under the same key. A refusal that has the caller do anything else, whatever its status, was made before the write.
 */
const leftOpen = ({ status, code, retryable }: GenesysBrainError): boolean => status !== null && (retryable || status === 500) && !NOTHING_WRITTEN.has(code);

/**
 * The refusal of a write, saying what became of it. Of one that may have been made, with what it was sent under, `write`: where a try was left
 * open, or the client refused the answer, it says so once, and how the write is made again -- with what the refusal holds, or, of a write with no
 * key, by looking first (CLIENT_STEPS, written_under, perhaps_written) --, after its own step, or in the place of one that has the write asked
 * again or made as another, which is true of the try it answers, and whoever followed it would write twice where the core had taken a try before.
 * Of one that no try sent, or whose every try the core refused before it wrote, that it was not made.
 */
function ofItsWrite(refusal: GenesysBrainError, { open, own }: Tries, write: WriteSent | null): GenesysBrainError {
    const looked = CLIENT_STEPS.perhaps_written;
    if (!open && !own) {
        const nextStep = saidInstead(refusal.nextStep, looked, CLIENT_STEPS.not_written);
        return nextStep === null ? refusal : new GenesysBrainError({ ...refusal, nextStep } as GenesysBrainErrorInit);
    }
    const said = write === null ? looked : CLIENT_STEPS.written_under;
    // A refusal of the client's own of an answer says it already.
    const already = saidInstead(refusal.nextStep, looked, said);
    if (already === null && !open && !leftOpen(refusal)) return refusal;
    const step = refusal.nextStep ?? '';
    const nextStep = already ?? (!open ? refusal.nextStep : step === '' || ASKED_ANEW.has(refusal.action) ? said : `${step} ${said}`);
    return write === null && nextStep === refusal.nextStep ? refusal : new GenesysBrainError({ ...refusal, nextStep: nextStep ?? undefined, write } as GenesysBrainErrorInit);
}

/**
 * The refusal of a read that a command makes before its write (apps/cli/src/commands/keys.ts): the write was not sent, and it says so in the place
 * of what a step that serves reads and writes says of one perhaps made.
 */
export const beforeWrite = (refusal: GenesysBrainError): GenesysBrainError => ofItsWrite(refusal, UNSENT, null);

/** Whether a refusal says that its write may have been made, with what it was sent under or, of one that takes no key, without. */
const saysPerhapsMade = ({ write, nextStep }: GenesysBrainError): boolean => write !== null || saidInstead(nextStep, CLIENT_STEPS.perhaps_written, '') !== null;

/**
 * The refusal that ended a write made by more calls than one, after `before`, an earlier one's: where that one left the write perhaps made, this
 * says so too, with what it was sent under. For who makes a call again by itself, as the CLI does once it signed in anew (apps/cli/src/againClient.ts).
 */
export const afterCall = (refusal: GenesysBrainError, before: GenesysBrainError): GenesysBrainError =>
    (saysPerhapsMade(before) && !saysPerhapsMade(refusal) ? ofItsWrite(refusal, { open: true, own: true }, before.write) : refusal);

/**
 * The pages of a document from where a stop left it: each numbered as the flow numbers it, the stopped page given its memory id and its
 * key, the pages before it left out, the pages after it as they were given.
 */
function remainingPages(pages: ReadonlyArray<string | DocumentPage>, stop: DocumentStop): DocumentPage[] {
    const out: DocumentPage[] = [];
    for (const page of numbered(pages)) {
        if (page.number < stop.page) continue;
        out.push(page.number === stop.page ? { ...page, memoryId: stop.memoryId, idempotencyKey: stop.idempotencyKey } : page);
    }
    if (out[0]?.number !== stop.page) throw refusedHere('invalid_request', 'fix_request', 'A resumption of another document', 'the pages given hold no page the stop names', { nextStep: CLIENT_STEPS.stop_off });
    return out;
}

/** A document's pages, each numbered as the flow numbers it: its number given, or the one after the page before. */
function numbered(pages: ReadonlyArray<string | DocumentPage>): Array<DocumentPage & { readonly number: number }> {
    let previous = 0;
    return pages.map((entry) => {
        const page: DocumentPage = typeof entry === 'string' ? { content: entry } : entry;
        previous = page.number ?? previous + 1;
        return { ...page, number: previous };
    });
}

/** A job's id, as the declaration's answers name one. */
const JOB_ID = new RegExp((SCHEMAS.Job as unknown as { readonly properties: { readonly jobId: { readonly pattern: string } } }).properties.jobId.pattern, 'u');

/**
 * The form of a request's id, req_ and 24 lowercase hex: an HTTP request's, which the core and the edge name in every answer's
 * GB-Request-Id, and a person's request's, whose form the declaration writes (PersonRequest requestId).
 */
const REQUEST_ID = new RegExp((SCHEMAS.PersonRequest as unknown as { readonly properties: { readonly requestId: { readonly pattern: string } } }).properties.requestId.pattern, 'u');

/** An answer's GB-Request-Id where it is of that form; null for none or any other, a peer's text never carried. */
function requestIdOf(headers: Headers): string | null {
    const id = headers.get('gb-request-id');
    return id !== null && REQUEST_ID.test(id) ? id : null;
}

/** An answer off its declared schema said by its errors' count, never their words, which quote the names and values a peer wrote. */
const offSchema = (errors: readonly string[]): string => `off its declared schema, ${errors.length} ${errors.length === 1 ? 'error' : 'errors'}`;

/**
 * Two pages admitted under one job, or null, each by its place among `admitted`, which `named` names: a page's write is its own job, a
 * page sent again answered with its own first one.
 */
function sharedJob(admitted: ReadonlyArray<{ readonly jobId: string }>, named: string): string | null {
    const holders = new Map<string, number>();
    for (const [at, page] of admitted.entries()) {
        const holder = holders.get(page.jobId);
        if (holder !== undefined) return `${named} at places ${holder} and ${at}, from 0, hold one job`;
        holders.set(page.jobId, at);
    }
    return null;
}

/**
 * Why a key that a document's pages or the stop given back to resume them name is of another form than a lowercase UUIDv4, bare, or
 * null: the first such key, by where it is -- a page's place, the stop, a place among the pages it admitted --, never a value given.
 */
function malformedPageKey(pages: unknown, stop: DocumentStop | null): string | null {
    const named: Array<readonly [string, unknown]> = [];
    for (const [at, entry] of (Array.isArray(pages) ? pages : []).entries()) {
        named.push([`the page ${atPlace(at)}`, entry !== null && typeof entry === 'object' ? (entry as { readonly idempotencyKey?: unknown }).idempotencyKey : undefined]);
    }
    if (stop !== null && typeof stop === 'object') {
        named.push(['the stop', stop.idempotencyKey]);
        for (const [at, admitted] of (Array.isArray(stop.ingested) ? stop.ingested : []).entries()) named.push([`the stop's page admitted ${atPlace(at)}`, admitted?.idempotencyKey]);
    }
    const found = named.find(([, key]) => key !== undefined && key !== null && !(typeof key === 'string' && IDEMPOTENCY_KEY.test(key)));
    return found === undefined ? null : `${found[0]}: its key is a lowercase UUIDv4, bare`;
}

/**
 * Why a number a stop or its pages name is no whole number, by where it stands -- the stop's page, a page it admitted, a page given its
 * number --, or null: each held whole before any is compared, as the Python SDK holds them, whose comparison of a text with a number throws.
 */
function unwholeNumber(pages: ReadonlyArray<string | DocumentPage>, stop: DocumentStop | null): string | null {
    if (stop !== null) {
        if (!Number.isSafeInteger(stop.page)) return 'the stop\'s page is no whole number';
        const admitted = (Array.isArray(stop.ingested) ? stop.ingested : []).findIndex((page) => !Number.isSafeInteger(page?.number));
        if (admitted >= 0) return `the stop's page admitted ${atPlace(admitted)}: its number is no whole number`;
    }
    const at = pages.findIndex((page) => typeof page !== 'string' && (page.number ?? null) !== null && !Number.isSafeInteger(page.number));
    return at < 0 ? null : `the page ${atPlace(at)}: its number is no whole number`;
}

/**
 * Why a document's pages and the stop given back to resume them do not hold together, or null, a page by where it is, never by a value
 * given: the rule a stop is held to before any page of its resumption is sent, and the CLI's plan (commands/memories.ts). Followed, it would
 * skip a page no run sent and call the document whole, send a page under another's id, or resume as a version leaving out pages admitted.
 */
export function resumptionProblem(pages: ReadonlyArray<string | DocumentPage>, stop: DocumentStop | null): string | null {
    const unwhole = unwholeNumber(pages, stop);
    if (unwhole !== null) return unwhole;
    const given = numbered(pages);
    type Holder = { readonly number: number; readonly where: string };
    const holders = { memoryId: new Map<string, Holder>(), idempotencyKey: new Map<string, Holder>() };
    // A page's ids, each of its form, held by no other page: required for a page the stop names, where the plan or the caller gave them otherwise.
    const claimed = (where: string, number: number, ids: { readonly memoryId?: unknown; readonly idempotencyKey?: unknown }, required: boolean): string | null => {
        for (const [name, form, what] of [['memoryId', CLIENT_MEMORY_ID, 'memory id'], ['idempotencyKey', IDEMPOTENCY_KEY, 'key']] as const) {
            const value = ids[name];
            if (value === undefined && !required) continue;
            if (typeof value !== 'string' || !form.test(value)) return `${where}: its ${what} is not of its form`;
            const holder = holders[name].get(value);
            if (holder !== undefined && holder.number !== number) return `one ${what} held by two pages: ${holder.where}, and ${where}`;
            holders[name].set(value, { number, where });
        }
        return null;
    };
    const named = (at: number, ids: { readonly memoryId: string; readonly idempotencyKey: string }): string | null =>
        (given[at]!.memoryId !== undefined && given[at]!.memoryId !== ids.memoryId) || (given[at]!.idempotencyKey !== undefined && given[at]!.idempotencyKey !== ids.idempotencyKey)
            ? `the page ${atPlace(at)}, was given a memory id or a key the stop does not name for it` : null;
    if (stop !== null) {
        if (typeof stop.sourceDoc !== 'string' || !PDF_DOCUMENT_ID.test(stop.sourceDoc)) return 'the stop names no document id';
        // The stop's version and the version it closes, each null or of its grammar: a member missing -- as a store that drops a null
        // member leaves it -- is neither, and would have the stop resumed as a new version of the pages left, which the core would
        // retire the pages before by; a version's list holds every page given, and a version closes none.
        const { version, closes } = stop as { readonly version?: unknown; readonly closes?: unknown };
        if (version !== null) {
            const { id, pages: runs } = (typeof version === 'object' ? version : {}) as { readonly id?: unknown; readonly pages?: unknown };
            const list = typeof id === 'string' && DOCUMENT_VERSION.test(id) ? parsePageList(runs) : null;
            if (list === null) return version === undefined ? 'the stop names no version: null, or the version it was sent whole as' : 'the stop\'s version is no version: its id 32 lowercase hex, its pages a list of runs';
            const outside = given.findIndex((page) => !inPageList(list, page.number));
            if (outside >= 0) return `the page ${atPlace(outside)}, is not among the pages of the stop's version: the core would retire it`;
            if (closes !== null) return 'the stop is a version and names one it closes: closes is null for a version';
        } else if (closes !== null && (typeof closes !== 'string' || !DOCUMENT_VERSION.test(closes))) {
            return closes === undefined ? 'the stop names no version it closes: null, or its id' : 'the stop closes no version of its grammar: 32 lowercase hex';
        }
        const at = given.findIndex((page) => page.number === stop.page);
        if (at < 0) return 'the pages given hold no page the stop names';
        const before = given.filter((page) => page.number < stop.page);
        const ingested = Array.isArray(stop.ingested) ? stop.ingested : [];
        if (ingested.length !== before.length || ingested.some((admitted, i) => admitted?.number !== before[i]!.number)) {
            return 'the pages the stop names admitted are not the pages given before its page';
        }
        for (const [i, admitted] of ingested.entries()) {
            const where = `the stop's page admitted ${atPlace(i)}`;
            if (typeof admitted.jobId !== 'string' || !JOB_ID.test(admitted.jobId)) return `${where}: its job is no job's id`;
            const problem = named(given.indexOf(before[i]!), admitted) ?? claimed(where, admitted.number, admitted, true);
            if (problem !== null) return problem;
        }
        const problem = sharedJob(ingested, 'the stop\'s pages admitted') ?? named(at, stop) ?? claimed('the stop', stop.page, stop, true);
        if (problem !== null) return problem;
    }
    for (const [at, page] of given.entries()) {
        if (stop !== null && page.number <= stop.page) continue;
        const problem = claimed(`the page ${atPlace(at)}`, page.number, page, false);
        if (problem !== null) return problem;
    }
    return null;
}

/**
 * Why the pages a run admitted are not the document whole, or null, a page by its place: each page given admitted once, in its order, under
 * the memory id given it, each under a job of its own: a run returns as done, and the CLI forgets a plan, on this alone. ITS LIMIT: the pages
 * a stop names admitted are its word, never the core's: a caller's, or the CLI's plan's under a MAC of the machine's (commands/memories.ts).
 */
export function wholeProblem(pages: ReadonlyArray<string | DocumentPage>, admitted: readonly DocumentPageAdmitted[]): string | null {
    const given = numbered(pages);
    if (admitted.length !== given.length) return `${admitted.length} pages admitted of the ${given.length} given`;
    for (const [i, page] of given.entries()) {
        if (admitted[i]!.number !== page.number) return `the page ${atPlace(i)}, admitted under another number`;
        if (page.memoryId !== undefined && admitted[i]!.memoryId !== page.memoryId) return `the page ${atPlace(i)}, admitted under a memory id it was not given`;
    }
    return sharedJob(admitted, 'the pages admitted');
}

/** The schema a success answer is read against: an encrypted reply's plaintext, once opened; another's its body's. */
function readSchema(response: ClientResponse): Json | null {
    return (response.reply?.plaintext ?? response.schema) as Json | null;
}

/** Whether an operation answers a page, `{ data, nextCursor }`, as the schema its success is read against holds it (readSchema). */
export function answersPage(operation: ClientOperation): boolean {
    const response = operation.responses.find((r) => r.status === '200');
    let schema: Json | null | undefined = response === undefined ? null : readSchema(response);
    for (let hops = 0; schema !== null && typeof schema === 'object' && !Array.isArray(schema) && typeof schema.$ref === 'string' && hops < 8; hops++) schema = resolveSchema(schema.$ref);
    const properties = schema !== null && typeof schema === 'object' && !Array.isArray(schema) ? schema.properties : undefined;
    return properties !== null && typeof properties === 'object' && !Array.isArray(properties) && 'data' in properties && 'nextCursor' in properties;
}

function missingCredential(): GenesysBrainError {
    return refusedHere('credential_missing', 'reauthenticate', 'No credential to call with', 'the operation takes a session or an API key, and the client holds none');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A Date's instant in epoch milliseconds, read in RFC 9110's IMF-fixdate alone, a year from 1970 and a day of its month, or NaN: never in
 * the caller's time zone, as Date.parse reads a date with none. The twin of the Python SDK's _date_ms.
 */
function httpDateMs(value: string | null): number {
    const m = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\d{2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$/u.exec(value ?? '');
    if (m === null || Number(m[3]) < 1970) return Number.NaN;
    const parts = [Number(m[3]), MONTHS.indexOf(m[2]!), Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6])] as const;
    const at = Date.UTC(...parts);
    const back = new Date(at);
    const read = [back.getUTCFullYear(), back.getUTCMonth(), back.getUTCDate(), back.getUTCHours(), back.getUTCMinutes(), back.getUTCSeconds()];
    return read.every((part, i) => part === parts[i]) ? at : Number.NaN;
}

/** A Retry-After in whole seconds, as the core sends it, in milliseconds; null for none or another form. */
function retryAfterMs(value: string | null): number | null {
    if (value === null || !/^\d{1,6}$/.test(value)) return null;
    return Number(value) * 1000;
}

/**
 * A query's fields refused as the core refuses them before any statement, or null: each name one of the closed list its operation publishes
 * (x-gb-fields), unknown_field, none empty, malformed_parameter -- a job's, through the SDK, the CLI and the local MCP alike.
 */
export function fieldsRefused(operation: ClientOperation, fields: unknown): GenesysBrainError | null {
    if (operation.fields === null || !operation.inputs.some((input) => input.name === 'fields' && input.in === 'query')) return null;
    const names = String(fields).split(',');
    const code = names.some((name) => name === '') ? 'malformed_parameter' : names.some((name) => !operation.fields!.names.includes(name)) ? 'unknown_field' : null;
    return code === null ? null : new GenesysBrainError({
        code: 'invalid_request' satisfies RefusalCode, action: 'fix_request', retryable: false, status: null, title: 'A field off its closed list',
        detail: `${operation.operationId}'s fields: ${operation.fields.names.join(', ')}`, problem: { issues: [{ in: 'query', name: 'fields', code }] },
    });
}

/** What a call names no operation the core serves by: its place, the call's first argument, never what was written there. */
const NO_OPERATION = 'the call\'s first argument names no operation the core serves';

/** The operation an operationId names, an own member of the table alone: an object's own names -- toString, constructor -- are none. */
const operationOf = (operationId: unknown): ClientOperation | undefined =>
    (typeof operationId === 'string' && Object.hasOwn(OPERATIONS, operationId) ? OPERATIONS[operationId as OperationId] as ClientOperation : undefined);

/** The inputs the caller gave, held to the operation's: every one it requires, none it does not take, a path's held to its pattern. */
function inputsOf(operation: ClientOperation, given: Readonly<Record<string, unknown>>): Map<string, unknown> {
    const known = new Map(operation.inputs.map((input) => [input.name, input]));
    // An input it does not take named by its place among those given, never as written: a value pasted as a name among them.
    for (const [place, name] of Object.keys(given).entries()) {
        if (!known.has(name)) {
            throw refusedHere('invalid_request', 'fix_request', 'An input the operation does not take', `the input ${atPlace(place)}, is none ${operation.operationId} takes`, { nextStep: CLIENT_STEPS.input_unknown });
        }
    }
    const values = new Map<string, unknown>();
    for (const input of operation.inputs) {
        const value = given[input.name];
        if (input.in === 'reply') {
            // The client mints it for the call: one the caller gives would be a key whose private half the call does not hold.
            if (value !== undefined) {
                throw refusedHere('invalid_request', 'fix_request', 'An input the client mints for the call', `${operation.operationId}'s ${input.name} is minted for each call, never given`,
                    { nextStep: CLIENT_STEPS.input_minted });
            }
            continue;
        }
        if (value === undefined) {
            if (input.required) throw refusedHere('invalid_request', 'fix_request', 'An input the operation requires is missing', `${operation.operationId} requires ${input.name}`, { nextStep: CLIENT_STEPS.input_missing });
            continue;
        }
        if (input.in === 'path') checkPathValue(operation, input, value);
        if (input.in === 'key' && !isKeyHeld(value)) {
            throw refusedHere('invalid_request', 'fix_request', 'A key the client holds is required', `${operation.operationId}'s ${input.name} is a key held, never a JWK alone`, { nextStep: CLIENT_STEPS.key_not_held });
        }
        values.set(input.name, input.in === 'header' ? headerValue(operation, input, value) : value);
    }
    const fields = values.has('fields') ? fieldsRefused(operation, values.get('fields')) : null;
    if (fields !== null) throw fields;
    // A document's page beside an end user, refused here before any request as the core refuses it before any statement, and as a
    // document refuses an end user: a document is its app's.
    if (values.has('documentPage') && values.has('endUser')) {
        throw refusedHere('invalid_request', 'fix_request', 'A document\'s page names no end user', `${operation.operationId} takes documentPage or endUser, never both`, { nextStep: CLIENT_STEPS.page_beside_end_user });
    }
    // A sealed read's envelope binds the first Space its payload names: one that names none is refused here, before any key is used.
    const spaces = values.get('spaces');
    if (operation.body === 'sealed' && !['ingest', 'chat', 'history'].includes(operation.envelopeOp ?? '') && !(Array.isArray(spaces) && spaces.length > 0)) {
        const issue = payloadIssue(operation.envelopeOp as PayloadName, { path: '/spaces', code: 'payload_invalid' })!;
        throw refusedHere('invalid_request', 'fix_request', 'A sealed read names its Spaces', `${operation.operationId}'s spaces: ${issue.message}`, { nextStep: CLIENT_STEPS.spaces_missing, problem: { issues: [issue] } });
    }
    // Held to their published schema before they are sealed: an ingest's writing, publication, replacement and type; a search's Spaces, its
    // size, its fields, a closed list, and what it narrows to; a turn's speaker and its mark; every member of any other sealed payload, an
    // opened tool's call among them; and every member of the envelope's own. Any other member is the masker's to hold, its JSON aside.
    if (operation.body === 'sealed') {
        const held = SEALED_MEMBERS_HELD[operation.envelopeOp ?? ''] ?? null;
        for (const input of operation.inputs) {
            if (!values.has(input.name) || (input.in !== 'payload' && input.in !== 'envelope')) continue;
            const hold = input.in === 'envelope' || held === null || held.includes(input.name) ? heldToSchema : asJson;
            values.set(input.name, hold(operation, input, values.get(input.name)));
        }
    }
    // A JSON body that names a Space, every member given held to its published schema as it is sent: a Space's id of another form than
    // the server mints reaches no transport, as no sealed read's does. Any other body is the core's to hold, its JSON aside.
    if (operation.body === 'json') {
        const hold = namesSpace(operation) ? heldToSchema : asJson;
        for (const input of operation.inputs) if (input.in === 'body' && values.has(input.name)) values.set(input.name, hold(operation, input, values.get(input.name)));
    }
    return values;
}

/** The form of a Space's id as the server mints it, as a schema publishes it. */
const SPACE_FORM = MINTED_SPACE_ID.source;

/** Whether `schema`, each `$ref` in it followed once, holds the Space's form as a pattern. */
function holdsSpaceForm(schema: Json | undefined, followed: Set<string>): boolean {
    if (schema === null || typeof schema !== 'object') return false;
    if (Array.isArray(schema)) return schema.some((item) => holdsSpaceForm(item, followed));
    if (typeof schema.$ref === 'string') {
        if (followed.has(schema.$ref)) return false;
        followed.add(schema.$ref);
        return holdsSpaceForm(resolveSchema(schema.$ref), followed);
    }
    return schema.pattern === SPACE_FORM || Object.values(schema).some((member) => holdsSpaceForm(member, followed));
}

/** Whether an operation's JSON body names a Space, read once an operation: a member of the body whose schema holds the Space's form. */
const namingSpaces = new WeakMap<ClientOperation, boolean>();
function namesSpace(operation: ClientOperation): boolean {
    const known = namingSpaces.get(operation);
    if (known !== undefined) return known;
    const names = operation.inputs.some((input) => input.in === 'body' && holdsSpaceForm(input.schema as Json, new Set()));
    namingSpaces.set(operation, names);
    return names;
}

/** The members of an ingest's and a search's sealed payload held to their schemas before sealing; every member of any other's. */
const SEALED_MEMBERS_HELD: Readonly<Record<string, readonly string[]>> = {
    ingest: ['speaker', 'source', 'zone', 'publishToSpace', 'replaces', 'type'], search: ['spaces', 'limit', 'fields', 'writers', 'source', 'clear'], chat: ['speaker', 'clear'],
};

/** Whether an input is the speaker's zone, a write's payload's or a turn's header's. */
const isZoneInput = (input: ClientInput): boolean => input.name === 'zone' && (input.in === 'payload' || input.in === 'envelope');

/**
 * The machine's zone at an instant, as the core reads a speaker's (packages/masker-wire, isZone): its offset from UTC in whole minutes east,
 * never a zone's name. Written from 0, so that UTC's is 0 and never the -0 no header's canonical JSON holds.
 */
const zoneAt = (instant: number): number => 0 - new Date(instant).getTimezoneOffset();

/**
 * A sealed payload as the client writes it: beside a search's mark, as many zeros as bring its names' JSON to CLEAR_WIDTH bytes (`pad`),
 * so that the envelope is as long whatever names are marked. A name past its bytes, or holding a control character or half a surrogate
 * pair, which JSON writes long and the masker refuses, is refused here before anything is sealed.
 */
function padded(operation: ClientOperation, payload: Record<string, unknown>): Record<string, unknown> {
    if (payload.clear === undefined) return payload;
    const bytes = (text: string) => new TextEncoder().encode(text).length;
    const room = CLEAR_WIDTH - bytes(JSON.stringify(payload.clear));
    if (room < 0 || (payload.clear as readonly string[]).some((name) => bytes(name) > CLEAR_NAME_BYTES || /[\p{Cc}\p{Cs}]/u.test(name))) {
        const issue = markIssue('invalid');
        throw refusedHere('clear_refused', 'fix_request', 'A mark past its width', `${operation.operationId}'s clear: ${issue.message}`, { nextStep: CLIENT_STEPS.mark_past_width, problem: { issues: [issue] } });
    }
    return { ...payload, pad: '0'.repeat(room) };
}

/**
 * A value's JSON as JSON writes it as itself, each member read once, as the Python SDK's json: a text, a finite number, a truth value, null,
 * a list or an object (an object's, or of no prototype) of them, an object's member undefined no member; any other a TypeError, a toJSON read
 * nowhere. Each input is written by it once (asJson), a body or a payload of what it wrote by the platform's writer: none checked twice.
 */
function jsonText(value: unknown): string {
    const write = (item: unknown, member: boolean): string | undefined => {
        if (typeof item === 'string' || typeof item === 'boolean' || item === null || (typeof item === 'number' && Number.isFinite(item))) return JSON.stringify(item);
        if (item === undefined && member) return undefined;
        if (Array.isArray(item)) {
            const items: string[] = [];
            for (let at = 0, length = item.length; at < length; at++) items.push(write(item[at], false) as string);
            return `[${items.join(',')}]`;
        }
        if (![Object.prototype, null].includes(Object.getPrototypeOf(item))) throw new TypeError('a value JSON does not write as itself');
        const members: string[] = [];
        for (const name of Object.keys(item as object)) {
            const written = write((item as Readonly<Record<string, unknown>>)[name], true);
            if (written !== undefined) members.push(`${JSON.stringify(name)}:${written}`);
        }
        return `{${members.join(',')}}`;
    };
    return write(value, false) as string;
}

/**
 * A member of a JSON body or a sealed payload handed back as it will be sent: its JSON, written once and read back, which no getter or later
 * change of the caller's moves. One JSON cannot write as itself (jsonText) is refused by its name and the cause's step, never its value.
 */
function asJson(operation: ClientOperation, input: ClientInput, value: unknown, code: 'invalid_request' | 'clear_refused' = 'invalid_request'): Json {
    try {
        return JSON.parse(jsonText(value)) as Json;
    } catch {
        throw refusedHere(code, 'fix_request', 'An input that is not JSON', `${operation.operationId}'s ${input.name}: a JSON value`, { nextStep: CLIENT_STEPS.input_not_json });
    }
}

/**
 * A member held to its published schema before it is sealed or sent, and handed back as it will be (asJson): a sealed payload's and a body's
 * naming a Space. The refusal names where it is off and the form that stands there, never a value: of a sealed payload by the issue, and in
 * the words, that the masker refuses the same with (packages/surface/src/payloadForms.ts), a mark's by the core's code, clear_refused.
 */
function heldToSchema(operation: ClientOperation, input: ClientInput, value: unknown): Json {
    const code = input.name === 'clear' ? 'clear_refused' : 'invalid_request';
    const sent = asJson(operation, input, value, code);
    const errors = validate(sent, input.schema as Json, resolveSchema, `$.${input.name}`, 0, false);
    if (errors.length === 0) return sent;
    const issue = operation.body === 'sealed' ? sealedIssue(operation.envelopeOp as PayloadName, input.name, sent, input.schema as Json) : null;
    const words = issue === null ? errors.slice(0, 3).join('; ') : issue.path === `/${input.name}` && issue.position === undefined ? issue.message : `${issue.path}: ${issue.message}`;
    throw refusedHere(code, 'fix_request', 'An input off its declared schema', `${operation.operationId}'s ${input.name}: ${words}`,
        { nextStep: CLIENT_STEPS.input_off_schema, ...(issue === null ? {} : { problem: { issues: [issue] } }) });
}

/** Where a sealed payload's member is off its published schema, as the masker's reader says it, a consent whole, of two forms and no other; null for an input no payload holds, the header's own. */
function sealedIssue(of: PayloadName, name: string, sent: Json, schema: Json): { readonly path: string; readonly code: string; readonly message: string; readonly position?: number } | null {
    const place = payloadPlace(of, { [name]: sent }, (name === 'consent' ? null : inside(name, faultIn(sent, schema, resolveSchema))) ?? { at: [name] });
    if (place.path === '') return null;
    return name === 'clear' ? { message: '', ...markIssue('invalid') } : payloadIssue(of, place);
}

/**
 * A header's value as the client sends it, or its refusal before any request: visible ASCII with no white space around it, and its
 * declared grammar -- the operation's key refused by its name, malformed_idempotency_key, as the core refuses it --; on a sealed operation
 * a quoted key in its bare spelling, the envelope's idk. The value is never named in the refusal, its input alone.
 */
function headerValue(operation: ClientOperation, input: ClientInput, value: unknown): string {
    const pattern = (input.schema as { readonly pattern?: unknown }).pattern;
    const grammar = typeof pattern === 'string' ? new RegExp(pattern, 'u') : null;
    if (input.name === 'idempotencyKey' && !(typeof value === 'string' && grammar?.test(value) === true)) {
        throw refusedHere('malformed_idempotency_key', 'fix_request', 'The Idempotency-Key is malformed', `${operation.operationId}'s idempotencyKey is a lowercase UUIDv4`);
    }
    if (typeof value !== 'string' || !HEADER_VALUE.test(value)) {
        throw refusedHere('invalid_request', 'fix_request', 'A header value the client cannot send',
            `${operation.operationId}'s ${input.name} is visible ASCII, with no control character and no white space around it`, { nextStep: CLIENT_STEPS.header_off_form });
    }
    if (grammar !== null && !grammar.test(value)) {
        throw refusedHere('invalid_request', 'fix_request', 'A header value outside its declared grammar', `${operation.operationId}'s ${input.name}`, { nextStep: CLIENT_STEPS.header_off_form });
    }
    if (operation.body !== 'sealed' || input.name !== 'idempotencyKey') return value;
    return value.length >= 2 && value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value;
}

function isKeyHeld(value: unknown): value is KeyHeld {
    return value !== null && typeof value === 'object' && 'privateKey' in value && 'publicJwk' in value && 'thumbprint' in value;
}

/**
 * A path parameter held to its pattern before any request, refused under the name it was called by, the operation's own unless given, with
 * the form it takes and never its value.
 */
function checkPathValue(operation: ClientOperation, input: ClientInput, value: unknown, called: string = operation.operationId): void {
    const schema = input.schema as { readonly pattern?: string };
    if (typeof value !== 'string' || (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(value))) {
        const form = schema.pattern === undefined ? 'a string' : `a string that matches ${schema.pattern}`;
        throw refusedHere('invalid_request', 'fix_request', 'A path parameter outside its grammar', `${called}'s ${input.name}: ${form}`, { nextStep: CLIENT_STEPS.path_off_grammar });
    }
}

/** The request's target: the path with its parameters, and the query the caller gave, in the declaration's order. */
function targetOf(operation: ClientOperation, values: ReadonlyMap<string, unknown>): string {
    const path = operation.path.replace(/\{([A-Za-z]+)\}/g, (_, name: string) => encodeURIComponent(String(values.get(name))));
    const query = operation.inputs
        .filter((input) => input.in === 'query' && values.has(input.name))
        .map((input) => `${encodeURIComponent(input.name)}=${encodeURIComponent(String(values.get(input.name)))}`);
    return query.length === 0 ? path : `${path}?${query.join('&')}`;
}

/**
 * The members of a problem the declaration names (SCHEMAS.Problem): what a refusal keeps of the problem the core sent, each as it came.
 * Another is taken and left out: a peer that named one as the client's own -- a stop, a recovery -- would have its word read as the client's.
 */
const PROBLEM_MEMBERS: ReadonlySet<string> = new Set(Object.keys((SCHEMAS.Problem as { readonly properties: Readonly<Record<string, unknown>> }).properties));

/**
 * A refusal as the core sent it, or the client's own of an answer it cannot take. A JSON object of any media type is held to the problem
 * (RFC 9457) as an answer is to its schema, and to the answer's status, BEFORE ANY MEMBER IS READ, or it sets nothing: response_invalid. Then
 * it is read as it says, its code any of the grammar, its step the one it carries, an action this client does not know as none; no JSON object
 * is read by its status alone.
 */
function problemOf(answer: Answer): Omit<GenesysBrainErrorInit, 'exhausted'> {
    const requestId = requestIdOf(answer.headers);
    let problem: Record<string, unknown> | null = null;
    try {
        const parsed = answerJson(answer.text);
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) problem = parsed as Record<string, unknown>;
    } catch {
        problem = null;
    }
    if (problem === null) {
        const server = answer.status >= 500;
        return {
            code: (server ? 'unavailable' : 'unexpected_answer') satisfies RefusalCode, action: server ? 'retry' : 'none', retryable: server, status: answer.status,
            title: 'The core\'s answer is not a problem', detail: `status ${answer.status}`, requestId, ...(server ? { nextStep: CLIENT_STEPS.front_unavailable } : {}),
        };
    }
    const fault = problemFault(problem, answer.status);
    if (fault !== null) {
        return {
            code: 'response_invalid' satisfies RefusalCode, action: 'none', retryable: false, status: null, title: 'The core\'s refusal does not hold its declared problem',
            detail: `status ${answer.status}: ${fault}`, requestId,
        };
    }
    return {
        code: problem.code as string, action: ACTIONS.find((action) => action === problem.action) ?? 'none', retryable: problem.retryable === true, status: answer.status,
        title: problem.title as string, detail: typeof problem.detail === 'string' ? problem.detail : null, requestId,
        ...(typeof problem.nextStep === 'string' ? { nextStep: problem.nextStep } : {}),
        problem: Object.fromEntries(Object.entries(problem).filter(([name]) => PROBLEM_MEMBERS.has(name))),
    };
}

/**
 * Why a JSON object is no problem the client reads, or null: off what the declared schema asks of one, opened -- its errors counted, never
 * quoted, since the validator's words quote the values it refused -- or its status not the answer's.
 */
function problemFault(problem: Record<string, unknown>, status: number): string | null {
    const errors = validate(problem as Json, READ_SCHEMAS.Problem as Json, resolveRead);
    if (errors.length > 0) return `a problem ${offSchema(errors)}`;
    if (problem.status !== status) return 'a problem whose status is not the answer\'s';
    return null;
}
