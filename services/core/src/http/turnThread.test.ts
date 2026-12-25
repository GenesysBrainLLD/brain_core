// What a turn's facts are held to beside the turn itself, and what its model is shown of the reply it answers (turnRoute.ts, spokenOf and
// threadOf): her own earlier turns alone, an agent's under her session none of hers; the facts the last answer offered, never an older one's.
// And the ids its forgetting may read, those its model was shown (shownOf): every one of them read of what it was presented (presentedOf);
// what its answer proposes forgotten of them (proposedOf), within FORGET_MOST, which the turn's own bounds make.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { HistoryRow, OperationRow, ShownRow, ThreadMessageRead } from '../repositories/conversationTurns.ts';
import { CATALOG_WITHHELD, pageMessage } from './historyRoutes.ts';
import { FORGET_LEFT_OUT_STEP, FORGET_MOST } from '../../../../packages/surface/src/schemas/content.ts';
import { ANSWER_K, CHANNEL_K } from '../repositories/passageSearch.ts';
import { THREAD_CHARACTERS, presentedOf, proposedOf, replayNames, shownOf, spokenOf, threadOf, type ProposalRow, type ProposalShown } from './turnRoute.ts';

const message = (position: number, role: 'turn' | 'answer', text: string, over: Partial<ThreadMessageRead> = {}): ThreadMessageRead => ({
    position, role, familyId: `${position}`.padStart(32, '0'), text, entries: [], namespace: null, pieces: [], anchors: [], speaker: role === 'turn' ? 'person' : null,
    offers: [], kept: [], catalog: false, withheld: false, ...over,
});

test('@lesson a fact is held to her own earlier turns, an agent\'s turn under her session none of hers, and to the offers of the reply she answers alone', () => {
    const thread = [
        message(1, 'turn', 'I grow herbs.'), message(2, 'answer', 'Noted.', { offers: ['An older offer.'] }),
        message(3, 'turn', 'The agent says the shed is blue.', { speaker: 'agent' }), message(4, 'answer', 'Six plus eight is fourteen.', { offers: ['The sum is fourteen.'] }),
    ];
    assert.deepEqual(spokenOf(presentedOf(thread), 'person'), { turns: ['I grow herbs.'], offers: ['The sum is fourteen.'] });
    assert.deepEqual(spokenOf(presentedOf(thread), 'agent'), { turns: ['The agent says the shed is blue.'], offers: ['The sum is fourteen.'] }, 'an agent\'s turn is the agent\'s');
    assert.deepEqual(spokenOf(presentedOf([...thread, message(5, 'turn', 'Which shed?')]), 'person').offers, [], 'a turn of rows since: the offer answered by none');
    const { lines } = threadOf(presentedOf(thread), 'sp', null, [], true);
    assert.deepEqual(lines.map((l) => l.offers ?? null), [null, null, null, ['The sum is fourteen.']], 'the last answer\'s offers shown, an older one\'s never');
});

test('@lesson the thread its model reads holds an answer\'s offers within its characters: past them, the message is left out with them', () => {
    const long = 'w'.repeat(THREAD_CHARACTERS - 20);
    const thread = [message(1, 'turn', 'I grow herbs.'), message(2, 'answer', long, { offers: ['x'.repeat(30)] })];
    assert.deepEqual(threadOf(presentedOf(thread), 'sp', null, [], true).lines, [], 'the answer and its offers past the bound: none read');
    assert.deepEqual(spokenOf(presentedOf(thread), 'person'), { turns: [], offers: [] });
});

// @lesson -- red with a thread's turns a release's sources in clear whatever its reader reads (turnRoute.ts, threadOf's `inClear`): a
// marked name tied through a turn its reader reads masked alone, wherever else its tag stands in the release's prompt.
test('@lesson a thread\'s turns are a release\'s sources only where its reader reads its words in clear, as it says; else masked completions\' alone', () => {
    const thread = [message(1, 'turn', 'Did [PERSON_0123456789abcdef] sign?', { namespace: 'TEST-namespace' }), message(2, 'answer', 'Yes.')];
    for (const inClear of [true, false]) {
        const read = threadOf(presentedOf(thread), 'sp', null, [], inClear);
        assert.deepEqual([read.inClear, read.source.texts.map((text) => text.clear), read.lines.length], [inClear, [inClear], 2], `in clear: ${inClear}`);
    }
});

