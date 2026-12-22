// The gate's second half, and the two held to one another: that every answer the tree's document allows is asked of an SDK, that a
// change made in every place of those answers is found by the comparison and refused by the reader alike, and that the gate says so
// where they differ. Here the last release is the tree itself, read by its TypeScript SDK; the gate itself reads with both.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isObject, resolverOf, validate, type Json, type JsonObject, type Resolver } from '../../packages/surface/src/jsonSchema.ts';
import { PAST, Values, answersOf, type Answer } from './answers.ts';
import { REPO, documentsOf } from './check.ts';
import { answerOf, compareDocuments, operationsOf } from './documents.ts';
import { disagreements, questionsOf, type Read } from './gate.ts';
import { askedOf, readByTypeScript, readingOf, sdkOf, type Reading } from './readers.ts';
import { verdictOf, type Finding } from './rules.ts';
import { UNDECLARED, mark, membersOf, nodeOf, refuses, requiredOf, typesOf, unionOf } from './schemas.ts';
import { Unwritten, takesTexts, textsOf } from './texts.ts';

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
    assert.throws(() => textsOf('^a(?=b)$'), (error: unknown) => error instanceof Unwritten && /a text of the form \^a\(\?=b\)\$/.test(error.message));
    assert.throws(() => textsOf('^(?:a|[])$'), (error: unknown) => error instanceof Unwritten && /whose classes holds nothing/.test(error.message));
});

test('a later form of a text takes what the earlier one wrote, or it does not', () => {
    const TAKES: ReadonlyArray<readonly [string, string, boolean]> = [
        ['^[a-z]{3}$', '^[a-z]{3,}$', true], ['^[a-z]{3,}$', '^[a-z]{3}$', false], ['^[a-c]$', '^[a-d]$', true], ['^[a-d]$', '^[a-c]$', false], ['^(?:a|b)$', '^(?:a|b|c)$', true], ['^(?:a|b|c)$', '^(?:a|b)$', false],
        ['^a?b$', '^b$', false], ['^a{2}$', '^a{1,2}$', true], ['^a{1,2}$', '^a{2}$', false], ['^a*$', '^a?$', false], ['^a$', '^b$', false],
        // One that ends nowhere takes whatever follows, and one that begins nowhere what comes before.
        ['^a', '^a$', false], ['^a$', '^a', true], ['a$', '^a$', false], ['^a$', 'a', true], ['^a', '^a[^!]*$', false],
        // Of a form nobody writes a text of, nothing is said.
        ['^a(?=b)', '^a', false],
    ];
    assert.deepEqual(TAKES.map(([was, is]) => [was, is, takesTexts(was, is)]), TAKES);
});

test("each thing the core's answers may hold is in an answer, and each answer is one its document allows", () => {
    const { answers, unwritten, refused } = answersOf(TREE.core, new Set(ASKED.keys()));
    assert.deepEqual([[...unwritten], refused], [[], []]);
    const seen = new Set(answers.flatMap(({ marks }) => [...marks]));
    const expected = nodesOf(TREE.core, CORE).flatMap((node) => {
        const members = Object.keys(membersOf(node));
        const listed = node.enum !== undefined || node.const !== undefined;
        const texts = !listed && typesOf(node).includes('string') && node.pattern === undefined && node.format === undefined;
        const numbers = !listed && typesOf(node).some((type) => type === 'integer' || type === 'number');
        // A list of distinct values of a few is never longer than they are.
        const few = node.uniqueItems === true && isObject(node.items) && node.items.enum !== undefined;
        return [
            mark(node, 'any'), ...(unionOf(node) === null ? typesOf(node).map((type) => mark(node, 'type', type)) : []), ...(Array.isArray(node.enum) ? node.enum.map((value) => mark(node, 'value', JSON.stringify(value))) : []),
            ...members.map((name) => mark(node, 'member', name)), ...members.filter((name) => !requiredOf(node).has(name)).map((name) => mark(node, 'without', name)),
            ...(typesOf(node).includes('object') && !refuses(node) ? [mark(node, 'member', UNDECLARED)] : []),
            ...[...(numbers ? ['minimum', 'maximum'] : []), ...(texts ? ['minLength', 'maxLength'] : []), ...(typesOf(node).includes('array') ? ['minItems', ...(few ? [] : ['maxItems'])] : [])].map((word) => mark(node, 'bound', word)),
        ];
    });
    assert.ok(expected.length > 2_000, `the control: ${expected.length} things looked for`);
    assert.deepEqual(expected.filter((one) => !seen.has(one)), []);
    // What stands where no bound is has to be past every bound there is.
    const most = (word: string): number => Math.max(...nodesOf(TREE.core, CORE).map((node) => (typeof node[word] === 'number' ? node[word] : 0)));
    assert.deepEqual([most('maxItems') < PAST.items, most('maxLength') < PAST.characters], [true, true], `${most('maxItems')} items and ${most('maxLength')} characters: more than answers.ts writes where no bound is (PAST)`);
    for (const { operationId, status, body } of answers) {
        if (status >= 300 || body === undefined) continue;
        const response = (operationsOf(TREE.core).get(operationId)?.said.responses as JsonObject)[status] as JsonObject;
        const { schema } = answerOf(typeof response.$ref === 'string' ? CORE(response.$ref) as JsonObject : response);
        assert.deepEqual(validate(body, schema, CORE), [], `${operationId} ${status}`);
    }
});

