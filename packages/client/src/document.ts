// A document ingested page by page, as a client sends it: one sealed envelope a page, on the sealed ingest route, in the pages' order,
// each sealed when it is sent and again for each attempt, for an envelope lives 60 s. A page is never split, for the core keeps the
// newer of two envelopes of one page; every page is read before any is sealed, so that no page past MAX_CONTENT_UNITS, a page's one
// bound, which the client counts, leaves a document half sent; the masker reads one past its model's tokens whole. A page keeps its memory
// id and its Idempotency-Key across its attempts, so that an attempt after a lost answer is the same request; what an answer leads to
// is read off its status and the problem's `retryable` and `action`, never off a list of codes, so that a code added later is handled
// by what it says of itself. The transport and the clock are the caller's, so that the package stays on WebCrypto alone and a suite
// runs the flow on fakes: nothing here sleeps, sets a timer or reads the time. docs/architecture/formats/client.md is the normative text
// ("A document, page by page", "A memory id"); the Python twin is packages/anchor/python/genesysbrain_client/document.py, both held
// to the `document` part of packages/client/vectors.json, and the flow's lessons are document.test.ts's.

import { canonicalJson } from '../../anchor/src/canonicalJson.ts';
import {
    CLIENT_MEMORY_ID, DOCUMENT_PAGE_HEADER, DOCUMENT_VERSION, MAX_CONTENT_UNITS, MAX_PAGE_LIST_RUNS, MAX_PAGE_NUMBER, PAGES_FOLLOW, PAGES_FOLLOW_HEADER, PDF_DOCUMENT_ID, SOURCES, SPEAKERS,
    documentPageText, inPageList, newMemoryId, pageListOf, parsePageList, type PageList, type Source, type Speaker,
} from '../../masker-wire/src/index.ts';
import { IDEMPOTENCY_KEY } from '../../seal/src/formats.ts';
import { htuOf } from '../../seal/src/htu.ts';
import { sealEnvelope, type IngressKey } from './envelope.ts';
import type { KeyHeld } from './keys.ts';
import { envelopeProof } from './proofs.ts';

/** The longest content a page holds, in UTF-16 code units, a string's `length`: the masker's bound, read where the masker declares it. */
export { MAX_CONTENT_UNITS };

/** The largest page number the core's column holds, read where the masker declares it with the page's grammar. */
export { MAX_PAGE_NUMBER };

/** The most runs of pages a version's list holds, read where the masker declares it with the list's grammar. */
export { MAX_PAGE_LIST_RUNS };

/** The most sends of one page, its first among them, unless the caller sets another budget. */
export const DEFAULT_MAX_ATTEMPTS = 5;

/** The wait before a retry whose answer carries no Retry-After in whole seconds, in milliseconds, unless the caller sets another. */
export const DEFAULT_RETRY_DELAY_MS = 1_000;

/**
 * Unicode's White_Space, its 25 code points (PropList.txt, a property no version has moved since 6.1): a page of these alone, or of no
 * character, is empty, and is sent with the empty content. A list of its own, never a pattern's `\s`, which takes U+FEFF too, nor
 * Python's isspace(), which takes the four separators U+001C to U+001F: the two clients read one set, the vectors'.
 */
