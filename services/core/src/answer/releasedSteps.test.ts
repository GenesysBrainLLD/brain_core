// An agent's steps as its release's prompt holds them (releasedSteps.ts): where the marked names stand in clear, nothing that says which tag that the prompt leaves
// is one of theirs; and every row, count, notice and result that no such tie holds, as it was. Every name is invented.

import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentToolName } from '../../../../packages/masker-wire/src/index.ts';
import type { Edge, EntityReply, GraphReply, HistoryReply, RecordSearchReply, RecordsReply, StandingShown, TableLinesReply } from '../search/tools.ts';
import { leavesATag, stepsUntied, tagsOfName, type NameShown, type ShownBefore, type ToolStep } from './releasedSteps.ts';

const [A, B, C, D] = ['a', 'b', 'c', 'd'].map((digit) => digit.repeat(16)) as [string, string, string, string];
/** The marked name's tag, its tag of another type, that of another writing of its class; of somebody else; and another marked name's, with its tag of another type. */
const [NAME, PLACE, OTHER, STRANGER, SECOND, SECOND_PLACE] = [`[PERSON_${A}]`, `[LOCATION_${A}]`, `[PERSON_${B}]`, `[PERSON_${C}]`, `[ORGANIZATION_${D}]`, `[LOCATION_${D}]`];
const MARKED: NameShown = { tags: [NAME], identities: [A, B] };
const step = (tool: AgentToolName, call: Record<string, unknown>, reply: unknown): ToolStep => ({ tool, call, reply });
const NOTHING_BEFORE: ShownBefore = { rows: [], documents: [] };
const [DOC, LEASE] = ['1', '2'].map((digit) => `doc_${digit.repeat(32)}`) as [string, string];
/** Steps as a release holds them, one of them alone, or beside others. */
const untied = (steps: readonly ToolStep[], before: Partial<ShownBefore> = {}, names: readonly NameShown[] = [MARKED]) => stepsUntied(steps, names, { ...NOTHING_BEFORE, ...before });
const released = (one: ToolStep, ...others: readonly ToolStep[]) => untied([one, ...others])[0];
const idOf = (name: string): string => createHash('sha256').update(name).digest('hex').slice(0, 32), record = (name: string) => ['space', idOf(name)] as const;
/** The members of a reply that a release's holds no more, or otherwise. */
const changed = (reply: unknown, told: unknown) => Object.keys(reply as object).filter((member) => JSON.stringify((told as Record<string, unknown>)[member]) !== JSON.stringify((reply as Record<string, unknown>)[member])).sort();
const WRITING = { written: 'yours, 2026-03-01' };
/** What a page says of a row that no reply holds whole. */
const PART = { part: { row: ['space', 'long'], from: 0, characters: 9, text: 'a record.' }, part_note: 'TEST', part_gone: ['space', 'gone'], gone_note: 'TEST' };

test('@lesson the tags of a marked name are those of its identities and of its class\'s, under any type: shown, those in whose place it stands; left, the others', () => {
    assert.deepEqual(tagsOfName(`${NAME} ${PLACE} ${OTHER} ${STRANGER} ${NAME} [AMOUNT_${A}_1] [CARD_*1234]`, MARKED), { shown: [NAME], left: [PLACE, OTHER] });
    assert.deepEqual([leavesATag(`${NAME} met ${STRANGER}.`, [MARKED]), leavesATag(`${STRANGER} met ${OTHER}.`, [MARKED])], [false, true]);
});

// @lesson -- red with a summary of a marked name handed whole (apart): it says which other tags are its writings; red with how many there are left out with them; with
// a place kept whose document the prompt writes with the tag left alone (elsewhere), or gone where the prompt says nothing else of the document; and with
// a summary asked by a tag that is left, which tells the same of that one.
test('@lesson the summary of a name shown keeps what it says of it, but its other tags, counted, and the places that would tell one; asked by a tag of it that is left, nothing but a refusal', () => {
    const places = [{ document: DOC, passages: 1, records: 0 }, { document: LEASE, passages: 2, records: 1 }];
    const reply: Required<EntityReply> = { tag: NAME, found: true, places, places_total: 7, roles: [{ role: 'chair', records: 2 }], roles_total: 1,
        written_as_one_with: [{ word: 'CH' }, { tag: OTHER, passages: 1, records: 0 }], written_as_one_with_total: 9, likely_same_entity: [{ tag: PLACE, shares: 'surname', passages: 1, records: 0 }, { tag: STRANGER, shares: 'surname', passages: 1, records: 0 }],
        likely_same_entity_total: 12, shares_one_word: [{ tag: STRANGER, shares: 'first name', passages: 1, records: 0 }], shares_one_word_total: 5, more_candidates: 'TEST', empty: 'TEST', note: 'as said' };
    const asked = step('entity', { tag: NAME }, reply), kept = { ...reply, written_as_one_with: [{ word: 'CH' }], likely_same_entity: [reply.likely_same_entity[1]] };
    assert.deepEqual(released(asked), { call: 'as written', reply: kept });
    const { written_as_one_with_total: _, ...few } = reply;
    assert.equal((released(step('entity', { tag: NAME }, few))!.reply as EntityReply).written_as_one_with_total, 2, 'how many there are, where the list was whole');
    // A document that the prompt writes with the tag left, and never with the name: wherever it does, a row, a title or a brief.
    const lease = { document: LEASE, page: 1, last_page: 1, complete: true, passages: [{ passage: 1, text: `${PLACE} keeps the key.` }], ...WRITING };
    const context = (text: string, more: object = {}) => ({ rows: [{ documentId: LEASE, page: 1, ordinal: 1, text, brief: null, written: 'yours', day: null, alsoSaid: [], displaced: null, beside: [], moved: [], ...more }] });
    const listed = (title: string) => ({ documents: [{ documentId: LEASE, title, kind: null, period: null, day: null, lastPage: 1 }] });
    const placesOf = (steps: readonly ToolStep[], before?: Partial<ShownBefore>) => (untied(steps, before)[0]!.reply as EntityReply).places.map(({ document }) => document);
    const told = [placesOf([asked, step('read', { doc: LEASE, page: 1 }, lease)]), placesOf([asked], context(`${PLACE} pays.`)), placesOf([asked], context('A lease.', { brief: { title: `Lease of ${OTHER}` } })), placesOf([asked], listed(`Lease of ${PLACE}`))];
    assert.deepEqual(told, [[DOC], [DOC], [DOC], [DOC]]);
    assert.deepEqual(placesOf([asked], context(`${NAME} pays for ${PLACE}.`)), [DOC, LEASE], 'the control: the document writes the name');
    for (const tag of [OTHER, PLACE]) for (const list of [undefined, 'candidates']) assert.equal(released(step('entity', { tag, ...(list === undefined ? {} : { list }) }, { ...reply, tag })), null, tag);
    const refusal = { error: 'no such list' };
    assert.deepEqual(released(step('entity', { tag: PLACE }, refusal)), { call: 'as written', reply: refusal });
    const candidates = { tag: NAME, list: 'candidates', total: 2, returned: 2, complete: false, next_cursor: [0, OTHER], candidates: [{ tag: OTHER, shares: 'surname', sign: 'TEST' }, { tag: STRANGER, shares: 'surname', sign: 'TEST' }] };
    assert.deepEqual(released(step('entity', { tag: NAME, list: 'candidates' }, candidates)), { call: 'as written', reply: { tag: NAME, list: 'candidates', total: 2, returned: 2, complete: false, candidates: [candidates.candidates[1]] } });
});

