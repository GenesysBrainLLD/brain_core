// The agent's tools (tools.ts) and the source of a request's completions (source.ts), apart from the stores: the rows a reply shows, kept
// in the order first shown, each once; a completion's source within the masker's bounds in public counts alone -- the texts of the rows
// shown, the newest kept, each text once, with the request's question, the writes the kept texts name, each as stored, then those their
// derived writes name as many as fit, the wraps of those writes' Spaces alone, the call's body --, each row read once, in two statements
// at the most; an agent's search on the words its completion masked; and a computation asked with no time left for it. Every text here
// is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    BLOB_FIXED_BYTES, KEPT_CANONICAL_BYTES, MAX_DICTIONARY_PIECES, MAX_DICTIONARY_PIECE_BYTES, MAX_SOURCE_UNITS, MAX_SOURCE_WRITES, REGISTRY_VALUE_BYTES, derivedSourceCount,
    derivedSourceSize, type CompletionModelCall, type DerivedSourceWrite, type WireWrap, UNSET_PROFILE,
} from '../../../../packages/masker-wire/src/index.ts';
import { MAX_DICTIONARY_BLOB_BYTES, MAX_DICTIONARY_PIECES as ROUTE_DICTIONARY_PIECES, VALUE_BLOB_BYTES } from '../ingest/contract.ts';
import { macsOf } from '../ingest/document/derivedWrite.ts';
import { MaskerRefused } from '../masker/channel.ts';
import type { FoundSource } from '../repositories/passageSearch.ts';
import type { StoreRead } from '../repositories/storeReads.ts';
import { DICTIONARY_BLOB_MAX_BYTES, DICTIONARY_PIECES_MAX, GBC_FIXED_BYTES, GBC_VALUE_BYTES, KEPT_CANONICAL_BYTES as STORED_CANONICAL_BYTES } from '../schema/masking-registry.ts';
import type { PrivateDeps, ResultLedger } from './contract.ts';
import { ShownRows, keepShown, shownKey, type ShownRow } from './reads.ts';
import { RequestSource, SOURCE_BOUNDS, sourceWithin, type CompletionBinding, type SourceBounds, type SourceText } from './source.ts';
import { agentTools, besideDocuments, foundFragments, foundRecords, foundVersions, supportOfFound, type SearchVectors } from './tools.ts';
import type { FoundPassage } from '../search/rows.ts';
import { todayOf } from '../search/tools.ts';

const DOC = 'doc_3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b';
/** A request's masked question, its units counted with the source's. */
const QUESTION = 'What was the fee of each lot of [LOCATION_9c8d7e6f5a4b3c2d]?';
const KEYS: WireWrap[] = [{ purpose: 2, space: 'space-a', counter: 0, kid: 'kid-1', blob: 'YmxvYg' }];
const PROJECT = { id: 'prj_invented', incarnation: 'inc_invented' };
const READ: StoreRead = { reader: { kind: 'subject', subject: 'subject_wren' }, scope: { projectId: PROJECT.id, clusterIds: ['space-a'] } };
/** A write's namespace of a page's number. */
const nsOf = (i: number) => (i + 1).toString(16).padStart(16, '0');
/** A dictionary's piece at the store's least: its fixed bytes and one of content. */
const LEAST_PIECE = GBC_FIXED_BYTES + 1;
/** Pages of one text each, the first the oldest shown, each its own write and its own list of entries. */
function pages(count: number, text: (i: number) => string, entries: (i: number) => string[] = (i) => [`2entry${i}`]) {
    const rows: ShownRow[] = Array.from({ length: count }, (_, i) => ({ kind: 'passage', documentId: DOC, ordinal: i + 1 }));
    const texts = new Map<string, SourceText[]>(rows.map((row, i) => [shownKey(row), [{ text: text(i), entries: entries(i), namespaces: [nsOf(i)], clear: true }]]));
    // Each write's dictionary of `pieces` pieces of `bytes` bytes as base64url text, of `letter`: the store holds LEAST_PIECE to 18,000 bytes a piece.
    const writes = (bytes: number, pieces: number, letter = 'A') => new Map<string, DerivedSourceWrite>(rows.map((_, i) => [nsOf(i), {
        memoryId: '0'.repeat(32), namespace: nsOf(i), space: 'space-a', dictionary: Array<string>(pieces).fill(letter.repeat(Math.ceil((bytes * 4) / 3))),
    }]));
    return { rows, texts, writes };
}

/** What every completion of a request carries beside its source, its masked question `question` and its continuation. */
const bindingOf = (question: string, continuation = 'TEST.continuation.of.a-question'): CompletionBinding => ({
    workspace: PROJECT.id, space: 'space-a', roots: [], knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE, request: { continuation, question },
});
/** A step's prompt, as a completion sends it. */
const MODEL: CompletionModelCall = { purpose: 'reason', prompt: 'TEST a step of the agent\'s.', cacheBreaks: [], project: PROJECT };
/** The first search's source: its passages, each its own write. */
const firstSearch = (passages: FoundSource['passages']): FoundSource => ({
    passages, briefs: [], sourceKeys: KEYS,
    writes: passages.flatMap((p) => (p.namespace === null ? [] : [{ memoryId: '0'.repeat(32), namespace: p.namespace, space: 'space-a', dictionary: ['AAAA'] }])),
});
const ledgerOf = (): ResultLedger => ({ results: new Map(), writes: new Map(), documents: new Map(), lines: new Map(), next: () => 1 });
/** The vectors of the tools no lesson here searches with: a search would fail. */
const NO_VECTORS: SearchVectors = { embed: async () => { throw new Error('no vector is asked'); }, embeddingModel: 'TEST-embedding', project: PROJECT, registryGeneration: 0 };

