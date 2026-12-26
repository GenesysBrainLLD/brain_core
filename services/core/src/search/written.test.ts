// What a row says of its writing (written.ts), the client's form and the model's label, on facts of every kind of writer: a reader's own
// rows, a person's and an agent's, an app's namespace and an end user's, a host or none, and a record of no document, which names none;
// the class a type's creator keeps of its write, which the model reads in that writer's words; and what stands beside a row's words.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOURCES, SPEAKERS } from '../../../../packages/masker-wire/src/index.ts';
import { DOCUMENT_SOURCES, DOCUMENT_SPEAKERS } from '../schema/core-hierarchy.ts';
import { creatorClassOf, creatorForModel, writtenForModel, writtenOf, type WrittenFacts } from './written.ts';
import { modelRowOf, rowOf, withRoom, type FoundPassage } from './rows.ts';

const APP = `app_${'0'.repeat(18)}a1b2c3`;
const HOST = `${'d4e5f6'}${'7'.repeat(58)}`;
const AT = '2026-11-30T09:15:42.123456Z';
const facts = (over: Partial<WrittenFacts>): WrittenFacts => ({
    versionAt: AT, dayOrder: 2, speaker: 'person', source: 'document', host: null, ownerKind: 'subject', ownerId: 'subject-wren', version: 3, mine: false, ...over,
});
/** A record of no document: no version, no receipt, no declaration. */
const NO_DOCUMENT: Partial<WrittenFacts> = { versionAt: null, dayOrder: null, speaker: null, source: null, version: null };

// @lesson -- red with the label taken from another member than the writer's class (written.ts, writerLabel): a subject's id, an app's
// whole id or a host's whole digest in what the model reads, or a key's own words read as its agent's.
test('@lesson the model reads each row\'s day, its place in the day and its writer in one label: yours, your agent, person, person\'s agent via a host, or an agent by its app\'s last six hex digits; never a subject, an app\'s whole id, a host\'s whole digest or an instant', () => {
    const cases: ReadonlyArray<readonly [string, Partial<WrittenFacts>]> = [
        ['2026-11-30 #2 by yours', { mine: true }],
        ['2026-11-30 #2 by your agent', { mine: true, speaker: 'agent' }],
        ['2026-11-30 #2 by your agent', { mine: true, speaker: 'agent', host: HOST }],
        ['2026-11-30 #2 by yours', { mine: true, ownerKind: 'app', ownerId: APP, speaker: 'agent' }],
        ['2026-11-30 #2 by person', {}],
        ['2026-11-30 #2 by person\'s agent', { speaker: 'agent' }],
        ['2026-11-30 #2 by person\'s agent via d4e5f6', { speaker: 'agent', host: HOST }],
        ['2026-11-30 #2 by agent a1b2c3', { ownerKind: 'app', ownerId: APP, speaker: null }],
        ['2026-11-30 #2 by agent a1b2c3', { ownerKind: 'app_end_user', ownerId: `${APP}/eu_${'9'.repeat(24)}`, speaker: 'agent' }],
        ['2026-11-30 #2 by person', { ownerKind: 'app_end_user', ownerId: `${APP}/eu_${'9'.repeat(24)}`, speaker: 'person' }],
        ['day unknown by writer unknown', NO_DOCUMENT],
        ['day unknown by yours or your agent', { ...NO_DOCUMENT, mine: true }],
        ['day unknown by yours or your agent', { ...NO_DOCUMENT, mine: true, ownerKind: 'app_end_user', ownerId: `${APP}/eu_${'9'.repeat(24)}` }],
        ['day unknown by agent a1b2c3', { ...NO_DOCUMENT, ownerKind: 'app', ownerId: APP }],
    ];
    for (const [label, over] of cases) {
        const read = writtenForModel(facts(over));
        assert.equal(read, label, JSON.stringify(over));
        assert.ok(!/subject-wren|eu_|T\d\d:|app_|7{6}/u.test(read), read);
    }
});

