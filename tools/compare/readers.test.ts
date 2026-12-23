// The gate's second half, and the two held to one another: that every answer the tree's document allows is asked of an SDK, that a
// change made in every place of those answers is found by the comparison, and refused by a reader that refuses it, and that the gate says
// so where they differ. An SDK of 1.0.0 refuses what it does not know and one of this tree takes it: the last release is here the one and
// then the other, each held to its own documents by its TypeScript SDK; the gate itself reads with both of a release's SDKs.

import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { after, test } from 'node:test';
import { isObject, resolverOf, validate, type Json, type JsonObject, type Resolver } from '../../packages/surface/src/jsonSchema.ts';
import { PAST, Values, answersOf, type Answer } from './answers.ts';
import { REPO, documentsOf, readSaid } from './check.ts';
import { answerOf, compareDocuments, operationsOf, type Documents } from './documents.ts';
import { disagreements, questionsOf, type Read } from './gate.ts';
import { askedOf, readByTypeScript, readingOf, sdkOf, type Asked, type Reading } from './readers.ts';
import { takenOut, versionOf, type Version } from './release.ts';
import { refusable, verdictOf, type Finding } from './rules.ts';
import { UNDECLARED, mark, membersOf, nodeOf, refuses, requiredOf, typesOf, unionOf } from './schemas.ts';
import { Unwritten, takesTexts, textsOf } from './texts.ts';

/** A release as the last one: where its packages are, its documents, and how its SDK is asked each operation. */
type Last = { readonly name: string; readonly folder: string; readonly documents: Documents; readonly asked: ReadonlyMap<string, Asked> };
const lastOf = async (name: string, folder: string): Promise<Last> => ({ name, folder, documents: await documentsOf(folder), asked: await askedOf(folder) });

// 1.0.0 by its commit, which a whole clone holds with the release's tag or without it.
const FOLDER = takenOut(REPO, { tag: 'v1.0.0', commit: 'ec20c66cc3bc62a13f95042787e14b98f03d0871', version: versionOf('1.0.0') as Version });
after(() => { rmSync(FOLDER, { recursive: true, force: true }); });
const [FIRST, TREE] = [await lastOf('1.0.0', FOLDER), await lastOf('this tree', REPO)];
const { core: OWN } = TREE.documents;
const CORE = resolverOf(OWN);

