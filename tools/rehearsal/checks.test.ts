// The rehearsal's checks (checks.ts), each on a reply as an installation gives one and on that same reply with one thing of it wrong: the
// first holds every condition, the second breaks the one that names what is wrong, and that one alone. What the steps make of them, on
// the replies of every door, is held by the journey's own lessons (journey.test.ts), and what no reply may hold by steps/replies.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROBLEMS } from '../../packages/sdk/src/index.ts';
import {
    behindTags, brokenOf, check, clearHolds, coverage, firstOf, holdsWriting, isOwn, pairsOf, refusalHolds, restored, sameJson, sameSet, says, servedOperations, textsOf, unrendered, withheldHolds,
    writingsIn, type Conditions,
} from './checks.ts';

const brokenIn = (conditions: Conditions): readonly string[] => brokenOf(check('', conditions));

test('a check holds where it has conditions and each of them held, true and nothing like it', () => {
    assert.deepEqual(check('c', { one: true, two: true }, { seen: 1 }), { what: 'c', ok: true, conditions: { one: true, two: true }, seen: '{"seen":1}' });
    assert.deepEqual([check('c', {}).ok, check('c', { one: true }).ok, check('c', { one: true }).seen], [false, true, ''], 'no condition held proves nothing, and one is enough');
    for (const held of [false, undefined, null, 1, 'yes']) assert.equal(check('c', { one: true, two: held as boolean }).ok, false, String(held));
    assert.deepEqual(brokenOf(check('c', { one: true, two: false, three: false })), ['two', 'three']);
    assert.equal(sameSet(['a', 'b'], ['b', 'a']), true);
    for (const [a, b] of [[['a'], ['a', 'b']], [['a', 'b'], ['a']], [['a', 'a'], ['a', 'b']], [['a', 'b'], ['a', 'a']], [['a', 'c'], ['a', 'b']]] as const) assert.equal(sameSet(a, b), false, `${a} ${b}`);
});

test("a refusal holds where its code, its status, its action and its next step are the surface's, each broken alone", () => {
    const { status, action, nextStep } = PROBLEMS.not_a_member;
    const problem = { code: 'not_a_member', status, action, nextStep, title: 'TEST' };
    assert.deepEqual(brokenOf(refusalHolds('r', problem, 'not_a_member')), []);
    for (const [wrong, names] of [
        [{ code: 'operation_not_permitted' }, ['refused with its code']], [{ status: 404 }, ["with the installation's status"]], [{ status: null }, ["with the installation's status"]],
        [{ action: 'none' }, ['with its action']], [{ nextStep: 'Try again.' }, ['with its next step']], [{ nextStep: undefined }, ['with its next step']],
    ] as const) assert.deepEqual(brokenOf(refusalHolds('r', { ...problem, ...wrong }, 'not_a_member')), names, JSON.stringify(wrong));
    assert.equal(refusalHolds('r', null, 'not_a_member').ok, false, 'no refusal where one was due');
    assert.match(refusalHolds('r', null, 'not_a_member').seen, /no refusal came; not_a_member was due/);
    assert.deepEqual(JSON.parse(refusalHolds('r', { ...problem, code: 'invalid_request' }, 'not_a_member').seen), { code: 'invalid_request', status, action, nextStep }, 'the refusal that came is said');
    // A client's own refusal, which no request brought about, carries no status; the installation's always does.
    for (const none of [{ ...problem, status: null }, { code: 'not_a_member', action, nextStep }]) assert.equal(refusalHolds('r', none, 'not_a_member', false).ok, true);
    assert.deepEqual(brokenOf(refusalHolds('r', problem, 'not_a_member', false)), ['by the client itself, before any request']);
});

const TAG = '[PERSON_1a2b3c4d5e6f7a8b]';
const OTHER = '[PERSON_0000000000000000]';
const NAME = 'Halvard Brennick';

test('every text of a reply is read, at any depth, a name of a member and a number among them', () => {
    const reply = { list: ['two', { [NAME]: 3 }], nothing: null, absent: undefined, held: true };
    assert.deepEqual(textsOf(reply).map(({ at, text }) => [at, text]), [
        ['/list', 'list'], ['/list/0', 'two'], [`/list/1/${NAME}`, NAME], [`/list/1/${NAME}`, '3'], ['/nothing', 'nothing'], ['/absent', 'absent'], ['/held', 'held'],
    ]);
    assert.deepEqual(writingsIn({ data: [{ deep: reply }] }, [NAME]), [`${NAME} at /data/0/deep/list/1/${NAME}`], "a member's own name");
});

