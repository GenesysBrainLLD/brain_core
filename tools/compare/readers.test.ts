// The gate's second half, and the two held to one another: that every answer the tree's document allows is asked of an SDK, that a
// change made in every place of those answers is found by the comparison and refused by the reader alike, and that the gate says so
// where they differ. Here the last release is the tree itself, read by its TypeScript SDK; the gate itself reads with both.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isObject, resolverOf, validate, type Json, type JsonObject, type Resolver } from '../../packages/surface/src/jsonSchema.ts';
import { Values, answersOf, textsOf, type Answer } from './answers.ts';
import { REPO, documentsOf } from './check.ts';
import { answerOf, compareDocuments, operationsOf } from './documents.ts';
import { disagreements, questionsOf, type Read } from './gate.ts';
import { askedOf, readByTypeScript, readingOf, sdkOf, type Reading } from './readers.ts';
import { verdictOf, type Finding } from './rules.ts';
import { UNDECLARED, mark, membersOf, nodeOf, refuses, requiredOf, typesOf, unionOf } from './schemas.ts';

const TREE = await documentsOf(REPO);
const ASKED = await askedOf(REPO);
const CORE = resolverOf(TREE.core);

/** The nodes the core's answers reach, each once: those an SDK is asked for. */
function nodesOf(core: JsonObject, resolve: Resolver): readonly JsonObject[] {
    const nodes = new Set<JsonObject>();
    const walk = (schema: Json | undefined): void => {
        const node = nodeOf(schema, resolve);
        if (node === false || nodes.has(node)) return;
        nodes.add(node);
        for (const part of [...Object.values(membersOf(node)), node.items, node.additionalProperties, ...(unionOf(node) ?? []), ...(Array.isArray(node.prefixItems) ? node.prefixItems : [])]) if (isObject(part)) walk(part);
    };
    for (const { id, said } of operationsOf(core).values()) {
        for (const [status, response] of Object.entries(said.responses as JsonObject)) {
            const { schema } = answerOf((isObject(response) && typeof response.$ref === 'string' ? resolve(response.$ref) : response) as JsonObject);
            if (ASKED.has(id) && /^2/.test(status) && schema !== undefined) walk(schema);
        }
    }
    return [...nodes];
}

test('the texts of a form: one for each of its choices, and each of the form', () => {
    assert.deepEqual(textsOf('^prj_[a-z2-7]{4}$'), ['prj_aaaa']);
    assert.deepEqual(textsOf('^(?:a|b[0-9]{2})(?:-x)?$'), ['a', 'b00', 'a-x']);
    assert.deepEqual(textsOf('^\\d{2}\\.[\\x41-Z]+$'), ['00.A']);
    assert.deepEqual([textsOf('^[^a]{2}$'), textsOf('^[^^a]$'), textsOf('^[\\]x]$')], [['^^'], ['A'], [']']]);
    assert.throws(() => textsOf('^a(?=b)$'), /teach it the form/);
});

test("each thing the core's answers may hold is in an answer, and each answer is one its document allows", () => {
    const answers = answersOf(TREE.core, new Set(ASKED.keys()));
    const seen = new Set(answers.flatMap(({ marks }) => [...marks]));
    const expected = nodesOf(TREE.core, CORE).flatMap((node) => {
        const members = Object.keys(membersOf(node));
        const texts = typesOf(node).includes('string') && node.pattern === undefined && node.format === undefined;
        return [
            mark(node, 'any'), ...(unionOf(node) === null ? typesOf(node).map((type) => mark(node, 'type', type)) : []), ...(Array.isArray(node.enum) ? node.enum.map((value) => mark(node, 'value', JSON.stringify(value))) : []),
            ...members.map((name) => mark(node, 'member', name)), ...members.filter((name) => !requiredOf(node).has(name)).map((name) => mark(node, 'without', name)),
            ...(typesOf(node).includes('object') && !refuses(node) && !isObject(node.additionalProperties) ? [mark(node, 'member', UNDECLARED)] : []),
            ...['minimum', 'maximum', 'minItems', 'maxItems', ...(texts ? ['minLength', 'maxLength'] : [])].filter((word) => typeof node[word] === 'number' && (node[word] as number) <= 10_000).map((word) => mark(node, 'bound', word)),
        ];
    });
    assert.ok(expected.length > 2_000, `the control: ${expected.length} things looked for`);
    assert.deepEqual(expected.filter((one) => !seen.has(one)), []);
    for (const { operationId, status, body } of answers) {
        if (status >= 300 || body === undefined) continue;
        const response = (operationsOf(TREE.core).get(operationId)?.said.responses as JsonObject)[status] as JsonObject;
        const { schema } = answerOf(typeof response.$ref === 'string' ? CORE(response.$ref) as JsonObject : response);
        assert.deepEqual(validate(body, schema, CORE), [], `${operationId} ${status}`);
    }
});

