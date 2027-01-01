// The tools an agent calls (agent.ts), step by step: data, never an answer. The search's tools (services/core/src/search/tools.ts) under
// the request's read, the call as the masker's completion handed it masked but its name; a search, and a search of the nearest records,
// on the agent's words the completion masked as their source (rule 0), their vector, then the statement; and the computation, on the
// request's own dependencies. Every row a reply shows is kept in the order shown: what an answer may rest on, and the next completion's
// source (source.ts). A tool reaches neither the answer nor an agent (.dependency-cruiser.cjs, answer-tools-reach-no-answer).

import type { Executor } from '../../../../packages/db/src/index.ts';
import { AGENT_TOOL_NAMES, type AgentToolName } from '../../../../packages/masker-wire/src/index.ts';
import { isVector, type QuestionVector } from '../embedding/queryEmbedder.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import type { RequestLines } from '../log/coreLogger.ts';
import { MaskerRefused } from '../masker/channel.ts';
import { ANSWER_K, searchPassages } from '../repositories/passageSearch.ts';
import type { StoreRead } from '../repositories/storeReads.ts';
import { modelRowOf, movedFragments, movedFrom, movedVersions, withRoom, type FoundPassage } from '../search/rows.ts';
import { saidInOf, type Fragment } from '../search/written.ts';
import { REPLY_CHARACTERS, TOOLS, recordSearch, type ReadSet, type ToolCall, type ToolOptions } from '../search/tools.ts';
import type { PrivateDeps, ResultLedger } from './contract.ts';
import type { OnLines } from './private.ts';
import { ShownRows, keepShown, type ReadSets, type ShownRow } from './reads.ts';

/** What holds now in the place of what of a found row no longer does, each value with its record. */
const holdingNow = (row: FoundPassage) => row.moved.flatMap((m) => m.now);

/**
 * What a found row's showing rests on: each link of what displaces it, its passage and the record that closed the link before it where one
 * did, the copies of its writer's same words folded into it, the records of what stands beside its statement and those that say what of it no
 * longer holds.
 */
export const supportOfFound = (row: FoundPassage): ShownRow[] => [
    ...(row.displaced === null ? [] : row.displaced.links.flatMap((link) => [{ kind: 'passage' as const, documentId: link.by, ordinal: link.nowOrdinal },
        ...recordOf(link.record)])),
    ...row.alsoSaid.map((copy) => ({ kind: 'passage' as const, documentId: copy.documentId, ordinal: copy.ordinal })),
    ...row.beside.flatMap((b) => (b.record === null ? [] : [{ kind: 'record' as const, clusterId: b.clusterId, memoryId: b.record }])),
    ...movedFrom(row).flatMap((from) => recordOf(from.record === null ? null : [from.clusterId, from.record]))];
const recordOf = (record: readonly [string, string] | null): ShownRow[] => (record === null ? [] : [{ kind: 'record', clusterId: record[0], memoryId: record[1] }]);

/**
 * The rows a search's statement found, as an agent's search and the first search show them: each passage, with what its showing rests on --
 * its passages and records, and the documents of what stands beside its statement or says what of it no longer holds --, its document's
 * brief, the passage a displaced row shows beside it, and each that states what holds now in the place of what of the row no longer does.
 */
export function showFound(found: readonly FoundPassage[], shown: ShownRows): void {
    for (const row of found) {
        shown.add({ kind: 'passage', documentId: row.documentId, ordinal: row.ordinal }, supportOfFound(row), besideDocuments(row));
        if (row.brief !== null && row.brief !== undefined) shown.add({ kind: 'brief', documentId: row.documentId });
        if (row.displaced !== null) shown.add({ kind: 'passage', documentId: row.displaced.by, ordinal: row.displaced.nowOrdinal });
        for (const n of holdingNow(row)) shown.add({ kind: 'passage', documentId: n.by, ordinal: n.ordinal });
    }
}