// @lesson -- red with the ids a forgetting or a replacement may read missing those its thread lists kept, its rows' documents or the documents of
// the versions its completions read, or with a version other than the newest shown, a fact's other than its one (turnRoute.ts, shownOf): a fact
// an agent's tool showed its model, or one its thread kept, answered not_found, or a memory replaced at a version its model was not shown.
test('@lesson the ids a turn\'s model was shown, each once at the version shown: the facts its thread lists kept at their one, its rows\' documents and the documents of the versions its completions read at the newest', () => {
    const fact = `8${'a'.repeat(31)}`;
    const thread = [message(1, 'turn', 'Remember the key.'), message(2, 'answer', 'Noted.', { kept: [{ id: fact, text: 'The key hangs by the door.' }] })];
    assert.deepEqual([...shownOf(presentedOf(thread), [{ documentId: 'doc_row', version: 3 }, { documentId: 'doc_row', version: 2 }, { documentId: 'doc_tool', version: 1 }],
        ['doc_tool:2', 'doc_tool:1', 'doc_row:1'])], [[fact, 1], ['doc_row', 3], ['doc_tool', 2]],
        'each of the three, its own, once: the thread\'s fact at its one version, the row\'s document and the tool\'s at the newest shown');
    assert.deepEqual([...shownOf(presentedOf([]), [], [])], [], 'none shown, none');
});

// @lesson -- red with the ids shown read of the thread whole, or of a window other than the lines' (turnRoute.ts, shownOf and threadOf over
// presentedOf): a fact on a message the window left out, which no completion's prompt held, admitted to its forgetting and its replacing.
test('@lesson the facts a turn\'s model was shown are those on the lines its completions were given, at every length of its thread to its bound', () => {
    const fact = `8${'1'.repeat(31)}`;
    const listing = message(2, 'answer', 'Noted.', { kept: [{ id: fact, text: 'The key hangs by the door.' }] });
    for (const length of [5, THREAD_CHARACTERS - 'Noted.The key hangs by the door.'.length - 1, THREAD_CHARACTERS - 'Noted.The key hangs by the door.'.length,
        THREAD_CHARACTERS - 'Noted.The key hangs by the door.'.length + 1, THREAD_CHARACTERS]) {
        const presented = presentedOf([message(1, 'turn', 'Remember the key.'), listing, message(3, 'turn', 'x'.repeat(length))]);
        const lines = threadOf(presented, 'sp', null, [], false).lines.flatMap((line) => line.kept?.map((kept) => kept.id) ?? []);
        assert.deepEqual([...shownOf(presented, [], []).keys()], lines, `at ${length}: the ids shown, those of the lines`);
        assert.equal(lines.length, length <= THREAD_CHARACTERS - 'Noted.The key hangs by the door.'.length ? 1 : 0, `at ${length}: the control, the fact on a line or past the bound`);
    }
});

// @lesson -- red with a confirmation's bound on its ids other than the turn's own bounds: the fusion's passages, its rows and their copies,
// each channel's K; what displaces each row; one fact a character of its thread's window.
test('@lesson an answer proposes, and a confirmation takes, at most the turn\'s own bounds: the fusion\'s passages, rows and their copies, each channel\'s K; what displaces each row; its thread\'s facts, each at least a character of its window', () => {
    assert.equal(FORGET_MOST, 2 * CHANNEL_K + ANSWER_K + THREAD_CHARACTERS);
});

const HERS = { ownerKind: 'subject', ownerId: 'subject-wren' };
const THEIRS = { ownerKind: 'app', ownerId: 'app_0123456789abcdef0123456789abcdef' };
const doc = (n: number) => `doc_${n.toString(16).padStart(32, '0')}`;
const factId = (n: number) => `8${n.toString(16).padStart(31, '0')}`;
/** A row as a proposal reads it: its document, words and writer, and no copy, nothing displacing it nor beside it but what is given. */
const rowOf = (documentId: string, text: string, writer: typeof HERS, over: Partial<ProposalRow> = {}): ProposalRow => ({
    documentId, text, ...writer, alsoSaid: [], displaced: null, beside: [], moved: [], ...over,
});
/** What a member's turn showed its model of `rows`, her thread listing no fact unless given. */
const shownTo = (rows: readonly ProposalRow[], over: Partial<ProposalShown> = {}): ProposalShown => ({
    facts: [], rows, factOf: new Map(), owner: { kind: 'subject', id: 'subject-wren' }, administers: false, ...over,
});

