// Every rule of the comparison on a surface of its own (smallSurface.ts), each by the change that calls for it: what the comparison
// finds, where it says it is, and what it is worth. A verdict stands here beside its case, so that the table of the rules (rules.ts)
// cannot come to say another one unseen.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isObject, jeq, resolverOf, type Json, type JsonObject, type Resolver } from '../../packages/surface/src/jsonSchema.ts';
import { REPO, documentsOf } from './check.ts';
import { compareDocuments, type Documents } from './documents.ts';
import { RULES, lineOf, verdictOf, type Finding } from './rules.ts';
import { saysLess } from './schemas.ts';
import { bundled, smallSurface } from './smallSurface.ts';

/** A node of a document by its members' names, for a lesson to change. */
const at = (document: JsonObject, ...path: readonly string[]): JsonObject => path.reduce((node, name) => node[name] as JsonObject, document);

/** The first of a list of nodes: the small surface has one command of the core's, one of its own and one tool. */
const first = (list: Json | undefined): JsonObject => (list as JsonObject[])[0] as JsonObject;

type Parts = { readonly d: Documents; readonly was: Documents; readonly S: (name: string, ...path: readonly string[]) => JsonObject; readonly op: (path: string, method: string) => JsonObject };

/** What the comparison finds once `change` is made to the later of two small surfaces, or to the earlier, `was`. */
function found(change: (parts: Parts) => void): readonly Finding[] {
    const [was, d] = [smallSurface(), smallSurface()];
    // A component stands in the core's document, in the edge's and in the tool's: a change of one is a change of them all.
    const S = (name: string, ...path: readonly string[]) => at(d.core, 'components', 'schemas', name, ...path);
    change({ d, was, S, op: (path, method) => at(d.core, 'paths', path, method) });
    const [known, later, tool] = [at(was.edge, 'components', 'schemas'), at(d.core, 'components', 'schemas'), (d.mcp.tools as JsonObject[])[0]?.outputSchema];
    if (jeq(d.edge.components, { schemas: known })) d.edge.components = { schemas: structuredClone(later) };
    if (isObject(tool) && jeq(tool.$defs, bundled(known))) tool.$defs = bundled(later);
    return compareDocuments(was, d);
}

/** The components a tool's answer holds, which its server hands the host: a lesson changes them alone, or as they are declared. */
const held = (documents: Documents): JsonObject => at(first(documents.mcp.tools), 'outputSchema', '$defs');

/** Those components with what is known of them written beside any other value, as an answer is declared to a host that shows it. */
function listing(defs: JsonObject, ...more: readonly string[]): void {
    const { oneOf, ...origin } = defs.Origin as JsonObject;
    delete at(defs, 'Thing').additionalProperties;
    defs.State = { type: 'string', anyOf: [{ enum: ['open', 'done', ...more] }, {}] };
    defs.Origin = { ...origin, type: 'object', required: ['type'], properties: { type: { type: 'string' } }, anyOf: [...(oneOf as JsonObject[]).map(({ additionalProperties, ...form }) => form), {}] };
}

/** A member of what one operation answers, in both releases, each with its own schema; and one of what another takes. */
const kinds = ({ d, was }: Parts, before: Json, after: Json): void => { for (const [{ core }, schema] of [[was, before], [d, after]] as const) at(core, 'components', 'schemas', 'Space', 'properties').kind = schema; };
const asks = ({ d, was }: Parts, before: Json, after: Json): void => { for (const [{ core }, schema] of [[was, before], [d, after]] as const) at(core, 'components', 'schemas', 'ThingCreate', 'properties').word = schema; };

/** What makes a thing answers it open, in both releases and in every document that holds it. */
const opened = ({ d, was }: Parts): void => { for (const documents of [was, d]) for (const defs of [at(documents.core, 'components', 'schemas'), at(documents.edge, 'components', 'schemas'), held(documents)]) delete at(defs, 'Thing').additionalProperties; };

/** What a command prints of its answer. */
const prints = ({ cli }: Documents): JsonObject => at(first(first(cli.commands).outputs), 'stdout', 'properties');

const said = (finding: Finding): string => `${verdictOf(finding)}, ${finding.rule}: ${finding.place}${finding.detail === '' ? '' : ` (${finding.detail})`}`;

