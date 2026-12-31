// An agent's steps as its release's prompt holds them (releasedSteps.ts): where the marked names stand in clear, no step that says what else such a name
// is called, or which rows are its own, beside a tag of it or of its class that the prompt leaves; every other step, and what the rows say, as it was. Every
// name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentToolName } from '../../../../packages/masker-wire/src/index.ts';
import { recordsTied, stepReleased, tagsOfNames, type NamesShown, type ToolStep } from './releasedSteps.ts';

const [A, B, C] = ['a', 'b', 'c'].map((digit) => digit.repeat(16)) as [string, string, string];
/** The marked name's tag, its tag of another type, that of another writing of its class; and of somebody else. */
const [NAME, PLACE, OTHER, STRANGER] = [`[PERSON_${A}]`, `[LOCATION_${A}]`, `[PERSON_${B}]`, `[PERSON_${C}]`];
const SHOWN: NamesShown = { tags: [NAME], identities: [A, B] };
const step = (tool: AgentToolName, call: Record<string, unknown>, reply: unknown): ToolStep => ({ tool, call, reply });
/** A step held beside others, itself alone where none is named. */
const released = (one: ToolStep, ...others: readonly ToolStep[]) => stepReleased(one, SHOWN, recordsTied([one, ...others], SHOWN));
const row = (statement: string, more: Record<string, unknown> = {}) => ({ id: ['space', 'record'], statement, ...more });

test('@lesson the tags of the marked names are those of their identities and of their classes\', under any type: shown, those in whose place the name stands; left, the others', () => {
    assert.deepEqual(tagsOfNames(`${NAME} ${PLACE} ${OTHER} ${STRANGER} ${NAME} [AMOUNT_${A}_1] [CARD_*1234]`, SHOWN), { shown: [NAME], left: [PLACE, OTHER] });
    assert.deepEqual(tagsOfNames('no tag', SHOWN), { shown: [], left: [] });
});

// @lesson -- red with a summary of a marked name handed whole (stepReleased, notTied): it says which other tags are its writings, and in which documents they
// stand; red with its roles, or a word written as one with it, taken away; or with a summary asked by a tag that is left, which tells the same of that one.
test('@lesson the summary of a name shown keeps what it says of it, but its other tags and where they stand; asked by a tag of it that is left, nothing', () => {
    const reply = { tag: NAME, found: true, places: [{ document: 'doc_1', passages: 1, records: 0 }], places_total: 1, roles: [{ role: 'chair', records: 2 }], roles_total: 1,
        written_as_one_with: [{ word: 'CH' }, { tag: OTHER, passages: 1, records: 0 }], written_as_one_with_total: 9, likely_same_entity: [{ tag: PLACE, shares: 'surname' }, { tag: STRANGER, shares: 'surname' }],
        shares_one_word: [{ tag: STRANGER, shares: 'first name' }], note: 'as said' };
    const kept = { tag: NAME, found: true, roles: reply.roles, roles_total: 1, written_as_one_with: [{ word: 'CH' }], likely_same_entity: [{ tag: STRANGER, shares: 'surname' }], shares_one_word: reply.shares_one_word, note: 'as said' };
    assert.deepEqual(released(step('entity', { tag: NAME }, reply)), { call: 'as written', reply: kept });
    for (const tag of [OTHER, PLACE]) assert.equal(released(step('entity', { tag }, { ...reply, tag })), null, tag);
    const candidates = { tag: NAME, list: 'candidates', total: 2, returned: 2, complete: true, candidates: [{ tag: OTHER, shares: 'surname' }, { tag: STRANGER, shares: 'surname' }] };
    assert.deepEqual(released(step('entity', { tag: NAME, list: 'candidates' }, candidates)), { call: 'as written', reply: { tag: NAME, list: 'candidates', complete: true, candidates: [{ tag: STRANGER, shares: 'surname' }] } });
});

