// The document flow, packages/client/src/document.ts, on a fake transport: every case of the `document` part of packages/client/vectors.json,
// which the Python twin passes too, and each property the flow promises, a test of its own. Each envelope is read by the server's reader
// (packages/seal) and opened with the vectors' ingress key, its payload read whole, each proof verified over its bytes; a send moves the
// suite's clock by `clock.sendMs`, a wait by its milliseconds, and nothing sleeps. A PAGE SPLIT ACROSS TWO ENVELOPES is red, naming the
// page. A DOCUMENT SENT WHOLE names one version on every page, the part's `mintedVersionId` standing for an id the client mints; PAGES
// THAT CLOSE A VERSION carry the case's `closes`, a refusal naming the answer's `openVersion` where it is of a version's grammar; A
// DECLARED DOCUMENT carries the case's `speaker` and `source` on every page, a stop naming both. EVERY MEMORY ID SENT IS OF A CLIENT'S
// FORM; the part's `pageLists` and `memoryIds` hold masker-wire's readers to their texts, as the Python twin's own. The proofs of the
// groups `document` and `document.memoryIds` are bound to their rows of the client format's table here (testing/functionsTable.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    CLIENT_MEMORY_ID, DOCUMENT_VERSION, MAX_CONTENT_UNITS as MASKER_BOUND, MAX_PAGE_LIST_RUNS as WIRE_MAX_PAGE_LIST_RUNS, MEMORY_ID, PAGE_LIST_MAX_CHARACTERS, PAGE_NUMBER, PDF_DOCUMENT_ID,
    inPageList, pageListOf, parsePageList, provenanceFault,
} from '../../masker-wire/src/index.ts';
import { envelopeContentOf, envelopeProofVerifies, htuNames, IDEMPOTENCY_KEY, readEnvelope, readEnvelopeProof, type EnvelopeHeader } from '../../seal/src/index.ts';
import { PROBLEMS } from '../../surface/src/problems.ts';
import { ACTIONS } from '../../surface/src/schemas/common.ts';
import * as entry from './index.ts';
import {
    DEFAULT_MAX_ATTEMPTS, DEFAULT_RETRY_DELAY_MS, DocumentStopped, MAX_CONTENT_UNITS, MAX_PAGE_LIST_RUNS, MAX_PAGE_NUMBER, PageAttemptsSpent, PageRefused, PageUnsendable, WHITE_SPACE,
    importClientKey, type DocumentAnswer, type DocumentIngest, type DocumentIngested, type DocumentPage, type DocumentRequest, type DocumentVersion, type PrivateKeyJwk,
} from './index.ts';
import { DOCUMENT_GROUPS, bindingFaults, drawn, functionsTable, type Proof } from './testing/functionsTable.ts';

type VectorKey = PrivateKeyJwk & { readonly thumbprint: string };
type VectorPage = string | {
    readonly content?: unknown; readonly runs?: ReadonlyArray<readonly [string, number]>; readonly units?: number; readonly number?: unknown; readonly memoryId?: string; readonly idempotencyKey?: string;
};
type VectorAnswer = { readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body: unknown } | { readonly throws: string };
type Then = 'next' | 'retry' | 'reseal' | 'stop' | 'spent' | 'fail';
type VectorSend = {
    readonly page: number; readonly iat: number; readonly then: Then; readonly waitMs?: number; readonly payload?: string; readonly documentPage: string;
    /** Whether the page says that others follow it: on a page sent alone alone, absent on one that says nothing. */
    readonly pagesFollow?: true;
};
type IngestedPage = {
    readonly number: number; readonly memoryId?: string; readonly idempotencyKey?: string; readonly jobId: string; readonly repeated: boolean; readonly attempts: number;
    readonly documentId?: string; readonly version?: number;
};
/** A version as a case names it: its id, or the part's `mintedVersionId` where the client mints it, and its list. */
type VectorVersion = { readonly id: string; readonly pages: string };
type StoppedAt = {
    readonly page: number; readonly memoryId?: string; readonly idempotencyKey?: string; readonly attempts: number; readonly status?: number; readonly code?: string | null; readonly ingested: readonly number[];
    readonly version?: VectorVersion | null;
    /** The version open on the document a refusal names, where its answer carries one: null where it is of another grammar. */
    readonly openVersion?: string | null;
    /** The speaker and the source the pages carried, where the case declares one: null for none. */
    readonly speaker?: string | null;
    readonly source?: string | null;
};
type Outcome =
    | { readonly ingested: readonly IngestedPage[]; readonly version?: VectorVersion | null }
    | { readonly refused: StoppedAt }
    | { readonly spent: StoppedAt }
    | { readonly stopped: StoppedAt }
    | { readonly unsendable: ReadonlyArray<{ readonly page: number; readonly reason: string; readonly units: number }> }
    | { readonly invalid: true };
type VectorCase = {
    readonly name: string; readonly pages: readonly VectorPage[]; readonly maxAttempts?: number; readonly retryDelayMs?: number; readonly over?: Readonly<Record<string, string>>; readonly whole?: unknown;
    readonly version?: unknown; readonly closes?: unknown; readonly pagesFollow?: unknown; readonly publishToSpace?: unknown; readonly speaker?: unknown; readonly source?: unknown;
    readonly answers: ReadonlyArray<VectorAnswer | string>; readonly sends: readonly VectorSend[]; readonly outcome: Outcome;
};
type PageLists = {
    /** Texts read, each as its runs, or as its count of runs where they are many, and pages each list holds and lacks. */
    readonly read: ReadonlyArray<{
        readonly name: string; readonly text: string; readonly runs?: ReadonlyArray<readonly [number, number]>; readonly runCount?: number; readonly holds?: readonly number[];
        readonly lacks?: readonly number[];
    }>;
    /** Values no list: texts of every refusal, and two that are no text. */
    readonly refused: ReadonlyArray<{ readonly name: string; readonly text: unknown }>;
    /** Pages, increasing, written as their list in its one spelling; null where they make none. */
    readonly written: ReadonlyArray<{ readonly name: string; readonly pages: readonly number[]; readonly text: string | null }>;
};
type MemoryIds = {
    /** Of a client's form, its first digit 0 to 7, at its edges. */
    readonly client: ReadonlyArray<{ readonly name: string; readonly id: string }>;
    /** Of the reserved form, its first digit 8 to f, at its edges. */
    readonly reserved: ReadonlyArray<{ readonly name: string; readonly id: string }>;
    /** Of neither, each one character off a client's. */
    readonly malformed: ReadonlyArray<{ readonly name: string; readonly id: string }>;
    /** 32 hex of each first digit beside its client's form. */
    readonly clientForm: ReadonlyArray<{ readonly name: string; readonly hex: string; readonly id: string }>;
};
type DocumentVectors = {
    readonly maxContentUnits: number;
    readonly maxPageNumber: number;
    readonly maxPageListRuns: number;
    readonly whiteSpace: readonly number[];
    readonly defaults: { readonly maxAttempts: number; readonly retryDelayMs: number };
    readonly request: { readonly origin: string; readonly projectId: string; readonly spaceId: string; readonly clientKey: string; readonly ingressKey: string; readonly sourceDoc: string; readonly bearer: string };
    /** What stands for a version's id where the client mints it, in a payload and in an outcome. */
    readonly mintedVersionId: string;
    readonly clock: { readonly startMs: number; readonly sendMs: number };
    readonly answers: Readonly<Record<string, VectorAnswer>>;
    readonly pageLists: PageLists;
    readonly memoryIds: MemoryIds;
    readonly cases: readonly VectorCase[];
};