// @lesson -- red with a call for the name's own rows held beside a row that writes it by a tag left alone (ties, byRows); red with a member of a reply that ties nothing gone with it (RULES): a
// fragment, how many there are, how many are not shown, that they are not all, a notice of what was left out; or with what says whose the rows are kept.
test('@lesson what was asked of a marked name keeps every row, whole or in part, every count and every notice, and loses what says whose they are, where a row writes a tag of it that is left', () => {
    const page = { total: 41, returned: 2, complete: false, next_cursor: ['space', 'theirs'], ...PART };
    const rows = [{ id: record('mine'), document: DOC, type: null, roles: ['chair'], statement: `${NAME} chairs the quay.`, ...WRITING }, { id: record('theirs'), document: DOC, type: null, roles: [], statement: `${OTHER} chaired the pier.`, ...WRITING }];
    const list = { tag: NAME, list: 'records', ...page, records: rows };
    assert.deepEqual(released(step('entity', { tag: NAME, list: 'records' }, list)), { call: null, reply: { ...page, records: rows } });
    const fragment = { tag: OTHER, list: 'passages', total: 1, returned: 0, complete: false, passages: [], ...PART, part: { row: [DOC, 1], from: 0, characters: 14_281, text: `{"text":"${NAME} paid` } };
    const { tag: _tag, list: _list, ...told } = fragment;
    assert.deepEqual(released(step('entity', { tag: OTHER, list: 'passages' }, fragment)), { call: null, reply: told }, 'a passage longer than a reply');

    const units: Required<Omit<RecordsReply, 'complete'>> & { complete: boolean } = { type: 'event', ...page, day: '2026-01-01', held_in: { from: '2025-01-01', to: '2025-12-31' }, reread: 'TEST', undated: 3, no_document_day: 1, no_role_period: 4,
        period_note: 'TEST', mentioned_only: 2, mention_note: 'TEST', roles_written: [{ role: 'host', records: 4 }], roles_total: 9, roles_note: 'TEST', table_lines_no_record_holds: [{ document: DOC, lines: 15, held: 2 }], lines_note: 'TEST', key_note: 'TEST',
        documents_not_read_whole: { documents: 7, sections: 60, unread: 9, in_part: 2, first: [DOC, LEASE] }, unread_note: 'TEST', empty: 'TEST',
        rows: [{ unit: { name: 'the fair', participants: [PLACE] }, front: {}, sources: 1, next_change: null }] };
    const where = { participant: NAME, mentions: STRANGER, event_in: ['2025-01-01', '2025-12-31'] };
    assert.deepEqual(released(step('records', { type: 'event', where }, units)), { call: { tool: 'records', type: 'event', where: { '...': '...', event_in: where.event_in } }, reply: units });
    const lines: Required<Omit<TableLinesReply, 'complete'>> & { complete: boolean } = { ...page, type: 'table_line', tables: [{ document: DOC, table: 1, first_line: ['Lot', PLACE], ...WRITING }], rows: [{ document: DOC, table: 1, line: 2, page: 1, cells: ['3', 'x'] }],
        tables_with_no_such_column: 2, their_first_lines: [['Lot', 'Rent']], columns_note: 'TEST', lines_of_another_shape: 1, shape_note: 'TEST', empty: 'TEST' };
    assert.deepEqual(released(step('records', { type: 'table_line', where: { cell: { [NAME]: 'x' }, contains: ['3'] } }, lines)), { call: { tool: 'records', type: 'table_line', where: { cell: { '...': '...' }, contains: ['3'] } }, reply: lines }, 'a line under a column that its table heads by the tag left');
    const found: RecordSearchReply = { best: 7, returned: 1, complete: false, note: 'TEST', not_shown: 6, records: [{ id: record('theirs'), document: DOC, type: null, statement: `${OTHER} paid.`, fields: {}, event_period: null, distance: 0.1, day: null, day_is: null, standing: null, ...WRITING }] };
    assert.deepEqual(released(step('record_search', { query: `what ${NAME} paid` }, found)), { call: { tool: 'record_search', '...': '...' }, reply: found });
    const passages = { rows: [{ documentId: DOC, ordinal: 1, text: `${PLACE} paid.` }], not_shown: 5 };
    assert.deepEqual(released(step('search', { query: NAME }, passages)), { call: { tool: 'search', '...': '...' }, reply: passages });

    const history: Required<Omit<HistoryReply, 'complete'>> & { complete: boolean } = { ...page, unit: { payer: NAME, berth: 'Berth 4', owner: STRANGER, day: 3 }, day: '2026-01-01', unit_changed: true, changed_note: 'TEST',
        rows: [{ id: record('r'), document: DOC, statement: `${PLACE} pays 60.`, event_period: null, day: '2025-01-01', day_is: 'stated', standing: 'front', ...WRITING }] };
    assert.deepEqual(released(step('unit_history', { record: record('r') }, history)), { call: null, reply: { ...history, unit: { '...': '...', berth: 'Berth 4', owner: STRANGER, day: 3 } } }, 'a unit\'s key, whatever else it names');
});

