// What the masker renders a reply in clear with, composed from what the core's statements read (repositories/clearMaterial.ts): the rows'
// writings, the material their rendering opens and the levels read again; for an answer, the rows it rests on, its results and its cards,
// of what the statement after its model still reads. One copy for the edge's search (edgeSearchRoutes.ts), the sealed one (searchRoute.ts)
// and a chat's turn, a turn asked again and each answer of a history's page (turnRoute.ts, answerMemberOf): the core composes it, never
// opens it.

import type { ClearRendering } from '../../../../packages/masker-wire/src/index.ts';
import type { RestingRow } from '../answer/contract.ts';
import { ShownRows, stillReads, type RestedOn } from '../answer/reads.ts';
import type { ServedAnswer } from '../answer/serve.ts';
import { blobEpochOf } from '../ingest/contract.ts';
import { materialFor, type ClearMaterial } from '../repositories/clearMaterial.ts';
import type { AnswerRows } from '../repositories/storeReads.ts';
import type { FoundInClear } from '../repositories/passageSearch.ts';
import { besideInOrder, type FoundDisplacement, type FoundPassage } from '../search/rows.ts';

/** The writing of the passage whose words displace a row, where the clear takes it too: none where nothing displaces the row. */
const nowWriting = (row: FoundInClear) => (row.displaced !== null && row.displaced.nowClear ? { space: row.displaced.clusterId, writing: row.displaced.nowNs } : null);
/** The writes each value beside a row is rendered by, its record's and its page's, a name neither holds aside, in the order the row lists them (besideInOrder), where the clear takes its record. */
const besideWritings = (row: FoundInClear) => besideInOrder(row.beside).map((b) => (b.clear ? { space: b.clusterId, writing: b.writing, also: b.pageWriting } : null));

/**
 * What the masker renders rows in clear with: the levels the statement read again, whether or not a row came back, each row's writings in
 * the rows' order -- none for a row the clear does not take --, of the material what the clear's rows name alone, and the audit line's id.
 */
export function renderingOf(rows: readonly FoundInClear[], material: ClearMaterial): ClearRendering {
    const namespaces = new Set(rows.filter((row) => row.clear).flatMap((row) => [row.textNs, row.briefNs, nowWriting(row)?.writing ?? null,
        ...besideWritings(row).flatMap((b) => [b?.writing ?? null, b?.also ?? null])].filter((ns): ns is string => ns !== null)));
    return {
        policy: material.policy,
        rows: rows.map((row) => (row.clear ? { space: row.clusterId, text: row.textNs, brief: row.briefNs, now: nowWriting(row), beside: besideWritings(row) } : null)),
        ...materialFor(material, namespaces),
        released: material.released,
    };
}

/** Whether a read still reads a link of what displaces a row: its passage, at the version read, and the record that closed the link before it. */
const admits = (read: Pick<AnswerRows, 'passages' | 'supports'>) => (link: Pick<FoundDisplacement, 'by' | 'nowOrdinal' | 'record'>): boolean =>
    read.passages.has(`${link.by} ${link.nowOrdinal}`) && (link.record === null || read.supports.has(`${link.record[0]} ${link.record[1]}`));

/**
 * The rows an answer in clear shows: those of the first search its statement after the model still reads with every link of what displaces
 * them -- each passage at the version read, each record --, a chain cut anywhere proving nothing the row could be shown by; each with the copies
 * folded into it and what stands beside it it still reads -- a document at the version read, a record --; the others handed on not at all.
 */
export const stillRead = <T extends FoundPassage>(rows: readonly T[], read: Pick<AnswerRows, 'passages' | 'documents' | 'supports'>): T[] => rows
    .filter((row) => read.passages.has(`${row.documentId} ${row.ordinal}`) && (row.displaced?.links ?? []).every(admits(read)))
    .map((row) => ({ ...row, alsoSaid: row.alsoSaid.filter((copy) => read.passages.has(`${copy.documentId} ${copy.ordinal}`)),
        beside: row.beside.filter((b) => read.documents.has(b.by) && (b.version === null || read.documents.get(b.by) === b.version)
            && (b.record === null || read.supports.has(`${b.clusterId} ${b.record}`))) }));

