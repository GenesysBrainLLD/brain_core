// Every rule of the comparison on a surface of its own (smallSurface.ts), each by the change that calls for it: what the comparison
// finds, where it says it is, and what it is worth. A verdict stands here beside its case, so that the table of the rules (rules.ts)
// cannot come to say another one unseen.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isObject, resolverOf, type Json, type JsonObject } from '../../packages/surface/src/jsonSchema.ts';
import { REPO, documentsOf } from './check.ts';
import { compareDocuments, usageOf, type Documents } from './documents.ts';
import { RULES, verdictOf, type Finding } from './rules.ts';
import { saysLess } from './schemas.ts';
import { smallSurface } from './smallSurface.ts';

/** A node of a document by its members' names, for a lesson to change. */
const at = (document: JsonObject, ...path: readonly string[]): JsonObject => path.reduce((node, name) => node[name] as JsonObject, document);

type Parts = { readonly d: Documents; readonly was: Documents; readonly S: (name: string, ...path: readonly string[]) => JsonObject; readonly op: (path: string, method: string) => JsonObject };

/** What the comparison finds once `change` is made to the later of two small surfaces, or to the earlier, `was`. */
function found(change: (parts: Parts) => void): readonly Finding[] {
    const [was, d] = [smallSurface(), smallSurface()];
    // A component stands in the core's document, in the edge's and in the tool's: a change of one is a change of them all.
    const S = (name: string, ...path: readonly string[]) => at(d.core, 'components', 'schemas', name, ...path);
    change({ d, was, S, op: (path, method) => at(d.core, 'paths', path, method) });
    for (const other of [at(d.edge, 'components'), at((d.mcp.tools as JsonObject[])[0] as JsonObject, 'outputSchema')]) {
        const holder = 'schemas' in other ? 'schemas' : '$defs';
        if (JSON.stringify(other[holder]) === JSON.stringify(at(was.edge, 'components', 'schemas'))) other[holder] = structuredClone(at(d.core, 'components', 'schemas'));
    }
    return compareDocuments(was, d);
}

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
    ['a parameter bound narrower', ({ op }) => { ((op('/v1/things', 'get').parameters as JsonObject[])[0] as JsonObject).schema = { type: 'integer', minimum: 1, maximum: 50 }; }, 'break, request.bound.narrower: listThings ?limit (maximum 100 is 50)'],
    ['a body of fewer bytes, one of more', ({ op }) => { op('/v1/things', 'post')['x-gb-body-most'] = 900; op('/v1/search', 'post')['x-gb-body-most'] = 900; },
        'break, request.bound.narrower: createThing (x-gb-body-most 1000 is 900)', 'break, request.bound.narrower: search (x-gb-body-most none is 900)'],
    ['a text of any form', ({ S }) => { delete S('ThingCreate', 'properties', 'at').format; }, 'adds, request.text.free: ThingCreate.at (format date-time is none)'],
    ['a text of a form', ({ S }) => { S('ThingCreate', 'properties', 'word').pattern = '^a'; }, 'break, request.text.asked: ThingCreate.word (pattern none is ^a)'],
    ['a text of another form', ({ S }) => { S('ThingCreate', 'properties', 'at').format = 'date'; }, 'person, request.text.other: ThingCreate.at (format date-time is date)'],
    ['another default, and one said', ({ S }) => { S('ThingCreate', 'properties', 'size').default = 2; S('ThingCreate', 'properties', 'word').default = 'a'; },
        'break, request.default.other: ThingCreate.size (1 is 2)', 'person, request.default.said: ThingCreate.word (null is a)'],
    ['a form more, a form less', ({ S }) => { S('ThingCreate', 'properties', 'from').oneOf = [{ type: 'object', required: ['url'], properties: { url: { type: 'string' } } }, (S('ThingCreate', 'properties', 'from').oneOf as Json[])[0] as Json]; },
        'break, request.form.less: ThingCreate.from ({page})', 'adds, request.form.more: ThingCreate.from ({url})'],
    ['members of any name taken, and refused', ({ S }) => { delete S('Question').additionalProperties; S('ThingCreate', 'properties', 'labels').additionalProperties = false; },
        'break, request.closed: ThingCreate.labels', 'adds, request.open: Question'],
    ['an item twice, and no item twice', ({ S, was }) => { delete S('ThingCreate', 'properties', 'tags').uniqueItems; delete at(was.core, 'components', 'schemas', 'Thing', 'properties', 'tags').uniqueItems; },
        'declared, answer.distinct: Thing.tags', 'adds, request.repeats: ThingCreate.tags'],
    ['no item twice in a request', ({ was }) => { delete at(was.core, 'components', 'schemas', 'ThingCreate', 'properties', 'tags').uniqueItems; }, 'break, request.distinct: ThingCreate.tags'],
    ['any value, and a closed list', ({ S }) => { S('ThingCreate', 'properties', 'word').enum = ['a', 'b']; S('State').type = 'string'; delete S('State').enum; },
        'grows, answer.values.open: State', 'break, request.values.closed: ThingCreate.word', 'adds, request.values.open: State'],
    ['another choice of what a request must hold', ({ S }) => { S('Which').oneOf = [{ required: ['id'] }]; }, 'break, request.form.less: the choices of Which ({name})'],
    ['a sealed request, read as another is', ({ S }) => { S('Question', 'properties').since = { type: 'string' }; S('Question').required = ['text', 'since']; }, 'break, request.member.more.required: Question.since'],
    // ---- a component on two sides
    ['a value more of a list both sides hold', ({ S }) => { S('State').enum = ['open', 'done', 'kept']; }, 'grows, answer.value.more: State (kept)', 'adds, request.value.more: State (kept)'],
    ['a value less of it', ({ S }) => { S('State').enum = ['open']; }, 'person, answer.value.less: State (done)', 'break, request.value.less: State (done)'],
    // ---- what an answer holds
    ['a member more in an answer, closed', ({ S }) => { S('Thing', 'properties').colour = { type: 'string' }; }, 'grows, answer.member.more: Thing.colour'],
    ['one in an answer declared open', ({ S }) => { S('Space', 'properties').colour = { type: 'string' }; }, 'adds, answer.member.more.open: Space.colour'],
    ['one in an encrypted answer', ({ S }) => { S('Found', 'properties').more = { type: 'boolean' }; }, 'grows, answer.member.more: Found.more'],
    ['a required one', ({ S }) => { S('Thing', 'properties').colour = { type: 'string' }; (S('Thing').required as Json[]).push('colour'); }, 'break, answer.member.more.required: Thing.colour'],
    ['a secret more', ({ S }) => { S('Thing', 'properties').token = { type: 'object', properties: { value: { type: 'string', 'x-gb-secret': true } } }; }, 'break, answer.secret.more: Thing.token'],
    ['a form more that holds a secret', ({ S }) => { (S('Origin').oneOf as Json[]).push({ type: 'object', required: ['type'], properties: { type: { const: 'vault' }, token: { type: 'string', 'x-gb-secret': true } } }); }, 'break, answer.secret.more: Origin ({type})'],
    ['a member said deprecated, and a parameter', ({ S, op }) => { S('Thing', 'properties', 'note').deprecated = true; S('ThingCreate', 'properties').state = { $ref: '#/components/schemas/State', deprecated: true }; ((op('/v1/things', 'get').parameters as JsonObject[])[0] as JsonObject).deprecated = true; },
        'adds, schema.deprecated: Thing.note', 'adds, schema.deprecated: ThingCreate.state', 'adds, schema.deprecated: listThings ?limit'],
    ['a member asked for and declared nowhere', ({ S }) => { S('Space').required = ['id', 'colour']; }, 'break, answer.member.required: Space.colour'],
    ['one no longer', ({ was }) => { at(was.core, 'components', 'schemas', 'Space').required = ['id', 'colour']; }, 'break, answer.member.optional: Space.colour'],
    ['a member said a secret', ({ S }) => { S('Thing', 'properties', 'note')['x-gb-secret'] = true; }, 'person, schema.secret: Thing.note'],
    ['a member less', ({ S }) => { delete S('Thing', 'properties').note; }, 'break, answer.member.less: Thing.note'],
    ['a member that may be absent', ({ S }) => { S('Thing').required = ['id', 'state', 'from']; }, 'break, answer.member.optional: Thing.name'],
    ['a member always there', ({ S }) => { (S('Thing').required as Json[]).push('note'); }, 'break, answer.member.required: Thing.note'],
    ['a closed list for any value', ({ S }) => { S('Thing', 'properties', 'note').enum = ['a']; }, 'declared, answer.values.closed: Thing.note'],
    ['an end more of a job', ({ S }) => { (S('Job', 'properties', 'state').enum as Json[]).push('expired'); S('Outcome', 'x-gb-outcome-by-state').expired = 'reason'; }, 'break, answer.state.end: Job.state (expired)'],
    ['a state more that is no end', ({ S }) => { (S('Job', 'properties', 'state').enum as Json[]).push('paused'); }, 'person, answer.state.more: Job.state (paused)'],
    ['another outcome of a state', ({ S }) => { S('Outcome', 'x-gb-outcome-by-state').failed = 'made'; }, 'person, schema.keyword: Outcome (x-gb-outcome-by-state)'],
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
    ['an answer declared open, one closed', ({ S }) => { delete S('Job').additionalProperties; S('Space').additionalProperties = false; }, 'declared, answer.closed: Space', 'grows, answer.open: Job'],
    ['an item twice in an answer', ({ S }) => { delete S('Thing', 'properties', 'tags').uniqueItems; }, 'grows, answer.repeats: Thing.tags'],
    ['a keyword no rule reads', ({ S }) => { S('Thing', 'properties', 'size').multipleOf = 2; }, 'person, schema.keyword: Thing.size (multipleOf)'],
    // ---- what a command prints, and a tool answers
    ['a member more of what a command prints', ({ d }) => { at(((at((d.cli.commands as JsonObject[])[0] as JsonObject).outputs as JsonObject[])[0] as JsonObject), 'stdout', 'properties').name = { type: 'string' }; },
        'adds, output.more: gb things create output.name (a member more in an answer, its object declared closed)'],
    ['a value more of it', ({ d }) => { at(((at((d.cli.commands as JsonObject[])[0] as JsonObject).outputs as JsonObject[])[0] as JsonObject), 'stdout', 'properties', 'state').enum = ['open', 'done']; }, 'adds, output.more: gb things create output.state (a value more in an answer: done)'],
    ['a member less of it', ({ d }) => { delete at(((at((d.cli.commands as JsonObject[])[0] as JsonObject).outputs as JsonObject[])[0] as JsonObject), 'stdout', 'properties').state; }, 'break, answer.member.less: gb things create output.state'],
    ['a tool whose answer is declared open', ({ d }) => { const tool = (d.mcp.tools as JsonObject[])[0] as JsonObject; tool.outputSchema = { type: 'object', required: ['id'] }; }, 'declared, output.declared: things_create (local) output (it says less than it did)'],
    // ---- an operation
    ['an operation more', ({ d }) => { at(d.core, 'paths')['/v1/new'] = { get: { operationId: 'readNew', responses: {} } }; }, 'adds, operation.more: readNew (GET /v1/new)'],
    ['an operation less', ({ d }) => { delete at(d.core, 'paths')['/v1/jobs/{jobId}']; }, 'break, operation.less: getJob'],
    ['one under another path', ({ d }) => { const paths = at(d.core, 'paths'); paths['/v2/search'] = paths['/v1/search'] as Json; delete paths['/v1/search']; }, 'break, operation.moved: search (POST /v1/search is POST /v2/search)'],
    ['one promised, one no more', ({ op }) => { op('/v1/things', 'get')['x-gb-stability'] = 'stable'; op('/v1/search', 'post')['x-gb-stability'] = 'preview'; },
        'break, operation.preview: search (x-gb-stability, stable is preview)', 'adds, operation.stable: listThings (x-gb-stability, preview is stable)'],
    ['one deprecated', ({ op }) => { op('/v1/search', 'post').deprecated = true; }, 'adds, operation.deprecated: search'],
    ['one no longer', ({ was }) => { at(was.core, 'paths', '/v1/search', 'post').deprecated = true; }, 'adds, operation.undeprecated: search'],
    ['another proof', ({ op }) => { op('/v1/things', 'get')['x-gb-proof'] = 'envelope'; }, 'person, operation.requirement: listThings (x-gb-proof)'],
    ['a key of a write remembered longer', ({ op }) => { op('/v1/things', 'post')['x-gb-idempotency-window'] = { seconds: 900, basis: 'created' }; }, 'adds, operation.window.longer: createThing (600 seconds are 900)'],
    ['and forgotten sooner', ({ op }) => { op('/v1/things', 'post')['x-gb-idempotency-window'] = { seconds: 60, basis: 'created' }; }, 'break, operation.window.shorter: createThing (600 seconds are 60)'],
    ['and counted from another moment', ({ op }) => { op('/v1/things', 'post')['x-gb-idempotency-window'] = { seconds: 900, basis: 'ended' }; }, 'person, operation.requirement: createThing (x-gb-idempotency-window)'],
    ['a media type more, one less', ({ op }) => { at(op('/v1/things', 'post'), 'requestBody').content = { 'text/plain': { schema: { type: 'string' } } }; },
        'break, operation.media.less: createThing body (application/json)', 'adds, operation.media.more: createThing body (text/plain)'],
    ['names ?fields takes', ({ op }) => { op('/v1/things', 'get')['x-gb-fields'] = ['id', 'state']; }, 'break, operation.fields.less: listThings (x-gb-fields name)', 'adds, operation.fields.more: listThings (x-gb-fields state)'],
    ['a header more, one less', ({ op }) => { at(op('/v1/things', 'post'), 'responses', '201').headers = { ETag: { schema: { type: 'string' } } }; }, 'break, operation.header.less: createThing 201 Location', 'adds, operation.header.more: createThing 201 ETag'],
    ['a success under another status', ({ op }) => { const answers = at(op('/v1/things', 'post'), 'responses'); answers[200] = answers[201] as Json; delete answers[201]; }, 'break, operation.success.less: createThing (201)', 'person, operation.success.more: createThing (200)'],
    ['a parameter more, one less', ({ op }) => { op('/v1/things', 'get').parameters = [{ name: 'after', in: 'query', schema: { type: 'string' } }]; }, 'adds, request.member.more: listThings ?after', 'break, request.member.less: listThings ?limit'],
    ['a sealed request in the clear', ({ op }) => { delete op('/v1/search', 'post')['x-gb-sealed-payload']; }, 'person, operation.requirement: search sealed body (x-gb-sealed-payload)'],
    ['another way of encrypting an answer', ({ op }) => { at(op('/v1/search', 'post'), 'responses', '200', 'x-gb-reply').profile = 'gbcrep/2'; }, 'person, operation.requirement: search 200 (x-gb-reply)'],
    ['a parameter written another way', ({ op }) => { Object.assign((op('/v1/things', 'get').parameters as JsonObject[])[0] as JsonObject, { style: 'deepObject', description: 'How many.' }); }, 'person, operation.requirement: listThings ?limit (style)', 'words, words: listThings ?limit (description)'],
    ['an input of every operation of a path', ({ d }) => { at(d.core, 'paths', '/v1/things').parameters = [{ name: 'app', in: 'query', required: true, schema: { type: 'string' } }]; }, 'person, document.other: /v1/things parameters'],
    ['what stands beside a reference', ({ S }) => { S('Thing', 'properties').state = { $ref: '#/components/schemas/State', maxLength: 4, description: 'Where it is.' }; }, 'person, schema.keyword: Thing.state (maxLength)', 'words, words: Thing.state'],
    ['another security scheme', ({ d }) => { at(d.core, 'components', 'securitySchemes', 'key').scheme = 'bearer'; }, 'person, operation.requirement: the security schemes (key)'],
    // ---- a refusal
    ['a refusal more, one less', ({ op }) => { op('/v1/things', 'get')['x-gb-errors'] = ['not_found']; }, 'adds, refusal.more: listThings (not_found)', 'person, refusal.less: listThings (invalid_request)'],
    ['a failure of the server that is explained', ({ op }) => { op('/v1/things', 'post')['x-gb-errors'] = ['invalid_request', 'provider_refused']; }, 'adds, refusal.more: createThing (provider_refused)', 'adds, refusal.unexplained.less: createThing (internal)'],
    ['another action of a code', ({ d }) => { at(d.problems, 'invalid_request').action = 'none'; }, 'break, refusal.other: the refusal invalid_request (action correct_request is none)'],
    // ---- the command line
    ['a command more, one less', ({ d }) => { ((d.cli.localCommands as JsonObject[])[0] as JsonObject).command = 'gb start'; }, 'break, command.less: gb init', 'adds, command.more: gb start'],
    ['a flag more, one less', ({ d }) => { ((d.cli.commands as JsonObject[])[0] as JsonObject).usage = 'gb things create --name <text> [--json]'; }, 'break, command.flag.less: gb things create (--dry-run)', 'adds, command.flag.more: gb things create (--json)'],
    ['a flag a line must give, one it need not', ({ d }) => { ((d.cli.commands as JsonObject[])[0] as JsonObject).usage = 'gb things create [--name <text>] --dry-run'; },
        'adds, command.flag.optional: gb things create (--name)', 'break, command.flag.required: gb things create (--dry-run)'],
    ['a value of a flag less, and a flag given once', ({ d, was }) => { const [one, other] = [was, d].map(({ cli }) => (cli.localCommands as JsonObject[])[0] as JsonObject) as [JsonObject, JsonObject]; one.usage = 'gb init --to <prod|dev> [--space <id>]...'; other.usage = 'gb init --to <prod|test> [--space <id>]'; },
        'break, command.flag.less: gb init (--space...)', 'break, command.flag.less: gb init (--to dev)', 'adds, command.flag.more: gb init (--to test)'],
    ['another session of a command', ({ d }) => { ((d.cli.commands as JsonObject[])[0] as JsonObject).session = 'admin'; }, 'person, command.other: gb things create (session)'],
    // ---- MCP
    ['a tool more, one less', ({ d }) => { ((d.mcp.tools as JsonObject[])[0] as JsonObject).name = 'things_make'; }, 'break, tool.less: things_create (local)', 'adds, tool.more: things_make (local)'],
    ['an argument a tool needs', ({ d }) => { at((d.mcp.tools as JsonObject[])[0] as JsonObject, 'inputSchema').required = []; at((d.mcp.tools as JsonObject[])[0] as JsonObject, 'inputSchema', 'properties').word = { type: 'string' }; },
        'adds, request.member.more: things_create (local) input.word', 'adds, request.member.optional: things_create (local) input.name'],
    ['a revision more of the protocol', ({ d }) => { d.mcp.protocolVersion = ['2025-11-25', '2026-07-28']; }, 'adds, tool.protocol.more: the MCP servers (2025-11-25)'],
    ['another alone', ({ d }) => { d.mcp.protocolVersion = '2027-01-01'; }, 'break, tool.protocol.less: the MCP servers (2026-07-28)', 'adds, tool.protocol.more: the MCP servers (2027-01-01)'],
    ['another hint of a tool', ({ d }) => { at((d.mcp.tools as JsonObject[])[0] as JsonObject, 'annotations').readOnlyHint = true; }, 'person, tool.other: things_create (local) (annotations)'],
    // ---- a document
    ['a part of a document no rule reads', ({ d }) => { d.core.webhooks = {}; d.mcp.format = 'gb-mcp-view/2'; }, "person, document.other: a document's root (webhooks)", 'person, document.other: mcp.json (format)'],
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

