// A version's first stage: its pages, as received and masked, become its passages and their vectors, its tables' census and its forms
// written as one, in one transaction that replaces the version before whole -- the first commit, which makes the version readable
// before its brief and records. Each page of its receipt's set is its newest held write, or the page carried from the version a reader
// sees; a held write it supersedes ends succeeded with nothing written (`older_version`), its namespace retired where no passage names
// it. THE MARK: the transition names the least of the marks its held pages were masked under and its carried pages are read under, so
// that an erasure committed since any of them refuses the commit; a held page masked before such an erasure is refused alone
// (masked_before_an_erasure), since the core holds no clear text to mask it again. A VERSION REFUSED by a refusal that lasts, the write
// gate's, is never written, its pages refused with it; a first stage ending with no commit ends the pages no stage to come reads
// (documentStages.ts, THE PAGES A FIRST STAGE LEAVES). Its restarts are bounded, a moved row read again past that bound (`moves`), none
// asking a vector it holds again (documentStageMarks.test.ts, documentStageGate.test.ts, documentStages.test.ts 4., sealedJob.test.ts).

import type { Database } from '../../../../../packages/db/src/index.ts';
import { EMBEDDING_SPACE_STAMP } from '../../embedding/space.ts';
import {
    STAGE_ENDS, StageEpochStale, StageRefused, StageStoreFailure, StageWritersRefused, endStageUnwritten, finishStagePages, readStageOneSource, runStage, writerKey,
    type BriefWait, type PageRefusal,
    type CommittedWrite, type HeldPage, type LookupPair, type PageWriter, type PageWriting, type Replacement, type StageJob, type StageOneSource, type StoredPassage,
    type TypedInFlight, type VersionWriting,
} from '../../repositories/documentStages.ts';
import { PDF_DOCUMENT_ID, parseIngestionRequest, rejectionOutcome, sealedFamilyOf, stageJobOf, type IngestionRequest, type UrlWriting } from '../contract.ts';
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

/**
 * What a stage's attempt came to: its commit, its version already committed by a try whose answer was lost, its row left alone by the
 * guard, or a refusal that lasts -- the contract's refusal of a page's body with its rejection, which its job's outcome is made of (its
 * issues by their paths: contract.ts, rejectionOutcome).
 */
export type StageOutcome =
    /** Committed, the rows written; a first stage's, the values past 1,024 bytes the masker redacted of the pages it took, when it
     * redacted any, and the pages it ended refused, when it refused any; a third stage's, the records it dropped, where it dropped any. */
    | { readonly kind: 'committed'; readonly written: number; readonly redactedLarge?: number; readonly recordsDropped?: number; readonly pagesRefused?: number }
    | { readonly kind: 'done' }
    | { readonly kind: 'left' }
    /** A brief not begun: a newer version received may still replace the one it would be written for (documentStages.ts, newerToCome). */
    | { readonly kind: 'waits' }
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
    /** How long the brief of a page sent alone waits for the next page of its document; it waits for none where none is given. */
    readonly briefWait?: BriefWait | undefined;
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
    /** The held writes their contract refuses as the stage reads them, or a veto since their masking names, each with its refusal: the page carried as an erased one is. */
    readonly refused: ReadonlyArray<{ readonly jobId: string; readonly outcome: PageRefusal }>;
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
    /** The writers its commit holds to their own credentials: of the writes it takes, and of those it ends a success. */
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

/**
 * The version's composition, which mixes no declarations: each page of its set the newest held write of it declared as its receipt is,
 * unless older than the page's write committed last (olderThanCommitted), else the page carried from a version so declared, else retired.
 * Only the pages that hold something are visited, never every number of the set's runs, which a client's list may declare by the million.
 */