/** Each change by the rules it calls for. */
const CASES: ReadonlyArray<readonly [string, (parts: Parts) => void, ...string[]]> = [
    // ---- what a request holds
    ['an optional member more in a request', ({ S }) => { S('ThingCreate', 'properties').label = { type: 'string' }; }, 'adds, request.member.more: ThingCreate.label'],
    ['a required one', ({ S }) => { S('ThingCreate', 'properties').label = { type: 'string' }; S('ThingCreate').required = ['name', 'label']; }, 'break, request.member.more.required: ThingCreate.label'],
    ['a member less', ({ S }) => { delete S('ThingCreate', 'properties').word; }, 'break, request.member.less: ThingCreate.word'],
    ['a member refused by name', ({ S }) => { S('ThingCreate', 'properties').word = false; }, 'break, request.member.less: ThingCreate.word'],
    ['a member now required', ({ S }) => { S('ThingCreate').required = ['name', 'word']; }, 'break, request.member.required: ThingCreate.word'],
    ['a member now optional', ({ S }) => { S('ThingCreate').required = []; }, 'adds, request.member.optional: ThingCreate.name'],
    ['a type more, a type less', ({ S }) => { S('ThingCreate', 'properties', 'word').type = ['string', 'null']; S('ThingCreate', 'properties', 'note').type = 'string'; },
        'break, request.type.less: ThingCreate.note (null)', 'adds, request.type.more: ThingCreate.word (null)'],
    ['a number where an integer was taken', ({ S }) => { S('ThingCreate', 'properties', 'size').type = 'number'; }, 'adds, request.type.more: ThingCreate.size (integer is number)'],
    ['an integer where a number was', ({ was }) => { at(was.core, 'components', 'schemas', 'ThingCreate', 'properties', 'size').type = 'number'; }, 'break, request.type.less: ThingCreate.size (number is integer)'],
    ['a bound wider, one narrower', ({ S }) => { Object.assign(S('ThingCreate', 'properties', 'name'), { minLength: 2, maxLength: 90 }); },
        'break, request.bound.narrower: ThingCreate.name (minLength 1 is 2)', 'adds, request.bound.wider: ThingCreate.name (maxLength 80 is 90)'],
    ['a bound gone, one new', ({ S }) => { delete S('ThingCreate', 'properties', 'name').maxLength; S('ThingCreate', 'properties', 'word').maxLength = 9; },
        'adds, request.bound.wider: ThingCreate.name (maxLength 80 is none)', 'break, request.bound.narrower: ThingCreate.word (maxLength none is 9)'],
    ['a parameter bound narrower', ({ op }) => { first(op('/v1/things', 'get').parameters).schema = { type: 'integer', minimum: 1, maximum: 50 }; }, 'break, request.bound.narrower: listThings ?limit (maximum 100 is 50)'],
    ['a body of fewer bytes, one of more', ({ op }) => { op('/v1/things', 'post')['x-gb-body-most'] = 900; op('/v1/search', 'post')['x-gb-body-most'] = 900; },
        'break, request.bound.narrower: createThing (x-gb-body-most 1000 is 900)', 'break, request.bound.narrower: search (x-gb-body-most none is 900)'],
    ['a text of any form', ({ S }) => { delete S('ThingCreate', 'properties', 'at').format; }, 'adds, request.text.free: ThingCreate.at (format date-time is none)'],
    ['a text of a form', ({ S }) => { S('ThingCreate', 'properties', 'word').pattern = '^a'; }, 'break, request.text.asked: ThingCreate.word (pattern none is ^a)'],
    ['a text of another form', ({ S }) => { S('ThingCreate', 'properties', 'at').format = 'date'; }, 'person, request.text.other: ThingCreate.at (format date-time is date)'],
    ['another default, and one said', ({ S }) => { S('ThingCreate', 'properties', 'size').default = 2; S('ThingCreate', 'properties', 'word').default = 'a'; },
        'break, request.default.other: ThingCreate.size (1 is 2)', 'person, request.default.said: ThingCreate.word (none is a)'],
    ['a form more, a form less', ({ S }) => { S('ThingCreate', 'properties', 'from').oneOf = [{ type: 'object', required: ['url'], properties: { url: { type: 'string' } } }, (S('ThingCreate', 'properties', 'from').oneOf as Json[])[0] as Json]; },
        'break, request.form.less: ThingCreate.from ({page})', 'adds, request.form.more: ThingCreate.from ({url})'],
    ['members of any name taken, and refused', ({ S }) => { delete S('Question').additionalProperties; S('ThingCreate', 'properties', 'labels').additionalProperties = false; },
        'break, request.closed: ThingCreate.labels', 'adds, request.open: Question'],
    ['an item twice, and no item twice', ({ S, was }) => { delete S('ThingCreate', 'properties', 'tags').uniqueItems; delete at(was.core, 'components', 'schemas', 'Thing', 'properties', 'tags').uniqueItems; },
        'declared, answer.distinct: Thing.tags', 'adds, request.repeats: ThingCreate.tags'],
    ['no item twice in a request', ({ was }) => { delete at(was.core, 'components', 'schemas', 'ThingCreate', 'properties', 'tags').uniqueItems; }, 'break, request.distinct: ThingCreate.tags'],
    ['any value, and a closed list', ({ S }) => { S('ThingCreate', 'properties', 'word').enum = ['a', 'b']; S('State').type = 'string'; delete S('State').enum; },
        'grows, answer.values.open: State', 'break, request.values.closed: ThingCreate.word', 'adds, request.values.open: State', 'declared, output.declared: things_create: Thing (it says less than it did)'],
    ['another choice of what a request must hold', ({ S }) => { S('Which').oneOf = [{ required: ['id'] }]; }, 'break, request.form.less: the choices of Which ({name})'],
    ['a union under its other word, where nothing tells its forms apart, and where something does', ({ was }) => { for (const path of [['Which'], ['ThingCreate', 'properties', 'from']]) { const node = at(was.core, 'components', 'schemas', ...path); node.anyOf = node.oneOf as Json; delete node.oneOf; } },
        'person, request.form.both: the choices of Which ({id} and {name})', 'words, words: the choices of Which (anyOf is oneOf)', 'words, words: ThingCreate.from (anyOf is oneOf)'],
    ['two forms that one value may be of', ({ S }) => { for (const form of S('ThingCreate', 'properties', 'from').oneOf as JsonObject[]) delete form.additionalProperties; },
        'adds, request.open: ThingCreate.from, the form {page}', 'adds, request.open: ThingCreate.from, the form {path}', 'person, request.form.both: ThingCreate.from ({path} and {page})'],
    ['a second union beside the first', ({ S }) => { S('Which').anyOf = [{ required: ['id'] }]; }, 'break, request.type.less: the choices of Which (any)'],
    ['a union beside a text', ({ S }) => { S('ThingCreate', 'properties', 'word').anyOf = [{ pattern: '^a' }]; }, 'break, request.text.asked: the choices of ThingCreate.word (pattern none is ^a)'],
    ['a list said as a union of its constants, and one with a value less', ({ d, was }) => {
        const listed = (core: JsonObject, name: string, ...values: string[]) => { at(core, 'components', 'schemas')[name] = { type: 'string', oneOf: values.map((value) => ({ const: value })) }; };
        listed(d.core, 'State', 'open', 'done');
        listed(was.core, 'Mode', 'all', 'some');
        listed(d.core, 'Mode', 'all');
        for (const { core } of [d, was]) at(core, 'components', 'schemas', 'ThingCreate', 'properties').mode = { $ref: '#/components/schemas/Mode' };
    }, 'break, request.value.less: Mode (some)'],
    ['other words of one value of such a list', ({ d, was }) => { for (const [{ core }, words] of [[was, 'All.'], [d, 'Every one.']] as const) at(core, 'components', 'schemas', 'Thing', 'properties').mode = { oneOf: [{ const: 'all', description: words }, { const: 'some' }] }; }, 'words, words: Thing.mode'],
    ['a component described where it is used', ({ S }) => { S('Thing', 'properties').state = { allOf: [{ $ref: '#/components/schemas/State' }], description: 'Where it is.' }; S('State').enum = ['open']; }, 'words, words: Thing.state', 'person, answer.value.less: State (done)', 'break, request.value.less: State (done)'],
    ['a value of several schemas together', ({ S }) => { S('ThingCreate', 'properties').word = { allOf: [{ type: 'string' }, { maxLength: 3 }] }; (S('ThingCreate', 'properties', 'from').oneOf as JsonObject[])[0] = { ...(S('ThingCreate', 'properties', 'from').oneOf as JsonObject[])[0], allOf: [{ minProperties: 1 }, {}] }; },
        'person, schema.keyword: ThingCreate.word (allOf none is [{"type":"string"},{"maxLength":3}])', 'person, schema.keyword: ThingCreate.from, the form {path} (allOf none is [{"minProperties":1},{}])'],
    ['an object that no longer says it is one', ({ S }) => { delete S('Question').type; }, 'person, schema.keyword: Question (type object is none)'],
    ['a member more in a request that took any name, and one that asks nothing', ({ S, was }) => { for (const question of [S('Question'), at(was.core, 'components', 'schemas', 'Question')]) delete question.additionalProperties; Object.assign(S('Question', 'properties'), { since: { type: 'string' }, note: {} }); },
        'person, request.member.more.open: Question.since', 'adds, request.member.more: Question.note'],
    ['a member more where every name was held to a schema', ({ S }) => { S('ThingCreate', 'properties', 'labels').properties = { size: { type: 'integer' } }; },
        'adds, request.member.more: ThingCreate.labels.size', 'adds, request.type.more: ThingCreate.labels.size (integer)', 'break, request.type.less: ThingCreate.labels.size (string)'],
    ['a sealed request, read as another is', ({ S }) => { S('Question', 'properties').since = { type: 'string' }; S('Question').required = ['text', 'since']; }, 'break, request.member.more.required: Question.since'],
    // What stands beside a schema held whole, a name refused by itself, what asks nothing, and what is taken still.
    ['a type beside a schema held whole, which leaves out some of what it took', (parts) => { const any: Json = { anyOf: [{ type: 'string' }, { type: ['array', 'number'] }, { type: 'object' }] }; asks(parts, any, { type: ['object', 'integer'], description: 'It.', allOf: [any] }); },
        'break, request.type.less: ThingCreate.word (array)', 'break, request.type.less: ThingCreate.word (number is integer)', 'break, request.type.less: ThingCreate.word (string)', 'words, words: ThingCreate.word'],
    ['one that leaves out nothing', (parts) => { asks(parts, { type: 'string', maxLength: 9 }, { type: 'string', allOf: [{ type: 'string', maxLength: 9 }] }); }],
    ['one of another type, and one beside a schema that names none', (parts) => { asks(parts, { type: ['string', 'null'] }, { type: 'object', allOf: [{ type: ['string', 'null'] }] }); parts.S('ThingCreate', 'properties').tags = { type: 'array', allOf: [{ uniqueItems: true, items: { type: 'string' } }] }; },
        'break, request.type.less: ThingCreate.word (any value, or none)'],
    ['one beside members, whose schema took what is no object', (parts) => { const members: Json = { properties: { a: { type: 'string' } } }; asks(parts, members, { type: 'object', allOf: [members] }); }, 'person, schema.keyword: ThingCreate.word (type none is object)'],
    ['a name refused by itself, which was taken', (parts) => { asks(parts, { type: 'object' }, { type: 'object', properties: { a: false } }); }, 'break, request.member.less: ThingCreate.word.a'],
    ['one refused no more', (parts) => { asks(parts, { type: 'object', properties: { a: false } }, { type: 'object' }); }, 'adds, request.member.more: ThingCreate.word.a'],
    ['one refused by itself, and then with every other', (parts) => { asks(parts, { type: 'object', properties: { a: false } }, { type: 'object', additionalProperties: false }); }, 'break, request.closed: ThingCreate.word'],
    ['and the other way about', (parts) => { asks(parts, { type: 'object', additionalProperties: false }, { type: 'object', properties: { a: false } }); }, 'adds, request.open: ThingCreate.word'],
    ['a member more where any was said to be taken', (parts) => { asks(parts, { type: 'object', additionalProperties: true }, { type: 'object', additionalProperties: true, properties: { a: { type: 'string' } } }); }, 'person, request.member.more.open: ThingCreate.word.a'],
    ['a value beside a text that is taken still, and wider', (parts) => { asks(parts, { type: 'string', maxLength: 9 }, { description: 'It.', anyOf: [{ const: '-' }, { type: 'string', maxLength: 12 }] }); },
        'adds, request.bound.wider: ThingCreate.word (maxLength 9 is 12)', 'adds, request.form.more: ThingCreate.word (-)', 'words, words: ThingCreate.word'],
    ['a text beside another', (parts) => { asks(parts, { type: 'string' }, { anyOf: [{ type: 'string', pattern: '^@' }, { type: 'string', description: 'Any.' }] }); }, 'adds, request.form.more: ThingCreate.word (string)', 'words, words: ThingCreate.word'],
    ['a form, a type and a value that another takes', (parts) => { asks(parts, { anyOf: [{ type: 'string', maxLength: 3 }, { type: 'string', maxLength: 5 }, { type: 'integer' }, { type: 'number' }] }, { anyOf: [{ type: 'string', maxLength: 5 }, { type: 'number' }] }); parts.S('ThingCreate').required = ['name']; },
        'words, words: ThingCreate.word (integer is said by itself no more)', 'words, words: ThingCreate.word (string is said by itself no more)'],
    ['a value listed no more, beside any text', (parts) => { asks(parts, { type: 'string', anyOf: [{ enum: ['a', 'b'] }, {}] }, { type: 'string', anyOf: [{ enum: ['a'] }, {}] }); }, 'words, words: ThingCreate.word (b is listed no more)'],
    ['one value in place of another, beside a text that takes both', (parts) => { asks(parts, { anyOf: [{ const: 'a' }, { type: 'string' }] }, { anyOf: [{ const: 'b' }, { type: 'string' }] }); }, 'adds, request.value.more: ThingCreate.word (b)', 'words, words: ThingCreate.word (a is listed no more)'],
    ['and beside one that takes neither', (parts) => { const text = { type: 'string', pattern: '^x' }; asks(parts, { anyOf: [{ const: 'a' }, text] }, { anyOf: [{ const: 'b' }, text] }); }, 'break, request.value.less: ThingCreate.word (a is b)'],
    ['a word no longer taken beside a date', (parts) => { asks(parts, { anyOf: [{ const: 'now' }, { type: 'string', format: 'date-time' }] }, { type: 'string', format: 'date-time' }); }, 'break, request.form.less: ThingCreate.word (now)'],
    ['one beside a date held whole', (parts) => { const date: Json = { allOf: [{ type: 'string', format: 'date-time' }, { maxLength: 40 }] }; asks(parts, { anyOf: [{ const: 'now' }, date] }, { anyOf: [date] }); }, 'break, request.type.less: ThingCreate.word (string)'],
    ['one beside a date that a component is', (parts) => { for (const { core } of [parts.was, parts.d]) at(core, 'components', 'schemas').When = { type: 'string', format: 'date-time' }; const when: Json = { $ref: '#/components/schemas/When' }; asks(parts, { anyOf: [{ enum: ['now', 'later'] }, when] }, { anyOf: [{ enum: ['now'] }, when] }); },
        'break, request.value.less: ThingCreate.word (later)'],
    ['a bound that asks nothing', (parts) => { asks(parts, { type: ['string', 'array'] }, { type: ['string', 'array'], minLength: 0, minItems: 0, uniqueItems: false }); }, 'words, words: ThingCreate.word (minItems none is 0)', 'words, words: ThingCreate.word (minLength none is 0)'],
    ['a bound beside members, of a schema that names no type', (parts) => { asks(parts, { properties: {}, maxLength: 2 }, { properties: {}, maxLength: 1 }); }, 'break, request.bound.narrower: ThingCreate.word (maxLength 2 is 1)'],
    // ---- a component on two sides
    ['a value more of a list both sides hold', ({ S }) => { S('State').enum = ['open', 'done', 'kept']; }, 'grows, answer.value.more: State (kept)', 'adds, request.value.more: State (kept)'],
    ['a value less of it', ({ S }) => { S('State').enum = ['open']; }, 'person, answer.value.less: State (done)', 'break, request.value.less: State (done)'],
    // ---- what an answer holds
    ['a member more in an answer, closed', ({ S }) => { S('Thing', 'properties').colour = { type: 'string' }; }, 'grows, answer.member.more: Thing.colour'],
    ['one in an answer declared open', ({ S }) => { S('Space', 'properties').colour = { type: 'string' }; }, 'grows, answer.member.more.open: Space.colour'],
    ['one in an encrypted answer', ({ S }) => { S('Found', 'properties').more = { type: 'boolean' }; }, 'grows, answer.member.more: Found.more'],
    ['a required one', ({ S }) => { S('Thing', 'properties').colour = { type: 'string' }; (S('Thing').required as Json[]).push('colour'); }, 'break, answer.member.more.required: Thing.colour'],
    ['a secret more', ({ S }) => { S('Thing', 'properties').token = { type: 'object', properties: { value: { type: 'string', 'x-gb-secret': true } } }; }, 'break, answer.secret.more: Thing.token'],
    ['a form more that holds a secret', ({ S }) => { (S('Origin').oneOf as Json[]).push({ type: 'object', required: ['type'], properties: { type: { const: 'vault' }, token: { type: 'string', 'x-gb-secret': true } } }); }, 'break, answer.secret.more: Origin ({type})'],
    ['a member said deprecated, and a parameter', ({ S, op }) => { S('Thing', 'properties', 'note').deprecated = true; S('ThingCreate', 'properties').state = { $ref: '#/components/schemas/State', deprecated: true }; first(op('/v1/things', 'get').parameters).deprecated = true; },
        'adds, schema.deprecated: Thing.note', 'adds, schema.deprecated: ThingCreate.state', 'adds, schema.deprecated: listThings ?limit'],
    ['a member asked for and declared nowhere', ({ S }) => { S('Space').required = ['id', 'colour']; }, 'break, answer.member.required: Space.colour'],
    ['one no longer', ({ was }) => { at(was.core, 'components', 'schemas', 'Space').required = ['id', 'colour']; }, 'break, answer.member.optional: Space.colour'],
    ['a member said a secret', ({ S }) => { S('Thing', 'properties', 'note')['x-gb-secret'] = true; }, 'person, schema.secret: Thing.note (x-gb-secret none is true)'],
    ['a member less', ({ S }) => { delete S('Thing', 'properties').note; }, 'break, answer.member.less: Thing.note'],
    ['a member that may be absent', ({ S }) => { S('Thing').required = ['id', 'state', 'from']; }, 'break, answer.member.optional: Thing.name'],
    ['a member always there', ({ S }) => { (S('Thing').required as Json[]).push('note'); }, 'break, answer.member.required: Thing.note'],
    ['a closed list for any value', ({ S }) => { S('Thing', 'properties', 'note').enum = ['a']; }, 'declared, answer.values.closed: Thing.note'],
    ['an end more of a job', ({ S }) => { (S('Job', 'properties', 'state').enum as Json[]).push('expired'); S('Outcome', 'x-gb-outcome-by-state').expired = 'reason'; }, 'break, answer.state.end: Job.state (expired)'],
    ['a state more that is no end', ({ S }) => { (S('Job', 'properties', 'state').enum as Json[]).push('paused'); }, 'person, answer.state.more: Job.state (paused)'],
    ['another outcome of a state', ({ S }) => { S('Outcome', 'x-gb-outcome-by-state').failed = 'made'; }, 'person, schema.keyword: Outcome (x-gb-outcome-by-state, failed reason is made)'],
    ['another constant', ({ S }) => { at((S('Origin').oneOf as JsonObject[])[0] as JsonObject, 'properties', 'type').const = 'files'; }, 'break, answer.constant: Origin, the form {type, path}.type (file is files)'],
    ['other words in a sentence held as a constant', ({ S }) => { S('Thing', 'properties', 'nextStep').const = 'Ask for it again.'; }, 'grows, answer.sentence: Thing.nextStep (Read it again. is Ask for it again.)'],
    ['a type more in an answer, a type less', ({ S }) => { S('Thing', 'properties', 'note').type = ['string', 'null']; S('Thing', 'properties', 'size').type = 'integer'; },
        'break, answer.type.less: Thing.size (null)', 'break, answer.type.more: Thing.note (null)'],
    ['a bound wider in an answer, one narrower', ({ S }) => { S('ThingPage', 'properties', 'items').maxItems = 200; S('Thing', 'properties', 'name').maxLength = 40; },
        'declared, answer.bound.narrower: Thing.name (maxLength 80 is 40)', 'grows, answer.bound.wider: ThingPage.items (maxItems 100 is 200)'],
    ['a text of another form', ({ S }) => { S('Thing', 'properties', 'id').pattern = '^thing_[a-z]{5}$'; }, 'person, answer.text: Thing.id (pattern ^thing_[a-z]{4}$ is ^thing_[a-z]{5}$)'],
    ['a form more that keeps what each has', ({ S }) => { (S('Origin').oneOf as Json[]).push({ type: 'object', additionalProperties: false, required: ['type', 'url'], properties: { type: { const: 'url' }, url: { type: 'string' } } }); }, 'grows, answer.form.more: Origin ({type, url})'],
    ['a form more that does not', ({ S }) => { (S('Origin').oneOf as Json[]).push({ type: 'object', additionalProperties: false, required: ['url'], properties: { url: { type: 'string' } } }); }, 'break, answer.form.other: Origin ({url})'],
    ['a form less', ({ S }) => { (S('Origin').oneOf as Json[]).pop(); }, 'person, answer.form.less: Origin ({type, page})'],
    ['two forms of an answer that one may be of', ({ S, was }) => { for (const outcome of [S('Outcome'), at(was.core, 'components', 'schemas', 'Outcome')]) for (const form of outcome.oneOf as JsonObject[]) delete form.additionalProperties; S('Outcome').anyOf = S('Outcome').oneOf as Json; delete S('Outcome').oneOf; },
        'person, answer.form.both: Outcome ({made} and {reason})', 'words, words: Outcome (oneOf is anyOf)'],
    ['an answer declared open, one closed', ({ S }) => { delete S('Job').additionalProperties; S('Space').additionalProperties = false; }, 'declared, answer.closed: Space', 'grows, answer.open: Job'],
    ['an item twice in an answer', ({ S }) => { delete S('Thing', 'properties', 'tags').uniqueItems; }, 'grows, answer.repeats: Thing.tags'],
    ['a name refused by itself no more, and one refused', (parts) => { kinds(parts, { type: 'object', properties: { a: false } }, { type: 'object', properties: { b: false } }); }, 'grows, answer.member.more: Space.kind.a', 'declared, answer.closed: Space.kind.b'],
    ['values listed in place of a text of a form, each read by it', (parts) => { kinds(parts, { type: 'string', pattern: '^[a-z]+$', maxLength: 5 }, { type: 'string', enum: ['done', 'not yet', 'waiting'] }); },
        'declared, answer.values.closed: Space.kind', 'grows, answer.value.more: Space.kind (not yet)', 'grows, answer.value.more: Space.kind (waiting)'],
    ['values listed in place of one text of two, each of which one takes', (parts) => { const [a, b] = [{ type: 'string', pattern: '^a' }, { type: 'string', pattern: '^b' }]; kinds(parts, { anyOf: [a, b] }, { anyOf: [{ enum: ['a1', 'b1'] }, b] }); }, 'declared, answer.values.closed: Space.kind'],
    ['one value in place of another, beside a text that takes both, in an answer', (parts) => { kinds(parts, { anyOf: [{ const: 'a' }, { type: 'string' }] }, { anyOf: [{ const: 'b' }, { type: 'string' }] }); }, 'grows, answer.value.more.open: Space.kind (b)', 'person, answer.value.less: Space.kind (a)'],
    ['other words of a sentence beside a text that takes both', (parts) => { kinds(parts, { anyOf: [{ const: 'It is old.' }, { type: 'string' }] }, { anyOf: [{ const: 'It is older.' }, { type: 'string' }] }); }, 'grows, answer.value.more.open: Space.kind (It is older.)', 'words, words: Space.kind (It is old. is listed no more)'],
    ['a word beside a date', (parts) => { const date = { type: 'string', format: 'date-time' }; kinds(parts, date, { anyOf: [{ const: 'never' }, date] }); }, 'person, answer.text: Space.kind (never)'],
    ['a word in place of a date', (parts) => { kinds(parts, { type: 'string', format: 'date-time' }, { enum: ['never'] }); }, 'declared, answer.values.closed: Space.kind', 'person, answer.text: Space.kind (never)'],
    ['a text beside a date', (parts) => { const date = { type: 'string', format: 'date-time' }; kinds(parts, date, { anyOf: [{ type: 'string' }, date] }); }, 'person, answer.text: Space.kind (string)'],
    ['a word more of those known beside a date', (parts) => { const known = (...values: string[]): Json => ({ anyOf: [{ enum: values }, { type: 'string', format: 'date-time' }] }); kinds(parts, known('a'), known('a', 'b')); }, 'person, answer.text: Space.kind (b)'],
    ['values listed of a text that may be any', (parts) => { kinds(parts, { type: 'string' }, { type: 'string', anyOf: [{ enum: ['a', 'b'] }, {}] }); }, 'words, words: Space.kind (a, b is said by itself)'],
    ['a form more, and one less, among those known of what may be any value', (parts) => { const known = (...names: readonly string[]): Json => ({ anyOf: [...names.map((name) => ({ type: 'object', required: [name] })), {}] }); kinds(parts, known('a', 'b'), known('a', 'c')); },
        'person, answer.form.less: Space.kind ({b})', 'grows, answer.form.more.open: Space.kind ({c})'],
    ['one that holds a secret', (parts) => { kinds(parts, { anyOf: [{ type: 'object' }, {}] }, { anyOf: [{ type: 'object' }, { type: 'object', required: ['k'], properties: { k: { type: 'string', 'x-gb-secret': true } } }, {}] }); }, 'break, answer.secret.more: Space.kind ({k})'],
    ['a type that another takes', (parts) => { kinds(parts, { anyOf: [{ type: 'integer' }, { type: 'number' }] }, { type: 'number' }); }, 'words, words: Space.kind (integer is said by itself no more)'],
    ['a keyword no rule reads', ({ S }) => { S('Thing', 'properties', 'size').multipleOf = 2; }, 'person, schema.keyword: Thing.size (multipleOf none is 2)'],
    // ---- what a command prints, and a tool answers
    ['a member more of an open answer that a command prints without its secret', (parts) => { opened(parts); parts.S('Thing', 'properties').colour = { type: 'string' }; }, 'grows, answer.member.more.open: Thing.colour', 'grows, answer.member.more: gb things create output.colour'],
    ['the same, and the new command prints it', (parts) => { opened(parts); parts.S('Thing', 'properties').colour = { type: 'string' }; prints(parts.d).colour = { type: 'string' }; }, 'grows, answer.member.more.open: Thing.colour', 'grows, answer.member.more: gb things create output.colour'],
    ['one that the command alone says', ({ d }) => { prints(d).name = { type: 'string' }; }, 'grows, output.more: gb things create output.name (a member more in an answer, its object declared closed)'],
    ['one within what the command says of its own', ({ d, was }) => { for (const [{ cli }, more] of [[was, {}], [d, { path: { type: 'string' } }]] as const) at(first(first(cli.commands).outputs), 'stdout', 'properties').stored = { type: 'object', additionalProperties: false, properties: more }; },
        'grows, output.more: gb things create output.stored.path (a member more in an answer, its object declared closed)'],
    ['one within what it says of its own, declared open', ({ d, was }) => { for (const [{ cli }, more] of [[was, {}], [d, { path: { type: 'string' } }]] as const) at(first(first(cli.commands).outputs), 'stdout', 'properties').stored = { type: 'object', properties: more }; },
        'grows, output.more: gb things create output.stored.path (a member more in an answer, its object declared open)'],
    ['one of what another command prints', (parts) => { for (const { cli } of [parts.d, parts.was]) first(first(cli.commands).outputs).kind = 'response'; opened(parts); parts.S('Thing', 'properties').colour = { type: 'string' }; prints(parts.d).colour = { type: 'string' }; },
        'grows, answer.member.more.open: Thing.colour', 'grows, output.more: gb things create output.colour (a member more in an answer, its object declared closed)'],
    ['a value more of it', ({ d }) => { at(first(first(d.cli.commands).outputs), 'stdout', 'properties', 'state').enum = ['open', 'done']; }, 'grows, output.more: gb things create output.state (a value more in an answer: done)'],
    ['a member less of it', ({ d }) => { delete at(first(first(d.cli.commands).outputs), 'stdout', 'properties').state; }, 'break, answer.member.less: gb things create output.state'],
    ['one of its members that may be absent, and one gone from an object now open', ({ d }) => { const printed = at(first(first(d.cli.commands).outputs), 'stdout'); printed.required = []; delete at(printed, 'properties').state; delete printed.additionalProperties; },
        'break, answer.member.optional: gb things create output.id', 'break, answer.member.less: gb things create output.state', 'declared, output.declared: gb things create output (an answer may hold members of any name)'],
    ['a component of its own, another', ({ d, was }) => { for (const [{ cli }, type] of [[was, 'string'], [d, 'integer']] as const) { const printed = at(first(first(cli.commands).outputs), 'stdout'); printed.$defs = { Kind: { type } }; at(printed, 'properties').kind = { $ref: '#/$defs/Kind' }; } },
        'break, answer.type.more: gb things create: Kind (integer)', 'declared, output.declared: gb things create: Kind (a type less in an answer: string)'],
    ['a tool that no longer says what it answers', ({ d, was }) => { first(was.mcp.tools).outputSchema = { type: 'object' }; delete first(d.mcp.tools).outputSchema; }, 'person, tool.other: things_create (local) (outputSchema {"type":"object"} is none)'],
    ['a tool whose answer lists what is known beside any other', ({ d }) => { listing(held(d)); }, 'declared, output.declared: things_create: Thing (it says less than it did)'],
    ['a value more in it, the operation\'s too', ({ d, was, S }) => { S('State').enum = ['open', 'done', 'kept']; listing(held(was)); listing(held(d), 'kept'); }, 'grows, answer.value.more: State (kept)', 'adds, request.value.more: State (kept)'],
    ['one the operation does not answer', ({ d, was }) => { listing(held(was)); listing(held(d), 'kept'); }, 'declared, output.declared: things_create: State (a value more in an answer, among those known of one that may be another: kept)'],
    ['a text of a form that takes what the other took, and one of another', ({ d }) => { Object.assign(at(held(d), 'Thing', 'properties', 'id'), { pattern: '^thing_[a-z]{4,}$', maxLength: 40 }); at(held(d), 'Thing', 'properties', 'note').pattern = '^a'; },
        'declared, answer.bound.narrower: things_create: Thing.id (maxLength none is 40)', 'declared, output.declared: things_create: Thing.id (pattern ^thing_[a-z]{4}$ is ^thing_[a-z]{4,}$)', 'person, answer.text: things_create: Thing.note (pattern none is ^a)'],
    ['a component a tool alone holds', ({ d, was }) => { for (const [documents, values] of [[was, ['a']], [d, ['a', 'b']]] as const) { held(documents).Own = { enum: [...values] }; at(held(documents), 'Thing', 'properties').own = { $ref: '#/$defs/Own' }; } },
        'grows, output.more: things_create: Own (a value more in an answer: b)'],
    ['a component an operation answers, in what a tool takes', ({ d, was }) => { for (const [documents, values] of [[was, ['open']], [d, ['open', 'done']]] as const) first(documents.mcp.tools).inputSchema = { type: 'object', properties: { state: { $ref: '#/$defs/State' } }, $defs: { State: { enum: [...values] } } }; },
        'adds, request.value.more: things_create: State (done)'],
    ['two forms of it that nothing tells apart, one of them changed', ({ d, was }) => {
        for (const form of [was, d].flatMap((documents) => at(held(documents), 'Origin').oneOf as unknown as JsonObject[])) { delete form.additionalProperties; delete at(form, 'properties').type; }
        at(first(at(held(d), 'Origin').oneOf), 'properties').line = { type: 'integer' };
    }, 'declared, output.declared: things_create: Origin (two forms of an answer that nothing tells apart, of which one alone might hold: one of both at once may be sent: {type, path} and {type, page})',
        'declared, output.declared: things_create: Origin, the form {type, path}.line (a member more in an answer, its object declared open)'],
    ['a value more among what an operation knows of an answer, beside any other', (parts) => { kinds(parts, { type: 'string', anyOf: [{ enum: ['a'] }, {}] }, { type: 'string', anyOf: [{ enum: ['a', 'b'] }, {}] }); }, 'grows, answer.value.more.open: Space.kind (b)'],
    ['one of a list held to less than the rest of its schema', (parts) => { const known = (...values: readonly string[]): Json => ({ type: 'string', maxLength: 9, anyOf: [{ type: 'string', maxLength: 3, enum: [...values] }, {}] }); kinds(parts, known('a'), known('a', 'b')); }, 'grows, answer.value.more.open: Space.kind (b)'],
    ['one that the rest of its schema refuses', (parts) => { kinds(parts, { type: 'integer', anyOf: [{ enum: ['a'] }, {}] }, { type: 'integer', anyOf: [{ enum: ['a', 'b'] }, {}] }); }, 'words, words: Space.kind'],
    ['a form more among what is known, of objects that may hold what the rest of its schema refuses', (parts) => { const known = (...names: readonly string[]): Json => ({ type: 'object', properties: { n: { type: 'integer' } }, anyOf: [...names.map((name) => ({ type: 'object', required: [name] })), {}] }); kinds(parts, known('a'), known('a', 'b')); }, 'words, words: Space.kind'],
    ['a list grown, where another stands beside any text', (parts) => { kinds(parts, { anyOf: [{ enum: ['a'] }, { type: 'string', maxLength: 9 }] }, { anyOf: [{ type: 'string', maxLength: 9 }, { enum: ['a', 'b', 'more than nine'] }] }); }, 'grows, answer.value.more: Space.kind (more than nine)', 'grows, answer.value.more.open: Space.kind (b)'],
    ['a tool whose answer is declared open', ({ d }) => { const tool = first(d.mcp.tools); tool.outputSchema = { type: 'object', required: ['id'] }; }, 'declared, output.declared: things_create (local) output (it says less than it did)'],
    // ---- an operation
    ['an operation more', ({ d }) => { at(d.core, 'paths')['/v1/new'] = { get: { operationId: 'readNew', responses: {} } }; }, 'adds, operation.more: readNew (GET /v1/new)'],
    ['an operation less', ({ d }) => { delete at(d.core, 'paths')['/v1/jobs/{jobId}']; }, 'break, operation.less: getJob'],
    ['one under another path', ({ d }) => { const paths = at(d.core, 'paths'); paths['/v2/search'] = paths['/v1/search'] as Json; delete paths['/v1/search']; }, 'break, operation.moved: search (POST /v1/search is POST /v2/search)'],
    ['one promised, one no more', ({ op }) => { op('/v1/things', 'get')['x-gb-stability'] = 'stable'; op('/v1/search', 'post')['x-gb-stability'] = 'preview'; },
        'break, operation.preview: search (x-gb-stability, stable is preview)', 'adds, operation.stable: listThings (x-gb-stability, preview is stable)'],
    ['one deprecated', ({ op }) => { op('/v1/search', 'post').deprecated = true; }, 'adds, operation.deprecated: search'],
    ['one no longer', ({ was }) => { at(was.core, 'paths', '/v1/search', 'post').deprecated = true; }, 'adds, operation.undeprecated: search'],
    ['another proof', ({ op }) => { op('/v1/things', 'get')['x-gb-proof'] = 'envelope'; }, 'person, operation.requirement: listThings (x-gb-proof request is envelope)'],
    ['a key of a write remembered longer', ({ op }) => { op('/v1/things', 'post')['x-gb-idempotency-window'] = { seconds: 900, basis: 'created' }; }, 'adds, operation.window.longer: createThing (600 seconds are 900)'],
    ['and forgotten sooner', ({ op }) => { op('/v1/things', 'post')['x-gb-idempotency-window'] = { seconds: 60, basis: 'created' }; }, 'break, operation.window.shorter: createThing (600 seconds are 60)'],
    ['with something else of it changed, and nothing of how long', ({ op }) => { op('/v1/things', 'post')['x-gb-idempotency-window'] = { seconds: 600, basis: 'created', until: 'swept' }; }, 'person, operation.requirement: createThing (x-gb-idempotency-window.until none is swept)'],
    ['and with how long', ({ op }) => { op('/v1/things', 'post')['x-gb-idempotency-window'] = { seconds: 900, basis: 'created', until: 'swept' }; },
        'person, operation.requirement: createThing (x-gb-idempotency-window {"basis":"created","seconds":600} is {"basis":"created","seconds":900,"until":"swept"})'],
    ['and no longer said how long', ({ op }) => { op('/v1/things', 'post')['x-gb-idempotency-window'] = { basis: 'created' }; }, 'person, operation.requirement: createThing (x-gb-idempotency-window.seconds 600 is none)'],
    ['and said how long where it was not', ({ was }) => { delete at(was.core, 'paths', '/v1/things', 'post', 'x-gb-idempotency-window').seconds; }, 'person, operation.requirement: createThing (x-gb-idempotency-window.seconds none is 600)'],
    ['and counted from another moment', ({ op }) => { op('/v1/things', 'post')['x-gb-idempotency-window'] = { seconds: 900, basis: 'ended' }; }, 'person, operation.requirement: createThing (x-gb-idempotency-window {"basis":"created","seconds":600} is {"basis":"ended","seconds":900})'],
    ['a media type more, one less', ({ op }) => { at(op('/v1/things', 'post'), 'requestBody').content = { 'text/plain': { schema: { type: 'string' } } }; },
        'break, operation.media.less: createThing body (application/json)', 'adds, operation.media.more: createThing body (text/plain)'],
    ['names ?fields takes', ({ op }) => { op('/v1/things', 'get')['x-gb-fields'] = ['id', 'state']; }, 'break, operation.fields.less: listThings (x-gb-fields name)', 'adds, operation.fields.more: listThings (x-gb-fields state)'],
    ['a header more, one less', ({ op }) => { at(op('/v1/things', 'post'), 'responses', '201').headers = { ETag: { schema: { type: 'string' } } }; }, 'break, operation.header.less: createThing 201 Location', 'adds, operation.header.more: createThing 201 ETag'],
    ['a success under another status', ({ op }) => { const answers = at(op('/v1/things', 'post'), 'responses'); answers[200] = answers[201] as Json; delete answers[201]; }, 'break, operation.success.less: createThing (201)', 'person, operation.success.more: createThing (200)'],
    ['a parameter the operations share, narrower', ({ d }) => { at(d.core, 'components', 'parameters', 'App', 'schema').maxLength = 20; }, 'break, request.bound.narrower: the parameter App (maxLength 40 is 20)'],
    ['one that every operation has to be given', ({ d }) => { at(d.core, 'components', 'parameters', 'App').required = true; }, 'break, request.member.required: the parameter App'],
    ['one of them no longer taken by an operation', ({ op }) => { op('/v1/things', 'get').parameters = (op('/v1/things', 'get').parameters as Json[]).slice(0, 1); }, 'break, request.member.less: listThings ?appId'],
    ['a response the operations share, a refusal more, a header less', ({ d }) => { const shared = at(d.core, 'components', 'responses', 'Refused'); shared['x-gb-errors'] = ['too_large', 'too_slow']; shared.headers = {}; },
        'adds, refusal.more: the response Refused (too_slow)', 'break, operation.header.less: the response Refused Retry-After'],
    ['a parameter more, one less', ({ op }) => { op('/v1/things', 'get').parameters = [{ name: 'after', in: 'query', schema: { type: 'string' } }]; }, 'adds, request.member.more: listThings ?after', 'break, request.member.less: listThings ?limit', 'break, request.member.less: listThings ?appId'],
    ['a sealed request in the clear', ({ op }) => { delete op('/v1/search', 'post')['x-gb-sealed-payload']; }, 'person, operation.requirement: search sealed body (x-gb-sealed-payload {"$ref":"#/components/schemas/Question"} is none)'],
    ['what an encrypted answer travels in, with a member more, one less, and a text of another form', ({ S }) => { Object.assign(S('Reply', 'properties'), { reply: { type: 'string' }, more: { type: 'string' } }); S('Reply').required = []; },
        "break, answer.envelope: Reply.more (a member more in an answer, its object declared closed)", "break, answer.envelope: Reply.reply (another form of an answer's text: pattern ^[a-z.]+$ is none)", 'break, answer.envelope: Reply.reply (a member of an answer, always there before, may be absent)'],
    ['the same, of a component that another answer holds', (parts) => { for (const { core } of [parts.was, parts.d]) at(core, 'components', 'schemas', 'Space', 'properties').kind = { $ref: '#/components/schemas/Reply' }; parts.S('Reply', 'properties').more = { type: 'string' }; },
        'break, answer.envelope: Reply.more (a member more in an answer, its object declared closed)', 'grows, answer.member.more: Reply.more'],
    ['it declared tighter, and in other words', ({ S }) => { Object.assign(S('Reply', 'properties', 'reply'), { maxLength: 900, description: 'It.' }); }, 'declared, answer.bound.narrower: Reply.reply (maxLength none is 900)', 'words, words: Reply.reply'],
    ['an answer encrypted that was not', ({ op }) => { Object.assign(at(op('/v1/things/which', 'post'), 'responses', '200'), { content: { 'application/json': { schema: { $ref: '#/components/schemas/Reply' } } }, 'x-gb-reply': { profile: 'gbcrep/1', plaintext: { $ref: '#/components/schemas/Space' } } }); },
        'break, answer.member.less: whichThing 200.id', 'break, answer.member.more.required: whichThing 200.reply', 'declared, answer.closed: whichThing 200', 'person, operation.requirement: whichThing 200 (x-gb-reply none is {"$ref":"#/components/schemas/Space"})'],
    ['an answer encrypted no more', (parts) => { const plain = at(parts.op('/v1/search', 'post'), 'responses', '200'); delete plain['x-gb-reply']; Object.assign(parts.S('Reply', 'properties'), { more: { type: 'string' } }); },
        'grows, answer.member.more: Reply.more', 'person, operation.requirement: search 200 (x-gb-reply {"$ref":"#/components/schemas/Found"} is none)'],
    ['another way of encrypting an answer', ({ op }) => { at(op('/v1/search', 'post'), 'responses', '200', 'x-gb-reply').profile = 'gbcrep/2'; }, 'person, operation.requirement: search 200 (x-gb-reply.profile gbcrep/1 is gbcrep/2)'],
    ['a parameter written another way', ({ op }) => { Object.assign(first(op('/v1/things', 'get').parameters), { style: 'deepObject', description: 'How many.' }); }, 'person, operation.requirement: listThings ?limit (style none is deepObject)', 'words, words: listThings ?limit (description)'],
    ['an input of every operation of a path', ({ d }) => { at(d.core, 'paths', '/v1/things').parameters = [{ name: 'app', in: 'query' }]; }, 'person, document.other: /v1/things (parameters none is [{"in":"query","name":"app"}])'],
    ['what stands beside a reference', ({ S }) => { S('Thing', 'properties').state = { $ref: '#/components/schemas/State', maxLength: 4, description: 'Where it is.' }; }, 'person, schema.keyword: Thing.state (maxLength none is 4)', 'words, words: Thing.state'],
    ['another security scheme', ({ d }) => { at(d.core, 'components', 'securitySchemes', 'key').scheme = 'bearer'; }, 'person, operation.requirement: the security schemes (key.scheme dpop is bearer)'],
    // ---- a refusal
    ['a refusal more, one less', ({ op }) => { op('/v1/things', 'get')['x-gb-errors'] = ['not_found']; }, 'adds, refusal.more: listThings (not_found)', 'person, refusal.less: listThings (invalid_request)'],
    ['a failure of the server that is explained', ({ op }) => { op('/v1/things', 'post')['x-gb-errors'] = ['invalid_request', 'provider_refused']; }, 'adds, refusal.more: createThing (provider_refused)', 'adds, refusal.unexplained.less: createThing (internal)'],
    ['another action of a code', ({ d }) => { at(d.problems, 'invalid_request').action = 'none'; }, 'break, refusal.other: the refusal invalid_request (action correct_request is none)'],
    // ---- the command line
    ['a command more, one less', ({ d }) => { first(d.cli.localCommands).command = 'gb start'; }, 'break, command.less: gb init', 'adds, command.more: gb start'],
    ['a flag more, one less', ({ d }) => { first(d.cli.commands).usage = 'gb things create --name <text> [--json]'; }, 'break, command.flag.less: gb things create (--dry-run)', 'adds, command.flag.more: gb things create (--json)'],
    ['a flag a line must give, one it need not', ({ d }) => { first(d.cli.commands).usage = 'gb things create [--name <text>] --dry-run'; },
        'adds, command.flag.optional: gb things create (--name)', 'break, command.flag.required: gb things create (--dry-run)'],
    ['a value of a flag less, and a flag given once', ({ d, was }) => { const [one, other] = [was, d].map(({ cli }) => first(cli.localCommands)) as [JsonObject, JsonObject]; one.usage = 'gb init --to <prod|dev> [--space <id>]...'; other.usage = 'gb init --to <prod|test> [--space <id>]'; },
        'break, command.flag.less: gb init (--space given again)', 'break, command.flag.less: gb init (--to dev)', 'adds, command.flag.more: gb init (--to test)'],
    ['another session of a command', ({ d }) => { first(d.cli.commands).session = 'admin'; }, 'person, command.other: gb things create (session data is admin)'],
    // ---- MCP
    ['a tool more, one less', ({ d }) => { first(d.mcp.tools).name = 'things_make'; }, 'break, tool.less: things_create (local)', 'adds, tool.more: things_make (local)'],
    ['an argument a tool needs', ({ d }) => { at((d.mcp.tools as JsonObject[])[0] as JsonObject, 'inputSchema').required = []; at((d.mcp.tools as JsonObject[])[0] as JsonObject, 'inputSchema', 'properties').word = { type: 'string' }; },
        'adds, request.member.more: things_create (local) input.word', 'adds, request.member.optional: things_create (local) input.name'],
    ['a revision more of the protocol', ({ d }) => { d.mcp.protocolVersion = ['2025-11-25', '2026-07-28']; }, 'adds, tool.protocol.more: the MCP servers (2025-11-25)'],
    ['another alone', ({ d }) => { d.mcp.protocolVersion = '2027-01-01'; }, 'break, tool.protocol.less: the MCP servers (2026-07-28)', 'adds, tool.protocol.more: the MCP servers (2027-01-01)'],
    ['another hint of a tool', ({ d }) => { at((d.mcp.tools as JsonObject[])[0] as JsonObject, 'annotations').readOnlyHint = true; }, 'person, tool.other: things_create (local) (annotations.readOnlyHint false is true)'],
    // ---- a document
    ['a kind of component more', ({ d }) => { at(d.core, 'components').callbacks = {}; }, 'person, document.other: the components (callbacks none is {})'],
    ['a part of a document no rule reads', ({ d }) => { d.core.webhooks = {}; d.mcp.format = 'gb-mcp-view/2'; }, "person, document.other: a document's root (webhooks none is {})", 'person, document.other: mcp.json (format gb-mcp-view/1 is gb-mcp-view/2)'],
    ['names never promised', ({ op }) => { delete op('/v1/things', 'post')['x-gb-unit']; op('/v1/search', 'post')['x-gb-round-trips'] = 3; }, 'gone, unpromised.less: createThing (x-gb-unit)', 'unpromised, unpromised.more: search (x-gb-round-trips)'],
    ['words', ({ d, S, op }) => { S('Thing', 'properties', 'name').description = 'Its name.'; op('/v1/things', 'post').description = 'Makes one.'; at(d.mcp, 'servers', 'local', 'inputs').name = 'Its own name.'; },
        'words, words: Thing.name', 'words, words: createThing (description)', 'words, words: mcp.json (servers)'],
    ["the document's own number", ({ d }) => { at(d.core, 'info').version = '1.0.1'; }, 'number, number: info.version (1.0.0 is 1.0.1)'],
];