test('a writing is found as words, in any case and however its spaces run, never inside another word', () => {
    for (const text of [NAME, 'signed by halvard BRENNICK.', 'halvard\n  brennick', `«${NAME}»`]) assert.equal(holdsWriting(text, NAME), true, text);
    for (const text of ['Halvard Brennickson', 'XHalvard Brennick', 'Halvard, Brennick', '', 'Halvard']) assert.equal(holdsWriting(text, NAME), false, text);
    assert.equal(holdsWriting(`mail ${TAG} now`, TAG), true, 'a tag, as itself');
    assert.equal(holdsWriting('paid £48,250 a month', '£48,250'), true);
    assert.equal(holdsWriting('paid £48,2501 a month', '£48,250'), false);
});

test('what stands behind each tag of a masked text is read off the text it was written as, which it must be word for word beside them', () => {
    const written = `${NAME} asked the depot manager, Ada Lunt, for a report.`;
    assert.deepEqual(behindTags(`${TAG} asked the depot manager, ${OTHER}, for a report.`, written), [{ tag: TAG, writing: NAME }, { tag: OTHER, writing: 'Ada Lunt' }]);
    assert.deepEqual(behindTags(`[REDACTED] asked the depot manager, ${OTHER}, for a report.`, written)?.map((b) => b.tag), ['[REDACTED]', OTHER], 'the mark of an erased name, in its place');
    assert.deepEqual(behindTags(written, written), [], 'nothing masked');
    const page = `A review of May.\n\n${NAME}\nsigned it.`;
    assert.deepEqual(behindTags(`A review of May.\n${TAG} signed it.`, page), [{ tag: TAG, writing: NAME }], 'a passage that begins with a tag');
    assert.equal(behindTags(`${TAG} signed it.`, page), null, 'the same, the passage before it lost');
    assert.deepEqual(behindTags(`For ${TAG}.`, 'For Corvane\nLogistics.'), [{ tag: TAG, writing: 'Corvane Logistics' }], 'a name over two lines');
    for (const other of [`${TAG} asked the depot manager, ${OTHER}, for two reports.`, `${TAG} asked the depot manager, ${OTHER}, for a report. And more.`, `${TAG}${TAG} asked`, '']) {
        assert.equal(behindTags(other, written), null, other);
    }
});

test('the values a reply renders are read wherever they stand, and a text in clear is the masked one with each beside its tag', () => {
    const reply = { data: [{ text: `${TAG} met ${OTHER}`, values: [{ tag: TAG, value: NAME }, { tag: OTHER, reason: 'not_held' }] }], answer: { values: [{ tag: TAG, value: NAME }] } };
    assert.deepEqual(pairsOf(reply).map((p) => [p.at, p.value, p.reason]), [['/data/0/values/0', NAME, null], ['/data/0/values/1', null, 'not_held'], ['/answer/values/0', NAME, null]]);
    assert.equal(restored(reply.data[0]?.text, reply.data[0]?.values), `${NAME} met ${OTHER}`);
    assert.deepEqual(pairsOf({ tag: TAG, label: 'TEST', nothing: null, presentation: { reason: 'not_permitted' }, field: { value: 'TEST' } }), [], 'a tag with neither, and either with no tag, is none');
});

test('a reply is read without its rendered values, and what was found in it said by its first three', () => {
    assert.deepEqual(unrendered({ data: [{ text: TAG, values: [{ tag: TAG, value: NAME }] }], label: { value: 'TEST' } }), { data: [{ text: TAG, values: [{ tag: TAG }] }], label: { value: 'TEST' } }, 'a value beside a tag alone');
    assert.equal(unrendered(undefined), null);
    assert.equal(firstOf(['a', 'b', 'c']), 'a; b; c');
    assert.equal(firstOf(['a', 'b', 'c', 'd', 'e']), 'a; b; c and 2 more');
});

const known = new Map([[TAG, [NAME, 'H. Brennick']], [OTHER, ['Ada Lunt']]]);
const clear = {
    presentation: { requested: 'app_encrypted.v1', effective: 'app_encrypted.v1' }, data: [{ text: `Signed by ${TAG}.`, values: [{ tag: TAG, value: NAME }] }],
};