/** The gate's second half on a document of the core's, its last release the tree's own SDK, twice over in place of the two. */
async function held(core: JsonObject): Promise<{ readonly findings: readonly Finding[]; readonly answers: readonly Answer[]; readonly read: Read; readonly problems: readonly string[] }> {
    const names = new Set(ASKED.keys());
    const [findings, answers, { empty, unknown }] = [compareDocuments(TREE, { ...TREE, core }), answersOf(core, names), questionsOf(TREE.core, names)];
    const readings = await readByTypeScript(REPO, ASKED, [...answers, empty, ...(unknown === null ? [] : [unknown])]);
    const read = { name: 'TypeScript', readings: readings.slice(0, answers.length), empty: readings[answers.length] as Reading, unknown: readings[answers.length + 1] ?? null };
    return { findings, answers, read, problems: disagreements(findings, answers, [read, { ...read, name: 'other' }]) };
}

test('every operation the SDK knows is asked, and it takes each answer of its own document', async () => {
    assert.deepEqual(Object.keys((await sdkOf(REPO)).OPERATIONS).filter((id) => !ASKED.has(id)), []);
    const { findings, answers, read, problems } = await held(TREE.core);
    assert.deepEqual([findings, problems, read.empty], [[], [], 'refused']);
    assert.deepEqual([...new Set(read.readings)].filter((reading) => reading !== 'taken' && reading !== 'beside'), []);
    assert.ok(answers.some(({ encrypted }) => encrypted) && answers.some(({ status }) => status >= 400) && answers.some(({ body }) => body === undefined), 'the control: encrypted, refused and empty ones among them');
});

/** One change, made wherever a node of the answers takes it; and whether every finding of it is of an answer that grows. */
const SWEEPS: ReadonlyArray<readonly [string, boolean, (node: JsonObject) => unknown]> = [
    ['a member more of each closed object', true, (node) => isObject(node.properties) && refuses(node) && (node.properties.notYet = { type: 'integer' })],
    ['a value more of each list', false, (node) => Array.isArray(node.enum) && typeof node.enum[0] === 'string' && node.enum.push('not-yet')],
    ['each longer bound', true, (node) => ['maximum', 'maxLength', 'maxItems'].filter((word) => typeof node[word] === 'number' && (node[word] as number) < 9_999).map((word) => { node[word] = node[word] as number + 1; })],
    ['each smaller bound', true, (node) => ['minimum', 'minLength', 'minItems'].filter((word) => typeof node[word] === 'number' && (word === 'minimum' || node[word] as number > 0)).map((word) => { node[word] = node[word] as number - 1; })],
    ['each list of distinct items', true, (node) => delete node.uniqueItems],
    ['each closed object, open', true, (node) => refuses(node) && delete node.additionalProperties],
    ['each member that is always there', false, (node) => Array.isArray(node.required) && (node.required = node.required.slice(1))],
    ['a null more of each type', false, (node) => typeof node.type === 'string' && node.const === undefined && node.enum === undefined && (node.type = [node.type, 'null'])],
    ["each text's form", false, (node) => delete node.pattern],
];

for (const [name, grows, change] of SWEEPS) {
    test(`the two halves say one thing of ${name}`, async () => {
        const core = structuredClone(TREE.core);
        for (const node of nodesOf(core, resolverOf(core))) change(node);
        const { findings, read, problems } = await held(core);
        assert.deepEqual(problems, []);
        const ofAnswers = findings.filter(({ rule }) => rule.startsWith('answer.'));
        assert.ok(ofAnswers.length > 2, 'the control: it is found');
        if (grows) assert.deepEqual(ofAnswers.filter((finding) => verdictOf(finding) !== 'grows'), []);
        // An SDK that takes what it does not know takes a growth: only one that does not refuses every one of them (gate.ts holds each).
        if (!grows || read.unknown === 'refused') assert.ok(read.readings.includes('refused'));
    });
}