/** The documents of what stands beside a found row's statement and of what says that a value of it no longer holds, each at the version read. */
export const besideDocuments = (row: FoundPassage): Array<readonly [documentId: string, version: number | null]> =>
    [...row.beside, ...movedFrom(row)].map((b) => [b.by, b.version] as const);
/** The records of what stands beside rows found, by Space and id: what a read in clear reads again for the write each value is rendered by. */
export const besideRecords = (found: readonly FoundPassage[]): Array<{ readonly spaceId: string; readonly recordId: string }> => found.flatMap((row) => row.beside
    .flatMap((b) => (b.record === null ? [] : [{ spaceId: b.clusterId, recordId: b.record }])));

/**
 * The passages rows found show or may show: each row's, the copies folded into it, and the passage of each link of what displaces it, the
 * last one a later read still admits being what it then shows.
 */
export const shownPassages = (found: readonly FoundPassage[]): Array<{ readonly documentId: string; readonly ordinal: number }> => found.flatMap((row) => [
    { documentId: row.documentId, ordinal: row.ordinal }, ...(row.displaced?.links ?? []).map((link) => ({ documentId: link.by, ordinal: link.nowOrdinal })),
    ...row.alsoSaid.map((copy) => ({ documentId: copy.documentId, ordinal: copy.ordinal }))]);

/**
 * The records rows found rest on: the one that closed each link of what displaces a row, where one did, those of what stands beside a row and
 * those that say what of it no longer holds.
 */
export const foundRecords = (found: readonly FoundPassage[]): Array<readonly [space: string, record: string]> => found.flatMap((row) => [
    ...(row.displaced?.links ?? []).flatMap((link) => (link.record === null ? [] : [link.record])),
    ...[...row.beside, ...movedFrom(row)].flatMap((b) => (b.record === null ? [] : [[b.clusterId, b.record] as const]))]);

/**
 * The versions of the documents rows found show: each row's, each link's of what displaces it, each copy's folded into a row, each document's
 * of what stands beside a row and of what says that a value of it no longer holds.
 */
export const foundVersions = (found: readonly FoundPassage[]): Array<readonly [documentId: string, version: number]> => found.flatMap((row) => [
    [row.documentId, row.version] as const, ...(row.displaced?.links ?? []).map((link) => [link.by, link.version] as const),
    ...row.alsoSaid.map((copy) => [copy.documentId, copy.version] as const),
    ...row.beside.flatMap((b) => (b.version === null ? [] : [[b.by, b.version] as const])), ...movedVersions([row])]);

/**
 * What rows found show, as the reply or the prompt that shows them tells it (search/written.ts, Fragment): each row's words, with its document's
 * brief and each copy its writer's same words folded into it, whose day the row gives; the words that displace it, with each link that leads to them,
 * whose day theirs may be; each value beside it; and each statement that says what of it no longer holds, with the record whose value that is.
 */
export const foundFragments = (found: readonly FoundPassage[]): Fragment[] => found.flatMap((row): Fragment[] => [
    saidInOf(row, row.textNs), ...(row.brief === null || row.brief === undefined ? [] : [saidInOf(row, row.briefNs)]),
    ...row.alsoSaid.map((copy) => saidInOf({ ...copy, speaker: row.speaker }, copy.write ?? null)),
    ...(row.displaced === null ? [] : row.displaced.links.map((link) => saidInOf({ ...link, documentId: link.by }, link.nowNs))),
    ...row.beside.flatMap((b) => [b.saidIn ?? b, ...(b.valueIn == null ? [] : [b.valueIn])]), ...movedFragments(row)]);

/** A refusal of a tool's, which the model reads and the step counts: never an answer. */
export type ToolRefusal = { readonly error: string };
const refusal = (error: string): ToolRefusal => ({ error });
/** What an agent's search answers: the rows that fit a reply, best first, and how many it leaves out. */
export type SearchReply = { readonly rows: ReadonlyArray<Readonly<Record<string, unknown>>>; readonly not_shown?: number };