for (const [name, change, ...expected] of CASES) test(name, () => { assert.deepEqual(found(change).map(said).sort(), [...expected].sort()); });

test('every rule has its case, and two surfaces alike no difference', () => {
    const called = new Set(CASES.flatMap(([, , ...expected]) => expected.map((line) => line.split(', ')[1]?.split(':')[0])));
    assert.deepEqual(Object.keys(RULES).filter((rule) => !called.has(rule)), []);
    assert.deepEqual(found(() => {}), []);
});

test('a component is read on each side it stands on, and names every operation that holds it', () => {
    const findings = found(({ S }) => { S('State').enum = ['open']; });
    assert.deepEqual(findings.map(({ rule, operations }) => [rule, operations]), [['request.value.less', ['createThing']], ['answer.value.less', ['createThing', 'edgeThing', 'listThings', 'search']]]);
    // So is a parameter the operations share, whose schema has no name of its own; and a command's and a tool's change is their operation's.
    const met = (change: (parts: Parts) => void) => found(change).map(({ place, operations }) => [place, operations]);
    assert.deepEqual(met(({ d }) => { at(d.core, 'components', 'parameters', 'App', 'schema').maxLength = 20; }), [['the parameter App', ['createThing', 'listThings']]]);
    assert.deepEqual(met(({ d }) => { d.cli.commands = []; d.cli.localCommands = []; d.mcp.tools = []; }), [['gb things create', ['createThing']], ['gb init', []], ['things_create (local)', ['createThing']]]);
});

