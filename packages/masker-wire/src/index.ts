// The internal channel core -> masker, on mTLS: what each call carries and what it answers, bytes in base64url. No call carries or
// answers anything in clear the core does not hold already: an envelope only the masker opens, wraps only the masker opens, ciphertexts
// under a Space's epoch key or under the masker's own key (a question's continuation), the masked text and what it shows in clear, opaque
// ids, entries and commitments. The calls: ingest.mask and derived.mask mask a write and answer it with its text's vocabulary;
// ingest.fingerprint keys an operation's idempotency; epoch.reseal moves a write's ciphertexts to the Space's current epoch; keys.mint
// mints a workspace's root or a Space's first epoch key; question.mask masks a search's question as its project's documents were,
// read-only; compute runs an operation on Tier 3 values and answers an opaque handle, its result sealed; completion sends an answer's
// masked prompt to the chat model and answers what it wrote masked (completion.ts). Each request and answer is below, the readers end it.
import type { Tier3Mark, VocabularyEntries, WireIdentity, WirePair, WireUrlWriting } from './write.ts';
import { isVocabularyEntry, isVocabularyId } from '../../gbtag/src/vocabulary.ts';
import { CONTINUATION_FORM, QUESTION_WANTS, RESULT_KINDS, RESULT_TAG, type QuestionWant, type ReleasedCandidates, type ResultKind, type SealedResult } from './answer.ts';
import { MAX_DICTIONARY_PIECES, MAX_WRITE_DICTIONARY_BYTES } from './derivedBounds.ts';
import {
    fieldsOf, isSource, isWriters, isZone, SEARCH_FIELDS, SEARCH_MOST_FIELDS, SEARCH_MOST_ROWS, SEARCH_MOST_SPACES, SOURCES, SPACE_ID, SPEAKERS, type ClearRendering,
    type HistoryRendering, type KeptReleased, type Source, type Speaker,
} from './edge.ts';
import type { OpenedToolName, ToolCatalog } from './tools.ts';
import { DOCUMENT_ID, MODEL_REFUSALS, RELEASED_TAG, RELEASED_TAGS_MOST, RELEASE_DESTINATION, isRememberedFact, isReplaces, type CompletionModelCall, type RememberedFact, type Replaces } from './completion.ts';
import type { LedgerSummary } from './ledger.ts';
import type { TextInPlace } from './erasureText.ts';
import type { ComputePlan } from './plan.ts';
import type { WireWrap } from './wrap.ts';
import { KEPT_CANONICAL_BYTES } from './blobWidths.ts';
import { NAME_KEYS_MOST, type Vetoes } from './identity.ts';
import { isWordKeys } from './wordKeys.ts';
import type { MaskingProfile } from './profile.ts';
import { isFamilies, isPresentation, type ExitFamily, type ExitPolicy, type SealedPresentation } from './policy.ts';
import { CLEAR_NAMES_MOST } from '../../seal/src/formats.ts';
import { firstMember, isPayloadRefusal, strangerIn, unless, type FormFault, type PayloadRefusal } from './formFault.ts';
import { TYPE_READINGS_MOST, isTypeReading, type TypeReading } from './typeReadings.ts';
import { RECORD_ISSUES, RECORD_ISSUES_MOST, RECORD_MAC, RECORD_PATH, TYPED_ID, TYPED_RECORDS_MOST, type RecordBinding, type RecordIssue, type RecordRefusal, type TypedContract, type TypedRecords } from './typed.ts';
import type { CopiedMaterial } from './edge.ts';

/** Each call's path on the masker's listener. */
export const MASKER_PATHS = Object.freeze({
    ingestMask: '/internal/v1/ingest/mask',
    ingestFingerprint: '/internal/v1/ingest/fingerprint',
    epochReseal: '/internal/v1/epoch/reseal',
    keyMint: '/internal/v1/keys/mint',
    derivedMask: '/internal/v1/derived/mask',
    typeMask: '/internal/v1/type/mask',
    completion: '/internal/v1/completion',
    questionMask: '/internal/v1/question/mask',
    turnMask: '/internal/v1/turn/mask',
    turnFingerprint: '/internal/v1/turn/fingerprint',
    compute: '/internal/v1/compute',
    toolMask: '/internal/v1/tool/mask',
    planCompute: '/internal/v1/plan/compute',
    replyRender: '/internal/v1/reply/render',
    releaseAdmit: '/internal/v1/release/admit',
    release: '/internal/v1/release',
    erasureKeep: '/internal/v1/erasure/keep',
    erasureKeepPart: '/internal/v1/erasure/keep/part',
    erasureHandles: '/internal/v1/erasure/handles',
    erasureRewrite: '/internal/v1/erasure/rewrite',
    erasureOthers: '/internal/v1/erasure/others',
    erasureReseal: '/internal/v1/erasure/reseal',
    erasureForget: '/internal/v1/erasure/forget',
    identityStep: '/internal/v1/identity/step',
    identityStage: '/internal/v1/identity/stage',
    identityClasses: '/internal/v1/identity/classes',
    identityArchives: '/internal/v1/identity/archives',
    identityUnlinked: '/internal/v1/identity/unlinked',
    identityList: '/internal/v1/identity/list',
    identityRuntime: '/internal/v1/identity/runtime',
} as const);

/**
 * A project's id: a letter or a digit, then up to 114 of letters, digits, '_' and '-', narrow enough for a system outside this repository
 * to take as its own key. The one copy: the CHECK projects_project_id_format is written from it (services/core/src/schema/core-hierarchy.ts),
 * and neither the core nor the masker mints outside it; a client's id is held to the form the core mints (packages/seal, MINTED_PROJECT_ID).
 */
export const PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,114}$/;

/** The header the core's trace id travels in, 32 lowercase hex, so that the masker's lines of a request carry it. */
export const TRACE_HEADER = 'gb-trace-id';

/**
 * The header a call's budget travels in: the milliseconds its request has left at the core, less what the core keeps for its own work
 * after the call, a decimal integer from 1. The masker works on a call no longer than it, nor than its own deadline, and answers
 * deadline_passed at its end: an answer later than the core's deadline has no one to read it.
 */
export const BUDGET_HEADER = 'gb-budget-ms';
export const BUDGET_MS = /^[1-9][0-9]{0,8}$/;

/**
 * The header a page's call carries, beside its budget, the budget its route gives a call whose request spent none of its time before it --
 * the core's deadline less what it keeps after the call --, of BUDGET_MS's grammar: what the masker weighs a page's own work against
 * (services/masker/src/calls/turns.ts), a budget shorter than it time its request spent elsewhere, no work of the page's.
 */
export const FULL_BUDGET_HEADER = 'gb-budget-full-ms';

/**
 * The header every answer of the masker declares its places in: the calls of the ingest's class -- `ingest.mask`, `derived.mask`, `type.mask`,
 * the edge's writes -- it serves at once and those it holds waiting, a decimal integer from 1, past which it refuses one `masker_busy`. What a caller
 * sends of that class at once is held to it (services/core/src/worker/ingestWorker.ts): no number of the masker's is the core's to know.
 */
export const PLACES_HEADER = 'gb-masker-places';
export const PLACES = /^[1-9][0-9]{0,8}$/;

/** The most bytes of a call's body and of its answer, in UTF-8: a body of the core's bound, sealed, and what comes of it. Provisional. */
export const MASKER_CALL_MAX_BYTES = 32 * 1024 * 1024;

/** A wrap the masker wrote for itself, as the core carries it (wrap.ts). */
export * from './wrap.ts';

/** A project's masking profile (profile.ts). */
export * from './profile.ts';
export * from './wordKeys.ts';

/** An EC P-256 public key: the client's, the one the core read off the row the bearer names. */
export type WireJwk = { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string };

/** A name's identity the registry knows: its saved type, the registry's, which a write keeps for that name. */
export type KnownIdentity = { readonly id: string; readonly type: 'PERSON' | 'ORGANIZATION' | 'LOCATION'; readonly words?: readonly string[] };


/**
 * The generation of a project's registry: the newest of its identities' classes the core published, from 0, none published. The core reads
 * it in a request's first statement and passes it in every masking call of the request, a member none goes without; the masker stamps it
 * (services/masker/src/maskedBy.ts), so that two writes stamped with one generation read one published state.
 */
export type RegistryGeneration = number;

/** A document's session's id: 32 lowercase hex, 16 random bytes the core mints for each run of a document's pages through the masker. */
export const SESSION_ID = /^[a-f0-9]{32}$/;

/**
 * A document as one session: its pages masked in order, each call naming it, the core passing each the known identities and the identity's
 * published generation it read for the document, which a name saved does not move, and the names its earlier pages proposed. Its id the
 * core's, for one document; its cache, its scope and its ends: services/masker/src/calls/sessions.ts.
 */
export type MaskSession = {
    readonly id: string;
    /** The project's erasure mark the stage read before it masked (core.erasure_marks): a safe integer from 0. */
    readonly erasureMark: number;
    /** On the document's last page: the masker ends the session once it has answered it. */
    readonly last?: true;
};

/**
 * What the core tells the masker of a sealed call: who it admitted and under what, each compared with the
 * envelope's protected header by the masker, which works under the envelope's scope and never under this one's.
 */
export type CallContext = {
    /** The subject, as the core declares it: informative, for the core is trusted for authorization. */
    readonly subject: string;
    readonly workspace: string;
    readonly spaces: readonly string[];
    /**
     * An ingest's call names `ingest`, a question's `search`, a turn's `chat`, a history's `history`, an opened tool's its name (packages/seal,
     * ENVELOPE_OPERATIONS); the first phase.
     */
    readonly operation: 'ingest' | 'search' | 'chat' | 'history' | OpenedToolName;
    readonly phase: 'create';
    /** The SHA-256 of the credential the core admitted, 64 lowercase hex: the envelope's `sid`. */
    readonly sid: string;
    /** The Space's current epoch, read in the core's first statement. */
    readonly currentEpoch: number;
    /** The client's key the core verified the proof with: the row's current key, or its previous one inside the overlap. */
    readonly clientKey: WireJwk;
};

/**
 * A read's call context, a search's or an opened tool's, which may take a clear request: the call's context and the policy its request's
 * first statement read (policy.ts), its locale beside it. An ingest's consent is masked alone, and its context carries no policy.
 */
export type ReadCallContext = CallContext & { readonly policy: ExitPolicy & { readonly locale: 'en' } };

export type IngestMaskRequest = {
    readonly envelope: string;
    readonly proof: string;
    readonly context: CallContext;
    /** Every root in service of the workspace, one per kid of K_wrap: the masker opens the one it holds the key of. */
    readonly roots: readonly WireWrap[];
    /** Every wrap of the Space's current epoch in service, one per kid. */
    readonly epochKeys: readonly WireWrap[];
    /** The name identities the registry already knows, up to the core's bound: each keeps the registry's type in this write. */
    readonly knownIdentities: readonly KnownIdentity[];
    /** The project's vetoes, read beside the generation: no join the masking makes crosses one. */
    readonly vetoes: Vetoes;
    /** The registry's generation the request's first statement read: what the stamp names. */
    readonly registryGeneration: RegistryGeneration;
    /** The project's masking profile, read beside the generation (profile.ts): what the masking runs under, and what its stamp names. */
    readonly profile: MaskingProfile;
    /** The document's session the write is a page of; absent, the write is masked alone. */
    readonly session?: MaskSession;
    /** A typed write's contract, its version's the core read by the envelope's selector; absent, the write is a text's. */
    readonly contract?: TypedContract;
    /** What the core read for the tags the envelope declares the write copies (copies.ts); absent, it declares none. */
    readonly copied?: CopiedMaterial;
};

/**
 * The erasure key of a name a masking leaves in clear: `ek1_` and 64 lowercase hex, an imprint of its identity under the masker's K_erase, never its
 * id. The channel's one copy, of the core's column's shape (services/core/src/schema/columns.ts, ERASURE_KEY); the masker, whose decision imports
 * nothing of this package (tools/boundaries/policyObjects.test.ts), holds its keys to it in its lessons (services/masker/src/tags/erasure.test.ts).
 */
export const ERASURE_KEY = /^ek1_[0-9a-f]{64}$/;

/** The key of a word in clear of such a name: `ec1_` and 64 lowercase hex; the core's PIECE_KEY. */
export const PIECE_KEY = /^ec1_[0-9a-f]{64}$/;

/** A Tier 3 tag of gbtag/1's strict grammar (packages/gbtag/src/grammar.ts), its namespace in the first group; the core's contract reads a mark by it. */
export const TIER3_TAG = /^\[(?:AMOUNT|ADDRESS|DOB)_([0-9a-f]{16})_[1-9][0-9]{0,5}\]$/;

/** A document's id, as a page's provenance names it: the PDF client's, no room for a word. */
export const PDF_DOCUMENT_ID = /^pdf_[a-f0-9]{16}$/;

/** A page's number, as the PDF client sends it, a decimal string, at most MAX_PAGE_NUMBER. */
export const PAGE_NUMBER = /^[1-9][0-9]{0,9}$/;

/**
 * The largest page number, what the core's column takes (an integer): one copy, which the masker's reading of a page, the core's contract and
 * the clients read. Ten digits admit more, and a page past it would meet the core's contract only after the model had read it.
 */
export const MAX_PAGE_NUMBER = 2_147_483_647;

/**
 * The most identities a request names, and the most lookup pairs: one list on every row of its family. The masker refuses past
 * them before it seals anything, too_many_identities, and the core's contract holds any writer to them.
 */
export const MAX_ENTITY_ANCHORS = 512;
export const MAX_MENTION_LOOKUP_PAIRS = MAX_ENTITY_ANCHORS * 2;

/** The most messages of its thread a turn reads, the newest. */
export const THREAD_MESSAGES = 6;

