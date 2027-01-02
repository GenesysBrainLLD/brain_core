// A version's first stage: its pages, as received and masked, become its passages and their vectors, its tables' census and its forms
// written as one, in one transaction that replaces the version before whole -- the first commit, which makes the version readable
// before its brief and records. Each page of its receipt's set is its newest held write that stands, or the page carried from the version a
// reader sees; a held write it supersedes ends succeeded with nothing written (`older_version`), its namespace retired where no passage
// names it. THE MARK: the transition names the least of the marks its held pages were masked under and its carried pages are read under, so
// that an erasure committed since any of them refuses the commit; a held page masked before such an erasure is refused
// (masked_before_an_erasure), since the core holds no clear text to mask it again. AN EDITION, a version sent whole, is taken with every page
// of its list or not at all (compose): one page refused refuses them all, and the document stays as it was; a page sent alone is refused
// alone, and takes nothing from the write before it (documentStageEditions.test.ts). A VERSION REFUSED by a refusal that lasts, the write
// gate's, is never written, its pages refused with it; a first stage ending with no commit ends the pages no stage to come reads
// (documentStages.ts, THE PAGES A FIRST STAGE LEAVES). Its restarts are bounded, a moved row read again past that bound (`moves`), none
// asking a vector it holds again (documentStageMarks.test.ts, documentStageGate.test.ts, documentStages.test.ts 4., sealedJob.test.ts).

import type { ModelCallFailure } from '../../../../../packages/model-client/src/index.ts';
import type { Database } from '../../../../../packages/db/src/index.ts';
import { EMBEDDING_SPACE_STAMP } from '../../embedding/space.ts';
import {
    STAGE_ENDS, StageEpochStale, StageRefused, StageStoreFailure, StageWritersRefused, endStageUnwritten, finishStagePages, readStageOneSource, runStage, writerKey,
    type PageRefusal,
    type CommittedWrite, type Edition, type HeldPage, type LookupPair, type PageWriter, type PageWriting, type Replacement, type StageJob, type StageOneSource, type StoredPassage,
    type TypedInFlight, type VersionWriting,
} from '../../repositories/documentStages.ts';
import { parseIngestionRequest, rejectionOutcome, sealedFamilyOf, stageJobOf, type IngestionRequest, type UrlWriting } from '../contract.ts';
import { cutPages, writtenAsOne, type CutLine, type WrittenForm } from './cut.ts';
import { sourceFingerprint } from './fingerprint.ts';
import { writtenAttribution, writtenCopies } from './subjects.ts';

/** Whether a write was declared as its version is: the same speaker, source and host (core.document_receipts). */
const declaredAs = (declared: PageWriting, writing: PageWriting): boolean =>
    writing.speaker === declared.speaker && writing.source === declared.source && writing.host === declared.host;

/** How many times a first stage reads and composes again when what it read moved under it, before its attempt fails and the queue tries it later. */
export const STAGE_RESTARTS = 3;

/**
 * Whether a held page's request holds a key of a name in clear (its source's erasureKeys or pieceKeys): one its stage ends without a passage takes from the
 * keys of the project's texts, which a check of the names kept past their Spaces reads, and its stage counts it among their deletions.
 */
function heldKeyed(page: Pick<HeldPage, 'request'>): boolean {
    const source = (page.request as { readonly source?: { readonly erasureKeys?: readonly unknown[]; readonly pieceKeys?: readonly unknown[] } } | null)?.source;
    return (source?.erasureKeys?.length ?? 0) + (source?.pieceKeys?.length ?? 0) > 0;
}

/** What a third stage left unread of its version: its sections, those it read nothing of and those it read in part; and the model's failure that left one so, where one did. */
export type SectionsUnread = { readonly sections: number; readonly unread: number; readonly inPart: number; readonly failure: ModelCallFailure | null };

/**
 * What a stage's attempt came to: its commit, its version already committed by a try whose answer was lost, its row left alone by the
 * guard, or a refusal that lasts -- the contract's refusal of a page's body with its rejection, which its job's outcome is made of (its
 * issues by their paths: contract.ts, rejectionOutcome).
 */
export type StageOutcome =
    /** Committed, the rows written; a first stage's, the values past 1,024 bytes the masker redacted of the pages it took, when it
     * redacted any, and the pages it ended refused, when it refused any; a third stage's, the records it dropped, where it dropped any, and what
     * of its sections it left unread, where it left any. */
    | { readonly kind: 'committed'; readonly written: number; readonly redactedLarge?: number; readonly recordsDropped?: number; readonly pagesRefused?: number; readonly unread?: SectionsUnread }
    | { readonly kind: 'done' }
    | { readonly kind: 'left' }
    /** A refusal that lasts, the outcome the job ends with: the write gate's reason, or every page of a first stage refused (STAGE_ENDS). */
    | { readonly kind: 'refused'; readonly outcome: { readonly reason: string } };

/**
 * A stage that wrote nothing before any transition -- its document gone, a newer version committed, its stage done --, its job ended
 * with nothing written under the write gate and its fence (documentStages.ts, endStageUnwritten); refused where the gate refuses it.
 */
export async function endedUnwritten(ports: { readonly db: Database; readonly now: () => Date }, job: StageJob, kind: 'left' | 'done'): Promise<StageOutcome> {
    try {
        await endStageUnwritten(ports.db, job, ports.now, kind);
        return { kind };
    } catch (error) {
        if (error instanceof StageRefused) return { kind: 'refused', outcome: { reason: error.reason } };
        throw error;
    }
}

