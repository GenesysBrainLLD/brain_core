// What a search that asks for an answer or its reason does once its first search found its rows (services/core/src/http/searchRoute.ts):
// for an answer, the direct answer, and where it says the rows do not state it, the agent on the same first context; for a reason, the agent
// from its first step. Each is the masker's completion (packages/masker-wire, completion.ts), its source the rows shown so far (source.ts):
// the core calls no chat model. The agent's first context is read as it starts: one statement of the documents, the catalog and what the
// request's results are sealed under (storeReads.ts, readAgentContext), and the entity tool's summary of each Tier 1 or 2 tag of the
// question, AGENT_ENTITIES at most. Every call of a model and of the masker is counted by its kind, for the request's outcome; none holds a
// word. In clear, one statement after its model reads what the masker renders it by (storeReads.ts, readAnswerMaterial); where a step shows
// its model the request's marked names, that statement precedes the release, sent with the reply it completes: its answer goes to the reader
// sealed, or, where it cannot answer, the request reads on masked, the core told that alone (releaseAt).

import type { Executor } from '../../../../packages/db/src/index.ts';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import {
    AGENT_STEP_MS, candidatesOf, releasedFamiliesOf, restingVersions, slotTagsIn, type CompletionAnswer, type ExitFamily, type CompletionModelCall, type FactSealing, type KnownIdentity, type QuestionMaskAnswer,
    type FactNotKept, type ReleaseAdmitAnswer, type ReleaseAnswer, type ReleasedAnswerMember, type ReleasedCandidates, type ReleasedKept, type ReleaseKeep, type ReleaseRequest,
    type MaskerRefusal, type MaskingProfile, type RememberedFact, type SealedResult, type ToolCatalog, type Vetoes, type WireWrap,
} from '../../../../packages/masker-wire/src/index.ts';
import type { RequestLines } from '../log/coreLogger.ts';
import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../masker/channel.ts';
import { refusalKind } from '../masker/refusals.ts';
import { readClasses, type FoundSource } from '../repositories/passageSearch.ts';
import type { ClearMaterial, ClearRead } from '../repositories/clearMaterial.ts';
import { readAgentContext, readAnswerMaterial, type AnswerRows, type ClassRead, type KeptResult, type ReadDocument, type SaidIn, type StoreRead } from '../repositories/storeReads.ts';
import { identitiesOf } from '../search/lexical.ts';
import type { FoundPassage } from '../search/rows.ts';
import { TOOLS, spanOf, type ReadSet, type ToolOptions } from '../search/tools.ts';
import { REPLY_MARGIN_MS, memberOf, runAgent, type AgentInput, type Declined, type ReleaseAsked, type ReleaseModel, type Released } from './agent.ts';
import type { AnswerMember, MadeOf, PrivateDeps, RestingRow, ResultLedger } from './contract.ts';
import { ANSWER_CALL_MS, directAnswer, type Complete, type DirectAnswer } from './direct.ts';
import { MASKED_TEXT_RULES } from '../ingest/document/derived.ts';
import { callOf, contextDay, directPrompt, numberedRows, threadLines } from './prompts.ts';
import { privateTool } from './private.ts';
import type { AnswerPrompt, Classes, ContextDocument, ContextType, ContextVersion, FirstContext, PromptMessage, PromptRow } from './prompts.ts';
import { agentWrote, creatorForModel, creatorOf, placesIn, writerIn, type Fragment } from '../search/written.ts';
import { promptRowOf } from '../search/rows.ts';
import { ReadLedger, ShownRows, restedOnOf, restingShown, stillReads, type RestedOn, type ShownRow } from './reads.ts';
import { RequestSource, type CompletionBinding, type ThreadSource } from './source.ts';
import { agentTools, besideDocuments, besideRecords, foundFragments, foundRecords, foundVersions, showFound, shownPassages, type SearchVectors } from './tools.ts';

/** The Tier 1 and 2 tags of the question an agent's first context reads the entity tool's summary of, in the order they first stand. */
export const AGENT_ENTITIES = 6;

/** The computation's tool, `private` (services/core/src/answer/private.ts), as the request hands it its dependencies and its results. */
export type ComputationTool = (deps: PrivateDeps, ledger: ResultLedger, call: unknown) => Promise<unknown>;

/** What an answer's path calls beside the stores: the masker, its completions and its computations; the vectors' model; and the computation, the core's own unless given. */
export type AnswerDeps = {
    readonly masker: Pick<MaskerChannel, 'completion' | 'compute' | 'releaseAdmit' | 'release'>;
    readonly embed: SearchVectors['embed'];
    readonly embeddingModel: string;
    readonly computation?: ComputationTool;
};

/** A search's request for an answer or its reason, as the route read it, its first search done. */
export type AnswerAsked = {
    readonly want: 'answer' | 'reason';
    readonly db: Executor;
    readonly read: StoreRead;
    /**
     * Whether its asker may list the project's catalog, as listTypes' gate admits a member or a key that may search: what the agent's first context
     * lists of it. Absent, it may: a search's asker passed the search's gate.
     */
    readonly listsCatalog?: boolean;
    readonly question: Pick<QuestionMaskAnswer, 'masked' | 'anchors' | 'continuation'>;
    /** The first search's rows, as the request's rows answer them, and their source, which the search's statement read (searchPassagesAnswering). */
    readonly found: readonly FoundPassage[];
    /** The day the memory is read at, the request's in UTC, taken once (prompts.ts, READ_DAY_RULE): its first search's, every prompt's and every tool's. */
    readonly day: string;
    /** The classes, at the registry's generation, of the identities whose tags the first prompt shows: its search's statement read them (searchPassagesAnswering). */
    readonly classes: Classes;
    /** A chat turn's: the fact's id a row is shown by where its document is a fact its thread lists, by the document's id (turnRoute.ts). */
    readonly shownAs?: ReadonlyMap<string, string>;
    readonly source: FoundSource;
    readonly project: { readonly id: string; readonly incarnation: string };
    /** What every completion of the request carries, as the route's first statement and the reader's view read it. */
    readonly roots: readonly WireWrap[];
    readonly knownIdentities: readonly KnownIdentity[];
    /** The project's vetoes the request's first statement read (packages/masker-wire, Vetoes). */
    readonly vetoes: Vetoes;
    /** The registry's generation the first statement read: what every search of the answer expands by, its view fixed on it. */
    readonly registryGeneration: number;
    /** The project's masking profile the first statement read: what every completion's masking runs under. */
    readonly profile: MaskingProfile;
    readonly signal: AbortSignal;
    readonly timeLeft: () => number;
    readonly traceId?: string;
    /** The request's lines, which its searches' vectors are told to. */
    readonly lines?: RequestLines;
    readonly now?: () => number;
    /** A request in clear at the edge: whom it is served to, read after its model with what its rendering reads (readAnswerMaterial). */
    readonly clear?: ClearRead;
    /** How many names its mark holds, never one of them: the masker shows them to the answer's model at its last step alone. */
    readonly marks: number;
    /**
     * The reply a release of `answer` completes, as its route composes it before the release is sent: on the sealed door the reply its
     * rendering seals, at the edge the masker's own edge.
     */
    readonly completes: (answer: ServedAnswer) => ReleaseRequest['release']['reply'];
    /**
     * A chat turn's conversation: its last messages as its prompts show them, and as its maskings' source holds them; and whether its reader
     * reads them in clear, else its release shows them as written, no name in them (turnRoute.ts, ownWordsOf).
     */
    readonly thread?: { readonly lines: readonly PromptMessage[]; readonly source: ThreadSource; readonly inClear: boolean };
    /** A chat turn's remember tool, where it is offered: what each fact its answer remembers is sealed with (packages/masker-wire, FactSealing). */
    readonly remember?: FactSealing;
    /** A chat turn's: what a released answer its thread keeps is sealed with (packages/masker-wire, ReleaseKeep). */
    readonly keep?: ReleaseKeep;
};