const vectors = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'vectors.json'), 'utf8')) as { readonly keys: Record<string, VectorKey>; readonly document: DocumentVectors };
const D = vectors.document;
const R = D.request;
const TARGET = `/v1/projects/${R.projectId}/spaces/${R.spaceId}/memories`;
const ingress = vectors.keys[R.ingressKey] as VectorKey;
const clientKey = vectors.keys[R.clientKey] as VectorKey;
const publicOf = ({ kty, crv, x, y }: VectorKey) => ({ kty, crv, x, y });
const ingressPrivate = createPrivateKey({ key: { kty: ingress.kty, crv: ingress.crv, x: ingress.x, y: ingress.y, d: ingress.d }, format: 'jwk' });
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const caseNamed = (prefix: string): VectorCase => {
    const found = D.cases.find((c) => c.name.startsWith(prefix));
    assert.ok(found !== undefined, `no case of the vectors starts with: ${prefix}`);
    return found;
};
const answerOf = (answer: VectorAnswer | string): VectorAnswer => {
    const found = typeof answer === 'string' ? D.answers[answer] : answer;
    assert.ok(found !== undefined, `no answer of the vectors is labelled ${String(answer)}`);
    return found;
};
const expand = (runs: ReadonlyArray<readonly [string, number]>): string => runs.map(([text, times]) => text.repeat(times)).join('');
const contentOf = (page: VectorPage): unknown => (typeof page === 'string' ? page : page.runs !== undefined ? expand(page.runs) : page.content);

/** The page as the client takes it: its text, or an object of the members the vector gives, its runs written out. */
function pageInput(page: VectorPage): string | DocumentPage {
    if (typeof page === 'string') return page;
    const { runs: _runs, units: _units, ...members } = page;
    return { ...members, content: contentOf(page) } as DocumentPage;
}

/** Each page's number as a client numbers them: a number given, or the one before's plus one. */
function numbersOf(c: VectorCase): number[] {
    let previous = 0;
    return c.pages.map((page) => (previous = typeof page === 'object' && typeof page.number === 'number' ? page.number : previous + 1));
}

/** Each page's text by its number. */
const pagesByNumber = (c: VectorCase): Map<number, string> => new Map(numbersOf(c).map((number, i) => [number, contentOf(c.pages[i] as VectorPage) as string]));

/** What a page's envelope carries, by the vectors' set of white space: the empty content for a page of none but those, else the page whole. */
const sentAs = (content: string): string => ([...content].every((c) => D.whiteSpace.includes(c.codePointAt(0) as number)) ? '' : content);

const u32 = (n: number) => Buffer.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);

/** What the masker reads of an envelope: its header, by the server's reader, and its payload, opened with the vectors' ingress key. */
function opened(compact: string): { readonly header: EnvelopeHeader; readonly payload: Buffer } {
    const read = readEnvelope(compact);
    assert.ok(read.ok, 'the server reads the envelope');
    const shared = diffieHellman({ privateKey: ingressPrivate, publicKey: createPublicKey({ key: { ...read.header.epk }, format: 'jwk' }) });
    const contentKey = createHash('sha256').update(Buffer.concat([u32(1), shared, u32(7), Buffer.from('A256GCM'), u32(0), u32(0), u32(256)])).digest();
    const decipher = createDecipheriv('aes-256-gcm', contentKey, read.iv);
    decipher.setAAD(Buffer.from(read.protectedSegment, 'ascii'));
    decipher.setAuthTag(read.tag);
    const payload = envelopeContentOf(Buffer.concat([decipher.update(read.ciphertext), decipher.final()]));
    assert.ok(payload !== null, 'the payload padded to its class, as the masker reads it');
    return { header: read.header, payload: Buffer.from(payload) };
}

type Event = { readonly kind: 'send'; readonly at: number; readonly request: DocumentRequest } | { readonly kind: 'wait'; readonly ms: number };
type Ran = { readonly result?: DocumentIngested; readonly error?: unknown; readonly events: readonly Event[] };

/** The client's entry, as a proof is handed it. */
type Client = typeof entry;

/**
 * A case run on the fake transport by `client`'s document flow: its answers handed out in their order, nothing checked inside the
 * transport, whose throws the client would wrap.
 */
async function run(c: VectorCase, over: Partial<DocumentIngest> = {}, client: Client = entry): Promise<Ran> {
    const events: Event[] = [];
    let clock = D.clock.startMs;
    let given = 0;
    const send = async (request: DocumentRequest): Promise<DocumentAnswer> => {
        events.push({ kind: 'send', at: clock, request });
        clock += D.clock.sendMs;
        const next = c.answers[given++];
        if (next === undefined) throw new Error(`TEST: a send past the case's ${c.answers.length} answers`);
        const answer = answerOf(next);
        if ('throws' in answer) throw new Error(answer.throws);
        return structuredClone(answer);
    };
    const wait = async (ms: number): Promise<void> => {
        events.push({ kind: 'wait', ms });
        clock += ms;
    };
    const request: DocumentIngest = {
        origin: R.origin, projectId: R.projectId, spaceId: R.spaceId, bearer: R.bearer, clientKey: await importClientKey(clientKey),
        ingressKey: { kid: ingress.thumbprint, jwk: publicOf(ingress) }, sourceDoc: R.sourceDoc, pages: c.pages.map(pageInput), send, wait, now: () => clock,
        ...(c.maxAttempts === undefined ? {} : { maxAttempts: c.maxAttempts }), ...(c.retryDelayMs === undefined ? {} : { retryDelayMs: c.retryDelayMs }),
        ...(c.whole === undefined ? {} : { whole: c.whole as boolean }), ...(c.version === undefined ? {} : { version: c.version as DocumentVersion | null }),
        ...(c.closes === undefined ? {} : { closes: c.closes as string | null }), ...(c.pagesFollow === undefined ? {} : { pagesFollow: c.pagesFollow as boolean | null }),
        ...(c.publishToSpace === undefined ? {} : { publishToSpace: c.publishToSpace as boolean }),
        ...(c.speaker === undefined ? {} : { speaker: c.speaker as DocumentIngest['speaker'] }), ...(c.source === undefined ? {} : { source: c.source as DocumentIngest['source'] }),
        ...c.over,
    };
    // A member given over the case's as it is given, a getter as a getter.
    Object.defineProperties(request, Object.getOwnPropertyDescriptors(over));
    try {
        return { result: await client.ingestDocument(request), events };
    } catch (error) {
        return { error, events };
    }
}

/**
 * The version a case's pages carry, as its outcome names it: null for a document not sent whole, and for a case that sends nothing. Its
 * id is the part's `mintedVersionId` where the case gives no version; where it gives one, the outcome names that one.
 */
function versionNamed(c: VectorCase): VectorVersion | null {
    const { outcome } = c;
    if (!('ingested' in outcome || 'refused' in outcome || 'spent' in outcome || 'stopped' in outcome)) return null;
    const named = 'ingested' in outcome ? outcome.version : ('refused' in outcome ? outcome.refused : 'spent' in outcome ? outcome.spent : outcome.stopped).version;
    if (c.whole !== true) {
        assert.ok(named === undefined || named === null, `${c.name}: a document not sent whole names no version`);
        return null;
    }
    assert.ok(named !== undefined && named !== null, `${c.name}: a document sent whole names the version its pages carry`);
    if (c.version === undefined || c.version === null) assert.equal(named.id, D.mintedVersionId, `${c.name}: no version given, the client mints one`);
    else assert.deepEqual(named, c.version, `${c.name}: the version given is the one its pages carry`);
    return named;
}

type Sent = {
    readonly at: number; readonly page: number; readonly content: string; readonly memoryId: string; readonly key: string; readonly header: EnvelopeHeader; readonly payload: Buffer;
    readonly body: string;
    /** The version's list and id the page carried, null on a page of a document not sent whole. */
    readonly list: string | null; readonly version: string | null;
    /** The version the page closes, null on a page that closes none. */
    readonly closes: string | null;
    /** The page its GB-Document-Page names. */
    readonly documentPage: string;
    /** What its GB-Pages-Follow says, null on a page that carries none. */
    readonly follows: string | null;
};