test('a row\'s writing for a client: the instant on the reader\'s own row alone, the day on another\'s; an app\'s namespace proves its agent; the host\'s six hex digits, none where no host wrote; a record of no document says no writing', () => {
    assert.deepEqual(writtenOf(facts({ mine: true })), { writtenAt: AT, order: 2, source: 'document', speaker: 'person', mine: true, app: null, host: null, version: 3 });
    assert.deepEqual(writtenOf(facts({})).writtenAt, '2026-11-30');
    assert.deepEqual(writtenOf(facts({ speaker: 'agent', host: HOST })).host, 'd4e5f6');
    assert.deepEqual(writtenOf(facts({ ownerKind: 'app', ownerId: APP, speaker: null })), { writtenAt: '2026-11-30', order: 2, source: 'document', speaker: 'agent', mine: false, app: APP, host: null, version: 3 });
    assert.deepEqual(writtenOf(facts({ speaker: 'agent' })).host, null);
    assert.deepEqual(writtenOf(facts(NO_DOCUMENT)), { writtenAt: null, order: null, source: null, speaker: null, mine: false, app: null, host: null, version: null });
    assert.deepEqual(writtenOf(facts({ ...NO_DOCUMENT, ownerKind: 'app', ownerId: APP })), { writtenAt: null, order: null, source: null, speaker: 'agent', mine: false, app: APP, host: null, version: null },
        'an app\'s namespace proves its agent, with a document or none');
});

test('the lists a write\'s speaker and source are read by, the wire\'s and the schema\'s, are one', () => {
    assert.deepEqual([[...SPEAKERS], [...SOURCES]], [[...DOCUMENT_SPEAKERS], [...DOCUMENT_SOURCES]]);
});

// @lesson -- a type's creator kept as its namespace's id names a person to every reader of the catalog; kept in words of its own, the model
// could not tie it to that write's rows. Red with the class read of the namespace (written.ts, creatorClassOf): a subject's id kept.
test('@lesson a type\'s creator is the class its write showed -- an app by its id, person, person_agent, host_ and six hex digits --, never a subject\'s id, and the model reads it as it reads that write\'s rows\' writer', () => {
    const endUser = `${APP}/eu_${'9'.repeat(24)}`;
    const cases: ReadonlyArray<readonly [string, Partial<WrittenFacts>]> = [
        ['person', {}],
        ['person_agent', { speaker: 'agent' }],
        ['host_d4e5f6', { speaker: 'agent', host: HOST }],
        [APP, { ownerKind: 'app', ownerId: APP, speaker: 'agent' }],
        [APP, { ownerKind: 'app', ownerId: APP, speaker: 'agent', host: HOST }],
        [APP, { ownerKind: 'app_end_user', ownerId: endUser, speaker: 'agent' }],
        ['person', { ownerKind: 'app_end_user', ownerId: endUser, speaker: 'person' }],
    ];
    for (const [creator, over] of cases) {
        const written = facts(over);
        assert.equal(creatorClassOf(written), creator, JSON.stringify(over));
        assert.equal(`2026-11-30 #2 by ${creatorForModel(creator)}`, writtenForModel(written), 'the model reads the creator as that write\'s rows\' writer');
    }
});