/** A stage that kept finding what it read moved under it: a failure that may clear, which the queue tries again. */
export class StageKeptMoving extends Error {
    constructor() {
        super(`what the stage read moved under it ${STAGE_RESTARTS} times`);
        this.name = 'StageKeptMoving';
    }
}

/** What a first stage is given: the database, the vectors' port, the masker's reseal of a page, and the registry's types. */
export type StageOnePorts = {
    readonly db: Database;
    /** One vector each, in order, of the embedding space (EMBEDDING_SPACE_STAMP). */
    readonly embed: (texts: readonly string[]) => Promise<readonly (readonly number[])[]>;
    /** A held page's ciphertexts brought to the Space's current epoch, in memory alone (ingestWorker.ts, resealed). */
    readonly reseal: (page: HeldPage) => Promise<HeldPage['sealed']>;
    /** The registry's winning type of each identity, by id: read again when one was corrected since a page was masked. */
    readonly readTypeMap: (ids: readonly string[]) => Promise<Readonly<Record<string, string>>>;
    readonly now: () => Date;
};

/** A passage of the version as the first stage writes it. */
type Composed = {
    readonly page: number; readonly text: string; readonly isTable: boolean; readonly tier3Ns: string | null;
    readonly tags: readonly string[]; readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[]; readonly valueSubjects: unknown;
    readonly mentionLookup: readonly LookupPair[]; readonly personalTags: readonly string[]; readonly copiedFrom: readonly string[]; readonly copiedAs: readonly string[];
    readonly embedding: readonly number[] | null;
    /** Its lines, each with its table's number in the passage's own numbering ([source, table]) and its line's. */
    readonly lines: ReadonlyArray<{ readonly table: string; readonly lineNo: number; readonly cells: readonly string[] }>;
};

/** What a held write a first stage refuses ends with: an erasure's since its masking, its writer's, a veto's, a profile's or its contract's. */
type Refusal = PageRefusal | typeof STAGE_ENDS.erased;

/** The pages a version takes, and the held writes it supersedes or refuses. */
type Plan = {
    readonly passages: readonly Composed[];
    readonly taken: readonly HeldPage[];
    /** The pages the version a reader sees holds, or committed empty, outside the set, and those it holds declared otherwise: retired by the commit, a write of each (takePages). */
    readonly retired: readonly number[];
    /** Every write it read that it neither takes nor ends otherwise -- an older write of a page, a write of a page outside its set --:
     * superseded only by a version that commits, which moves the row past every version before it. */
    readonly superseded: readonly string[];
    /** The held writes that named another list of pages than their version was received with: no version takes them. */
    readonly anotherList: readonly string[];
    readonly erased: readonly string[];
    /** The held writes refused otherwise than by an erasure, each with its refusal: its own, or its edition's. */
    readonly refused: ReadonlyArray<{ readonly jobId: string; readonly outcome: PageRefusal }>;
    /** Those that stand and ask another publication than the version is written with: refused for it by its commit, and held for their own versions where it writes nothing. */
    readonly unlike: readonly string[];
    /** What refuses the version whole, one sent whole a page of which does not stand: it takes none. Null for any other. */
    readonly whole: Refusal | null;
    /** The least of the marks its pages were masked under and its carried pages read under. */
    readonly mark: number;
    /**
     * The publication to its Space the writes it takes ask (`publishToSpace`): one, each write alike, or two; none where it takes no write,
     * its pages all carried, and the publication stays. Another than its document's committed one, or two, refuses it (publicationChanged).
     */
    readonly publication: { readonly asks: 'none' } | { readonly asks: 'one'; readonly published: boolean } | { readonly asks: 'two' };
    /** The writer of the newest write it takes, which its later stages act under; null where it takes none. */
    readonly next: PageWriter | null;
    /** Its receipt's declaration, under which every page it holds was written, and its receipt's zone, which its document's row takes: who spoke, what it is, the host, the zone. */
    readonly writing: VersionWriting;
    /** The memory the newest write it takes replaces, which its document's row takes; none where that write bound none, or it takes none. */
    readonly replaces: Replacement | null;
    /** Whether every write it takes held the project's mandate, and the version whose pages it carries, where it carries one: its document's row's. */
    readonly administered: boolean;
    /** The one key's lineage of every write it takes and of the version whose pages it carries, where a key wrote them all; else none: its row's. */
    readonly writerKey: string | null;
    /** The categories the masking of every write it takes, and of the version whose pages it carries, left in clear, each once: its row's. */
    readonly maskedOff: readonly string[];
    /** The pages it carries from the version a reader sees, whose vocabulary stays; and each page it takes, with its write's entries, counted and not. */
    readonly carried: readonly number[];
    readonly vocabulary: ReadonlyMap<number, { readonly entries: readonly string[]; readonly uncounted: readonly string[] }>;
    /** A typed write's records, of the page it takes, with that page's text they stand in: a memory's write, its one page. */
    readonly typed: { readonly page: number; readonly content: string; readonly request: NonNullable<IngestionRequest['typed']> } | null;
    /** Each write it takes, by its job: the writings inside its URLs that its registry's statement records (registryWrite.ts). */
    readonly urlWritings: ReadonlyMap<string, readonly UrlWriting[]>;
    /** The writers its commit holds to their own credentials: of the writes it takes and of every page of an edition it holds to, `takes`, and of those it ends a success. */
    readonly writers: ReadonlyArray<{ readonly writer: PageWriter; readonly takes: boolean }>;
};