/** The request's counts of each kind: the chat model's calls and the vectors', the masker's, the agent's steps and its tools' calls. */
export type AnswerCounts = { chat: number; vectors: number; masker: number; steps: number; toolCalls: number };

/**
 * How many of a request's marked names its release shows none of: the names a tag its statement's line names ties to are shown, each once
 * whatever tags it ties to; every one where the statement writes no line (`lineTags` null).
 */
export function namesUnused(marks: number, admitted: Pick<ReleaseAdmitAnswer, 'tags' | 'marks'>, lineTags: readonly string[] | null): number {
    const confirmed = new Set(lineTags ?? []);
    return marks - new Set(admitted.marks.flatMap((places, i) => (confirmed.has(admitted.tags[i]!) ? places : []))).size;
}

/**
 * Who wrote a type, as the first context names it: an administrator where its newest version is a declaration; else the writer whose write
 * created it, in a row's writer's words (written.ts, creatorForModel), never a subject's id; none for the base vocabulary.
 */
const typeCreator = (t: { readonly origin: string; readonly creators: ReadonlyArray<{ readonly createdByClass: string | null }> }): string | null => {
    if (t.origin === 'declared') return 'an administrator';
    const created = t.creators.find((c) => c.createdByClass !== null)?.createdByClass;
    return created === undefined || created === null ? null : creatorForModel(created);
};

/** A field of a type of the catalog, as its version stores it: its name and its type. */
const fieldsOf = (fields: unknown): ContextType['fields'] => (Array.isArray(fields) ? fields : [])
    .flatMap((f: { name?: unknown; type?: unknown }) => (typeof f?.name === 'string' ? [{ name: f.name, type: typeof f.type === 'string' ? f.type : 'string' }] : []));

/** A stored period as the first context writes it: its label and the days it holds, an open end said so. */
function periodOf(range: string | null, label: string | null): string | null {
    const span = spanOf(range, label);
    if (span === null) return null;
    const days = `${span.from ?? 'open'} to ${span.to ?? 'open'}`;
    return span.label === null ? days : `${span.label} (${days})`;
}

/** A type the first context's read lists, as the agent's prompt writes it: who wrote it, its fields, its four members, the records it holds. */
export const contextTypeOf = (t: Awaited<ReturnType<typeof readAgentContext>>['types'][number]): ContextType => ({
    typeName: t.typeName, creator: typeCreator(t), description: t.description, fields: fieldsOf(t.fields), succession: t.succession,
    subject: Array.isArray(t.subject) ? t.subject as string[][] : [], reference: t.reference, commonOrder: t.commonOrder, records: t.records,
});

/** A version the first context's read lists, as the agent's prompt writes it: who created it, an administrator where it is a declaration's (typeRoutes.ts, versionAnswer). */
export const contextVersionOf = (v: Awaited<ReturnType<typeof readAgentContext>>['versions'][number]): ContextVersion => ({
    typeId: v.typeId, typeName: v.typeName, version: v.version, origin: v.origin, state: v.state, typedWritesOnly: v.typedWritesOnly,
    creator: v.origin === 'declared' ? 'an administrator' : v.createdByClass === null ? null : creatorForModel(v.createdByClass),
});

/** A document the first context's read lists, as the agent's prompt writes it: its period and its day, the one its row states or its receipt. */
export const contextDocumentOf = (d: Awaited<ReturnType<typeof readAgentContext>>['documents'][number]): ContextDocument => ({
    documentId: d.documentId, title: d.title, kind: d.kind, period: periodOf(d.documentPeriod, d.documentPeriodLabel), day: contextDay(d.stated, d.received),
    lastPage: d.lastPage,
});

/**
 * A served answer: its member, the calls it made by kind, and the refusal of a step's model that ended its agent, where one did; in clear,
 * what its rendering read and the results its handles name, as the masker sealed them.
 */
export type ServedAnswer = {
    readonly member: AnswerMember | ReleasedAnswerMember;
    /**
     * A chat turn's: the facts its masked completions remembered, those they did not keep and why, and the memories they asked forgotten, each
     * once (withFacts); none where no tool was offered. A turn its release answers keeps its steps' and its masked completion's after it.
     */
    readonly facts?: { readonly remembered: readonly RememberedFact[]; readonly notKept: readonly FactNotKept[]; readonly forget: readonly string[] };
    /**
     * A chat turn's: a completion its model answered was offered the remember tool. And a masked completion's prompt held an agent's text,
     * a fragment an agent wrote that is not its reader's own words (search/written.ts, agentWrote): a thread's mark.
     */
    readonly offered?: true;
    readonly agentText?: true;
    /** A released answer's: the families of the names its release showed in clear, under which alone a turn asked again opens what it kept. */
    readonly releasedFamilies?: readonly ExitFamily[];
    /**
     * The results its handles name, or a released answer's candidates do, as the masker sealed them under the Space's epoch, each with what its
     * computation read: what a chat's thread keeps of its computed values, and a turn asked again hands them on by.
     */
    readonly handled?: readonly KeptResult[];
    readonly counts: AnswerCounts;
    readonly declined?: Declined;
    /** A turn its release answers whose remember completion kept nothing for its time, its masker or its model: the failure its line names. */
    readonly rememberFailed?: string;
    /** Where a step showed its model the request's marked names and it answered: the reply it completes as the release sealed it. */
    readonly released?: Exclude<ReleaseAnswer, { readonly answered: false }>;
    /** A chat turn's released answer as its thread keeps it, sealed by the masker under the Space's epoch and the answer's id. */
    readonly kept?: ReleasedKept;
    /**
     * Its sources, each once, sorted: the namespace of every write its completions were shown but those a brief the first context alone listed
     * names, whether a completion's source had room for its texts or a reply showed words of it; each document's version its reads saw of the rows a
     * completion was shown (SeenVersions), of the documents that context listed those it rests on or names (packages/masker-wire, listedIn), each one's
     * version and its brief's write; each other version a reply showed words of or counted a line of (`shown`), which it falls with and nothing else
     * reads; and the catalog's versions it rests on (`types`), a released answer's as its masker names them.
     */
    readonly sources?: { readonly writes: readonly string[]; readonly versions: readonly string[]; readonly shown: readonly string[]; readonly types: readonly string[] };
    /** The stamp of each version its sources take (`types`), its row's as its first context read it: what its turn's write compares (TurnWrite). */
    readonly stamps?: Readonly<Record<string, string>>;
    /** What each row it rests on rested on, where any (restedOnOf): what a chat's thread keeps, which a turn asked again reads again. */
    readonly restedOn?: readonly RestedOn[];
    readonly rendering?: AnswerRows & {
        readonly material: ClearMaterial; readonly results: readonly SealedResult[];
        /** Every handle its member names that a computation of the request answered, handed on or not, with its result's kind and size. */
        readonly handles: ReadonlyArray<{ readonly handle: string; readonly kind: SealedResult['kind']; readonly of: number }>;
        /** The workspace's roots the request read: what its answer's masking wrote for a form two names share is known again by them. */
        readonly roots?: readonly WireWrap[];
    };
};

