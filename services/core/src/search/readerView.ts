// A reader's view of a project, what both search routes hand question.mask: the Spaces the kernel's request gate admits the reader to,
// each candidate the first statement read decided alone, and in them the parts of the vocabulary's counts the read rule gives it, the
// catalog's among them (readRule.ts, viewParts) -- never the project, nor the request's own scope. It is kept under the project, its
// incarnation and those parts, each Space with what the reader reads of it, and served at a digest of their generations as the first
// statement read them; its summary and known identities kept in this process, bounded by bytes, the least recently used out, read again
// in one statement (vocabularySummary.ts) only where that digest moved: a commit that changes one of its parts takes the sequence's next
// generation. services/core/src/search/readerView.test.ts and tools/sealed/readerView.test.ts hold it.

import { createHash } from 'node:crypto';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { vocabularyBytes } from '../../../../packages/gbtag/src/index.ts';
import {
    KEY_OPERATION_OF, decideRequestRead, keyMayDo, keyReadOperation, type MemoryReader, type SpaceReadCaller, type SpaceReadSpaceFacts, type SpaceWriteFacts,
} from '../../../../packages/kernel-authorization/src/index.ts';
import type { VocabularySummary } from '../../../../packages/masker-wire/src/index.ts';
import { viewParts, type VocabularyPart } from '../repositories/readRule.ts';
import type { CandidateSpace, ProjectReadFacts, ViewCandidates } from '../repositories/spaceReadFacts.ts';
import { readViewVocabulary, type HeldPart, type ViewIdentity } from '../repositories/vocabularySummary.ts';

/** A reader's view: its project, the key it is kept under, its parts, and the fingerprint of the generations the first statement read. */
export type ReaderView = {
    readonly projectId: string;
    /** The project, its incarnation and the view's parts without their generations, each Space with what it reads there: no other view's entry. */
    readonly key: string;
    readonly spaceIds: readonly string[];
    readonly parts: readonly VocabularyPart[];
    readonly fingerprint: string;
};

const codeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The digest of the parts a view holds and their generations, whatever their order: what a kept entry is served against. */
export function fingerprintOf(held: readonly HeldPart[]): string {
    const lines = held.map((p) => JSON.stringify([p.kind, p.spaceId, p.ownerKind, p.ownerId, p.generation])).sort(codeUnits);
    return createHash('sha256').update(lines.join('\n'), 'utf8').digest('base64url');
}

/**
 * The candidates a search admits its caller to, each decided by the request's gate alone on the project's facts its statement read: the
 * one copy of the set, which the reader's view and the Spaces' list (http/spacesRoute.ts) read.
 */
export function admittedSpaces<C extends { readonly facts: SpaceReadSpaceFacts }>(facts: ProjectReadFacts, candidates: readonly C[], caller: SpaceReadCaller,
    operation: 'search' | 'chat' | 'history' = 'search', callsNoModel = false): readonly C[] {
    const { projectId, project } = facts;
    return project === null ? [] : candidates.filter((candidate) => decideRequestRead(
        { projectId, subject: facts.subject, project, spaces: [candidate.facts] },
        { projectId, caller, spaceIds: [candidate.facts.spaceId], callsNoModel, ...(caller.kind === 'api_key' ? { operation } : {}) },
    ).admitted);
}

/**
 * Whether a caller may list the project's catalog, as listTypes' gate admits it (admittedSpaces, the search's operation): a member, or a key that may
 * search. What a chat's first context lists of the catalog, and to whom an answer resting on a version of it is shown again.
 */
export const mayListCatalog = (caller: SpaceReadCaller): boolean => caller.kind !== 'api_key' || keyMayDo(caller, KEY_OPERATION_OF.listTypes);

/**
 * The project's facts a write's first statement read, as a read's gate reads them for `caller`: the memory it names as replaced and the
 * tags it copies are read as a read's (replacedSpaces; copiedMaterial.ts, copiedOf). None where it read no live project.
 */
export function readFactsOfWrite(projectId: string, facts: SpaceWriteFacts, incarnationId: string | null, caller: SpaceReadCaller): ProjectReadFacts {
    const { project } = facts;
    return {
        projectId, subject: caller.kind === 'subject' ? caller.subject : null,
        project: project === null || incarnationId === null ? null
            : { status: project.status, incarnationId, subjectIsOwner: project.subjectIsOwner, subjectIsAdministrator: project.subjectIsAdministrator },
    };
}

/**
 * The Spaces a memory a write names as replaced is read in, by their ids: the writer's candidates the request gate admits on the project's
 * facts its first statement read, as a read's -- a key's for a search, or for a chat where it may not search --; none where it read none.
 */