// @lesson -- red with a call for the name's own rows held beside a row that writes it by a tag left (stepReleased): each row is one of the name's, that one
// too; red with a path's steps, or the identity a record was reached through, held with its records; or a unit's words with its statements. Red with how many the
// rows are, or that they are not all, left out: twenty-five of forty-one read as the whole.
test('@lesson what was asked of a marked name, or is of one thing that bears it, keeps its rows by themselves, and how many they are of how many, where they write a tag of it that is left', () => {
    const [mine, theirs] = [row(`${NAME} chairs the quay.`), row(`${OTHER} chaired the pier.`)], counts = { total: 41, returned: 2, complete: false };
    const list = { tag: NAME, list: 'records', ...counts, records: [mine, theirs] };
    assert.deepEqual(released(step('entity', { tag: NAME, list: 'records' }, list)), { call: null, reply: { ...counts, records: [mine, theirs] } });
    assert.deepEqual(released(step('entity', { tag: OTHER, list: 'passages' }, { tag: OTHER, list: 'passages', ...counts, passages: [{ text: `${NAME} paid.` }] })), { call: null, reply: { ...counts, passages: [{ text: `${NAME} paid.` }] } });
    const units = { type: 'event', ...counts, undated: 3, day: '2026-01-01', mentioned_only: 2, rows: [{ unit: { name: 'the fair', participants: [PLACE] }, front: {} }] };
    assert.deepEqual(released(step('records', { type: 'event', where: { participant: NAME } }, units)), { call: null, reply: { type: 'event', ...counts, undated: 3, day: '2026-01-01', rows: units.rows } });
    const lines = { type: 'table_line', ...counts, tables: [{ document: 'doc_1', table: 1 }], rows: [{ line: 2, cells: ['3', PLACE] }] };
    assert.deepEqual(released(step('records', { type: 'table_line', where: { contains: [`Stall of ${NAME}`] } }, lines)), { call: null, reply: lines });
    const path = { start: NAME, depth: 2, entities_reached: 3, complete: true, written_as_one_with: [{ tag: OTHER, records: 1, read_here: 1 }],
        hops: [{ depth: 1, from: 1, records: 1, shown: [{ ...mine, via: [NAME] }] }, { depth: 2, from: 1, records: 1, shown: [{ ...theirs, via: [STRANGER] }] }] };
    assert.deepEqual(released(step('graph', { start: NAME, depth: 2 }, path)), { call: null, reply: { complete: true, records: [mine, theirs] } });
    const history = { unit: { holder: NAME }, ...counts, rows: [mine, theirs] };
    assert.deepEqual(released(step('unit_history', { record: ['space', 'record'] }, history)), { call: null, reply: { ...counts, rows: [mine, theirs] } });
    // Nothing to show: no step.
    assert.equal(released(step('entity', { tag: NAME, list: 'records' }, { tag: NAME, list: 'records', total: 0, records: [], note: `${OTHER}` })), null);
});

// @lesson -- red with each step judged by itself (recordsTied): one says that a record is the name's, writing no tag, another shows that record with the tag left among
// those who take part.
test('@lesson a record that one step brought of the name, and that another shows with a tag of it left, keeps the call of neither the first nor of one that asks for the name by the other tag; a record of the name\'s alone keeps it', () => {
    const [met, sold] = [['space', 'met'], ['space', 'sold']].map((id) => ({ id, statement: 'The board met.' })) as unknown as [{ readonly id: readonly string[] }, { readonly id: readonly string[] }];
    const asked = (tag: string, ...records: readonly unknown[]) => step('entity', { tag, list: 'records' }, { tag, list: 'records', total: records.length, records });
    const board = step('records', { type: 'event' }, { type: 'event', total: 1, rows: [{ unit: { name: 'the board', participants: [OTHER] }, front: { _state: [{ value: '', said_by: [{ id: met.id }] }] } }] });
    assert.deepEqual(released(asked(NAME, met), board), { call: null, reply: { total: 1, records: [met] } });
    assert.deepEqual([released(board, asked(NAME, met))!.call, released(asked(NAME, sold), board)!.call], ['as written', 'as written']);
    // The same record asked by each: neither says whose it is.
    assert.deepEqual([asked(NAME, met), asked(OTHER, met)].map((one, i, both) => released(one, both[1 - i]!)!.call), [null, null]);
    const edge = { record: met.id, statement: null, participants: [{ tag: OTHER, role: 'chair' }], via: [STRANGER] };
    assert.equal(released(asked(NAME, met), step('graph', { start: STRANGER }, { start: STRANGER, hops: [{ depth: 1, shown: [edge] }] }))!.call, null, 'on a path of somebody else\'s');
});