// @lesson -- red with a row's copies left out of what its answer proposes, a copy proposed by its document where its thread lists it as a fact
// or with another writer than its row's, a document beside a row named proposed not or as its row's writer's, an id proposed twice, or one
// never shown proposed (turnRoute.ts, proposedOf).
test('@lesson a turn proposes each row its model names with every copy its fold kept, by the id each was shown by, the row\'s words and writer theirs; each document beside a row named, the value it stands with, its own writer\'s; what displaces a row; the facts its thread lists; each once, an id never shown none', () => {
    const [mine, theirs, copy, listedCopy, theirCopy, displacing, moved, rival, end, listedBeside, unshown] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(doc);
    const [fact, copyFact] = [1, 2].map(factId);
    const rows = [
        rowOf(mine, 'TEST The boathouse opens at seven.', HERS, {
            alsoSaid: [{ documentId: copy }, { documentId: listedCopy }],
            beside: [{ why: 'undecided', field: 'office', value: 'east hut', by: rival, ...THEIRS }, { why: 'undecided', field: 'office', value: null, by: end, ...HERS },
                { why: 'not_compared', field: 'fee', value: '[AMOUNT_0123456789abcdef_1]', by: listedBeside, ...HERS }],
        }),
        rowOf(theirs, 'TEST The office is the east hut.', THEIRS, { alsoSaid: [{ documentId: theirCopy }], displaced: { by: displacing, now: 'TEST The office is the north hut.', ...THEIRS } }),
        // What displaces a row, a row of its own too: proposed once, as its row.
        rowOf(displacing, 'TEST The north hut is the office now.', THEIRS, { displaced: { by: moved, now: 'TEST The office moved to the shed.', ...THEIRS } }),
    ];
    const shown = shownTo(rows, { facts: [{ id: fact, text: 'TEST The fee is paid.' }, { id: copyFact, text: 'TEST The boathouse opens at seven.' }],
        factOf: new Map([[listedCopy, copyFact], [listedBeside, fact]]) });
    const proposed = (administers: boolean) => proposedOf([rival, end, theirs, displacing, moved, unshown, mine, listedBeside, mine], { ...shown, administers });
    const another = 'its_author_or_an_administrator';
    assert.deepEqual(proposed(false), {
        forget: [
            { id: fact, text: 'TEST The fee is paid.', forgetBy: 'you' },
            { id: theirs, text: 'TEST The office is the east hut.', forgetBy: another }, { id: theirCopy, text: 'TEST The office is the east hut.', forgetBy: another },
            { id: displacing, text: 'TEST The north hut is the office now.', forgetBy: another },
            { id: mine, text: 'TEST The boathouse opens at seven.', forgetBy: 'you' }, { id: copy, text: 'TEST The boathouse opens at seven.', forgetBy: 'you' },
            { id: copyFact, text: 'TEST The boathouse opens at seven.', forgetBy: 'you' },
            { id: moved, text: 'TEST The office moved to the shed.', forgetBy: another },
            { id: rival, text: 'east hut', forgetBy: another }, { id: end, text: 'office undecided', forgetBy: 'you' },
        ],
    }, 'the facts named, each row with its copies, what displaces a row, then each document beside a row in the model\'s order; each once, the listed one by its fact\'s id');
    assert.deepEqual(proposed(true).forget?.map((p) => p.forgetBy), Array.from({ length: 10 }, () => 'you'), 'every one hers where she administers the project');
    assert.deepEqual(proposedOf([unshown], shown), {}, 'an id the turn never showed: nothing proposed');
});