export function replacedSpaces(projectId: string, facts: SpaceWriteFacts, incarnationId: string | null, candidates: readonly { readonly facts: SpaceReadSpaceFacts }[] | null,
    caller: SpaceReadCaller): readonly string[] {
    if (candidates === null) return [];
    const operation = caller.kind === 'api_key' ? keyReadOperation(caller) : 'search';
    return admittedSpaces(readFactsOfWrite(projectId, facts, incarnationId, caller), candidates, caller, operation).map((candidate) => candidate.facts.spaceId);
}

/**
 * The view of the reader whose request the gate admitted: each candidate Space decided by the request's gate alone, on the project's facts
 * the first statement read; the read rule's parts in the Spaces admitted; their generations as that statement read them.
 */
export function readerViewOf(input: {
    readonly facts: ProjectReadFacts; readonly candidates: ViewCandidates; readonly caller: SpaceReadCaller; readonly reader: MemoryReader;
    /** A key's operation its gate decides each candidate for: a search's, unless a turn's or a history's. */
    readonly operation?: 'search' | 'chat' | 'history';
    /** The request calls no model, as its gate was told. */
    readonly callsNoModel?: boolean;
}): ReaderView {
    const { facts, candidates, caller, reader } = input;
    const { projectId } = facts;
    const admitted = admittedSpaces(facts, candidates.spaces, caller, input.operation, input.callsNoModel);
    const spaceIds = admitted.map((candidate) => candidate.facts.spaceId).sort(codeUnits);
    const bySpace = new Map<string, CandidateSpace>(admitted.map((candidate) => [candidate.facts.spaceId, candidate]));
    const parts = viewParts(reader, spaceIds);
    const held = parts.flatMap((part): HeldPart[] => {
        const generation = part.kind === 'catalog' ? candidates.catalog : bySpace.get(part.spaceId)?.generations[part.kind] ?? null;
        return generation === null ? [] : [{ ...part, generation }];
    });
    const key = JSON.stringify([projectId, facts.project?.incarnationId ?? null, parts.map((p) => [p.kind, p.spaceId, p.ownerKind, p.ownerId])]);
    return { projectId, key, spaceIds, parts, fingerprint: fingerprintOf(held) };
}

/** What a view hands question.mask: its summary and its known identities. */
export type ViewVocabularyHanded = { readonly summary: VocabularySummary; readonly known: readonly ViewIdentity[] };

/** The views' summaries kept in this process: one for both search routes. */
export type ViewVocabularyCache = {
    /** The view's summary and known identities: the entry kept for the view where its fingerprint is the view's, else read and kept. */
    of(db: Executor, view: ReaderView): Promise<ViewVocabularyHanded>;
};

/**
 * The most bytes the kept entries hold, counted as the summary's and the known identities' JSON and the view's key: some nine views at
 * their bounds (VOCABULARY_MOST_ENTRIES, vocabularyKeysRoom, VOCABULARY_MOST_IDS, KNOWN_IDENTITIES_BOUND), thousands of small ones.
 * Provisional, the final benchmark's to move.
 */
export const VIEW_VOCABULARY_BYTES = 32 * 1024 * 1024;

/** What an entry holds beside its lists -- its objects, the map's slot --, counted so that the bound bounds how many entries are kept too. */
export const KEPT_ENTRY_BYTES = 512;

type Kept = { readonly fingerprint: string; readonly handed: ViewVocabularyHanded; readonly bytes: number };

/** A cache of views' summaries bounded by `bytes`, the least recently served out first; an entry past the bound alone is never kept. */
export function createViewVocabularyCache(options: { readonly bytes?: number; readonly read?: typeof readViewVocabulary } = {}): ViewVocabularyCache {
    const bound = options.bytes ?? VIEW_VOCABULARY_BYTES;
    const read = options.read ?? readViewVocabulary;
    const kept = new Map<string, Kept>();
    let total = 0;
    const forget = (key: string) => {
        const entry = kept.get(key);
        if (entry === undefined) return;
        kept.delete(key);
        total -= entry.bytes;
    };
    return Object.freeze({
        async of(db: Executor, view: ReaderView): Promise<ViewVocabularyHanded> {
            const entry = kept.get(view.key);
            if (entry !== undefined && entry.fingerprint === view.fingerprint) {
                kept.delete(view.key);
                kept.set(view.key, entry);
                return entry.handed;
            }
            const fresh = await read(db, view.projectId, view.parts);
            const handed: ViewVocabularyHanded = { summary: fresh.summary, known: fresh.known };
            const { entries, keys, ids } = handed.summary;
            const bytes = vocabularyBytes(entries.length, keys.length, ids.length) + Buffer.byteLength(JSON.stringify(handed.known)) + view.key.length
                + KEPT_ENTRY_BYTES;
            forget(view.key);
            if (bytes <= bound) {
                for (const [key] of kept) {
                    if (total + bytes <= bound) break;
                    forget(key);
                }
                kept.set(view.key, { fingerprint: fingerprintOf(fresh.parts), handed, bytes });
                total += bytes;
            }
            return handed;
        },
    });
}
