// The values the gate's messages print (tools/surface/jsonSchema.ts, pyRepr), each in one form, so that a variant's expected
// line is the message word for word: a string in single quotes, or in double ones when it holds a single one and no double
// one, every character it does not print escaped; None for null, True and False. And a name a schema or an instance holds,
// looked up as the object's own member: never one of Object's prototype. And an object's member's name held to the schema's
// propertyNames, as the clients hold an opened tool's fields' names before they seal a call. And a tuple's places, each read
// against its own schema by its position, as the clients hold a record's id to its Space and its id.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSchema, pyRepr, pyStr, resolverOf, validate, type Json } from './jsonSchema.ts';

/** [a string, as the gate's messages quote it]: quotes, backslashes, controls, and characters it prints and does not. */
const STRINGS: Array<[string, string]> = [
    [
        "the owner's decision",
        "\"the owner's decision\""
    ],
    [
        "back\\slash",
        "'back\\\\slash'"
    ],
    [
        "a\ttab",
        "'a\\ttab'"
    ],
    [
        "both ' and \"",
        "'both \\' and \"'"
    ],
    [
        "line\nbreak",
        "'line\\nbreak'"
    ],
    [
        "caf\u00e9",
        "'caf\u00e9'"
    ],
    [
        "nb\u00a0space",
        "'nb\\xa0space'"
    ],
    [
        "sep\u2028line",
        "'sep\\u2028line'"
    ],
    [
        "emoji \ud83d\ude00",
        "'emoji \ud83d\ude00'"
    ],
    [
        "lone \ud800 surrogate",
        "'lone \\ud800 surrogate'"
    ],
    [
        "del\u007fchar",
        "'del\\x7fchar'"
    ],
    [
        "ctl\u0001x",
        "'ctl\\x01x'"
    ],
    [
        "zw\u200bspace",
        "'zw\\u200bspace'"
    ],
    [
        "plain",
        "'plain'"
    ],
    [
        "",
        "''"
    ],
    [
        "'",
        "\"'\""
    ],
    [
        "\"",
        "'\"'"
    ],
    [
        "'\"",
        "'\\'\"'"
    ],
    [
        "bell\u0007",
        "'bell\\x07'"
    ],
    [
        "cr\rx",
        "'cr\\rx'"
    ]
];

test('a string as Python\'s repr writes it: its quotes chosen as Python chooses them, every character it does not print escaped', () => {
    for (const [text, python] of STRINGS) assert.equal(pyRepr(text), python, JSON.stringify(text));
});

test('a list, an object, None, True, False and numbers as Python\'s repr writes them, the keys as strings are', () => {
    assert.equal(pyRepr({ "k'ey": ['a', null, true, 1.5, 2] }), '{"k\'ey": [\'a\', None, True, 1.5, 2]}');
    assert.equal(pyRepr(undefined), 'None');
    assert.equal(pyRepr(false), 'False');
    assert.equal(pyStr("the owner's decision"), "the owner's decision", 'a string bare in an f-string');
});

test('a name of Object\'s prototype is a member like any other: required, refused beside a closed schema, never inherited', () => {
    const resolve = resolverOf({});
    for (const name of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', '__proto__']) {
        // An instance holding the member, as JSON reads it: a literal's __proto__ would set the prototype instead.
        const holding = JSON.parse(`{${JSON.stringify(name)}: 1}`) as Json;
        assert.deepEqual(validate(holding, { type: 'object', properties: {}, additionalProperties: false }, resolve), [`$: property ${name} is not allowed`], name);
        assert.deepEqual(validate({}, { type: 'object', properties: {}, required: [name] }, resolve), [`$: lacks ${name}`], name);
        const problems: string[] = [];
        checkSchema({ type: 'object', properties: {}, required: [name] }, '#', resolve, 'declaration', (_s, _w, message) => problems.push(message));
        assert.deepEqual(problems, [`required ${name} is not among the properties`], name);
        // The control: the member declared is the member found.
        assert.deepEqual(validate(holding, { type: 'object', properties: { [name]: { type: 'integer' } }, required: [name], additionalProperties: false }, resolve), [], `${name} declared`);
    }
});