/**
 * A partial name's anchor in a turn's conversation: a lookup pair (ml1_) of a person
 * its last messages named, and that person's id. A turn's masking is handed at most its last THREAD_MESSAGES' pairs, each write's at the most.
 */
export type ConversationAnchor = { readonly key: string; readonly id: string };
export const MAX_CONVERSATION_ANCHORS = THREAD_MESSAGES * MAX_MENTION_LOOKUP_PAIRS;

/**
 * The most pairs of a page's URL writings (WireUrlWriting): the anchors' bound. A writing stands in place of two identities where two URLs
 * read its value two ways, so a page within the anchors may pass it: the masker refuses past it as past them, too_many_identities, before
 * it seals anything, and the core's contract holds any writer to it.
 */
export const MAX_URL_WRITINGS = MAX_ENTITY_ANCHORS;

/**
 * The longest content a payload holds, in UTF-16 code units, the unit of the model's windows: past it the masker refuses before any
 * detector or the model reads a word, content_too_long, a refusal that lasts; a client sends a document a page at a time, each page
 * within it. Provisional, to the final benchmark.
 */
export const MAX_CONTENT_UNITS = 20_000;

/** The most levels a payload holds: the object and its provenance, and a margin for a refusal to come from its reader. */
export const PAYLOAD_MAX_DEPTH = 32;
/** The most objects and lists a payload holds: a provenance is one. Its content is one string, whatever its length. */
export const PAYLOAD_MAX_CONTAINERS = 4_096;

/**
 * The most tags a content within MAX_CONTENT_UNITS shows, each name or value a character and a separator at the least: what sizes the
 * densest page's dictionary (services/masker/src/codec/gbc1.ts, MAX_PIECES), the keys and the Tier 3 marks a write names (the core's contract).
 */
export const MAX_CONTENT_TAGS = MAX_CONTENT_UNITS / 2;

/**
 * A derived masking's source at the most, in public counts alone: its texts' UTF-16 units, a request's masked question among them, and the
 * writes they name. Past either, source_too_large before any key or work; past the dictionaries' bytes MAX_SOURCE_WRITES of the most take,
 * too, which no source within them reaches. Provisional, to the final benchmark.
 */
export const MAX_SOURCE_UNITS = 1_000_000;
export const MAX_SOURCE_WRITES = 64;
export const MAX_SOURCE_DICTIONARY_BYTES = MAX_SOURCE_WRITES * MAX_WRITE_DICTIONARY_BYTES;

/**
 * A computation's writes at the most, a call of compute or plan.compute: the namespaces its operands' tags name, the question's aside.
 * Past them the core refuses the call from its form before any store read, and the masker source_too_large before any key, as past the
 * dictionaries' bytes MAX_COMPUTE_WRITES of the most take, which no call within them reaches. Provisional, to the final benchmark.
 */
export const MAX_COMPUTE_WRITES = 64;
export const MAX_COMPUTE_DICTIONARY_BYTES = MAX_COMPUTE_WRITES * MAX_WRITE_DICTIONARY_BYTES;

/** A page's number of the page's grammar: PAGE_NUMBER, and at most MAX_PAGE_NUMBER. */
const isPageNumber = (value: string): boolean => PAGE_NUMBER.test(value) && Number(value) <= MAX_PAGE_NUMBER;

/**
 * A version of a document's id: 16 random bytes in lowercase hex, which the client mints for each version it sends whole and every page of
 * the version carries, a resumption's among them (docs/architecture/formats/client.md). It names the version and orders nothing: the order of a
 * document's versions is the core's, the receipt's ticket of each version's first admitted page (services/core/src/repositories/maskedIngest.ts).
 */
export const DOCUMENT_VERSION = /^[a-f0-9]{32}$/;

/**
 * The header a sealed request names its document's page in, its document, its number and, on a page of a version sent whole, the
 * version's id: what the core reads the document's session by before the masking, and holds the masked provenance to after it.
 */
export const DOCUMENT_PAGE_HEADER = 'gb-document-page';

/**
 * The header in which a page sent alone says, by PAGES_FOLLOW, that whoever sends it goes on with other pages of its document: the brief of its version is then asked
 * for later, and the next page's version, which takes its place, has one in its stead (services/core/src/repositories/documentStages.ts, BRIEF_AFTER_MS). A hint about
 * when, and no more: any other value is as none, nothing is refused for it, and no reader, no order and no fingerprint turns on it.
 */
export const PAGES_FOLLOW_HEADER = 'gb-pages-follow';
export const PAGES_FOLLOW = 'true';

/**
 * The header a sealed request names the memory its write replaces in, the document its payload's `replaces` names: what the core reads its
 * writer's candidate Spaces for before the masking, and holds the masked request's replacement to after it.
 */
export const REPLACES_HEADER = 'gb-replaces';

/** The header's text, `<sourceDoc>/<pageNumber>[/<version>]`, each part of its member's grammar above: one copy of each. */
export const DOCUMENT_PAGE = new RegExp(`^(${[PDF_DOCUMENT_ID, PAGE_NUMBER].map((g) => g.source.slice(1, -1)).join(')/(')})(?:/(${DOCUMENT_VERSION.source.slice(1, -1)}))?$`);

/** A page as the header names it: its document, its number, and its version's id, or none for a page sent alone. */
export type NamedPage = { readonly sourceDoc: string; readonly pageNumber: number; readonly version: string | null };

/** The header's text read, or null when it is none: DOCUMENT_PAGE, the page's number at most MAX_PAGE_NUMBER. */
export function readDocumentPage(text: unknown): NamedPage | null {
    const parts = typeof text === 'string' ? DOCUMENT_PAGE.exec(text) : null;
    if (parts === null || !isPageNumber(parts[2] as string)) return null;
    return Object.freeze({ sourceDoc: parts[1] as string, pageNumber: Number(parts[2]), version: parts[3] ?? null });
}

/** A page's header text, in the one spelling readDocumentPage reads. */
export function documentPageText(page: NamedPage): string {
    return `${page.sourceDoc}/${page.pageNumber}${page.version === null ? '' : `/${page.version}`}`;
}

/**
 * A memory id: 32 lowercase hex, as every CHECK and every reader of a row's id holds it, in one of two forms its first digit's top bit tells: a
 * client's, 0 to 7, the one form a write binds (CLIENT_MEMORY_ID); the reserved form, 8 to f, the core's own, in which it mints every other id of
 * a family's rows (inReservedForm, below): no id a write names is one the core minted.
 */
export const MEMORY_ID = /^[a-f0-9]{32}$/;


/** The top bit of a memory id's first digit, which tells its form: clear in a client's, set in the reserved one. */
const RESERVED_BIT = 0x8;

function withFormBit(hex: string, set: boolean): string {
    if (!MEMORY_ID.test(hex)) throw new Error('a memory id is 32 lowercase hex');
    const first = Number.parseInt(hex[0] as string, 16);
    return (set ? first | RESERVED_BIT : first & ~RESERVED_BIT).toString(16) + hex.slice(1);
}

/** 32 lowercase hex in a client's form, its first digit's top bit cleared and the rest as it is: a client's id from 16 random bytes in hex. */
export function inClientForm(hex: string): string {
    return withFormBit(hex, false);
}

/** 32 lowercase hex in the reserved form, its first digit's top bit set and the rest as it is: the core's id from a hash's first 32 digits. */
export function inReservedForm(hex: string): string {
    return withFormBit(hex, true);
}

/**
 * A new memory id, 16 random bytes in lowercase hex in a client's form: 127 random bits, the one form a write binds. The one copy the clients
 * and the local MCP server mint with, a write's id never a model's.
 */