// @lesson -- red with a row's day, what displaces it or its other days left out of either form (search/rows.ts, rowOf and modelRowOf), the
// writer that displaced it named by an id, or a bound day shown the model as one stated.
test('@lesson a row carries its day, what displaces it and the other days its writer said its words: the client\'s members, the displacing writer by its class; the model\'s labels, a day only bounded left to its writing\'s, the writer in a row writer\'s words', () => {
    const page = { projectId: 'prj', clusterId: 'space', documentId: `doc_${'1'.repeat(32)}`, ownerKind: 'subject', ownerId: 'subject-wren', spacePublication: null };
    const moved = { ...page, by: `doc_${'3'.repeat(32)}`, sourceDoc: `pdf_${'3'.repeat(16)}`, version: 1, day: '2026-11-20', record: null, ownerKind: 'app', ownerId: APP,
        speaker: 'agent', host: null, now: 'TEST The office is room 9.', nowOrdinal: 1, nowNs: null, nowEntries: null, nowClear: false, mine: false };
    const found: FoundPassage = {
        ...facts({}), ...page, version: 3, dayOrder: 2, ordinal: 2, page: 1, text: 'TEST The office is room 4.', isTable: false, score: 0.5, brief: null, documentPeriod: null,
        documentPeriodLabel: null, day: '2026-11-30', dayStated: false, textNs: null, briefNs: null,
        alsoSaid: [{ ...page, documentId: `doc_${'2'.repeat(32)}`, sourceDoc: `mem_${'2'.repeat(32)}`, ordinal: 1, version: 1, day: '2026-10-02', dayStated: true, mine: false }],
        displaced: { ...moved, links: [moved] },
        beside: [], moved: [],
    };
    const client = rowOf(found, ['documentId']);
    assert.deepEqual([client.day, client.dayIs, client.displaced, client.alsoSaid], ['2026-11-30', 'bound',
        { by: `doc_${'3'.repeat(32)}`, day: '2026-11-20', writer: APP, now: 'TEST The office is room 9.' },
        [{ documentId: `doc_${'2'.repeat(32)}`, ordinal: 1, day: '2026-10-02', dayIs: 'stated' }]]);
    const model = modelRowOf(found);
    assert.deepEqual([model.day, model.alsoSaid, model.displaced], [undefined, ['2026-10-02'],
        { by: `doc_${'3'.repeat(32)}`, day: '2026-11-20', writer: 'agent a1b2c3', now: 'TEST The office is room 9.' }]);
    assert.equal(modelRowOf({ ...found, dayStated: true }).day, '2026-11-30', 'a stated day shown');
    assert.deepEqual(modelRowOf({ ...found, alsoSaid: [{ ...found.alsoSaid[0]!, dayStated: false }] }).alsoSaid, ['received 2026-10-02'], 'a bound marked so');
    const byPerson = { ...found, displaced: { ...found.displaced!, ownerKind: 'subject', ownerId: 'subject-fern', speaker: 'person' } };
    assert.deepEqual([(rowOf(byPerson, null).displaced as { writer: string }).writer, (modelRowOf(byPerson).displaced as { writer: string }).writer], ['person', 'person'],
        'a person by her class, never her id');
});