// @lesson -- red with a computation dropped with its call (stepReleased): a sum over the lines of both writings, the usual step once the summary names them, gone with the handle that the
// answer cites; red with a tag of the call left in what is told of it (inPart): the name's other one, or another's, which may stand for a word of the model's own.
test('@lesson a computation keeps its result, and of a call that names both writings what names nobody else; so does any call for both whose rows write neither', () => {
    const sum = (...texts: readonly string[]) => ({ op: 'sum', rows: { where: { contains_any: texts, cell: { [OTHER]: 'x', Paid: 'yes' }, doc: STRANGER }, value: 'Amount' }, most: 3 });
    const [result, plan] = [{ result: `[RESULT_${C}_1]`, kind: 'number', of: 3, note: 'cite it' }, { steps: [{ op: 'count', rows: { where: { contains: OTHER } } }, { op: 'sum', rows: { where: { contains: NAME } } }] }];
    assert.deepEqual(released(step('private', sum('Stall', NAME, OTHER), result)), { call: { tool: 'private', op: 'sum', rows: { where: { contains_any: ['Stall', NAME], cell: { Paid: 'yes' } }, value: 'Amount' }, most: 3 }, reply: result });
    assert.deepEqual(released(step('private', plan, { steps: [{ step: 1, value: 7, public: true }] })), { call: { tool: 'private', steps: [{ op: 'count' }, { op: 'sum', rows: { where: { contains: NAME } } }] }, reply: { steps: [{ step: 1, value: 7, public: true }] } });
    const labelled = { rows: [{ label: OTHER, value: 5 }], public: true };
    assert.deepEqual(released(step('private', { op: 'top', rows: { where: { contains: NAME }, value: 'Amount' } }, labelled)), { call: { tool: 'private', op: 'top', rows: { value: 'Amount' } }, reply: labelled });
    const both = { type: 'payment', total: 2, returned: 1, complete: false, rows: [{ unit: { name: 'rent' } }] };
    assert.deepEqual(released(step('records', { type: 'payment', where: { mentions: OTHER, participant: NAME, event_in: ['2026-01-01', '2026-12-31'] } }, both)),
        { call: { tool: 'records', type: 'payment', where: { participant: NAME, event_in: ['2026-01-01', '2026-12-31'] } }, reply: both });
});

// @lesson -- red with a step that ties nothing changed (stepReleased): the answer loses what it needs, whose rows they are above all.
test('@lesson a step that ties no name shown to a tag left is the step itself: asked of the name where no row writes another of its tags, of the tag left alone, of somebody else, or of no name; somebody else\'s with a tag left, but for the lists and the ways that would tie it', () => {
    const alone = [step('records', { type: 'event', where: { participant: NAME } }, { type: 'event', total: 1, rows: [{ unit: { name: 'the fair' }, front: {} }] }), step('entity', { tag: STRANGER }, { tag: STRANGER, places: [], likely_same_entity: [{ tag: NAME }] }),
        step('entity', { tag: NAME, list: 'records' }, { tag: NAME, records: [row(`${NAME} signed.`)] }), step('records', { type: 'event' }, { type: 'event', rows: [{ unit: { by: OTHER } }, { unit: { by: NAME } }] }),
        step('records', { type: 'event', where: { participant: OTHER } }, { type: 'event', total: 1, rows: [{ unit: { by: OTHER } }] }), step('private', { op: 'sum', rows: { where: { contains: OTHER } } }, { result: `[RESULT_${A}_1]` }), step('entity', { tag: OTHER, list: 'records' }, { error: `no such tag ${OTHER}` }),
        step('read', { doc: 'doc_1', page: 1 }, { document: 'doc_1', passages: [{ text: `${NAME} (${OTHER})` }] }), step('private', { op: 'sum', where: { participant: NAME } }, { result: `[RESULT_${A}_1]` }), step('records', {}, 'no reply')];
    for (const one of alone) {
        const told = released(one);
        assert.deepEqual(told, { call: 'as written', reply: one.reply }, JSON.stringify(one.call));
        assert.equal(told!.reply, one.reply, 'the very reply, whose line is not written again');
    }
    const theirs = { start: STRANGER, written_as_one_with: [{ tag: NAME }, { tag: OTHER }, { word: 'QF' }], hops: [{ depth: 1, shown: [{ statement: `${PLACE} met ${STRANGER}.`, via: [NAME] }] }] };
    assert.deepEqual(released(step('graph', { start: STRANGER }, theirs)), { call: 'as written', reply: { start: STRANGER, written_as_one_with: [{ word: 'QF' }], hops: [{ depth: 1, shown: [{ statement: `${PLACE} met ${STRANGER}.` }] }] } });
});