export const newMemoryId = (): string => inClientForm([...globalThis.crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join(''));

/**
 * The most runs of pages a version's list holds. The list rides on every page of the version, in its envelope and its job, and is the
 * receipt's page set (core.document_receipts.pages) its first stage reads its pages by: 256 runs keep it within PAGE_LIST_MAX_CHARACTERS.
 * A version of more runs the client refuses before it sends anything (docs/architecture/formats/client.md, `pages`).
 */
export const MAX_PAGE_LIST_RUNS = 256;

/** The longest list of MAX_PAGE_LIST_RUNS runs: each two page numbers of ten digits and a hyphen, a comma between two. */
export const PAGE_LIST_MAX_CHARACTERS = MAX_PAGE_LIST_RUNS * 21 + MAX_PAGE_LIST_RUNS - 1;

/** A version's pages as runs, each its first and its last page, both included, in their order. */
export type PageList = ReadonlyArray<readonly [number, number]>;

const RUN = /^([1-9][0-9]{0,9})(?:-([1-9][0-9]{0,9}))?$/;

/**
 * A version's list of pages read, or null when it is not one (its grammar held by pageList.test.ts): increasing runs apart by one page at
 * least, `1-3,5-8`, so that a set of pages has one spelling; read on its length first, so that a text past the longest list is never split.
 */
export function parsePageList(text: unknown): PageList | null {
    if (typeof text !== 'string' || text.length === 0 || text.length > PAGE_LIST_MAX_CHARACTERS) return null;
    const parts = text.split(',');
    if (parts.length > MAX_PAGE_LIST_RUNS) return null;
    const runs: Array<readonly [number, number]> = [];
    let after = 0;
    for (const part of parts) {
        const run = RUN.exec(part);
        if (run === null) return null;
        const first = Number(run[1]);
        const last = run[2] === undefined ? first : Number(run[2]);
        if (last > MAX_PAGE_NUMBER || (run[2] !== undefined && last <= first) || (after > 0 && first <= after + 1)) return null;
        runs.push(Object.freeze([first, last] as const));
        after = last;
    }
    return Object.freeze(runs);
}

/** Whether a page is among a list's pages: a search of its runs, which are in their order. */
export function inPageList(list: PageList, page: number): boolean {
    let low = 0;
    let high = list.length - 1;
    while (low <= high) {
        const middle = (low + high) >> 1;
        const [first, last] = list[middle] as readonly [number, number];
        if (page < first) high = middle - 1;
        else if (page > last) low = middle + 1;
        else return true;
    }
    return false;
}

/** A list read by parsePageList, in its one spelling again: the text it was read from. */
export function pageListText(list: PageList): string {
    return list.map(([first, last]) => (first === last ? String(first) : `${first}-${last}`)).join(',');
}

/** The list of these pages, each a page's number and each past the one before, in its one spelling; null when they are none, or past MAX_PAGE_LIST_RUNS runs. */
export function pageListOf(pages: readonly number[]): string | null {
    if (pages.length === 0) return null;
    const runs: Array<readonly [number, number]> = [];
    let first = pages[0] as number;
    let last = first;
    for (const page of [...pages.slice(1), Number.NaN]) {
        if (page === last + 1) {
            last = page;
            continue;
        }
        runs.push([first, last]);
        first = page;
        last = page;
    }
    return runs.length > MAX_PAGE_LIST_RUNS ? null : pageListText(runs);
}

/**
 * What is wrong with a page's members taken together, or null: the one reading of the rule, the masker's (provenanceFault) and the core's
 * contract's, in both shapes of its metadata, so that the masker refuses what the core would -- half a page, one of `sourceDoc` and
 * `pageNumber` or `docType` alone -- before the model reads the page. Each member's own grammar is its reader's.
 */
export function pageMembersIssue(members: Readonly<Record<string, unknown>>): { readonly member: 'sourceDoc' | 'pages' | 'closes'; readonly message: string } | null {
    // A page is its document and its number, `sourceDoc` and `pageNumber`, and `docType`, `pages`, `version` and `closes` come with a page
    // alone; `pages` and `version` together, on each page of a document sent whole, the page among its version's pages; `closes`, the id of
    // the version a page sent alone closes, never on a version's page: the route closes that version when it is the one open on the
    // document, and admits the page (docs/architecture/formats/client.md).
    const page = members.sourceDoc !== undefined && members.pageNumber !== undefined;
    const half = (members.sourceDoc === undefined) !== (members.pageNumber === undefined);
    const beside = members.docType !== undefined || members.pages !== undefined || members.version !== undefined || members.closes !== undefined;
    if (half || (beside && !page)) return { member: 'sourceDoc', message: 'a page needs both sourceDoc and pageNumber' };
    if ((members.pages === undefined) !== (members.version === undefined)) return { member: 'pages', message: 'a version names its pages and its id together' };
    if (members.closes !== undefined && members.version !== undefined) return { member: 'closes', message: 'a page sent alone closes a version, never a page of a version' };
    if (members.pages === undefined) return null;
    const list = parsePageList(members.pages);
    if (list !== null && !inPageList(list, Number(members.pageNumber))) return { member: 'pages', message: 'a page is among the pages of its version' };
    return null;
}

/** A page's members, each with its own grammar: what a payload's provenance may hold. */
const PAGE_MEMBERS: Readonly<Record<string, (text: string) => boolean>> = Object.freeze({
    sourceDoc: (text) => PDF_DOCUMENT_ID.test(text), pageNumber: isPageNumber, docType: (text) => text === 'pdf', pages: (text) => parsePageList(text) !== null,
    version: (text) => DOCUMENT_VERSION.test(text), closes: (text) => DOCUMENT_VERSION.test(text),
});

/**
 * Where a payload's provenance cannot come back to the core, null where it can: a page's members alone, each of its closed grammar, read
 * together by pageMembersIssue (docs/architecture/formats/client.md). A connector's item is text a client wrote, which the columns would hold as it
 * came and no detector reads: refused inside the envelope, payload_invalid.
 */
export function provenanceFault(provenance: unknown): FormFault | null {
    if (provenance === null || typeof provenance !== 'object' || Array.isArray(provenance)) return unless(false);
    const members = provenance as Readonly<Record<string, unknown>>;
    const off = strangerIn(members, (member) => Object.hasOwn(PAGE_MEMBERS, member)) ?? firstMember(members, (value, member) => unless(typeof value === 'string' && PAGE_MEMBERS[member]!(value)));
    if (off !== null) return off;
    const issue = pageMembersIssue(members);
    return issue === null ? null : { at: [issue.member] };
}

/** Whether a provenance that travels names a page: its document and its number. */
export function namesPage(provenance: Readonly<Record<string, unknown>> | undefined): boolean {
    return provenance !== undefined && provenance.sourceDoc !== undefined && provenance.pageNumber !== undefined;
}

/** What an MCP's ingest tool writes where its call says none, local or hosted: a statement said by the agent that calls it. */
export const MCP_WRITING = Object.freeze({ speaker: 'agent', source: 'said' } as const);

/** What the client sent that is no secret and the core carries to the job: the family, and its provenance as the contract reads it. */
export type WireRequest = {
    readonly memoryId: string;
    /** The provenance as the client sent it in the envelope's payload, held to its form (provenanceFault): metadata the core's contract reads, never the content. */
    readonly metadata?: Readonly<Record<string, unknown>>;
    /** The writer's option to publish the family to its Space, present when the payload asked for it. */
    readonly publishToSpace?: true;
    /** Who the write says spoke, and what it is, present where the payload says; and the speaker's zone (isZone), where it names one. */
    readonly speaker?: Speaker;
    readonly source?: Source;
    readonly zone?: number;
    /** The memory it replaces, why, and the version its caller read, present where the payload names one. */
    readonly replaces?: Replaces;
    /** A typed write's selector and its records masked, each a part of the masked text the records render (renderRecords). */
    readonly typed?: TypedRecords;
};

/**
 * The most entries one text's vocabulary holds: a text within MAX_CONTENT_UNITS holds at most half as many words, each a character and a
 * separator at the least, and each word begins a phrase of one, two and three words. The core's contract bounds a page's entries by it.
 */
export const MAX_TEXT_ENTRIES = (MAX_CONTENT_UNITS / 2) * 3;

export type IngestMaskAnswer = {
    readonly masked: string;
    /** The masked text's vocabulary. */
    readonly vocabulary: VocabularyEntries;
    /**
     * The entries of what the masked text shows and no count counts, each once: its words past a phrase's bound, for no question's reading is
     * one, and the lines on which a typed record shows its key, which an entry of the vocabulary says. With the vocabulary's, an entry for
     * every word it shows in clear, its MAC as a later call's source (SourceMacs).
     */
    readonly uncountedEntries: readonly string[];
    readonly namespace: string;
    readonly anchors: readonly string[];
    readonly mentionLookup: readonly WirePair[];
    /**
     * The page's URL writings (services/masker/src/pipeline/mask.ts, MaskResult): each pair once, by the writing's id, then the other's, both
     * of `identities`, within MAX_URL_WRITINGS. What an erasure reads to reach a writing from the identity in whose place it stands.
     */
    readonly urlWritings: readonly WireUrlWriting[];
    readonly identities: readonly WireIdentity[];
    /** The family's dictionary, 1 to 16 gbc/1 blobs, in the order of their number. */
    readonly dictionary: readonly string[];
    /** Each identity's canonical, a gbc/1 blob of kind 1 under the Space's current epoch. */
    readonly values: ReadonlyArray<{ readonly id: string; readonly blob: string }>;
    /**
     * The keys of the names the profile leaves in clear, each once, in the order the names first stand (services/masker/src/pipeline/clearNames.ts):
     * the erasure key of each name wholly in clear (ERASURE_KEY), the key of each word in clear of such a name (PIECE_KEY). What the core stores
     * on the rows of the text, so that an erasure finds a name that has no tag. None under the default profile, which leaves no name in clear.
     */
    readonly erasureKeys: readonly string[];
    readonly pieceKeys: readonly string[];
    /**
     * Each Tier 3 tag of the masked text once, in the order it first stands, and whether its value is a person's by the category the masker
     * read it as (services/masker/src/categories.ts, PERSONAL): a date of birth, a personal date, an age are; an amount and an address the
     * reading does not tell, and the core's writer attributes them.
     */
    readonly tier3Tags: readonly Tier3Mark[];
    /** The epoch every ciphertext of this answer is under. */
    readonly epoch: number;
    /** The stamp, its one canonical text (services/masker/src/maskedBy.ts). */
    readonly maskedBy: string;
    /** F: HMAC-SHA256 under K_idem, 64 lowercase hex. */
    readonly fingerprint: string;
    /** The SHA-256 of the envelope's `idk`, 64 lowercase hex, which the core compares with the header's. */
    readonly idempotencyKeyDigest: string;
    readonly request: WireRequest;
    /** Counted, for the job's outcome: values past 1,024 bytes, redacted. */
    readonly redactedLarge: number;
};

export type IngestFingerprintRequest = {
    readonly envelope: string;
    readonly proof: string;
    readonly context: CallContext;
    readonly roots: readonly WireWrap[];
};

export type IngestFingerprintAnswer = { readonly fingerprint: string; readonly idempotencyKeyDigest: string };

export type EpochResealRequest = {
    readonly workspace: string;
    readonly space: string;
    /** The family's id: the client's memory id, an object field of the dictionary's associated data. */
    readonly family: string;
    readonly namespace: string;
    /** The Space's current epoch, as the core read it. */
    readonly currentEpoch: number;
    /** Every wrap of the epoch the ciphertexts are under, one per kid of K_wrap: purpose 4 once retired, or 2. The masker opens the one it holds, as in the first statement's. */
    readonly from: readonly WireWrap[];
    /** Every wrap of the current epoch, purpose 2, one per kid. */
    readonly to: readonly WireWrap[];
    readonly dictionary: readonly string[];
    readonly values: ReadonlyArray<{ readonly id: string; readonly blob: string }>;
};

export type EpochResealAnswer = {
    readonly epoch: number;
    readonly dictionary: readonly string[];
    readonly values: ReadonlyArray<{ readonly id: string; readonly blob: string }>;
};

/** The id of the call that generated a derived write's texts, as the core names it: a letter or a digit, then up to 127 of letters, digits, '.', '_', ':' and '-'. */
export const GENERATING_CALL = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/**
 * A write a derived text's source comes from: its family, its namespace, its Space -- the call's, or for a request's derived masking one of
 * the Spaces its continuation binds, the client's signed list --, and its dictionary as stored, every piece in order.
 */
export type DerivedSourceWrite = {
    readonly memoryId: string;
    readonly namespace: string;
    readonly space: string;
    /** Its pieces in the order of their number, all of them: the masker opens its forms alone, never its Tier 3 values. */
    readonly dictionary: readonly string[];
};

/** A text a model generated from masked text: prose, or a list of identifiers -- a type's name, its fields' names --, read as words. */
export type DerivedText = { readonly text: string } | { readonly identifiers: readonly string[] };

/**
 * The MAC of a derived masking's source: `macs`, each unit's entries counted and not, each list once, at most
 * MAX_TEXT_ENTRIES; `macOf`, each text's list's index. A phrase or a word, however long, of a text with no entry in its list is
 * source_unauthentic. None vouches for order past a phrase, repetitions, case, white space, what stands outside every phrase and word, tags or ids.
 */
export type SourceMacs = {
    readonly macs: ReadonlyArray<readonly string[]>; readonly macOf: readonly number[];
    /** The texts that are typed records' lines, each bound to its record (typed.ts, RecordBinding): proved by its digest, its list of entries none of it. */
    readonly records?: readonly RecordBinding[];
};

/**
 * Of a derived text, the entries its vocabulary leaves out, which no count counts: of the phrases rule 2 keeps on its source's word, and
 * of its words past a phrase's bound (IngestMaskAnswer, uncountedEntries). With the vocabulary, every phrase and every word of the text,
 * so that, stored and read as a later call's source, it is authenticated whole (SourceMacs). None for a list.
 */
export type KeptEntries = { readonly keptEntries: readonly string[] };

export type DerivedMaskRequest = {
    readonly workspace: string;
    /** The Space the derived write is in. */
    readonly space: string;
    /** That Space's current epoch, read in the core's first statement. */
    readonly currentEpoch: number;
    /** The family the derived write's rows belong to: its dictionary's associated data names it, as a write's does. */
    readonly family: string;
    /** Every root in service of the workspace, one per kid of K_wrap. */
    readonly roots: readonly WireWrap[];
    /** Every wrap of the Space's current epoch in service, one per kid: what the derived write is sealed under. */
    readonly epochKeys: readonly WireWrap[];
    /** Every wrap in service of each Space and epoch the source writes' dictionaries are under, one per kid: what opens their forms. */
    readonly sourceKeys: readonly WireWrap[];
    /** The name identities the registry knows, up to the core's bound: a tag of one, in a derived text, keeps itself. */
    readonly knownIdentities: readonly KnownIdentity[];
    /** The project's vetoes, read beside the generation: no join the masking makes crosses one. */
    readonly vetoes: Vetoes;
    /** The registry's generation the request's first statement read: what the stamp names. */
    readonly registryGeneration: RegistryGeneration;
    /** The project's masking profile, read beside the generation (profile.ts): what the masking runs under, and what its stamp names. */
    readonly profile: MaskingProfile;
    /** The id of the call that generated the texts (GENERATING_CALL): the provenance names it. */
    readonly call: string;
    /**
     * The masked texts the generating call read, and the writes they come from; and the context, a stretch of one of those texts that the
     * masker's model reads before the derived texts (the passage a record cites, the opening of a brief's document), so that it reads them as
     * they read beside their source. Its readings decide nothing and none of it is written; with none, the model reads the derived texts alone.
     */
    readonly source: { readonly texts: readonly string[]; readonly writes: readonly DerivedSourceWrite[]; readonly context?: string } & SourceMacs;
    readonly derived: readonly DerivedText[];
};

/**
 * A type an administrator declares, its texts masked as derived texts of no source (calls/typeMask.ts): its names as one list, then its
 * descriptions and its defaults' texts in their order; the registry's identities, vetoes and generation. No Space and no write: nothing sealed.
 */
export type TypeMaskRequest = {
    readonly workspace: string;
    readonly roots: readonly WireWrap[];
    readonly knownIdentities: readonly KnownIdentity[];
    readonly vetoes: Vetoes;
    readonly registryGeneration: RegistryGeneration;
    /** The project's masking profile, read beside the generation (profile.ts): what the masking runs under, and what its stamp names. */
    readonly profile: MaskingProfile;
    readonly derived: readonly DerivedText[];
};

/**
 * Each text in order, as derived.mask answers one: where any holds masked material or a name in clear, the core refuses the type; and what
 * was read so, by where its words stand, TYPE_READINGS_MOST at the most.
 */
export type TypeMaskAnswer = { readonly derived: DerivedMaskAnswer['derived']; readonly read: readonly TypeReading[] };

/** What binds a completion to the request it serves: the question's continuation (ph `answer`) and the masked question it bound (`qd`). */
export type DerivedRequest = { readonly continuation: string; readonly question: string };

/**
 * A completion (completion.ts): the prompt the core composed, and what the masker masks the model's answer by -- the request's binding,
 * whose Spaces bound the source, the source packed in public counts and the wraps of its writes, the registry's identities, vetoes and
 * generation --; and the catalog's names a tool's call is held to, none for the direct answer. Nothing it answers is stored.
 */
export type CompletionRequest = {
    readonly workspace: string;
    /** The request's first Space, its continuation's. */
    readonly space: string;
    readonly roots: readonly WireWrap[];
    readonly sourceKeys: readonly WireWrap[];
    readonly knownIdentities: readonly KnownIdentity[];
    readonly vetoes: Vetoes;
    readonly registryGeneration: RegistryGeneration;
    /** The project's masking profile, read beside the generation (profile.ts): what the masking runs under, and what its stamp names. */
    readonly profile: MaskingProfile;
    readonly request: DerivedRequest;
    readonly source: { readonly texts: readonly string[]; readonly writes: readonly DerivedSourceWrite[] } & SourceMacs;
    readonly model: CompletionModelCall;
    readonly catalog: ToolCatalog | null;
    /** A chat's turn's, where it offers the remember tool: what each fact the answer remembers is sealed with, none otherwise. */
    readonly facts?: FactSealing;
};

/**
 * What a chat's turn's facts are sealed with: the Space's current epoch and its wraps in service, and who the turn says spoke, each fact's
 * speaker; what its facts are held to beside the turn itself, as its model read them: her earlier turns, the offers of the reply she answers;
 * and the Tier 3 tags of the turn's write its masking marked a person's, which a fact that copies one keeps so.
 */
export type FactSealing = {
    readonly epochKeys: readonly WireWrap[]; readonly currentEpoch: number; readonly speaker: Speaker;
    readonly spoken: { readonly turns: readonly string[]; readonly offers: readonly string[] }; readonly personal: readonly string[];
};

/** The keys of the names a derived text keeps in clear (rule 2: its source shows them so), each once: as an ingest's (IngestMaskAnswer). */
export type DerivedTextKeys = { readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[] };

/** An identity a derived write proposes, and of a name whether only the parts of readings or a card's words made it: the core decides whether its registry learns such a one. */
export type DerivedIdentity = Omit<WireIdentity, 'partsOnly'> & { readonly partsOnly: boolean };

export type DerivedMaskAnswer = {
    /**
     * Each derived text in order, with the keys of the names it keeps in clear under every profile (rule 2 keeps what the source shows): prose
     * masked; of a list, whether each identifier holds masked material -- a tag, REDACTED, a name the source covers, a value the masking masks -- and
     * a name kept in clear, unread in one holding a tag, a tag form or REDACTED. None is rewritten: where one holds either, the core refuses its type.
     */
    readonly derived: ReadonlyArray<({ readonly masked: string } | { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean; readonly holdsClear: boolean }> }) & DerivedTextKeys
        & { readonly vocabulary: VocabularyEntries } & KeptEntries>;
    readonly namespace: string;
    readonly anchors: readonly string[];
    /** The identities the write proposes, each name marked where only a reading's parts made it; a value never. */
    readonly identities: readonly DerivedIdentity[];
    /** The derived write's own Tier 3 tags, each once, as an ingest's: a source's tag it keeps takes the mark of its source write's answer. */
    readonly tier3Tags: readonly Tier3Mark[];
    /** The derived write's dictionary, 1 to 16 gbc/1 blobs, in the order of their number. */
    readonly dictionary: readonly string[];
    /** Each identity's canonical, a gbc/1 blob of kind 1 under the Space's current epoch. */
    readonly values: ReadonlyArray<{ readonly id: string; readonly blob: string }>;
    readonly epoch: number;
    /** The stamp, its one canonical text (services/masker/src/maskedBy.ts): the masker's, and the rules and placeholders of a derived write. */
    readonly maskedBy: string;
    /** Where the write comes from, beside the stamp: the generating call, and the writes of its source. */
    readonly provenance: { readonly call: string; readonly sources: ReadonlyArray<{ readonly memoryId: string; readonly namespace: string }> };
    /**
     * Counted: values past 1,024 bytes, redacted; and, a derived write's own, its texts' writings of a name past them, left out of its
     * dictionary while their tag stands in the text (the source's forms show it).
     */
    readonly redactedLarge: number;
};