/** The nodes the core's answers reach, each once: those an SDK is asked for. */
function nodesOf(core: JsonObject, resolve: Resolver, asked = TREE.asked): readonly JsonObject[] {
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
            if (asked.has(id) && /^2/.test(status) && schema !== undefined) walk(schema);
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
    const { answers, unwritten, refused } = answersOf(OWN, new Set(TREE.asked.keys()));
    assert.deepEqual([[...unwritten], refused], [[], []]);
    const seen = new Set(answers.flatMap(({ marks }) => [...marks]));
    const expected = nodesOf(OWN, CORE).flatMap((node) => {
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
    const most = (word: string): number => Math.max(...nodesOf(OWN, CORE).map((node) => (typeof node[word] === 'number' ? node[word] : 0)));
    assert.deepEqual([most('maxItems') < PAST.items, most('maxLength') < PAST.characters], [true, true], `${most('maxItems')} items and ${most('maxLength')} characters: more than answers.ts writes where no bound is (PAST)`);
    for (const { operationId, status, body } of answers) {
        if (status >= 300 || body === undefined) continue;
        const response = (operationsOf(OWN).get(operationId)?.said.responses as JsonObject)[status] as JsonObject;
        const { schema } = answerOf(typeof response.$ref === 'string' ? CORE(response.$ref) as JsonObject : response);
        assert.deepEqual(validate(body, schema, CORE), [], `${operationId} ${status}`);
    }
});

/** What a release's TypeScript SDK made of each answer, by all that the answer holds: a later document's are mostly the release's own, and each is read once. */
const READ = new Map<string, Reading>();
async function readOnce({ name, folder, asked }: Last, answers: readonly Answer[]): Promise<readonly Reading[]> {
    const keys = answers.map(({ operationId, status, encrypted, body }) => JSON.stringify([name, operationId, status, encrypted, body === undefined, body]));
    const unread = new Map(keys.flatMap((key, at) => (READ.has(key) ? [] : [[key, answers[at] as Answer] as const])));
    const readings = await readByTypeScript(folder, asked, [...unread.values()]);
    [...unread.keys()].forEach((key, at) => { READ.set(key, readings[at] as Reading); });
    return keys.map((key) => READ.get(key) as Reading);
}

/** The gate's second half on a later document of a release's core, read by that release's TypeScript SDK, twice over in place of the two. */
async function held(last: Last, core: JsonObject): Promise<{ readonly findings: readonly Finding[]; readonly answers: readonly Answer[]; readonly read: Read; readonly problems: readonly string[]; readonly refused: readonly string[] }> {
    const { documents, asked } = last;
    const names = new Set(asked.keys());
    const [findings, { answers, unwritten, refused }, { empty, unknown }] = [compareDocuments(documents, { ...documents, core }), answersOf(core, names), questionsOf(documents.core, names)];
    const readings = await readOnce(last, [...answers, empty, ...(unknown === null ? [] : [unknown])]);
    const read = { name: 'TypeScript', readings: readings.slice(0, answers.length), empty: readings[answers.length] as Reading, unknown: readings[answers.length + 1] ?? null };
    return { findings, answers, read, refused, problems: disagreements(findings, answers, [read, { ...read, name: 'other' }], { unwritten }) };
}

for (const [last, unknown] of [[FIRST, 'refused'], [TREE, 'taken']] as const) {
    test(`every operation the SDK of ${last.name} knows is asked, it takes each answer of its own document, and a member it does not know is ${unknown}`, async () => {
        assert.deepEqual(Object.keys((await sdkOf(last.folder)).OPERATIONS).filter((id) => !last.asked.has(id)), []);
        const { findings, answers, read, problems } = await held(last, last.documents.core);
        assert.deepEqual([findings, problems, read.empty, read.unknown], [[], [], 'refused', unknown]);
        assert.deepEqual([...new Set(read.readings)].filter((reading) => reading !== 'taken' && reading !== 'beside'), []);
        assert.ok(answers.some(({ encrypted }) => encrypted) && answers.some(({ status }) => status >= 400) && answers.some(({ body }) => body === undefined), 'the control: encrypted, refused and empty ones among them');
    });
}

/**
 * One change, made wherever a node of the answers takes it, and what it is to an SDK: an answer that `grows`, as every finding of it says;
 * one more thing it does not know, of which some is a break for a program, `unknown`; or what any SDK refuses, `broken`.
 */
const SWEEPS: ReadonlyArray<readonly [string, 'grows' | 'unknown' | 'broken', (node: JsonObject) => unknown]> = [
    ['a member more of each closed object', 'grows', (node) => isObject(node.properties) && refuses(node) && (node.properties.notYet = { type: 'integer' })],
    ['a value more of each list', 'unknown', (node) => Array.isArray(node.enum) && typeof node.enum[0] === 'string' && node.enum.push('not-yet')],
    ['each longer bound', 'grows', (node) => ['maximum', 'maxLength', 'maxItems'].filter((word) => typeof node[word] === 'number' && (node[word] as number) < 9_999).map((word) => { node[word] = node[word] as number + 1; })],
    ['each smaller bound', 'grows', (node) => ['minimum', 'minLength', 'minItems'].filter((word) => typeof node[word] === 'number' && (word === 'minimum' || node[word] as number > 0)).map((word) => { node[word] = node[word] as number - 1; })],
    ['each bound, no longer asked', 'grows', (node) => ['maximum', 'maxLength', 'maxItems', 'minimum', 'minLength', 'minItems'].filter((word) => typeof node[word] === 'number' && !(word.startsWith('min') && word !== 'minimum' && node[word] === 0)).map((word) => delete node[word])],
    ['each list of distinct items', 'grows', (node) => delete node.uniqueItems],
    ['each closed object, open', 'grows', (node) => refuses(node) && delete node.additionalProperties],
    ['each closed object, open to texts', 'grows', (node) => refuses(node) && (node.additionalProperties = { type: 'string' })],
    ['each member that is always there', 'broken', (node) => Array.isArray(node.required) && (node.required = node.required.slice(1))],
    ['a null more of each type', 'broken', (node) => typeof node.type === 'string' && node.const === undefined && node.enum === undefined && (node.type = [node.type, 'null'])],
    ["each text's form", 'broken', (node) => delete node.pattern],
    ['a list in place of each text', 'broken', (node) => node.type === 'string' && node.enum === undefined && node.const === undefined && (node.enum = ['not-yet']) && delete node.pattern && delete node.format],
    ['a text beside each of a form of its own', 'broken', (node) => typeof node.format === 'string' && Object.assign(node, { type: undefined, format: undefined, pattern: undefined, anyOf: [{ type: node.type, format: node.format }, { enum: ['not-yet'] }] })],
];

for (const [name, kind, change] of SWEEPS) {
    for (const last of [FIRST, TREE]) test(`the two halves say one thing of ${name}, read by the SDK of ${last.name}`, async () => {
        const core = structuredClone(last.documents.core);
        for (const node of nodesOf(core, resolverOf(core), last.asked)) change(node);
        const { findings, answers, read, problems, refused } = await held(last, core);
        assert.deepEqual(problems, []);
        const ofAnswers = findings.filter(({ rule }) => rule.startsWith('answer.'));
        assert.ok(ofAnswers.length > 2, 'the control: it is found');
        if (kind === 'grows') assert.deepEqual(ofAnswers.filter((finding) => verdictOf(finding) !== 'grows' || !refusable(finding)), []);
        // What the comparison says of an answer the SDK is asked as well, but for a value of two forms that the document itself refuses.
        const unasked = kind === 'grows' ? ofAnswers.filter(({ marks: [first] }) => !answers.some(({ marks }) => marks.has(first as string))) : [];
        assert.ok(unasked.length === 0 || (unasked.length < 3 && refused.length > 0), unasked.map(({ rule, place }) => `${rule} ${place}`).join('\n'));
        // An SDK that takes what it does not know takes each of these answers, unless it is broken: gate.ts holds each refusal of the other.
        assert.equal(read.readings.includes('refused'), kind === 'broken' || read.unknown === 'refused');
    });
}

for (const last of [FIRST, TREE]) test(`a name one form of an answer refused, and no longer: the SDK of ${last.name} does with it as with any it does not know, and the comparison says why`, async () => {
    const core = structuredClone(last.documents.core);
    const form = nodesOf(core, resolverOf(core), last.asked).find((node) => isObject(node.properties) && Object.values(node.properties).includes(false)) as JsonObject;
    const names = Object.entries(form.properties as JsonObject).filter(([, schema]) => schema === false).map(([name]) => name);
    for (const name of names) delete (form.properties as JsonObject)[name];
    const { findings, answers, read, problems } = await held(last, core);
    assert.deepEqual([[...new Set(findings.map(({ rule, names: [name] }) => `${rule} ${name}`))].sort(), problems], [names.map((name) => `answer.member.more ${name}`).sort(), []]);
    assert.deepEqual(names.map((name) => [...new Set(read.readings.filter((_, at) => answers[at]?.marks.has(mark(form, 'member', name))))]), names.map(() => [read.unknown]));
});

test('a success under a status the release never answered: its SDKs refuse it, and the comparison says why', async () => {
    const core = structuredClone(OWN);
    const responses = operationsOf(core).get('createProject')?.said.responses as JsonObject;
    responses[202] = structuredClone(responses[201] as Json);
    const { findings, answers, read, problems } = await held(TREE, core);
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
    // One that grows where its schema left room is refused by no SDK: it explains no refusal, and that they take it is no news.
    const open: Finding = { ...grown, rule: 'answer.member.more.open' };
    assert.match(String(of([open], [answer()], read('refused'))), /finds nothing in/);
    assert.deepEqual(of([open], [answer()], read('taken')), []);
    assert.match(String(of([grown], [answer()], read('refused'), { ...read('taken'), name: 'Python' })), /the TypeScript SDK and the Python one read 1 answers otherwise/);
    // One SDK that takes what it does not know, and one that refuses it, are said to differ in that, and in nothing that follows from it.
    const APART = ['READERS  the TypeScript SDK and the Python one read a member the last release does not declare otherwise than each other: refused, and taken'];
    assert.deepEqual(of([grown], [answer()], read('taken'), { ...read('taken'), name: 'Python', unknown: 'taken' }), APART);
    const unread = () => ({ ...read('taken'), unknown: { unread: 'no answer' } });
    assert.deepEqual(of([grown], [answer()], unread(), { ...unread(), name: 'Python' }), [], 'neither was asked it, for one reason');
    assert.match(String(of([], [answer()], read({ unread: 'request_unanswered: no answer' }))), /the TypeScript SDK was not asked readThing 200.*request_unanswered/);
    assert.match(String(of([], [answer()], { ...read('taken'), empty: 'taken' })), /takes an empty answer/);
    assert.match(String(of([], [answer({ encrypted: true }), answer({ encrypted: true })], read('beside', 'beside'))), /opens no encrypted answer of readThing/);
    assert.deepEqual(of([], [answer({ encrypted: true }), answer({ encrypted: true })], read('beside', 'taken')), []);
    assert.match(String(disagreements([], [answer()], [read('taken'), read('taken')], { unasked: ['makeThing'] })), /^READERS {2}the SDKs of the last release send no request for makeThing, which the tree serves\n/);
    assert.match(String(disagreements([], [answer()], [read('taken'), read('taken')], { unwritten: new Map([['a text of the form x', ['readThing', 'listThings']]]) })), /^READERS {2}no answer is written of readThing, listThings: a text of the form x\n {4}instead {2}teach it/);
    assert.equal(of([], Array.from({ length: 9 }, () => answer()), { ...read(...Array.from({ length: 9 }, (): Reading => 'refused')) }).filter((line) => /more answers refused so/.test(String(line))).length, 1);
});

test('what the gate says it read: how many answers, how many refused, and how many up to the part no one here writes', () => {
    assert.equal(readSaid('v1.0.0', ['taken', 'beside', 'refused', 'beside', 'beside'], ['readThing', 'makeThing', 'dropThing'], new Set(['readThing', 'gone'])),
        "  5 answers of the core read by both SDKs of v1.0.0, 1 refused, 3 read up to the masker's part alone, which the gate does not write; 2 operations of 3 are not theirs to ask");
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
