// What an answer's sources take of what its completions' source sent (source.ts, RequestSource.recorded): every write a text of its thread
// or of a row shown names -- its own, its tags', its derived write's sources --, none a brief its agent's first context listed and no reply
// showed names alone, which the answer takes where it rests on its document (serve.ts). Every text here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DerivedSourceWrite } from '../../../../packages/masker-wire/src/index.ts';
import type { FoundSource } from '../repositories/passageSearch.ts';
import type { StoreRead } from '../repositories/storeReads.ts';
import { ShownRows } from './reads.ts';
import { RequestSource } from './source.ts';

const ns = (k: number) => k.toString(16).padStart(16, '0');
const write = (k: number): DerivedSourceWrite => ({ memoryId: `m${k}`, namespace: ns(k), space: 'S', dictionary: ['x'] });
const brief = (documentId: string) => ({ kind: 'brief', documentId } as const);

/** The first search's row of one document, with its brief, whose derived write names the page's. */
const FOUND: FoundSource = {
    passages: [{ documentId: 'doc_a', ordinal: 1, text: 'TEST A page.', namespace: ns(1), entries: [], clear: false }],
    briefs: [{ documentId: 'doc_a', brief: { title: 'TEST A' }, namespace: ns(2), named: [ns(1)], entries: [], clear: false }],
    writes: [write(1), write(2)], sourceKeys: [],
};
/** The briefs of two documents the first context lists, as their read gives them: one's derived write names its page's. */
const LISTED = {
    source: async () => ({ passages: [], lines: [], records: [], briefs: [
        { documentId: 'doc_b', brief: { title: 'TEST B' }, namespace: ns(3), named: [ns(4)], entries: [], clear: false },
        { documentId: 'doc_c', brief: { title: 'TEST C' }, namespace: ns(5), named: [], entries: [], clear: false },
    ] }),
    writes: async () => ({ writes: [write(3), write(4), write(5)], sourceKeys: [] }),
} as unknown as Parameters<RequestSource['read']>[3];
const READ = { reader: {}, scope: { projectId: 'p', clusterIds: ['S'] }, filters: {} } as unknown as StoreRead;

// @lesson -- red with every write a completion sent taken for its answer's sources (services/core/src/answer/serve.ts, sentOf; source.ts,
// recorded): a brief the first context listed and no reply showed, which the answer never rested on, is among them, and its document's
// deletion retires the answer.
test('@lesson an answer\'s sources take the writes its completion sent that its thread or a row shown names, none that a brief the first context alone listed names; one a reply showed later, as any row\'s', async () => {
    const source = new RequestSource(FOUND, { texts: [{ text: 'TEST A turn.', entries: [], namespaces: [ns(6)], clear: false }], writes: [write(6)], keys: [] });
    const shown = new ShownRows();
    shown.add({ kind: 'passage', documentId: 'doc_a', ordinal: 1 });
    shown.add(brief('doc_a'));
    shown.list(brief('doc_a'));
    shown.list(brief('doc_b'));
    shown.list(brief('doc_c'));
    await source.read(null as never, READ, shown, LISTED);
    const sent = [1, 2, 3, 4, 5, 6].map(write);
    const listed = (row: Parameters<ShownRows['listed']>[0]) => shown.listed(row);
    assert.deepEqual(source.recorded(shown.rows, () => false, sent), [1, 2, 3, 4, 5, 6].map(ns), 'the control: every row\'s, the listed briefs\' among them');
    assert.deepEqual(source.recorded(shown.rows, listed, sent), [1, 2, 6].map(ns), 'the found row\'s, its brief\'s and the thread\'s; no listed brief\'s');
    assert.deepEqual(source.recorded(shown.rows, listed, [write(2), write(3)]), [ns(2)], 'of the writes sent alone');
    shown.add(brief('doc_b'));
    assert.deepEqual(source.recorded(shown.rows, listed, sent), [1, 2, 3, 4, 6].map(ns), 'a listed brief a reply showed: its own write and its sources\', as any row\'s');
});

// @lesson -- red with a completion's source read under the filters its search named (source.ts, RequestSource.read): the text of a statement shown beside a
// row, whoever wrote it, and the write its amounts are of, are none of it, and an answer that writes one is sent back as of a tag nobody showed.
test('@lesson what a completion\'s model was shown is read by its reader\'s rule alone, none of the filters the request named: the texts and the writes they name', async () => {
    const source = new RequestSource(FOUND);
    const shown = new ShownRows();
    shown.add({ kind: 'passage', documentId: 'doc_b', ordinal: 1 });
    const asked: StoreRead[] = [];
    await source.read(null as never, { ...READ, filters: { writers: ['app_a'], source: 'said' } }, shown, {
        source: async (_: unknown, read: StoreRead) => { asked.push(read); return { passages: [{ documentId: 'doc_b', ordinal: 1, page: 1, text: 'TEST B page.', namespace: ns(3), entries: [], clear: false }], lines: [], records: [], briefs: [] }; },
        writes: async (_: unknown, read: StoreRead) => { asked.push(read); return { writes: [write(3)], sourceKeys: [] }; },
    } as unknown as Parameters<RequestSource['read']>[3]);
    assert.deepEqual(asked.map((read) => [read.reader, read.scope, 'filters' in read]), [[READ.reader, READ.scope, false], [READ.reader, READ.scope, false]]);
});

// @lesson -- red with a version of the catalog read as a source (source.ts, RequestSource.read): a completion whose rows unread are versions the
// first context listed asks a statement that reads nothing, and its source a text of none.
test('@lesson a version of the catalog the first context lists is no source: a completion whose unread rows are versions alone asks no read', async () => {
    const source = new RequestSource(FOUND);
    const shown = new ShownRows();
    shown.add({ kind: 'passage', documentId: 'doc_a', ordinal: 1 });
    shown.list({ kind: 'type', typeId: `typ_${'a'.repeat(24)}`, version: 1 });
    shown.list({ kind: 'type', typeId: `typ_${'b'.repeat(24)}`, version: 2 });
    const asked: string[] = [];
    const reads = { source: async () => { asked.push('source'); return { passages: [], lines: [], records: [], briefs: [] }; }, writes: async () => { asked.push('writes'); return { writes: [], sourceKeys: [] }; } } as unknown as Parameters<RequestSource['read']>[3];
    await source.read(null as never, READ, shown, reads);
    assert.deepEqual(asked, [], 'no statement');
    shown.list(brief('doc_b'));
    await source.read(null as never, READ, shown, reads);
    assert.deepEqual(asked, ['source'], 'the control: a listed brief read');
});