/**
 * A project's clear vocabulary as the core hands it whole with each question: the entries and ids its stored texts' answers carried, each
 * once, the entries of their typed records' keys in a list apart, ranked and cut by the core (at most VOCABULARY_MOST_ENTRIES,
 * vocabularyKeysRoom and VOCABULARY_MOST_IDS, so at most vocabularyBytes of them), and `types`, a letter an id in their order: a name's by the
 * type the registry saved (VOCABULARY_NAME_LETTERS), by which a word that takes its tag is written. The masker drops a reading only on an entry
 * it made under the project's root, and never tells the core which entry a question looks up; what a core that leaves entries out may learn is
 * told in docs/guide/security-model.md.
 */
export type VocabularySummary = VocabularyEntries & { readonly keys: readonly string[]; readonly types: string };

export type QuestionMaskRequest = {
    readonly envelope: string;
    readonly proof: string;
    /** The context of a search: operation `search`, phase `create`, one Space, its current epoch, which the continuation binds. */
    readonly context: ReadCallContext;
    /** Every root in service of the workspace, one per kid of K_wrap. */
    readonly roots: readonly WireWrap[];
    /** The name identities the registry knows, read and never written: each decides its tag and its type as at an ingest. */
    readonly knownIdentities: readonly KnownIdentity[];
    /** The project's vetoes, read beside the generation: no join the masking makes crosses one. */
    readonly vetoes: Vetoes;
    /** The registry's generation the request's first statement read, which the stamp names: none goes without, as no write's masking does. */
    readonly registryGeneration: RegistryGeneration;
    /** The project's masking profile, read beside the generation (profile.ts): what the masking runs under, and what its stamp names. */
    readonly profile: MaskingProfile;
    readonly vocabulary: VocabularySummary;
};

/** What a question's masking counts: never a value, never a surface. */
export type QuestionMaskCounts = {
    /** The readings the masking would mask, and of them those masked in the question. */
    readonly readings: number;
    readonly masked: number;
    /** Dropped by rule 1 (a value with no number every word of which the stores show) and by rule 2 (a surface the stores show). */
    readonly droppedValueWords: number;
    readonly droppedSurface: number;
    /**
     * Kept: its surface shown, its tag held; the tags kept whole because one of their spans was not dropped; and those kept because their
     * stretches hold another identity's or value's writing the question still tags, the stores hold or the registry knows.
     */
    readonly keptHeld: number;
    readonly keptSplit: number;
    readonly keptNested: number;
    /** The writings that took the tag the stores hold of them: words no reading covered, counted as readings, and readings whose own tag no store holds. */
    readonly takenHeld: number;
    /** The vocabulary as handed in: its phrases' entries, its keys' and its ids. */
    readonly vocabularyEntries: number;
    readonly vocabularyKeys: number;
    readonly vocabularyIds: number;
};

/**
 * What a search's sealed payload asks beside its question, read by the masker and handed back as read, since the core never opens the
 * payload: its Spaces, the envelope's own first, each once; what it wants; how many rows and which of their fields, or null where unsaid.
 */
export type QuestionSearchOptions = {
    readonly spaces: readonly string[];
    readonly want: QuestionWant;
    readonly limit: number | null;
    readonly fields: readonly string[] | null;
    /** The writers and the source the read narrows to, none where the payload names none (WRITER, SOURCES). */
    readonly writers: readonly string[] | null;
    readonly source: Source | null;
};

export type QuestionMaskAnswer = {
    /** The question masked and reconciled: its tags, its Tier 3 tags under its own namespace, what its stores show in clear left in clear. */
    readonly masked: string;
    /** Its Tier 1 and 2 tags, each once, in the order they first stand. */
    readonly anchors: readonly string[];
    /** Its names' keys, each with its tag's id: what each writes alone, which reaches the class a generation publishes it for. */
    readonly nameKeys: ReadonlyArray<{ readonly id: string; readonly key: string }>;
    /**
     * The continuation (gbcap/1) under a key only the masker holds: the question's Tier 3 values and forms, bound to this envelope, the
     * Spaces the client signed, consent, epoch, masked question and a results namespace; for rows their rehydration's, alive 21 s, for an
     * answer or its reason every call it makes of the masker, alive ANSWER_REQUEST_MS and a second. The core carries it and never stores it.
     */
    readonly continuation: string;
    /** The epoch the continuation binds: the context's current one. */
    readonly epoch: number;
    /** The stamp, its one canonical text: the masker's, the registry's generation, the profile and the question's rules. */
    readonly maskedBy: string;
    readonly counts: QuestionMaskCounts;
    /** What the payload asked beside the question, as the masker read it: the core's to decide on. */
    readonly options: QuestionSearchOptions;
    /** What the reply says of the request's consent, the masker's answer to each family of a clear request by its call's policy. */
    readonly presentation: SealedPresentation;
    /** How many names its mark holds, never one of them: 0 where it marks none. The continuation seals them. */
    readonly marks: number;
};

/**
 * How long a search that asks for an answer or its reason may take from its turn: the route's deadline for it, and its continuation's life
 * with the grace. The agent works within it and gives its answer before it. Provisional, to the final benchmark.
 */
export const ANSWER_REQUEST_MS = 90_000;

/**
 * A chat's turn, sealed under its conversation's members (packages/seal, conversation.ts), masked in one detection for its two uses: the
 * write the thread keeps, sealed as an ingest's is under the turn's own id, and the question its search reads, reconciled with the
 * reader's view and holding the write's tags, its continuation the turn's. The core reads its want in the header; the masker binds it.
 */
export type TurnMaskRequest = {
    readonly envelope: string;
    readonly proof: string;
    /** A turn's context: operation `chat`, phase `create`, its conversation's Space alone, its current epoch, the request's policy. */
    readonly context: ReadCallContext;
    readonly roots: readonly WireWrap[];
    /** Every wrap of the Space's current epoch in service, one per kid: the write's dictionary and values are sealed under it. */
    readonly epochKeys: readonly WireWrap[];
    readonly knownIdentities: readonly KnownIdentity[];
    readonly vetoes: Vetoes;
    readonly registryGeneration: RegistryGeneration;
    /** The project's masking profile, read beside the generation (profile.ts): what the masking runs under, and what its stamp names. */
    readonly profile: MaskingProfile;
    readonly vocabulary: VocabularySummary;
    /** The lookup pairs of the persons its conversation's last messages named: a partial name the turn writes takes the one person its part names. */
    readonly anchors: readonly ConversationAnchor[];
    /**
     * The private fact its envelope's gesture (`pub`) names, as its write holds it -- its id, its namespace, its masked text and its
     * dictionary's pieces --, which the turn writes again, published: none where the turn publishes none.
     */
    readonly publish?: { readonly memoryId: string; readonly namespace: string; readonly text: string; readonly dictionary: readonly string[] };
};

/** The turn's write, what the thread keeps of it: an ingest's masking of its text, its family the turn's own id, and who it says spoke. */
export type TurnWrite = Omit<IngestMaskAnswer, 'epoch' | 'maskedBy' | 'fingerprint' | 'idempotencyKeyDigest' | 'request'> & { readonly speaker?: Speaker };

export type TurnMaskAnswer = {
    readonly write: TurnWrite;
    /** The question its search reads: the write's tags where the reconciliation keeps them, its continuation the turn's (operation chat). */
    readonly question: Pick<QuestionMaskAnswer, 'masked' | 'anchors' | 'nameKeys' | 'continuation' | 'counts'>;
    /** The epoch every ciphertext of the write is under, and the continuation binds. */
    readonly epoch: number;
    readonly maskedBy: string;
    readonly presentation: SealedPresentation;
    readonly marks: number;
    /** The fact the request's `publish` names, masked again as its speaker's write under a family of its own; null where its masking refused it. */
    readonly published?: RememberedFact | null;
    /** F of what the turn asks (TurnFingerprintAnswer's), which its row keeps: what the same key asked again is compared by. */
    readonly fingerprint: string;
};

/**
 * A turn asked again under its operation's key: its envelope admitted as turn.mask admits it, and F under K_idem of what it asks -- its
 * payload, what it wants, its consent and its gesture --, no NER and no epoch key; and the exits its consent is presented and rendered by.
 */
export type TurnFingerprintRequest = { readonly envelope: string; readonly proof: string; readonly context: ReadCallContext; readonly roots: readonly WireWrap[] };
export type TurnFingerprintAnswer = { readonly fingerprint: string; readonly presentation: SealedPresentation };

/**
 * An opened tool's call (tools.ts), sealed by its client: the masker opens it under the context, operation the tool's name, and masks what its
 * entry reads in clear as question.mask masks a question -- the same roots, registry and reader's vocabulary --, each text once, in one call.
 * A call that masks nothing (`read`) is sent no vocabulary, one that names no catalog's name no catalog.
 */
export type ToolMaskRequest = {
    readonly envelope: string;
    readonly proof: string;
    readonly context: ReadCallContext;
    readonly roots: readonly WireWrap[];
    readonly knownIdentities: readonly KnownIdentity[];
    readonly vetoes: Vetoes;
    readonly registryGeneration: RegistryGeneration;
    /** The project's masking profile, read beside the generation (profile.ts): what the masking runs under, and what its stamp names. */
    readonly profile: MaskingProfile;
    readonly vocabulary: VocabularySummary | null;
    /** The catalog's names, read in the route's first statement: what the call's names of a type, a field or a filter are held to. */
    readonly catalog: ToolCatalog | null;
};

/** What a tool's masking counts: the texts it masked, their readings and those masked. Never a value. */
export type ToolMaskCounts = { readonly texts: number; readonly readings: number; readonly masked: number };

export type ToolMaskAnswer = {
    /**
     * The tool's call as the core runs it: the payload's members but `spaces`, its clear texts masked, the rest as written. Of a call that
     * names what the catalog does not hold, its type alone where the catalog holds it, every other member left out and nothing masked.
     */
    readonly call: Readonly<Record<string, unknown>>;
    /** The Spaces the payload names, the envelope's own first, each once: the core decides them, in memory. */
    readonly spaces: readonly string[];
    readonly counts: ToolMaskCounts;
    /** The members, by their path (toolNameMembers), that name what the catalog does not hold, each once: never the name. None, the call runs. */
    readonly unknown: readonly string[];
    /** What the reply says of the request's consent, the masker's answer to each family of a clear request by its call's policy. */
    readonly presentation: SealedPresentation;
    /**
     * Of a call that computes (toolComputes): its continuation (gbcap/1, op `private`, phase `compute`) -- the call's scope, the masked plan's
     * digest and a results namespace of its own --, which the plan's computation presents, and that namespace, which every handle of the
     * call's results names. The core carries the continuation and never stores it.
     */
    readonly computation?: { readonly continuation: string; readonly results: string };
};




export type ComputeRequest = {
    readonly workspace: string;
    /** The question's continuation (ph `answer`): the request's scope, its results namespace, the question's own values. */
    readonly continuation: string;
    /** The current epoch of the continuation's first Space, and its wraps in service: what the result is sealed under. */
    readonly currentEpoch: number;
    readonly epochKeys: readonly WireWrap[];
    /** Every wrap that opens the writes' dictionaries and the earlier results, by Space and epoch. */
    readonly sourceKeys: readonly WireWrap[];
    /** The writes whose Tier 3 tags the plan reads, read under the read rule, each with its dictionary as stored. */
    readonly writes: readonly DerivedSourceWrite[];
    /** The earlier results of the request the plan names, as the masker answered them. */
    readonly results: readonly SealedResult[];
    /** The result's number in its request: the results so far, plus one. */
    readonly counter: number;
    readonly plan: ComputePlan;
};

export type ComputeAnswer = SealedResult;

/**
 * A plan's computation (an opened `private` call): every step that depends on a value in one call, the masker evaluating them in order
 * and keeping earlier results inside it for the call alone. It presents the call's continuation, which binds the masked plan by its digest.
 */