// @lesson -- red with a path's records held in their steps where one ties (inOneList), or with the identity that a record was reached through or that the path was cut at; with how many records it
// reached, or did not show, gone with the steps, or a mark of a record's, such as what of it no longer holds; with a path of somebody else's that follows the name read as tying nothing (byRows, `through`), or taken from its steps where it follows nobody marked.
test('@lesson a path from a marked name whose records write a tag of it that is left keeps its records in one list, with how many it reached and does not show; one that ties nothing keeps its steps', () => {
    const marks = (id: string): Required<StandingShown> => { const beside = [{ field: 'rent', value: '60', document: DOC, record: record(`${id}'s`), day: '2026-01-01' }];
        return { standing: 'front', undecided: beside, not_compared: beside, challenged: beside, challenges: beside, no_longer_holds: [{ field: 'rent', value: '50', ended: '2026-01-01' }], no_longer_holds_more: ['berth'] }; };
    const edge = (id: string, statement: string, via: readonly string[], ...who: readonly string[]): Required<Edge> => ({ record: record(id), document: null, type: 'event', statement, event_period: null, participants: who.map((tag) => ({ tag, role: 'party' })), participants_more: 2, via: [...via], ...marks(id), ...WRITING });
    const [mine, theirs, next] = [edge('mine', 'The quay.', [NAME], NAME, STRANGER), edge('theirs', 'The pier.', [NAME], PLACE), edge('next', 'The dock.', [STRANGER], STRANGER)];
    const path: Required<GraphReply> = { start: NAME, depth: 2, complete: false, complete_scope: 'TEST', hops: [{ depth: 1, from: 1, records: 37, shown: [mine, theirs], not_shown: 35 }, { depth: 2, from: 24, records: 1, shown: [next] }],
        cut_at: [{ entity: NAME, records: 61, after: record('theirs') }], cut_at_more: 1, cut_note: 'TEST', undated: 2, undated_note: 'TEST', roles_apply_to: 'TEST', roles_held_by_the_entity_reached_through: { records: 1, of: 3 },
        written_as_one_with: [{ tag: OTHER, records: 5, read_here: 1 }, { word: 'QF' }], written_as_one_note: 'TEST: 4 records', no_relation: 'TEST', entities_reached: 24, how_to_read_the_rest: 'TEST' };
    const { start: _start, depth: _depth, hops: _hops, ...rest } = path, bare = ({ via: _via, ...one }: Required<Edge>) => one;
    assert.deepEqual(released(step('graph', { start: NAME, depth: 2 }, path)), { call: null, reply: { ...rest, total: 38, returned: 3, not_shown: 35, records: [mine, theirs, next].map(bare), cut_at: [{ records: 61, after: record('theirs') }],
        written_as_one_with: [{ word: 'QF' }], written_as_one_with_total: 2 } });
    // Its records write the name wherever they write another tag of it: they are its own, and its steps say so.
    const own = { ...path, hops: [{ depth: 1, from: 1, records: 1, shown: [edge('both', `${NAME} for ${PLACE}.`, [NAME], NAME, PLACE)] }] };
    assert.deepEqual([released(step('graph', { start: NAME }, own))!.call, changed(own, released(step('graph', { start: NAME }, own))!.reply)], ['as written', ['written_as_one_with']]);
    // Somebody else's path: past the step that meets the name, it follows what the next record writes by the tag left; by that tag or by the name's, in the way or in what it passed.
    const follows = (first: Edge, second: Edge) => released(step('graph', { start: STRANGER, depth: 2 }, { start: STRANGER, depth: 2, complete: true, hops: [{ depth: 1, from: 1, records: 1, shown: [first] }, { depth: 2, from: 1, records: 1, shown: [second] }] }))!.call;
    const met = edge('met', 'They met.', [STRANGER], STRANGER, NAME), metPlace = edge('met', 'They met.', [STRANGER], STRANGER, PLACE);
    assert.deepEqual([follows(met, edge('n', 'The dock.', [PLACE], PLACE)), follows(met, edge('n', 'The dock.', [NAME], PLACE)), follows(metPlace, edge('n', 'The dock.', [NAME], NAME)), follows(met, edge('n', 'The dock.', [NAME], NAME)), follows(met, edge('n', 'The dock.', [STRANGER], PLACE))],
        [null, null, null, 'as written', 'as written']);
    const cut = (entity: string) => released(step('graph', { start: STRANGER }, { start: STRANGER, hops: [{ depth: 1, from: 1, records: 1, shown: [met] }], cut_at: [{ entity, records: 61, after: record('x') }] }))!;
    assert.deepEqual([cut(PLACE), cut(NAME).call], [{ call: null, reply: { total: 1, returned: 1, records: [bare(met)], cut_at: [{ records: 61, after: record('x') }] } }, 'as written']);
});