/** A request as the core and the masker read it: its headers, its proof verified over the envelope, the envelope opened, its payload's members. */
function readSent(c: VectorCase, at: number, request: DocumentRequest): Sent {
    assert.equal(request.method, 'POST', c.name);
    assert.equal(request.target, TARGET, c.name);
    const follows = request.headers['gb-pages-follow'];
    const names = ['authorization', 'content-type', 'gb-document-page', 'gb-envelope-proof', ...(follows === undefined ? [] : ['gb-pages-follow']), 'idempotency-key'];
    assert.deepEqual(Object.keys(request.headers).sort(), names.sort(), c.name);
    assert.equal(request.headers['content-type'], 'application/jose', c.name);
    assert.equal(request.headers.authorization, `Bearer ${R.bearer}`, c.name);
    const key = request.headers['idempotency-key'] as string;
    assert.match(key, IDEMPOTENCY_KEY, c.name);
    const { header, payload } = opened(request.body);
    assert.deepEqual(
        [header.ws, header.sp, header.op, header.ph, header.consent, header.idk, header.kid, header.sid, header.exp - header.iat],
        [R.projectId, [R.spaceId], 'ingest', 'create', { mode: 'masked' }, key, ingress.thumbprint, createHash('sha256').update(R.bearer).digest('hex'), 60], c.name,
    );
    assert.equal(header.iat, Math.floor(at / 1000), `${c.name}: an envelope's iat is the second it was sealed at, its send's`);
    const proof = readEnvelopeProof(request.headers['gb-envelope-proof']);
    assert.ok(proof.ok, c.name);
    assert.ok(htuNames(proof.header.htu, [R.origin], TARGET), c.name);
    assert.equal(proof.header.kid, clientKey.thumbprint, c.name);
    assert.ok(envelopeProofVerifies(proof, request.body, publicOf(clientKey)), `${c.name}: the proof verifies over the envelope's bytes`);
    const read = JSON.parse(strict.decode(payload)) as {
        content: string; memoryId: string; provenance: { sourceDoc: string; pageNumber: string; docType: string; pages?: string; version?: string; closes?: string }; publishToSpace?: true;
        source?: string; speaker?: string;
    };
    // A document published to its Space asks it on every page, true; any other carries no publication. A declared document says who spoke
    // and what it is on every page, as the case gives them; any other declares nothing.
    const published = c.publishToSpace === true;
    const declared = { ...(typeof c.source === 'string' ? { source: c.source } : {}), ...(typeof c.speaker === 'string' ? { speaker: c.speaker } : {}) };
    assert.deepEqual(Object.keys(read).sort(), ['content', 'memoryId', 'provenance', ...(published ? ['publishToSpace'] : []), ...Object.keys(declared)].sort(), c.name);
    assert.equal(read.publishToSpace, published ? true : undefined, `${c.name}: the publication the page asks, the case's`);
    assert.deepEqual([read.speaker, read.source], [declared.speaker, declared.source], `${c.name}: the declaration the page carries, the case's`);
    // A document sent whole names its version on each page, its list of pages and its id, the page among the list; pages sent alone that
    // close a version name its id, the case's closes; any other page names none of them.
    const whole = c.whole === true;
    const closes = typeof c.closes === 'string' ? c.closes : null;
    const members = ['docType', 'pageNumber', 'sourceDoc', ...(whole ? ['pages', 'version'] : []), ...(closes === null ? [] : ['closes'])];
    assert.deepEqual(Object.keys(read.provenance).sort(), members.sort(), c.name);
    assert.equal(read.provenance.closes ?? null, closes, `${c.name}: the version the page closes, the case's`);
    const named = versionNamed(c);
    if (whole && named !== null) {
        assert.equal(read.provenance.pages, named.pages, `${c.name}: the version's list of pages`);
        if (named.id === D.mintedVersionId) assert.match(read.provenance.version as string, DOCUMENT_VERSION, `${c.name}: the version's id, minted`);
        else assert.equal(read.provenance.version, named.id, `${c.name}: the version's id, as given`);
        const list = parsePageList(read.provenance.pages);
        assert.ok(list !== null && inPageList(list, Number(read.provenance.pageNumber)), `${c.name}: page ${read.provenance.pageNumber} among its version's pages`);
    }
    assert.deepEqual([read.provenance.sourceDoc, read.provenance.docType], [R.sourceDoc, 'pdf'], c.name);
    assert.equal(provenanceFault(read.provenance), null, `${c.name}: the provenance as the masker reads a page's members, each and together`);
    assert.match(read.provenance.pageNumber, PAGE_NUMBER, c.name);
    assert.match(read.memoryId, CLIENT_MEMORY_ID, `${c.name}: a memory id sent is of a client's form`);
    assert.equal(typeof read.content, 'string', c.name);
    // The page named in clear, as the provenance sealed beside it names it: its document, its number and its version's id.
    const documentPage = request.headers['gb-document-page'] as string;
    assert.equal(documentPage, `${read.provenance.sourceDoc}/${read.provenance.pageNumber}${read.provenance.version === undefined ? '' : `/${read.provenance.version}`}`, c.name);
    return {
        at, page: Number(read.provenance.pageNumber), content: read.content, memoryId: read.memoryId, key, header, payload, body: request.body,
        list: read.provenance.pages ?? null, version: read.provenance.version ?? null, closes: read.provenance.closes ?? null, documentPage,
        follows: follows ?? null,
    };
}

/** The sends of a run, each read, with the waits that followed it. */
function sendsOf(c: VectorCase, ran: Ran): Array<Sent & { readonly waits: readonly number[] }> {
    const out: Array<Sent & { waits: number[] }> = [];
    for (const event of ran.events) {
        if (event.kind === 'send') out.push({ ...readSent(c, event.at, event.request), waits: [] });
        else {
            assert.ok(out.length > 0, `${c.name}: a wait before the first send`);
            (out.at(-1) as { waits: number[] }).waits.push(event.ms);
        }
    }
    return out;
}

/** Every page in one piece: each envelope carries the whole of the page it names, and a page's envelopes one memory id and one key. */
function assertNoPageSplit(c: VectorCase, sends: readonly Sent[]): void {
    const pages = pagesByNumber(c);
    for (const sent of sends) {
        const whole = pages.get(sent.page);
        assert.ok(whole !== undefined, `${c.name}: an envelope carries page ${sent.page}, which the document does not hold`);
        if (sent.content !== sentAs(whole)) assert.fail(`${c.name}: page ${sent.page} was split: an envelope holds ${sent.content.length} of its ${whole.length} UTF-16 code units`);
    }
    for (const page of new Set(sends.map((s) => s.page))) {
        const ofPage = sends.filter((s) => s.page === page);
        const memoryIds = new Set(ofPage.map((s) => s.memoryId));
        if (memoryIds.size > 1) assert.fail(`${c.name}: page ${page} was split across envelopes of ${memoryIds.size} memory ids`);
        assert.equal(new Set(ofPage.map((s) => s.key)).size, 1, `${c.name}: page ${page}'s attempts kept its key`);
    }
}

const kindOf = (error: unknown): Then => {
    if (error === undefined) return 'next';
    if (error instanceof PageRefused) return 'stop';
    if (error instanceof PageAttemptsSpent) return 'spent';
    if (error instanceof DocumentStopped) return 'fail';
    throw error;
};

/** What the client did after each send: the next page, a retry after its wait, a reseal at once, or the stop the run ended with. */
function traceOf(c: VectorCase, sends: ReadonlyArray<Sent & { readonly waits: readonly number[] }>, error: unknown): Array<{ then: Then; waitMs?: number }> {
    return sends.map((sent, i) => {
        const following = sends[i + 1];
        if (following === undefined) {
            assert.deepEqual(sent.waits, [], `${c.name}: no wait after the last send`);
            return { then: kindOf(error) };
        }
        if (following.page !== sent.page) {
            assert.deepEqual(sent.waits, [], `${c.name}: no wait between page ${sent.page} and page ${following.page}`);
            return { then: 'next' };
        }
        assert.ok(sent.waits.length <= 1, `${c.name}: one wait at most before a retry`);
        return sent.waits.length === 1 ? { then: 'retry', waitMs: sent.waits[0] as number } : { then: 'reseal' };
    });
}

