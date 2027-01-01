// The call tool.mask (calls/toolMask.ts) on an opened tool's sealed envelope: each member of its call held to its kind by the payload's
// reader and read by it -- an identity a tag as written or a name masked, words masked as a question, a name of the catalog's held to the
// catalog handed in, the rest as written once held to its grammar --; the Spaces it names handed back as written, the core's to decide; the
// admission of the tool's own operation, its consent and its payload read strictly by its entry; the texts' bound before the model; the
// reader of the channel's body, its vocabulary present exactly where the tool may mask, its catalog exactly where the call names the
// catalog, and the channel's reader of the answer. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXIT_FAMILIES, OPENED_TOOLS, OPENED_TOOL_NAMES, TOOL_MOST_TEXTS, isToolMaskAnswer, toolMasks, type OpenedToolName } from '../../../../packages/masker-wire/src/index.ts';
import { spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { nameOf, nerDouble, type NerDoubleCall } from '../ner/testing/nerDouble.ts';
import { readToolMask } from '../server/readers.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { keyTagEntry, keyWordEntry, maskedTextEntries } from '../tags/vocabulary.ts';
import type { QuestionCallDeps } from './questionMask.ts';
import { MalformedCall, MaskerRefused } from './refusal.ts';
import { random, sealedWorld, SPACE, SUBJECT, wireWrap, WORKSPACE, type World } from './testing/world.ts';
import { toolMask, type ToolMaskCall } from './toolMask.ts';
import { createTurns } from './turns.ts';

const NAMES = [nameOf('Corvina Haldane', 'PERSON'), nameOf('Varnholt Mills', 'ORGANIZATION')];
const deps = (world: World, calls: NerDoubleCall[] = []) => {
    const ner = nerDouble({ names: NAMES });
    const counted = { ...ner, detect: (texts: readonly string[], signal: AbortSignal) => { calls.push({ kind: 'detect', texts }); return ner.detect(texts, signal); } };
    return { custody: world.custody, clock: world.clock, ner: counted, random, turns: createTurns(1, 8) };
};
const codeOf = (promise: Promise<unknown>) => promise.then(() => 'answered', (e: unknown) => (e instanceof MaskerRefused ? e.code : String(e)));
const TAG = /^\[PERSON_[0-9a-f]{16}\]$/u;
const DOC = `doc_${'5'.repeat(32)}`;
/** A cursor as a reply writes one: a record's key, its Space and its id. */
const CURSOR = [SPACE, '6'.repeat(32)];

/** The one tool whose call names the catalog, which the core reads for it and hands the masker. */
const namesTheCatalog = (tool: OpenedToolName) => tool === 'records';
/** The catalog as the core hands it: an agreement's fields, every version's, and a lease's. */
const CATALOG: ReadonlyMap<string, ReadonlySet<string>> = new Map([
    ['agreement', new Set(['parties', 'object', 'terms', 'amount', 'holder'])], ['lease_note', new Set(['tenant', 'rent'])],
]);

/** A Space a call names beside the envelope's. */
const OTHER = spaceIdOf('archive');

/** An opened tool's call of this world: its envelope's op the tool's, its context's operation too, its vocabulary and catalog as the core sends them. */
function toolCall(world: World, tool: OpenedToolName, payload: unknown, header: Readonly<Record<string, unknown>> = {}): ToolMaskCall {
    const call = world.questionCall({}, { header: { op: tool, ...header }, payload });
    return {
        ...call, context: { ...call.context, operation: tool }, vocabulary: toolMasks(tool) ? call.vocabulary : null, catalog: namesTheCatalog(tool) ? CATALOG : null,
    };
}

test('@lesson an identity written as a name is masked as a question, one written as a tag passes as written; the rest of the call as it came', async () => {
    const world = await sealedWorld();
    const calls: NerDoubleCall[] = [];
    const named = await toolMask(toolCall(world, 'entity', { spaces: [SPACE], tag: 'Corvina Haldane', list: 'records', cursor: CURSOR }), deps(world, calls), new AbortController().signal);
    assert.ok(isToolMaskAnswer(named.answer), 'the channel\'s strict reader takes it');
    const tag = named.answer.call.tag as string;
    assert.match(tag, TAG);
    assert.deepEqual([named.answer.call.list, named.answer.call.cursor, named.answer.spaces, named.counts.texts], ['records', CURSOR, [SPACE], 1]);
    assert.ok(!JSON.stringify(named.answer).includes('Corvina') && !JSON.stringify(named.answer).includes('Haldane'));
    const read = calls.length;
    const where = { participant: ` ${tag}`, doc: [DOC], event_in: ['2024-01-01', '2024-12-31'], page: [2] };
    const written = await toolMask(toolCall(world, 'records', { spaces: [SPACE], type: 'agreement', where }), deps(world, calls), new AbortController().signal);
    assert.deepEqual(written.answer.call, { type: 'agreement', where }, 'a tag as written, the rest as it came');
    assert.deepEqual([written.counts.texts, calls.length], [0, read], 'no masking, the model not called');
});

// @lesson -- red with an identity handed on as its masking wrote it (toolMask.ts): a name the model does not take for one identity, or
// takes in part, would reach the core in clear, where the tool only refuses it.
test('@lesson an identity the masking makes no whole tag of is handed on as no text, never as written: a name the model misses, one it takes in part', async () => {
    const world = await sealedWorld();
    for (const [what, name] of [['a name the model misses', 'Odile Brecknell'], ['a name taken in part', 'Varnholt Mills Holdings of Tesk']] as const) {
        const { answer } = await toolMask(toolCall(world, 'entity', { spaces: [SPACE], tag: name }), deps(world), new AbortController().signal);
        assert.equal(answer.call.tag, '', what);
        assert.ok(!JSON.stringify(answer).includes('Brecknell') && !JSON.stringify(answer).includes('Tesk'), what);
    }
    const { answer } = await toolMask(toolCall(world, 'records', { spaces: [SPACE], type: 'agreement', where: { participant: 'Odile Brecknell', contains: { terms: 'Odile Brecknell' } } }),
        deps(world), new AbortController().signal);
    const where = answer.call.where as { participant: string; contains: { terms: string } };
    assert.equal(where.participant, '', 'a participant is an identity');
    assert.equal(where.contains.terms, 'Odile Brecknell', 'a clear filter\'s words stay the question\'s contract: masked where the model takes them');
});

test('@lesson records: the names and words of "where" masked wherever they stand, a role and a column\'s name among them; its ids, days, numbers and fields\' names as written; a field written as a filter masked all the same', async () => {
    const world = await sealedWorld();
    const where = {
        doc: [DOC], participant: 'Corvina Haldane', mentions: 'Varnholt Mills', role: 'Corvina Haldane', event_in: '2024-03-01', page: [2], table: 1,
        field: { object: 'the mill of Varnholt Mills', amount: 4500 }, contains: { terms: 'Corvina Haldane' }, cell: { Party: ['Corvina Haldane', 'Varnholt Mills'] },
        holder: 'Corvina Haldane',
    };
    const { answer, counts } = await toolMask(toolCall(world, 'records', { spaces: [SPACE], type: 'agreement', where, cursor: CURSOR }), deps(world), new AbortController().signal);
    const masked = answer.call.where as typeof where;
    const person = masked.participant;
    assert.match(person, TAG);
    assert.match(masked.mentions, /^\[ORGANIZATION_[0-9a-f]{16}\]$/u);
    const firm = masked.mentions;
    assert.deepEqual(masked, {
        doc: [DOC], participant: person, mentions: firm, role: person, event_in: '2024-03-01', page: [2], table: 1,
        field: { object: `the mill of ${firm}`, amount: 4500 }, contains: { terms: person }, cell: { Party: [person, firm] }, holder: person,
    });
    assert.deepEqual([answer.call.type, answer.call.cursor, counts.texts], ['agreement', CURSOR, 9], 'nine texts: the cell\'s column among them');
    for (const word of ['Corvina', 'Haldane', 'Varnholt', 'Mills']) assert.ok(!JSON.stringify(answer).includes(word), word);
});

// @lesson -- red with a filter's value masked with no word of its field (toolMembers.ts, walk; toolMask.ts, take), or under another type's or
// field's: a code that every row of a key shows asked under a tag that none holds, or a hidden one asked in clear.
test('@lesson a filter\'s value is masked as the rows of the field that asks it write it, by the type the call names: in "field", in "contains" by field, in a filter a field names, and in a cell by its column; an identity, a role and a line\'s words as a question', async () => {
    const world = await sealedWorld();
    const keys = world.custody.openRoot(WORKSPACE, world.root);
    const code = 'LB-1042';
    const read: QuestionCallDeps = { ...deps(world), ner: nerDouble({ names: [{ surface: code, category: 'driving_licence' }] }) };
    const vocabulary = { entries: new Set(maskedTextEntries(keys, 'Code: #435').vocabulary.entries), keys: new Set([keyWordEntry(keys, { type: 'agreement', field: 'terms' }, code, true)]), ids: new Set<string>() };
    const ask = async (type: string, where: unknown) => (await toolMask({ ...toolCall(world, 'records', { spaces: [SPACE], type, where }), vocabulary }, read, new AbortController().signal)).answer.call.where;
    const tag = (await ask('agreement', { role: code }) as { role: string }).role;
    assert.match(tag, /^\[IDENTIFIER_[0-9a-f]{16}\]$/u, 'as a question');
    assert.deepEqual(await ask('agreement', { field: { terms: code, object: code }, contains: { terms: code, object: code }, terms: code, holder: code, role: code }),
        { field: { terms: code, object: tag }, contains: { terms: code, object: tag }, terms: code, holder: tag, role: tag });
    assert.deepEqual(await ask('lease_note', { field: { tenant: code } }), { field: { tenant: tag } }, 'another type\'s');
    const lines = { ...read, ner: nerDouble({ names: [{ surface: '#435', category: 'username' }] }) };
    const cells = await toolMask({ ...toolCall(world, 'records', { spaces: [SPACE], type: 'table_line', where: { cell: { Code: ['#435', '7'], Part: '#435' }, contains: '#435' } }), vocabulary }, lines, new AbortController().signal);
    const { cell, contains } = cells.answer.call.where as { cell: { Code: unknown; Part: string }; contains: string };
    assert.deepEqual(cell.Code, ['#435', '7'], 'shown on its column\'s line');
    assert.deepEqual([cell.Part, contains].map((text) => /^\[IDENTIFIER_[0-9a-f]{16}\]$/u.test(text)), [true, true]);
});

// @lesson -- red with "contains" asked as a whole value is, or "field" as a part (toolMembers.ts, walk): a row whose key shows the name within
// a longer value is lost to the first, and every row under the name's tag to the second.
test('@lesson a name that a key\'s rows hold under a tag, and other texts show, is asked under the tag in "field" and in a filter a field names; in "contains", which asks a part of a value, as a question', async () => {
    const world = await sealedWorld();
    const keys = world.custody.openRoot(WORKSPACE, world.root);
    const name = 'Corvina', id = identify(keys, 'LOCATION', canonicalName(name, 'LOCATION')).id;
    const entries = new Set(maskedTextEntries(keys, 'Corvina is out').vocabulary.entries);
    const ofKeys = new Set([keyTagEntry(keys, { type: 'agreement', field: 'terms' }, { type: 'LOCATION', id }, name, true)]);
    const read: QuestionCallDeps = { ...deps(world), ner: nerDouble({ names: [{ surface: name, category: 'person' }] }) };
    const where = { field: { terms: name }, terms: name, contains: { terms: name } };
    const { answer } = await toolMask({ ...toolCall(world, 'records', { spaces: [SPACE], type: 'agreement', where }), vocabulary: { entries, keys: ofKeys, ids: new Set() } }, read, new AbortController().signal);
    const tag = `[LOCATION_${id}]`;
    assert.deepEqual(answer.call.where, { field: { terms: tag }, terms: tag, contains: { terms: name } });
});

/** A world whose summary holds two names that no text shows and no model reads, past those it shows most: their tags, and `ask`, a tool's call masked. */
async function rareNames() {
    const world = await sealedWorld(), keys = world.custody.openRoot(WORKSPACE, world.root), calls: NerDoubleCall[] = [];
    const held = (['Quill Bay', 'Rose Quay'] as const).map((name) => identify(keys, 'LOCATION', canonicalName(name, 'LOCATION')).id) as [string, string];
    const vocabulary = { entries: new Set<string>(), keys: new Set<string>(), ids: new Set(held), names: { types: new Map(held.map((id) => [id, 'LOCATION' as const])), first: new Set<string>() } };
    const ask = async (tool: OpenedToolName, call: Readonly<Record<string, unknown>>) =>
        (await toolMask({ ...toolCall(world, tool, { spaces: [SPACE], ...call }), vocabulary }, deps(world, calls), new AbortController().signal)).answer.call;
    return { bay: `[LOCATION_${held[0]}]`, quay: `[LOCATION_${held[1]}]`, ask, calls };
}

// @lesson -- red with a text that the store looks for inside another told the rare names (toolMembers.ts, walk and stepMember, `within`; questionMask.ts, maskQuestionTexts): beside
// a firm called Pay, `contains` with `pay` asks the firm's tag, and loses `payment`; red with a whole value, or a column's name, asked by the letters too, which its rows hide.
test('@lesson a rare name is asked by its letters where the store looks for a text inside another -- a part of a field, words of a line, a cell\'s --, by a filter and in a computation alike; by its tag where it is asked whole', async () => {
    const { bay, quay, ask } = await rareNames();
    const where = async (type: string, filter: Readonly<Record<string, unknown>>) => (await ask('records', { type, where: filter })).where;
    for (const filter of [{ contains: { terms: 'quill bay' } }, { contains: { terms: 'the Quill Bay lease' } }]) assert.deepEqual(await where('agreement', filter), filter);
    for (const filter of [{ contains: 'Quill Bay' }, { contains: ['Quill Bay', 'rent'] }, { contains_any: 'Quill Bay' }, { contains_any: ['quill bay', 'rent'] }]) assert.deepEqual(await where('table_line', filter), filter);
    assert.deepEqual(await where('table_line', { cell: { 'Rose Quay': 'Quill Bay', Place: ['Quill Bay', 'depot'] } }), { cell: { [quay]: 'Quill Bay', Place: ['Quill Bay', 'depot'] } });
    const lines = { contains: 'Quill Bay', contains_any: ['Quill Bay', 'rent'], cell: { 'Rose Quay': 'Quill Bay' }, value: 'Rose Quay', label: ['Rose Quay', 1], distinct: 'Rose Quay' };
    for (const step of [{ op: 'sum', rows: lines }, { op: 'match', left: lines, right: lines }]) {
        const { op, ...of } = step, asked = { ...lines, cell: { [quay]: 'Quill Bay' }, value: quay, label: [quay, 1], distinct: quay };
        assert.deepEqual((await ask('private', { steps: [step] })).steps, [{ op, ...Object.fromEntries(Object.keys(of).map((key) => [key, asked])) }]);
    }
    assert.deepEqual((await ask('private', { steps: [{ op: 'sum', rows: { cell: { 'Rose Quay': ['Quill Bay', 'rent'] } } }] })).steps, [{ op: 'sum', rows: { cell: { [quay]: ['Quill Bay', 'rent'] } } }]);
    for (const [name, text] of [['participant', 'Quill Bay'], ['mentions', 'Quill Bay'], ['role', 'Quill Bay'], ['terms', 'Quill Bay'], ['terms', 'the Quill Bay lease']] as const) {
        assert.deepEqual(await where('agreement', { [name]: text }), { [name]: text.replace('Quill Bay', bay) }, name);
    }
    assert.deepEqual(await where('agreement', { field: { terms: 'Quill Bay' } }), { field: { terms: bay } });
    assert.deepEqual([(await ask('entity', { tag: 'Quill Bay' })).tag, (await ask('record_search', { query: 'Is Quill Bay open?' })).query], [bay, `Is ${bay} open?`]);
    const row = { id: 'Quill Bay', label: 'rent of Rose Quay', value: '12' };
    assert.deepEqual((await ask('private', { steps: [{ op: 'sum', rows: [row] }] })).steps, [{ op: 'sum', rows: [{ id: bay, label: `rent of ${quay}`, value: '12' }] }]);
});

// @lesson -- red with a rare name's tag sent beside its letters (questionMask.ts, maskQuestionTexts, `lettered`): a call that asks one field to be the name and another to hold it
// would tell the core which word the tag hides; red with the tag of another name of that call given up with it, or with the model reading each text twice (questionMask.ts, together).
test('@lesson a call that asks a rare name whole and within another text asks it by its letters in both, and any other name by its tag; the model reads each text once', async () => {
    const { bay, quay, ask, calls } = await rareNames();
    const where = { field: { terms: 'Quill Bay', object: 'Rose Quay' }, contains: { object: 'quill bay' }, holder: 'the Quill Bay lease', role: 'Rose Quay' };
    assert.deepEqual((await ask('records', { type: 'agreement', where })).where, { ...where, field: { terms: 'Quill Bay', object: quay }, role: quay });
    assert.deepEqual(calls.map(({ texts }) => [...texts!].sort()), [['Quill Bay', 'Rose Quay', 'quill bay', 'the Quill Bay lease']]);
    // An identity asked by letters is no whole tag: the tool refuses it by name.
    assert.deepEqual((await ask('records', { type: 'agreement', where: { participant: 'Quill Bay', contains: { terms: 'Quill Bay' } } })).where, { participant: '', contains: { terms: 'Quill Bay' } });
    const steps = [{ op: 'sum', rows: { contains: 'Quill Bay', value: 'Rent' } }, { op: 'sum', rows: [{ id: 'Quill Bay', label: 'Rose Quay', value: '12' }] }];
    assert.deepEqual((await ask('private', { steps })).steps, [steps[0], { op: 'sum', rows: [{ id: 'Quill Bay', label: quay, value: '12' }] }]);
    assert.deepEqual((await ask('records', { type: 'agreement', where: { field: { terms: 'Quill Bay' }, contains: { object: 'rent' } } })).where, { field: { terms: bay }, contains: { object: 'rent' } });
});

// @lesson -- red with tool.mask walking a clear call's families more than once for its presentation (toolMask.ts, exit.ts).
test('@lesson a clear call\'s presentation decided once: a read, and a call of records that names what the catalog does not hold, each walk the families once', async () => {
    const world = await sealedWorld();
    const clear = { consent: { mode: 'clear' }, rpk: world.reply.jwk };
    for (const [tool, payload] of [['read', { spaces: [SPACE], doc: DOC, page: 3 }], ['records', { spaces: [SPACE], type: 'corvina_haldane' }]] as const) {
        let reads = 0;
        const call = toolCall(world, tool, payload, clear);
        const policy = { get forbidden() { reads += 1; return ['PERSON' as const]; }, released: [], key: null, app: null, host: null };
        const { answer } = await toolMask({ ...call, context: { ...call.context, policy } }, deps(world), new AbortController().signal);
        assert.equal(reads, EXIT_FAMILIES.length, `${tool}: the families walked once`);
        assert.deepEqual(answer.presentation.requested === 'app_encrypted.v1' ? answer.presentation.families.PERSON : null, { exit: 'forbidden', by: ['project'] }, tool);
    }
});

test('@lesson read holds no clear text: opened and handed back as written, no vocabulary sent, the model never called; record_search\'s question masked', async () => {
    const world = await sealedWorld();
    const calls: NerDoubleCall[] = [];
    const page = await toolMask(toolCall(world, 'read', { spaces: [SPACE], doc: DOC, page: 3, cursor: [4] }), deps(world, calls), new AbortController().signal);
    assert.deepEqual([page.answer.call, page.counts, calls.length], [{ doc: DOC, page: 3, cursor: [4] }, { texts: 0, readings: 0, masked: 0 }, 0]);
    const nearest = await toolMask(toolCall(world, 'record_search', { spaces: [SPACE], query: 'Where did Corvina Haldane work?' }), deps(world, calls), new AbortController().signal);
    assert.match(nearest.answer.call.query as string, /^Where did \[PERSON_[0-9a-f]{16}\] work\?$/u);
    assert.deepEqual([nearest.counts.texts, nearest.counts.masked], [1, 1]);
});

// @lesson -- red with a member read as written whatever it holds (envelope/payload.ts, readToolPayload): it holds that a name written where
// a document's id, a type's name, a day or a cursor belongs never reaches the core, and that a role's words are masked.
test('@lesson a name where a document\'s id, a type\'s or a field\'s name, a day, a number, a choice or a cursor belongs is refused before the model, the call\'s payload refusal; a role is words, masked; the controls pass', async () => {
    const world = await sealedWorld();
    const calls: NerDoubleCall[] = [];
    const d = deps(world, calls);
    const run = (tool: OpenedToolName, payload: Readonly<Record<string, unknown>>) => codeOf(toolMask(toolCall(world, tool, { spaces: [SPACE], ...payload }), d, new AbortController().signal));
    const NAME = 'Corvina Haldane';
    for (const [what, tool, payload] of [
        ['a type', 'records', { type: NAME }], ['a document of the filter', 'records', { type: 'agreement', where: { doc: NAME } }],
        ['a document among the filter\'s', 'records', { type: 'agreement', where: { doc: [DOC, NAME] } }], ['the document read', 'read', { doc: NAME, page: 1 }],
        ['a day', 'records', { type: 'agreement', where: { event_in: NAME } }], ['a page', 'records', { type: 'table_line', where: { page: NAME } }],
        ['a choice', 'entity', { tag: 'x', list: NAME }], ['a cursor', 'entity', { tag: 'x', cursor: [NAME] }], ['a read\'s cursor', 'read', { doc: DOC, page: 1, cursor: [SPACE, NAME] }],
        ['a field\'s name', 'records', { type: 'agreement', where: { field: { [NAME]: 'x' } } }], ['a filter\'s name', 'records', { type: 'agreement', where: { [NAME]: 'x' } }],
    ] as const) assert.equal(await run(tool, payload), 'payload_invalid', what);
    assert.equal(calls.length, 0, 'none of them reached the model');
    // The controls: a document's id, a type of the catalog's form, a day, a page, a choice and a cursor as the replies write them, as written.
    for (const [tool, payload] of [['records', { type: 'agreement', where: { doc: DOC, event_in: ['2024-01-01', '2024-01-31'], holder: 'x' }, cursor: CURSOR }],
        ['records', { type: 'table_line', where: { page: [1, 2], table: 1 } }], ['read', { doc: DOC, passage: 4, cursor: [4, 120, 'abcdef0123456789'] }],
        ['entity', { tag: 'x', list: 'candidates', cursor: [0, '[PERSON_0123456789abcdef]'] }]] as const) assert.equal(await run(tool, payload), 'answered', tool);
    const role = await toolMask(toolCall(world, 'records', { spaces: [SPACE], type: 'agreement', where: { role: NAME } }), d, new AbortController().signal);
    assert.match((role.answer.call.where as { role: string }).role, TAG, 'a role is words, masked as a question\'s');
    const word = await toolMask(toolCall(world, 'records', { spaces: [SPACE], type: 'agreement', where: { role: 'tenant' } }), d, new AbortController().signal);
    assert.deepEqual(word.answer.call.where, { role: 'tenant' }, 'the control: a role\'s word, no name in it');
});

// @lesson -- red with a record's member read as any list (envelope/payload.ts, toolMemberFault, `record`): it holds that a call names a
// record by a Space of its own and a record's id alone, so that a name written there never reaches the core.
test('@lesson unit_history: a record is a Space the call names and a record\'s id, as a reply writes it; any other value refused before the model, the call\'s payload refusal; the control as written', async () => {
    const world = await sealedWorld();
    const calls: NerDoubleCall[] = [];
    const run = (payload: Readonly<Record<string, unknown>>) => codeOf(toolMask(toolCall(world, 'unit_history', { spaces: [SPACE], ...payload }), deps(world, calls), new AbortController().signal));
    const id = 'a'.repeat(32);
    for (const [what, record] of [['a name for the id', [SPACE, 'Corvina Haldane']], ['a Space the call does not name', [OTHER, id]], ['a name for the Space', ['Corvina Haldane', id]],
        ['the id alone', id], ['a third item', [SPACE, id, id]], ['the two the other way', [id, SPACE]], ['an object', { space: SPACE, id }]] as const) {
        assert.equal(await run({ record }), 'payload_invalid', what);
    }
    assert.equal(await run({ cursor: [19_000, id, 1] }), 'payload_invalid', 'none named');
    assert.equal(calls.length, 0, 'none of them reached the model');
    const answered = await toolMask(toolCall(world, 'unit_history', { spaces: [SPACE], record: [SPACE, id], cursor: [19_000, id, 1] }), deps(world, calls), new AbortController().signal);
    assert.deepEqual([answered.answer.call, answered.counts.texts, calls.length], [{ record: [SPACE, id], cursor: [19_000, id, 1] }, 0, 0], 'the control: as written, nothing masked');
});

// @lesson -- red with an identity's member read by its items (envelope/payload.ts, toolMemberFault): it holds that an identity is one text,
// so that a name the model misses reaches the core as no text, whatever shape the call writes it in.
test('@lesson an identity is one text: written as a list or an object, refused before the model', async () => {
    const world = await sealedWorld();
    const calls: NerDoubleCall[] = [];
    const d = deps(world, calls);
    const run = (tool: OpenedToolName, payload: Readonly<Record<string, unknown>>) => codeOf(toolMask(toolCall(world, tool, { spaces: [SPACE], ...payload }), d, new AbortController().signal));
    for (const [what, tool, payload] of [
        ['entity\'s, a list', 'entity', { tag: ['Odile Brecknell'] }], ['entity\'s, an object', 'entity', { tag: { name: 'Odile Brecknell' } }],
        ['a participant, a list', 'records', { type: 'agreement', where: { participant: ['Odile Brecknell'] } }],
        ['a mention, an object', 'records', { type: 'agreement', where: { mentions: { who: 'Odile Brecknell' } } }],
    ] as const) assert.equal(await run(tool, payload), 'payload_invalid', what);
    assert.equal(calls.length, 0, 'none of them reached the model');
    assert.equal(await run('entity', { tag: 'Odile Brecknell' }), 'answered', 'the control: one text, handed on as no text where the model misses it');
});

test('@lesson the admission of a tool: its own operation alone, a search\'s consent and reply key, its payload read by its entry -- a member it does not name, one it requires missing, Spaces not the envelope\'s first --; past the texts\' bound refused before the model', async () => {
    const world = await sealedWorld();
    const calls: NerDoubleCall[] = [];
    const d = deps(world, calls);
    const run = (call: ToolMaskCall) => codeOf(toolMask(call, d, new AbortController().signal));
    const entity = (payload: unknown, header: Readonly<Record<string, unknown>> = {}) => toolCall(world, 'entity', payload, header);
    const sealedAs = (other: { readonly envelope: string; readonly proof: string }) => ({ ...entity({ spaces: [SPACE], tag: 'x' }), envelope: other.envelope, proof: other.proof });
    assert.equal(await run(sealedAs(world.questionCall({}, { header: { op: 'records' }, payload: { spaces: [SPACE], type: 'agreement' } }))), 'operation_mismatch', 'another tool\'s envelope');
    assert.equal(await run(sealedAs(world.questionCall())), 'operation_mismatch', 'a search\'s envelope');
    assert.equal(await run(entity({ spaces: [SPACE], tag: 'x' }, { rpk: undefined })), 'consent_invalid', 'no reply key');
    assert.equal(await run(entity({ spaces: [SPACE], tag: 'x', self: 'Corvina Haldane' })), 'payload_invalid', 'a member the entry does not name');
    assert.equal(await run(entity({ spaces: [SPACE], list: 'records' })), 'payload_invalid', 'its identity missing');
    assert.equal(await run(entity({ spaces: [OTHER, SPACE], tag: 'x' })), 'payload_invalid', 'the Spaces not the envelope\'s first');
    assert.equal(await run(entity({ tag: 'x' })), 'payload_invalid', 'no Spaces');
    const words = Array.from({ length: TOOL_MOST_TEXTS + 1 }, (_, i) => `word ${i}`);
    assert.equal(await run(toolCall(world, 'records', { spaces: [SPACE], type: 'table_line', where: { contains_any: words } })), 'content_too_long');
    assert.equal(await run(toolCall(world, 'records', { spaces: [SPACE], type: 'table_line', where: { contains_any: ['x'.repeat(2_000_000)] } })), 'content_too_long');
    assert.equal(calls.length, 0, 'none of them reached the model');
    assert.equal(await run(toolCall(world, 'records', { spaces: [SPACE], type: 'table_line', where: { contains_any: words.slice(1) } })), 'answered', 'the control: the most texts a call masks');
});

test('the channel\'s body of a tool: its operation an opened tool\'s, its vocabulary present where the tool may mask and none where it masks nothing, its catalog present where the call names it and none elsewhere, each type and field of its form once, and no member more', async () => {
    const world = await sealedWorld();
    const catalog = [{ type: 'agreement', fields: ['object', 'terms'] }];
    const wire = (call: ToolMaskCall): Record<string, unknown> => ({
        envelope: call.envelope, proof: call.proof, context: { ...call.context, policy: { locale: 'en', forbidden: [], released: [], key: null, app: null, host: null } }, roots: call.roots.map(wireWrap),
        knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: { version: 0, off: [] }, vocabulary: call.vocabulary === null ? null : { entries: [], keys: [], ids: [], types: '' }, catalog: call.catalog === null ? null : catalog,
    });
    for (const tool of OPENED_TOOL_NAMES) {
        const body = wire(toolCall(world, tool, { spaces: [SPACE] }));
        assert.equal(readToolMask(body).context.operation, tool);
        // The project's profile, read as every masking call reads it; none, or one of another form, the core's defect.
        assert.deepEqual(readToolMask({ ...body, profile: { version: 2, off: ['person'] } }).profile, { version: 2, off: ['person'] }, tool);
        for (const odd of [undefined, { version: 0, off: ['person'] }]) assert.throws(() => readToolMask({ ...body, profile: odd }), MalformedCall, `${tool}: ${JSON.stringify(odd)}`);
        const flipped = { ...body, vocabulary: body.vocabulary === null ? { entries: [], keys: [], ids: [], types: '' } : null };
        assert.throws(() => readToolMask(flipped), MalformedCall, `${tool}: its vocabulary ${toolMasks(tool) ? 'missing' : 'sent'}`);
        assert.throws(() => readToolMask({ ...body, catalog: body.catalog === null ? catalog : null }), MalformedCall, `${tool}: its catalog ${namesTheCatalog(tool) ? 'missing' : 'sent'}`);
    }
    const records = wire(toolCall(world, 'records', { spaces: [SPACE] }));
    assert.deepEqual([...readToolMask(records).catalog!.get('agreement')!], ['object', 'terms']);
    for (const [what, odd] of [['a type of no form', [{ type: 'An Agreement', fields: [] }]], ['a type twice', [...catalog, ...catalog]],
        ['a field of no form', [{ type: 'agreement', fields: ['Terms'] }]], ['a field twice', [{ type: 'agreement', fields: ['terms', 'terms'] }]],
        ['a member more', [{ type: 'agreement', fields: [], version: 1 }]]] as const) {
        assert.throws(() => readToolMask({ ...records, catalog: odd }), MalformedCall, what);
    }
    const search = wire(toolCall(world, 'entity', { spaces: [SPACE] }));
    assert.throws(() => readToolMask({ ...search, context: { ...(search.context as object), operation: 'search' } }), MalformedCall, 'a search\'s context');
    assert.equal(readToolMask(search).context.subject, SUBJECT);
    assert.throws(() => readToolMask({ ...search, spaces: [SPACE, OTHER] }), MalformedCall, 'a member more');
});

// @lesson -- red with a type, a field's name or a filter's other name read as written (toolMask.ts): it holds that a name the catalog the
// core read does not hold never reaches the core -- a person's name in snake case among them --, marked by the member it stands in alone.
test('@lesson records: a type, a field\'s name in "field" or "contains", or a filter\'s other name the catalog does not hold is marked by its member and handed on with none of the call\'s names, nothing masked; the catalog\'s own names pass as written', async () => {
    const world = await sealedWorld();
    const calls: NerDoubleCall[] = [];
    const d = deps(world, calls);
    const NAME = 'corvina_haldane';
    const masked = async (payload: Readonly<Record<string, unknown>>) => (await toolMask(toolCall(world, 'records', { spaces: [SPACE], ...payload }), d, new AbortController().signal)).answer;
    for (const [what, payload, unknown, call] of [
        ['a type', { type: NAME, where: { participant: 'Corvina Haldane' } }, ['type'], {}],
        ['a field of "field"', { type: 'agreement', where: { field: { [NAME]: 'x', terms: 'Corvina Haldane' } } }, ['where.field'], { type: 'agreement' }],
        ['a field of "contains"', { type: 'agreement', where: { contains: { [NAME]: 'x' } } }, ['where.contains'], { type: 'agreement' }],
        ['a filter of a type', { type: 'agreement', where: { [NAME]: 'Corvina Haldane' } }, ['where'], { type: 'agreement' }],
        ['a field of another type', { type: 'agreement', where: { field: { tenant: 'x' } } }, ['where.field'], { type: 'agreement' }],
        ['a filter of the lines', { type: 'table_line', where: { [NAME]: 'x', cell: { Party: 'Corvina Haldane' } } }, ['where'], { type: 'table_line' }],
        ['a field of the lines', { type: 'table_line', where: { field: { terms: 'x' } } }, ['where.field'], { type: 'table_line' }],
        ['two members', { type: 'lease_note', where: { holder: 'x', contains: { [NAME]: 'x' }, field: { rent: 'x' } } }, ['where', 'where.contains'], { type: 'lease_note' }],
    ] as const) {
        const answer = await masked(payload);
        assert.ok(isToolMaskAnswer(answer), what);
        assert.deepEqual([answer.unknown, answer.call, answer.counts], [unknown, call, { texts: 0, readings: 0, masked: 0 }], what);
        assert.ok(!JSON.stringify(answer).toLowerCase().includes('corvina'), `${what}: no word of the name`);
    }
    assert.equal(calls.length, 0, 'none of them reached the model');
    // The controls: the catalog's names as written, a field written as a filter among them, the values masked; the lines' own filters.
    const control = await masked({ type: 'agreement', where: { field: { terms: 'Corvina Haldane' }, contains: { object: 'x' }, holder: 'y' } });
    assert.deepEqual([control.unknown, Object.keys(control.call.where as object), control.counts.texts], [[], ['field', 'contains', 'holder'], 3]);
    assert.match((control.call.where as { field: { terms: string } }).field.terms, TAG);
    const lines = await masked({ type: 'table_line', where: { doc: DOC, contains: 'x', cell: { Party: 'y' } } });
    assert.deepEqual([lines.unknown, lines.call.type], [[], 'table_line']);
});

// @lesson -- red with a call's Spaces past the envelope's own left out of the answer, and with none answered beside a mark of the catalog
// (toolMask.ts): the core decides every Space the payload names, and knows none but by this answer.
test('@lesson every tool answers the Spaces its payload names, as written and in their order, the envelope\'s own first, whatever Spaces they are: beside the call masked, and beside a mark of the catalog; a name or `__proto__` written as a Space is refused, payload_invalid, and the refusal holds none of it', async () => {
    const world = await sealedWorld();
    const d = deps(world);
    const named = [SPACE, spaceIdOf('not-mine'), OTHER, spaceIdOf('no-row')];
    const payloads: Readonly<Record<OpenedToolName, Readonly<Record<string, unknown>>>> = {
        records: { type: 'agreement', where: { participant: 'Corvina Haldane' }, cursor: CURSOR }, unit_history: { record: [SPACE, 'a'.repeat(32)] },
        entity: { tag: 'Corvina Haldane' }, read: { doc: DOC, page: 1 }, record_search: { query: 'Where did Corvina Haldane work?' },
        private: { steps: [{ op: 'sum', rows: [{ id: 'a', label: 'paid by Corvina Haldane', value: '1' }] }] },
    };
    for (const tool of OPENED_TOOL_NAMES) {
        for (const spaces of [named, [SPACE]]) {
            const { answer } = await toolMask(toolCall(world, tool, { spaces, ...payloads[tool] }), d, new AbortController().signal);
            assert.ok(isToolMaskAnswer(answer), `${tool}: the channel's strict reader takes it`);
            assert.deepEqual([answer.spaces, answer.unknown, Object.hasOwn(answer.call, 'spaces')], [spaces, [], false], tool);
            assert.ok(!JSON.stringify({ ...answer, spaces: [] }).includes('Corvina'), `${tool}: the call's clear words masked`);
        }
        // A text of no Space's form where a Space goes: the payload's reader refuses it, and the refusal is its code alone.
        for (const text of ['corvina_haldane', '__proto__']) {
            const refusal = await toolMask(toolCall(world, tool, { spaces: [SPACE, text], ...payloads[tool] }), d, new AbortController().signal).then(() => null, (e: unknown) => e);
            assert.ok(refusal instanceof MaskerRefused, `${tool}: ${text}`);
            assert.deepEqual([refusal.code, refusal.message, JSON.stringify(refusal).includes(text)], ['payload_invalid', 'payload_invalid', false], `${tool}: ${text}`);
        }
    }
    const unknown = await toolMask(toolCall(world, 'records', { spaces: named, type: 'corvina_lease' }), d, new AbortController().signal);
    assert.deepEqual([unknown.answer.spaces, unknown.answer.unknown, unknown.answer.call], [named, ['type'], {}]);
});

// @lesson -- red with the channel's reader of a tool's answer taking Spaces of any form, or a member more (packages/masker-wire/src/index.ts).
test('@lesson the channel takes a tool\'s answer whose Spaces are the search\'s grammar, each once, one to fifty, and no member more', () => {
    const answer = { call: { doc: DOC }, spaces: [SPACE, OTHER], counts: { texts: 0, readings: 0, masked: 0 }, unknown: [], presentation: { requested: 'masked', effective: 'masked' } };
    assert.ok(isToolMaskAnswer(answer), 'the control');
    assert.ok(isToolMaskAnswer({ ...answer, spaces: Array.from({ length: 50 }, (_, n) => `s${n}`) }), 'the most');
    for (const [what, odd] of [
        ['no Space', { ...answer, spaces: [] }], ['a Space twice', { ...answer, spaces: [SPACE, SPACE] }], ['a Space of no form', { ...answer, spaces: ['an archive'] }], ['no list', { ...answer, spaces: SPACE }],
        ['fifty-one', { ...answer, spaces: Array.from({ length: 51 }, (_, n) => `s${n}`) }], ['a member more', { ...answer, positions: [1] }], ['no mark said', { call: {}, spaces: [SPACE], counts: answer.counts }],
    ] as const) assert.equal(isToolMaskAnswer(odd), false, what);
});

// @lesson -- red with each text of a call masked in a reading of the model of its own (calls/questionMask.ts, maskQuestionTexts): it holds
// that a call's clear texts read the model once, together, each masked as it is masked alone.
test('@lesson a call\'s clear texts read the model once, together, each masked as it is alone', async () => {
    const world = await sealedWorld();
    const calls: NerDoubleCall[] = [];
    const where = { participant: 'Corvina Haldane', role: 'clerk', contains: { terms: 'Varnholt Mills' }, cell: { Party: 'Corvina Haldane' } };
    const together = await toolMask(toolCall(world, 'records', { spaces: [SPACE], type: 'agreement', where }), deps(world, calls), new AbortController().signal);
    assert.deepEqual([together.counts.texts, calls.map(({ texts }) => texts.length)], [5, [4]], 'five texts, two of them the same, one reading of the model');
    for (const [name, held] of Object.entries(where)) {
        const alone = await toolMask(toolCall(world, 'records', { spaces: [SPACE], type: 'agreement', where: { [name]: held } }), deps(world), new AbortController().signal);
        assert.deepEqual((alone.answer.call.where as Record<string, unknown>)[name], (together.answer.call.where as Record<string, unknown>)[name], name);
    }
});

test('the table of the opened tools is frozen whole: no module of the masker\'s process changes what it masks of a call', () => {
    const walk = (value: unknown, at: string): void => {
        if (value === null || typeof value !== 'object') return;
        assert.ok(Object.isFrozen(value), at);
        for (const [name, held] of Object.entries(value)) walk(held, `${at}.${name}`);
    };
    walk(OPENED_TOOLS, 'OPENED_TOOLS');
    assert.throws(() => { (OPENED_TOOLS.records.members.where.filters.participant as Record<string, unknown>).kind = 'document'; }, TypeError);
});