export type PlanComputeRequest = {
    readonly workspace: string;
    readonly continuation: string;
    /** The current epoch of the continuation's first Space: the call's epoch, never one before it. */
    readonly currentEpoch: number;
    /** Every wrap that opens the writes' dictionaries, by Space and epoch. */
    readonly sourceKeys: readonly WireWrap[];
    /** The writes whose Tier 3 tags the steps read, read under the read rule, each with its dictionary as stored. */
    readonly writes: readonly DerivedSourceWrite[];
    /** The plan's steps as the masker masked them at the call's opening. */
    readonly plan: readonly unknown[];
    /** Each step that depends on a value, in order: its number in the plan, and its computation, an earlier such step by its handle. */
    readonly steps: ReadonlyArray<{ readonly step: number; readonly plan: ComputePlan }>;
    /** Asked in clear and let out: the reply whose handles the call renders and seals for its reader (PlanRendering); none, it renders nothing. */
    readonly rendering?: PlanRendering;
};

/**
 * A plan's reply to render in the call that computes it (gbreply/1): its reply key, the proof's value, the reply's masked text, whose digest
 * the head binds and whose steps' handles the frame renders, the levels the core read again, which only narrow what the plan let out, and
 * the namespaces of the writes the clear does not take, a read cone's under its forbidden level: a step that read one is rendered held.
 */
export type PlanRendering = {
    readonly replyKey: { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string };
    readonly proof: string;
    readonly result: string;
    readonly policy: ExitPolicy;
    readonly heldBack: readonly string[];
};

/**
 * Each step computed: its number, its handle, its kind and the size of its public input. No result leaves the masker, and none is kept
 * but sealed for the reader of a plan asked in clear, beside the reply (rendered).
 */
export type PlanComputeAnswer = {
    readonly results: ReadonlyArray<{ readonly step: number; readonly handle: string; readonly kind: ResultKind; readonly of: number }>;
    readonly rendered?: ReplyRenderAnswer;
};

/** The operations whose reply the masker renders on the sealed path, each under its own request's continuation: a search's, a turn's. */
export const RENDERED_OPERATIONS = Object.freeze(['search', 'sendMessage'] as const);
export type RenderedOperation = (typeof RENDERED_OPERATIONS)[number];

/**
 * A reply asked in clear on the sealed path, to render and seal for its reader (gbreply/1): its reply key, the proof's value and the
 * operation; the masked result's text, whose digest the head binds; what its rendering reads, as the edge's (edge.ts, ClearRendering). What
 * binds its consent, scope and reply key beside it: its request's continuation, or a turn asked again its envelope (ReplyRenderRequest).
 */
export type ReplyToRender = {
    readonly replyKey: { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string };
    readonly proof: string;
    readonly operationId: RenderedOperation;
    readonly result: string;
    readonly rendering: ClearRendering;
    /** For an answer, each handle its member names, with its result's kind and size, handed on or not: what its slot's width is of. */
    readonly handles?: ReadonlyArray<{ readonly handle: string; readonly kind: ResultKind; readonly of: number }>;
};

/** A history's page in clear (readHistory): its messages rendered under its envelope, each a text section, a released answer it opens its own. */
export const HISTORY_RENDERED = 'readHistory';

/**
 * A history's page to render and seal for its reader, under its envelope: its reply key, the proof's value, the masked page's text, whose
 * digest the head binds, and what its rendering reads (edge.ts, HistoryRendering).
 */
export type HistoryToRender = {
    readonly replyKey: ReplyToRender['replyKey'];
    readonly proof: string;
    readonly operationId: typeof HISTORY_RENDERED;
    readonly result: string;
    readonly rendering: HistoryRendering;
};

/**
 * A rendering's call: its request's continuation; or a turn asked again, its envelope and its context, and, where its answer was released,
 * the released answer its thread kept.
 */
export type ReplyRenderRequest = ReplyToRender & ({ readonly continuation: string; readonly kept?: KeptReleased }
    | { readonly envelope: string; readonly context: ReadCallContext; readonly kept?: KeptReleased });

/** A history's page's rendering call (reply.render's too): its envelope, which the masker admits in place of a continuation, and its context. */
export type HistoryRenderRequest = HistoryToRender & { readonly envelope: string; readonly context: ReadCallContext };

/** The rendering sealed for the reply key: its head and its piece, which the core relays beside the reply it encrypts, and cannot open. */
export type ReplyRenderAnswer = { readonly head: string; readonly piece: string };

/** The most bytes of a list's body, a reply key, a consent and the pairs, each character written as six: the core's bound, and the masker's reading of it. */
export const LIST_BODY_MOST_BYTES = 1024;

/**
 * What a list's call holds beside its material at the most: its page in `result`, PAGE_MOST identities of CLASS_IDENTITIES_MOST members
 * each, escaped; its forms, PAGE_MOST namespaces each; its proof at the core's bound of a request's headers; its body; its policy and ids.
 */
export const LIST_CALL_OTHERS_BYTES = 2 * 1024 * 1024;

/**
 * The most bytes of material a list's call carries, each in the JSON the call writes -- its writings, their Spaces' wraps, the step's state
 * and roots, its inputs' and first writings' entries (core repositories/identityList.ts) --: the channel's bound less the call's others.
 * The page's writings take it less the wraps, half of it where pairs are asked; the state, its roots, the inputs and the firsts what is left.
 */
export const LIST_MATERIAL_MOST_BYTES = MASKER_CALL_MAX_BYTES - LIST_CALL_OTHERS_BYTES;

/**
 * A page of an administrator's list of identities asked in clear: the masked page its rendering completes; the request's proof, its body
 * as it came and the client key's thumbprint, that body naming the reply key; each identity's namespaces, one a form slot; the material.
 */
export type IdentityListRequest = {
    readonly workspace: string;
    readonly proof: string;
    readonly body: string;
    readonly clientKey: string;
    readonly result: string;
    readonly forms: ReadonlyArray<readonly string[]>;
    readonly rendering: ClearRendering;
    /** Asked with pairs where a state is kept: how many, the state, its roots, the pairs given an input and each name's first writing. */
    readonly pairs: {
        readonly count: number; readonly state: string; readonly roots: readonly WireWrap[];
        readonly inputs: ReadonlyArray<readonly [string, string]>; readonly firsts: ReadonlyArray<readonly [string, string]>;
    } | null;
};

/** The list's rendering sealed for the reply key its body names, as a reply's: what the core relays beside the page it encrypts. */
export type IdentityListAnswer = ReplyRenderAnswer;

/**
 * A release's admission: a completion's request -- its binding, the source of its prompt's rows, the prompt
 * its last step's model is to read --, of which the masker names the tags its marked names tie to by their forms, each standing in that
 * prompt and of a family let out, and how many names tie to none. No model is called.
 */
export type ReleaseAdmitRequest = CompletionRequest;
/**
 * The admission's answer: the tags, beside each the places among the request's of the marked names that tie to it, by which the core counts
 * the names it shows; how many names tie to none; and the destination they would go to with how many days it may keep them.
 */
export type ReleaseAdmitAnswer = {
    readonly tags: readonly string[]; readonly marks: ReadonlyArray<readonly number[]>; readonly unused: number; readonly destination: string;
    readonly retentionDays: number;
};

/**
 * A release: the admission's request again, the tags the core wrote its audit line of, the
 * read ledger frozen, the answer's candidates as the masked result lists them, and what the answer is sealed for, composed before it is
 * sent: on the sealed door the reply its frame completes, as a rendering's (ReplyRenderRequest); at the edge the masker's own edge.
 */
export type ReleaseRequest = CompletionRequest & {
    readonly release: {
        readonly tags: readonly string[];
        readonly ledger: LedgerSummary;
        readonly candidates: ReleasedCandidates;
        readonly reply: ReplyToRender | { readonly edge: true };
        /** A chat's turn's: what the released answer its thread keeps is sealed with, under the answer's id. */
        readonly keep?: ReleaseKeep;
        /** A chat's turn offered the remember tool: its release's model says whether the turn asks to keep anything (CHAT_RELEASE_DIRECT_SCHEMA). */
        readonly remembers?: true;
    };
};

/**
 * What a released answer a chat's thread keeps is sealed with: the Space's current epoch and its wraps in service, the answer's id, and its
 * conversation's owner, `kind:id` of the namespace it is its author's in (KeptReleased).
 */
export type ReleaseKeep = { readonly epochKeys: readonly WireWrap[]; readonly currentEpoch: number; readonly answerId: string; readonly owner: string };

/**
 * A released answer as a chat's thread keeps it: sealed under the Space's current epoch (gbc/1, object kind 7), which the core keeps and
 * cannot read; and the erasure keys of the names it was shown, one a name as its tag is, the erasure's to find it by. No key of a word:
 * how many words those names hold is no count the core reads.
 */
export type ReleasedKept = { readonly blob: string; readonly erasureKeys: readonly string[] };

/**
 * What a release answers: where its model answered, the answer sealed, one length whatever it holds -- the rendering for the reply key, beside it what a
 * chat's thread keeps and a second bit, whether its turn asks to keep anything, or at the edge the part sealed for the masker --, what of the first
 * context's list it rests on or names (listedIn, restingVersions); else one bit, that it did not answer.
 */
export type ReleaseAnswer = ({ readonly rendered: ReplyRenderAnswer; readonly kept?: ReleasedKept; readonly remembers?: true } | { readonly sealed: string })
    & { readonly listed?: readonly string[]; readonly versions?: readonly string[] } | { readonly answered: false };

/** A version of the catalog as an answer's sources name it: its type's id, a colon, its version from 1. */
const TYPE_VERSION = /^typ_[a-f0-9]{24}:[1-9][0-9]*$/;

/**
 * What a creation asks the masker to mint: a new workspace's root, no Space named; or a new Space's first epoch key, its
 * workspace and its Space. The workspace in PROJECT_ID's grammar and the Space in a Space's, or the masker refuses, scope_malformed,
 * and mints nothing.
 */
export type KeyMintRequest = { readonly workspace: string; readonly space: string | null };

/** The wrap minted, as the core stores it beside the row it creates: a root's (purpose 1, no Space) or an epoch key's (purpose 2), its counter 0. */
export type KeyMintAnswer = WireWrap;

/**
 * The most identities of a person a step of her erasure names: one class's at the most (services/core/src/repositories/identityGenerations.ts,
 * CLASS_IDENTITIES_MOST), which a lesson of the channel holds equal; and the most a keeping names. A call past it is none the masker reads.
 */
export const MAX_ERASURE_IDENTITIES = 257;

/**
 * The erasure keys a name of hers takes, whatever the name: its canonical's, and its other writing's -- with or without the spaces between two letters of a
 * script that writes no space between words (erasureText.ts, joinedUnspaced) -- or its identity's padding key where it has none.
 */
export const NAME_ERASURE_KEYS = 2;

/** What the registry holds of an identity, which its canonical is confirmed against wherever it comes from. */
type RegisteredIdentity = {
    readonly id: string;
    /** The type the registry saved. */
    readonly type: WireIdentity['type'];
    /** The identity's commitment, 64 lowercase hex, as core.entity_identity keeps it. */
    readonly commitment: string;
};

/** An identity as the registry holds it in one Space, which the masker confirms from its sealed canonical. */
export type ErasureValue = RegisteredIdentity & {
    readonly space: string;
    /** Its canonical as core.entity_values holds it in that Space: a gbc/1 blob of kind 1, in base64url. */
    readonly value: string;
    /** Every wrap of the value's epoch in that Space, one per kid of K_wrap: purpose 2, or 4 once retired. */
    readonly wraps: readonly WireWrap[];
};

/** An identity of hers: with its value in a Space, or, where no Space holds one any more, with its canonical as a Space's purge kept it. */
export type ErasureIdentity = ErasureValue | RegisteredIdentity & {
    /** Its canonical as core.entity_canonicals holds it (ErasureKeepAnswer), in base64url. */
    readonly kept: string;
};

/**
 * An operation of a person's erasure the masker holds what its parts find of, a keeping (erasure.keep) or a reading of the other names (erasure.others): its
 * id, a version 4 UUID the core mints for it, and begins again under another where the masker answers its last call step_parts_missing, its book lost.
 */
export const ERASURE_OPERATION = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * A part of a keeping of the names a Space's purge is about to delete the last value of, or kept, each kept sealed under the workspace's key while a text of the project
 * keys it or an administrator's text holds it in clear: part 0 its roots and names, a part from 1 some of the project's keys and texts, within MASKER_CALL_MAX_BYTES. The
 * masker answers once, at the last call (ErasureKeepRequest), every part read for every name whatever another held: the core learns no part that held one.
 */
export type ErasureKeepPartRequest = {
    readonly workspace: string;
    /** The operation's id (ERASURE_OPERATION). */
    readonly operation: string;
    /** Its place among the operation's parts, from 1; 0 registers the operation. */
    readonly part: number;
    /** Part 0's: every root in service of the workspace, one per kid of K_wrap; none past it. */
    readonly roots: readonly WireWrap[];
    /** Part 0's: the names, each once, MAX_ERASURE_IDENTITIES at the most, each with its value or as a purge kept it; none past it. */
    readonly identities: readonly ErasureIdentity[];
    /**
     * A part's from 1: keys the project's texts hold, a name's (ERASURE_KEY) or a piece's (PIECE_KEY), each once in the part, of the lots of its tables' rows
     * (services/core/src/repositories/erasureMaterial.ts, keptOf); none in part 0.
     */
    readonly keys: readonly string[];
    /** A part's from 1: texts an administrator wrote of the project, which carry no key: its name, its Spaces' names and descriptions, its apps' and keys' names. */
    readonly texts: readonly string[];
};

/** How many of an operation's parts the masker holds once it holds this one, the part sent twice held once: none once its registration is. */
export type ErasurePartAnswer = { readonly held: number };

/** A keeping's last call: its operation, and how many parts from 1 it sent, each of which the masker holds. */
export type ErasureKeepRequest = { readonly workspace: string; readonly operation: string; readonly parts: number };