// @lesson -- red with each step judged by itself (things): one says that a record, a unit, a passage or a line is the name's, writing no tag of it, and another, or the first search, writes the tag left
// in it. Red with the name's own call cut where the other step alone can go: whose the rows are is what the answer needs first.
test('@lesson a thing that one step brought of the name, and that the prompt writes elsewhere with a tag of it left alone, unties the call that brought it; asked by the name and by that tag, the name\'s call stays', () => {
    const asked = (tag: string, id: string, text = 'The board met.') => step('entity', { tag, list: 'records' }, { tag, list: 'records', total: 1, returned: 1, complete: true, records: [{ id: record(id), document: null, statement: text }] });
    const calls = (...steps: readonly ToolStep[]) => untied(steps).map((one) => one!.call), found = (text: string) => step('record_search', { query: 'the board' }, { records: [{ id: record('met'), statement: text }] });
    assert.deepEqual([calls(asked(NAME, 'met'), found(`${OTHER} met.`)), calls(asked(NAME, 'sold'), found(`${OTHER} met.`)), calls(asked(NAME, 'met'), found(`${NAME} met.`)), calls(asked(OTHER, 'met'), found(`${NAME} met.`))],
        [[null, 'as written'], ['as written', 'as written'], ['as written', 'as written'], [null, 'as written']]);
    assert.deepEqual([calls(asked(NAME, 'met'), asked(OTHER, 'met')), calls(asked(OTHER, 'met'), asked(NAME, 'met')), calls(asked(OTHER, 'met'))], [['as written', null], [null, 'as written'], ['as written']], 'the same record asked by each');
    const units = (tag: string, type = 'event', berth = '4') => step('records', { type, where: { participant: tag } }, { type, returned: 1, rows: [{ unit: { berth }, front: {} }] }), cut = { tool: 'records', type: 'event', where: { '...': '...' } };
    assert.deepEqual([calls(units(NAME), units(OTHER)), calls(units(NAME), units(OTHER, 'payment')), calls(units(NAME), units(OTHER, 'event', '5'))], [['as written', cut], ['as written', 'as written'], ['as written', 'as written']], 'the same unit asked by each');

    // A passage, by the page that shows it, a search's row or the first search's; and a fragment of it that writes no tag, by its place.
    const piece = step('entity', { tag: NAME, list: 'passages' }, { tag: NAME, list: 'passages', total: 1, returned: 0, complete: false, passages: [], part: { row: [DOC, 3], from: 9_000, characters: 14_281, text: 'and the rent of the stalls' } });
    const read = (tag: string) => step('read', { doc: DOC, page: 1 }, { document: DOC, page: 1, passages: [{ passage: 3, text: `${tag} rented the stall.` }] });
    const begun = step('read', { doc: DOC, page: 1 }, { document: DOC, page: 1, passages: [], part: { row: [3], from: 0, characters: 14_281, text: `{"passage":3,"text":"${PLACE} rented` } });
    assert.deepEqual(calls(piece, begun), [null, 'as written'], 'the page\'s own fragment of it');
    const row = { documentId: DOC, page: 1, ordinal: 3, text: `${PLACE} rented the stall.`, brief: null, written: 'yours', day: null, alsoSaid: [], displaced: null, beside: [], moved: [] };
    assert.deepEqual([calls(piece, read(PLACE)), calls(piece, read(NAME)), calls(piece, step('search', { query: 'stalls' }, { rows: [row] })), untied([piece], { rows: [row] })[0]!.call], [[null, 'as written'], ['as written', 'as written'], [null, 'as written'], null]);
    // A line, by a computation's row and by the lines of its table; a unit's statement, by its place in a history, and a unit's fragment by the records that its text names.
    const top = step('private', { op: 'top', n: 1, rows: { contains: NAME, value: 'Rent' } }, { rows: [{ id: `${DOC}/1/4`, label: 'Stall 4', value: '67' }], public: true });
    const line = (tag: string) => step('records', { type: 'table_line' }, { type: 'table_line', tables: [{ document: DOC, table: 1, first_line: ['Tenant', 'Rent'] }], rows: [{ document: DOC, table: 1, line: 4, cells: [tag, '67'] }] });
    assert.deepEqual([calls(top, line(PLACE)), calls(top, line(NAME))], [[{ tool: 'private', op: 'top', n: 1, rows: { '...': '...', value: 'Rent' } }, 'as written'], ['as written', 'as written']]);
    // The lines of a page's table, each by its number, under the first where the page has it; and what is left of a call for two lists, by the first, whose rows they are.
    const pageOf = (head: string, payer: string) => step('read', { doc: DOC, page: 1 }, { document: DOC, page: 1, passages: [{ passage: 9, table: 1, lines: [`1: Stall | ${head} | Rent`, '3: Stall 3 | nobody | 60', `4: Stall 4 | ${payer} | 67`] }] });
    assert.deepEqual([pageOf('Payer', PLACE), pageOf(PLACE, 'nobody'), pageOf('Payer', NAME), pageOf('Payer', STRANGER)].map((page) => typeof calls(top, page)[0]), ['object', 'object', 'string', 'string']);
    const third = step('private', { op: 'top', n: 1, rows: { contains: NAME, value: 'Rent' } }, { rows: [{ id: `${DOC}/1/3`, label: 'Stall 3', value: '60' }], public: true });
    const below = step('read', { doc: DOC, page: 2 }, { document: DOC, page: 2, passages: [{ passage: 10, table: 1, lines: [`2: Stall 2 | ${PLACE} | 50`, '3: Stall 3 | nobody | 60'] }] });
    assert.deepEqual([calls(third, pageOf('Payer', PLACE)), calls(third, below)], [['as written', 'as written'], ['as written', 'as written']], 'another line of the table');
    const match = (left: string, right: string) => step('private', { op: 'match', left: { contains: left, value: 'Rent' }, right: { contains: right, value: 'Paid' } }, { rows: [{ id: `${DOC}/1/4`, label: 'Stall 4', value: '67' }], public: true });
    assert.deepEqual([calls(match(NAME, STRANGER), line(PLACE))[0] === 'as written', calls(match(STRANGER, NAME), line(PLACE))[0] === 'as written'], [false, true]);
    const twice = (list: string, told: string) => { const one = match(STRANGER, NAME); return { ...one, reply: { ...one.reply as object, rows: [], lines: { [list]: { units_stated_twice: told === 'stated' ? [{ unit: PLACE, values: [] }] : [], units_labelled_twice: told === 'labelled' ? [{ unit: PLACE, lines: [] }] : [] } } } }; };
    assert.deepEqual([['right', 'stated'], ['right', 'labelled'], ['left', 'stated']].map(([list, told]) => calls(twice(list!, told!))[0] === 'as written'), [false, false, true], 'a unit of the tag left, of the list that asks by the name');
});

/** A search of records, by each one's name, that finds one: what a prompt writes where an address leads. */
const shown = (name: string, statement: string, document = LEASE, more: object = {}) => step('record_search', { query: 'rents' }, { best: 1, returned: 1, records: [{ id: record(name), document, statement, fields: {}, ...more }] });
/** An address of the record `raised` and of its document, as a row gives it, and as a release holds it where it goes. */
const at = (kept: boolean) => (kept ? { document: LEASE, record: record('raised') } : { document: '...', record: ['space', '...'] });
/** What a release holds of a step where another shows the record that it leads to by the tag left, then by the name, and by neither: cut in the first alone, its call as its model wrote it. */
const cutFirst = (tool: AgentToolName, call: Record<string, unknown>, reply: (kept: boolean) => unknown) => {
    const told = [`${PLACE} pays 67.`, `${NAME} pays 67.`, 'The rent is 67.'].map((statement) => untied([step(tool, call, reply(true)), shown('raised', statement)])[0]);
    assert.deepEqual(told, [false, true, true].map((kept) => ({ call: 'as written', reply: reply(kept) })), `${tool} ${JSON.stringify(call)}`);
};
/** What closed a record, holds now in its place, says so or stands beside it. */
const marks = (kept: boolean) => ({ closed_by: { document: at(kept).document, record: kept ? idOf('raised') : '...', day: '2026-01-01' }, undecided: [{ field: 'rent', value: '67', ...at(kept), day: null }],
    no_longer_holds: [{ field: 'rent', value: '60', now: [{ value: '67', since: '2026-01-01', ...at(kept), day: '2026-01-01', writer: 'TEST' }], proved_by: [at(kept), { document: DOC }] }] });