test('the rows a reply shows are kept in the order first shown, each once: records, a table\'s lines, a page\'s passages, an identity\'s, a graph\'s; a refusal shows none', () => {
    const shown = new ShownRows();
    keepShown({ type: 'payment', rows: [{ id: ['space-a', 'rec-1'] }, { id: ['space-a', 'rec-2'] }] }, shown);
    keepShown({ type: 'table_line', rows: [{ document: DOC, table: 2, line: 5 }] }, shown);
    keepShown({ document: DOC, page: 3, passages: [{ passage: 7 }, { passage: 8 }] }, shown);
    keepShown({ tag: '[PERSON_1a2b3c4d5e6f7a8b]', list: 'passages', passages: [{ document: DOC, passage: 9 }] }, shown);
    keepShown({ hops: [{ shown: [{ record: ['space-b', 'rec-3'] }, { record: ['space-a', 'rec-1'] }] }] }, shown);
    keepShown({ error: 'unknown document', rows: [{ id: ['space-z', 'rec-z'] }] }, shown);
    assert.deepEqual(shown.rows, [
        { kind: 'record', clusterId: 'space-a', memoryId: 'rec-1' }, { kind: 'record', clusterId: 'space-a', memoryId: 'rec-2' },
        { kind: 'line', documentId: DOC, tableNo: 2, lineNo: 5 }, { kind: 'passage', documentId: DOC, ordinal: 7 }, { kind: 'passage', documentId: DOC, ordinal: 8 },
        { kind: 'passage', documentId: DOC, ordinal: 9 }, { kind: 'record', clusterId: 'space-b', memoryId: 'rec-3' },
    ]);
});

// @lesson -- red with a record a tool shows kept alone (reads.ts, shownWith: marksOf, a unit's row's records, an identity's record joined from
// its parts; ShownRows.of, its rows' order): an answer resting on it stands once what its marks name, or the rest of its unit's row, is gone.
test('@lesson a record a tool shows is kept with every source its marks name -- the document and record of each value or challenge beside it, the document that closed it and its record where the reply gives its Space --; a record of a unit\'s row with every other record the row names; an identity\'s record given in parts once joined; a row kept by a thread read back whatever its members\' order', () => {
    const S = 'space-a';
    const [D2, D3, D5, D6, D7, D9] = ['2', '3', '5', '6', '7', '9'].map((d) => `doc_${d.repeat(32)}`);
    const record = (id: string): ShownRow => ({ kind: 'record', clusterId: S, memoryId: id });
    const shown = new ShownRows();
    keepShown({ best: 10, returned: 1, complete: false, note: 'TEST', records: [{ id: [S, 'r1'], standing: 'earlier',
        undecided: [{ field: 'office', value: 'east hut', document: D2, record: [S, 'r2'], day: '2026-03-05' }], closed_by: { document: D3, record: 'r3', day: '2026-03-09' } }] }, shown);
    keepShown({ unit: {}, day: '2026-04-01', total: 1, returned: 1, complete: true, rows: [{ id: [S, 'r4'], standing: 'front',
        challenged: [{ field: 'status', value: null, document: D6, day: '2026-03-06' }], closed_by: { record: [S, 'r5'], document: D5, day: '2026-03-07' } }] }, shown);
    keepShown({ hops: [{ shown: [{ record: [S, 'r6'], not_compared: [{ field: 'rent', value: '[AMOUNT_aaaaaaaaaaaaaaaa_1]', document: D7, record: [S, 'r7'], day: null }] }] }] }, shown);
    keepShown({ type: 'office', rows: [{ unit: { berth: 'berth one' }, front: { office: [{ value: 'west hut', said_by: [{ id: [S, 'u1'] }] }, { value: 'east hut', said_by: [{ id: [S, 'u2'] }] }] },
        earlier: { count: 1, newest: [[S, 'u3']] } }] }, shown);
    const listed = JSON.stringify({ id: [S, 'r8'], standing: 'front', undecided: [{ field: 'office', value: 'east hut', document: D9, record: [S, 'r9'], day: null }] });
    const cut = Math.floor(listed.length / 2);
    for (const [from, text] of [[0, listed.slice(0, cut)], [cut, listed.slice(cut)]] as const) {
        keepShown({ tag: '[PERSON_1a2b3c4d5e6f7a8b]', list: 'records', total: 1, returned: 0, complete: true, records: [], part: { row: [S, 'r8'], from, characters: listed.length, text } }, shown);
    }
    const of = (id: string) => [shown.supportOf(record(id)).map((r) => (r.kind === 'record' ? r.memoryId : r.kind)), shown.documentsOf(record(id))];
    assert.deepEqual(of('r1'), [['r2'], [[D2, null], [D3, null]]], 'record_search: the value beside it and the document that closed it, whose record names no Space');
    assert.deepEqual(of('r4'), [['r5'], [[D6, null], [D5, null]]], 'a history\'s statement: the challenge beside it, and the record and document that closed it');
    assert.deepEqual(of('r6'), [['r7'], [[D7, null]]], 'a graph\'s step');
    assert.deepEqual([of('u1')[0], of('u2')[0], of('u3')[0]], [['u2', 'u3'], ['u1', 'u3'], ['u1', 'u2']], 'a unit\'s row: each record on every other it names');
    assert.deepEqual(of('r8'), [['r9'], [[D9, null]]], 'an identity\'s record given in parts, once joined');
    // As a thread keeps it: the store gives its members back in another order.
    const kept = ShownRows.of([[{ kind: 'record', memoryId: 'r1', clusterId: S } as ShownRow, [{ kind: 'record', memoryId: 'r2', clusterId: S } as ShownRow], [[D2, null]]]]);
    assert.deepEqual([kept.supportOf(record('r1')), kept.documentsOf(record('r1'))], [[record('r2')], [[D2, null]]], 'a kept row read back by its key');
});