/**
 * The version of each document whose rows a request showed, as its reads saw it: none for a document two reads saw at two versions, a page
 * replaced while its model ran. What an answer in clear holds the rows it hands on to, first and asked again: another version's rows are as
 * rows out of reach.
 */
export class SeenVersions {
    readonly #seen = new Map<string, number | null>();
    /** Every version seen, `documentId:version`: those of an answer's sources its thread reads it again by. */
    readonly #all: Set<string>;
    constructor(all: Set<string> = new Set()) { this.#all = all; }
    readonly saw = (versions: ReadonlyArray<readonly [string, number]>): void => {
        for (const [documentId, version] of versions) {
            const held = this.#seen.get(documentId);
            this.#seen.set(documentId, held === undefined || held === version ? version : null);
            this.#all.add(`${documentId}:${version}`);
        }
    };
    /** The documents seen at one version alone, with it. */
    get stable(): Array<readonly [string, number]> {
        return [...this.#seen].flatMap(([documentId, version]) => (version === null ? [] : [[documentId, version] as const]));
    }
}

/** The slots the rules every prompt holds write as examples (MASKED_TEXT_RULES): they name nothing a request read. */
const RULES_SLOTS: ReadonlySet<string> = new Set(slotTagsIn(MASKED_TEXT_RULES));

/**
 * What an answer in clear names for its rendering, off its text: its Tier 3 tags' namespaces but the question's, which the masker renders
 * from the continuation it sealed, or a turn asked again from its own write, its card tags and its identities'.
 */
export function namedBy(text: string, questionNamespace: string | null) {
    const tags = parseTags(text);
    return {
        namespaces: [...new Set(tags.flatMap((tag) => (tag.kind === 'tier3' && tag.namespace !== questionNamespace ? [tag.namespace] : [])))],
        cards: [...new Set(tags.flatMap((tag) => (tag.kind === 'card' ? [text.slice(tag.start, tag.end)] : [])))],
        identities: [...new Set(tags.flatMap((tag) => (tag.kind === 'tier12' ? [text.slice(tag.start, tag.end)] : [])))],
    };
}

/** A served answer's `restedOn`, of the rows `restsOn`: none where no row rested on anything. */
const restedOn = (restsOn: readonly RestingRow[], shown: Pick<ShownRows, 'supportOf' | 'documentsOf'>) => {
    const rested = restedOnOf(restsOn, shown);
    return rested.length === 0 ? {} : { restedOn: rested };
};

/** The results `handles` name, as a chat's thread keeps them (KeptResult): each as the masker sealed it, with what its computation read. */
const keptOf = (handles: readonly string[], ledger: Pick<ResultLedger, 'results' | 'writes' | 'documents'>): KeptResult[] => handles.flatMap((handle) => {
    const result = ledger.results.get(handle);
    return result === undefined ? [] : [{ ...result, writes: ledger.writes.get(handle) ?? [], documents: ledger.documents.get(handle) ?? [] }];
});

/** A document's id as the store mints it, wherever a member names one. */
const DOCUMENT_ID = /doc_[0-9a-f]{32}/gu;

/** What the rows an answer rests on rested on, `kind` of it (ShownRows, supportOf). */
const supportsOf = <K extends ShownRow['kind']>(restsOn: readonly RestingRow[], shown: Pick<ShownRows, 'supportOf'>, kind: K) => restsOn
    .flatMap((row) => { const at = restingShown(row); return at === null ? [] : shown.supportOf(at); })
    .filter((s): s is Extract<ShownRow, { readonly kind: K }> => s.kind === kind);
/** The passages the second read reads again: those the first search's rows show or may show, and those the rows an answer rests on rested on. */
export const readAgain = (found: readonly FoundPassage[], restsOn: readonly RestingRow[], shown: Pick<ShownRows, 'supportOf'>) => [...shownPassages(found),
    ...supportsOf(restsOn, shown, 'passage').map((s) => ({ documentId: s.documentId, ordinal: s.ordinal }))];
/** The records the second read reads again: those the first search's rows rest on, and those the rows an answer rests on rested on. */
export const recordsAgain = (found: readonly FoundPassage[], restsOn: readonly RestingRow[], shown: Pick<ShownRows, 'supportOf'>): Array<readonly [string, string]> => [
    ...foundRecords(found), ...supportsOf(restsOn, shown, 'record').map((s) => [s.clusterId, s.memoryId] as const)];
/** The documents the second read reads again of what stands beside a row: the first search's rows', and those of the rows an answer rests on. */
export const documentsAgain = (found: readonly FoundPassage[], restsOn: readonly RestingRow[], shown: Pick<ShownRows, 'documentsOf'>): ReadDocument[] => [
    ...found.flatMap(besideDocuments), ...restsOn.flatMap((row) => { const at = restingShown(row); return at === null ? [] : shown.documentsOf(at); })];
/**
 * The documents the second read reads again of those a computation read lines of (`lines`), each at the version read: those of the values of a unit stated twice
 * and those a partial read names; and, where units or values are counted past those shown, every one, since the count stands while each does (stillReadMember).
 * A number of lines, which may be of hundreds of thousands of documents, names none.
 */
export function linesAgain(of: Pick<AnswerMember, 'unitsStatedTwice' | 'unitsStatedTwiceTotal' | 'partialReads'>, lines: ReadonlyMap<string, number>): ReadDocument[] {
    const past = of.unitsStatedTwiceTotal !== undefined || (of.unitsStatedTwice ?? []).some((unit) => unit.valuesTotal !== undefined);
    const named = new Set([...(past ? lines.keys() : []), ...(of.unitsStatedTwice ?? []).flatMap((unit) => unit.values.map((line) => line.documentId)), ...JSON.stringify(of.partialReads).match(DOCUMENT_ID) ?? []]);
    return [...named].map((documentId) => [documentId, lines.get(documentId) ?? null] as const);
}
/** What the second read reads again of the first search's rows and of what the rows an answer rests on rested on, and the records beside its rows. */
const namesAgain = (found: readonly FoundPassage[], restsOn: readonly RestingRow[], shown: Pick<ShownRows, 'supportOf' | 'documentsOf'>) => ({
    shown: readAgain(found, restsOn, shown), supports: recordsAgain(found, restsOn, shown), documents: documentsAgain(found, restsOn, shown),
    beside: besideRecords(found) });

/**
 * An answer's member as its second read still reads it, its documents by the version its computations read (`versions`): the rows it rests on
 * still read with what their showing rested on (stillReads), complete only where it rests on each; of each unit stated twice the values of
 * documents still read, two at least; the counts past those shown where every document read is still read; no partial read naming another.
 */
function stillReadMember(member: AnswerMember, read: AnswerRows, versions: ReadonlyMap<string, number>, shown: Pick<ShownRows, 'supportOf' | 'documentsOf'>): AnswerMember {
    const { unitsStatedTwice, unitsStatedTwiceTotal, partialReads, ...rest } = member;
    const still = (documentId: string) => read.documents.has(documentId) && (!versions.has(documentId) || read.documents.get(documentId) === versions.get(documentId));
    const restsOn = member.restsOn.filter(stillReads(read, shown));
    // The counts past those shown name documents no read hands on: kept where every document a computation read is still read, as read.
    const whole = [...versions.keys()].every(still);
    const units = (unitsStatedTwice ?? []).flatMap((unit) => {
        const values = unit.values.filter((line) => still(line.documentId));
        return values.length > 1 ? [{ unit: unit.unit, values, ...(whole && unit.valuesTotal !== undefined ? { valuesTotal: unit.valuesTotal } : {}) }] : [];
    });
    return {
        ...rest, restsOn, complete: member.complete && restsOn.length === member.restsOn.length,
        partialReads: partialReads.filter((partial) => (JSON.stringify(partial).match(DOCUMENT_ID) ?? []).every(still)),
        ...(units.length === 0 ? {} : { unitsStatedTwice: units, ...(whole && unitsStatedTwiceTotal !== undefined ? { unitsStatedTwiceTotal } : {}) }),
    };
}

/**
 * An answer served, in clear with what its rendering reads in one statement after its model, what the reader still reads alone: the rows
 * shown, its member as it still reads it (stillReadMember), its tags, and the results of its handles whose every write is still read and every
 * document of lines still read at the version read.
 */
async function served(asked: AnswerAsked, answer: Omit<ServedAnswer, 'rendering' | 'member'> & { readonly member: AnswerMember },
    ledger: Pick<ResultLedger, 'results' | 'writes' | 'documents' | 'lines'>, seen: SeenVersions, shown: Pick<ShownRows, 'supportOf' | 'documentsOf'>): Promise<ServedAnswer> {
    const handled = keptOf(answer.member.handles, ledger);
    const second = asked.clear === undefined ? null : await readAgainInClear(asked, answer.member, ledger, seen, shown, asked.clear);
    const member = second?.member ?? answer.member;
    return { ...answer, member, ...(handled.length === 0 ? {} : { handled }), ...restedOn(member.restsOn, shown), ...(second === null ? {} : { rendering: second.rendering }) };
}

/** An answer's member as the statement after its model still reads it in clear (readAnswerMaterial, stillReadMember), and what its rendering reads. */
async function readAgainInClear(asked: AnswerAsked, member: AnswerMember, ledger: Pick<ResultLedger, 'results' | 'writes' | 'documents' | 'lines'>, seen: SeenVersions,
    shown: Pick<ShownRows, 'supportOf' | 'documentsOf'>, clear: ClearRead): Promise<{ readonly member: AnswerMember; readonly rendering: NonNullable<ServedAnswer['rendering']> }> {
    const questionNamespace = parseTags(asked.question.masked).find((tag) => tag.kind === 'tier3');
    const again = namesAgain(asked.found, member.restsOn, shown);
    const read = await readAnswerMaterial(asked.db, asked.read, {
        ...again, documents: [...linesAgain(member, ledger.lines), ...again.documents], restsOn: member.restsOn,
        ...namedBy(member.text, questionNamespace?.kind === 'tier3' ? questionNamespace.namespace : null), written: identitiesOf(JSON.stringify([asked.found, member.text])),
        results: member.handles.map((handle) => ({ handle, writes: ledger.writes.get(handle) ?? [], documents: ledger.documents.get(handle) ?? [] })),
        versions: seen.stable,
    }, { ...clear, at: (asked.now ?? Date.now)() });
    return {
        member: stillReadMember(member, read, ledger.lines, shown),
        rendering: {
            ...read, results: member.handles.flatMap((handle) => (read.handed.has(handle) ? ledger.results.get(handle) ?? [] : [])),
            handles: member.handles.flatMap((handle) => { const result = ledger.results.get(handle); return result === undefined ? [] : [{ handle, kind: result.kind, of: result.of }]; }),
            ...(asked.roots.length === 0 ? {} : { roots: asked.roots }),
        },
    };
}

/**
 * A release's candidates as the reader still reads them, as stillReadMember holds a member: the rows it still reads, the reads not whole
 * that name no document it no longer reads at the version read, the units whose every line it still reads; the handles all.
 */
function stillReadCandidates(candidates: Omit<ReleasedCandidates, 'tags'>, read: AnswerRows, versions: ReadonlyMap<string, number>,
    shown: Pick<ShownRows, 'supportOf' | 'documentsOf'>): Omit<ReleasedCandidates, 'tags'> {
    const still = (documentId: string) => read.documents.has(documentId) && (!versions.has(documentId) || read.documents.get(documentId) === versions.get(documentId));
    return {
        restsOn: candidates.restsOn.filter(stillReads(read, shown)),
        partialReads: candidates.partialReads.filter((partial) => (JSON.stringify(partial).match(DOCUMENT_ID) ?? []).every(still)),
        unitsStatedTwice: candidates.unitsStatedTwice.filter((unit) => unit.values.every((line) => still(line.documentId))),
        handles: candidates.handles,
    };
}

/**
 * The first context's summary of each tag, by the entity tool at the request's generation and day, with the set that read handed the store:
 * the request's ledger keys it by that; what each shows told as the tool tells it.
 */
export async function summariesOf(db: Executor, read: StoreRead & ClassRead, tags: readonly string[], day: string, onVersions?: ToolOptions['onVersions'],
    onShown?: ToolOptions['onShown']): Promise<FirstContext['entities']> {
    const entities: Array<FirstContext['entities'][number]> = [];
    for (const tag of tags) {
        const told: { set: ReadSet | null } = { set: null };
        entities.push({
            tag, summary: await TOOLS.entity(db, read, { tag }, { day, onRead: (set) => { told.set = set; }, ...(onVersions === undefined ? {} : { onVersions }), ...(onShown === undefined ? {} : { onShown }) }),
            set: told.set,
        });
    }
    return entities;
}

/**
 * The answer of a search that asks for one, or for its reason, and the calls it made by kind; a chat turn's with the facts its masked
 * completions remembered, its release's answer among them.
 */
export async function serveAnswer(deps: AnswerDeps, asked: AnswerAsked): Promise<ServedAnswer> {
    const told: Told = {
        facts: undefined, seen: { kept: new Map(), refused: new Map() }, offered: false, agentText: false, rememberFailed: undefined, writes: new Set(), versions: new Set(),
        shown: new Set(), types: new Map(),
    };
    // What its model reads writes a name as whoever the answer is shown to may be shown it.
    const read = asked.clear === undefined ? asked.read : { ...asked.read, leaves: asked.clear.clear };
    return toldOf(await answering(deps, { ...asked, read }, told), told);
}

/**
 * What a chat turn's completions told beside their steps: the facts every one handled, the tool offered, an agent's text a masked prompt
 * held; and every answer's sources (ServedAnswer, `sources`).
 */
type Told = {
    facts: ServedAnswer['facts'] | undefined; readonly seen: FactsSeen; offered: boolean; agentText: boolean; rememberFailed: string | undefined;
    readonly writes: Set<string>; readonly versions: Set<string>; readonly shown: Set<string>; readonly types: Map<string, string>;
};
// A released answer carries the facts of masked completions as any answer does: its steps' before its release, and the one its release's
// model asked for after it (releaseAt); its reply, sealed before the turn's write, rendered again where the write decides otherwise (turnRoute.ts).
const toldOf = (answer: ServedAnswer, told: Told): ServedAnswer => ({
    ...answer, ...(told.facts === undefined ? {} : { facts: told.facts }),
    ...(told.offered ? { offered: true as const } : {}), ...(told.agentText ? { agentText: true as const } : {}),
    ...(told.rememberFailed === undefined ? {} : { rememberFailed: told.rememberFailed }),
    sources: { writes: [...told.writes].sort(), versions: [...told.versions].sort(), shown: [...told.shown].filter((version) => !told.versions.has(version)).sort(),
        types: [...told.types.keys()].sort() }, stamps: Object.fromEntries(told.types),
});

/**
 * Whether a step handled what its turn asks kept: a fact kept, refused or forgotten. One that did none of them leaves a step's before it, or
 * the remember completion after a release, to keep it.
 */
const handled = (facts: NonNullable<ServedAnswer['facts']>): boolean => facts.remembered.length > 0 || facts.notKept.length > 0 || facts.forget.length > 0;

/** The words a turn's completions kept or did not keep so far, by their marks (CompletionStep, `sameAs`): each by its place. */
export type FactsSeen = { readonly kept: Map<string, number>; readonly refused: Map<string, number> };

/**
 * The facts of a turn's completions so far with one more's, its places after theirs, each by its words' mark (`sameAs`, else its masked text):
 * a fact kept once, no longer told not kept, naming what a later writing of it replaces where it named none; a fact not kept told once; each
 * memory asked forgotten once. So that no completion's facts take another's place, and none keeps another's again.
 */
export function withFacts(before: ServedAnswer['facts'] | undefined, more: NonNullable<ServedAnswer['facts']>, seen: FactsSeen, sameAs?: readonly string[]): NonNullable<ServedAnswer['facts']> {
    const after = before === undefined ? 0 : Math.max(0, ...before.remembered.map((f) => f.place), ...before.notKept.map((f) => f.place));
    const mark = (place: number, words: string) => sameAs?.[place - 1] ?? words;
    const remembered = [...before?.remembered ?? []];
    let notKept = [...before?.notKept ?? []];
    // Against the completions before it alone: what one completion writes twice, it is told twice.
    const kept = new Map<string, number>();
    const refused = new Map<string, number>();
    for (const fact of more.remembered) {
        const key = mark(fact.place, `kept ${fact.masked}`);
        const keptAt = seen.kept.get(key);
        if (keptAt !== undefined) {
            // The same fact written again: the memory it replaces is the kept one's, where that one named none.
            const at = remembered.findIndex((f) => f.place === keptAt);
            if (at >= 0 && remembered[at]!.replaces === null && fact.replaces !== null) remembered[at] = { ...remembered[at]!, replaces: fact.replaces };
            continue;
        }
        kept.set(key, fact.place + after);
        const told = seen.refused.get(key);
        if (told !== undefined) notKept = notKept.filter((f) => f.place !== told);
        seen.refused.delete(key);
        remembered.push({ ...fact, place: fact.place + after });
    }
    for (const fact of more.notKept) {
        const key = mark(fact.place, `not kept ${fact.why} ${fact.text ?? ''} ${fact.place + after}`);
        if (seen.kept.has(key) || seen.refused.has(key) || kept.has(key)) continue;
        refused.set(key, fact.place + after);
        notKept.push({ ...fact, place: fact.place + after });
    }
    for (const [key, place] of kept) seen.kept.set(key, place);
    for (const [key, place] of refused) seen.refused.set(key, place);
    const forgotten = new Set(before?.forget ?? []);
    return { remembered, notKept, forget: [...before?.forget ?? [], ...more.forget.filter((id) => !forgotten.has(id))] };
}

/** The failure a remember completion's line names where its model wrote no answer: no JSON of its form, past its bounds, or a step of another kind. */
export const REMEMBER_UNUSABLE = 'model_unusable';

/**
 * A remember completion's failure after its turn's release, which keeps nothing and lets the turn be written: its model's refusal or stop, its
 * model or its masker unavailable, its time spent (masker/refusals.ts); never an alarm, nor a defect of the core's.
 */
function keepsNothing(refusal: MaskerRefusal | 'masker_unavailable'): boolean {
    if (refusal === 'masker_unavailable' || refusal === 'model_refused' || refusal === 'model_stopped' || refusal === 'model_unavailable' || refusal === 'model_deferred') return true;
    const kind = refusalKind(refusal).kind;
    return kind === 'unavailable' || kind === 'deadline';
}

async function answering(deps: AnswerDeps, asked: AnswerAsked, told: Told): Promise<ServedAnswer> {
    // The versions the request's reads saw, the first search's among them: an answer in clear hands on rows of those versions alone.
    const seen = new SeenVersions(told.versions);
    seen.saw(foundVersions(asked.found));
    // What its prompts are composed of, each fragment as its statement read it: the first search's rows, which every prompt shows, then the first
    // context's and each tool's reply as each is composed. Whether one so far is an agent's text, by its writer; and, of what was composed since the last
    // completion, where each is written, what a computation's result is made of and the versions its reads saw, which the answer's sources take with the
    // next, whose prompt shows it (sentOf).
    let agentShown = false;
    const composed: { readonly said: SaidIn[]; readonly made: MadeOf[]; readonly saw: Array<readonly [string, number]> } = { said: [], made: [], saw: [] };
    const composedOf = (fragments: readonly Fragment[]) => {
        if (fragments.some((fragment) => agentWrote(writerIn(fragment), asked.read.reader))) agentShown = true;
        composed.said.push(...placesIn(fragments));
    };
    const composedSaw = (versions: ReadonlyArray<readonly [string, number]>) => { composed.saw.push(...versions); };
    composedOf(foundFragments(asked.found));
    const counts: AnswerCounts = { chat: 0, vectors: 0, masker: 0, steps: 0, toolCalls: 0 };
    const rows: PromptRow[] = asked.found.map(promptRowOf);
    // The direct answer's prompt, its release's and the completion after a release, whose answers name rows by their numbers alone, show a fact
    // its thread lists by the fact's id -- a row's, what displaces it, what stands beside it, what holds now --; the agent's context, as its tools'
    // replies, by the document's.
    const factOf = (documentId: string) => asked.shownAs?.get(documentId) ?? documentId;
    const numbered: PromptRow[] = rows.map((row) => {
        const shown = asked.shownAs?.get(row.documentId);
        return { ...row, ...(shown === undefined ? {} : { shown }), displaced: row.displaced === null ? null : { ...row.displaced, by: factOf(row.displaced.by) },
            beside: row.beside.map((b) => ({ ...b, by: factOf(b.by) })), moved: row.moved.map((m) => ({ ...m, now: m.now.map((n) => ({ ...n, by: factOf(n.by) })) })) };
    });
    // The classes its prompts say their tags by (prompts.ts, oneThings), as the first search's statement read them. None where the request marks names: its
    // release shows a name in its tag's place among the words that a masked step shows too, and whoever holds both would tie the class's other tags to it.
    const classes = asked.marks > 0 ? null : new Map(asked.classes);
    const project = { id: asked.project.id, incarnation: asked.project.incarnation };
    const space = asked.read.scope.clusterIds[0]!;
    const source = new RequestSource(asked.source, asked.thread?.source);
    // Every write a completion's source sent, and those the answer's sources take of them (RequestSource, recorded): as many of the newest rows' as the
    // masker's bounds hold. And, whatever that source had room for, the version and the write of every fragment its prompt shows since the last, those of the
    // lines a computation's result it shows is made of, and the versions its reads saw of them.
    const sent = new Set<string>();
    const sentOf = (shown: ShownRows, request: ReturnType<RequestSource['request']>) => {
        for (const write of request.source.writes) sent.add(write.namespace);
        for (const ns of source.recorded(shown.rows, (row) => shown.listed(row), request.source.writes)) told.writes.add(ns);
        for (const [documentId, version, write] of composed.said.splice(0)) {
            told.shown.add(`${documentId}:${version}`);
            if (write !== null) told.writes.add(write);
        }
        for (const { versions, writes } of composed.made.splice(0)) {
            for (const [documentId, version] of versions) told.shown.add(`${documentId}:${version}`);
            for (const write of writes) told.writes.add(write);
        }
        seen.saw(composed.saw.splice(0));
    };
    // In clear, the documents of a computation's lines are held to the version read as any row's: each among those its reads saw, once a completion was shown
    // what was made of them.
    const linesSeen = (lines: ResultLedger['lines']) => seen.saw([...lines].filter(([documentId, version]) => told.shown.has(`${documentId}:${version}`)));
    // The documents the agent's first context lists, once it is read: of those an answer rests on or names, its sources take each one's version
    // and its brief's write; a name of no listed document, none.
    const listed = new Map<string, { readonly version: number; readonly briefNs: string | null }>();
    const rested = (documents: readonly string[]) => {
        const named = new Set(documents);
        for (const [documentId, d] of listed) {
            if (!named.has(documentId)) continue;
            seen.saw([[documentId, d.version]]);
            if (d.briefNs !== null) told.writes.add(d.briefNs);
        }
    };
    // The catalog's versions the first context lists, once it is read, each with its row's stamp: of those an answer rests on, its sources take
    // each one (TYPE_VERSION) and its stamp.
    const catalogListed = new Map<string, string>();
    const restedVersions = (named: readonly string[]) => {
        for (const v of named) {
            const stamp = catalogListed.get(v);
            if (stamp !== undefined) told.types.set(v, stamp);
        }
    };
    const binding: CompletionBinding = {
        workspace: asked.read.scope.projectId, space, roots: asked.roots, knownIdentities: asked.knownIdentities, vetoes: asked.vetoes,
        registryGeneration: asked.registryGeneration, profile: asked.profile, request: { continuation: asked.question.continuation, question: asked.question.masked },
    };
    // A chat turn's completions offer the remember tool and carry what its facts are sealed with; a release's, neither.
    const remembering = asked.remember === undefined ? binding : { ...binding, facts: asked.remember };
    // A completion of the request's, its source the rows `shown` so far, read once each (source.ts): one call of the masker, and the chat
    // model's requests as the masker counts them, a refusal of its model's outcome too.
    const completeOn = (shown: ShownRows, catalog: ToolCatalog | null): Complete => async (model, budgetMs) => {
        await source.read(asked.db, asked.read, shown);
        // The source's reads take their time out of the request's, never out of the step's: the masker is handed the step's budget within
        // what is left once they end, the reply's margin kept.
        const left = Math.floor(Math.min(budgetMs, asked.timeLeft() - REPLY_MARGIN_MS));
        if (left < 1) throw new MaskerRefused('deadline_passed');
        const request = source.request(remembering, shown.rows, { ...model, project, ...(asked.remember === undefined ? {} : { remember: true as const }) }, catalog);
        sentOf(shown, request);
        if (asked.remember !== undefined) told.offered = true;
        // Its prompt holds every fragment composed before it: the first context in every step, and the newest step's reply.
        if (agentShown) told.agentText = true;
        counts.masker += 1;
        let answer: CompletionAnswer;
        try {
            answer = await deps.masker.completion(request, asked.signal, asked.traceId, left);
        } catch (error) {
            if (error instanceof MaskerRefused && error.asks !== null) counts.chat += error.asks;
            throw error;
        }
        counts.chat += answer.asks;
        if (answer.step.kind === 'answer') {
            const facts = { remembered: answer.step.remembered ?? [], notKept: answer.step.notKept ?? [], forget: answer.step.forget ?? [] };
            if (handled(facts)) told.facts = withFacts(told.facts, facts, told.seen, answer.step.sameAs);
        }
        return answer;
    };
    // How many marked names the model that writes the answer was not shown, where its request marks names: the last admission's count, else
    // every one; every one too where the release could not answer, the answer then the masked one's, whose model is shown none.
    let unused: number | null = null;
    // Whether an admission held the request's one release: no step offers the answer its names are shown to after it.
    let held = false;
    // Whether the release was sent and could not answer: the direct answer is not asked again masked, the agent reading on.
    let releaseUnanswered = false;
    // The tags the direct answer's release showed its model where it came to no answer of the whole question: the place beside the answer
    // the masker puts what it found of it in, or nothing, which the core never reads (docs/architecture/formats/client.md).
    let part: readonly string[] | null = null;
    const marked = (member: AnswerMember): AnswerMember => (asked.marks === 0 ? member
        : { ...member, marksUnused: unused ?? asked.marks, ...(part === null ? {} : { part: { tags: part } }) });
    /**
     * The release at a step, `model` its prompt, within `bound`: the tags the admission ties; one statement that reads what the reply renders
     * by, the levels again, and writes the audit line; the release, sent with the reply it completes. None where no name ties, the reply is
     * masked, the levels forbid it or it could not answer: the step asks on without the names.
     */
    const releaseAt = async (shown: ShownRows, catalog: ToolCatalog | null, purpose: 'answer' | 'release', asks: ReleaseAsked, ledger: ReadLedger,
        results: Pick<ResultLedger, 'results' | 'writes' | 'documents' | 'lines'>, base: Pick<ReleasedAnswerMember, 'want' | 'reasoned' | 'steps'>, bound: number): Promise<ServedAnswer | null> => {
        if (asked.clear === undefined) return null;
        await source.read(asked.db, asked.read, shown);
        // Its thread, where its reader reads it masked alone, shown as written: no tag of it admitted, no name in it.
        const requested = ({ maskedAt, ...call }: ReleaseModel) => {
            const masked = asked.thread?.inClear === false && maskedAt !== undefined ? { keptMasked: maskedAt } : {};
            return source.request(binding, shown.rows, { purpose, ...call, ...masked, cacheBreaks: [], project }, catalog, true);
        };
        const model = asks();
        const request = requested(model);
        sentOf(shown, request);
        const left = Math.floor(asked.timeLeft() - REPLY_MARGIN_MS);
        if (left < 1) throw new MaskerRefused('deadline_passed');
        counts.masker += 1;
        const admitted = await deps.masker.releaseAdmit(request, asked.signal, asked.traceId, left);
        unused = admitted.unused;
        if (admitted.tags.length === 0) return null;
        held = true;
        linesSeen(results.lines);
        const summary = ledger.summary(shown.citable);
        // The slots its prompt shows of what the request read: the rules' examples none of them.
        const tags = slotTagsIn(model.prompt).filter((tag) => !RULES_SLOTS.has(tag));
        const returned = tags.filter((tag) => results.results.has(tag));
        const all = candidatesOf(summary, returned);
        const questionNamespace = parseTags(asked.question.masked).find((tag) => tag.kind === 'tier3');
        const again = namesAgain(asked.found, all.restsOn, shown);
        const read = await readAnswerMaterial(asked.db, asked.read, {
            ...again, documents: [...linesAgain(all, results.lines), ...again.documents], restsOn: all.restsOn,
            ...namedBy(model.prompt, questionNamespace?.kind === 'tier3' ? questionNamespace.namespace : null), written: identitiesOf(JSON.stringify([asked.found, model.prompt])),
            results: returned.map((handle) => ({ handle, writes: results.writes.get(handle) ?? [], documents: results.documents.get(handle) ?? [] })),
            versions: seen.stable,
        }, { ...asked.clear, at: (asked.now ?? Date.now)(), release: { tags: admitted.tags, destination: admitted.destination, retentionDays: admitted.retentionDays, incarnation: project.incarnation, generation: asked.registryGeneration } });
        unused = namesUnused(asked.marks, admitted, read.releaseLine === null ? null : read.releasedTags);
        if (read.releaseLine === null) return null;
        const member: ReleasedAnswerMember = { ...base, marksUnused: unused, released: { tags, ...stillReadCandidates(all, read, results.lines, shown) } };
        const handled = keptOf(returned, results);
        const answer: ServedAnswer = {
            member, counts, ...(handled.length === 0 ? {} : { handled }), ...restedOn(member.released.restsOn, shown),
            releasedFamilies: releasedFamiliesOf(read.releasedTags, read.material.names),
            rendering: {
                ...read, results: returned.flatMap((handle) => (read.handed.has(handle) ? results.results.get(handle) ?? [] : [])),
                handles: returned.flatMap((handle) => { const result = results.results.get(handle); return result === undefined ? [] : [{ handle, kind: result.kind, of: result.of }]; }),
            },
        };
        // The reply it completes, sealed before the turn's write: what a step before it remembered, as the mark the first statement read decides.
        const reply = asked.completes(toldOf(answer, told));
        const budget = Math.floor(Math.min(bound, asked.timeLeft() - REPLY_MARGIN_MS));
        if (budget < 1) throw new MaskerRefused('deadline_passed');
        counts.masker += 1;
        counts.chat += 1;
        // A chat turn's thread keeps the released answer, sealed under the Space's epoch and the answer's id; where the turn is offered the remember
        // tool, its release's model says whether the turn asks to keep anything (prompts.ts, REMEMBERS_RULE).
        const keep = asked.keep === undefined ? {} : { keep: asked.keep, ...(asked.remember === undefined ? {} : { remembers: true as const }) };
        // The names tied, what it is asked holds them in clear: nothing in it says which tag that it leaves is one of theirs.
        const untied = asks(read.releasedNames);
        const sent = await deps.masker.release({ ...(untied === model ? request : requested(untied)), release: { tags: read.releasedTags, ledger: summary, candidates: member.released, reply, ...keep } }, asked.signal, asked.traceId, budget);
        if ('answered' in sent) {
            unused = asked.marks;
            releaseUnanswered = true;
            if (purpose === 'answer') part = tags;
            return null;
        }
        // Sealed for what its reply asked: the reply key on the sealed door, the masker's edge at the edge; kept for a chat's thread where it asked.
        const kept = 'rendered' in sent ? sent.kept : undefined;
        if (('edge' in reply) !== ('sealed' in sent) || (asked.keep !== undefined) !== (kept !== undefined)) throw new MaskerUnavailable();
        rested(sent.listed ?? []);
        restedVersions(sent.versions ?? []);
        // The turn asks to keep or forget something no masked step handled before, as its release's model reads it (REMEMBERS_RULE): the masked
        // completion offered the tool does it, its direct prompt's, its facts beside the steps'.
        if ('rendered' in sent && sent.remembers === true && asked.remember !== undefined) await rememberedAfter();
        return { ...answer, released: sent, ...(kept === undefined ? {} : { kept }) };
    };
    /**
     * What a turn its release answers asks kept: the masked completion of its direct prompt offered the remember tool, beside its steps'
     * facts. Its model's refusal or stop, its time, its masker or model unavailable, or a step of it no answer (`model_unusable`) keep
     * nothing, the failure on its line, the tool said offered where its model answered; an alarm or a defect ends the turn as any step's.
     */
    async function rememberedAfter(): Promise<void> {
        const shown = new ShownRows();
        showFound(asked.found, shown);
        const prompt = directPrompt(asked.question.masked, numbered, asked.day, asked.thread?.lines ?? [], true, false, told.facts?.remembered.map((fact) => fact.masked) ?? []);
        try {
            const answer = await completeOn(shown, null)({ purpose: 'answer', ...callOf(prompt), cacheBreaks: [] },
                Math.max(1, Math.floor(Math.min(ANSWER_CALL_MS, asked.timeLeft() - REPLY_MARGIN_MS))));
            if (answer.step.kind !== 'answer') told.rememberFailed = REMEMBER_UNUSABLE;
        } catch (error) {
            const refusal = error instanceof MaskerRefused ? error.refusal : error instanceof MaskerUnavailable ? 'masker_unavailable' : null;
            if (asked.signal.aborted || refusal === null || !keepsNothing(refusal)) throw error;
            // What its steps told stands: no tool said offered only where no step before it kept, refused or forgot anything.
            if (refusal !== 'model_refused' && refusal !== 'model_stopped' && told.facts === undefined) told.offered = false;
            told.rememberFailed = refusal;
        }
    }
    // A direct answer of the memory that leaves parts of its question: in the agent's first context, and its answer kept from the start.
    let partial: { readonly direct: DirectAnswer; readonly kept: NonNullable<AgentInput<ServedAnswer>['kept']> } | null = null;
    if (asked.want === 'answer') {
        const first = new ShownRows();
        showFound(asked.found, first);
        // A request that marks names shows them at its direct answer where one ties, within the direct answer's time: answered,
        // its release ends the request; where it could not answer, the agent reads on, masked, the direct answer not asked again. The release
        // is offered no tool: a chat turn's remember tool is the masked answer's alone.
        const thread = asked.thread?.lines ?? [];
        const prompt = directPrompt(asked.question.masked, numbered, asked.day, thread, asked.remember !== undefined, false, [], false, classes);
        const releasedAtOnce = () => {
            const { givenAt: _, ...call } = directPrompt(asked.question.masked, numbered, asked.day, thread, false, asked.remember !== undefined, [], true);
            return releaseAt(first, null, 'answer', () => call, new ReadLedger(numbered),
                { results: new Map(), writes: new Map(), documents: new Map(), lines: new Map() }, { want: 'answer', reasoned: false, steps: 0 }, ANSWER_CALL_MS);
        };
        const released = asked.marks === 0 ? null : await releasedAtOnce();
        if (released !== null) return released;
        const direct = releaseUnanswered ? null : await directAnswer({
            complete: completeOn(first, null), rows: numbered, prompt,
            timeoutMs: Math.max(1, Math.floor(Math.min(ANSWER_CALL_MS, asked.timeLeft() - REPLY_MARGIN_MS))),
        });
        if (direct !== null) {
            // The direct answer rests on the first search alone, which is no whole set: never complete.
            const resting = new ReadLedger(numbered).restOf({ text: direct.text, rows: direct.restsOn });
            const member: AnswerMember = {
                want: 'answer', text: direct.text, stated: true, from: 'memory', complete: resting.complete, partialReads: resting.partialReads, reasoned: false, steps: 0,
                restsOn: direct.restsOn, handles: [],
            };
            // An answer of the whole question ends the request; one that leaves parts of it is the agent's, kept, the agent reading on for them.
            if (direct.unanswered.length === 0) return served(asked, { member: marked(member), counts }, { results: new Map(), writes: new Map(), documents: new Map(), lines: new Map() }, seen, first);
            partial = { direct, kept: { text: member.text, stated: true, from: 'memory', complete: member.complete, partialReads: member.partialReads, restsOn: member.restsOn, handles: [] } };
        }
    }
    // The catalog's versions, read where the asker may list the catalog alone (readAgentContext): another is shown each type it reads a record
    // of as its line, none of its versions, and no answer of its rests on one.
    const lists = asked.listsCatalog ?? true;
    const first = await readAgentContext(asked.db, { ...asked.read, space, lists });
    for (const d of first.documents) listed.set(d.documentId, d);
    // The first context shows a listed document's brief where it has one, and the catalog each type the reader holds a record of, by its creators:
    // the writers of both, and neither among the answer's sources but where it rests on one or names it (`rested`, `restedVersions`).
    composedOf([...first.documents.filter((d) => d.title !== null || d.kind !== null || d.documentPeriod !== null || d.stated !== null).map(({ ownerKind, ownerId, speaker }) => ({ ownerKind, ownerId, speaker })),
        ...first.types.filter((t) => t.records > 0).flatMap((t) => t.creators.flatMap((c) => creatorOf(c) ?? []))]);
    const { versions } = first;
    for (const v of versions) catalogListed.set(`${v.typeId}:${v.version}`, v.stamp);
    const entities = await summariesOf(asked.db, { ...asked.read, generation: asked.registryGeneration }, asked.question.anchors.slice(0, AGENT_ENTITIES), asked.day, composedSaw, composedOf);
    const context: FirstContext = {
        question: asked.question.masked, day: asked.day,
        documents: first.documents.map(contextDocumentOf),
        documentsTotal: first.documentsTotal, lines: first.lines,
        types: first.types.map(contextTypeOf), versions: versions.map(contextVersionOf), versionsTotal: first.versionsTotal, listsCatalog: lists,
        entities, rows, ...(partial === null ? {} : { direct: { text: partial.direct.text, rows: partial.direct.rows, unanswered: partial.direct.unanswered } }),
        ...(asked.thread === undefined ? {} : { thread: asked.thread.lines }),
        // What the masked direct answer kept: no step keeps it again (KEPT_HEAD).
        ...(told.facts === undefined || told.facts.remembered.length === 0 ? {} : { kept: told.facts.remembered.map((fact) => fact.masked) }),
    };
    const results = new Map<string, SealedResult>();
    const ledger: ResultLedger = { results, writes: new Map(), documents: new Map(), lines: new Map(), next: () => results.size + 1 };
    const masker: Pick<MaskerChannel, 'compute'> = {
        compute: (request, signal, traceId, budgetMs) => { counts.masker += 1; return deps.masker.compute(request, signal, traceId, budgetMs); },
    };
    // What the agent keeps of the request's time from a masker's computation: the answer's step and the reply's margin.
    const budgetMs = () => asked.timeLeft() - AGENT_STEP_MS - REPLY_MARGIN_MS;
    const questionNamespace = parseTags(asked.question.masked).find((tag) => tag.kind === 'tier3');
    const sealing = { currentEpoch: first.sealing.currentEpoch ?? 0, epochKeys: first.sealing.epochKeys as WireWrap[] };
    const tools = agentTools({
        onVersions: composedSaw, onShown: composedOf,
        db: asked.db, read: asked.read, ledger, signal: asked.signal, ...(asked.traceId === undefined ? {} : { traceId: asked.traceId }),
        ...(asked.lines === undefined ? {} : { lines: asked.lines }),
        day: asked.day,
        vectors: { embed: deps.embed, embeddingModel: deps.embeddingModel, project, registryGeneration: asked.registryGeneration },
        counted: { vector: () => { counts.vectors += 1; } },
        computation: {
            run: deps.computation ?? privateTool,
            deps: {
                db: asked.db, read: asked.read, day: asked.day, workspace: asked.project.id, continuation: asked.question.continuation,
                questionNamespace: questionNamespace?.kind === 'tier3' ? questionNamespace.namespace : null, sealing, masker,
                signal: asked.signal, ...(asked.traceId === undefined ? {} : { traceId: asked.traceId }), budgetMs, onShown: composedOf,
                onMadeOf: (lines) => { composed.made.push(lines); },
            },
        },
    });
    showFound(asked.found, tools.shown);
    // The documents the first context lists, each by its brief: what an answer may rest on by its address and every completion's source; and
    // every version of the catalog it lists, which an answer may rest on and no source reads (source.ts).
    for (const d of first.documents) tools.shown.list({ kind: 'brief', documentId: d.documentId });
    for (const v of versions) tools.shown.list({ kind: 'type', typeId: v.typeId, version: v.version });
    // The agent's last answer its marked names are shown in, where its step asks for it, within a step's time: a release, or none where no
    // name ties or it could not answer.
    const release: Released<ServedAnswer> = async (asks, reads, steps) => releaseAt(tools.shown, first.catalog, 'release', asks, reads, ledger,
        { want: asked.want, reasoned: true, steps }, AGENT_STEP_MS);
    // The classes of the identities a step shows: of each that the first search's statement did not ask of, by a small statement of its own at the step
    // that shows it first, for no statement before knows what a tool's reply will show.
    const sought = new Set(identitiesOf([...threadLines(asked.thread?.lines ?? []), asked.question.masked, numberedRows(rows)].join('\n')));
    const classesOf = classes === null ? {} : {
        classes: async (ids: readonly string[]): Promise<Classes> => {
            const more = asked.registryGeneration === 0 ? [] : ids.filter((id) => !sought.has(id));
            if (more.length === 0) return classes;
            for (const [id, root] of await readClasses(asked.db, { scope: asked.read.scope, generation: asked.registryGeneration }, more)) classes.set(id, root);
            for (const id of more) sought.add(id);
            return classes;
        },
    };
    const agent = await runAgent({
        complete: completeOn(tools.shown, first.catalog), context, tools, ledger, ...classesOf, signal: asked.signal, timeLeft: asked.timeLeft, values: asked.marks > 0 && !held && asked.clear !== undefined, release,
        ...(asked.remember === undefined ? {} : { remember: true }),
        ...(partial === null ? {} : { kept: partial.kept }),
    });
    counts.steps = agent.steps;
    counts.toolCalls = agent.toolCalls;
    if (agent.released !== undefined) return agent.released;
    // Of the documents the context listed, those the answer rests on or names; and the writes of the values its text writes, which it rests
    // on, wherever a completion's source sent them.
    rested(agent.listed ?? []);
    restedVersions(restingVersions(agent.restsOn));
    for (const tag of parseTags(agent.text)) if (tag.kind === 'tier3' && sent.has(tag.namespace)) told.writes.add(tag.namespace);
    if (asked.clear !== undefined) linesSeen(ledger.lines);
    return served(asked, {
        member: marked(memberOf(asked.want, agent)),
        counts,
        ...(agent.declined === undefined ? {} : { declined: agent.declined }),
    }, ledger, seen, tools.shown);
}