const theirs = shown('raised', `${PLACE} pays 67.`);

// @lesson -- red with an address held, whichever tool's row gives it (RULES, `rows`; unled), that leads from what is said of the name to what the prompt writes by a tag left of it: the two are then of one unit. Red with
// the row, its key, the value beside the address or the call that asked for it gone in its place.
test('@lesson an address that a row of the name\'s gives of what the prompt writes by a tag of it left alone is left out with its document, whichever tool gives the row; the row, its key and its call stay', () => {
    // A unit's records, those that state its front and the newest behind it, by its key or by what its call asked; and each by the value that it states, where the values stand beside each other.
    const unit = (key: object) => (kept: boolean) => ({ type: 'event', returned: 1, rows: [{ unit: key, front: { rent: [{ value: '67', day: null, day_is: 'bound', said_by: [{ id: at(kept).record, ...WRITING }, { id: record('other'), ...WRITING }] }] }, occurrence: { status: 'held', said_by: [{ id: at(kept).record }] }, earlier: { count: 3, newest: [record('other'), at(kept).record] } }] });
    cutFirst('records', { type: 'event' }, unit({ payer: NAME, berth: '4' }));
    cutFirst('records', { type: 'event', where: { participant: NAME } }, unit({ berth: '4' }));
    const strangers = step('records', { type: 'event', where: { participant: STRANGER } }, unit({ berth: '4' })(true));
    assert.equal(untied([strangers, theirs])[0]!.reply, strangers.reply, 'the unit of nobody marked');
    cutFirst('records', { type: 'event' }, (kept) => ({ type: 'event', rows: [{ unit: { berth: '4' }, front: { payer: [{ value: STRANGER, said_by: [{ id: record('raised') }] }, { value: NAME, said_by: [{ id: at(kept).record }] }] } }] }));
    // A record's marks: of a list, of a search, of a history by its key, and of a search's row, which gives a document as the one it is by.
    const old = (kept: boolean, statement = 'The rent is 60.') => ({ id: record('old'), document: DOC, statement, ...marks(kept) });
    cutFirst('entity', { tag: NAME, list: 'records' }, (kept) => ({ tag: NAME, list: 'records', records: [old(kept)] }));
    cutFirst('record_search', { query: 'rents' }, (kept) => ({ best: 1, records: [old(kept, `${NAME} pays 60.`)] }));
    cutFirst('unit_history', { record: record('old') }, (kept) => ({ unit: { payer: NAME }, rows: [{ ...old(kept), closed_by: { ...at(kept), day: '2026-01-01' } }] }));
    cutFirst('search', { query: 'rents' }, (kept) => ({ rows: [{ documentId: DOC, ordinal: 1, text: `${NAME} pays 60.`, displaced: { by: at(kept).document, day: '2026-01-01', writer: 'TEST', now: 'The rent is 67.' }, undecided: [{ field: 'rent', value: '67', by: at(kept).document, record: at(kept).record, day: null }] }] }));
    // Of a path: past its first step a record is of whoever it was reached through, not of who the path starts from; and it is cut at whom it names.
    cutFirst('graph', { start: NAME }, (kept) => ({ start: NAME, hops: [{ depth: 1, shown: [{ record: record('old'), document: DOC, statement: 'The rent is 60.', via: [NAME], ...marks(kept) }] }], cut_at: [{ entity: NAME, records: 61, after: at(kept).record }, { entity: STRANGER, records: 61, after: record('raised') }] }));
    const far = (start: string, via: string) => (kept: boolean) => ({ start, hops: [{ depth: 1, shown: [{ record: record('met'), statement: `${STRANGER} met ${NAME}.`, via: [start] }] }, { depth: 2, shown: [{ record: record('old'), statement: 'The rent is 60.', via: [via], ...marks(kept) }] }] });
    cutFirst('graph', { start: STRANGER, depth: 2 }, far(STRANGER, NAME));
    const past = step('graph', { start: NAME, depth: 2 }, far(NAME, STRANGER)(true));
    assert.equal(untied([past, theirs])[0]!.reply, past.reply);
    // A fragment, by its text; and what a call itself gives: the record whose unit it reads, and the row that it reads on from, each of its tool's.
    cutFirst('entity', { tag: NAME, list: 'records' }, (kept) => ({ tag: NAME, list: 'records', records: [], part: { row: record('old'), from: 0, characters: 999, text: JSON.stringify({ id: record('old'), closed_by: { record: at(kept).record } }).slice(0, -1) } }));
    const call = (one: ToolStep, by: ToolStep) => untied([one, by])[0]!.call, history = step('unit_history', { record: record('raised'), cursor: [1, idOf('raised'), 0] }, { unit: { payer: NAME }, rows: [] });
    assert.deepEqual([call(history, theirs), call(history, shown('raised', `${NAME} pays 67.`))], [{ tool: 'unit_history', record: '...', cursor: '...' }, 'as written']);
    const next = (more: Record<string, unknown>, cursor: readonly unknown[]) => step(more.type === undefined ? 'entity' : 'records', { ...more, cursor }, { error: 'TEST' }), of = { tag: NAME, list: 'records' }, table = { type: 'table_line', where: { contains: NAME } };
    const page = step('read', { doc: DOC, page: 1 }, { document: DOC, page: 1, passages: [{ passage: 9, table: 1, lines: [`4: Stall 4 | ${PLACE} | 67`] }] });
    assert.deepEqual([call(next(of, record('raised')), theirs), call(next({ ...of, list: 'passages' }, [DOC, 9]), page), call(next(table, [DOC, 1, 4]), page), call(next(table, [DOC, 1, 5]), page)],
        [{ tool: 'entity', ...of, cursor: '...' }, { tool: 'entity', ...of, list: 'passages', cursor: '...' }, { tool: 'records', ...table, cursor: '...' }, 'as written']);
    // The lines of a unit that a computation finds stated twice, each by the unit's label and the list of its call; and a line by its document.
    const line = step('records', { type: 'table_line' }, { type: 'table_line', tables: [], rows: [{ document: DOC, table: 1, line: 4, cells: [PLACE, '67'] }] });
    const sum = (list: string, unitOf: string) => (kept: boolean) => ({ value: 0, public: true, lines: { [list]: { lines_taken: 0, first_cells_taken: [], units_stated_twice: [{ unit: unitOf, values: [{ document: kept ? DOC : '...', table: 1, line: kept ? 4 : '...', value: '67', day: null }] }],
        units_labelled_twice: [{ unit: unitOf, lines: [{ document: kept ? DOC : '...', table: 1, line: kept ? 4 : '...', value: '67', labels: ['x'], day: null, holds: 'taken' }] }] } } });
    const two = { op: 'match', left: { contains: STRANGER, value: 'Rent' }, right: { contains: NAME, value: 'Rent' } }, told = (asked: Record<string, unknown>, reply: unknown, ...by: readonly ToolStep[]) => untied([step('private', asked, reply), ...(by.length === 0 ? [line] : by)])[0];
    for (const [asked, reply] of [[{ op: 'sum', rows: { contains: NAME } }, sum('rows', 'Stall 4')], [{ op: 'sum', rows: { contains: 'Stall' } }, sum('rows', NAME)], [two, sum('right', 'Stall 4')]] as const) assert.deepEqual(told(asked, reply(true)), { call: 'as written', reply: reply(false) });
    assert.deepEqual(told(two, sum('left', 'Stall 4')(true))!.reply, sum('left', 'Stall 4')(true), 'the other list\'s');
    assert.deepEqual(told({ op: 'sum', rows: { contains: 'Stall' } }, sum('rows', NAME)(true), shown('elsewhere', `${PLACE} pays 67.`, DOC))!.reply, sum('rows', NAME)(false), 'a line of a document that the prompt writes with the tag left');
    assert.deepEqual(told({ op: 'sum', rows: { contains: 'Stall' } }, sum('rows', NAME)(true), line, shown('elsewhere', `${NAME} pays 67.`, DOC))!.reply, sum('rows', NAME)(false), 'a line that writes it, of a document that writes the name too');
});