test('a difference is told by its own name, and by where it stands where it has none', () => {
    const names = (change: (parts: Parts) => void) => found(change).map(({ names }) => names);
    assert.deepEqual(names(({ S }) => { S('Thing', 'properties').colour = { type: 'string' }; }), [['colour']]);
    assert.deepEqual(names(({ S }) => { S('ThingCreate', 'properties', 'name').maxLength = 90; }), [['name']]);
    assert.deepEqual(names(({ S }) => { S('Job', 'properties', 'state').enum = ['queued', 'succeeded', 'failed', 'paused']; }), [['paused']]);
    assert.deepEqual(names(({ op }) => { op('/v1/things', 'get')['x-gb-errors'] = ['invalid_request', 'not_found']; }), [['not_found']]);
    assert.deepEqual(names(({ op }) => { op('/v1/things', 'post').deprecated = true; }), [['createThing', '/v1/things', 'POST /v1/things', 'gb things create']]);
    assert.deepEqual(names(({ S }) => { (S('Origin').oneOf as Json[]).push({ type: 'object', required: ['type', 'url'], properties: { type: { const: 'url' }, url: { type: 'string' } } }); }), [['url']]);
});

test('a line of usage: what it takes, and what it must be given', () => {
    assert.deepEqual([...usageOf('gb a <id> --name <text> [--all | --one <id>] [<path>]')], [['<id>', true], ['--name', true], ['--all', false], ['--one', false], ['<path>', false]]);
    assert.deepEqual([...usageOf('gb b --to <x|y> [--space <id>]...')], [['--to', true], ['--to x', false], ['--to y', false], ['--space', false], ['--space...', false]]);
});