/** The gate's second half on a document of the core's, its last release the tree's own SDK, twice over in place of the two. */
async function held(core: JsonObject): Promise<{ readonly findings: readonly Finding[]; readonly answers: readonly Answer[]; readonly read: Read; readonly problems: readonly string[]; readonly refused: readonly string[] }> {
    const names = new Set(ASKED.keys());
    const [findings, { answers, unwritten, refused }, { empty, unknown }] = [compareDocuments(TREE, { ...TREE, core }), answersOf(core, names), questionsOf(TREE.core, names)];
    const readings = await readByTypeScript(REPO, ASKED, [...answers, empty, ...(unknown === null ? [] : [unknown])]);
    const read = { name: 'TypeScript', readings: readings.slice(0, answers.length), empty: readings[answers.length] as Reading, unknown: readings[answers.length + 1] ?? null };
    return { findings, answers, read, refused, problems: disagreements(findings, answers, [read, { ...read, name: 'other' }], { unwritten }) };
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
    ['each bound, no longer asked', true, (node) => ['maximum', 'maxLength', 'maxItems', 'minimum', 'minLength', 'minItems'].filter((word) => typeof node[word] === 'number' && !(word.startsWith('min') && word !== 'minimum' && node[word] === 0)).map((word) => delete node[word])],
    ['each list of distinct items', true, (node) => delete node.uniqueItems],
    ['each closed object, open', true, (node) => refuses(node) && delete node.additionalProperties],
    ['each closed object, open to texts', true, (node) => refuses(node) && (node.additionalProperties = { type: 'string' })],
    ['each member that is always there', false, (node) => Array.isArray(node.required) && (node.required = node.required.slice(1))],
    ['a null more of each type', false, (node) => typeof node.type === 'string' && node.const === undefined && node.enum === undefined && (node.type = [node.type, 'null'])],
    ["each text's form", false, (node) => delete node.pattern],
    ['a list in place of each text', false, (node) => node.type === 'string' && node.enum === undefined && node.const === undefined && (node.enum = ['not-yet']) && delete node.pattern && delete node.format],
    ['a text beside each of a form of its own', false, (node) => typeof node.format === 'string' && Object.assign(node, { type: undefined, format: undefined, pattern: undefined, anyOf: [{ type: node.type, format: node.format }, { enum: ['not-yet'] }] })],
];

for (const [name, grows, change] of SWEEPS) {
    test(`the two halves say one thing of ${name}`, async () => {
        const core = structuredClone(TREE.core);
        for (const node of nodesOf(core, resolverOf(core))) change(node);
        const { findings, answers, read, problems, refused } = await held(core);
        assert.deepEqual(problems, []);
        const ofAnswers = findings.filter(({ rule }) => rule.startsWith('answer.'));
        assert.ok(ofAnswers.length > 2, 'the control: it is found');
        if (grows) assert.deepEqual(ofAnswers.filter((finding) => verdictOf(finding) !== 'grows'), []);
        // What the comparison says of an answer the SDK is asked as well, but for a value of two forms that the document itself refuses.
        const unasked = grows ? ofAnswers.filter(({ marks: [first] }) => !answers.some(({ marks }) => marks.has(first as string))) : [];
        assert.ok(unasked.length === 0 || (unasked.length < 3 && refused.length > 0), unasked.map(({ rule, place }) => `${rule} ${place}`).join('\n'));
        // An SDK that takes what it does not know takes a growth: only one that does not refuses every one of them (gate.ts holds each).
        if (!grows || read.unknown === 'refused') assert.ok(read.readings.includes('refused'));
    });
}