/**
 * Each name the operation registered that a key of one of its parts holds, or that stands in clear in one of its texts as her erasure's rewrite reads such a text,
 * in the registration's order, with its canonical sealed, KEPT_CANONICAL_BYTES whatever the canonical, in base64url: a value's anew, a kept one's as it came. A name
 * neither holds is not answered.
 */
export type ErasureKeepAnswer = { readonly identities: ReadonlyArray<{ readonly id: string; readonly sealed: string }> };

export type ErasureHandlesRequest = {
    readonly workspace: string;
    /** Every root in service of the workspace, one per kid of K_wrap. */
    readonly roots: readonly WireWrap[];
    /** Her identities, MAX_ERASURE_IDENTITIES at the most. */
    readonly identities: readonly ErasureIdentity[];
};

/**
 * Each identity confirmed, in the request's order: a name's NAME_ERASURE_KEYS erasure keys and as many pieces' keys as a canonical makes at the most,
 * those of its canonical's words, each once in the answer, which find her names left in clear, and keys no piece gives; of another class, none.
 */
export type ErasureHandlesAnswer = { readonly identities: ReadonlyArray<{ readonly id: string; readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[] }> };

/** Texts of rows that may hold a name of hers in clear, as the core stores them, and her names' keys: what only the masker reads the names by. */
export type ErasureRewriteRequest = {
    readonly workspace: string;
    readonly roots: readonly WireWrap[];
    /** Her names' erasure keys (ERASURE_KEY), 1 to NAME_ERASURE_KEYS for each of MAX_ERASURE_IDENTITIES, each once: erasure.handles' answer. */
    readonly erasureKeys: readonly string[];
    /**
     * How many of her names those keys stand for, the identities of hers erasure.handles answered keys for, 1 to MAX_ERASURE_IDENTITIES, her keys at least one
     * and at most NAME_ERASURE_KEYS each: the rewrite's line counts its erasure keys and its pieces' keys by them, as the handles' line does, whatever her names write.
     */
    readonly names: number;
    /** The erasure keys of the other names whole in clear on the texts' row or in its document (ERASURE_KEY), each once, none of hers: left whole. */
    readonly others: readonly string[];
    /** Whether no key of hers says the texts hold her: a form of hers in small letters is a word in them then -- "will", "rose" --, and stays. */
    readonly unkeyed: boolean;
    /** Each in its place (erasureText.ts), its three parts at most MAX_CONTENT_UNITS characters each by the measure the core's schema bounds a text by, each [REDACTED] one. */
    readonly texts: readonly TextInPlace[];
    /**
     * A reading of the other names (ErasureOthersRequest), its operation and how many parts from 1 it sent: the texts it registered, each beside the names its parts
     * found a stretch of it reads, in place of `texts` and `others`, which are none; null where they are given.
     */
    readonly staged: { readonly operation: string; readonly parts: number } | null;
};

/**
 * Each text in order, itself alone: every stretch of her names in clear that touches it written [REDACTED], on each line and in each cell it
 * stands in, and nothing else changed, so that none grows by the schema's measure; the keys of the pieces of its words still in clear, each once
 * (PIECE_KEY), and its vocabulary and long words' entries, as a page's masking answers its own: what vouches for it as a later call's source.
 */
export type ErasureRewriteAnswer = {
    readonly texts: ReadonlyArray<{ readonly text: string; readonly pieceKeys: readonly string[] } & Pick<IngestMaskAnswer, 'vocabulary' | 'uncountedEntries'>>;
};

/**
 * A part of a reading of the other names whole in clear among a project's texts, beside texts an erasure rewrites: part 0 its roots and texts, a part from 1 some of
 * those names' erasure keys (ERASURE_KEY), none of hers, within MASKER_CALL_MAX_BYTES. The masker holds what a stretch of each text reads and answers none of it: the
 * operation's rewrite reads it (ErasureRewriteRequest, `staged`), so that the core learns no name a text reads, only the text rewritten.
 */
export type ErasureOthersRequest = {
    readonly workspace: string;
    /** The operation's id (ERASURE_OPERATION). */
    readonly operation: string;
    /** Its place among the operation's parts, from 1; 0 registers the operation. */
    readonly part: number;
    /** Part 0's: every root in service of the workspace, one per kid of K_wrap; none past it. */
    readonly roots: readonly WireWrap[];
    /** Part 0's: each in its place, as a rewrite reads it (ErasureRewriteRequest); none past it. */
    readonly texts: readonly TextInPlace[];
    /** A part's from 1: some of the names' erasure keys, each once in the part; none in part 0. */
    readonly keys: readonly string[];
};

/** One write's dictionary to seal again without her, its members as a rotation's (EpochResealRequest), and what of hers goes from it. */
export type ErasureResealRequest = {
    readonly workspace: string;
    readonly space: string;
    readonly family: string;
    readonly namespace: string;
    readonly currentEpoch: number;
    /** Every wrap of the epoch the dictionary is under, one per kid of K_wrap: purpose 2, or 4 once retired. */
    readonly from: readonly WireWrap[];
    /** Every wrap of the Space's current epoch, purpose 2, one per kid. */
    readonly to: readonly WireWrap[];
    /** Every piece, in the order of their number. */
    readonly dictionary: readonly string[];
    /** Her identities' ids, MAX_ERASURE_IDENTITIES at the most, each once: each entry of one a room with no id, its surfaces and occurrences gone, and every pair of a URL's writing that names one. */
    readonly identities: readonly string[];
    /** The Tier 3 tags of this write whose values go (TIER3_TAG, the write's namespace), each once: a value's counter is its type's, never the write's. */
    readonly tier3Tags: readonly string[];
    /**
     * Tier 3 tags of this write given again, each once, before their values go: each value under a new counter of its type, past the write's
     * last, where another person keeps a value a tag of hers shares, so that her tag stands nowhere. None but in her erasure's own transaction.
     */
    readonly again: readonly string[];
};

/** The dictionary sealed again under the current epoch, each entry of hers a room, and the tags given again in the request's order: 1 to MAX_DICTIONARY_PIECES pieces. */
export type ErasureResealAnswer = { readonly epoch: number; readonly dictionary: readonly string[]; readonly given: readonly string[] };

/** A person's erasure ending what the masker holds of her project in memory: every session of the workspace, its cache with it. */
export type ErasureForgetRequest = { readonly workspace: string };

/** The sessions it ended, however many: none is no failure, a masker restarted holds none. */
export type ErasureForgetAnswer = { readonly sessions: number };

/**
 * Why a search's mark is refused, never a name of it: its form (`clear_invalid`); a name of a kind never shown -- an identifier, a card, an
 * amount, one holding no letter --; a search that cannot show one, asked masked or for its rows; no model configured to show it to; a project
 * that releases no name's family. Each is the problem `clear_refused`, its issue the reason after `clear_`, the same on every surface.
 */
export const MARK_REFUSALS = Object.freeze([
    'clear_invalid', 'clear_identifier', 'clear_card', 'clear_amount', 'clear_unnamed', 'clear_masked', 'clear_rows', 'clear_unconfigured', 'clear_unreleased',
] as const);
export type MarkRefusal = typeof MARK_REFUSALS[number];

/**
 * Every refusal the masker answers a call with, at HTTP 422 with { refusal }, never a word of content: how the core answers each is
 * the table of services/core/src/masker/refusals.ts.
 */
export const MASKER_REFUSALS = Object.freeze([
    ...MARK_REFUSALS,
    'envelope_malformed', 'envelope_alg_unsupported', 'ingress_key_unknown', 'ingress_key_retired', 'client_proof_invalid', 'client_proof_stale', 'envelope_unopenable',
    'envelope_ttl_invalid', 'envelope_not_yet_valid', 'envelope_expired', 'operation_mismatch', 'scope_malformed', 'scope_mismatch', 'consent_missing',
    'consent_invalid', 'consent_not_given', 'idempotency_key_missing', 'payload_invalid', 'fields_invalid', 'memory_id_reserved', 'zone_invalid', 'mask_input_refused', 'dictionary_too_large',
    'wrap_malformed', 'wrap_key_unknown', 'wrap_unopenable', 'epoch_retired', 'epoch_not_current', 'epoch_context_missing', 'epoch_rollback',
    'material_scope_mismatch', 'material_unauthentic', 'ner_unavailable', 'ner_timeout', 'ner_refused', 'too_many_identities', 'answer_too_large', 'content_too_complex',
    'content_too_long', 'content_too_slow', 'source_too_large', 'deadline_passed', 'masker_busy', 'source_unauthentic', 'capability_malformed', 'capability_key_unknown',
    'capability_unauthentic', 'capability_expired', 'capability_phase_mismatch', 'capability_scope_mismatch', 'plan_malformed', 'reply_key_mismatch',
    'judge_unavailable', 'judge_timeout', 'step_parts_missing', 'selector_mismatch', 'records_invalid', 'copies_mismatch', 'tag_not_readable', 'copy_not_masked',
    ...MODEL_REFUSALS,
] as const);
export type MaskerRefusal = typeof MASKER_REFUSALS[number];

/** The status the masker answers a refusal at. */
export const MASKER_REFUSAL_STATUS = 422;

const REFUSALS: ReadonlySet<string> = new Set(MASKER_REFUSALS);

/** A refusal's body as it came, or null when it is none of the closed set. */
export function readRefusal(body: unknown): MaskerRefusal | null {
    if (body === null || typeof body !== 'object') return null;
    const refusal = (body as { readonly refusal?: unknown }).refusal;
    return typeof refusal === 'string' && REFUSALS.has(refusal) ? refusal as MaskerRefusal : null;
}

/** Of a completion's refusal by its model's outcome, the requests the model was sent first (`asks`, a count from 1); none of any other. */
export function refusalAsks(body: unknown): number | null {
    if (body === null || typeof body !== 'object') return null;
    const asks = (body as { readonly asks?: unknown }).asks;
    return typeof asks === 'number' && Number.isSafeInteger(asks) && asks >= 1 ? asks : null;
}

/** What a refusal is about, as a payload's places, by the codes they stand under; or null where it is about none: of a typed write's records, or of nothing it says. */
export const placesOf = (issues: ReadonlyArray<RecordRefusal> | ReadonlyArray<PayloadRefusal> | null): ReadonlyArray<PayloadRefusal> | null =>
    (issues !== null && (issues as readonly unknown[]).every(isPayloadRefusal) ? issues as ReadonlyArray<PayloadRefusal> : null);

/**
 * What a refusal is about in the payload, where it says: of a typed write's records, the paths of each value its contract refuses --
 * `/records/<n>/<field>`, a list's item by its place after; a member the contract does not hold by its record's path and its place
 * (RecordRefusal) --, each with why (RECORD_ISSUES), RECORD_ISSUES_MOST at most; of a payload off its form, the place of it (PayloadRefusal).
 * None of any other refusal. A path names a place, never a value, and never a name the contract or the operation does not hold.
 */
export function refusalIssues(body: unknown): ReadonlyArray<RecordRefusal> | ReadonlyArray<PayloadRefusal> | null {
    if (body === null || typeof body !== 'object') return null;
    const { issues } = body as { readonly issues?: unknown };
    if (!Array.isArray(issues) || issues.length === 0 || issues.length > RECORD_ISSUES_MOST) return null;
    if (issues.every(isPayloadRefusal)) return issues;
    const read: RecordRefusal[] = [];
    for (const issue of issues as unknown[]) {
        if (issue === null || typeof issue !== 'object') return null;
        const { path, code, position } = issue as { readonly path?: unknown; readonly code?: unknown; readonly position?: unknown };
        if (typeof path !== 'string' || !RECORD_PATH.test(path) || !(RECORD_ISSUES as readonly unknown[]).includes(code)) return null;
        // A place stands beside its record's own path alone: a member named by its field is never named by its place too.
        if (position === undefined) read.push({ path, code: code as RecordIssue });
        else if (isCount(position) && path.split('/').length === 3) read.push({ path, code: code as RecordIssue, position });
        else return null;
    }
    return read;
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isTexts = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(isText);
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);
/** A list of sealed values, each exactly an id and its blob: a member more -- a `clear` one -- is another shape (the row "The channel reads six nested shapes"). */
const isValues = (value: unknown): boolean => Array.isArray(value) && value.every((v) => isRecord(v) && Object.keys(v).length === 2 && isText(v.id) && isText(v.blob));
/** A list of keys of one grammar, each once. */
const isKeys = (value: unknown, grammar: RegExp): boolean => Array.isArray(value) && value.every((k) => isText(k) && grammar.test(k)) && new Set(value).size === value.length;
/**
 * Each Tier 3 tag of a write's namespace marked once, a person's or not; with `copies`, a write's made of another write's copied tag
 * (copies.ts) names that tag, of another namespace.
 */
const isTier3Marks = (value: unknown, namespace: unknown, copies = false): boolean => Array.isArray(value) && value.every((m) => isRecord(m)
    && (Object.keys(m).length === 2 || (copies && holdsExactly(m, ['tag', 'personal', 'copies']) && isText(m.copies) && TIER3_TAG.exec(m.copies)?.[1] !== namespace
        && TIER3_TAG.test(m.copies)))
    && isText(m.tag) && TIER3_TAG.exec(m.tag)?.[1] === namespace && typeof m.personal === 'boolean') && new Set(value.map((m) => (m as Tier3Mark).tag)).size === value.length;
/** An object of exactly these members: one more, or one missing, is another shape. */
const holdsExactly = (value: Readonly<Record<string, unknown>>, members: readonly string[]): boolean =>
    Object.keys(value).length === members.length && members.every((name) => Object.hasOwn(value, name));