/**
 * A receipt's page set as runs, each its first and its last page, in their order: the core's own spelling of it
 * (document_receipts_pages_chk), read with no bound of the wire's -- a page sent alone merges its page into the newest version's set,
 * which may hold more runs than a client's list may (packages/masker-wire, MAX_PAGE_LIST_RUNS).
 */
export function receiptRuns(pages: string): ReadonlyArray<readonly [number, number]> {
    return pages.split(',').map((run) => {
        const [first, last = first] = run.split('-').map(Number);
        if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || (first as number) < 1 || (last as number) < (first as number)) {
            throw new TypeError('a receipt holds a page set of no run\'s spelling');
        }
        return [first as number, last as number] as const;
    });
}

/** The one key's lineage a version's writes and the version it carries pages of all name, or none: a subject's among them, or two lineages. */
const oneKey = (keys: ReadonlyArray<string | null>): string | null => (keys.length > 0 && keys.every((key) => key !== null && key === keys[0]) ? keys[0]! : null);

/** Whether a page is in a set's runs. */
const inRuns = (runs: ReadonlyArray<readonly [number, number]>, page: number): boolean => runs.some(([first, last]) => first <= page && page <= last);

/** What the other pages of an edition end with where one of them is refused: that one's reason, which every client knows, and no place in its body, which is not theirs. */
export const besideIt = (refusal: Refusal): Refusal =>
    (refusal.reason === 'invalid_request' || refusal.reason === 'unsupported_field' ? { reason: 'invalid_request', paths: [] } : refusal);

/**
 * What refuses an edition as the stage reads its held pages, `own`: the first of them, in their order, that `refusalOf` refuses; or a page of its list
 * held no more, which an erasure ended, at its receipt or since. Null where each page of its list stands.
 */
function editionRefused(edition: Edition, own: readonly HeldPage[], refusalOf: (held: HeldPage) => Refusal | null): Refusal | null {
    const newest = new Map(own.map((page) => [page.page, page]));
    for (const page of newest.values()) {
        const refusal = refusalOf(page);
        if (refusal !== null) return refusal;
    }
    return newest.size < receiptRuns(edition.pages).reduce((sum, [first, last]) => sum + last - first + 1, 0) ? STAGE_ENDS.erased : null;
}

/**
 * The version's composition, which mixes no declarations: each page of its set the newest held write of it that stands, declared as its receipt is,
 * unless older than the page's write committed last (olderThanCommitted), else the page carried from a version so declared, else retired.
 * AN EDITION, a version sent whole and received to its last page, is taken with every page of its list or not at all, by its own first stage
 * and by one of a page sent alone after it: nothing older stands beside the pages of one taken, and one refused leaves the document as it was.
 * Only the pages that hold something are visited, never every number of the set's runs, which a client's list may declare by the million.
 */