test("a value is a tag's own where it is a writing the run read it in the place of, however its spaces run", () => {
    const own = (tag: string, value: string | null) => isOwn({ at: '', tag, value, reason: null }, known);
    assert.deepEqual([own(TAG, NAME), own(TAG, 'H.\n  Brennick'), own(TAG, 'Ada Lunt'), own(TAG, null), own('[ORG_1a2b3c4d5e6f7a8b]', NAME)], [true, true, false, false, false]);
});

test('a reply asked in clear gives each name due beside its own tag, and each tag it knows beside its own value', () => {
    const holds = (reply: unknown) => brokenIn(clearHolds(reply, 'app_encrypted.v1', [TAG], known));
    assert.deepEqual(holds(clear), []);
    for (const presentation of [{ requested: 'app_encrypted.v1', effective: 'masked' }, { requested: 'masked', effective: 'app_encrypted.v1' }]) assert.deepEqual(holds({ ...clear, presentation }), ['presented in clear, as asked']);
    assert.deepEqual(holds({ ...clear, data: [{ text: 'Signed.', values: [] }] }), [`${NAME} beside its own tag`]);
    assert.deepEqual(holds({ ...clear, data: [{ text: 'Signed.', values: [{ tag: OTHER, value: 'Ada Lunt' }] }] }), [`${NAME} beside its own tag`], "another's value beside another's tag is not hers");
    assert.deepEqual(holds({ ...clear, data: [{ text: `Signed by ${TAG}.`, values: [{ tag: TAG, value: 'A stranger' }] }] }), [`${NAME} beside its own tag`, 'each tag it shows beside what it stands for']);
    assert.deepEqual(brokenIn(clearHolds(clear, 'app_encrypted.v1', ['[ORG_1a2b3c4d5e6f7a8b]'], known)), ['[ORG_1a2b3c4d5e6f7a8b] beside its own tag'], 'a tag the run does not know is due by itself');
    assert.deepEqual(holds({ ...clear, data: [...clear.data, { text: `Asked by ${OTHER}.`, values: [{ tag: OTHER, reason: 'not_held' }] }] }), ['each tag it shows beside what it stands for']);
    assert.deepEqual(holds({ ...clear, data: [...clear.data, { text: 'Asked by [PERSON_9999999999999999].' }] }), [], 'one the run does not know says nothing');
    for (const values of [[{ tag: '[ORG_1a2b3c4d5e6f7a8b]', value: 'Anyone' }], []]) {
        assert.deepEqual(holds({ ...clear, data: [...clear.data, { text: 'Paid by [ORG_1a2b3c4d5e6f7a8b].', values }] }), [], 'a tag the run does not know says nothing');
    }
});

test('each text a reply in clear renders has the values of its own tags beside it, not beside another', () => {
    const [own, his] = [[{ tag: TAG, value: NAME }], [{ tag: OTHER, value: 'Ada Lunt' }]];
    const holds = (more: Readonly<Record<string, unknown>>, row: Readonly<Record<string, unknown>> = {}) =>
        brokenIn(clearHolds({ ...clear, ...more, data: [...clear.data, { text: `Asked by ${OTHER}.`, values: his, ...row }] }, 'app_encrypted.v1', [TAG], known));
    const right: ReadonlyArray<readonly [Readonly<Record<string, unknown>>, Readonly<Record<string, unknown>>]> = [
        [{}, {}], [{ answer: { text: `It is ${TAG}.`, values: own, releasedPart: { text: `Beside ${OTHER}.`, values: his } } }, {}],
        [{}, { brief: { parties: [TAG] }, briefValues: own }], [{}, { displaced: { now: `${TAG} left.` }, nowValues: own }], [{}, { undecided: [{ field: 'signer', value: TAG }], besideValues: own }],
        [{}, { text: 'Retired.', values: undefined }], [{}, { answer: { text: `It is ${TAG}.` }, memory: { remembered: [{ text: `Of ${OTHER}.` }] } }],
    ];
    assert.deepEqual(right.map(([more, row]) => holds(more, row)), right.map(() => []), 'and a text inside a message that has no list of its own is read by the others');
    const wrong: typeof right = [
        [{ answer: { text: `It is ${TAG}.` } }, {}], [{ answer: { text: `It is ${TAG}.`, values: his } }, {}], [{ answer: { text: 'It is.', releasedPart: { text: `Beside ${OTHER}.`, values: own } } }, {}],
        [{}, { values: [] }], [{}, { values: undefined }], [{}, { values: [{ tag: OTHER, reason: 'not_held' }] }], [{}, { brief: { parties: [TAG] } }], [{}, { brief: { parties: [TAG] }, briefValues: his }],
        [{}, { displaced: { now: `${TAG} left.` } }], [{}, { displaced: { now: `${TAG} left.` }, nowValues: his }],
        ...['undecided', 'not_compared', 'challenged', 'challenges'].map((beside) => [{}, { [beside]: [{ field: 'signer', value: TAG }] }] as const),
    ];
    assert.deepEqual(wrong.map(([more, row]) => holds({ ...more, kept: [{ tag: OTHER, value: 'Ada Lunt' }] }, row)), wrong.map(() => ['each tag it shows beside what it stands for']), 'its value elsewhere in the reply');
});