/** A mention lookup pair (WirePair), exactly its four members, each of its grammar: `{}` or a member more is another shape. */
const isPair = (p: unknown): boolean => isRecord(p) && holdsExactly(p, ['key', 'id', 'component', 'version']) && isText(p.key) && /^ml1_[0-9a-f]{64}$/.test(p.key)
    && isText(p.id) && /^[0-9a-f]{16}$/.test(p.id) && (p.component === 'first' || p.component === 'surname') && p.version === 1;
const isPairs = (value: unknown): boolean => Array.isArray(value) && value.every(isPair);
/** A question's names' keys: at most NAME_KEYS_MOST, each exactly its tag's id and its key, nk1_ and 64 hex, each pair once. */
const isNameKeys = (value: unknown): boolean => Array.isArray(value) && value.length <= NAME_KEYS_MOST
    && value.every((k) => isRecord(k) && holdsExactly(k, ['id', 'key']) && isText(k.id) && /^[0-9a-f]{16}$/.test(k.id) && isText(k.key) && /^nk1_[0-9a-f]{64}$/.test(k.key))
    && new Set(value.map((k) => `${(k as { id: string }).id}:${(k as { key: string }).key}`)).size === value.length;
/** A page's URL writings (WireUrlWriting): each exactly its two ids, each of an identity's grammar, and each pair once; a member more is another shape. */
const isUrlWritings = (value: unknown): boolean => Array.isArray(value) && value.every((w) => isRecord(w) && holdsExactly(w, ['writing', 'inPlaceOf'])
    && isText(w.writing) && /^[0-9a-f]{16}$/.test(w.writing) && isText(w.inPlaceOf) && /^[0-9a-f]{16}$/.test(w.inPlaceOf))
    && new Set(value.map((w) => `${(w as WireUrlWriting).writing}${(w as WireUrlWriting).inPlaceOf}`)).size === value.length;
/** An ingest's request member (WireRequest): its memory id, and its metadata and its option where present, nothing else. */
const WIRE_REQUEST_MEMBERS: ReadonlySet<string> = new Set(['memoryId', 'metadata', 'publishToSpace', 'speaker', 'source', 'zone', 'replaces', 'typed']);
const isWireRequest = (r: unknown): boolean => isRecord(r) && Object.keys(r).every((k) => WIRE_REQUEST_MEMBERS.has(k))
    && isText(r.memoryId) && (r.metadata === undefined || isRecord(r.metadata)) && (r.publishToSpace === undefined || r.publishToSpace === true)
    && (r.speaker === undefined || (SPEAKERS as readonly unknown[]).includes(r.speaker)) && (r.source === undefined || (SOURCES as readonly unknown[]).includes(r.source))
    && (r.zone === undefined || isZone(r.zone)) && (r.replaces === undefined || (isReplaces(r.replaces) && r.metadata === undefined))
    && (r.typed === undefined || (isTypedRecords(r.typed) && r.metadata === undefined));
/** A typed write's records as an answer carries them: its selector, and 1 to TYPED_RECORDS_MOST records, each an object of fields. */
const isTypedRecords = (t: unknown): boolean => isRecord(t) && holdsExactly(t, ['type', 'records', 'at', 'macs']) && isRecord(t.type) && holdsExactly(t.type, ['id', 'version'])
    && isText(t.type.id) && TYPED_ID.test(t.type.id) && Number.isSafeInteger(t.type.version) && (t.type.version as number) >= 1 && Array.isArray(t.records)
    && t.records.length >= 1 && t.records.length <= TYPED_RECORDS_MOST && t.records.every(isRecord) && Array.isArray(t.at) && t.at.length === t.records.length
    && t.at.every(isCount) && Array.isArray(t.macs) && t.macs.length === t.records.length && t.macs.every((mac) => isText(mac) && RECORD_MAC.test(mac));
const IDENTITY_CLASSES: ReadonlySet<unknown> = new Set(['name', 'email', 'phone', 'identifier', 'domain']);
const IDENTITY_TYPES: ReadonlySet<unknown> = new Set(['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN']);
/**
 * An identity as a write proposes it (WireIdentity), its members and no other: never a canonical, which the masker keeps; a person's name's word
 * keys and a name's mark of no context's type, where it carries them; a `derived` one's mark said of each.
 */
const isIdentity = (i: unknown, derived = false): i is Readonly<Record<string, unknown>> => isRecord(i)
    && holdsExactly(i, ['id', 'class', 'type', 'commitment', ...['words', 'partsOnly'].filter((name) => Object.hasOwn(i, name))])
    && isText(i.id) && /^[0-9a-f]{16}$/u.test(i.id)
    && IDENTITY_CLASSES.has(i.class) && IDENTITY_TYPES.has(i.type) && isText(i.commitment) && /^[0-9a-f]{64}$/u.test(i.commitment)
    && (!Object.hasOwn(i, 'words') || (i.class === 'name' && i.type === 'PERSON' && isWordKeys(i.words)))
    && (derived ? typeof i.partsOnly === 'boolean' : !Object.hasOwn(i, 'partsOnly') || (i.class === 'name' && i.partsOnly === true));
/** A text's vocabulary (VocabularyEntries): its entries and its ids, each of its grammar and each once; no other member. */
const isVocabulary = (v: unknown): boolean => isRecord(v) && holdsExactly(v, ['entries', 'ids'])
    && Array.isArray(v.entries) && v.entries.every(isVocabularyEntry) && new Set(v.entries).size === v.entries.length
    && Array.isArray(v.ids) && v.ids.every(isVocabularyId) && new Set(v.ids).size === v.ids.length;
/** A list of entries (VocabularyEntries' or apart from them), each of the grammar and each once. */
const isEntries = (v: unknown): boolean => Array.isArray(v) && v.every(isVocabularyEntry) && new Set(v).size === v.length;
const INGEST_ANSWER_MEMBERS = ['masked', 'vocabulary', 'uncountedEntries', 'namespace', 'anchors', 'mentionLookup', 'urlWritings', 'identities', 'dictionary', 'values', 'erasureKeys',
    'pieceKeys', 'tier3Tags', 'epoch', 'maskedBy', 'fingerprint', 'idempotencyKeyDigest', 'request', 'redactedLarge'];
const DERIVED_ANSWER_MEMBERS = ['derived', 'namespace', 'anchors', 'identities', 'tier3Tags', 'dictionary', 'values', 'epoch', 'maskedBy',
    'provenance', 'redactedLarge'];