/** Every check of a case: its sends read, no page split, its trace, its payloads, its pages' ids, and how the document ended. */
function check(c: VectorCase, ran: Ran): Array<Sent & { readonly waits: readonly number[] }> {
    const sends = sendsOf(c, ran);
    assertNoPageSplit(c, sends);
    assert.equal(sends.length, c.sends.length, `${c.name}: the sends`);
    assert.deepEqual(sends.map((s) => s.page), c.sends.map((s) => s.page), `${c.name}: the pages of the sends, in their order`);
    assert.deepEqual(sends.map((s) => s.header.iat), c.sends.map((s) => s.iat), `${c.name}: each envelope sealed at its send`);
    assert.deepEqual(traceOf(c, sends, ran.error), c.sends.map((s) => (s.waitMs === undefined ? { then: s.then } : { then: s.then, waitMs: s.waitMs })), `${c.name}: what the client did after each answer`);
    // Every page of a version carries one id and one list. Where the client minted the id, the payloads are compared with it in the place
    // of the part's mintedVersionId: the rest of each, byte for byte.
    const named = versionNamed(c);
    const minted = named?.id === D.mintedVersionId ? sends[0]?.version ?? null : null;
    const versionOf = (expected: VectorVersion | null) => (expected === null ? null : { id: minted ?? expected.id, pages: expected.pages });
    if (named !== null) {
        assert.deepEqual([...new Set(sends.map((s) => `${s.version} ${s.list}`))], [`${minted ?? named.id} ${named.pages}`], `${c.name}: one version on every page, one id and one list`);
    }
    // Each send's page header, the vectors': the client's minted version's id in the place of the part's mintedVersionId.
    assert.deepEqual(sends.map((s) => s.documentPage), c.sends.map((s) => (minted === null ? s.documentPage : s.documentPage.replace(D.mintedVersionId, minted))), `${c.name}: each page's header`);
    assert.deepEqual(sends.map((s) => s.follows), c.sends.map((s) => (s.pagesFollow === true ? 'true' : null)), `${c.name}: which pages say that others follow them`);
    c.sends.forEach((expected, i) => {
        if (expected.payload === undefined) return;
        const text = minted === null ? expected.payload : expected.payload.replace(`"version":"${D.mintedVersionId}"`, `"version":"${minted}"`);
        assert.deepEqual((sends[i] as Sent).payload, Buffer.from(text, 'utf8'), `${c.name}: send ${i + 1}'s payload, byte for byte`);
    });
    assert.equal(new Set(sends.map((s) => s.header.mid)).size, sends.length, `${c.name}: each attempt a new envelope`);
    const numbers = numbersOf(c);
    const fixed = new Map(c.pages.flatMap((page, i) => (typeof page === 'object' && page.memoryId !== undefined ? [[numbers[i] as number, page] as const] : [])));
    const sentOf = (page: number) => sends.find((s) => s.page === page) as Sent;
    const pages = [...new Set(sends.map((s) => s.page))];
    assert.equal(new Set(pages.map((p) => sentOf(p).memoryId)).size, pages.length, `${c.name}: each page its own memory id`);
    assert.equal(new Set(pages.map((p) => sentOf(p).key)).size, pages.length, `${c.name}: each page its own key`);
    for (const page of pages) {
        const given = fixed.get(page);
        if (given !== undefined) assert.deepEqual([sentOf(page).memoryId, sentOf(page).key], [given.memoryId, given.idempotencyKey], `${c.name}: page ${page}'s ids, as given`);
        else {
            assert.match(sentOf(page).memoryId, CLIENT_MEMORY_ID, `${c.name}: page ${page}'s memory id, minted in a client's form`);
            assert.match(sentOf(page).key, UUID_V4, `${c.name}: page ${page}'s key, a random UUID`);
        }
    }
    const { outcome } = c;
    const idsOf = (at: { readonly page: number; readonly memoryId?: string; readonly idempotencyKey?: string }) => [at.memoryId ?? sentOf(at.page).memoryId, at.idempotencyKey ?? sentOf(at.page).key];
    if ('ingested' in outcome) {
        assert.equal(ran.error, undefined, `${c.name}: the document ingested whole`);
        const result = ran.result as DocumentIngested;
        assert.equal(result.sourceDoc, R.sourceDoc);
        assert.deepEqual(result.pages, outcome.ingested.map((p) => {
            const [memoryId, idempotencyKey] = idsOf({ ...p, page: p.number });
            return { number: p.number, memoryId, idempotencyKey, jobId: p.jobId, repeated: p.repeated, attempts: p.attempts, ...(p.documentId === undefined ? {} : { documentId: p.documentId, version: p.version }) };
        }), c.name);
        assert.deepEqual(result.version, versionOf(named), `${c.name}: the version the result names, the one its pages carried`);
    } else if ('refused' in outcome || 'spent' in outcome || 'stopped' in outcome) {
        const [at, kind] = 'refused' in outcome ? [outcome.refused, PageRefused] : 'spent' in outcome ? [outcome.spent, PageAttemptsSpent] : [outcome.stopped, DocumentStopped];
        assert.ok(ran.error instanceof kind, `${c.name}: ${kind.name}, not ${String(ran.error)}`);
        const error = ran.error as DocumentStopped;
        assert.deepEqual([error.page, error.attempts, error.memoryId, error.idempotencyKey], [at.page, at.attempts, ...idsOf(at)], c.name);
        assert.deepEqual(error.version, versionOf(named), `${c.name}: the version the error names, the one its pages carried, for the resumption`);
        assert.equal(error.closes, typeof c.closes === 'string' ? c.closes : null, `${c.name}: the version the pages closed, the case's, for the resumption`);
        assert.deepEqual([error.speaker, error.source], [at.speaker ?? null, at.source ?? null], `${c.name}: the declaration the pages carried, the vectors', for the resumption`);
        if ('stopped' in outcome) {
            assert.ok(!(error instanceof PageRefused) && !(error instanceof PageAttemptsSpent), c.name);
            assert.equal((error.cause as Error).message, (answerOf(c.answers.at(-1) as VectorAnswer | string) as { throws: string }).throws, `${c.name}: the transport's throw, the cause`);
        } else assert.deepEqual([(error as PageRefused).status, (error as PageRefused).code], [at.status, at.code], c.name);
        // A refusal names the version open on the document, the answer's where it carries one of its grammar; no other stop names one.
        if ('refused' in outcome) assert.equal((error as PageRefused).openVersion, at.openVersion ?? null, `${c.name}: the version open on the document, the answer's`);
        else assert.ok(!('openVersion' in error) && at.openVersion === undefined, `${c.name}: a stop that is no refusal names no open version`);
        assert.deepEqual(error.ingested.map((p) => p.number), at.ingested, `${c.name}: the pages accepted before the stop`);
        for (const page of error.ingested) assert.deepEqual([page.memoryId, page.idempotencyKey], [sentOf(page.number).memoryId, sentOf(page.number).key], c.name);
    } else if ('unsendable' in outcome) {
        assert.ok(ran.error instanceof PageUnsendable, `${c.name}: PageUnsendable, not ${String(ran.error)}`);
        assert.deepEqual(ran.error.pages, outcome.unsendable, c.name);
        const first = outcome.unsendable[0] as { page: number; reason: string; units: number };
        assert.deepEqual([ran.error.page, ran.error.reason, ran.error.units, ran.error.bound], [first.page, first.reason, first.units, MAX_CONTENT_UNITS], c.name);
        assert.equal(sends.length, 0, `${c.name}: nothing sent`);
    } else {
        assert.ok(ran.error instanceof TypeError, `${c.name}: a TypeError, not ${String(ran.error)}`);
        assert.equal(sends.length, 0, `${c.name}: nothing sent`);
    }
    return sends;
}

test('the white space that makes a page empty is the vectors\' set, and it is Unicode\'s White_Space as this runtime reads it: U+FEFF, which \\s takes, not among it', () => {
    assert.deepEqual(WHITE_SPACE, D.whiteSpace);
    const whiteSpace: number[] = [];
    for (let cp = 0; cp <= 0x10ffff; cp++) if (!(cp >= 0xd800 && cp <= 0xdfff) && /^\p{White_Space}$/u.test(String.fromCodePoint(cp))) whiteSpace.push(cp);
    assert.deepEqual(whiteSpace, [...WHITE_SPACE]);
    assert.ok(/^\s$/u.test('\ufeff') && !WHITE_SPACE.includes(0xfeff));
});