test('a schema that only says less, and one that says more', () => {
    const forms: Json = { oneOf: [{ type: 'object', additionalProperties: false, required: ['a', 'b'], properties: { a: { const: 'x' }, b: { type: 'string', maxLength: 4 } } }, { type: 'object', additionalProperties: false, required: ['a'], properties: { a: { const: 'y' } } }, { type: 'null' }] } as unknown as Json;
    const list: Json = { type: 'array', items: { type: 'string', enum: ['p', 'q'] }, maxItems: 3 };
    const less = (one: Json, other: Json): boolean => saysLess(one, resolverOf({}), other, resolverOf({}));
    const LESS: ReadonlyArray<readonly [Json, Json]> = [
        [forms, forms], [forms, {}], [forms, { type: ['object', 'null'], required: ['a'] }], [forms, { anyOf: [{ type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } } }, { type: 'null' }] }],
        [list, { type: 'array' }], [list, { type: 'array', items: { type: 'string' } }], [{ type: 'integer' }, { type: 'number' }], [{ type: 'object', additionalProperties: { type: 'string' } }, { type: 'object' }],
    ];
    const MORE: ReadonlyArray<readonly [Json, Json]> = [
        [forms, { type: 'object' }], [forms, { type: ['object', 'null'], required: ['b'] }], [forms, { type: ['object', 'null'], properties: { c: {} } }], [forms, { type: ['object', 'null', 'string'] }],
        [list, { type: 'array', maxItems: 4 }], [list, { type: 'array', items: { type: 'string', enum: ['p', 'q', 'r'] } }], [list, { type: 'array', items: { type: 'string', enum: ['p'] } }], [{ type: 'number' }, { type: 'integer' }], [{ type: 'object' }, { type: 'object', additionalProperties: false }],
        [{ type: 'string' }, { type: 'string', pattern: '^a' }],
    ];
    assert.deepEqual(LESS.map(([one, other]) => less(one, other)), LESS.map(() => true));
    assert.deepEqual(MORE.map(([one, other]) => less(one, other)), MORE.map(() => false));
    // A schema that holds itself is read once.
    const loop = { components: { schemas: { Tree: { type: 'object', properties: { of: { type: 'array', items: { $ref: '#/components/schemas/Tree' } } } } } } };
    assert.ok(isObject(loop) && saysLess({ $ref: '#/components/schemas/Tree' }, resolverOf(loop), { $ref: '#/components/schemas/Tree' }, resolverOf(structuredClone(loop))));
});