// @lesson -- red with what stands beside a row left out of either form, or not grouped by why (search/rows.ts, besideBy in besideOf and
// modelRowOf), the state itself named by its empty field, or a writer named by an id where its class or a row writer's words go.
test('@lesson a row carries what stands beside its statement in its unit, each by why -- another value in front, a challenge, what it challenges --: the client\'s members with the writer\'s class, the model\'s with a row writer\'s words; none where nothing stands beside it', () => {
    const page = { projectId: 'prj', clusterId: 'space', documentId: `doc_${'1'.repeat(32)}`, ownerKind: 'subject', ownerId: 'subject-wren', spacePublication: null };
    const beside = (why: 'undecided' | 'challenged' | 'challenges', by: string, value: string | null, field: string) => ({ ...page, why, field, value, by, sourceDoc: null, record: 'rec-9',
        day: '2026-11-21', version: 1, ownerKind: 'app', ownerId: APP, speaker: 'agent', host: null, writing: null, pageWriting: null, clear: false, saidIn: null, mine: false });
    const found: FoundPassage = {
        ...facts({}), ...page, version: 3, dayOrder: 2, ordinal: 2, page: 1, text: 'TEST The office is room 4.', isTable: false, score: 0.5, brief: null, documentPeriod: null,
        documentPeriodLabel: null, day: '2026-11-30', dayStated: true, textNs: null, briefNs: null, alsoSaid: [], displaced: null,
        beside: [beside('undecided', `doc_${'4'.repeat(32)}`, 'room 9', 'value'), beside('challenged', `doc_${'5'.repeat(32)}`, null, ''),
            beside('challenges', `doc_${'6'.repeat(32)}`, 'open', 'status')], moved: [],
    };
    const client = rowOf(found, ['documentId']);
    assert.deepEqual([client.undecided, client.challenged, client.challenges, client.not_compared], [
        [{ field: 'value', value: 'room 9', by: `doc_${'4'.repeat(32)}`, record: ['space', 'rec-9'], day: '2026-11-21', writer: APP }],
        [{ field: '_state', value: null, by: `doc_${'5'.repeat(32)}`, record: ['space', 'rec-9'], day: '2026-11-21', writer: APP }],
        [{ field: 'status', value: 'open', by: `doc_${'6'.repeat(32)}`, record: ['space', 'rec-9'], day: '2026-11-21', writer: APP }], undefined]);
    const model = modelRowOf(found);
    assert.deepEqual((model.undecided as Array<{ writer: string }> | undefined)?.map((u) => u.writer), ['agent a1b2c3'], 'the model: a row writer\'s words');
    assert.deepEqual(['undecided', 'challenged', 'challenges'].map((why) => (model[why] as unknown[]).length), [1, 1, 1]);
    const alone = { ...found, beside: [] };
    assert.deepEqual([Object.keys(rowOf(alone, null)).filter((k) => ['undecided', 'challenged', 'challenges', 'not_compared'].includes(k)),
        Object.keys(modelRowOf(alone)).filter((k) => ['undecided', 'challenged', 'challenges', 'not_compared'].includes(k))], [[], []], 'none where nothing stands beside it');
});