test('the bound is the masker\'s: MAX_CONTENT_UNITS, the vectors\' and the client\'s; the column\'s page number, a list\'s runs and the defaults the same', () => {
    assert.equal(D.maxContentUnits, MAX_CONTENT_UNITS);
    assert.equal(MAX_CONTENT_UNITS, MASKER_BOUND);
    assert.equal(D.maxPageNumber, MAX_PAGE_NUMBER);
    assert.equal(D.maxPageListRuns, MAX_PAGE_LIST_RUNS);
    assert.equal(MAX_PAGE_LIST_RUNS, WIRE_MAX_PAGE_LIST_RUNS);
    assert.doesNotMatch(D.mintedVersionId, DOCUMENT_VERSION, 'what stands for a minted id is no id');
    assert.deepEqual(D.defaults, { maxAttempts: DEFAULT_MAX_ATTEMPTS, retryDelayMs: DEFAULT_RETRY_DELAY_MS });
    assert.match(R.sourceDoc, PDF_DOCUMENT_ID);
    for (const c of D.cases) {
        for (const page of c.pages) {
            if (typeof page === 'object' && page.runs !== undefined) assert.equal((contentOf(page) as string).length, page.units, `${c.name}: its runs written out`);
        }
    }
});

test('a version\'s list of pages, the vectors\' own: each text read as its runs or refused, each list of pages written in its one spelling, by masker-wire\'s reader and writer', () => {
    for (const { name, text, runs, runCount, holds, lacks } of D.pageLists.read) {
        const list = parsePageList(text);
        assert.ok(list !== null, `${name}: read`);
        if (runs !== undefined) assert.deepEqual(list, runs, name);
        else assert.equal(list.length, runCount, name);
        for (const page of holds ?? []) assert.ok(inPageList(list, page), `${name}: holds page ${page}`);
        for (const page of lacks ?? []) assert.ok(!inPageList(list, page), `${name}: lacks page ${page}`);
    }
    for (const { name, text } of D.pageLists.refused) assert.equal(parsePageList(text), null, name);
    for (const { name, pages, text } of D.pageLists.written) assert.equal(pageListOf(pages), text, name);
    // Every refusal of the wire's grammar is among them: the bound on runs, and the text one character past the longest list.
    assert.ok(D.pageLists.refused.some(({ text }) => typeof text === 'string' && text.split(',').length === MAX_PAGE_LIST_RUNS + 1), 'one run past the bound');
    const longest = Math.max(...D.pageLists.read.map(({ text }) => text.length));
    assert.equal(longest, PAGE_LIST_MAX_CHARACTERS, 'the longest list read is the longest there is');
    assert.ok(D.pageLists.refused.some(({ text }) => typeof text === 'string' && text.length === longest + 1), 'one character past the longest list read');
});

test('a memory id by its form, the vectors\' own: a client\'s, its first digit 0 to 7, of masker-wire\'s CLIENT_MEMORY_ID and MEMORY_ID, and sent as given; the reserved form, 8 to f, of MEMORY_ID alone; a malformed one of neither; either refused before anything is sealed', async () => {
    for (const { name, id } of D.memoryIds.client) {
        assert.match(id, CLIENT_MEMORY_ID, name);
        assert.match(id, MEMORY_ID, name);
    }
    for (const { name, id } of D.memoryIds.reserved) {
        assert.doesNotMatch(id, CLIENT_MEMORY_ID, name);
        assert.match(id, MEMORY_ID, name);
    }
    for (const { name, id } of D.memoryIds.malformed) {
        assert.doesNotMatch(id, CLIENT_MEMORY_ID, name);
        assert.doesNotMatch(id, MEMORY_ID, name);
    }
    // Each form at its two edges, its first digit's first and last; and a length one short and one past.
    assert.deepEqual([D.memoryIds.client.map(({ id }) => id[0]), D.memoryIds.reserved.map(({ id }) => id[0])], [['0', '7'], ['8', 'f']]);
    const lengths = new Set(D.memoryIds.malformed.map(({ id }) => id.length));
    assert.ok(lengths.has(31) && lengths.has(33), 'a length one short and one past');
    // The client's own check, before anything is sealed: a page given an id of a client's form is sent under it, any other refused.
    const accepted: VectorAnswer = { status: 202, headers: {}, body: { jobId: `job_${'c'.repeat(32)}`, repeated: false } };
    const given = (name: string, id: string) => ({ name, pages: [{ content: 'TEST', memoryId: id }], answers: [accepted] }) as unknown as VectorCase;
    for (const { name, id } of D.memoryIds.client) {
        const ran = await run(given(name, id));
        assert.equal(ran.error, undefined, name);
        const sent = ran.events[0];
        assert.ok(sent?.kind === 'send', name);
        assert.equal((JSON.parse(strict.decode(opened(sent.request.body).payload)) as { readonly memoryId: string }).memoryId, id, `${name}: sent as given`);
        assert.deepEqual(ran.result?.pages.map((p) => p.memoryId), [id], name);
    }
    for (const { name, id } of [...D.memoryIds.reserved, ...D.memoryIds.malformed]) {
        const ran = await run(given(name, id));
        assert.ok(ran.error instanceof TypeError, `${name}: a TypeError, not ${String(ran.error)}`);
        assert.equal(ran.events.length, 0, `${name}: nothing sealed, nothing sent`);
    }
});

/** The proof of each group of the file this suite proves (docs/architecture/formats/client.md, its table of each function in both clients): its cases run through the functions of the client it is handed. */
const PROOFS: Record<string, Proof<Client>> = {
    document: async (client) => {
        assert.ok(D.cases.length >= 50);
        for (const c of D.cases) check(c, await run(c, {}, client));
        assert.match(client.newDocumentId(), PDF_DOCUMENT_ID);
        assert.notEqual(client.newDocumentId(), client.newDocumentId());
    },
    'document.memoryIds': async (client) => {
        assert.deepEqual(D.memoryIds.clientForm.map(({ hex }) => hex[0]), [...'0123456789abcdef'], 'every first digit');
        for (const { name, hex, id } of D.memoryIds.clientForm) {
            assert.equal(client.inClientForm(hex), id, name);
            assert.equal(await drawn({ bytes: [Uint8Array.from(Buffer.from(hex, 'hex'))] }, async () => client.newMemoryId()), id, `${name}: minted, its bytes drawn as the file's`);
        }
        for (const { name, id } of D.memoryIds.malformed) assert.throws(() => client.inClientForm(id), /32 lowercase hex/, name);
    },
};

// @lesson -- red with a client's form made of other bits (packages/masker-wire/src/index.ts, inClientForm, newMemoryId): a first digit 8
// to f kept, cleared of another bit, or a digit after it changed, which the Python twin's in_client_form, held to the same pairs, does not do.
test('@lesson 32 hex in a client\'s form, the vectors\' own: each first digit, 0 to f, its top bit cleared and every other digit as it is, and a memory id minted of those bytes; a text of no memory id\'s grammar refused', () => PROOFS['document.memoryIds']!(entry));

test('every answer the cases name is the problem table\'s own, or of a code the table does not list yet, whose action is of the closed set', () => {
    const later = new Set<string>();
    for (const answer of Object.values(D.answers)) {
        if ('throws' in answer || answer.body === null || typeof answer.body !== 'object') continue;
        const body = answer.body as { code?: string; status: number; action: string; retryable: boolean; title: string };
        if (body.code === undefined) continue;
        const listed = (PROBLEMS as Readonly<Record<string, { status: number; action: string; retryable: boolean; title: string }>>)[body.code];
        if (listed === undefined) {
            later.add(body.code);
            assert.ok((ACTIONS as readonly string[]).includes(body.action), body.code);
        } else assert.deepEqual([body.status, body.action, body.retryable, body.title, answer.status], [listed.status, listed.action, listed.retryable, listed.title, listed.status], body.code);
    }
    assert.deepEqual([...later].sort(), ['later_open', 'later_refusal', 'later_reseal', 'later_too_long', 'later_transient'], 'the codes added later prove the decision is no list of codes');
});