function compose(source: StageOneSource, version: number, typeMaps: ReadonlyMap<string, Readonly<Record<string, string>>>,
    refusedWriters: ReadonlyMap<string, StageRefused['reason']>): Plan {
    const { pages: listed, speaker, source: what, host, zone } = source.receipt!;
    const declared: PageWriting = { speaker, source: what, host };
    const carriedByPage = new Map<number, StoredPassage[]>();
    for (const stored of source.current) carriedByPage.set(stored.page, [...(carriedByPage.get(stored.page) ?? []), stored]);
    const anotherList = source.held.filter((page) => page.versionOrder === 0).map((page) => page.jobId);
    const now = source.document.mark;
    const passages: Composed[] = [];
    const taken: HeldPage[] = [];
    const erased: string[] = [];
    const refused: Array<{ readonly jobId: string; readonly outcome: PageRefusal }> = [];
    const unlike: string[] = [];
    const carriedPages: number[] = [];
    const dropped: number[] = [];
    const vocabulary = new Map<number, { readonly entries: readonly string[]; readonly uncounted: readonly string[] }>();
    const urlWritings = new Map<string, readonly UrlWriting[]>();
    let typed: Plan['typed'] = null;
    const requests = new Map<string, ReturnType<typeof parseIngestionRequest>>();
    /** A held write's request by its contract, read once. */
    const requestOf = (held: HeldPage): ReturnType<typeof parseIngestionRequest> => {
        const parsed = requests.get(held.jobId) ?? parseIngestionRequest(held.request, new Map(Object.entries(typeMaps.get(held.jobId) ?? held.typeMap)));
        requests.set(held.jobId, parsed);
        return parsed;
    };
    /**
     * What refuses a held write as the stage reads it, null where it stands: its writer, whom the commit refused; an erasure since its masking; a veto
     * published since, or a category the project's profile masks now and its masking left in clear, its page then sent again to be masked honouring them;
     * its contract, a bound tightened since its receipt.
     */
    const refusalOf = (held: HeldPage): Refusal | null => {
        const writer = refusedWriters.get(writerKey(held.writer));
        if (writer !== undefined) return rejectionOutcome({ reason: writer });
        if (held.erasureMark !== now) return STAGE_ENDS.erased;
        if (held.vetoed) return STAGE_ENDS.vetoed;
        if (held.weaker) return STAGE_ENDS.weaker;
        const parsed = requestOf(held);
        return parsed.ok ? null : rejectionOutcome(parsed.rejection);
    };
    const refuse = (held: HeldPage, outcome: Refusal): void => {
        if (outcome.reason === STAGE_ENDS.erased.reason) erased.push(held.jobId);
        else refused.push({ jobId: held.jobId, outcome });
    };
    /** Whether a held write that stands asks its publication to its Space; and what several ask of it. */
    const publishes = (held: HeldPage): boolean => {
        const parsed = requestOf(held);
        return parsed.ok && parsed.request.publishToSpace === true;
    };
    const asking = (held: readonly HeldPage[]): Plan['publication'] => {
        const asked = new Set(held.map(publishes));
        return asked.size === 0 ? { asks: 'none' } : asked.size === 1 ? { asks: 'one', published: asked.has(true) } : { asks: 'two' };
    };
    // A write that named another list than its version's is no page of any version; one declared otherwise, a page of an earlier version admitted under
    // its own, is superseded by this one; and so is one of a version over short of its last page, whose pages would stand among those of another edition.
    let writes = source.held.filter((page) => page.versionOrder !== 0 && !page.over && declaredAs(declared, page.writing));
    // The editions, the newest first: one closed short, whose list the pages are held to, `shape`; the one taken whole, `ground`, under which nothing older is
    // read, a page of a reader's version neither; and each that does not stand, every page of it refused, this version itself with no page to take.
    let shape: Edition | null = null;
    let ground: number | null = null;
    let whole: Refusal | null = null;
    // Whether an edition newer than `shape` fell: the receipts after it took their lists of its own.
    let fell = false;
    for (const edition of source.editions.toReversed()) {
        const own = writes.filter((page) => page.version === edition.version);
        // One a page sent alone closed is written with what it had: its list holds where a page of it stands, each page refused by itself.
        if (!edition.staged) {
            if (own.some((page) => refusalOf(page) === null)) shape ??= edition;
            else fell ||= shape === null;
            continue;
        }
        const refusal = editionRefused(edition, own, refusalOf);
        if (refusal === null) {
            ground = edition.version;
            break;
        }
        fell ||= shape === null;
        for (const page of own) refuse(page, refusalOf(page) ?? besideIt(refusal));
        writes = writes.filter((page) => page.version !== edition.version);
        if (edition.version === version) {
            whole = refusal;
            break;
        }
    }
    if (ground !== null) writes = writes.filter((page) => page.version >= ground!);
    // Each page's writes, the oldest first, as the read orders them.
    const written = new Map<number, HeldPage[]>();
    for (const page of writes) written.set(page.page, [...(written.get(page.page) ?? []), page]);
    // An edition it holds to stands by its pages, one that a page sent alone since takes the place of among them: its writer refused refuses the edition, or, of one
    // closed short, that page. One refused already is asked of no more, or the stage would read again without end.
    const holding = writes.filter((page) => (page.version === ground || page.version === shape?.version) && refusalOf(page) === null);
    // The version's set: its receipt's list, which holds that list and each page sent alone since, one refused at its receipt among them; or, where an edition fell
    // after it, that list and each page held since; where there is none, its receipt's and each page a reader has, which an edition refused takes nothing from.
    const set = receiptRuns(shape !== null && fell ? shape.pages : listed);
    const since = new Set(writes.filter((page) => page.version > (shape ?? source.document).version).map((page) => page.page));
    const within = (page: number): boolean => inRuns(set, page) || since.has(page) || (shape === null && carriedByPage.has(page));
    // A version withheld is carried into none after it: what it holds was masked under a profile weaker than the project's.
    const carries = ground === null && declaredAs(declared, { speaker: source.document.speaker, source: source.document.source, host: source.document.host })
        && !source.document.withheld;
    // A page of the version a reader sees declared otherwise, or under an edition, is retired by this one, as a page outside its set is: never carried into it.
    const carry = (page: number): void => {
        if (!carries && carriedByPage.has(page)) {
            dropped.push(page);
            return;
        }
        carriedPages.push(page);
        for (const p of carriedByPage.get(page) ?? []) passages.push(carried(p));
    };
    const take = (page: number, held: HeldPage, request: IngestionRequest): void => {
        taken.push(held);
        const cut = cutPages([{ page, text: request.content, tier3Ns: held.tier3Ns }]);
        for (const p of cut.passages) passages.push(fromCut(p, `new:${page}`, request));
        vocabulary.set(page, { entries: request.vocabulary, uncounted: request.uncounted });
        urlWritings.set(held.jobId, request.urlWritings);
        if (request.typed !== undefined) typed = { page, content: request.content, request: request.typed };
    };
    const pages = whole !== null ? [] : [...new Set([...written.keys(), ...carriedByPage.keys()])].filter(within).sort((a, b) => a - b);
    const outside = [...new Set([...source.committed.keys(), ...carriedByPage.keys()])].filter((page) => !within(page));
    /** A page's writes, the newest first. One older than its write committed last, empty or a retirement, never writes over it: the page is carried, the write superseded. */
    const writesOf = (page: number): readonly HeldPage[] => (written.get(page) ?? []).filter((held) => !olderThanCommitted(held, source.committed.get(page))).toReversed();
    // The publication the version is written with, by what it is written for whatever fell: each page's newest write, where it stands, or, where none does, the edition it holds to. Null
    // where there is none of these, or they ask two, or another than the document's (publicationChanged): the version is not written then, and a write under a refused one stays held, for
    // the stage of its own version, which gives it its own day.
    const newest = pages.flatMap((page) => writesOf(page).slice(0, 1)).filter((held) => refusalOf(held) === null);
    const wanted = asking(newest.length > 0 ? newest : holding);
    const publishing = wanted.asks === 'one' && !publicationChanged(wanted, source.document) ? wanted.published : null;
    for (const page of pages) {
        let takes = false;
        for (const held of writesOf(page)) {
            const refusal = refusalOf(held);
            // Under a refused one, a write that asks another publication than the version is not taken: with two asked the version would be refused, whole. An edition taken whole
            // keeps its page all the same.
            const another = refusal === null && publishing !== null && publishes(held) !== publishing && held.version !== ground;
            const parsed = refusal === null && !another ? requestOf(held) : null;
            if (parsed?.ok === true) {
                take(page, held, parsed.request);
                takes = true;
                break;
            }
            // A page sent alone is refused alone, and takes nothing from the write before it, an edition's own among them: the newest that stands is the page's, and where
            // none does the page is carried, as one not sent again is.
            if (another) unlike.push(held.jobId);
            else refuse(held, refusal!);
            if (publishing === null) break;
        }
        if (!takes) carry(page);
    }
    // Superseded by the commit: every write the stage read that it neither takes nor ends otherwise -- a write of a page older than the one it
    // takes, or than the page's committed last, and every write of a page outside its set --, which no first stage could take once the commit has
    // moved the row past every version before this one (the guard: a version newer than the row's), its own version's stage ending left.
    // A version that brings nothing commits nothing and supersedes none (runStageOne): an older write stays held for its own version.
    const decided = new Set([...taken.map((page) => page.jobId), ...erased, ...anotherList, ...refused.map((page) => page.jobId), ...unlike]);
    const superseded = source.held.filter((page) => !decided.has(page.jobId)).map((page) => page.jobId);
    const ending = new Set([...superseded, ...anotherList]);
    const writers = new Map<string, { readonly writer: PageWriter; readonly takes: boolean }>();
    for (const held of [...taken, ...holding]) writers.set(writerKey(held.writer), { writer: held.writer, takes: true });
    for (const held of source.held) if (ending.has(held.jobId) && !writers.has(writerKey(held.writer))) writers.set(writerKey(held.writer), { writer: held.writer, takes: false });
    const retired = [...outside, ...dropped].sort((a, b) => a - b);
    const latest = taken.reduce<HeldPage | null>((one, page) => (one === null || page.receiptTicket > one.receiptTicket ? page : one), null);
    return {
        passages, taken, retired, superseded, anotherList, erased, refused, unlike, whole, mark: now, publication: asking(taken), next: latest?.writer ?? null,
        writing: { ...declared, zone }, replaces: latest?.replaces ?? null, writers: [...writers.values()],
        administered: taken.every((page) => page.administered) && (carriedPages.length === 0 || source.document.administered),
        writerKey: oneKey([...taken.map((page) => (page.writer.kind === 'api_key' ? page.writer.actorId : null)), ...(carriedPages.length === 0 ? [] : [source.document.writerKey])]),
        maskedOff: [...new Set([...taken.flatMap((page) => page.maskedOff), ...(carriedPages.length === 0 ? [] : source.document.maskedOff)])],
        carried: carriedPages, vocabulary, urlWritings, typed,
    };
}