test('@lesson a text the source sends already still brings the writes it names, each where it fits and never in a text\'s place: two shown rows of one text whose writes hold other forms carry both', () => {
    // @lesson -- red with the copy's writes left out with its text, so that a form or a class they alone hold leaves the source and the
    // completion masks a name apart from its body; or with them sent in a text's place, which takes a later text out.
    const rows: ShownRow[] = [1, 2, 3].map((ordinal) => ({ kind: 'passage', documentId: DOC, ordinal }));
    const same = 'The minutes, read again.';
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((x) => x.repeat(16)) as [string, string, string, string];
    const texts = new Map<string, SourceText[]>([
        [shownKey(rows[0]!), [{ text: 'Another page.', entries: [], namespaces: [c], clear: true }]],
        [shownKey(rows[1]!), [{ text: same, entries: [], namespaces: [b], named: [d], clear: true }]],
        [shownKey(rows[2]!), [{ text: same, entries: [], namespaces: [a], clear: true }]],
    ]);
    const write = (ns: string, k: number): DerivedSourceWrite => ({ memoryId: '0'.repeat(32), namespace: ns, space: 'space-a', dictionary: [`Form ${k}`] });
    const writes = new Map([a, b, c, d].map((ns, k) => [ns, write(ns, k)] as const));
    const all = sourceWithin(rows, texts, writes, [], '');
    assert.deepEqual([all.texts, all.writes.map((w) => w.namespace)], [[same, 'Another page.'], [a, c, b, d]], 'the copy\'s writes after the texts\'');
    const two = sourceWithin(rows, texts, writes, [], '', { ...SOURCE_BOUNDS, writes: 2 });
    assert.deepEqual([two.texts, two.writes.map((w) => w.namespace)], [[same, 'Another page.'], [a, c]], 'never in a text\'s place');
    // A kept brief's derived sources before a copy's writes: room for one more write takes the brief's.
    const e = 'e'.repeat(16);
    const briefs = new Map<string, SourceText[]>([
        [shownKey(rows[1]!), [{ text: same, entries: [], namespaces: [b], clear: true }]],
        [shownKey(rows[2]!), [{ text: same, entries: [], namespaces: [a], named: [e], clear: true }]],
    ]);
    const more = new Map([...writes, [e, write(e, 4)] as const]);
    assert.deepEqual(sourceWithin(rows, briefs, more, [], '', { ...SOURCE_BOUNDS, writes: 2 }).writes.map((w) => w.namespace), [a, e]);
});