test('every case of the vectors\' document part: the sends, their pages and instants, each envelope opened, what follows each answer, how the document ends; a document id minted of its grammar, new each time', () => PROOFS.document!(entry));

test('one envelope a page, never two for a page: each envelope opened, its payload the whole page, its provenance the page\'s', async () => {
    const c = caseNamed('three pages, each accepted at once');
    const sends = check(c, await run(c));
    for (const [number, content] of pagesByNumber(c)) {
        const ofPage = sends.filter((s) => s.page === number);
        if (ofPage.length !== 1) assert.fail(`page ${number} was split across ${ofPage.length} envelopes`);
        assert.equal(ofPage[0]?.content, content, `page ${number} in one piece`);
    }
});

test('the pages in their order, one after another: a page sent once the page before was accepted', async () => {
    const c = caseNamed('a document that meets a retry, a reseal and a refusal');
    const sends = check(c, await run(c));
    assert.deepEqual(sends.map((s) => s.page), [1, 2, 2, 3, 3, 4]);
    const numbered = caseNamed('a page numbered by the caller');
    assert.deepEqual(check(numbered, await run(numbered)).map((s) => s.page), [7, 8]);
});

// @lesson -- red with a flow that reads its project for the target and again for each page's envelope: a request whose project read a name
// first and the minted id after sent every page to a target that named it.
test('@lesson the document\'s project and Space are read once: one that reads a name first and the minted id after sends no page, the sealer refusing the name its target would hold', async () => {
    const c = caseNamed('three pages, each accepted at once');
    let reads = 0;
    const shifting = Object.defineProperty({}, 'projectId', { get: () => (reads++ === 0 ? 'mara-quellen' : R.projectId), enumerable: true });
    const ran = await run(c, shifting as Partial<DocumentIngest>);
    assert.deepEqual([ran.error instanceof TypeError, ran.events.filter((e) => e.kind === 'send').length, reads], [true, 0, 1]);
});

test('each page sealed at its send: the clock moves between pages, and a retry is sealed again after its wait', async () => {
    const c = caseNamed('three pages, each accepted at once');
    const iats = check(c, await run(c)).map((s) => s.header.iat);
    assert.deepEqual(iats, [0, 1, 2].map((i) => Math.floor((D.clock.startMs + i * D.clock.sendMs) / 1000)));
    assert.equal(new Set(iats).size, 3, 'a new instant for each page');
    const retried = caseNamed('a 503 masker_unavailable');
    const [first, second] = check(retried, await run(retried));
    assert.equal(second?.header.iat, Math.floor((D.clock.startMs + D.clock.sendMs + 5000) / 1000), 'the retry sealed after its wait');
    assert.notEqual(first?.body, second?.body, 'a new envelope for the retry');
});

test('a page keeps its key and its memory id across its retries and reseals, and each page has its own', async () => {
    const c = caseNamed('a document that meets a retry, a reseal and a refusal');
    const sends = check(c, await run(c));
    for (const page of [2, 3]) {
        const ofPage = sends.filter((s) => s.page === page);
        assert.equal(ofPage.length, 2);
        assert.deepEqual(new Set(ofPage.map((s) => `${s.key}/${s.memoryId}`)).size, 1, `page ${page}'s attempts: one key, one memory id`);
    }
    assert.equal(new Set(sends.map((s) => s.key)).size, 4, 'four pages, four keys');
    assert.equal(new Set(sends.map((s) => s.memoryId)).size, 4, 'four pages, four memory ids');
});

test('a 503 is retried after its Retry-After with the same key, resealed, then accepted', async () => {
    const c = caseNamed('a 503 masker_unavailable');
    const ran = await run(c);
    const sends = check(c, ran);
    assert.deepEqual(ran.events.filter((e) => e.kind === 'wait'), [{ kind: 'wait', ms: 5000 }]);
    assert.equal(sends[0]?.key, sends[1]?.key);
    assert.deepEqual(ran.result?.pages.map((p) => p.attempts), [2, 1]);
});

test('fetch\'s Headers are read as a mapping is: Retry-After by its name in any case', async () => {
    const c = caseNamed('a 503 masker_unavailable');
    const retryable = answerOf(c.answers[0] as string) as { body: unknown };
    const waits: number[] = [];
    let sent = 0;
    const ran = await run(c, {
        send: async () => (sent++ === 0 ? { status: 503, headers: new Headers({ 'Retry-After': '4' }), body: retryable.body } : { status: 202, headers: new Headers(), body: { jobId: `job_${'b'.repeat(32)}`, repeated: false } }),
        wait: async (ms) => { waits.push(ms); },
        pages: ['TEST: the only page.'],
    });
    assert.equal(ran.error, undefined);
    assert.deepEqual(waits, [4000]);
});

test('the budget spent: the page named, its attempts counted, no wait after the last, nothing sent after it', async () => {
    const c = caseNamed('the budget spent on retries');
    const ran = await run(c);
    check(c, ran);
    assert.ok(ran.error instanceof PageAttemptsSpent);
    assert.deepEqual([ran.error.page, ran.error.attempts, ran.error.status, ran.error.code], [2, 3, 503, 'masker_unavailable']);
    assert.deepEqual(ran.events.filter((e) => e.kind === 'wait').map((e) => (e as { ms: number }).ms), [5000, 5000]);
    assert.match(ran.error.message, /^page 2 spent its 3 attempts/);
});

test('a 413 stops the document at its page, its code in the error, and nothing is sent after it', async () => {
    const c = caseNamed('a 413 body_too_large');
    const ran = await run(c);
    const sends = check(c, ran);
    assert.ok(ran.error instanceof PageRefused);
    assert.deepEqual([ran.error.page, ran.error.status, ran.error.code], [2, 413, 'body_too_large']);
    assert.deepEqual(sends.map((s) => s.page), [1, 2], 'page 3 never sent');
    assert.match(ran.error.message, /^page 2 was refused: 413 body_too_large$/);
});

test('a page over the bound is refused before anything is sent, named, the bound in UTF-16 code units', async () => {
    const c = caseNamed('a page one unit past the bound');
    const ran = await run(c);
    check(c, ran);
    assert.equal(ran.events.length, 0, 'no send, no wait');
    assert.ok(ran.error instanceof PageUnsendable);
    assert.deepEqual([ran.error.page, ran.error.reason, ran.error.units, ran.error.bound], [2, 'too_long', MAX_CONTENT_UNITS + 1, MAX_CONTENT_UNITS]);
    assert.equal(ran.error.message, `nothing of the document was sent: page 2 is ${MAX_CONTENT_UNITS + 1} UTF-16 code units, past the bound of ${MAX_CONTENT_UNITS}`);
});

test('a resumption: the page an error named, sent again with its memory id and key, then the pages after it', async () => {
    const c = caseNamed('the budget spent on retries');
    const first = await run(c);
    const sends = check(c, first);
    assert.ok(first.error instanceof PageAttemptsSpent);
    const { page, memoryId, idempotencyKey } = first.error;
    const rest = c.pages.slice(page - 1) as string[];
    const resumed: VectorCase = {
        ...c, name: `${c.name}, resumed`, pages: [{ content: rest[0], number: page, memoryId, idempotencyKey }, ...rest.slice(1)], answers: ['repeated', 'accepted'].map((repeated, i) => ({
            status: 202, headers: {}, body: { status: 'Accepted', jobId: `job_${String(i).repeat(32)}`, state: 'queued', repeated: repeated === 'repeated' },
        })), sends: [], outcome: { ingested: [] },
    };
    const again = await run(resumed);
    const resent = sendsOf(resumed, again);
    assertNoPageSplit(resumed, resent);
    assert.deepEqual(resent.map((s) => [s.page, s.memoryId, s.key]), [[2, memoryId, idempotencyKey], [3, resent[1]?.memoryId, resent[1]?.key]]);
    assert.equal(resent[0]?.memoryId, sends.find((s) => s.page === 2)?.memoryId, 'the memory id of the first time');
    assert.deepEqual(again.result?.pages.map((p) => [p.number, p.repeated]), [[2, true], [3, false]]);
});