/**
 * A typed write's records in flight, each citing its passage: the passage of its page whose text holds the record's start, the passages
 * found in the page's text in their order, each a run of its lines (cut.ts).
 */
export function typedInFlight(typed: NonNullable<Plan['typed']>, rows: ReadonlyArray<{ readonly page: number; readonly ordinal: number; readonly text: string }>): TypedInFlight {
    const placed: Array<{ readonly ordinal: number; readonly end: number }> = [];
    let from = 0;
    for (const row of rows.filter((p) => p.page === typed.page)) {
        const start = typed.content.indexOf(row.text, from);
        if (start < 0) continue;
        placed.push({ ordinal: row.ordinal, end: start + row.text.length });
        from = start + row.text.length;
    }
    const cited = (at: number): number => (placed.find((p) => at < p.end) ?? placed.at(-1))?.ordinal ?? 1;
    return { type: typed.request.type, records: typed.request.records.map((fields, i) => ({ fields, passage: cited(typed.request.at[i]!), mac: typed.request.macs[i]! })) };
}

/**
 * Whether a version's publication refuses it: its writes ask two, or, once a version of its document has committed, another than that one.
 * A version committed never changes the publication, so a refusal on a read where one is committed holds; a read with none is refused nothing.
 */
function publicationChanged(publication: Plan['publication'], document: StageOneSource['document']): boolean {
    if (publication.asks === 'two') return true;
    return publication.asks === 'one' && document.version > 0 && publication.published !== (document.spacePublication !== null);
}

/**
 * A passage cut from a page it takes: the page's lookup pairs of the persons its own text names, the contract keeping a person's alone; the
 * page's keys, which stand for its passages; its values the page marked a person's, each attributed by its persons alone; and those that copy
 * another write's, beside the tags they copy (subjects.ts).
 */