function compose(source: StageOneSource, typeMaps: ReadonlyMap<string, Readonly<Record<string, string>>>, refusedWriters: ReadonlyMap<string, StageRefused['reason']>): Plan {
    const { pages: listed, speaker, source: what, host, zone } = source.receipt!;
    const declared: PageWriting = { speaker, source: what, host };
    const set = receiptRuns(listed);
    const carriedByPage = new Map<number, StoredPassage[]>();
    for (const stored of source.current) carriedByPage.set(stored.page, [...(carriedByPage.get(stored.page) ?? []), stored]);
    const newest = new Map<number, HeldPage>();
    // The read orders a page's writes oldest first. A write that named another list than its version's is no page of any version; one
    // declared otherwise, a page of an earlier version admitted under its own, is superseded by this one; and so is one of a version over short of
    // its last page, whose pages would stand among those of another edition.
    for (const page of source.held) if (page.versionOrder !== 0 && !page.over && declaredAs(declared, page.writing)) newest.set(page.page, page);
    const anotherList = source.held.filter((page) => page.versionOrder === 0).map((page) => page.jobId);
    const now = source.document.mark;
    const passages: Composed[] = [];
    const taken: HeldPage[] = [];
    const erased: string[] = [];
    const refused: Array<{ readonly jobId: string; readonly outcome: PageRefusal }> = [];
    let latest: { readonly order: number; readonly writer: PageWriter; readonly replaces: Replacement | null } | null = null;
    const asked = new Set<boolean>();
    const carriedPages: number[] = [];
    const dropped: number[] = [];
    // A version withheld is carried into none after it: what it holds was masked under a profile weaker than the project's.
    const carries = declaredAs(declared, { speaker: source.document.speaker, source: source.document.source, host: source.document.host }) && !source.document.withheld;
    const vocabulary = new Map<number, { readonly entries: readonly string[]; readonly uncounted: readonly string[] }>();
    const urlWritings = new Map<string, readonly UrlWriting[]>();
    let typed: Plan['typed'] = null;
    // A page of the version a reader sees declared otherwise is retired by this one, as a page outside its set is: never carried into it.
    const carry = (page: number): void => {
        if (!carries && carriedByPage.has(page)) {
            dropped.push(page);
            return;
        }
        carriedPages.push(page);
        for (const p of carriedByPage.get(page) ?? []) passages.push(carried(p));
    };
    const pages = [...new Set([...newest.keys(), ...carriedByPage.keys()])].filter((page) => inRuns(set, page)).sort((a, b) => a - b);
    const outside = [...new Set([...source.committed.keys(), ...carriedByPage.keys()])].filter((page) => !inRuns(set, page));
    for (const page of pages) {
        const held = newest.get(page);
        // A write older than the page's write committed last, empty or a retirement, never writes over it: the page carried, the write superseded.
        if (held !== undefined && olderThanCommitted(held, source.committed.get(page))) {
            carry(page);
            continue;
        }
        // A write whose writer the commit refused is refused alone, by its writer's reason, and its page carried, as an erased one is.
        const writerRefused = held === undefined ? undefined : refusedWriters.get(writerKey(held.writer));
        if (held !== undefined && writerRefused !== undefined) {
            refused.push({ jobId: held.jobId, outcome: rejectionOutcome({ reason: writerRefused }) });
            carry(page);
            continue;
        }
        // A write a veto published since its masking names is refused alone, its page carried: sent again, it is masked honouring the veto.
        if (held !== undefined && held.erasureMark === now && held.vetoed) {
            refused.push({ jobId: held.jobId, outcome: STAGE_ENDS.vetoed });
            carry(page);
            continue;
        }
        // So is a write whose masking left in clear a category the project's profile masks now: sent again, it is masked under the profile then.
        if (held !== undefined && held.erasureMark === now && held.weaker) {
            refused.push({ jobId: held.jobId, outcome: STAGE_ENDS.weaker });
            carry(page);
            continue;
        }
        if (held !== undefined && held.erasureMark === now) {
            const parsed = parseIngestionRequest(held.request, new Map(Object.entries(typeMaps.get(held.jobId) ?? held.typeMap)));
            if (!parsed.ok) {
                // A page its contract refuses now -- a bound tightened since its receipt -- is refused alone, its job ended by its
                // rejection; the version goes on with the page as the version a reader sees has it, as for a page an erasure refused.
                refused.push({ jobId: held.jobId, outcome: rejectionOutcome(parsed.rejection) });
                carry(page);
                continue;
            }
            taken.push(held);
            asked.add(parsed.request.publishToSpace === true);
            if (latest === null || held.receiptTicket > latest.order) latest = { order: held.receiptTicket, writer: held.writer, replaces: held.replaces };
            const cut = cutPages([{ page, text: parsed.request.content, tier3Ns: held.tier3Ns }]);
            for (const p of cut.passages) passages.push(fromCut(p, `new:${page}`, parsed.request));
            vocabulary.set(page, { entries: parsed.request.vocabulary, uncounted: parsed.request.uncounted });
            urlWritings.set(held.jobId, parsed.request.urlWritings);
            if (parsed.request.typed !== undefined) typed = { page, content: parsed.request.content, request: parsed.request.typed };
            continue;
        }
        if (held !== undefined) erased.push(held.jobId);
        carry(page);
    }
    // Superseded by the commit: every write the stage read that it neither takes nor ends otherwise -- an older write of a page, whether its
    // newest write is taken or refused, and every write of a page outside its set --, which no first stage could take once the commit has
    // moved the row past every version before this one (the guard: a version newer than the row's), its own version's stage ending left.
    // A version that brings nothing commits nothing and supersedes none (runStageOne): an older write stays held for its own version.
    const decided = new Set([...taken.map((page) => page.jobId), ...erased, ...anotherList, ...refused.map((page) => page.jobId)]);
    const superseded = source.held.filter((page) => !decided.has(page.jobId)).map((page) => page.jobId);
    const ending = new Set([...superseded, ...anotherList]);
    const writers = new Map<string, { readonly writer: PageWriter; readonly takes: boolean }>();
    for (const held of taken) writers.set(writerKey(held.writer), { writer: held.writer, takes: true });
    for (const held of source.held) if (ending.has(held.jobId) && !writers.has(writerKey(held.writer))) writers.set(writerKey(held.writer), { writer: held.writer, takes: false });
    const publication: Plan['publication'] = asked.size === 0 ? { asks: 'none' } : asked.size === 1 ? { asks: 'one', published: asked.has(true) } : { asks: 'two' };
    const retired = [...outside, ...dropped].sort((a, b) => a - b);
    return {
        passages, taken, retired, superseded, anotherList, erased, refused, mark: now, publication, next: latest === null ? null : latest.writer,
        writing: { ...declared, zone }, replaces: latest === null ? null : latest.replaces, writers: [...writers.values()],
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
    // The writers its commit refused, by writerKey, kept across its restarts: their writes refused in every composition after.
    const refusedWriters = new Map<string, StageRefused['reason']>();
    for (let restart = 0; restart < STAGE_RESTARTS; restart++) {
        const source = await readStageOneSource(ports.db, job);
        if (source === null) return endedUnwritten(ports, job, 'left');
        const { document } = source;
        if (document.version === job.version && document.stage >= 1) return endedUnwritten(ports, job, 'done');
        if (document.version > job.version) return endedUnwritten(ports, job, 'left');
        if (source.receipt === null || !source.receipt.complete) throw new TypeError('a first stage of a version its receipt does not hold complete');
        const plan = compose(source, typeMaps, refusedWriters);
        const heldBy = new Map(source.held.map((page) => [page.jobId, page]));
        // The namespaces of the writes of `jobIds`, held as the stage read them; and whether one of their requests holds a key.
        const namespacesOf = (jobIds: readonly string[]) => {
            const ending = new Set(jobIds);
            return source.held.filter((page) => ending.has(page.jobId)).map((page) => page.tier3Ns);
        };
        const keyedOf = (jobIds: readonly string[]) => source.held.some((page) => jobIds.includes(page.jobId) && heldKeyed(page));
        if (publicationChanged(plan.publication, document)) {
            // Refused whole, before its vectors, whoever wrote its pages: each it would take and each of another list refused, their
            // writes retired, those it ends whatever it writes by their own outcomes; an older write it would supersede stays held.
            const withIt = [...plan.taken.map((page) => page.jobId), ...plan.anotherList];
            const ending = [...withIt, ...plan.erased, ...plan.refused.map((page) => page.jobId)];
            await finishStagePages(ports.db, job, ports.now, {
                erased: plan.erased, anotherList: [], refused: [...plan.refused, ...withIt.map((jobId) => ({ jobId, outcome: STAGE_ENDS.publicationChanged }))],
            }, namespacesOf(ending), keyedOf(ending));
            return { kind: 'refused', outcome: STAGE_ENDS.publicationChanged };
        }
        const rows = numbered(plan.passages);
        const fingerprint = sourceFingerprint(rows);
        // A version that takes no page -- each refused, masked before an erasure, by its contract or by its writer, or none held, an
        // erasure or a horizon having ended them -- brings nothing: its pages refused, and the row left as it is.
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
            return { kind: 'refused', outcome: refusal ?? (plan.erased.length > 0 ? STAGE_ENDS.erased : plan.refused[0]?.outcome ?? STAGE_ENDS.erased) };
        }
        const pages = plan.taken.map((page) => ({ page, family: sealedFamilyOf(resealed.get(page.jobId) ?? page.sealed, page.tier3Ns, typeMaps.get(page.jobId) ?? page.typeMap) }));
        const written = (page: HeldPage) => rows.filter((p) => p.page === page.page).length;
        // A page sent alone may be followed by the next, which replaces the version its brief is of: the brief waits for it. A version sent whole is complete by its own
        // list, and a memory, an item and a typed write are of no document of pages: none of them waits.
        const alone = !source.receipt.whole && PDF_DOCUMENT_ID.test(document.sourceDoc);
        const waits = alone && ports.briefWait !== undefined ? { ...ports.briefWait, replaced: document.version } : undefined;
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
                const pagesRefused = await stage.finishPages({
                    taken: plan.taken.map((page) => ({ jobId: page.jobId, written: written(page) })), superseded: plan.superseded.filter((jobId) => reasonOf(jobId) === undefined),
                    anotherList: plan.anotherList.filter((jobId) => reasonOf(jobId) === undefined), erased: plan.erased, refused: [...plan.refused, ...refusedEnds],
                }, moved.dropped);
                // The namespaces no row names any more, retired with their dictionaries: the version before's, and those of the writes
                // this stage ended that no passage of the version names -- an empty page it took, an older write it superseded, a page of
                // another list or refused --, which no version will take; never a write it leaves held.
                const named = new Set(rows.map((p) => p.tier3Ns));
                const ended = namespacesOf([...plan.taken.map((page) => page.jobId), ...plan.superseded, ...plan.anotherList, ...plan.erased, ...plan.refused.map((page) => page.jobId)]);
                await stage.retireNamespaces([...new Set([...gone.namespaces, ...ended.filter((ns) => !named.has(ns))])]);
                // Counted among the deletions of the project's texts where it took a key of them: a passage of the version it replaced, whose brief and records keep
                // in clear no name it does not (the derived masking's rule 2), or a page it ended taking none.
                const counted = gone.keyed || keyedOf([...plan.superseded, ...plan.anotherList, ...plan.erased, ...plan.refused.map((page) => page.jobId)]);
                await stage.enqueueNext(stageJobOf(job.documentId, job.version, 2), plan.next ?? undefined, counted, waits);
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
                    const withIt = [...plan.taken.map((page) => page.jobId), ...plan.anotherList];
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