// @lesson -- red with what of a row no longer holds left out of the model's row, given its client, or said in another form than its members' (search/
// rows.ts, noLongerHolds in modelRowOf): several values that hold now said as one, an end as a value, with no last day, the state itself by its empty
// field, a mistake as a thing that was, an amount as one compared with the one it took the place of, a receipt as a statement's day, the words that
// displace a row as the row's own, or a writer other than as a row's is.
test('@lesson the model\'s row says what of it no longer holds -- the fact, the field, the value given, what holds now with its document, record, day and writer and since when, or the day it ended and its last, or that it never held --, a client\'s none of it', () => {
    const page = { projectId: 'prj', clusterId: 'space', documentId: `doc_${'1'.repeat(32)}`, ownerKind: 'subject', ownerId: 'subject-wren', spacePublication: null };
    const now = (by: string, value: string, more: Partial<FoundPassage['moved'][number]['now'][number]> = {}) => ({ ...page, value, by, sourceDoc: null, version: 1, record: 'rec-9', ordinal: 1, day: '2026-11-21', bound: false,
        ownerKind: 'app', ownerId: APP, speaker: 'agent', host: null, saidIn: null, mine: false, ...more });
    const [second, third] = [`doc_${'2'.repeat(32)}`, `doc_${'3'.repeat(32)}`];
    const own = { displacing: false, fact: null, since: null, notCompared: false, never: false, ended: null, rests: [] };
    const [old, fresh] = ['[AMOUNT_0a1b2c3d4e5f6a7b_1]', '[AMOUNT_7c6b5a4d3e2f1a0b_1]'];
    const found: FoundPassage = {
        ...facts({}), ...page, version: 3, dayOrder: 2, ordinal: 2, page: 1, text: 'TEST The office is room 4.', isTable: false, score: 0.5, brief: null, documentPeriod: null,
        documentPeriodLabel: null, day: '2026-11-30', dayStated: true, textNs: null, briefNs: null, alsoSaid: [], displaced: null, beside: [],
        moved: [{ ...own, field: 'room', value: 'room 4', now: [now(second, 'room 9', { ownerKind: 'subject', ownerId: 'subject-wren', speaker: 'person', mine: true })], since: '2026-11-02' },
            { ...own, field: 'floor', value: '1', now: [now(second, '2'), now(third, '3')] }, { ...own, field: 'fee', value: 'a', now: [now(second, 'b'), now(third, 'c')], notCompared: true },
            { ...own, field: 'rent', value: old, now: [now(second, fresh, { bound: true })], since: '2026-11-21' }, { ...own, field: 'crew', value: 'two', now: [], never: true },
            { ...own, field: '', value: '', now: [], ended: '2026-12-01', displacing: true, fact: { type: 'office', key: { room: 'annex' } } }],
    };
    const held = (by: string, value: string, writer: string) => ({ value, by, record: ['space', 'rec-9'], day: '2026-11-21', writer });
    assert.deepEqual(modelRowOf(found).no_longer_holds, [
        { field: 'room', value: 'room 4', now: [{ ...held(second, 'room 9', 'yours'), since: '2026-11-02' }] },
        { field: 'floor', value: '1', now: [held(second, '2', 'agent a1b2c3'), held(third, '3', 'agent a1b2c3')], undecided: true },
        { field: 'fee', value: 'a', now: [held(second, 'b', 'agent a1b2c3'), held(third, 'c', 'agent a1b2c3')], not_compared: true },
        { field: 'rent', value: old, now: [{ ...held(second, fresh, 'agent a1b2c3'), since: '2026-11-21', day: 'received 2026-11-21' }], not_compared: true },
        { field: 'crew', value: 'two', never_held: true, ended: null },
        { of: 'displaced', fact: { type: 'office', key: { room: 'annex' } }, field: '_state', value: null, ended: '2026-12-01', last_day: '2026-11-30' }]);
    assert.deepEqual([Object.hasOwn(modelRowOf({ ...found, moved: [] }), 'no_longer_holds'), JSON.stringify(rowOf(found, null)) === JSON.stringify(rowOf({ ...found, moved: [] }, null))],
        [false, true], 'nothing of a row that holds; and of either, nothing to a client');
});

// @lesson -- red with a row left out of a reply for the values it, or a row before it, says no longer hold (search/rows.ts, withRoom), or cut with
// nothing said of those left out: a row of many lines, most of them moved, shown by no reply of the model's, or shown as if the rest held.
test('@lesson a reply shows every row it holds with the names alone of the fields whose value no longer holds; then as many of those values as fit, the first rows\' first, and the names of the rest', () => {
    const told = ['one', 'two', 'two'].map((field) => ({ field, now: `${field} `.repeat(20) }));
    const rows: Array<Record<string, unknown>> = [{ row: 1, no_longer_holds: told }, { row: 2 }, { row: 3, no_longer_holds: told.slice(0, 1) }];
    const weigh = (some: unknown) => JSON.stringify(some).length;
    const shown = (characters: number) => withRoom(rows, (some) => weigh(some) <= characters);
    const bare = [{ row: 1, no_longer_holds_more: ['one', 'two'] }, { row: 2 }, { row: 3, no_longer_holds_more: ['one'] }];
    const first = [{ row: 1, no_longer_holds: told.slice(0, 2), no_longer_holds_more: ['two'] }, ...bare.slice(1)];
    assert.deepEqual([shown(weigh(rows)), shown(weigh(first)), shown(weigh(bare)), shown(weigh(bare) - 1)], [rows, first, bare, [bare[0], bare[1], null]]);
    assert.deepEqual(withRoom([{ row: 1 }, { row: 22 }, { row: 3 }], (some) => weigh(some) <= weigh([{ row: 1 }, { row: 3 }])), [{ row: 1 }, null, { row: 3 }], 'rows that say nothing: one too long left out, not the rest with it');
});