test('what the gate says where the two halves differ, or a reader was not asked', () => {
    const grown: Finding = { rule: 'answer.member.more', place: 'Thing.colour', detail: '', names: ['colour'], operations: ['readThing'], marks: ['a colour'] };
    const answer = (more: Partial<Answer> = {}): Answer => ({ operationId: 'readThing', status: 200, body: { colour: 1 }, encrypted: false, marks: new Set(['a colour']), ...more });
    const read = (...readings: Reading[]): Read => ({ name: 'TypeScript', readings, empty: 'refused', unknown: 'refused' });
    const of = (findings: readonly Finding[], answers: readonly Answer[], one: Read, other: Read = { ...one, name: 'Python' }) => disagreements(findings, answers, [one, other]).map((problem) => problem.split('\n')[0]);
    assert.deepEqual(of([grown], [answer()], read('refused')), []);
    assert.deepEqual(of([grown], [answer()], { ...read('taken'), unknown: 'taken' }), [], 'an SDK that takes what it does not know');
    assert.match(String(of([grown], [answer()], read('taken'))), /^READERS {2}the comparison says that an answer grows, and the SDKs take it: Thing\.colour/);
    assert.match(String(of([], [answer()], read('refused'))), /the TypeScript SDK refuses an answer the comparison finds nothing in: readThing 200.*,.*the Python SDK refuses/);
    assert.match(String(of([{ ...grown, rule: 'answer.member.more.open' }], [answer()], read('refused'))), /finds nothing in/, 'an addition explains no refusal');
    assert.match(String(of([grown], [answer()], read('refused'), { ...read('taken'), name: 'Python' })), /the TypeScript SDK and the Python one read 1 answers otherwise/);
    assert.match(String(of([], [answer()], read({ unread: 'request_unanswered: no answer' }))), /the TypeScript SDK was not asked readThing 200.*request_unanswered/);
    assert.match(String(of([], [answer()], { ...read('taken'), empty: 'taken' })), /takes an empty answer/);
    assert.match(String(of([], [answer({ encrypted: true }), answer({ encrypted: true })], read('beside', 'beside'))), /opens no encrypted answer of readThing/);
    assert.deepEqual(of([], [answer({ encrypted: true }), answer({ encrypted: true })], read('beside', 'taken')), []);
    assert.match(String(disagreements([], [answer()], [read('taken'), read('taken')], ['makeThing'])), /^READERS {2}the SDKs of the last release send no request for makeThing, which the tree serves\n/);
    assert.equal(of([], Array.from({ length: 9 }, () => answer()), { ...read(...Array.from({ length: 9 }, (): Reading => 'refused')) }).filter((line) => /more answers refused so/.test(String(line))).length, 1);
});

test("the end of an SDK's call: taken, refused for its schema, or not read at all", () => {
    const answer: Answer = { operationId: 'readThing', status: 200, body: {}, encrypted: false, marks: new Set() };
    assert.equal(readingOf(null, answer), 'taken');
    assert.equal(readingOf('response_invalid', answer), 'refused');
    assert.deepEqual(readingOf('reply_malformed', answer, 'why'), { unread: 'reply_malformed: why' });
    assert.equal(readingOf('reply_malformed', { ...answer, encrypted: true }), 'beside');
    assert.equal(readingOf('not_found', { ...answer, status: 404, body: { code: 'not_found' } }), 'taken');
    assert.deepEqual(readingOf(null, { ...answer, status: 404 }), { unread: 'a refusal handed over as an answer' });
    assert.deepEqual(readingOf('network_unreachable', answer), { unread: 'network_unreachable: ' });
});

test('a list of distinct items is filled with items of its own', () => {
    const values = new Values({});
    const lengths = (schema: JsonObject) => values.every(schema).map(({ value }) => (value as Json[]).length);
    assert.deepEqual(lengths({ type: 'array', minItems: 2, maxItems: 4, uniqueItems: true, items: { type: 'string', pattern: '^id_[0-9a-f]{4}$' } }), [2, 2, 4]);
    assert.deepEqual(lengths({ type: 'array', maxItems: 1, items: { type: 'boolean' } }), [0, 1, 1, 1]);
});