/**
 * What the masker renders an answer in clear with: the levels read again; the rows it shows the reader still reads (stillRead); each row it
 * rests on, or a released answer may rest on, by its writing, none for a step, a row no longer read or one the clear does not take; the
 * results and cards the clear's rows hold; the writings and wraps read, those the results are sealed under among them; its audit line's id.
 */
export function answerRenderingOf(rows: readonly FoundPassage[], restsOn: readonly RestingRow[], read: NonNullable<ServedAnswer['rendering']>, first: string,
    rested: readonly RestedOn[] = []): ClearRendering {
    const shown = stillRead(rows, read).map((row) => {
        const found = read.passages.get(`${row.documentId} ${row.ordinal}`)!;
        const now = row.displaced === null ? undefined : read.passages.get(`${row.displaced.by} ${row.displaced.nowOrdinal}`);
        const beside = besideInOrder(row.beside).map((b) => (b.record === null ? undefined : read.beside.get(`${b.clusterId} ${b.record}`)))
            .map((b) => (b?.clear === true ? { space: b.space, writing: b.writing, also: b.pageWriting } : null));
        return found.clear ? { space: row.clusterId, text: found.text, brief: found.brief, now: now?.clear === true ? { space: now.space, writing: now.text } : null, beside } : null;
    });
    // Every writing the statement read, which read the readable ones alone; the wraps of the epochs they and the results are under.
    const material = materialFor(read.material, new Set(read.material.writings.map((w) => w.namespace)));
    const epochs = new Set(read.results.map((r) => `${first} ${blobEpochOf(Buffer.from(r.sealed, 'base64url'))}`));
    return {
        policy: read.material.policy, rows: shown, ...material,
        wraps: [...material.wraps, ...read.material.wraps.filter((w) => epochs.has(`${w.space} ${w.counter}`) && !material.wraps.includes(w))],
        released: read.material.released,
        answer: answerMemberOf(restsOn, read, rested),
    };
}

/**
 * An answer's member of its rendering, alone: each row it rests on by its writing, none for a step or a document -- its brief's writing, read
 * among the rendering's, renders it --, a row no longer read, one whose showing rested on what is no longer read (`rested`, stillReads) or one
 * the clear does not take; its results handed on, its cards, its roots. A turn asked again's rendering and a history's page's build it so.
 */
export function answerMemberOf(restsOn: readonly RestingRow[], read: Pick<NonNullable<ServedAnswer['rendering']>, 'passages' | 'lines' | 'records' | 'results' | 'cards' | 'roots'
    | 'documents' | 'supports' | 'briefs'>, rested: readonly RestedOn[] = []): NonNullable<ClearRendering['answer']> {
    const passage = (documentId: string, ordinal: number) => read.passages.get(`${documentId} ${ordinal}`);
    const still = stillReads(read, ShownRows.of(rested));
    const cited = restsOn.map((row) => {
        if (!still(row)) return null;
        if ('ordinal' in row) {
            const found = passage(row.documentId, row.ordinal);
            return found === undefined || !found.clear ? null : { space: found.space, writing: found.text };
        }
        if ('line' in row) {
            const key = read.lines.get(`${row.documentId} ${row.table} ${row.line}`);
            const found = key === undefined ? undefined : read.passages.get(key);
            return found === undefined || !found.clear ? null : { space: found.space, writing: found.text };
        }
        if ('recordId' in row) {
            const found = read.records.get(`${row.spaceId} ${row.recordId}`);
            return found === undefined || !found.clear ? null : { space: found.space, writing: found.writing };
        }
        return null;
    });
    return { cited, results: read.results, cards: read.cards, ...(read.roots === undefined ? {} : { roots: read.roots }) };
}