test('what is accepted of one change is not of another: the line says what it was and what it is, by a digest where it is long', () => {
    const lines = (change: (parts: Parts) => void) => found(change).map(lineOf);
    const url = (to: string) => lines(({ d }) => { at(d.mcp, 'servers', 'local').command = `${'gb mcp serve '.repeat(6)}${to}`; });
    assert.notDeepEqual(url('one'), url('two'));
    assert.match(String(url('one')), /^mcp\.json: a part of a document the comparison does not read: servers\.local\.command gb mcp serve is gb mcp serve gb mcp .*… #[0-9a-f]{8}$/);
});

test('every schema the two served documents name is compared', async () => {
    const tree = await documentsOf(REPO);
    for (const plane of ['core', 'edge'] as const) {
        const later = structuredClone(tree[plane]);
        const schemas = at(later, 'components', 'schemas');
        for (const schema of Object.values(schemas)) (schema as JsonObject).description = 'Other words.';
        const places = new Set(compareDocuments(tree, { ...tree, [plane]: later }).map(({ place }) => place));
        assert.deepEqual(Object.keys(schemas).filter((name) => !places.has(name)), [], plane);
    }
});

test('a form more of texts or of numbers is one that no answer shows the whole of', () => {
    const text = { type: 'string', pattern: '^a+$' };
    const first = (more: Json): string | undefined => found((parts) => { kinds(parts, text, { anyOf: [text, more] }); }).find(({ rule }) => rule === 'answer.form.more')?.marks[0];
    const forms: readonly Json[] = [{ type: 'string', pattern: '^[ab]+$' }, { enum: ['b'] }];
    assert.deepEqual(forms.map((more) => first(more)?.split(' ')[1]), ['form', 'type']);
});

test('a difference is told by its own name, and by where it stands where it has none', () => {
    const names = (change: (parts: Parts) => void) => found(change).map(({ names }) => names);
    assert.deepEqual(names(({ S }) => { S('Thing', 'properties').colour = { type: 'string' }; }), [['colour']]);
    assert.deepEqual(names(({ S }) => { S('ThingCreate', 'properties', 'name').maxLength = 90; }), [['name']]);
    assert.deepEqual(names(({ S }) => { S('Job', 'properties', 'state').enum = ['queued', 'succeeded', 'failed', 'paused']; }), [['paused']]);
    assert.deepEqual(names(({ op }) => { op('/v1/things', 'get')['x-gb-errors'] = ['invalid_request', 'not_found']; }), [['not_found']]);
    assert.deepEqual(names(({ op }) => { op('/v1/things', 'post').deprecated = true; }), [['createThing', '/v1/things', 'POST /v1/things', 'gb things create']]);
    assert.deepEqual(names(({ S }) => { (S('Origin').oneOf as Json[]).push({ type: 'object', required: ['type', 'url'], properties: { type: { const: 'url' }, url: { type: 'string' } } }); }), [['url']]);
});

test('a line of usage, by what a script that runs the command gives it', () => {
    const LINES: ReadonlyArray<readonly [string, string, ...string[]]> = [
        ['<name>', '<other name>', 'words, usage'], ['<name>', '<name> <project>', 'break, <project>'], ['<name>', '<name> [<project>]', 'adds, <project>'], ['<name> [<project>]', '<name>', 'break, <project>'], ['<on|off>', '<on>', 'break, <on> off'], ['--app <chat>', '--app <chat|notes>', 'adds, --app notes'],
        ['[--key <file>]', '[--key]', 'break, --key with any value'], ['[--force]', '[--force <why>]', 'break, --force with no value'], ['[--key <file>]', '[--key <path>]', 'words, usage'],
        ['--app <id>', '--app <chat|notes>', 'break, --app with any value'], ['--app <chat|notes>', '--app <id>', 'adds, --app with any value'], ['--app <notes|chat>', '--app <chat|notes>', 'words, usage'],
        ['[--ids <id>,...]', '[--ids <id>]', 'break, --ids with several values at once'], ['[--ids <id>]', '[--ids <id>,...]', 'adds, --ids with several values at once'],
        ['[--id <id>]...', '[--id <id>]', 'break, --id given again'], ['[--id <id>]', '[--id <id>]...', 'adds, --id given again'],
        ['[--all] [--one <id>]', '[--all | --one <id>]', 'break, --all beside --one'], ['[--all | --one <id>]', '[--all] [--one <id>]', 'adds, --all beside --one'], ['[--all | --one <id>]', '[--one <id> | --all]', 'words, usage'],
        ['[--all | --one <id>]', '[--all | --one <id> | --none]', 'adds, --none'], ['[--a [--b] | --c]', '[--a | --b | --c]', 'break, --a beside --b', 'adds, --b without --a'], ['[--c] [--d]', '[[--d] | --c]', 'break, --c beside --d'],
        // Two that a line gives together or not at all, where it gave one alone, and the contrary; one that goes with the other, and not the other way.
        ['[--a] [--b]', '[--a --b]', 'break, --a without --b', 'break, --b without --a'], ['[--a --b]', '[--a] [--b]', 'adds, --a without --b', 'adds, --b without --a'], ['[--a --b]', '[--b --a]', 'words, usage'], ['[--a] [--b <id>]...', '[--b <id> --a]...', 'break, --b without --a', 'adds, --a given again', 'break, --a without --b'],
        ['[--a] [--b]', '[--a [--b]]', 'break, --b without --a'], ['[--a [--b]]', '[--a] [--b]', 'adds, --b without --a'], ['[--a [--b [<c>]]]', '[--a] [--b] [<c>]', 'adds, --b without --a', 'adds, <c> without --a, --b'],
        // One that comes with it and has to be given, one that goes, and what every line gives, or gave, already.
        ['[--a]', '[--a --b]', 'break, --a without --b', 'adds, --b'], ['[--a --b]', '[--a]', 'break, --b'], ['--a [--b]', '--a [--b --c]', 'break, --b without --c', 'adds, --c'],
        ['[--a --b]', '--a --b', 'break, --a', 'break, --b'], ['--a --b', '[--a --b]', 'adds, --a', 'adds, --b'], ['--a [--b]', '[--a --b]', 'adds, --a', 'break, --a without --b'], ['[--a --b]', '--a [--b]', 'break, --a', 'adds, --a without --b'],
    ];
    const line = (usage: string) => ({ ...smallSurface(), cli: { ...smallSurface().cli, localCommands: [{ command: 'gb a', usage: `gb a ${usage}` }] } });
    assert.deepEqual(LINES.map(([was, is]) => [was, is, ...compareDocuments(line(was), line(is)).map((finding) => `${verdictOf(finding)}, ${finding.detail}`)]), LINES);
});

test('a schema that only says less, and one that says more', () => {
    const forms: Json = { oneOf: [{ type: 'object', additionalProperties: false, required: ['a', 'b'], properties: { a: { const: 'x' }, b: { type: 'string', maxLength: 4 } } }, { type: 'object', additionalProperties: false, required: ['a'], properties: { a: { const: 'y' } } }, { type: 'null' }] } as unknown as Json;
    const list: Json = { type: 'array', items: { type: 'string', enum: ['p', 'q'] }, maxItems: 3 };
    const [text, short, number, flag]: readonly Json[] = [{ type: 'string' }, { type: 'string', maxLength: 3 }, { type: 'number' }, { type: 'boolean' }];
    const [named, closed]: readonly JsonObject[] = [{ properties: { b: flag as Json } }, { type: 'object', additionalProperties: false }];
    const PART = { $ref: '#/components/schemas/Part' };
    const less = (one: Json, other: Json, how = {}): boolean => saysLess(one, resolverOf({ components: { schemas: { Part: { enum: ['a', 'b'] } } } }), other, resolverOf({ components: { schemas: { Part: { enum: ['a'] } } } }), how);
    const LESS: ReadonlyArray<readonly [Json, Json]> = [
        [forms, forms], [forms, {}], [forms, { type: ['object', 'null'], required: ['a'] }], [forms, { anyOf: [{ type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } } }, { type: 'null' }] }],
        [list, { type: 'array' }], [list, { type: 'array', items: { type: 'string' } }], [{ type: 'integer' }, { type: 'number' }], [{ type: 'object', additionalProperties: { type: 'string' } }, { type: 'object' }],
        // The same forms, of which one alone may hold, in another order; one thing less asked of a value beside its form.
        [text, { type: 'string', minLength: 0 }], [{ type: 'object', allOf: [closed as Json] }, closed as Json], [closed as Json, { type: 'object', allOf: [closed as Json] }], [{ type: 'integer' }, { type: 'number', allOf: [{ type: 'integer' }] }],
        [{ oneOf: [short, text] }, { oneOf: [text, short] }], [{ allOf: [short, { minLength: 1 }, text] }, { allOf: [text, short] }], [{ type: 'object', oneOf: [named, closed] }, { type: 'object' }],
    ];
    const MORE: ReadonlyArray<readonly [Json, Json]> = [
        [forms, { type: 'object' }], [forms, { type: ['object', 'null'], required: ['b'] }], [forms, { type: ['object', 'null'], properties: { c: {} } }], [forms, { type: ['object', 'null', 'string'] }],
        [list, { type: 'array', maxItems: 4 }], [list, { type: 'array', items: { type: 'string', enum: ['p', 'q', 'r'] } }], [list, { type: 'array', items: { type: 'string', enum: ['p'] } }], [{ type: 'number' }, { type: 'integer' }], [{ type: 'object' }, { type: 'object', additionalProperties: false }],
        [{ type: 'string' }, { type: 'string', pattern: '^a' }], [named, { type: 'object', ...named }], [{ type: 'object', ...named, additionalProperties: text }, { type: 'object', additionalProperties: text }],
        // Of two forms alike, one held to less: a value of the third is then of two, and refused.
        [{ oneOf: [text, { type: 'number', maximum: 2 }, text] }, { oneOf: [text, { type: 'number', maximum: 2 }, number] }], [{ oneOf: [short, text] }, { oneOf: [short, short] }],
        // The same words, of a component that is no longer the same.
        [PART, PART], [{ allOf: [text, PART] }, { allOf: [text, PART] }], [{ type: 'string', anyOf: [PART, short] }, { type: 'string', anyOf: [PART, { type: 'string', maxLength: 0 }] }],
        // Places, members of any name, a name refused, and names themselves, each held to more.
        [{ type: 'array', prefixItems: [text] }, { type: 'array', prefixItems: [short] }], [{ type: 'array', prefixItems: [text] }, { type: 'array', prefixItems: [text, short] }],
        [{ type: 'object', additionalProperties: text }, { type: 'object', additionalProperties: short }], [{ type: 'object', properties: { a: text } }, { type: 'object', properties: { a: false } }], [{ type: 'object' }, { type: 'object', propertyNames: short }],
        // A type beside a schema held whole, that leaves out some of what it takes.
        [{}, { type: 'object', allOf: [{}] }], [{ type: ['string', 'null'] }, { type: 'string', allOf: [{ type: ['string', 'null'] }] }], [{ type: 'object' }, { type: 'object', properties: { a: false } }],
        // A value more, beside the form itself.
        [{ allOf: [text, { enum: ['a'] }] }, { allOf: [text, { enum: ['a', 'b'] }] }], [{ type: 'string', anyOf: [{ enum: ['a'] }, { maxLength: 9 }] }, { type: 'string', anyOf: [{ enum: ['a', 'b'] }, { maxLength: 9 }] }],
    ];
    assert.deepEqual(LESS.map(([one, other]) => less(one, other)), LESS.map(() => true));
    assert.deepEqual(MORE.map(([one, other]) => less(one, other)), MORE.map(() => false));
    // A text's form is another, unless it is asked whether it takes what the earlier one wrote.
    const patterns = [{ type: 'string', pattern: '^[a-c]{3}$' }, { type: 'string', pattern: '^[a-c]{3,}$' }] as const;
    assert.deepEqual([less(...patterns), less(...patterns, { texts: true }), less(patterns[1], patterns[0], { texts: true })], [false, true, false]);
    // A schema that holds itself is read once, and one that holds itself twice at each turn as well.
    const loop = { components: { schemas: { Tree: { type: 'object', properties: { of: { type: 'array', items: { $ref: '#/components/schemas/Tree' } } } } } } };
    const twice = { components: { schemas: { Tree: { type: 'object', properties: { of: { allOf: [{ $ref: '#/components/schemas/Tree' }, { $ref: '#/components/schemas/Tree' }] } } } } } };
    // What was found of one that leans on another is found again once the other is not what it was taken for.
    const leaning = (most: number): Resolver => resolverOf({ components: { schemas: { P: { type: 'object', properties: { q: { $ref: '#/components/schemas/Q' }, z: { type: 'string', maxLength: most } } }, Q: { type: 'object', properties: { p: { $ref: '#/components/schemas/P' } } } } } });
    const holding = (v: Json): Json => ({ type: 'object', properties: { v } });
    const either: Json = { anyOf: [holding({ $ref: '#/components/schemas/P' }), holding({ type: 'object', properties: { q: { $ref: '#/components/schemas/Q' } } })] };
    assert.deepEqual([9, 3].map((most) => saysLess(holding({ $ref: '#/components/schemas/P' }), leaning(9), either, leaning(most))), [true, false]);
    for (const document of [loop, twice]) assert.ok(isObject(document) && saysLess({ $ref: '#/components/schemas/Tree' }, resolverOf(document), { $ref: '#/components/schemas/Tree' }, resolverOf(structuredClone(document))));
});