// @lesson -- red with an address judged by the row that gives it alone (stepsUntied, `all`): what another step says of that row, or of what it leads to, ties the two as well; with an address held that two rows give, one of the
// name's and one of the tag left's, of a thing that says nothing of either, or the name's gone too (`given`); and with an address that ties nothing gone.
test('@lesson an address goes by all that the prompt says of its two ends; of two rows that lead to one thing that names neither, the tag left\'s loses it; and one that ties nothing stays', () => {
    const row = (statement: string, more: object = {}) => ({ id: record(statement), document: DOC, statement, closed_by: { document: LEASE, record: idOf('raised'), day: '2026-01-01' }, ...more }), search = (...records: readonly object[]) => step('record_search', { query: 'rents' }, { records });
    const led = (...steps: readonly ToolStep[]) => (untied(steps)[0]!.reply as { records: ReadonlyArray<{ closed_by: { record: string; document: string } }> }).records.map(({ closed_by }) => [closed_by.record, closed_by.document].map((to) => to !== '...'));
    const [KEPT, GONE] = [[true, true], [false, false]], [mine, nobodys] = [`${NAME} pays 67.`, 'The rent is 67.'].map((statement) => shown('raised', statement)) as [ToolStep, ToolStep], [ofName, ofTag, ofNobody] = [NAME, PLACE, STRANGER].map((tag) => row(`${tag} pays 60.`)) as [object, object, object];
    // Either way; with its document, though the prompt writes the name in it; and of what the row itself writes, by that.
    assert.deepEqual([led(search(ofTag), mine), led(search(ofTag), theirs), led(search(ofName), theirs, shown('elsewhere', `${NAME} pays 50.`)), led(search(row(`${NAME} and ${PLACE} pay 60.`)), theirs)], [[GONE], [KEPT], [GONE], [KEPT]]);
    // By who asked for what it leads to, or a path reached it through; and by who asked for the row, whichever step shows it: a record, a passage, a unit, a fragment of one.
    const asked = (tag: string, id: string, list = 'records') => step('entity', { tag, list }, { tag, list, [list]: list === 'records' ? [{ id: record(id), document: null, statement: 'It is let.' }] : [{ document: DOC, passage: 1, text: 'It is let.' }] });
    const path = (through: string) => step('graph', { start: STRANGER, depth: 2 }, { start: STRANGER, hops: [{ depth: 1, shown: [{ record: record('met'), statement: `${STRANGER} met ${through}.`, via: [STRANGER] }] }, { depth: 2, shown: [{ record: record('raised'), statement: 'It is let.', via: [through] }] }] });
    assert.deepEqual([led(search(ofTag), asked(NAME, 'raised')), led(search(ofName), asked(PLACE, 'raised')), led(search(ofTag), path(NAME)), led(search(ofName), path(PLACE)), led(search(ofName), path(NAME))], [[GONE], [GONE], [GONE], [GONE], [KEPT]]);
    const bare = row('It is let.'), lists = { unit: { berth: '4' }, front: {}, earlier: { count: 1, newest: [record('raised')] } }, ofUnit = (where: object) => step('records', { type: 'event', ...where }, { type: 'event', rows: [lists] });
    assert.deepEqual([led(search(bare), theirs), led(search(bare), theirs, asked(NAME, 'It is let.'))], [[KEPT], [GONE]]);
    const first = (...steps: readonly ToolStep[]) => untied(steps)[0]!.reply === steps[0]!.reply, passage = step('search', { query: 'rents' }, { rows: [{ documentId: DOC, ordinal: 1, text: 'It is let.', undecided: [{ field: 'rent', value: '67', by: LEASE, record: record('raised') }] }] });
    const piece = step('entity', { tag: STRANGER, list: 'records' }, { tag: STRANGER, list: 'records', records: [], part: { row: bare.id, from: 0, characters: 999, text: JSON.stringify(bare).slice(0, -1) } });
    assert.deepEqual([first(ofUnit({}), theirs), first(ofUnit({}), theirs, ofUnit({ where: { participant: NAME } })), first(passage, theirs), first(passage, theirs, asked(NAME, '', 'passages')), first(piece, theirs), first(piece, theirs, asked(NAME, 'It is let.'))], [true, false, true, false, true, false]);
    // Two rows and one thing: that no step shows, that names neither; that names one, which says whose it is by itself; and a document alone, which many are closed by.
    assert.deepEqual([led(search(ofName, ofTag, ofNobody)), led(search(ofName, ofTag, ofNobody), nobodys), led(search(ofName, ofTag), theirs), led(search(ofName, ofTag), mine)], [[KEPT, GONE, KEPT], [KEPT, GONE, KEPT], [GONE, KEPT], [KEPT, GONE]]);
    const apart = [NAME, PLACE].map((tag, i) => row(`${tag} pays 60.`, { closed_by: { document: LEASE, record: idOf(`closer ${i}`), day: '2026-01-01' } }));
    assert.deepEqual([led(search(...apart)), led(search(apart[0]!), shown('elsewhere', `${PLACE} pays 67.`)), led(search(apart[0]!), shown('elsewhere', `${NAME} pays 67.`))], [[KEPT, KEPT], [[true, false]], [KEPT]]);
    assert.deepEqual(led(search(row(`${NAME} and ${PLACE} pay 60.`)), search({ id: record('raised'), document: DOC, statement: `${NAME} and ${PLACE} pay 67.` })), [KEPT], 'what it leads to writes both, as it does');
    // Of two marked names, a call that goes whole for the one says nothing of the other.
    const names = [MARKED, { tags: [SECOND], identities: [D] }], whole = step('graph', { start: SECOND }, { start: SECOND, hops: [{ depth: 1, shown: [{ record: record('raised'), statement: 'It is let.', via: [SECOND] }, { record: record('sold'), statement: `${SECOND_PLACE} sold it.`, via: [SECOND] }] }] });
    const second = step('record_search', { query: 'rents' }, { records: [row(`${SECOND_PLACE} pays 60.`)] });
    assert.equal(untied([second, whole], {}, names)[0]!.reply, second.reply);
});