/** What an agent's search reads its masked words with: the vectors' model, in the embedding space the passages are stored in, and the registry's generation. */
export type SearchVectors = {
    readonly embed: (masked: string, project: { readonly id: string; readonly incarnation: string }, signal: AbortSignal, lines: RequestLines | undefined) => Promise<QuestionVector>;
    readonly embeddingModel: string;
    readonly project: { readonly id: string; readonly incarnation: string };
    /** The registry's generation of the request: what its searches expand by, the one its first statement read. */
    readonly registryGeneration: number;
};

/** What the model reads where a computation's time runs out before the masker answers it. */
const NO_TIME_TO_COMPUTE = 'no time is left for a computation: answer with what you have read';

/** What the agent's tools work with: the request's read and its time, what its searches read their vectors by, and the computation. */
export type ToolDeps = {
    readonly db: Executor;
    readonly read: StoreRead;
    readonly vectors: SearchVectors;
    /** The computation's tool (services/core/src/answer/private.ts) and its dependencies, the request's. */
    readonly computation: { readonly run: (deps: PrivateDeps, ledger: ResultLedger, call: unknown, onLines?: OnLines) => Promise<unknown>; readonly deps: PrivateDeps };
    readonly ledger: ResultLedger;
    readonly signal: AbortSignal;
    readonly traceId?: string;
    /** The request's lines, which a search's vector is told to. */
    readonly lines?: RequestLines;
    /** The day the memory is read at, the request's in UTC, taken once: what every tool's read reads at, whatever the clock reads by then. */
    readonly day: string;
    /** Told of each call the tools make of the vectors' model, for the request's counts. */
    readonly counted?: { vector(): void };
    /**
     * Told of the version of each document whose passages or lines a tool's reply shows, or a statement of which says that a value it shows no longer
     * holds (search/tools.ts, ToolOptions): what an answer in clear holds its rows to, first and asked again, and a fact replaces at.
     */
    readonly onVersions?: (versions: ReadonlyArray<readonly [documentId: string, version: number]>) => void;
    /** Told of every fragment a reply shows, by where its words are written and by whom (search/tools.ts, ToolOptions), a search's rows among them. */
    readonly onShown?: ToolOptions['onShown'];
};