test('@lesson a declared document stopped and resumed with the speaker and the source its error names: every send of both runs carries the one declaration, which the core holds every page of a version to', async () => {
    const c = caseNamed('a declared document refused at its second page');
    const first = await run(c);
    const sends = check(c, first);
    assert.ok(first.error instanceof PageRefused);
    const { page, memoryId, idempotencyKey, speaker, source } = first.error;
    assert.deepEqual([speaker, source], ['person', 'said'], 'the error names the declaration');
    const rest = c.pages.slice(page - 1) as ReadonlyArray<{ content: string }>;
    const resumed: VectorCase = {
        name: `${c.name}, resumed`, speaker, source, pages: [{ content: rest[0]?.content, number: page, memoryId, idempotencyKey }, rest[1]?.content as string],
        answers: ['accepted', 'accepted'].map((_, i) => ({ status: 202, headers: {}, body: { status: 'Accepted', jobId: `job_${String(i + 4).repeat(32)}`, state: 'queued', repeated: false } })),
        sends: [], outcome: { ingested: [] },
    };
    const again = await run(resumed);
    const resent = sendsOf(resumed, again);
    assert.deepEqual(resent.map((s) => s.page), [2, 3], 'the refused page, then the page after it');
    const declarations = [...sends, ...resent].map((s) => JSON.parse(s.payload.toString('utf8')) as { speaker?: string; source?: string }).map((p) => `${p.speaker} ${p.source}`);
    assert.deepEqual([...new Set(declarations)], ['person said'], 'one declaration on every send of both runs');
    assert.deepEqual(again.result?.pages.map((p) => p.number), [2, 3]);
});

test('a document sent whole and stopped, resumed with the version its error names: the page it names with its ids, and every page of the version one id and one list, the id minted the first time', async () => {
    const c = caseNamed('a document sent whole stopped by a send that throws');
    const first = await run(c);
    const sends = check(c, first);
    assert.ok(first.error instanceof DocumentStopped);
    const { page, memoryId, idempotencyKey, version } = first.error;
    assert.ok(version !== null, 'the error names the version');
    assert.match(version.id, DOCUMENT_VERSION);
    assert.equal(version.pages, '1-2');
    const jobId = `job_${'7'.repeat(32)}`;
    const resumed: VectorCase = {
        ...c, name: `${c.name}, resumed`, version, pages: [{ content: (c.pages[page - 1] as { content: string }).content, number: page, memoryId, idempotencyKey }],
        answers: [{ status: 202, headers: {}, body: { status: 'Accepted', jobId, state: 'queued', repeated: true } }],
        sends: [{ page, iat: Math.floor(D.clock.startMs / 1000), then: 'next', documentPage: `${R.sourceDoc}/${page}/${version.id}` }],
        outcome: { ingested: [{ number: page, memoryId, idempotencyKey, jobId, repeated: true, attempts: 1 }], version },
    };
    const resent = check(resumed, await run(resumed));
    assert.deepEqual([...new Set([...sends, ...resent].map((s) => `${s.version} ${s.list}`))], [`${version.id} 1-2`], 'the first sending and the resumption, one version');
});

test('the most runs a list holds: a document sent whole in 256 runs is sent, its list on its pages, and in 257 it is refused before anything is sealed', async () => {
    const c = caseNamed('a document sent whole in 257 runs');
    check(c, await run(c));
    const odd = Array.from({ length: MAX_PAGE_LIST_RUNS }, (_, i) => 2 * i + 1);
    const within: VectorCase = {
        ...c, name: `${c.name}, its last page left out: 256 runs`, pages: c.pages.slice(0, -1), answers: ['401 unauthorized'],
        sends: [{ page: 1, iat: Math.floor(D.clock.startMs / 1000), then: 'stop', documentPage: `${R.sourceDoc}/1/${D.mintedVersionId}` }],
        outcome: { refused: { page: 1, attempts: 1, status: 401, code: 'unauthorized', ingested: [], version: { id: D.mintedVersionId, pages: odd.join(',') } } },
    };
    check(within, await run(within));
});