function fromCut(p: ReturnType<typeof cutPages>['passages'][number], source: string,
    request: Pick<IngestionRequest, 'mentionLookup' | 'erasureKeys' | 'pieceKeys' | 'tier3Tags'>): Composed {
    const mentionLookup = (request.mentionLookup?.pairs ?? []).filter((pair) => p.tags.includes(pair.anchor)).map(({ key, anchor, component }) => ({ key, anchor, component }));
    const { personalTags, valueSubjects } = writtenAttribution(p.text, p.tags, request.tier3Tags);
    const { copiedFrom, copiedAs } = writtenCopies(p.text, request.tier3Tags);
    return {
        page: p.page, text: p.text, isTable: p.isTable, tier3Ns: p.tier3Ns, tags: p.tags, erasureKeys: [...request.erasureKeys], pieceKeys: [...request.pieceKeys],
        valueSubjects, mentionLookup, personalTags, copiedFrom, copiedAs, embedding: null,
        lines: p.lines.map((line: CutLine) => ({ table: `${source}:${line.tableNo}`, lineNo: line.lineNo, cells: line.cells })),
    };
}

/** Whether a held write is older than its page's write committed last: of an older version, or of that one's and a lower ticket. */
function olderThanCommitted(held: HeldPage, committed: CommittedWrite | undefined): boolean {
    return committed !== undefined && (held.version < committed.version || (held.version === committed.version && held.receiptTicket < committed.ticket));
}

function carried(p: StoredPassage): Composed {
    return {
        page: p.page, text: p.text, isTable: p.isTable, tier3Ns: p.tier3Ns, tags: p.tags, erasureKeys: p.erasureKeys, pieceKeys: p.pieceKeys,
        valueSubjects: p.valueSubjects, mentionLookup: p.mentionLookup, personalTags: p.personalTags, copiedFrom: p.copiedFrom, copiedAs: p.copiedAs,
        embedding: p.embedding !== null && p.embeddingModel === EMBEDDING_SPACE_STAMP ? p.embedding : null,
        lines: p.lines.map((line) => ({ table: `old:${line.tableNo}`, lineNo: line.lineNo, cells: line.cells })),
    };
}

/** The version's tables numbered in its order, from 1: each table of a source keeps its lines' numbers, under its new number. */
function numbered(passages: readonly Composed[]) {
    const tables = new Map<string, number>();
    return passages.map((p, index) => ({
        ...p,
        ordinal: index + 1,
        lines: p.lines.map((line) => {
            if (!tables.has(line.table)) tables.set(line.table, tables.size + 1);
            return { tableNo: tables.get(line.table)!, lineNo: line.lineNo, cells: line.cells };
        }),
    }));
}

