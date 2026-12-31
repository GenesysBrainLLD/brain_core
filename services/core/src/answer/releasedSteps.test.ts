// An agent's steps as its release's prompt holds them (releasedSteps.ts): where the marked names stand in clear, no step that says what else such a name
// is called, or which rows are its own, beside a tag of it or of its class that the prompt leaves; every other step, and what the rows say, as it was. Every
// name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentToolName } from '../../../../packages/masker-wire/src/index.ts';
import { stepReleased, tagsOfNames, type NamesShown } from './releasedSteps.ts';

const [A, B, C] = ['a', 'b', 'c'].map((digit) => digit.repeat(16)) as [string, string, string];
/** The marked name's tag, its tag of another type, that of another writing of its class; and of somebody else. */
const [NAME, PLACE, OTHER, STRANGER] = [`[PERSON_${A}]`, `[LOCATION_${A}]`, `[PERSON_${B}]`, `[PERSON_${C}]`];
const SHOWN: NamesShown = { tags: [NAME], identities: [A, B] };
const step = (tool: AgentToolName, call: Record<string, unknown>, reply: unknown) => ({ tool, call, reply });
const row = (statement: string, more: Record<string, unknown> = {}) => ({ id: ['space', 'record'], statement, ...more });

test('@lesson the tags of the marked names are those of their identities and of their classes\', under any type; left, those the release does not show', () => {
    assert.deepEqual(tagsOfNames(`${NAME} ${PLACE} ${OTHER} ${STRANGER} ${NAME} [AMOUNT_${A}_1] [CARD_*1234]`, SHOWN), { all: [NAME, PLACE, OTHER], left: [PLACE, OTHER] });
    assert.deepEqual(tagsOfNames('no tag', SHOWN), { all: [], left: [] });
});

// @lesson -- red with a summary of a marked name handed whole (stepReleased, notTied): it says which other tags are its writings, and in which documents they
// stand; red with its roles, or a word written as one with it, taken away; or with a summary asked by a tag that is left, which tells the same of that one.
test('@lesson the summary of a name shown keeps what it says of it, but its other tags and where they stand; asked by a tag of it that is left, nothing', () => {
    const reply = { tag: NAME, found: true, places: [{ document: 'doc_1', passages: 1, records: 0 }], places_total: 1, roles: [{ role: 'chair', records: 2 }], roles_total: 1,
        written_as_one_with: [{ word: 'CH' }, { tag: OTHER, passages: 1, records: 0 }], written_as_one_with_total: 9, likely_same_entity: [{ tag: PLACE, shares: 'surname' }, { tag: STRANGER, shares: 'surname' }],
        shares_one_word: [{ tag: STRANGER, shares: 'first name' }], note: 'as said' };
    const kept = { tag: NAME, found: true, roles: reply.roles, roles_total: 1, written_as_one_with: [{ word: 'CH' }], likely_same_entity: [{ tag: STRANGER, shares: 'surname' }], shares_one_word: reply.shares_one_word, note: 'as said' };
    assert.deepEqual(stepReleased(step('entity', { tag: NAME }, reply), SHOWN), { called: true, reply: kept });
    for (const tag of [OTHER, PLACE]) assert.equal(stepReleased(step('entity', { tag }, { ...reply, tag }), SHOWN), null, tag);
    const candidates = { tag: NAME, list: 'candidates', total: 2, returned: 2, complete: true, candidates: [{ tag: OTHER, shares: 'surname' }, { tag: STRANGER, shares: 'surname' }] };
    assert.deepEqual(stepReleased(step('entity', { tag: NAME, list: 'candidates' }, candidates), SHOWN), { called: true, reply: { tag: NAME, list: 'candidates', complete: true, candidates: [{ tag: STRANGER, shares: 'surname' }] } });
});