test('a version refused names what is wrong: given without whole, of another grammar, a page given outside its list, a page of it skipped, its end not reached, its runs past the bound', async () => {
    const said: ReadonlyArray<readonly [string, RegExp]> = [
        ['a version given without whole', /^a version is given only with whole: true, to resume /],
        ['a version that is no object', /^a version is an object, its id and its pages/],
        ['a version whose id is in uppercase hex', /^a version's id is 32 lowercase hex$/],
        ['a version whose id is one digit short', /^a version's id is 32 lowercase hex$/],
        ['a version with no list', /^a version's pages are a list of runs, 1-3,5-8, in its one spelling, 256 runs at most$/],
        ['a version whose list is not in its one spelling', /^a version's pages are a list of runs, 1-3,5-8, in its one spelling, 256 runs at most$/],
        ['a page given that is not among the version\'s pages', /^page 4 is not among the pages of its version, 1-3,5-8: with a version, /],
        ['a page of the version\'s list skipped between two pages given', /^page 3 of its version, 1-4, is skipped between page 2 and page 4: with a version, /],
        ['a page of the version\'s list skipped across its gap', /^page 5 of its version, 1-3,5-8, is skipped between page 3 and page 6: with a version, /],
        ['pages that stop before the version\'s last page', /^the pages given end at page 2, before the last page of their version, 1-3: with a version, /],
        ['a document sent whole in 257 runs', /^a document sent whole lists its pages in 256 runs of consecutive numbers at most, and the pages given make 257: the pages missing between them, sent empty, join the runs$/],
    ];
    for (const [prefix, message] of said) {
        const c = caseNamed(prefix);
        const ran = await run(c);
        check(c, ran);
        assert.ok(ran.error instanceof TypeError, prefix);
        assert.match(ran.error.message, message, prefix);
    }
});

test('a 409 version_open stops the document at its page, naming the open version; sent again from that page with closes that id, every page carries it, the page with the ids of the first time, and the document goes on', async () => {
    const c = caseNamed('a 409 version_open, a page sent alone while a version of its document is open');
    const first = await run(c);
    const sends = check(c, first);
    assert.ok(first.error instanceof PageRefused);
    const { page, memoryId, idempotencyKey, openVersion } = first.error;
    assert.deepEqual([page, first.error.status, first.error.code], [2, 409, 'version_open']);
    assert.ok(openVersion !== null && DOCUMENT_VERSION.test(openVersion), 'the open version, a version\'s id');
    assert.equal(first.error.message, `page 2 was refused: 409 version_open, version ${openVersion} open on its document`);
    assert.deepEqual(sends.map((s) => [s.page, s.closes]), [[1, null], [2, null]], 'page 3 never sent, and no page closes anything the first time');
    // The resumption the vectors hold is this one: the refused page with its number and its ids, the page after it, closes the open version.
    const again = caseNamed('the document a 409 version_open stopped');
    const rest = c.pages.slice(page - 1) as ReadonlyArray<{ readonly content: string; readonly memoryId: string; readonly idempotencyKey: string }>;
    assert.deepEqual(again.pages, [{ content: rest[0]?.content, number: page, memoryId, idempotencyKey }, rest[1]], 'the pages from the refused one, its ids kept');
    assert.equal(again.closes, openVersion, 'closes, the version the error named');
    const jobs = [`job_${'5'.repeat(32)}`, `job_${'6'.repeat(32)}`];
    const resumed: VectorCase = {
        ...again, name: `${c.name}, sent again closing the version the error named`, closes: openVersion,
        answers: jobs.map((jobId) => ({ status: 202, headers: {}, body: { status: 'Accepted', jobId, state: 'queued', repeated: false } })),
        sends: [0, 1].map((i) => ({ page: page + i, iat: Math.floor((D.clock.startMs + i * D.clock.sendMs) / 1000), then: 'next' as const, documentPage: `${R.sourceDoc}/${page + i}`, ...(i === 0 ? { pagesFollow: true as const } : {}) })),
        outcome: { ingested: [{ number: 2, memoryId, idempotencyKey, jobId: jobs[0] as string, repeated: false, attempts: 1 }, { number: 3, jobId: jobs[1] as string, repeated: false, attempts: 1 }] },
    };
    const resent = check(resumed, await run(resumed));
    assert.deepEqual(resent.map((s) => [s.page, s.closes]), [[2, openVersion], [3, openVersion]], 'every page sent again closes the open version');
    assert.deepEqual([resent[0]?.memoryId, resent[0]?.key], [memoryId, idempotencyKey], 'the refused page, its ids of the first time');
});

test('closes refused names what is wrong: given with whole or beside a version, of another grammar than a version\'s id', async () => {
    const said: ReadonlyArray<readonly [string, RegExp]> = [
        ['closes with whole: true', /^closes is given only with pages sent alone, never with whole: true nor with a version$/],
        ['closes beside the version a stop named, whole: true', /^closes is given only with pages sent alone, never with whole: true nor with a version$/],
        ['closes beside a version given without whole', /^closes is given only with pages sent alone, never with whole: true nor with a version$/],
        ['closes in uppercase hex', /^closes is a version's id, 32 lowercase hex$/],
        ['closes one digit short', /^closes is a version's id, 32 lowercase hex$/],
        ['closes that is no text', /^closes is a version's id, 32 lowercase hex$/],
    ];
    for (const [prefix, message] of said) {
        const c = caseNamed(prefix);
        const ran = await run(c);
        check(c, ran);
        assert.ok(ran.error instanceof TypeError, prefix);
        assert.match(ran.error.message, message, prefix);
        assert.equal(ran.events.length, 0, `${prefix}: nothing sealed, nothing sent`);
    }
});

test('pagesFollow refused names what is wrong: given with whole, or of another type than a boolean', async () => {
    for (const [prefix, message] of [
        ['pagesFollow with whole: true', /^pagesFollow is given only with pages sent alone, never with whole: true$/], ['pagesFollow that is no boolean', /^pagesFollow is true or false$/],
    ] as const) {
        const c = caseNamed(prefix);
        const ran = await run(c);
        check(c, ran);
        assert.ok(ran.error instanceof TypeError, prefix);
        assert.match(ran.error.message, message, prefix);
        assert.equal(ran.events.length, 0, `${prefix}: nothing sealed, nothing sent`);
    }
});

test('a memory id refused names the form a write binds: one of the reserved form, the core\'s own, as one of another grammar, before anything is sealed, the page before it never sent', async () => {
    const said: ReadonlyArray<readonly [string, number]> = [
        ['a memory id of the reserved form, its first digit 8', 1], ['a memory id of the reserved form, its first digit f', 2], ['a memory id in uppercase hex', 1],
        ['a memory id one digit short', 1],
    ];
    for (const [prefix, page] of said) {
        const c = caseNamed(prefix);
        const ran = await run(c);
        check(c, ran);
        assert.ok(ran.error instanceof TypeError, prefix);
        assert.equal(ran.error.message, `page ${page}: a memory id is 32 lowercase hex, its first digit 0 to 7, a client's form`, prefix);
        assert.equal(ran.events.length, 0, `${prefix}: nothing sealed, nothing sent`);
    }
});

test('a wait that throws stops the document at its page, the cause kept; a transport that answers no status stops it too', async () => {
    const c = caseNamed('a 503 masker_unavailable');
    const abort = new Error('TEST: the caller gave up');
    const ran = await run(c, { wait: async () => { throw abort; } });
    assert.ok(ran.error instanceof DocumentStopped && !(ran.error instanceof PageAttemptsSpent));
    assert.deepEqual([ran.error.page, ran.error.attempts, ran.error.cause], [1, 1, abort]);
    const mute = await run(c, { send: async () => undefined as unknown as DocumentAnswer });
    assert.ok(mute.error instanceof DocumentStopped);
    assert.ok(mute.error.cause instanceof TypeError);
});

test('what the client mints for a document: a memory id of 32 random hex in a client\'s form and a random UUID for each page, a version\'s id of 32 random hex, new each time', async () => {
    const c = caseNamed('a 503 masker_unavailable');
    const [one, two] = [check(c, await run(c)), check(c, await run(c))];
    assert.notEqual(one[0]?.memoryId, two[0]?.memoryId);
    assert.notEqual(one[0]?.key, two[0]?.key);
    const whole = caseNamed('a document sent whole with no version given');
    const [first, second] = [check(whole, await run(whole)), check(whole, await run(whole))];
    assert.match(first[0]?.version as string, DOCUMENT_VERSION);
    assert.notEqual(first[0]?.version, second[0]?.version, 'a new version each time a document is sent whole');
});

test('every kind of stop names the closes the call gave -- refused, attempts spent, a transport that throws, one that answers no status, a wait that throws, a 202 whose job cannot be read --, for the resumption to give back', async () => {
    const closes = 'fedcba9876543210fedcba9876543210';
    const accepted: VectorAnswer = { status: 202, headers: { 'content-type': 'application/json' }, body: { jobId: `job_${'a'.repeat(32)}`, repeated: false } };
    const retry = '503 unavailable, Retry-After 5';
    const of = (answers: ReadonlyArray<VectorAnswer | string>, extra: Record<string, unknown> = {}) =>
        ({ name: 'TEST a stop', pages: ['TEST page one.', 'TEST page two.'], closes, maxAttempts: 2, answers, ...extra }) as unknown as VectorCase;
    let sent = 0;
    const noStatus = { send: async () => (sent++ === 0 ? structuredClone(accepted) as DocumentAnswer : {} as DocumentAnswer) };
    const stops: Array<[string, Ran, new (...args: never[]) => DocumentStopped]> = [
        ['refused', await run(of([accepted, '403 later_refusal, a code added later'])), PageRefused],
        ['attempts spent', await run(of([accepted, retry, retry])), PageAttemptsSpent],
        ['transport throws', await run(of([accepted, { throws: 'TEST: the transport threw' }])), DocumentStopped],
        ['no status', await run(of([accepted]), noStatus), DocumentStopped],
        ['wait throws', await run(of([accepted, retry]), { wait: async () => { throw new Error('TEST: the wait threw'); } }), DocumentStopped],
        ['202 with no job', await run(of([accepted, '202 with an empty body'])), DocumentStopped],
    ];
    for (const [name, ran, kind] of stops) {
        assert.ok(ran.error instanceof kind, `${name}: ${String(ran.error)}`);
        const stop = ran.error as DocumentStopped;
        assert.deepEqual([stop.page, stop.closes, stop.version, stop.ingested.map((p) => p.number)], [2, closes, null, [1]], name);
    }
    const none = await run(of([{ throws: 'TEST: the transport threw' }], { pages: ['TEST page one.'], closes: undefined }));
    assert.ok(none.error instanceof DocumentStopped && none.error.closes === null, String(none.error));
});

// @lesson -- red with a row of the document's taken out of the client format's table, bound to another group, or a function its proof calls that
// no row of its group names (testing/functionsTable.ts, bindingFaults): a function one client lacks passed.
test('@lesson each row of the client format\'s table of the document\'s groups is bound to their proofs: each calls, of the table\'s functions, those of its group\'s rows alone, every function of each row and one of each group\'s at least', async () => {
    const rows = functionsTable().filter((row) => row.vectors.some((group) => DOCUMENT_GROUPS.includes(group)));
    assert.deepEqual(rows.flatMap((row) => row.vectors).sort(), [...DOCUMENT_GROUPS].sort(), 'the control: the document\'s rows read');
    assert.deepEqual(await bindingFaults(rows, PROOFS, entry), []);
});