/** A version's first stage, its attempt whole: read, compose, embed, commit; again where what it read moved under it. */
export async function runStageOne(ports: StageOnePorts, job: StageJob): Promise<StageOutcome> {
    const typeMaps = new Map<string, Readonly<Record<string, string>>>();
    const resealed = new Map<string, HeldPage['sealed']>();
    // The vectors the attempt was given, by their texts: kept across its restarts.
    const computed = new Map<string, readonly number[]>();
    // The moves made under the read, counted apart from the restarts: each is a stage of a version before this one committing, at most
    // three of each, or another first stage's end, where what the restarts bound may come again without end; bounded all the same
    // (documentStages.test.ts 4.).
    let moves = 0;
    // The writers its commit refused, by writerKey, kept across its restarts: their writes refused in every composition after. Each gives it a restart more: under
    // a page sent alone as many editions may be held, each of which its own writer's refusal takes away.
    const refusedWriters = new Map<string, StageRefused['reason']>();
    for (let restart = 0; restart < STAGE_RESTARTS + refusedWriters.size; restart++) {
        const source = await readStageOneSource(ports.db, job);
        if (source === null) return endedUnwritten(ports, job, 'left');
        const { document } = source;
        if (document.version === job.version && document.stage >= 1) return endedUnwritten(ports, job, 'done');
        if (document.version > job.version) return endedUnwritten(ports, job, 'left');
        if (source.receipt === null || !source.receipt.complete) throw new TypeError('a first stage of a version its receipt does not hold complete');
        const plan = compose(source, job.version, typeMaps, refusedWriters);
        const heldBy = new Map(source.held.map((page) => [page.jobId, page]));
        // The namespaces of the writes of `jobIds`, held as the stage read them; and whether one of their requests holds a key.
        const namespacesOf = (jobIds: readonly string[]) => {
            const ending = new Set(jobIds);
            return source.held.filter((page) => ending.has(page.jobId)).map((page) => page.tier3Ns);
        };
        const keyedOf = (jobIds: readonly string[]) => source.held.some((page) => jobIds.includes(page.jobId) && heldKeyed(page));
        // The writes a refusal of the version ends with it: each it would take, and each of another list. An edition sent whole before it, which it would
        // take as its pages, stays held, for its own first stage.
        const withItsRefusal = (): readonly string[] => {
            const before = new Set(source.editions.filter((edition) => edition.staged && edition.version !== job.version).map((edition) => edition.version));
            return [...plan.taken.filter((page) => !before.has(page.version)).map((page) => page.jobId), ...plan.anotherList];
        };
        if (publicationChanged(plan.publication, document)) {
            // Refused whole, before its vectors, whoever wrote its pages: each it would take and each of another list refused, their
            // writes retired, those it ends whatever it writes by their own outcomes; an older write it would supersede stays held.
            const withIt = withItsRefusal();
            const ending = [...withIt, ...plan.erased, ...plan.refused.map((page) => page.jobId)];
            await finishStagePages(ports.db, job, ports.now, {
                erased: plan.erased, anotherList: [], refused: [...plan.refused, ...withIt.map((jobId) => ({ jobId, outcome: STAGE_ENDS.publicationChanged }))],
            }, namespacesOf(ending), keyedOf(ending));
            return { kind: 'refused', outcome: STAGE_ENDS.publicationChanged };
        }
        const rows = numbered(plan.passages);
        const fingerprint = sourceFingerprint(rows);
        // A version that takes no page -- each refused, masked before an erasure, by its contract or by its writer, an edition by one of its pages, or none
        // held, an erasure or a horizon having ended them -- brings nothing: its pages refused, and the row left as it is.
        const nothingNew = plan.taken.length === 0;
        const missing = rows.filter((p) => p.embedding === null && !computed.has(p.text));
        const vectors = nothingNew || missing.length === 0 ? [] : await ports.embed(missing.map((p) => p.text));
        missing.forEach((p, i) => { computed.set(p.text, vectors[i]!); });
        if (nothingNew) {
            // No transition: its pages refused, and each of another list ended, a success after the gate alone, under the stage's lease, their
            // writes' namespaces retired, which no row names and no version will take; a version that takes no page supersedes none, and an
            // older write stays held. The gate's refusal is the version's; the stage's own end is the worker's.
            const ended = { erased: plan.erased, refused: plan.refused, anotherList: plan.anotherList.map((jobId) => ({ jobId, writer: heldBy.get(jobId)!.writer })) };
            const ending = [...plan.erased, ...plan.anotherList, ...plan.refused.map((page) => page.jobId)];
            const refusal = await finishStagePages(ports.db, job, ports.now, ended, namespacesOf(ending), keyedOf(ending));
            return { kind: 'refused', outcome: refusal ?? plan.whole ?? (plan.erased.length > 0 ? STAGE_ENDS.erased : plan.refused[0]?.outcome ?? STAGE_ENDS.erased) };
        }
        const pages = plan.taken.map((page) => ({ page, family: sealedFamilyOf(resealed.get(page.jobId) ?? page.sealed, page.tier3Ns, typeMaps.get(page.jobId) ?? page.typeMap) }));
        const written = (page: HeldPage) => rows.filter((p) => p.page === page.page).length;
        // Whether the version's own page was sent with the word that others follow it: a page of an earlier version said it of this one.
        const follows = source.held.some((page) => page.version === job.version && page.follows);
        const forms = new Map<string, WrittenForm>();
        for (const p of rows) for (const form of writtenAsOne(p.text)) forms.set(`${form.longForm}\u0000${form.shortForm}`, form);
        // Whether the transition moved the row: a refusal after it is the version's own, which its pages end with (below).
        let moving = false;
        try {
            const committed = await runStage(ports.db, job, ports.now, plan.mark, async (stage) => {
                moving = false;
                const moved = await stage.transitionToFirst(plan.mark, fingerprint, plan.publication.asks === 'one' ? plan.publication.published : null, document, plan.writing,
                    plan.replaces, plan.administered, plan.writerKey, plan.typed === null ? null : typedInFlight(plan.typed, rows), plan.maskedOff);
                if (moved === null) return null;
                // The pages it takes, still held and bound as read, the transition holding the row: one another first stage's end finished
                // after the read, or whose binding the deletion of the memory it replaced cleared, rolls the transaction back, `moved`, and the
                // stage reads again, so that it publishes no binding to a memory gone. Each page it takes or retires recorded as its write.
                await stage.takePages(plan.taken, plan.retired);
                moving = true;
                // Each write held to its own writer's credential, in one statement; the epochs compared are its ciphertexts' own, read off
                // their headers (contract.ts, sealedFamilyOf). A write it ends a success whose writer is refused ends refused by its reason.
                const refusedHere = await stage.gateWriters(plan.writers, pages.map(({ family }) => family.epoch), (writer, reason) => { refusedWriters.set(writerKey(writer), reason); });
                const reasonOf = (jobId: string) => refusedHere.get(writerKey(heldBy.get(jobId)!.writer));
                const refusedEnds = [...plan.superseded, ...plan.anotherList].flatMap((jobId) => {
                    const reason = reasonOf(jobId);
                    return reason === undefined ? [] : [{ jobId, outcome: rejectionOutcome({ reason }) }];
                });
                const gone = await stage.replaceVersion(moved.briefNs);
                await stage.insertPassages(rows.map((p) => ({
                    projectId: job.projectId, documentId: job.documentId, version: job.version, ordinal: p.ordinal, page: p.page, text: p.text, isTable: p.isTable,
                    tier3Ns: p.tier3Ns, tags: [...p.tags], erasureKeys: [...p.erasureKeys], pieceKeys: [...p.pieceKeys], valueSubjects: p.valueSubjects,
                    mentionLookup: [...p.mentionLookup], personalTags: [...p.personalTags], copiedFrom: [...p.copiedFrom], copiedAs: [...p.copiedAs],
                    vector: [...(p.embedding ?? computed.get(p.text)!)], embeddingModel: EMBEDDING_SPACE_STAMP,
                })));
                await stage.insertTableLines(rows.flatMap((p) => p.lines.map((line) => ({
                    projectId: job.projectId, documentId: job.documentId, tableNo: line.tableNo, lineNo: line.lineNo, page: p.page, ordinal: p.ordinal, cells: [...line.cells],
                }))));
                await stage.insertForms([...forms.values()].map((form) => ({ projectId: job.projectId, documentId: job.documentId, version: job.version, longForm: form.longForm, shortForm: form.shortForm })));
                // Each page's vocabulary: a page carried keeps its own, a page taken holds its write's entries and its passages' tags' ids.
                await stage.pagesVocabulary(plan.carried, [...plan.vocabulary].map(([page, written]) => ({ page, ...written, tags: rows.filter((p) => p.page === page).flatMap((p) => p.tags) })));
                for (const { page, family } of pages) await stage.saveRegistry(page.memoryId, family, { urlWritings: plan.urlWritings.get(page.jobId) ?? [] });
                const refused = [...plan.refused, ...plan.unlike.map((jobId) => ({ jobId, outcome: STAGE_ENDS.publicationChanged }))];
                const pagesRefused = await stage.finishPages({
                    taken: plan.taken.map((page) => ({ jobId: page.jobId, written: written(page) })), superseded: plan.superseded.filter((jobId) => reasonOf(jobId) === undefined),
                    anotherList: plan.anotherList.filter((jobId) => reasonOf(jobId) === undefined), erased: plan.erased, refused: [...refused, ...refusedEnds],
                }, moved.dropped);
                // The namespaces no row names any more, retired with their dictionaries: the version before's, and those of the writes
                // this stage ended that no passage of the version names -- an empty page it took, an older write it superseded, a page of
                // another list or refused --, which no version will take; never a write it leaves held.
                const named = new Set(rows.map((p) => p.tier3Ns));
                const ended = namespacesOf([...plan.taken.map((page) => page.jobId), ...plan.superseded, ...plan.anotherList, ...plan.erased, ...refused.map((page) => page.jobId)]);
                await stage.retireNamespaces([...new Set([...gone.namespaces, ...ended.filter((ns) => !named.has(ns))])]);
                // Counted among the deletions of the project's texts where it took a key of them: a passage of the version it replaced, whose brief and records keep
                // in clear no name it does not (the derived masking's rule 2), or a page it ended taking none.
                const counted = gone.keyed || keyedOf([...plan.superseded, ...plan.anotherList, ...plan.erased, ...refused.map((page) => page.jobId)]);
                await stage.enqueueNext(stageJobOf(job.documentId, job.version, 2), plan.next ?? undefined, counted, { follows, replaced: document.version });
                // What the masker redacted past 1,024 bytes of the pages it takes, summed: its attempt's line holds it.
                return { written: rows.length, redactedLarge: plan.taken.reduce((sum, page) => sum + page.sealed.redactedLarge, 0), pagesRefused };
            });
            // The mark moved, or the row did under the read -- another version's first stage, a later stage of the one it replaces: it reads again.
            if (committed.kind === 'moved' && ++moves <= 3 * (job.version - 1)) {
                restart -= 1;
                continue;
            }
            if (committed.kind === 'marked' || committed.kind === 'moved') continue;
            if (committed.kind !== 'committed') return { kind: committed.kind };
            const { value } = committed;
            return {
                kind: 'committed', written: value.written, ...(value.redactedLarge > 0 ? { redactedLarge: value.redactedLarge } : {}),
                ...(value.pagesRefused > 0 ? { pagesRefused: value.pagesRefused } : {}),
            };
        } catch (error) {
            // A writer of the writes it takes refused at its commit: it reads again, those writes refused (compose), a restart.
            if (error instanceof StageWritersRefused) continue;
            if (error instanceof StageRefused) {
                // The version refused at its commit by a refusal that lasts -- its writer's key no longer holds, its writer no longer of
                // the Space --, which no attempt after this one passes: the pages it would have taken end refused with it, so that their
                // clients read the refusal, and its pages of another list too, never the success the gate refused; those it ends whatever
                // it writes end by their own outcomes. The older writes it would have superseded stay held, for their own versions' stages.
                if (moving) {
                    const withIt = withItsRefusal();
                    const ending = [...withIt, ...plan.erased, ...plan.refused.map((page) => page.jobId)];
                    await finishStagePages(ports.db, job, ports.now, {
                        erased: plan.erased, anotherList: [],
                        refused: [...plan.refused, ...withIt.map((jobId) => ({ jobId, outcome: rejectionOutcome({ reason: error.reason }) }))],
                    }, namespacesOf(ending), keyedOf(ending));
                }
                return { kind: 'refused', outcome: { reason: error.reason } };
            }
            if (error instanceof StageEpochStale) {
                for (const { page } of pages) resealed.set(page.jobId, await ports.reseal({ ...page, sealed: resealed.get(page.jobId) ?? page.sealed }));
                continue;
            }
            // The stage waited on an erasure past its statement's bound (57014): it reads again.
            if (error instanceof StageStoreFailure && error.code === '57014') continue;
            if (error instanceof StageStoreFailure && error.code === 'GB002') {
                for (const { page } of pages) typeMaps.set(page.jobId, await ports.readTypeMap(Object.keys(page.typeMap)));
                continue;
            }
            throw error;
        }
    }
    throw new StageKeptMoving();
}