// @lesson -- red with a record that a path reached past its first step taken for the name's (stepsUntied): the call that asked for the tag left of it goes, and ties nothing; red with a path not looked at again once the
// name's records are known: one of them reached through the tag left says whose tag it is; and with what is left of a call for both, the name, not read as a call for the name, or a call that goes read so.
test('@lesson what a path reaches past its first step is not the name\'s; a record of the name\'s that a path reached through a tag of it left ties the two; and so does one that a call for both brought', () => {
    const edge = (id: string, via: string, who = STRANGER) => ({ record: record(id), statement: 'They met.', participants: [[who, 'party']], via: [via] });
    const path = (start: string, first: object, second: object) => step('graph', { start, depth: 2 }, { start, depth: 2, hops: [{ depth: 1, from: 1, records: 1, shown: [first] }, { depth: 2, from: 1, records: 1, shown: [second] }] });
    const asked = (tag: string, id: string) => step('entity', { tag, list: 'records' }, { tag, list: 'records', total: 1, returned: 1, complete: true, records: [{ id: record(id), document: null, statement: 'They met.' }] });
    const calls = (...steps: readonly ToolStep[]) => untied(steps).map((one) => one!.call), ofName = path(NAME, edge('near', NAME), edge('far', STRANGER));
    assert.deepEqual([calls(ofName, asked(OTHER, 'far')), calls(ofName, asked(OTHER, 'near'))], [['as written', 'as written'], ['as written', null]]);
    // Whose record it is stands in another step's call alone, before the path or after it.
    const [through, hers] = [path(STRANGER, edge('near', STRANGER), edge('far', OTHER)), asked(NAME, 'far')];
    assert.deepEqual([calls(hers, through), calls(through, hers), calls(through, asked(NAME, 'near')), calls(through)], [['as written', null], [null, 'as written'], ['as written', 'as written'], ['as written']]);
    const both = step('records', { type: 'event', where: { mentions: OTHER, participant: NAME } }, { type: 'event', rows: [{ unit: { berth: '4' }, front: {} }] }), theirs = step('records', { type: 'event', where: { participant: PLACE } }, both.reply);
    assert.deepEqual(calls(both, theirs), [{ tool: 'records', type: 'event', where: { '...': '...', participant: NAME } }, { tool: 'records', type: 'event', where: { '...': '...' } }]);
    // What a call that goes brought is nobody's: no word is left of who asked for it.
    const gone = step('entity', { tag: NAME, list: 'records' }, { tag: NAME, list: 'records', total: 2, returned: 2, complete: true, records: [{ id: record('sold'), document: null, statement: `${PLACE} sold it.` }, { id: record('met'), document: null, statement: 'They met.' }] });
    assert.deepEqual(calls(gone, asked(OTHER, 'met')), [null, 'as written']);
});

// @lesson -- red with a tag left gone from somebody else's list that says nothing of the name (stepsUntied, `besideName`), or staying there beside the name, in the list, by its cursor, or because the name's own
// list has that somebody: the two are then the same somebody's.
test('@lesson somebody else\'s list keeps a tag left of the name, but where the name is theirs too, by that list or by its own', () => {
    const summary = (tag: string, ...others: readonly string[]) => step('entity', { tag }, { tag, found: true, places: [], places_total: 0, roles: [], roles_total: 0, note: 'TEST', written_as_one_with: others.map((other) => ({ tag: other, passages: 1, records: 0 })) });
    const listed = (...steps: readonly ToolStep[]) => (untied(steps)[0]!.reply as EntityReply).written_as_one_with!.map((form) => ('tag' in form ? form.tag : form.word));
    assert.deepEqual([listed(summary(STRANGER, PLACE)), listed(summary(STRANGER, PLACE, NAME)), listed(summary(STRANGER, PLACE), summary(NAME, STRANGER)), listed(summary(STRANGER, PLACE), summary(SECOND, STRANGER))], [[PLACE], [NAME], [], [PLACE]]);
    const page = (cursor: string) => step('entity', { tag: STRANGER, list: 'candidates' }, { tag: STRANGER, list: 'candidates', total: 9, returned: 1, complete: false, next_cursor: [0, cursor], candidates: [{ tag: PLACE, shares: 'surname', sign: 'TEST' }] });
    assert.deepEqual([page(NAME), page(PLACE)].map((one) => { const { candidates, next_cursor } = untied([one])[0]!.reply as { candidates: unknown[]; next_cursor?: unknown }; return [candidates.length, next_cursor]; }), [[0, [0, NAME]], [1, [0, PLACE]]]);
    const start = (tag: string) => step('graph', { start: tag }, { start: tag, hops: [], written_as_one_with: [{ tag: OTHER, records: 1, read_here: 0 }] });
    assert.deepEqual([untied([start(STRANGER), summary(NAME, STRANGER)])[0]!.reply, untied([start(STRANGER), summary(NAME)])[0]!.reply].map((reply) => (reply as GraphReply).written_as_one_with!.length), [0, 1]);
});