test('@lesson a completion\'s source holds within the masker\'s bounds, the newest texts kept: each text once, the writes the kept texts name, the wraps of those writes\' Spaces', () => {
    const rows: ShownRow[] = [1, 2, 3].map((ordinal) => ({ kind: 'passage', documentId: DOC, ordinal }));
    const text = (n: number, ns: string): SourceText => ({ text: `${'w'.repeat(40)} ${n}`, entries: [`2entry${n}`], namespaces: [ns], clear: true });
    const texts = new Map<string, SourceText[]>([
        [shownKey(rows[0]!), [text(1, 'aaaaaaaaaaaaaaaa')]], [shownKey(rows[1]!), [text(2, 'bbbbbbbbbbbbbbbb')]],
        // The newest, and a copy of it a table's line would show: one text.
        [shownKey(rows[2]!), [text(3, 'bbbbbbbbbbbbbbbb'), text(3, 'bbbbbbbbbbbbbbbb')]],
    ]);
    const write = (ns: string, space: string): DerivedSourceWrite => ({ memoryId: '0'.repeat(32), namespace: ns, space, dictionary: ['A'.repeat(400)] });
    const writes = new Map([['aaaaaaaaaaaaaaaa', write('aaaaaaaaaaaaaaaa', 'space-old')], ['bbbbbbbbbbbbbbbb', write('bbbbbbbbbbbbbbbb', 'space-new')]]);
    const wrap = (space: string): WireWrap => ({ purpose: 2, space, counter: 0, kid: 'kid-1', blob: 'YmxvYg' });
    const keys = [wrap('space-old'), wrap('space-new')];
    // Room for two texts and one write: the newest two, which name the one write, and its Space's wrap.
    const within = sourceWithin(rows, texts, writes, keys, '', { ...SOURCE_BOUNDS, units: 90, writes: 1 });
    assert.deepEqual(within.texts, [`${'w'.repeat(40)} 3`, `${'w'.repeat(40)} 2`]);
    assert.deepEqual(within.macs, [['2entry3'], ['2entry2']]);
    assert.deepEqual(within.writes.map((w) => w.namespace), ['bbbbbbbbbbbbbbbb']);
    assert.deepEqual(within.keys, [wrap('space-new')]);
    // Room for all: every text once, both writes and both wraps.
    const all = sourceWithin(rows, texts, writes, keys, '');
    assert.equal(all.texts.length, 3);
    assert.deepEqual(all.writes.map((w) => w.namespace).sort(), ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb']);
    assert.equal(all.keys.length, 2);
});

// @lesson -- red with a text weighed with the writes its derived write names, kept or left out together (source.ts, sourceWithin): a record
// naming more writes than the call has room for is left out whole, its own write with it, and what the model wrote naming its body is
// masked without it.
test('@lesson a completion\'s source keeps every text whose own write fits, then the writes their derived writes name as many as fit by their count and by their bytes, the newest text\'s first, each write once; a write the reader may not read, none', () => {
    const rows: ShownRow[] = [{ kind: 'brief', documentId: DOC }, { kind: 'record', clusterId: 'space-a', memoryId: 'rec-1' }];
    const [brief, record, first, second, unread] = ['b1'.repeat(8), 'c1'.repeat(8), 'a1'.repeat(8), 'a2'.repeat(8), 'a3'.repeat(8)];
    const write = (ns: string, chars: number): DerivedSourceWrite => ({ memoryId: '0'.repeat(32), namespace: ns, space: 'space-a', dictionary: ['A'.repeat(chars)] });
    // The writes the reader may read, the pages' among them, the one the record names first a hundred times the others' bytes; not the
    // one the brief names last.
    const writes = new Map([brief, record, first, second].map((ns) => [ns, write(ns, ns === second ? 40_000 : 400)]));
    const texts = new Map<string, SourceText[]>([
        [shownKey(rows[0]!), [{ text: 'the brief', entries: [], namespaces: [brief], named: [first, unread], clear: true }]],
        [shownKey(rows[1]!), [{ text: 'the record', entries: [], namespaces: [record], named: [second, brief, first], clear: true }]],
    ]);
    const keys: WireWrap[] = [{ purpose: 2, space: 'space-a', counter: 0, kid: 'kid-1', blob: 'YmxvYg' }];
    const sent = (bounds: Partial<SourceBounds> = {}) => {
        const source = sourceWithin(rows, texts, writes, keys, '', { ...SOURCE_BOUNDS, ...bounds });
        return [source.texts, source.writes.map((w) => w.namespace)];
    };
    assert.deepEqual(sent(), [['the record', 'the brief'], [record, brief, second, first]], 'the control: both texts\' own writes, then the pages the record names');
    // Room for two writes: both texts with their own and none they name; for three, the newest text's page; for some 10,000 bytes, the
    // brief's page, the record's past them; for one, the newest text alone.
    assert.deepEqual(sent({ writes: 2 }), [['the record', 'the brief'], [record, brief]]);
    assert.deepEqual(sent({ writes: 3 }), [['the record', 'the brief'], [record, brief, second]]);
    assert.deepEqual(sent({ bodyBytes: 10_000 }), [['the record', 'the brief'], [record, brief, first]]);
    assert.deepEqual(sent({ writes: 1 }), [['the record'], [record]]);
});

// @lesson -- red with a text weighed with the writes its derived write names (source.ts, sourceWithin): of two documents shown of half the
// masker's writes each, the older's brief is left out, its own write with it, for the pages the newer's brief names.
test('@lesson a source of two documents of MAX_SOURCE_WRITES / 2 pages each, a page of each shown and each brief naming its pages, keeps every text and the older brief\'s own write, then the pages the briefs name as many as fit, the newer\'s first', () => {
    const pages = MAX_SOURCE_WRITES / 2;
    const page = (doc: string, n: number) => `${doc}${n.toString(16).padStart(15, '0')}`;
    const own = (doc: string) => `${doc}f${'0'.repeat(14)}`;
    const write = (ns: string): DerivedSourceWrite => ({ memoryId: '0'.repeat(32), namespace: ns, space: 'space-a', dictionary: ['A'.repeat(600)] });
    const writes = new Map(['a', 'b'].flatMap((doc) => [own(doc), ...Array.from({ length: pages }, (_, n) => page(doc, n + 1))]).map((ns) => [ns, write(ns)]));
    // As a search shows them: the page found of each document, then each document's brief.
    const rows: ShownRow[] = [{ kind: 'passage', documentId: 'doc_a', ordinal: 1 }, { kind: 'passage', documentId: 'doc_b', ordinal: 1 },
        { kind: 'brief', documentId: 'doc_a' }, { kind: 'brief', documentId: 'doc_b' }];
    const texts = new Map<string, SourceText[]>(['a', 'b'].flatMap((doc) => [
        [shownKey({ kind: 'passage', documentId: `doc_${doc}`, ordinal: 1 }), [{ text: `TEST page one of ${doc}`, entries: [], namespaces: [page(doc, 1)], clear: true }]],
        [shownKey({ kind: 'brief', documentId: `doc_${doc}` }), [{ text: `TEST the brief of ${doc}`, entries: [], namespaces: [own(doc)],
            named: Array.from({ length: pages }, (_, n) => page(doc, n + 1)), clear: true }]],
    ] as const));
    const source = sourceWithin(rows, texts, writes, KEYS, QUESTION);
    assert.deepEqual(source.texts, ['TEST the brief of b', 'TEST the brief of a', 'TEST page one of b', 'TEST page one of a']);
    const left = MAX_SOURCE_WRITES - 4 - (pages - 1);
    const kept = [own('b'), own('a'), page('b', 1), page('a', 1)];
    assert.deepEqual(source.writes.map((w) => w.namespace), [...kept,
        ...Array.from({ length: pages - 1 }, (_, n) => page('b', n + 2)), ...Array.from({ length: left }, (_, n) => page('a', n + 2))],
        'every text\'s own write, the newer brief\'s pages, then the older\'s as many as fit');
    // Room in the call's body for the texts, their own writes and ten writes more: the newer brief's first ten pages after its found one.
    const ten = [...kept, ...Array.from({ length: 10 }, (_, n) => page('b', n + 2))];
    const bodyBytes = derivedSourceCount({ texts: source.texts, macs: source.macs, writes: ten.map((ns) => writes.get(ns)!) }).bodyBytes;
    assert.deepEqual(sourceWithin(rows, texts, writes, KEYS, QUESTION, { ...SOURCE_BOUNDS, bodyBytes }).writes.map((w) => w.namespace), ten);
});

// @lesson -- red with a write a derived write names weighed twice, once to choose it and once to count it (source.ts, sourceWithin): each
// completion of a request serializes every such write it keeps twice, its whole dictionary, for the one count of its bytes.
test('@lesson a completion\'s source is chosen weighing each write once: the texts\' own, then those their derived writes name, a page both name and a page left out past the call\'s body among them', () => {
    const rows: ShownRow[] = [{ kind: 'brief', documentId: DOC }, { kind: 'record', clusterId: 'space-a', memoryId: 'rec-1' }];
    const [brief, record, both, wide, page] = ['b1'.repeat(8), 'c1'.repeat(8), 'a1'.repeat(8), 'a2'.repeat(8), 'a3'.repeat(8)];
    // Each write's dictionary behind a getter, read once each time the write is serialized for its bytes; the wide page's a hundred times
    // the others'.
    const weighed = new Map<string, number>();
    const write = (ns: string): DerivedSourceWrite => {
        const dictionary = ['A'.repeat(ns === wide ? 40_000 : 400)];
        return { memoryId: '0'.repeat(32), namespace: ns, space: 'space-a', get dictionary() { weighed.set(ns, (weighed.get(ns) ?? 0) + 1); return dictionary; } };
    };
    const writes = new Map([brief, record, both, wide, page].map((ns) => [ns, write(ns)]));
    const texts = new Map<string, SourceText[]>([
        [shownKey(rows[0]!), [{ text: 'the brief', entries: [], namespaces: [brief], named: [both, page], clear: true }]],
        [shownKey(rows[1]!), [{ text: 'the record', entries: [], namespaces: [record], named: [both, brief, wide], clear: true }]],
    ]);
    const chosen = (bounds: Partial<SourceBounds> = {}) => {
        weighed.clear();
        const source = sourceWithin(rows, texts, writes, KEYS, QUESTION, { ...SOURCE_BOUNDS, ...bounds });
        return [source.writes.map((w) => w.namespace), [record, brief, both, wide, page].map((ns) => weighed.get(ns) ?? 0)];
    };
    assert.deepEqual(chosen(), [[record, brief, both, wide, page], [1, 1, 1, 1, 1]], 'room for all: every write kept, each weighed once');
    // Room in the call's body for some 10,000 bytes: the wide page left out past it, weighed once as well.
    assert.deepEqual(chosen({ bodyBytes: 10_000 }), [[record, brief, both, page], [1, 1, 1, 1, 1]]);
});

// @lesson -- red with a source chosen by its writes' dictionaries weighed at the store's most (sourceWithin), whatever their shapes: a page
// of two pieces counted at MAX_DICTIONARY_PIECES, a few pages' writes are kept of the newest MAX_SOURCE_WRITES.
test('@lesson a completion\'s source is chosen by public counts alone: two maps under the same tags, each write\'s dictionary of the pieces its shape gives, keep the same texts and the same writes, the newest MAX_SOURCE_WRITES; each write weighed as it is stored', () => {
    const { rows, texts, writes } = pages(MAX_SOURCE_WRITES + 6, (i) => `The fee of [ADDRESS_${nsOf(i)}_1] stands.`);
    const one = sourceWithin(rows, texts, writes(MAX_DICTIONARY_PIECE_BYTES, 2, 'A'), KEYS, QUESTION);
    const other = sourceWithin(rows, texts, writes(MAX_DICTIONARY_PIECE_BYTES, 2, 'Z'), KEYS, QUESTION);
    const newest = Array.from({ length: MAX_SOURCE_WRITES }, (_, k) => nsOf(MAX_SOURCE_WRITES + 5 - k));
    assert.deepEqual(one.writes.map((w) => w.namespace), newest, 'the control: the newest pages\' writes, as many as the masker takes');
    assert.deepEqual(other.texts, one.texts);
    assert.deepEqual(other.writes.map((w) => w.namespace), one.writes.map((w) => w.namespace));
});

// @lesson -- red with the request's masked question left out of the units a source is packed by (sourceWithin): a source the core packed
// to the masker's units is its source_too_large, the question counted among its texts.
test('@lesson a completion\'s source counts the request\'s masked question among its units, as the masker counts it: at the bound the oldest text makes room for it', () => {
    const { rows, texts, writes } = pages(20, (i) => `${i}`.padEnd(MAX_SOURCE_UNITS / 20, '.'));
    assert.equal(sourceWithin(rows, texts, writes(LEAST_PIECE, 1), KEYS, '').texts.length, 20, 'the control: no question, every text, the units at the bound');
    const asked = sourceWithin(rows, texts, writes(LEAST_PIECE, 1), KEYS, QUESTION);
    assert.deepEqual(asked.texts, rows.slice(1).map((_, i) => `${19 - i}`.padEnd(MAX_SOURCE_UNITS / 20, '.')), 'the oldest left out');
});

// @lesson -- red with a completion's source packed without the request's masked question (source.ts, RequestSource.request): at the
// masker's units the masker, counting the question among the source's texts, refuses it, source_too_large.
test('@lesson a completion hands the masker a source within its units, the request\'s masked question among them: at the bound the oldest text left out, the masker\'s own count held', () => {
    const textOf = (ordinal: number) => `${ordinal}`.padEnd(MAX_SOURCE_UNITS / 20, '.');
    const passages = Array.from({ length: 20 }, (_, k) => ({ documentId: DOC, ordinal: k + 1, text: textOf(k + 1), namespace: nsOf(0), entries: [], clear: true }));
    const source = new RequestSource(firstSearch(passages));
    const shown = passages.map(({ ordinal }): ShownRow => ({ kind: 'passage', documentId: DOC, ordinal }));
    assert.equal(source.request(bindingOf(''), shown, MODEL, null).source.texts.length, 20, 'the control: no question, every text, the units at the bound');
    const request = source.request(bindingOf(QUESTION), shown, MODEL, null);
    assert.deepEqual(request.source.texts, Array.from({ length: 19 }, (_, k) => textOf(20 - k)), 'the newest texts, the oldest left out for the question');
    // The masker's own count, as the wire measures it: the source's texts and the request's masked question.
    assert.ok(derivedSourceSize({ texts: [...request.source.texts, request.request.question], writes: request.source.writes }).units <= MAX_SOURCE_UNITS);
    assert.deepEqual([request.request, request.model, request.catalog, request.sourceKeys], [{ continuation: 'TEST.continuation.of.a-question', question: QUESTION }, MODEL, null, KEYS]);
});

// @lesson -- red with the source of the rows shown read again at every completion, or the writes a brief's or a record's derived write names
// read in a read of their own (source.ts, RequestSource.read): a statement more for each, or what the model wrote masked without the forms
// of its sources' sources.
test('@lesson the source of the rows shown is read once a row, in two statements at the most: the texts no read read, then the writes they and their derived writes name that none read; a completion hands each write once, after every text\'s own', async () => {
    const [brief, record, page, more] = ['b1'.repeat(8), 'c1'.repeat(8), 'a1'.repeat(8), 'd1'.repeat(8)];
    const reads = { source: 0, writes: [] as string[][] };
    const statements = () => reads.source + reads.writes.length;
    const passage = (ordinal: number, namespace: string) => ({ documentId: DOC, ordinal, page: ordinal, text: `TEST page ${ordinal} of the board's minutes.`, namespace, entries: [], clear: true });
    const store: NonNullable<Parameters<RequestSource['read']>[3]> = {
        source: async (_db, read) => {
            reads.source += 1;
            return {
                passages: read.passages.map(({ ordinal }) => passage(ordinal, ordinal === 1 ? page : more)), lines: [],
                briefs: read.briefs.map((documentId) => ({ documentId, brief: { title: 'the board met' }, namespace: brief, named: [page], entries: [], clear: true })),
                records: read.records.map(({ clusterId, memoryId }) => ({ clusterId, memoryId, statement: 'the board signed', fields: {}, namespace: record, named: [page, brief], entries: [], clear: true,
                    recordMac: null, version: null })),
            };
        },
        writes: async (_db, read) => {
            reads.writes.push([...read.namespaces]);
            return { writes: read.namespaces.map((namespace) => ({ memoryId: '0'.repeat(32), namespace, space: 'space-a', dictionary: ['AAAA'] })), sourceKeys: KEYS };
        },
    };
    const source = new RequestSource(firstSearch([]));
    const shown = new ShownRows();
    shown.add({ kind: 'brief', documentId: DOC });
    shown.add({ kind: 'record', clusterId: 'space-a', memoryId: 'rec-1' });
    await source.read({} as never, READ, shown, store);
    assert.deepEqual([reads.source, reads.writes], [1, [[brief, page, record]]], 'one read of the texts, one of the writes, the named among them');
    const request = source.request(bindingOf(QUESTION), shown.rows, MODEL, null);
    assert.deepEqual(request.source.writes.map((w) => w.namespace), [record, brief, page], 'the texts\' own writes, the newest first, then the page their derived writes name');
    // Each row once: none read again; a row whose writes were read, one statement; a row naming a write none read, two.
    await source.read({} as never, READ, shown, store);
    assert.equal(statements(), 2, 'the rows read: no statement');
    shown.add({ kind: 'passage', documentId: DOC, ordinal: 1 });
    await source.read({} as never, READ, shown, store);
    assert.deepEqual([reads.source, reads.writes.length], [2, 1], 'its write read: its text alone');
    shown.add({ kind: 'passage', documentId: DOC, ordinal: 2 });
    await source.read({} as never, READ, shown, store);
    assert.deepEqual([reads.source, reads.writes], [3, [[brief, page, record], [more]]], 'a write none read: the text, then that write alone');
});

// @lesson -- red with the request's continuation counted as sent in a completion's body (source.ts, RequestSource.request): its length
// follows the question's own values, and where the body bounds the source a longer one leaves the oldest page out.
test('@lesson a completion hands the masker the same source whatever its request\'s continuation\'s length, which follows the question\'s values: the body counts one at its longest', () => {
    // Forty pages, each its own write and a list of 9,000 entries: past the body together.
    const passages = Array.from({ length: 40 }, (_, k) => ({
        documentId: DOC, ordinal: k + 1, text: `The fee of lot ${k + 1} stands.`, namespace: nsOf(k + 1), entries: Array.from({ length: 9_000 }, (_, e) => `${k + 1}:${e}:`.padEnd(100, 'e')), clear: true,
    }));
    const source = new RequestSource(firstSearch(passages));
    const shown = passages.map(({ ordinal }): ShownRow => ({ kind: 'passage', documentId: DOC, ordinal }));
    const handed = (continuation: string) => source.request(bindingOf(QUESTION, continuation), shown, MODEL, null).source.texts;
    const short = handed('TEST.continuation.of.a-short-question');
    assert.ok(short.length < 40, `the control: the body bounds the source, ${short.length} pages kept`);
    assert.deepEqual(handed(`TEST.${'c'.repeat(900_000)}.of.a-long-question`), short);
});

test('a completion\'s source holds within its call\'s body as the call sends it: its texts and their lists as JSON, each list once, each write as stored; the oldest left out past it', () => {
    // Pages each with a list of 9,000 entries of 100 characters: about 900 KB of lists and 48 KB of the write's dictionary, two pieces, a page.
    const { rows, texts, writes } = pages(40, (i) => `The fee of [ADDRESS_${nsOf(i)}_1] stands.`, (i) => Array.from({ length: 9_000 }, (_, k) => `${i}:${k}:`.padEnd(100, 'e')));
    const source = sourceWithin(rows, texts, writes(MAX_DICTIONARY_PIECE_BYTES, 2), KEYS, QUESTION);
    const sent = (kept: typeof source) => {
        const { macs, macOf } = macsOf(kept.macs);
        return derivedSourceCount({ texts: kept.texts, macs: macOf.map((at) => macs[at]!), writes: kept.writes }).bodyBytes;
    };
    assert.ok(source.texts.length < 40 && source.texts.length > 30, `${source.texts.length} pages kept`);
    assert.ok(sent(source) <= SOURCE_BOUNDS.bodyBytes, 'within the body, counted as sent');
    // The next page, the oldest left out, would carry the source past the body: none was left out but by the body's bytes.
    const next = 40 - source.texts.length - 1;
    const more = sourceWithin([rows[next]!], texts, writes(MAX_DICTIONARY_PIECE_BYTES, 2), KEYS, '');
    assert.ok(sent(source) + sent(more) > SOURCE_BOUNDS.bodyBytes);
});

test('a write\'s dictionary in the store: its CHECKs\' pieces, each past its fixed bytes and within its most, its values\' width and a kept canonical\'s, the wire\'s, the route\'s and the schema\'s measures alike', () => {
    const ddl = readFileSync(fileURLToPath(new URL('../../db/ddl.sql', import.meta.url)), 'utf8');
    const pieces = /CONSTRAINT "family_tier3_dictionaries_piece_chk" CHECK \(piece BETWEEN 1 AND piece_count AND piece_count <= (\d+)\)/u.exec(ddl);
    const bytes = /CONSTRAINT "family_tier3_dictionaries_ciphertext_chk" CHECK \(pg_catalog\.octet_length\(ciphertext\) > (\d+) AND pg_catalog\.octet_length\(ciphertext\) <= (\d+)\)/u.exec(ddl);
    const value = /CONSTRAINT "entity_values_ciphertext_chk" CHECK \(pg_catalog\.octet_length\(ciphertext\) = (\d+)\)/u.exec(ddl);
    const kept = /CONSTRAINT "entity_canonicals_sealed_chk" CHECK \(sealed IS NULL OR pg_catalog\.octet_length\(sealed\) = (\d+)\)/u.exec(ddl);
    assert.ok(pieces !== null && bytes !== null && value !== null && kept !== null, 'the four CHECKs, as the DDL writes them');
    const [count, fixed, most, width] = [Number(pieces[1]), Number(bytes[1]), Number(bytes[2]), Number(value[1])];
    assert.deepEqual([count, fixed, most, width], [MAX_DICTIONARY_PIECES, BLOB_FIXED_BYTES, MAX_DICTIONARY_PIECE_BYTES, REGISTRY_VALUE_BYTES], 'the wire\'s, which a source is counted by and the codec seals by');
    assert.deepEqual([count, most, width], [ROUTE_DICTIONARY_PIECES, MAX_DICTIONARY_BLOB_BYTES, VALUE_BLOB_BYTES], 'the route\'s, which takes what the masker sealed');
    assert.deepEqual([count, fixed, most, width], [DICTIONARY_PIECES_MAX, GBC_FIXED_BYTES, DICTIONARY_BLOB_MAX_BYTES, GBC_VALUE_BYTES], 'the schema\'s, which the DDL is written from');
    assert.equal(LEAST_PIECE, fixed + 1, 'the least piece these suites count, the CHECK\'s');
    assert.deepEqual([KEPT_CANONICAL_BYTES, STORED_CANONICAL_BYTES], [Number(kept[1]), Number(kept[1])], 'a kept canonical\'s, which no route takes: the wire\'s, which the core reads it by, and the schema\'s');
});

// @lesson -- red with an agent's search reading other words than its completion handed it, or its vector uncounted (tools.ts): what the
// masker masked is not what the vectors' model reads, or the request's line leaves a model's call out.
test('@lesson an agent\'s search reads the words its completion masked as they came: their vector, counted, and no masker asked; no words, or words no store holds, are the refusal the model reads before any vector; a search of the nearest records alike', async () => {
    const embedded: string[] = [];
    let vectors = 0;
    const tools = agentTools({
        db: {} as never, read: READ, ledger: ledgerOf(), signal: new AbortController().signal, counted: { vector: () => { vectors += 1; } }, day: todayOf({}),
        vectors: { embed: async (masked) => { embedded.push(masked); return null; }, embeddingModel: 'TEST-embedding', project: PROJECT, registryGeneration: 0 },
        computation: { run: async () => ({}), deps: { budgetMs: () => 60_000 } as PrivateDeps },
    });
    const words = 'the fees of [LOCATION_9c8d7e6f5a4b3c2d]';
    for (const name of ['search', 'record_search']) {
        assert.deepEqual(await tools.call(name, { query: words }, []), { reply: { error: 'the search could not read these words' }, set: null, lines: {} },
            `${name}: the double's vectors read none`);
        assert.deepEqual((await tools.call(name, { query: ' ' }, [])).reply, { error: `${name} takes "query", the words to search for` }, name);
        assert.deepEqual((await tools.call(name, { query: 'the fees\u0000' }, [])).reply, { error: 'these words hold a character no store holds' }, name);
    }
    assert.deepEqual([embedded, vectors], [[words, words], 2], 'the words as handed, one vector a search, none for a refusal');
});

test('@lesson a computation asked once the request\'s time holds none for it beside the answer\'s step is the refusal the model reads, as a search\'s, never the request\'s end: the computation never runs', async () => {
    const ran: unknown[] = [];
    const handle = '[RESULT_9c0d1e2f3a4b5c6d_1]';
    const tools = (left: number) => agentTools({
        db: {} as never, read: {} as never, vectors: NO_VECTORS, ledger: ledgerOf(), signal: new AbortController().signal, day: todayOf({}),
        computation: { run: async (_deps, _ledger, call) => { ran.push(call); return { result: handle }; }, deps: { budgetMs: () => left } as PrivateDeps },
    });
    const asked = { op: 'sum', values: ['[AMOUNT_1a2b3c4d5e6f7a8b_1]', '[AMOUNT_1a2b3c4d5e6f7a8b_2]'] };
    const none = { error: 'no time is left for a computation: answer with what you have read' };
    assert.deepEqual((await tools(0).call('private', asked, [])).reply, none);
    assert.deepEqual((await tools(0.9).call('private', asked, [])).reply, none, 'less than a whole millisecond is none');
    assert.equal(ran.length, 0);
    // The control: time for it, and the computation runs, its reply as it is.
    assert.deepEqual(await tools(5_000).call('private', asked, []), { reply: { result: handle }, set: null, lines: {} });
    assert.deepEqual(ran, [asked]);
});

// @lesson -- red with the computation's time run out after its reads, or in the masker's call, left to end the request (tools.ts, the
// private tool): the time kept for the answer's step goes unused, the model never reads why its computation stopped.
test('@lesson a computation whose time runs out after its reads, or in the masker\'s call it was handed, is the refusal the model reads, never the request\'s end; another refusal, or the request\'s own end, ends the request', async () => {
    const tools = (thrown: Error, signal = new AbortController().signal) => agentTools({
        db: {} as never, read: {} as never, vectors: NO_VECTORS, ledger: ledgerOf(), signal, day: todayOf({}),
        computation: { run: async () => { throw thrown; }, deps: { budgetMs: () => 5_000 } as PrivateDeps },
    });
    const asked = { op: 'sum', values: ['[AMOUNT_1a2b3c4d5e6f7a8b_1]', '[AMOUNT_1a2b3c4d5e6f7a8b_2]'] };
    const none = { error: 'no time is left for a computation: answer with what you have read' };
    assert.deepEqual(await tools(new MaskerRefused('deadline_passed')).call('private', asked, []), { reply: none, set: null, lines: {} });
    await assert.rejects(tools(new MaskerRefused('payload_invalid')).call('private', asked, []), MaskerRefused, 'another refusal ends it');
    const ended = new AbortController();
    ended.abort();
    await assert.rejects(tools(new MaskerRefused('deadline_passed'), ended.signal).call('private', asked, []), MaskerRefused, 'the request\'s own end ends it');
});

// @lesson -- red with a chat turn's conversation out of its source (source.ts, sourceWithin's `thread`; RequestSource's): a tag an earlier
// turn writes, which its prompt shows, is in no text the masker reads, and the answer copying it is written [REDACTED].
test('@lesson a chat turn\'s source holds its conversation\'s last turns first, each with its own write, the rows shown after; a release\'s, those its reader reads in clear', () => {
    const rows: ShownRow[] = [{ kind: 'passage', documentId: DOC, ordinal: 1 }];
    const [own, row] = ['1'.repeat(16), '2'.repeat(16)];
    const texts = new Map<string, SourceText[]>([[shownKey(rows[0]!), [{ text: 'A page.', entries: [], namespaces: [row], clear: true }]]]);
    const write = (ns: string): DerivedSourceWrite => ({ memoryId: '0'.repeat(32), namespace: ns, space: 'space-a', dictionary: ['Form'] });
    const thread: SourceText[] = [{ text: 'An earlier turn.', entries: ['2entry1'], namespaces: [own], clear: true }];
    const held = sourceWithin(rows, texts, new Map([[own, write(own)], [row, write(row)]]), [], '', SOURCE_BOUNDS, thread);
    assert.deepEqual([held.texts, held.writes.map((w) => w.namespace)], [['An earlier turn.', 'A page.'], [own, row]]);
    const source = new RequestSource({ passages: [], briefs: [], writes: [], sourceKeys: [] }, { texts: thread, writes: [write(own)], keys: [] });
    const binding = { workspace: 'w', space: 'space-a', roots: [], knownIdentities: [], vetoes: { pairs: [], more: false }, registryGeneration: 0, profile: UNSET_PROFILE, request: { continuation: '', question: 'Q' } } as unknown as CompletionBinding;
    const request = source.request(binding, [], { purpose: 'answer', prompt: 'P', cacheBreaks: [], project: { id: 'w', incarnation: 'i' } }, null);
    assert.deepEqual([request.source.texts, request.source.writes.map((w) => w.namespace)], [['An earlier turn.'], [own]], 'the thread\'s turn in every completion\'s source');
});

// @lesson -- red with what stands beside a row, what holds now in its place, or what says that a value of it ended, left out of the versions an answer's
// reads saw (tools.ts, foundVersions), or of what its prompt is told to show (foundFragments): the writer of each, an agent's among them, and the document,
// the version and the write its words come from, by which a deletion or a person's erasure retires the answer; or a row's own words, its document's brief,
// the copies folded into it, or the words that displace it: a value read, never counted as read; an answer outliving the word it gives.
test('@lesson an answer\'s reads hold what stands beside each row, what holds now in its place and what says that a value of it ended: the document of each at the version read, its writer among those shown and the write its words were masked in, as the row\'s own, its brief\'s, its copies\' and those of what displaces it', () => {
    const [ROW, RIVAL] = [`doc_${'1'.repeat(32)}`, `doc_${'2'.repeat(32)}`];
    const [WREN, AGENT] = [['subject', 'subject-wren', 'person'], ['app', 'app_0a1b2c3d4e5f60718293a4b5', 'agent']] as const;
    const page = { projectId: 'prj', clusterId: 'space', ownerKind: 'subject', ownerId: 'subject-wren', spacePublication: null, speaker: 'person', host: null };
    const row = { ...page, documentId: ROW, version: 2, ordinal: 1, alsoSaid: [], displaced: null, mine: true, textNs: 'a1'.repeat(8), brief: null, briefNs: null,
        beside: [{ ...page, why: 'undecided', field: 'office', value: 'east hut', by: RIVAL, sourceDoc: null, record: 'rec-9', day: '2026-03-05', version: 3,
            ownerKind: 'app', ownerId: 'app_0a1b2c3d4e5f60718293a4b5', speaker: 'agent', mine: false, saidIn: [RIVAL, 3, 'b2'.repeat(8), ...AGENT] }], moved: [] } as unknown as FoundPassage;
    // Each by where it is written, which says its writer.
    const told = (found: FoundPassage) => foundFragments([found]);
    assert.deepEqual(foundVersions([row]), [[ROW, 2], [RIVAL, 3]], 'the rival\'s document at the version read');
    assert.deepEqual(told(row), [[ROW, 2, 'a1'.repeat(8), ...WREN], [RIVAL, 3, 'b2'.repeat(8), ...AGENT]], 'where each is written, its writer among those shown');
    // The same of what holds now in the place of what of the row no longer does.
    const { beside: [rival], ...alone } = row as unknown as { readonly beside: readonly unknown[] };
    const moved = { ...alone, beside: [], moved: [{ field: 'office', value: 'west hut', now: [rival], rests: [] }] } as unknown as FoundPassage;
    assert.deepEqual([foundVersions([moved]), told(moved).slice(1)], [[[ROW, 2], [RIVAL, 3]], [[RIVAL, 3, 'b2'.repeat(8), ...AGENT]]], 'of what holds now');
    // And of what says that one ended: a record, or a memory that replaces another, of no record, whose document alone is read again.
    const ENDING = `doc_${'3'.repeat(32)}`;
    const ended = { ...alone, beside: [], moved: [{ field: 'office', value: 'west hut', now: [], rests: [{ ...page, by: ENDING, version: 1, record: 'rec-end', ordinal: 1, saidIn: [ENDING, 1, 'c3'.repeat(8), ...WREN] },
        { ...page, by: RIVAL, version: 3, record: null, ordinal: null, saidIn: [RIVAL, 3, 'd4'.repeat(8), ...AGENT] }] }] } as unknown as FoundPassage;
    assert.deepEqual([foundVersions([ended]), foundRecords([ended]), besideDocuments(ended), supportOfFound(ended)],
        [[[ROW, 2], [ENDING, 1], [RIVAL, 3]], [['space', 'rec-end']], [[ENDING, 1], [RIVAL, 3]], [{ kind: 'record', clusterId: 'space', memoryId: 'rec-end' }]], 'of what ended it');
    assert.deepEqual(told(ended).slice(1), [[ENDING, 1, 'c3'.repeat(8), ...WREN], [RIVAL, 3, 'd4'.repeat(8), ...AGENT]], 'and where each of them is written');
    // A row's document's brief, each copy its fold kept, whose day the row gives, and the words that displace it, by a link before them.
    const [COPY, LATER] = [`doc_${'4'.repeat(32)}`, `doc_${'5'.repeat(32)}`];
    const link = { ...page, by: LATER, version: 4, nowNs: 'e5'.repeat(8), nowOrdinal: 1, record: null };
    const before = { ...link, by: RIVAL, version: 3, nowNs: 'd4'.repeat(8), ownerKind: AGENT[0], ownerId: AGENT[1], speaker: AGENT[2] };
    const whole = { ...alone, beside: [], brief: { title: 'The hut' }, briefNs: 'f6'.repeat(8), alsoSaid: [{ ...page, documentId: COPY, ordinal: 1, version: 7, write: 'a7'.repeat(8) }],
        displaced: { ...link, links: [before, link] } } as unknown as FoundPassage;
    assert.deepEqual(told(whole), [[ROW, 2, 'a1'.repeat(8), ...WREN], [ROW, 2, 'f6'.repeat(8), ...WREN], [COPY, 7, 'a7'.repeat(8), ...WREN], [RIVAL, 3, 'd4'.repeat(8), ...AGENT], [LATER, 4, 'e5'.repeat(8), ...WREN]],
        'its words, its brief\'s, its copy\'s; what displaces it, each link of it');
    // The value of a challenger found wrong is another's words; and a line of what no longer holds gives a value of the row's record.
    const given = { ...alone, beside: [{ ...rival as object, valueIn: [ENDING, 1, 'c3'.repeat(8), ...WREN] }], moved: [{ field: 'office', value: 'west hut', now: [], rests: [], saidIn: [ROW, 2, 'b8'.repeat(8), ...WREN] }] } as unknown as FoundPassage;
    assert.deepEqual(told(given).slice(1), [[RIVAL, 3, 'b2'.repeat(8), ...AGENT], [ENDING, 1, 'c3'.repeat(8), ...WREN], [ROW, 2, 'b8'.repeat(8), ...WREN]], 'a value beside it, where it is given; its record, whose value a line gives');
});