export const WHITE_SPACE: readonly number[] = Object.freeze([
    0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x0085, 0x00a0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006,
    0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);

const DELAY_SECONDS = /^[0-9]+$/;

/** A page as the caller hands it when it gives more than its text. */
export type DocumentPage = {
    /** The page's text, in clear for the masker alone. */
    readonly content: string;
    /** Its number, from 1: the page before's plus one unless given, the first page's 1. */
    readonly number?: number;
    /**
     * Its memory id, 32 lowercase hex of a client's form, its first digit 0 to 7 (masker-wire, CLIENT_MEMORY_ID): a new random one
     * unless given, as a resumption gives the one an error named. One of the reserved form, 8 to f, the core's own, is a TypeError
     * before anything is sealed.
     */
    readonly memoryId?: string;
    /** Its Idempotency-Key: a new random UUID unless given, as a resumption gives the one an error named. */
    readonly idempotencyKey?: string;
};

/**
 * A version of a document sent whole: its id, 32 lowercase hex, 16 random bytes the client mints for the version, and the list of its
 * pages, as runs (`1-3,5-8`), in the one spelling of masker-wire's parsePageList. Every page of the version carries both, a
 * resumption's among them: a stop names the version, and the resumption gives it back.
 */
export type DocumentVersion = { readonly id: string; readonly pages: string };

/** A request as the caller's transport sends it, to `target` at the origin the envelope's proof names. */
export type DocumentRequest = {
    readonly method: 'POST';
    /** The route's path, as the proof's `htu` names it after the origin. */
    readonly target: string;
    /** Content-Type, Authorization, Idempotency-Key, GB-Envelope-Proof and GB-Document-Page, by their lowercase names, and GB-Pages-Follow on a page that others follow. */
    readonly headers: Readonly<Record<string, string>>;
    /** The compact envelope. */
    readonly body: string;
};

/** An answer as the caller's transport hands it back: its status, its headers by their names in any case or as fetch's Headers, and its JSON body parsed, or null. */
export type DocumentAnswer = {
    readonly status: number;
    readonly headers: Readonly<Record<string, string>> | { get(name: string): string | null };
    readonly body: unknown;
};

/** What ingestDocument takes. */
export type DocumentIngest = {
    /** The profile's endpoint, a canonical origin: what each envelope's proof names in its `htu`. */
    readonly origin: string;
    readonly projectId: string;
    readonly spaceId: string;
    /** The bound session's bearer the client calls with. */
    readonly bearer: string;
    /** The client's ES256 key the session is bound to: it signs each envelope's GB-Envelope-Proof. */
    readonly clientKey: KeyHeld;
    /** The masker's ingress key, as the anchor's verifier returned it. */
    readonly ingressKey: IngressKey;
    /** The document's id, `pdf_` and 16 lowercase hex, the same for every version of the document: newDocumentId mints one. */
    readonly sourceDoc: string;
    /** The pages, in their order: each its text, or a DocumentPage. */
    readonly pages: ReadonlyArray<string | DocumentPage>;
    /**
     * The pages are a version of the document, whole, or what is left of it after a stop with `version`: each page carries the version's
     * list and id, so that the core retires the writer's rows outside the list (tools/sealed/documentVersions.test.ts), and writes every
     * page of it or none: one refused ends every page's job `refused`, or its own alone where a newer version is written first, which ends
     * the others with nothing written. False unless given, null as false: the pages given supersede their own pages alone, as a page sent
     * again does, and carry no version.
     */
    readonly whole?: boolean;
    /**
     * The version a stop named (DocumentStopped.version), given back with `whole: true` to resume it: the pages given are then its own
     * from the first one given to its end, none skipped, each given its number past a gap, for a resumption never renumbers a page. Not
     * given, or null, a document sent whole is a new version: the client mints its id and lists the pages given (`1,3-4` for 1, 3 and 4).
     */
    readonly version?: DocumentVersion | null;
    /**
     * The id of the version open on the document that the pages close: the openVersion of the PageRefused a 409 version_open stopped the
     * document with, given back with the pages from the one it names, on every page's provenance, for the core admits a page sent alone
     * that names the version open on its document, closing it. Only for pages sent alone; not given, or null, the pages close nothing.
     */
    readonly closes?: string | null;
    /**
     * Whether other pages of the document follow the last one given, sent by a later call. Each page sent alone but a call's last says that others
     * follow it (masker-wire, PAGES_FOLLOW_HEADER), and the core asks for the document's brief after the one that says nothing: with this, a call's
     * last page says it too, a resumption's where it is given again. Only for pages sent alone, for a version sent whole holds the list of its
     * pages; false unless given, null as false.
     */
    readonly pagesFollow?: boolean | null;
    /**
     * The writer's option to publish the document to its Space, as one memory's ingest asks it: every page's payload then carries
     * `publishToSpace: true`, for the core holds a document to the publication its pages ask, all alike. False unless given.
     */
    readonly publishToSpace?: boolean;
    /**
     * Who spoke the pages and what they are, of SPEAKERS and SOURCES, as one memory's ingest declares them: every page's payload carries
     * each given, for the core refuses a page that declares otherwise than its version's. Unless given, or null, the door's default.
     */
    readonly speaker?: Speaker | null;
    readonly source?: Source | null;
    /** The caller's transport: one request, its answer. */
    readonly send: (request: DocumentRequest) => Promise<DocumentAnswer>;
    /**
     * Told each page as it was accepted, before the next is sealed: what it throws ends the document there, and is the caller's own, no stop.
     * The CLI's alone (packages/sdk/src/client.ts, PAGE_TAKEN), which the Python twin has none of.
     */
    readonly accepted?: (page: PageIngested) => void;
    /** The caller's wait, in milliseconds, before a retry. */
    readonly wait: (ms: number) => Promise<void>;
    /** The client's clock, in epoch milliseconds: each envelope's `iat` is its second when the envelope is sealed. */
    readonly now: () => number;
    /** The most sends of one page, its first among them: DEFAULT_MAX_ATTEMPTS unless given. */
    readonly maxAttempts?: number;
    /** The wait before a retry whose answer carries no Retry-After in whole seconds: DEFAULT_RETRY_DELAY_MS unless given. */
    readonly retryDelayMs?: number;
};

/**
 * A page the core accepted: its job, whether that job was the first time's, the sends it took, and the document and the version its 202
 * named it received into -- a version of 0 a page that none took --, both where the 202 named them.
 */
export type PageIngested = {
    readonly number: number;
    readonly memoryId: string;
    readonly idempotencyKey: string;
    readonly jobId: string;
    readonly repeated: boolean;
    readonly attempts: number;
    readonly documentId?: string;
    readonly version?: number;
};

export type DocumentIngested = {
    readonly sourceDoc: string;
    /** The version the pages carried, the one given or the one the client minted; null for a document not sent whole. */
    readonly version: DocumentVersion | null;
    readonly pages: readonly PageIngested[];
};

/** Why the client refuses a page before it sends anything: past the bound, or holding text no row can hold. */
export type PageProblem = { readonly page: number; readonly reason: 'too_long' | 'unstorable_text'; readonly units: number };

const SAID: Readonly<Record<PageProblem['reason'], (problem: PageProblem) => string>> = {
    too_long: (p) => `page ${p.page} is ${p.units} UTF-16 code units, past the bound of ${MAX_CONTENT_UNITS}`,
    unstorable_text: (p) => `page ${p.page} holds text no row can hold, a NUL or an unpaired surrogate`,
};

/** Pages the client refuses before it seals or sends any page of the document: nothing of it was sent, and what to do is the caller's. */
export class PageUnsendable extends Error {
    /** The first page refused, its reason and its length in UTF-16 code units. */
    readonly page: number;
    readonly reason: PageProblem['reason'];
    readonly units: number;
    /** The bound a page's content is held to: MAX_CONTENT_UNITS. */
    readonly bound: number;
    /** Every page refused, in the document's order. */
    readonly pages: readonly PageProblem[];
    constructor(pages: readonly PageProblem[]) {
        const first = pages[0] as PageProblem;
        super(`nothing of the document was sent: ${pages.map((p) => SAID[p.reason](p)).join('; ')}`);
        this.name = 'PageUnsendable';
        this.page = first.page;
        this.reason = first.reason;
        this.units = first.units;
        this.bound = MAX_CONTENT_UNITS;
        this.pages = Object.freeze(pages.map((p) => Object.freeze({ ...p })));
    }
}

/** Where a document stopped: the page, what it was sent with, its sends, the pages accepted before it, the version they carried, the one they closed and what they declared. */
type Stop = {
    readonly page: number; readonly memoryId: string; readonly idempotencyKey: string; readonly attempts: number; readonly ingested: readonly PageIngested[];
    readonly version: DocumentVersion | null; readonly closes: string | null; readonly speaker: Speaker | null; readonly source: Source | null;
};

/**
 * The document stopped at a page: those before it accepted, those after it never sent, and the page not accepted as far as the client
 * knows -- a page whose answer was lost, sent again with its number, memory id and key, is answered with the job of the first time. A
 * resumption gives back this error's `version` with `whole: true`, or its `closes`, which the key's request holds in the page's payload.
 */
export class DocumentStopped extends Error {
    readonly page: number;
    readonly memoryId: string;
    readonly idempotencyKey: string;
    /** The sends of the page, the last among them. */
    readonly attempts: number;
    /** The pages accepted before it, in their order. */
    readonly ingested: readonly PageIngested[];
    /** The version the pages carried, which the resumption gives back; null for a document not sent whole. */
    readonly version: DocumentVersion | null;
    /** The version the pages closed, `closes` as the call gave it, which the resumption gives back; null for pages that close none. */
    readonly closes: string | null;
    /** The speaker and the source every page declared, `speaker` and `source` as the call gave them, which the resumption gives back; null for none. */
    readonly speaker: Speaker | null;
    readonly source: Source | null;
    constructor(message: string, stop: Stop, options?: ErrorOptions) {
        super(message, options);
        this.name = 'DocumentStopped';
        this.page = stop.page;
        this.memoryId = stop.memoryId;
        this.idempotencyKey = stop.idempotencyKey;
        this.attempts = stop.attempts;
        this.ingested = stop.ingested;
        this.version = stop.version;
        this.closes = stop.closes;
        this.speaker = stop.speaker;
        this.source = stop.source;
    }
}

/**
 * A page refused by an answer that is no acceptance, no retry and no reseal: its status; the problem's code, null when it names none; and
 * its `openVersion`, the version open on the document that refused a page sent alone, null when it holds none of a version's grammar --
 * read off the answer, never off its code, so that the pages sent again from this one with `closes` that id close the version.
 */
export class PageRefused extends DocumentStopped {
    readonly status: number;
    readonly code: string | null;
    readonly openVersion: string | null;
    constructor(stop: Stop, status: number, code: string | null, openVersion: string | null = null) {
        super(`page ${stop.page} was refused: ${status} ${code ?? '(no code)'}${openVersion === null ? '' : `, version ${openVersion} open on its document`}`, stop);
        this.name = 'PageRefused';
        this.status = status;
        this.code = code;
        this.openVersion = openVersion;
    }
}

/** A page whose budget of attempts was spent on retries and reseals: the last answer's status and code. */
export class PageAttemptsSpent extends DocumentStopped {
    readonly status: number;
    readonly code: string | null;
    constructor(stop: Stop, status: number, code: string | null) {
        super(`page ${stop.page} spent its ${stop.attempts} attempts, the last answered ${status} ${code ?? '(no code)'}`, stop);
        this.name = 'PageAttemptsSpent';
        this.status = status;
        this.code = code;
    }
}

const hexOf = (bytes: Uint8Array): string => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** A new document id, `pdf_` and 8 random bytes in lowercase hex: never derived from the document's name or content, which the core holds in clear. */
export function newDocumentId(): string {
    return `pdf_${hexOf(globalThis.crypto.getRandomValues(new Uint8Array(8)))}`;
}


/** A new version's id, 16 random bytes in lowercase hex: it names the version and orders nothing, so nothing of the clock is in it. */
export const newVersionId = (): string => hexOf(globalThis.crypto.getRandomValues(new Uint8Array(16)));

/** Whether a text holds what no row can hold: a NUL, or a surrogate that is not half of a pair (services/core/src/ingest/contract.ts). */
function holdsUnstorableText(text: string): boolean {
    for (let i = 0; i < text.length; i++) {
        const unit = text.charCodeAt(i);
        if (unit === 0 || (unit >= 0xdc00 && unit <= 0xdfff)) return true;
        if (unit >= 0xd800 && unit <= 0xdbff) {
            const next = text.charCodeAt(i + 1);
            if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
            i++;
        }
    }
    return false;
}

function refuse(message: string): never {
    throw new TypeError(message);
}

const WHITE: ReadonlySet<number> = new Set(WHITE_SPACE);

/** Whether a page is empty: no character, or white space alone (WHITE_SPACE), read a code point at a time. */
function isEmpty(text: string): boolean {
    for (const character of text) if (!WHITE.has(character.codePointAt(0) as number)) return false;
    return true;
}

type Planned = { readonly number: number; readonly content: string; readonly memoryId: string; readonly idempotencyKey: string };

/**
 * A page's payload, its canonical JSON; a published document's with `"publishToSpace":true` where its name sorts, after the provenance
 * and before the declared `source` and `speaker`: canonicalJson holds no boolean, and these are the bytes a canonical writer of `true`
 * writes (docs/architecture/formats/client.md, "A document, page by page").
 */
function pagePayload(members: { readonly memoryId: string; readonly content: string; readonly provenance: object }, publish: boolean, declared: object): string {
    const written = canonicalJson(declared).slice(1, -1);
    return `${canonicalJson(members).slice(0, -1)}${publish ? ',"publishToSpace":true' : ''}${written === '' ? '' : `,${written}`}}`;
}

/**
 * The pages with their numbers, memory ids and keys, each held to its grammar, a memory id to a client's form: a request of another
 * shape is a TypeError, before anything is sealed.
 */
function planned(pages: DocumentIngest['pages']): Planned[] {
    if (!Array.isArray(pages) || pages.length === 0) refuse('a document is one page at least');
    const out: Planned[] = [];
    let previous = 0;
    for (const entry of pages as ReadonlyArray<string | DocumentPage>) {
        const page: DocumentPage = typeof entry === 'string' ? { content: entry } : entry;
        if (page === null || typeof page !== 'object' || typeof page.content !== 'string') refuse(`the page after page ${previous} is no text, nor an object with its text in content`);
        const number = page.number ?? previous + 1;
        if (!Number.isSafeInteger(number) || number <= previous || number > MAX_PAGE_NUMBER) {
            refuse(`the page after page ${previous} is numbered off its form: a page's number is whole, past the one before, at most ${MAX_PAGE_NUMBER}`);
        }
        const memoryId = page.memoryId ?? newMemoryId();
        if (typeof memoryId !== 'string' || !CLIENT_MEMORY_ID.test(memoryId)) refuse(`page ${number}: a memory id is 32 lowercase hex, its first digit 0 to 7, a client's form`);
        const idempotencyKey = page.idempotencyKey ?? globalThis.crypto.randomUUID();
        if (typeof idempotencyKey !== 'string' || !IDEMPOTENCY_KEY.test(idempotencyKey)) refuse(`page ${number}: an idempotency key is a lowercase UUIDv4, unquoted`);
        out.push({ number, content: isEmpty(page.content) ? '' : page.content, memoryId, idempotencyKey });
        previous = number;
    }
    if (new Set(out.map((p) => p.memoryId)).size !== out.length) refuse('two pages hold one memory id');
    if (new Set(out.map((p) => p.idempotencyKey)).size !== out.length) refuse('two pages hold one idempotency key');
    return out;
}

/**
 * What keeps the pages given from being a version's pages from the first one given to the list's end, or null: a page given outside the
 * list, one of the list skipped between two given, or the pages given ending before its last. Read run by run, never page by page, for a
 * list of one run may hold two billion pages (the vectors' version of 1-2147483647).
 */
function versionGap(version: DocumentVersion, list: PageList, numbers: readonly number[]): string | null {
    type Run = PageList[number];
    let run = 0;
    let previous = 0;
    for (const number of numbers) {
        if (!inPageList(list, number)) return `page ${number} is not among the pages of its version, ${version.pages}`;
        if (previous > 0) {
            // The list's page after the page before: the next number within its run, or the next run's first. The page before is in
            // the list and the pages given increase, so its run is found by walking the runs once; and it is not the list's last, for
            // the page given after it is in the list and past it.
            while ((list[run] as Run)[1] < previous) run++;
            const after = previous < (list[run] as Run)[1] ? previous + 1 : (list[run + 1] as Run)[0];
            if (number !== after) return `page ${after} of its version, ${version.pages}, is skipped between page ${previous} and page ${number}`;
        }
        previous = number;
    }
    const last = (list.at(-1) as Run)[1];
    return previous === last ? null : `the pages given end at page ${previous}, before the last page of their version, ${version.pages}`;
}

/** How many runs of consecutive numbers the pages given make: each page not the one before's plus one starts one. */
const runsOf = (numbers: readonly number[]): number => numbers.filter((number, i) => i === 0 || number !== (numbers[i - 1] as number) + 1).length;

/**
 * The version the pages carry, each held to its grammar: a request of another shape is a TypeError, before anything is sealed. The
 * version given, copied, when it resumes one; a new one for a document sent whole, its id minted and its list the pages given; null
 * for a document not sent whole.
 */
function versionOf(whole: boolean, given: unknown, pages: readonly Planned[]): DocumentVersion | null {
    const numbers = pages.map((page) => page.number);
    if (given !== undefined && given !== null) {
        if (!whole) refuse('a version is given only with whole: true, to resume the version of a document sent whole that a stop named');
        if (typeof given !== 'object') refuse('a version is an object, its id and its pages, as a stop names it');
        const { id, pages: text } = given as { readonly id?: unknown; readonly pages?: unknown };
        if (typeof id !== 'string' || !DOCUMENT_VERSION.test(id)) refuse('a version\'s id is 32 lowercase hex');
        const list = parsePageList(text);
        if (list === null) refuse(`a version's pages are a list of runs, 1-3,5-8, in its one spelling, ${MAX_PAGE_LIST_RUNS} runs at most`);
        const version: DocumentVersion = Object.freeze({ id, pages: text as string });
        const gap = versionGap(version, list, numbers);
        if (gap !== null) refuse(`${gap}: with a version, the pages given are its own from the first one given to its last, none skipped, each given its number past a gap`);
        return version;
    }
    if (!whole) return null;
    const list = pageListOf(numbers);
    if (list === null) {
        refuse(`a document sent whole lists its pages in ${MAX_PAGE_LIST_RUNS} runs of consecutive numbers at most, and the pages given make ${runsOf(numbers)}: `
            + 'the pages missing between them, sent empty, join the runs');
    }
    return Object.freeze({ id: newVersionId(), pages: list });
}

/**
 * The version the pages close, held to its grammar: a request of another shape is a TypeError, before anything is sealed. Null when none
 * is given; only for pages sent alone, never with whole nor with a version; a version's id, 32 lowercase hex.
 */
function closesOf(whole: boolean, version: unknown, given: unknown): string | null {
    if (given === undefined || given === null) return null;
    if (whole || (version !== undefined && version !== null)) refuse('closes is given only with pages sent alone, never with whole: true nor with a version');
    if (typeof given !== 'string' || !DOCUMENT_VERSION.test(given)) refuse('closes is a version\'s id, 32 lowercase hex');
    return given;
}

/** Whether the last page given says that others follow it, held to its form: only for pages sent alone, never with whole, whose pages name their list. */
function followOf(whole: boolean, given: unknown): boolean {
    const follow = given ?? false;
    if (typeof follow !== 'boolean') refuse('pagesFollow is true or false');
    if (follow && whole) refuse('pagesFollow is given only with pages sent alone, never with whole: true');
    return follow;
}

/** Every page the client refuses before it sends anything, in their order: past the bound first, then text no row can hold. An empty page is sent. */
function problemsOf(pages: readonly Planned[]): PageProblem[] {
    const problems: PageProblem[] = [];
    for (const { number, content } of pages) {
        const units = content.length;
        const reason = units > MAX_CONTENT_UNITS ? 'too_long' : holdsUnstorableText(content) ? 'unstorable_text' : null;
        if (reason !== null) problems.push({ page: number, reason, units });
    }
    return problems;
}

/** A header's value by its name in any case, the first one of that name, or what fetch's Headers gives for it; undefined when none. */
function headerOf(headers: unknown, name: string): unknown {
    if (headers === null || typeof headers !== 'object') return undefined;
    if (typeof (headers as { get?: unknown }).get === 'function') return (headers as { get(name: string): string | null }).get(name) ?? undefined;
    for (const [key, value] of Object.entries(headers)) if (key.toLowerCase() === name) return value;
    return undefined;
}

/** The wait a retryable answer asks for: its Retry-After in whole seconds, spaces and tabs around it aside; any other form, or none, the default. */
function retryDelayOf(headers: unknown, fallback: number): number {
    const value = headerOf(headers, 'retry-after');
    if (typeof value !== 'string') return fallback;
    // The end's run tried where it begins alone: tried from each of its places, a long run costs its length squared.
    const seconds = value.replace(/^[ \t]+|(?<=[^ \t])[ \t]+$/g, '');
    return DELAY_SECONDS.test(seconds) ? Number(seconds) * 1000 : fallback;
}

type Next =
    | { readonly kind: 'accepted'; readonly jobId: string; readonly repeated: boolean; readonly received: { readonly documentId: string; readonly version: number } | null }
    | { readonly kind: 'retry'; readonly waitMs: number; readonly code: string | null }
    | { readonly kind: 'reseal'; readonly code: string | null }
    | { readonly kind: 'refused'; readonly code: string | null; readonly openVersion: string | null };

/**
 * What an answer leads to, by its status and the problem's members, never by its code: a 202 with its job, retryable, reseal, or
 * refused, with the version the problem names open on the document when it names one of a version's grammar.
 */
function nextOf(answer: DocumentAnswer, fallbackMs: number): Next {
    const body = answer.body !== null && typeof answer.body === 'object' && !Array.isArray(answer.body) ? answer.body as Readonly<Record<string, unknown>> : {};
    const code = typeof body.code === 'string' ? body.code : null;
    // The document and the version received, both or neither, as the 202's contract binds them: one alone, or one the client cannot read,
    // makes no acceptance, as a job it cannot read does not.
    const named = body.documentId !== undefined || body.version !== undefined;
    const received = typeof body.documentId === 'string' && Number.isSafeInteger(body.version) && (body.version as number) >= 0;
    if (answer.status === 202 && typeof body.jobId === 'string' && received === named) {
        return { kind: 'accepted', jobId: body.jobId, repeated: body.repeated === true, received: received ? { documentId: body.documentId as string, version: body.version as number } : null };
    }
    if (body.retryable === true) return { kind: 'retry', waitMs: retryDelayOf(answer.headers, fallbackMs), code };
    if (body.action === 'reseal') return { kind: 'reseal', code };
    const openVersion = typeof body.openVersion === 'string' && DOCUMENT_VERSION.test(body.openVersion) ? body.openVersion : null;
    return { kind: 'refused', code, openVersion };
}

/**
 * A document ingested page by page: what the client can refuse is refused before anything is sealed -- PageUnsendable, or a TypeError for
 * a request of another shape --, and each page is sent until the core accepts it, a refusal or a spent budget stopping the document where
 * a resumption takes it back (PageRefused, PageAttemptsSpent). The vectors' `document` part holds every case, as the Python twin's.
 */
export async function ingestDocument(request: DocumentIngest): Promise<DocumentIngested> {
    // The project and the Space read once: the target and every page's envelope name the same two, which the sealer holds to their forms.
    const { projectId, spaceId } = request;
    const target = `/v1/projects/${projectId}/spaces/${spaceId}/memories`;
    htuOf(request.origin, target);
    if (typeof request.sourceDoc !== 'string' || !PDF_DOCUMENT_ID.test(request.sourceDoc)) refuse('a document id is pdf_ and 16 lowercase hex');
    const maxAttempts = request.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) refuse('the budget of attempts is a whole number from 1');
    const retryDelayMs = request.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    if (!Number.isSafeInteger(retryDelayMs) || retryDelayMs < 0) refuse('the default wait is a whole number of milliseconds');
    const whole = request.whole ?? false;
    if (typeof whole !== 'boolean') refuse('whole is true or false');
    const publish = request.publishToSpace ?? false;
    if (typeof publish !== 'boolean') refuse('publishToSpace is true or false');
    const speaker = request.speaker ?? null;
    if (speaker !== null && !(SPEAKERS as readonly unknown[]).includes(speaker)) refuse(`speaker is ${SPEAKERS.join(' or ')}`);
    const source = request.source ?? null;
    if (source !== null && !(SOURCES as readonly unknown[]).includes(source)) refuse(`source is ${SOURCES.join(' or ')}`);
    const closes = closesOf(whole, request.version, request.closes);
    const pagesFollow = followOf(whole, request.pagesFollow);
    const pages = planned(request.pages);
    const version = versionOf(whole, request.version, pages);
    const problems = problemsOf(pages);
    if (problems.length > 0) throw new PageUnsendable(problems);
    // What a document sent whole adds to each page's provenance: its version's list of pages and its id, the same on every page; and
    // what pages sent alone that close a version add: its id, the same on every page.
    const versioned = version === null ? {} : { pages: version.pages, version: version.id };
    const closing = closes === null ? {} : { closes };
    const declared = { ...(speaker === null ? {} : { speaker }), ...(source === null ? {} : { source }) };

    const ingested: PageIngested[] = [];
    for (const page of pages) {
        const payload = pagePayload({
            memoryId: page.memoryId, content: page.content,
            provenance: { sourceDoc: request.sourceDoc, pageNumber: String(page.number), docType: 'pdf', ...versioned, ...closing },
        }, publish, declared);
        for (let attempts = 1; ; attempts++) {
            const envelope = await sealEnvelope({
                ingressKey: request.ingressKey, workspace: projectId, spaces: [spaceId], bearer: request.bearer, operation: 'ingest',
                consent: { mode: 'masked' }, iat: Math.floor(request.now() / 1000), idempotencyKey: page.idempotencyKey, payload,
            });
            // The page named in clear as its provenance names it, its document, its number and its version's id: the core masks it in its document's session. And, of pages
            // sent alone, whether others follow it: a hint of when the brief is asked for, which no seal and no proof covers.
            const headers = {
                'content-type': 'application/jose', authorization: `Bearer ${request.bearer}`, 'idempotency-key': page.idempotencyKey,
                'gb-envelope-proof': await envelopeProof(request.clientKey, envelope, { origin: request.origin, target }),
                [DOCUMENT_PAGE_HEADER]: documentPageText({ sourceDoc: request.sourceDoc, pageNumber: page.number, version: version?.id ?? null }),
                ...(version === null && (pagesFollow || page !== pages.at(-1)) ? { [PAGES_FOLLOW_HEADER]: PAGES_FOLLOW } : {}),
            };
            const stop: Stop = {
                page: page.number, memoryId: page.memoryId, idempotencyKey: page.idempotencyKey, attempts, ingested: Object.freeze([...ingested]), version, closes, speaker, source,
            };
            let answer: DocumentAnswer;
            try {
                answer = await request.send({ method: 'POST', target, headers, body: envelope });
            } catch (error) {
                throw new DocumentStopped(`page ${page.number}: its request failed, and no answer was read`, stop, { cause: error });
            }
            if (answer === null || typeof answer !== 'object' || typeof answer.status !== 'number') {
                throw new DocumentStopped(`page ${page.number}: the transport answered no status`, stop, { cause: new TypeError('an answer is its status, its headers and its body') });
            }
            const next = nextOf(answer, retryDelayMs);
            if (next.kind === 'accepted') {
                const accepted: PageIngested = Object.freeze({
                    number: page.number, memoryId: page.memoryId, idempotencyKey: page.idempotencyKey, jobId: next.jobId, repeated: next.repeated, attempts,
                    ...(next.received ?? {}),
                });
                ingested.push(accepted);
                request.accepted?.(accepted);
                break;
            }
            if (next.kind === 'refused') throw new PageRefused(stop, answer.status, next.code, next.openVersion);
            if (attempts >= maxAttempts) throw new PageAttemptsSpent(stop, answer.status, next.code);
            if (next.kind === 'retry') {
                try {
                    await request.wait(next.waitMs);
                } catch (error) {
                    throw new DocumentStopped(`page ${page.number}: the wait before its retry failed`, stop, { cause: error });
                }
            }
        }
    }
    return Object.freeze({ sourceDoc: request.sourceDoc, version, pages: Object.freeze(ingested) });
}