/** An agent's tools, one set a request: each call read whole by its tool, every row a reply shows kept (ShownRows). */
export function agentTools(deps: ToolDeps) {
    const shown = new ShownRows();

    /** The vector of the masked words, or the refusal the model reads. */
    async function vectorOf(words: string): Promise<readonly number[] | ToolRefusal> {
        if (holdsUnstorableCharacter(words)) return refusal('these words hold a character no store holds');
        deps.counted?.vector();
        const vector = await deps.vectors.embed(words, deps.vectors.project, deps.signal, deps.lines);
        return isVector(vector) ? vector : refusal('the search could not read these words');
    }

    /** A call's one key, `query`, the agent's words its completion masked as their source, every other held back there (AGENT_TOOL_MEMBERS). */
    const queryOf = (call: ToolCall, tool: string): string | ToolRefusal => (typeof call.query === 'string' && call.query.trim() !== '' ? call.query
        : refusal(`${tool} takes "query", the words to search for`));

    /** A search of the agent's words and the keys its step carries, which its statement expands as a question's. */
    async function search(call: ToolCall, nameKeys: readonly string[]): Promise<SearchReply | ToolRefusal> {
        const words = queryOf(call, 'search');
        if (typeof words !== 'string') return words;
        const vector = await vectorOf(words);
        if ('error' in vector) return vector;
        const found = await searchPassages(deps.db, { ...deps.read, question: words, vector, embeddingModel: deps.vectors.embeddingModel,
            generation: deps.vectors.registryGeneration, nameKeys, day: deps.day, forModel: true });
        // The rows that fit a reply, best first, each with the values of it that no longer hold the reply has room for (withRoom); those left out
        // counted, and never shown.
        const best = found.slice(0, ANSWER_K);
        const reply = (some: SearchReply['rows']): SearchReply => ({ rows: some, ...(some.length < best.length ? { not_shown: best.length - some.length } : {}) });
        const fitting = withRoom(best.map(modelRowOf), (some) => JSON.stringify(reply(some)).length <= REPLY_CHARACTERS);
        const rows = best.filter((_, at) => fitting[at] !== null);
        deps.onVersions?.(foundVersions(rows));
        deps.onShown?.(foundFragments(rows));
        showFound(rows, shown);
        return reply(fitting.filter((row) => row !== null));
    }

    async function nearestRecords(call: ToolCall) {
        const words = queryOf(call, 'record_search');
        if (typeof words !== 'string') return words;
        const vector = await vectorOf(words);
        if (!Array.isArray(vector)) return vector;
        return recordSearch(deps.db, classRead, { vector, embeddingModel: deps.vectors.embeddingModel }, {
            forModel: true, day: deps.day, ...(deps.onVersions === undefined ? {} : { onVersions: deps.onVersions }), ...(deps.onShown === undefined ? {} : { onShown: deps.onShown }) });
    }

    /**
     * One call of a tool, `call` as its completion handed it masked but its name, with a search's names' keys: the reply, data or a refusal,
     * the rows it showed kept, and the sets its tool handed the store, which the request's ledger keys its reads by.
     */
    // A tag a tool is asked is read as its class, at the generation the request's first statement fixed, which its searches read too.
    const classRead = { ...deps.read, generation: deps.vectors.registryGeneration };
    async function call(name: string, asked: ToolCall, nameKeys: readonly string[]): Promise<{ readonly reply: unknown } & ReadSets> {
        const sets: { set: ReadSet | null; lines: Partial<Record<string, ReadSet>> } = { set: null, lines: {} };
        const options = {
            day: deps.day, onRead: (set: ReadSet) => { sets.set = set; },
            ...(deps.onVersions === undefined ? {} : { onVersions: deps.onVersions }), ...(deps.onShown === undefined ? {} : { onShown: deps.onShown }), forModel: true as const,
        };
        let reply: unknown;
        switch (name as AgentToolName) {
            case 'records': reply = await TOOLS.records(deps.db, classRead, asked, options); break;
            case 'unit_history': reply = await TOOLS.unit_history(deps.db, classRead, asked, options); break;
            case 'entity': reply = await TOOLS.entity(deps.db, classRead, asked, options); break;
            case 'graph': reply = await TOOLS.graph(deps.db, classRead, asked, options); break;
            case 'read': reply = await TOOLS.read(deps.db, deps.read, asked, options); break;
            case 'search': return { reply: await search(asked, nameKeys), ...sets };
            case 'record_search': reply = await nearestRecords(asked); break;
            case 'private':
                // No time for the masker's compute beside the answer's step, before its reads or after them, or the time its call was handed run
                // out in the masker: the refusal the model reads, as a search's, not the request's end.
                if (Math.floor(deps.computation.deps.budgetMs()) < 1) return { reply: refusal(NO_TIME_TO_COMPUTE), ...sets };
                try {
                    reply = await deps.computation.run(deps.computation.deps, deps.ledger, asked, (place, set) => { sets.lines[place] = set; });
                } catch (error) {
                    if (!deps.signal.aborted && error instanceof MaskerRefused && error.refusal === 'deadline_passed') return { reply: refusal(NO_TIME_TO_COMPUTE), ...sets };
                    throw error;
                }
                break;
            default: return { reply: refusal(`unknown tool "${name}": the tools are ${AGENT_TOOL_NAMES.map((tool) => `"${tool}"`).join(', ')}`), ...sets };
        }
        keepShown(reply, shown);
        return { reply, ...sets };
    }

    return { call, shown };
}