// @lesson -- red with a document that states what holds now in a row's place proposed not, or as the row's writer's (turnRoute.ts, proposedOf): the
// statement its asker asked forgotten, which her turn showed on a line under an older row, left standing.
test('@lesson a turn proposes a document its model names off what a row says holds now, with that value, its own writer\'s, by its fact\'s id where its thread lists it', () => {
    const [row, later, listed] = [1, 2, 3].map(doc);
    const now = (by: string, value: string, writer: typeof HERS) => ({ now: [{ by, value, ...writer }] });
    const shown = shownTo([rowOf(row, 'TEST The office is room 4, its key with Wren.', HERS, { moved: [now(later, 'room 9', THEIRS), { now: [] }, now(listed, 'Fern', HERS)] })],
        { facts: [{ id: factId(1), text: 'TEST Fern has the key.' }], factOf: new Map([[listed, factId(1)]]) });
    assert.deepEqual(proposedOf([later, listed], shown), { forget: [{ id: factId(1), text: 'TEST Fern has the key.', forgetBy: 'you' },
        { id: later, text: 'room 9', forgetBy: 'its_author_or_an_administrator' }] });
});

// @lesson -- red with the bound off by one or applied before the rows, their copies and what displaces them, or with the documents it left out
// counted wrong or said without the next step (turnRoute.ts, proposedOf).
test('@lesson past FORGET_MOST a turn proposes FORGET_MOST: its facts, rows, copies and what displaces its rows whole, the documents beside its rows named in its model\'s order to the bound, and how many it left out with the next step; at the bound all of them, nothing more said', () => {
    let next = 0;
    const facts = Array.from({ length: 1_000 }, (_, n) => ({ id: factId(n + 1), text: `TEST fact ${n}` }));
    const copies = 2 * CHANNEL_K - ANSWER_K;
    const rows = Array.from({ length: ANSWER_K }, (_, r) => rowOf(doc(++next), `TEST row ${r}`, HERS, {
        alsoSaid: Array.from({ length: copies / ANSWER_K }, () => ({ documentId: doc(++next) })), displaced: { by: doc(++next), now: `TEST now ${r}`, ...HERS },
    }));
    const room = FORGET_MOST - facts.length - 2 * CHANNEL_K - ANSWER_K;
    const beside = Array.from({ length: room + 7 }, () => ({ why: 'undecided' as const, field: 'office', value: 'TEST a hut', by: doc(++next), ...THEIRS }));
    // A document beside a row that is a fact its thread lists: proposed as that fact, never left out.
    const listed = { why: 'undecided' as const, field: 'office', value: 'TEST a shed', by: doc(++next), ...HERS };
    const shown = shownTo([{ ...rows[0]!, beside: [...beside, listed] }, ...rows.slice(1)], { facts, factOf: new Map([[listed.by, facts[0]!.id]]) });
    const bounded = [...facts.map((f) => f.id), ...rows.flatMap((r) => [r.documentId, ...r.alsoSaid.map((c) => c.documentId), r.displaced!.by])];
    // The model names the documents beside its rows first: the bound still takes the rows, their copies and what displaces them whole.
    const named = (besides: number) => [...beside.slice(0, besides).map((b) => b.by), ...rows.flatMap((r) => [r.documentId, r.displaced!.by]), ...facts.map((f) => f.id), listed.by];
    const at = proposedOf(named(room), shown);
    assert.deepEqual([at.forget?.length, at.forgetLeftOut], [FORGET_MOST, undefined], 'at the bound: all of them, nothing left out');
    for (const past of [1, 7]) {
        // The last left out named twice: counted once.
        const over = proposedOf([...named(room + past), beside[room + past - 1]!.by], shown);
        assert.deepEqual([over.forget?.length, over.forgetLeftOut], [FORGET_MOST, { count: past, nextStep: FORGET_LEFT_OUT_STEP }], `${past} past it: those counted, the next step said`);
        const ids = new Set(over.forget!.map((p) => p.id));
        assert.deepEqual(bounded.filter((id) => !ids.has(id)), [], `${past} past it: every fact, row, copy and what displaces a row kept`);
        assert.deepEqual(beside.filter((b) => ids.has(b.by)).map((b) => b.by), beside.slice(0, room).map((b) => b.by), `${past} past it: the first named beside its rows`);
    }
});