// @lesson -- red with propertyNames left out of the keywords the surface may use, or with a member's name read against it no more
// (packages/surface/src/jsonSchema.ts): it holds that a name of no field's form is refused by the clients' validator, naming it.
test('@lesson an object\'s member\'s name is read against propertyNames, as a value is, at the name; a propertyNames neither a boolean nor a schema is the schema\'s problem', () => {
    const resolve = resolverOf({});
    const names = { type: 'object', propertyNames: { type: 'string', pattern: '^[a-z][a-z0-9_]{0,62}$' }, additionalProperties: { type: 'string' } };
    assert.deepEqual(validate({ holder: 'x', the_party: 'y' }, names, resolve), [], 'names of the form');
    const refused = validate({ holder: 'x', 'a field': 'y', Holder: 'z' }, names, resolve);
    assert.deepEqual(refused.map((error) => error.split(':')[1]?.trim()), ['the name of a field', 'the name of Holder'], refused.join(' | '));
    assert.deepEqual(validate({ holder: 'x' }, { type: 'object', propertyNames: false }, resolve), ['$: the name of holder: no value is allowed'], 'no name at all');
    const problems: string[] = [];
    for (const schema of [names, { type: 'object', propertyNames: true }, { type: 'object', propertyNames: 3 }, { type: 'object', propertyNames: { pattern: 4 } }]) {
        checkSchema(schema as Json, '#', resolve, 'declaration', (_s, where, message) => problems.push(`${where} ${message}`));
    }
    assert.deepEqual(problems, ['# propertyNames is neither a boolean nor a schema', '#/propertyNames pattern is not a string'], problems.join(' | '));
});

// @lesson -- red with a list's items read, and its repetitions scanned, before its bound (packages/surface/src/jsonSchema.ts): a client's
// thousands of fields cost as many errors and a quadratic scan before one is said.
test('@lesson a list past its maxItems is refused by its bound alone, before its items and the scan for repetitions: one error for 4,000 items off the list and repeated; within it, its items and its repetitions read', () => {
    const resolve = resolverOf({});
    const fields = { type: 'array', items: { type: 'string', enum: ['text', 'spaceId'] }, minItems: 1, maxItems: 16, uniqueItems: true };
    const many = Array.from({ length: 4_000 }, (_, i) => `TEST-${i % 7}`);
    assert.deepEqual(validate(many, fields, resolve, '$.fields'), ['$.fields: more than 16 items']);
    assert.deepEqual(validate(Array.from({ length: 17 }, () => 'text'), fields, resolve, '$.fields'), ['$.fields: more than 16 items'], 'one past it');
    assert.deepEqual(validate(['text', 'TEST-x', 'text'], fields, resolve, '$.fields'), ["$.fields[1]: not one of ['text', 'spaceId']", '$.fields[2]: repeats an item before it'], 'within it');
    assert.deepEqual(validate(['text', 'text', 'spaceId', 'text'], fields, resolve, '$.fields'), ['$.fields[1]: repeats an item before it', '$.fields[3]: repeats an item before it'],
        'each repeat by its place, from 0, never by what it holds');
});

// @lesson -- red with prefixItems left out of the keywords the surface may use, of the lists it must be and of the schemas read below
// it, with a tuple's place read against items, or with items read on the places too (packages/surface/src/jsonSchema.ts): it holds a
// tuple's places by their position, as draft 2020-12 reads them, the places a Space's id then a record's.
test('@lesson a tuple\'s place is read against its own schema, by its position, and items against the places past them alone; the places bound no length; a prefixItems empty, no list, or of a place that is no schema is the schema\'s problem', () => {
    const resolve = resolverOf({});
    const pair = { type: 'array', prefixItems: [{ type: 'string', pattern: '^space_' }, { type: 'string', pattern: '^[a-f0-9]{32}$' }], minItems: 2, maxItems: 2 };
    const [space, record] = [`space_${'0'.repeat(24)}`, '0'.repeat(32)];
    assert.deepEqual(validate([space, record], pair, resolve, '$.record'), [], 'the control: a Space, then a record');
    assert.deepEqual(validate([record, space], pair, resolve, '$.record'), ['$.record[0]: does not match ^space_', '$.record[1]: does not match ^[a-f0-9]{32}$']);
    assert.deepEqual(validate([record, record], pair, resolve, '$.record'), ['$.record[0]: does not match ^space_']);
    assert.deepEqual(validate([space, space], pair, resolve, '$.record'), ['$.record[1]: does not match ^[a-f0-9]{32}$']);
    const tail = { type: 'array', prefixItems: [{ type: 'string' }], items: { type: 'integer' } };
    assert.deepEqual(validate(['one', 2, 3], tail, resolve), [], 'items read past the places alone');
    assert.deepEqual(validate(['one', 'two'], tail, resolve), ['$[1]: a string, not integer']);
    assert.deepEqual(validate(['one'], { prefixItems: [{ type: 'string' }, { type: 'integer' }] }, resolve), [], 'the places bound no length');
    const problems: string[] = [];
    for (const schema of [pair, { prefixItems: [] }, { prefixItems: { type: 'string' } }, { prefixItems: [{ type: 'string' }, 3] }, { prefixItems: [{ pattern: 4 }] }]) {
        checkSchema(schema as Json, '#', resolve, 'declaration', (_s, where, message) => problems.push(`${where} ${message}`));
    }
    assert.deepEqual(problems, ['# prefixItems is empty or not a list', '# prefixItems is empty or not a list', '#/prefixItems/1 a schema that is not an object',
        '#/prefixItems/0 pattern is not a string']);
});