test('a name one form of an answer refused, and no longer: its SDKs refuse an answer that holds it, and the comparison says why', async () => {
    const core = structuredClone(TREE.core);
    const form = nodesOf(core, resolverOf(core)).find((node) => isObject(node.properties) && Object.values(node.properties).includes(false)) as JsonObject;
    const names = Object.entries(form.properties as JsonObject).filter(([, schema]) => schema === false).map(([name]) => name);
    for (const name of names) delete (form.properties as JsonObject)[name];
    const { findings, answers, read, problems } = await held(core);
    assert.deepEqual([[...new Set(findings.map(({ rule, names: [name] }) => `${rule} ${name}`))].sort(), problems], [names.map((name) => `answer.member.more ${name}`).sort(), []]);
    assert.deepEqual(names.map((name) => [...new Set(read.readings.filter((_, at) => answers[at]?.marks.has(mark(form, 'member', name))))]), names.map(() => ['refused']));
});

test('a success under a status the release never answered: its SDKs refuse it, and the comparison says why', async () => {
    const core = structuredClone(TREE.core);
    const responses = operationsOf(core).get('createProject')?.said.responses as JsonObject;
    responses[202] = structuredClone(responses[201] as Json);
    const { findings, answers, read, problems } = await held(core);
    assert.deepEqual([findings.map(({ rule, detail }) => [rule, detail]), problems], [[['operation.success.more', '202']], []]);
    assert.deepEqual([...new Set(read.readings.filter((_, at) => answers[at]?.operationId === 'createProject' && answers[at]?.status === 202))], ['refused']);
});

test('an answer that its own document refuses is asked of nobody, and told by its operation', () => {
    const [text, short] = [{ type: 'string', maxLength: 9 }, { type: 'string', maxLength: 3 }];
    const operation = (operationId: string, ...forms: readonly Json[]): Json => ({ get: { operationId, responses: { 200: { content: { 'application/json': { schema: { oneOf: [...forms] } } } } } } });
    const { answers, unwritten, refused } = answersOf({ paths: { '/a': operation('readTwice', text, short), '/b': operation('readOnce', short, { type: 'integer' }) } }, new Set(['readTwice', 'readOnce']));
    // Two open objects, of which one value may be of both: each has values of its own, and nothing of it is left unasked.
    const either = ['a', 'b'].map((name): Json => ({ type: 'object', required: [name], properties: { [name]: { type: 'integer' } } }));
    assert.deepEqual(answersOf({ paths: { '/c': operation('readEither', ...either) } }, new Set(['readEither'])).refused, []);
    assert.deepEqual([answers.map(({ operationId, body }) => [operationId, body]), [...unwritten], refused],
        [[['readTwice', 'xxxxxxxxx'], ...['x', '', 'xxx', 1, -1, Number.MAX_SAFE_INTEGER].map((body) => ['readOnce', body])], [], ['readTwice']]);
});