// @lesson -- red with a call that asked for both cut to the name alone (leftOut): 127, of the lines of both, reads as the name's lines' sum. Red with a tag of the call left in what is told of it: the name's
// other one, or another's, which may stand for a word of the model's own; with a filter that is left out named, or gone without a word; and with a result, or what it was made of, gone with the call.
test('@lesson a computation keeps its result and what it is a result of: of a call that names both writings, the name and that there is more; so does any call for both; one whose rows tie says that it asked for less than it shows', () => {
    const sum = (rows: unknown) => ({ op: 'sum', rows }), lines = { rows: { lines_taken: 2, first_cells_taken: ['60', '67'], lines_note: 'TEST' } }, result = { value: 127, public: true, lines };
    const told = (call: Record<string, unknown>, reply: unknown) => released(step('private', call, reply))!;
    assert.deepEqual(told(sum({ contains_any: ['Stall', NAME, PLACE, STRANGER], cell: { [OTHER]: 'x', Paid: 'yes' }, value: 'Rent' }), result), { call: { tool: 'private', op: 'sum', rows: { contains_any: ['Stall', NAME, '...', '...'], cell: { '...': '...', Paid: 'yes' }, value: 'Rent' } }, reply: result });
    assert.deepEqual(told({ op: 'match', left: { contains: NAME, value: 'Rent' }, right: { contains: [PLACE, OTHER], value: 'Paid' } }, { rows: [], public: true }).call, { tool: 'private', op: 'match', left: { contains: NAME, value: 'Rent' }, right: { '...': '...', value: 'Paid' } });
    const labelled = { rows: [{ id: `${DOC}/1/2`, label: OTHER, value: '5' }], public: true, rows_total: 9, rows_note: 'TEST', lines };
    assert.deepEqual(told(sum({ contains_any: ['Stall', NAME], value: 'Rent' }), labelled), { call: { tool: 'private', op: 'sum', rows: { '...': '...', value: 'Rent' } }, reply: labelled }, 'its rows are the tag\'s left: no word of what they share');
    const handle = { result: `[RESULT_${C}_1]`, kind: 'number', of: 3, note: 'cite it', lines };
    assert.deepEqual(told({ op: 'sum', values: [NAME, PLACE, 3] }, handle), { call: { tool: 'private', op: 'sum', values: [NAME, '...', 3] }, reply: handle });
    const both = { type: 'payment', total: 2, returned: 1, complete: false, rows: [{ unit: { name: 'rent' } }] };
    assert.deepEqual(released(step('records', { type: 'payment', where: { mentions: OTHER, participant: NAME, event_in: '2026-01-01' } }, both)), { call: { tool: 'records', type: 'payment', where: { '...': '...', participant: NAME, event_in: '2026-01-01' } }, reply: both });
});

// @lesson -- red with a step that ties nothing changed (stepsUntied): the answer loses what it needs, whose rows they are above all; and with two marked names read as one, where a row of the one writes the
// other's tag that is left.
test('@lesson a step that ties no name shown to a tag left is the step itself, its reply the very one: asked of the name where each row that writes another of its tags writes it too, of the tag left alone, of somebody else, of no name', () => {
    const row = (statement: string) => ({ id: record(statement), statement });
    const as = [step('records', { type: 'event', where: { participant: NAME } }, { type: 'event', total: 1, rows: [{ unit: { name: 'the fair' }, front: {} }] }), step('entity', { tag: STRANGER }, { tag: STRANGER, places: [{ document: DOC }], likely_same_entity: [{ tag: NAME }] }),
        step('entity', { tag: NAME, list: 'records' }, { tag: NAME, list: 'records', records: [row(`${NAME} signed.`), row(`${NAME} and ${PLACE} met.`)] }), step('records', { type: 'event' }, { type: 'event', rows: [{ unit: { by: OTHER } }, { unit: { by: NAME } }] }),
        step('records', { type: 'event', where: { participant: OTHER } }, { type: 'event', total: 1, rows: [{ unit: { by: OTHER } }] }), step('private', { op: 'sum', rows: { contains: OTHER } }, { result: `[RESULT_${A}_1]` }), step('entity', { tag: OTHER, list: 'records' }, { error: `no such tag ${OTHER}` }),
        step('read', { doc: DOC, page: 1 }, { document: DOC, passages: [{ passage: 1, text: `${NAME} (${OTHER})` }] }), step('private', { op: 'sum', rows: { contains: NAME } }, { result: `[RESULT_${A}_1]` }), step('graph', { start: OTHER }, { start: OTHER, hops: [{ depth: 1, shown: [{ record: record('x'), participants: [{ tag: OTHER }], via: [OTHER] }] }] }),
        step('entity', { tag: OTHER, list: 'records' }, { tag: OTHER, list: 'records', records: [row(`${NAME} met ${OTHER}.`)] }), step('records', {}, 'no reply')];
    for (const one of as) {
        const told = released(one)!;
        assert.deepEqual([told.call, told.reply === one.reply], ['as written', true], JSON.stringify(one.call));
    }
    const theirs = { start: STRANGER, written_as_one_with: [{ tag: NAME }, { tag: OTHER }, { word: 'QF' }], hops: [{ depth: 1, shown: [{ record: record('x'), statement: `${PLACE} met ${STRANGER}.`, via: [STRANGER] }] }] };
    assert.deepEqual(released(step('graph', { start: STRANGER }, theirs)), { call: 'as written', reply: { ...theirs, written_as_one_with: [{ tag: NAME }, { word: 'QF' }], written_as_one_with_total: 3 } });
    // Two names: each its own tags.
    const names = [MARKED, { tags: [SECOND], identities: [D] }], brought = (text: string) => ({ tag: SECOND, list: 'records', records: [row(text)] });
    const asked = (text: string) => untied([step('entity', { tag: SECOND, list: 'records' }, brought(text))], {}, names)[0]!.call;
    assert.deepEqual([asked(`${PLACE} signed.`), asked(`${SECOND_PLACE} signed.`)], ['as written', null]);
    const mixed = { type: 'event', where: { participant: SECOND, mentions: NAME } };
    assert.deepEqual(untied([step('records', mixed, { type: 'event', rows: [{ unit: { by: PLACE }, front: {} }] })], {}, names)[0]!.call, { tool: 'records', type: 'event', where: { participant: SECOND, '...': '...' } });
});