// @lesson -- red with a call for the name's own rows held beside a row that writes it by a tag left (stepReleased): each row is one of the name's, that one
// too; red with a path's steps, or the identity a record was reached through, held with its records; or a unit's words with its statements.
test('@lesson what was asked of a marked name, or is of one thing that bears it, keeps its rows by themselves where they, or the call, write a tag of it that is left', () => {
    const [mine, theirs] = [row(`${NAME} chairs the quay.`), row(`${OTHER} chaired the pier.`)];
    const list = { tag: NAME, list: 'records', total: 2, returned: 2, complete: true, records: [mine, theirs] };
    assert.deepEqual(stepReleased(step('entity', { tag: NAME, list: 'records' }, list), SHOWN), { called: false, reply: { records: [mine, theirs] } });
    assert.deepEqual(stepReleased(step('entity', { tag: OTHER, list: 'passages' }, { tag: OTHER, passages: [mine] }), SHOWN), { called: false, reply: { passages: [mine] } });
    const units = { type: 'event', total: 1, day: '2026-01-01', rows: [{ unit: { name: 'the fair', participants: [PLACE] }, front: {} }] };
    assert.deepEqual(stepReleased(step('records', { type: 'event', where: { participant: NAME } }, units), SHOWN), { called: false, reply: { type: 'event', rows: units.rows } });
    const lines = { type: 'table_line', total: 1, tables: [{ document: 'doc_1', table: 1 }], rows: [{ line: 2, cells: ['3', PLACE] }] };
    assert.deepEqual(stepReleased(step('records', { type: 'table_line', where: { contains: [`Stall of ${NAME}`] } }, lines), SHOWN), { called: false, reply: { type: 'table_line', tables: lines.tables, rows: lines.rows } });
    const path = { start: NAME, depth: 2, entities_reached: 3, written_as_one_with: [{ tag: OTHER, records: 1, read_here: 1 }],
        hops: [{ depth: 1, from: 1, records: 1, shown: [{ ...mine, via: [NAME] }] }, { depth: 2, from: 1, records: 1, shown: [{ ...theirs, via: [STRANGER] }] }] };
    assert.deepEqual(stepReleased(step('graph', { start: NAME, depth: 2 }, path), SHOWN), { called: false, reply: { records: [mine, theirs] } });
    const history = { unit: { holder: NAME }, total: 2, rows: [mine, theirs] };
    assert.deepEqual(stepReleased(step('unit_history', { record: ['space', 'record'] }, history), SHOWN), { called: false, reply: { rows: [mine, theirs] } });
    const plain = { type: 'event', total: 1, rows: [{ unit: { name: 'the fair' }, front: {} }] };
    assert.deepEqual(stepReleased(step('records', { type: 'event', where: { participant: OTHER } }, plain), SHOWN), { called: false, reply: { type: 'event', rows: plain.rows } }, 'a tag left in the call alone');
    // Nothing to show: no step.
    for (const reply of [{ tag: OTHER, list: 'records', total: 0, records: [] }, { error: `no such tag ${OTHER}` }]) assert.equal(stepReleased(step('entity', { tag: OTHER, list: 'records' }, reply), SHOWN), null);
});

// @lesson -- red with a step that ties nothing changed (stepReleased): the answer loses what it needs, whose rows they are above all.
test('@lesson a step that ties no name shown to a tag left is the step itself: asked of the name where no row writes another of its tags, of somebody else, or of no name; somebody else\'s with a tag left, but for the lists and the ways that would tie it', () => {
    const alone = [step('records', { type: 'event', where: { participant: NAME } }, { type: 'event', total: 1, rows: [{ unit: { name: 'the fair' }, front: {} }] }), step('entity', { tag: STRANGER }, { tag: STRANGER, places: [], likely_same_entity: [{ tag: NAME }] }),
        step('entity', { tag: NAME, list: 'records' }, { tag: NAME, records: [row(`${NAME} signed.`)] }), step('records', { type: 'event' }, { type: 'event', rows: [{ unit: { by: OTHER } }, { unit: { by: NAME } }] }),
        step('read', { doc: 'doc_1', page: 1 }, { document: 'doc_1', passages: [{ text: `${NAME} (${OTHER})` }] }), step('private', { op: 'sum', where: { participant: NAME } }, { result: `[RESULT_${A}_1]` }), step('records', {}, 'no reply')];
    for (const one of alone) {
        const told = stepReleased(one, SHOWN);
        assert.deepEqual(told, { called: true, reply: one.reply }, JSON.stringify(one.call));
        assert.equal(told!.reply, one.reply, 'the very reply, whose line is not written again');
    }
    const theirs = { start: STRANGER, written_as_one_with: [{ tag: NAME }, { tag: OTHER }, { word: 'QF' }], hops: [{ depth: 1, shown: [{ statement: `${PLACE} met ${STRANGER}.`, via: [NAME] }] }] };
    assert.deepEqual(stepReleased(step('graph', { start: STRANGER }, theirs), SHOWN), { called: true, reply: { start: STRANGER, written_as_one_with: [{ word: 'QF' }], hops: [{ depth: 1, shown: [{ statement: `${PLACE} met ${STRANGER}.` }] }] } });
});