test('an answer nobody can write is told by its operations, and those beside it are read', () => {
    const UNWRITTEN: ReadonlyArray<readonly [JsonObject, RegExp]> = [
        [{ type: 'string', pattern: '^\\p{L}+$' }, /^a text of the form \^\\p\{L\}\+\$/], [{ type: 'string', pattern: '^[a-z]+$', minLength: 3 }, /^a text of the form \^\[a-z\]\+\$, from 3 characters to any$/], [{ allOf: [{ type: 'string' }, { maxLength: 3 }] }, /\(allOf\)$/], [{ type: 'string', oneOf: [{ pattern: '^a' }, { minLength: 9 }] }, /a union beside/],
        [{ type: 'array', minItems: 3, uniqueItems: true, items: { type: 'boolean' } }, /^a list of 3 distinct items$/], [{ type: 'string', enum: [] }, /allows no value$/], [{ $ref: '#/components/schemas/Endless' }, /holds another of itself$/],
    ];
    const Endless: JsonObject = { type: 'object', required: ['of'], properties: { of: { $ref: '#/components/schemas/Endless' } } };
    const operation = (operationId: string, schema: Json): JsonObject => ({ get: { operationId, responses: { 200: { content: { 'application/json': { schema } } } } } });
    for (const [part, what] of UNWRITTEN) {
        const thing: JsonObject = { type: 'object', required: ['part'], properties: { part } };
        const { answers, unwritten } = answersOf({ components: { schemas: { Endless } }, paths: { '/a': operation('readOne', thing), '/b': operation('readTwo', thing), '/c': operation('readText', { type: 'string' }) } }, new Set(['readOne', 'readTwo', 'readText']));
        assert.deepEqual([...new Set(answers.map(({ operationId }) => operationId))], ['readText']);
        assert.deepEqual([[...unwritten.values()], what.test([...unwritten.keys()].join())], [[['readOne', 'readTwo']], true], [...unwritten.keys()].join());
    }
});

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
    assert.match(String(disagreements([], [answer()], [read('taken'), read('taken')], { unasked: ['makeThing'] })), /^READERS {2}the SDKs of the last release send no request for makeThing, which the tree serves\n/);
    assert.match(String(disagreements([], [answer()], [read('taken'), read('taken')], { unwritten: new Map([['a text of the form x', ['readThing', 'listThings']]]) })), /^READERS {2}no answer is written of readThing, listThings: a text of the form x\n {4}instead {2}teach it/);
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
    // As many as the longest list that is written, in no more time than each takes.
    assert.deepEqual(lengths({ type: 'array', maxItems: 10_000, uniqueItems: true, items: { type: 'string', pattern: '^id_[0-9a-f]{4}$' } }), [0, 1, 10_000]);
    // Where no bound is, longer than any; of a few values, all of them; and each list is one its schema allows.
    const OF: ReadonlyArray<readonly [Json, readonly number[]]> = [
        [{ type: 'string' }, [0, 1, 1, 1, PAST.items]], [{ type: 'string', pattern: '^id_[a-z]{3}$' }, [0, 1, PAST.items]], [{ type: 'string', pattern: '^[A-Z]{2}$' }, [0, 1, PAST.items]], [{ type: 'string', pattern: '^[0-9A-F]{4}$' }, [0, 1, PAST.items]], [{ type: 'string', pattern: '^\\[[a-z]{4}_[1-9][0-9]{0,3}\\]$' }, [0, 1, 1, PAST.items]], [{ type: 'integer' }, [0, 1, 1, 1, PAST.items]],
        [{ type: 'object', additionalProperties: false, required: ['kind', 'id'], properties: { kind: { const: 'a' }, id: { type: 'string', pattern: '^[0-9]{4}$' } } }, [0, 1, PAST.items]], [{ enum: ['a', 'b', 'c'] }, [0, 1, 1, 1, 3]], [{ type: 'boolean' }, [0, 1, 1, 2]],
    ];
    for (const [items, expected] of OF) {
        const schema: JsonObject = { type: 'array', uniqueItems: true, items };
        const written = values.every(schema);
        assert.deepEqual([lengths(schema), written.filter(({ value }) => validate(value, schema, resolverOf({})).length > 0)], [expected, []], JSON.stringify(items));
        // One shorter than that is past no bound, and says it is past none.
        assert.deepEqual(written.filter(({ marks }) => marks.has(mark(schema, 'bound', 'maxItems'))).map(({ value }) => (value as Json[]).length), expected.filter((length) => length === PAST.items), JSON.stringify(items));
    }
    assert.throws(() => values.every({ type: 'array', prefixItems: [false] }), (error: unknown) => error instanceof Unwritten && /allows no value$/.test(error.message));
});

test('a list that holds one item twice says so, however it comes to', () => {
    const repeats = (schema: JsonObject) => new Values({}).every(schema).map(({ value, marks }) => [(value as Json[]).length, marks.has(mark(schema, 'repeat'))]);
    assert.deepEqual(repeats({ type: 'array', minItems: 2, maxItems: 3, items: { type: 'null' } }), [[2, true], [2, true], [2, true], [3, true]]);
    assert.deepEqual(repeats({ type: 'array', maxItems: 1, items: { type: 'null' } }), [[0, false], [1, false], [1, false]]);
});