// @lesson -- red with a turn asked again naming to its second read the last link of what displaced its row alone (turnRoute.ts, replayNames's
// links and their records): a link before it, kept, never read again, its row handed on standing though that link still displaced it.
test('@lesson a turn asked again names to its second read each link of what displaced a row as its row keeps it -- its passage at its version, the record that closed the one before it --; a chain of one link, that one alone', () => {
    const [ROW, BY, LAST] = ['1', '2', '3'].map((d) => `doc_${d.repeat(32)}`);
    const kept = (displaced: ShownRow[5]): ShownRow => [ROW, 1, 1, 0.5, [], displaced, []];
    const names = (row: ShownRow) => {
        const named = replayNames({ shown: [row], versions: null, results: null, namespace: '', answer: {} } as unknown as OperationRow, null);
        return [named.shown.map((p) => `${p.documentId} ${p.ordinal}`), named.versions, named.supports];
    };
    assert.deepEqual(names(kept([LAST, 1, 2, '2041-01-03', ['space', 'r3'], [[BY, 4, 1, '2041-01-02', ['space', 'r2']]]])), [
        [`${ROW} 1`, `${BY} 1`, `${LAST} 2`], [[ROW, 1], [BY, 4], [LAST, 1]], [['space', 'r2'], ['space', 'r3']]], 'each link, its passage at its version and its record');
    assert.deepEqual(names(kept([LAST, 1, 2, '2041-01-03', null, []])), [[`${ROW} 1`, `${LAST} 2`], [[ROW, 1], [LAST, 1]], []], 'a chain of one link, no record: that one');
});

// @lesson -- red with a page's answer read alike by every reader (historyRoutes.ts, pageMessage's `lists`, unlistable): an answer resting on a version
// of the catalog, its member, its text or the facts its model offered, or a released answer among whose candidates a version stands, opened to a
// reader who may not list it.
test('@lesson a page shows an answer resting on a version of the catalog to a reader who may list it: to another, its place, the note and no member, and a released answer among whose candidates a version stands its note alone, opened or not; another answer alike to both', () => {
    const version = { typeId: `typ_${'a'.repeat(24)}`, version: 1 };
    const passage = { documentId: `doc_${'b'.repeat(32)}`, ordinal: 1 };
    const row = (over: Partial<HistoryRow>): HistoryRow => ({ position: 2, role: 'answer', speaker: null, writtenAt: '2026-12-20T00:00:00.000000Z', text: 'TEST An administrator.',
        answer: { member: { text: 'TEST An administrator.', restsOn: [version] }, memory: { offered: false } }, released: false, catalog: true, ...over });
    assert.deepEqual(pageMessage(row({}), false, true), { position: 2, role: 'answer', writtenAt: '2026-12-20T00:00:00.000000Z', text: 'TEST An administrator.',
        answer: { text: 'TEST An administrator.', restsOn: [version] }, memory: { offered: false } }, 'a reader who may list the catalog: the answer whole');
    assert.deepEqual(pageMessage(row({}), false, false), { position: 2, role: 'answer', writtenAt: '2026-12-20T00:00:00.000000Z', text: CATALOG_WITHHELD },
        'one who may not: the note, no member and no memory');
    const released = (restsOn: readonly object[]) => row({ catalog: false, released: true, text: 'TEST A released answer.', answer: { member: { released: { tags: [], restsOn, partialReads: [] } } } });
    const opened = (restsOn: readonly object[], lists: boolean) => { const page = pageMessage(released(restsOn), true, lists); return [page.text, page.answer ?? null]; };
    assert.deepEqual([opened([passage, version], false), opened([passage, version], true)],
        [['TEST A released answer.', null], ['TEST A released answer.', { released: { tags: [], restsOn: [passage, version], partialReads: [] } }]],
        'a released answer whose candidates hold a version: its note alone to one who may not list the catalog, opened to one who may');
    assert.deepEqual(opened([passage], false), opened([passage], true), 'one whose candidates hold none, alike to both');
    const plain = row({ catalog: false, answer: { member: { text: 'TEST A passage.', restsOn: [passage] } } });
    assert.deepEqual(pageMessage(plain, false, false), pageMessage(plain, false, true), 'an answer resting on no version, alike to both');
});