/** The answers' shapes, as the channel holds what it hands on: an answer of another shape is the channel's failure, never a value. What each text is, is its reader's. */
export function isIngestMaskAnswer(body: unknown): body is IngestMaskAnswer {
    return isRecord(body) && holdsExactly(body, INGEST_ANSWER_MEMBERS) && isText(body.masked) && isVocabulary(body.vocabulary) && isEntries(body.uncountedEntries) && isText(body.namespace) && isTexts(body.anchors)
        && isPairs(body.mentionLookup) && isUrlWritings(body.urlWritings) && Array.isArray(body.identities) && body.identities.every((i) => isIdentity(i))
        && isTexts(body.dictionary) && isValues(body.values) && isKeys(body.erasureKeys, ERASURE_KEY) && isKeys(body.pieceKeys, PIECE_KEY)
        && isTier3Marks(body.tier3Tags, body.namespace, true) && isCount(body.epoch)
        && isText(body.maskedBy) && isText(body.fingerprint) && isText(body.idempotencyKeyDigest) && isWireRequest(body.request) && isCount(body.redactedLarge);
}
export function isIngestFingerprintAnswer(body: unknown): body is IngestFingerprintAnswer {
    return isRecord(body) && isText(body.fingerprint) && isText(body.idempotencyKeyDigest);
}
/** F of 64 lowercase hex, as the masker writes it. */
const FINGERPRINT = /^[a-f0-9]{64}$/;
/** A turn's F and its exits, exactly its two members. */
export function isTurnFingerprintAnswer(body: unknown): body is TurnFingerprintAnswer {
    return isRecord(body) && holdsExactly(body, ['fingerprint', 'presentation']) && isText(body.fingerprint) && FINGERPRINT.test(body.fingerprint) && isPresentation(body.presentation);
}
export function isEpochResealAnswer(body: unknown): body is EpochResealAnswer {
    return isRecord(body) && isCount(body.epoch) && isTexts(body.dictionary) && isValues(body.values);
}
/** A derived text's answer: its prose masked, or its list's verdicts, with its keys, its vocabulary and the entries it keeps. */
function isDerivedText(d: unknown): boolean {
    const keyed = (r: Readonly<Record<string, unknown>>) => isKeys(r.erasureKeys, ERASURE_KEY) && isKeys(r.pieceKeys, PIECE_KEY);
    return isRecord(d) && Object.keys(d).length === 5 && keyed(d) && isVocabulary(d.vocabulary) && isEntries(d.keptEntries) && (isText(d.masked)
        || (Array.isArray(d.identifiers) && d.identifiers.every((i) => isRecord(i) && Object.keys(i).length === 2 && typeof i.holdsMasked === 'boolean' && typeof i.holdsClear === 'boolean')));
}
export function isDerivedMaskAnswer(body: unknown): body is DerivedMaskAnswer {
    const provenance = (p: unknown) => isRecord(p) && isText(p.call) && Array.isArray(p.sources) && p.sources.every((s) => isRecord(s) && isText(s.memoryId) && isText(s.namespace));
    const isIdentities = (value: unknown) => Array.isArray(value) && value.every((i) => isIdentity(i, true));
    return isRecord(body) && holdsExactly(body, DERIVED_ANSWER_MEMBERS) && Array.isArray(body.derived) && body.derived.every(isDerivedText) && isText(body.namespace) && isTexts(body.anchors)
        && isIdentities(body.identities) && isTier3Marks(body.tier3Tags, body.namespace) && isTexts(body.dictionary)
        && isValues(body.values)
        && isCount(body.epoch) && isText(body.maskedBy) && provenance(body.provenance) && isCount(body.redactedLarge);
}
/** A type's masking: its texts, each as a derived text's answer, and what was read in them. */
export function isTypeMaskAnswer(body: unknown): body is TypeMaskAnswer {
    return isRecord(body) && holdsExactly(body, ['derived', 'read']) && Array.isArray(body.derived) && body.derived.every(isDerivedText)
        && Array.isArray(body.read) && body.read.length <= TYPE_READINGS_MOST && body.read.every(isTypeReading);
}
const QUESTION_ANSWER_MEMBERS = ['masked', 'anchors', 'nameKeys', 'continuation', 'epoch', 'maskedBy', 'counts', 'options', 'presentation', 'marks'];
const OPTIONS_MEMBERS = ['spaces', 'want', 'limit', 'fields', 'writers', 'source'];
/** A search's options, read exactly: the grammars the masker read them with, each list once, within its bound. */
export function isQuestionSearchOptions(value: unknown): value is QuestionSearchOptions {
    if (!isRecord(value) || !holdsExactly(value, OPTIONS_MEMBERS)) return false;
    const { spaces, want, limit, fields, writers, source } = value;
    const listOf = (list: unknown, most: number, form: RegExp) => Array.isArray(list) && list.length >= 1 && list.length <= most
        && list.every((item) => typeof item === 'string' && form.test(item)) && new Set(list).size === list.length;
    return listOf(spaces, SEARCH_MOST_SPACES, SPACE_ID) && (QUESTION_WANTS as readonly unknown[]).includes(want)
        && (limit === null || (Number.isSafeInteger(limit) && (limit as number) >= 1 && (limit as number) <= SEARCH_MOST_ROWS))
        && (fields === null || fieldsOf(fields, SEARCH_FIELDS, SEARCH_MOST_FIELDS)) && (writers === null || isWriters(writers)) && (source === null || isSource(source));
}
const QUESTION_COUNT_MEMBERS = ['readings', 'masked', 'droppedValueWords', 'droppedSurface', 'keptHeld', 'keptSplit', 'keptNested', 'takenHeld', 'vocabularyEntries', 'vocabularyKeys', 'vocabularyIds'];
/** A Tier 1 or 2 tag of the strict grammar (packages/gbtag/src/grammar.ts): what an anchor is. */
const ANCHOR = /^\[(?:PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]$/;
export function isQuestionMaskAnswer(body: unknown): body is QuestionMaskAnswer {
    if (!isRecord(body) || !holdsExactly(body, QUESTION_ANSWER_MEMBERS) || !isRecord(body.counts) || !holdsExactly(body.counts, QUESTION_COUNT_MEMBERS)) return false;
    const counts = body.counts;
    return isText(body.masked) && Array.isArray(body.anchors) && body.anchors.every((a) => isText(a) && ANCHOR.test(a)) && new Set(body.anchors).size === body.anchors.length
        && isNameKeys(body.nameKeys) && isText(body.continuation) && CONTINUATION_FORM.test(body.continuation)
        && isCount(body.epoch) && isText(body.maskedBy) && isQuestionSearchOptions(body.options) && isPresentation(body.presentation)
        && QUESTION_COUNT_MEMBERS.every((name) => isCount(counts[name])) && isCount(body.marks) && body.marks <= CLEAR_NAMES_MOST;
}
const TURN_WRITE_MEMBERS = INGEST_ANSWER_MEMBERS.filter((name) => !['epoch', 'maskedBy', 'fingerprint', 'idempotencyKeyDigest', 'request'].includes(name));
/** A turn's answer, exactly its members: its write read as an ingest's masking is, its speaker where it names one; its question as a question's. */
export function isTurnMaskAnswer(body: unknown): body is TurnMaskAnswer {
    const copied = isRecord(body) && Object.hasOwn(body, 'published');
    if (!isRecord(body) || !holdsExactly(body, ['write', 'question', 'epoch', 'maskedBy', 'presentation', 'marks', 'fingerprint', ...(copied ? ['published'] : [])])) return false;
    if (copied && body.published !== null && !isRememberedFact(body.published)) return false;
    const { write, question } = body;
    if (!isRecord(write) || !isRecord(question) || !holdsExactly(question, ['masked', 'anchors', 'nameKeys', 'continuation', 'counts']) || !isRecord(question.counts)) return false;
    const speaker = Object.hasOwn(write, 'speaker');
    const counts = question.counts;
    return holdsExactly(write, [...TURN_WRITE_MEMBERS, ...(speaker ? ['speaker'] : [])]) && (!speaker || (SPEAKERS as readonly unknown[]).includes(write.speaker))
        && isText(write.masked) && isVocabulary(write.vocabulary) && isEntries(write.uncountedEntries) && isText(write.namespace) && isTexts(write.anchors)
        && isPairs(write.mentionLookup) && isUrlWritings(write.urlWritings) && Array.isArray(write.identities) && write.identities.every((i) => isIdentity(i))
        && isTexts(write.dictionary) && isValues(write.values) && isKeys(write.erasureKeys, ERASURE_KEY) && isKeys(write.pieceKeys, PIECE_KEY)
        && isTier3Marks(write.tier3Tags, write.namespace) && isCount(write.redactedLarge)
        && isText(question.masked) && Array.isArray(question.anchors) && question.anchors.every((a) => isText(a) && ANCHOR.test(a)) && new Set(question.anchors).size === question.anchors.length
        && isNameKeys(question.nameKeys) && isText(question.continuation) && CONTINUATION_FORM.test(question.continuation)
        && holdsExactly(counts, QUESTION_COUNT_MEMBERS) && QUESTION_COUNT_MEMBERS.every((name) => isCount(counts[name]))
        && isCount(body.epoch) && isText(body.maskedBy) && isPresentation(body.presentation) && isCount(body.marks) && body.marks <= CLEAR_NAMES_MOST
        && isText(body.fingerprint) && FINGERPRINT.test(body.fingerprint);
}
/** A member's path in a tool's call, as `unknown` names it: a member's name, and a filter's after a dot. */
const MEMBER_PATH = /^[a-z][a-z_]*(?:\.[a-z][a-z_]*)?$/;
/**
 * A tool's masked call: an object, its Spaces of the search's grammar, each once, its three counts, the members marked, each once, and its
 * computation's continuation where it computes.
 */
export function isToolMaskAnswer(body: unknown): body is ToolMaskAnswer {
    const members = ['call', 'spaces', 'counts', 'unknown', 'presentation', ...(isRecord(body) && Object.hasOwn(body, 'computation') ? ['computation'] : [])];
    if (!isRecord(body) || !holdsExactly(body, members) || !isRecord(body.call) || !isRecord(body.counts)
        || !holdsExactly(body.counts, ['texts', 'readings', 'masked'])) return false;
    const { spaces, counts, unknown, computation } = body;
    return Array.isArray(spaces) && spaces.length >= 1 && spaces.length <= SEARCH_MOST_SPACES && spaces.every((s) => typeof s === 'string' && SPACE_ID.test(s))
        && new Set(spaces).size === spaces.length && isCount(counts.texts) && isCount(counts.readings) && isCount(counts.masked)
        && isKeys(unknown, MEMBER_PATH) && isPresentation(body.presentation) && (computation === undefined || (isRecord(computation) && holdsExactly(computation, ['continuation', 'results'])
            && isText(computation.continuation) && CONTINUATION_FORM.test(computation.continuation) && isText(computation.results) && /^[0-9a-f]{16}$/.test(computation.results)));
}
/** A plan's computation's answer: each step once, in order, its handle of its grammar, its kind and its size; no member more. */
export function isPlanComputeAnswer(body: unknown): body is PlanComputeAnswer {
    return isRecord(body) && holdsExactly(body, ['results', ...(Object.hasOwn(body, 'rendered') ? ['rendered'] : [])]) && Array.isArray(body.results) && body.results.every((r) => isRecord(r)
        && holdsExactly(r, ['step', 'handle', 'kind', 'of']) && isCount(r.step) && isText(r.handle) && RESULT_TAG.test(r.handle)
        && (RESULT_KINDS as readonly unknown[]).includes(r.kind) && isCount(r.of)) && (body.rendered === undefined || isReplyRenderAnswer(body.rendered));
}
/**
 * A release's admission, exactly its five members: its tags, each once, a name's of the strict grammar, each beside the place of a marked
 * name; how many names tied to none; the destination's name and days.
 */
export function isReleaseAdmitAnswer(body: unknown): body is ReleaseAdmitAnswer {
    return isRecord(body) && holdsExactly(body, ['tags', 'marks', 'unused', 'destination', 'retentionDays']) && Array.isArray(body.tags)
        && body.tags.every((tag) => isText(tag) && RELEASED_TAG.test(tag)) && new Set(body.tags).size === body.tags.length && body.tags.length <= RELEASED_TAGS_MOST
        && Array.isArray(body.marks) && body.marks.length === body.tags.length && body.marks.every((places) => Array.isArray(places) && places.length > 0
            && places.every((place, i) => isCount(place) && place < CLEAR_NAMES_MOST && (i === 0 || place > (places[i - 1] as number))))
        && isCount(body.unused) && body.unused <= CLEAR_NAMES_MOST && isText(body.destination) && RELEASE_DESTINATION.test(body.destination) && isCount(body.retentionDays);
}
/**
 * A release's answer: a rendering of its form, beside it what a chat's thread keeps and, where its turn asks to keep anything, true; the
 * released part sealed for the masker's edge, one base64url text of four parts; beside either, where it rests on or names any, the
 * documents of the first context's list, each a document's id once, and the catalog's versions, each once; or false and nothing beside it.
 */
export function isReleaseAnswer(body: unknown): body is ReleaseAnswer {
    const kept = (value: unknown) => isRecord(value) && holdsExactly(value, ['blob', 'erasureKeys']) && isText(value.blob) && /^[A-Za-z0-9_-]+$/.test(value.blob)
        && isKeys(value.erasureKeys, ERASURE_KEY);
    if (!isRecord(body)) return false;
    const { listed, versions, ...answer } = body;
    const ids = (list: unknown, form: RegExp) => list === undefined || (Array.isArray(list) && list.length > 0 && list.every((id) => isText(id) && form.test(id))
        && new Set(list).size === list.length);
    if (!ids(listed, DOCUMENT_ID) || !ids(versions, TYPE_VERSION)) return false;
    return (holdsExactly(answer, ['rendered']) && isReplyRenderAnswer(answer.rendered))
        || (holdsExactly(answer, ['rendered', 'kept']) && isReplyRenderAnswer(answer.rendered) && kept(answer.kept))
        || (holdsExactly(answer, ['rendered', 'kept', 'remembers']) && isReplyRenderAnswer(answer.rendered) && kept(answer.kept) && answer.remembers === true)
        || (holdsExactly(answer, ['sealed']) && isText(answer.sealed) && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(answer.sealed))
        || (listed === undefined && versions === undefined && holdsExactly(answer, ['answered']) && answer.answered === false);
}
/** A rendering sealed, exactly its two members: a head of three base64url segments; a piece of three, its ciphertext empty for a frame of no place. */
export function isReplyRenderAnswer(body: unknown): body is ReplyRenderAnswer {
    return isRecord(body) && holdsExactly(body, ['head', 'piece']) && isText(body.head) && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(body.head)
        && isText(body.piece) && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+$/.test(body.piece);
}
/** A computation's answer, exactly its five members: a handle of its grammar, a kind, a size, the families its plan read, a sealed result. */
export function isComputeAnswer(body: unknown): body is ComputeAnswer {
    return isRecord(body) && holdsExactly(body, ['handle', 'kind', 'of', 'families', 'sealed']) && isText(body.handle) && RESULT_TAG.test(body.handle)
        && (RESULT_KINDS as readonly unknown[]).includes(body.kind) && isCount(body.of) && isFamilies(body.families) && isText(body.sealed) && /^[A-Za-z0-9_-]+$/.test(body.sealed);
}
export function isKeyMintAnswer(body: unknown): body is KeyMintAnswer {
    return isRecord(body) && Object.keys(body).length === 5 && (body.purpose === 1 || body.purpose === 2) && (body.space === null || isText(body.space))
        && isCount(body.counter) && isText(body.kid) && isText(body.blob);
}
/** Each identity exactly its id and its canonical sealed, as wide as every one (KEPT_CANONICAL_BYTES): never more than MAX_ERASURE_IDENTITIES. */
export function isErasureKeepAnswer(body: unknown): body is ErasureKeepAnswer {
    return isRecord(body) && holdsExactly(body, ['identities']) && Array.isArray(body.identities) && body.identities.length <= MAX_ERASURE_IDENTITIES
        && body.identities.every((i) => isRecord(i) && holdsExactly(i, ['id', 'sealed']) && isText(i.id) && /^[0-9a-f]{16}$/.test(i.id)
            && isText(i.sealed) && /^[A-Za-z0-9_-]+$/.test(i.sealed) && i.sealed.length === Math.ceil((KEPT_CANONICAL_BYTES * 4) / 3));
}
/** Each identity exactly its id, its NAME_ERASURE_KEYS keys or none, and its pieces' keys, each once: none where it has no key, never more than MAX_ERASURE_IDENTITIES. */
export function isErasureHandlesAnswer(body: unknown): body is ErasureHandlesAnswer {
    return isRecord(body) && holdsExactly(body, ['identities']) && Array.isArray(body.identities) && body.identities.length <= MAX_ERASURE_IDENTITIES
        && body.identities.every((i) => isRecord(i) && holdsExactly(i, ['id', 'erasureKeys', 'pieceKeys']) && isText(i.id) && /^[0-9a-f]{16}$/.test(i.id)
            && isKeys(i.pieceKeys, PIECE_KEY) && isKeys(i.erasureKeys, ERASURE_KEY)
            && ((i.erasureKeys as readonly string[]).length === 0 ? (i.pieceKeys as readonly string[]).length === 0 : (i.erasureKeys as readonly string[]).length === NAME_ERASURE_KEYS));
}
/** Each text exactly its text, its pieces' keys, each once, and its vocabulary and long words' entries, held to a page's grammar. */
export function isErasureRewriteAnswer(body: unknown): body is ErasureRewriteAnswer {
    return isRecord(body) && holdsExactly(body, ['texts']) && Array.isArray(body.texts)
        && body.texts.every((t) => isRecord(t) && holdsExactly(t, ['text', 'pieceKeys', 'vocabulary', 'uncountedEntries']) && isText(t.text)
            && isKeys(t.pieceKeys, PIECE_KEY) && isVocabulary(t.vocabulary) && isEntries(t.uncountedEntries));
}
/** Exactly the parts held, a count. */
export function isErasurePartAnswer(body: unknown): body is ErasurePartAnswer {
    return isRecord(body) && holdsExactly(body, ['held']) && isCount(body.held);
}
/** Exactly the epoch, a count, and the dictionary, 1 to MAX_DICTIONARY_PIECES texts. */
export function isErasureResealAnswer(body: unknown): body is ErasureResealAnswer {
    return isRecord(body) && holdsExactly(body, ['epoch', 'dictionary', 'given']) && isCount(body.epoch) && isTexts(body.dictionary)
        && body.dictionary.length >= 1 && body.dictionary.length <= MAX_DICTIONARY_PIECES && isTexts(body.given);
}
export function isErasureForgetAnswer(body: unknown): body is ErasureForgetAnswer {
    return isRecord(body) && holdsExactly(body, ['sessions']) && isCount(body.sessions);
}

/** The service identities of the channel, as each certificate's common name names them. */
export const SERVICE_IDENTITY = Object.freeze({ core: 'genesysbrain-core', masker: 'genesysbrain-masker' } as const);

/** What a search wants, its continuation's form, a computation's handle and the answer member, both ways (answer.ts). */
export * from './answer.ts';

/** The completion's own forms: what it carries of the model's call, and its answer. */
export * from './completion.ts';

// A write's parts as the masker answers them: one copy, which the completion's facts and the ingest's answer share.
export * from './write.ts';

/** The read ledger's rule, one pure function the core and the masker both run (ledger.ts). */
export * from './ledger.ts';

/** A text in its place in its document, as an erasure's rewriting reads it (erasureText.ts). */
export * from './erasureText.ts';

/** The channel the other way, masker -> core: the edge's calls (edge.ts). */
export * from './edge.ts';

/** A stored blob's widths, one copy for the codec, the core's route and the store's CHECKs (blobWidths.ts). */
export * from './blobWidths.ts';

/** The measures derived.mask holds a call to, which the core packs its derived writes by (derivedBounds.ts). */
export * from './derivedBounds.ts';

/** The measures a computation's call is held to, which the core counts its calls by before it reads a write (computeBounds.ts). */
export * from './computeBounds.ts';

/** What a declared type and a typed write share: the fields' kinds, the selector, a value's kind (typed.ts). */
export * from './typed.ts';

/** A write's copied tags: what its header declares, and what the core reads for them (copies.ts). */
export * from './copies.ts';

/** The agent's tools opened to outside agents, one entry a tool (tools.ts). */
export * from './tools.ts';

/** The computation's forms: a plan as the masker computes it, and a step as a call writes it (plan.ts). */
export * from './plan.ts';

/** Where a value is off its form, as its reader says it (formFault.ts). */
export * from './formFault.ts';

/** What was read in a declared type's texts as a name or a value, by its place (typeReadings.ts). */
export * from './typeReadings.ts';

/** The identity step's calls: a slice of a project's step, an operation's classes, an erasure's rows of the archives (identity.ts). */
export * from './identity.ts';
/** A read's policy of the clear, as the core hands it, and what a reply says of it (policy.ts). */
export * from './policy.ts';