test('a clear not allowed is presented as the rights give it, its names there by their tags, no value of any, each broken alone', () => {
    const presented = { requested: 'app_encrypted.v1', effective: 'masked', reason: 'not_permitted' };
    const reply = { presentation: presented, data: [{ text: `Signed by ${TAG}.`, values: [{ tag: TAG, reason: 'not_permitted' }] }] };
    const holds = (given: unknown, due: readonly string[] = [TAG]) => brokenIn(withheldHolds(given, presented, due));
    assert.deepEqual(holds(reply), []);
    for (const member of Object.keys(presented)) assert.deepEqual(holds({ ...reply, presentation: { ...presented, [member]: 'otherwise' } }), ['presented as its rights give it'], member);
    assert.deepEqual(holds({ ...reply, data: [{ text: 'Signed.' }] }), ['the names there by their tags'], 'a reply that shows none proves none withheld');
    assert.deepEqual(holds(reply, []), ['the names there by their tags'], 'nothing due');
    assert.deepEqual(holds(undefined), ['presented as its rights give it', 'the names there by their tags'], 'no reply');
    assert.deepEqual(holds({ ...reply, data: [{ text: TAG, values: [{ tag: TAG, value: 'Someone' }] }] }), ['no value beside a tag']);
});

test('two documents are one whatever order their keys came in, and not one at another value or another order of a list', () => {
    assert.equal(sameJson({ b: 1, a: { d: [1, 2], c: null } }, { a: { c: null, d: [1, 2] }, b: 1 }), true);
    for (const [a, b] of [[{ a: { d: [1, 2] } }, { a: { d: [2, 1] } }], [{ a: 1 }, { a: '1' }], [[1], { 0: 1 }]]) assert.equal(sameJson(a, b), false);
});

test('a reply says what is due where each member of it is there and its value that one, whatever else it says', () => {
    const due = { kind: 'veto', other: null, release: { PERSON: 'on_request' } };
    assert.deepEqual([says({ ...due, askedAt: 'now' }, due), says({}, {})], [true, true]);
    for (const held of [{ ...due, kind: 'erasure' }, { ...due, release: { PERSON: 'forbidden' } }, { kind: due.kind, release: due.release }, null, [due]]) assert.equal(says(held, due), false);
});

test('what an installation serves its callers leaves out the planned and the internal, and coverage is red at one declared name not reached', () => {
    const served = { paths: { '/a': { summary: 'TEST', parameters: [], get: { operationId: 'a' }, post: { operationId: 'b', 'x-gb-stability': 'planned' } }, '/c': { post: { operationId: 'c', 'x-gb-plane': 'internal' } } } };
    assert.deepEqual(servedOperations([served, { paths: { '/d': { get: { operationId: 'd' } } } }]), ['a', 'd']);
    const whole = coverage('o', ['a', 'd'], new Set(['a', 'd', 'x']));
    assert.deepEqual([whole.ok, whole.seen, coverage('o', ['a'], new Set(['a'])).ok], [true, '2 of 2', true]);
    const missing = coverage('o', ['a', 'd'], new Set(['a']));
    assert.deepEqual(brokenOf(missing), ['each reached']);
    assert.match(missing.seen, /1 of 2; not reached: d/);
    assert.equal(coverage('o', [], new Set()).ok, false, 'nothing declared is no coverage');
});
