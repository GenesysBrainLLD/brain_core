// The clients' tables held to the generator (tools/clients/generate.ts): the committed TypeScript and Python tables are, byte for byte,
// what the generator writes from the surface's emissions, so that no SDK, CLI or MCP tool calls an operation the declaration does not
// give, or misses one it gives. In the same run, the controls: a hand edit of either table, an emission changed and the tables not
// written again, and the shapes the generator refuses rather than guess -- a body binding a key it cannot classify, two inputs of one
// name, a sealed payload whose envelope's op it does not know, an answer encrypted in a way no client opens. And createEdgeToken with
// its encrypted answer and the reply key the client mints, and the authorization server's operations left out of the SDKs by the
// declared rule. And the REST edge's defaults of a write, said in the edge's documents and in both tables.
// And the account service's tables, from its own document (tools/clients/account.ts): an edit of a table or of the document caught, and
// the shapes that generator refuses.
// And a tuple written by its places in both tables, one of another length than its places refused.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QUESTION_WANTS } from '../../packages/masker-wire/src/index.ts';
import { OPENED_TOOL_NAMES } from '../../packages/masker-wire/src/tools.ts';
import { SEARCH_FIELDS, SEARCH_WRITTEN_FIELDS } from '../../packages/masker-wire/src/edge.ts';
import ts from 'typescript';
import { OPERATIONS, type Inputs, type OperationId, type Outputs } from '../../packages/sdk/src/generated.ts';
import type { CallOptions, OperationMethods } from '../../packages/sdk/src/index.ts';
import { TooDeep, VALIDATE_DEPTH, resolverOf, validate, type Json, type Resolver } from '../../packages/surface/src/jsonSchema.ts';
import { ACCOUNT_GENERATED, accountTable } from './account.ts';
import { GENERATED, GenerationRefused, PYTHON_PROJECT, REPO, SDK_EXCLUDED_TAGS, clientTable, forTheSdks, generated, pythonOf, readSources, readWhole, readingDepth, typescriptOf, type GeneratorSources } from './generate.ts';

const committed = (path: string) => readFileSync(join(REPO, path), 'utf8');

/** Whether two types are one to the type checker. */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

/** The type of the client's methods: each operation's input, its call's options and its answer, as the mapped type gives them. */
const typedAsMapped: Same<OperationMethods, { readonly [K in OperationId]: (input: Inputs[K], options?: CallOptions) => Promise<Outputs[K]> }> = true;

// @lesson -- red with the TypeScript SDK's methods typed by a mapped type, which carries no help (packages/sdk/src/client.ts,
// OperationMethods): an editor showed a method's input and answer, never its summary nor its next step, which the Python SDK's help() says.
test('@lesson each method of the TypeScript SDK says, where an editor reads its help, its operation\'s summary and its next step, as the Python SDK\'s help() says them, made by the generator; the methods typed as the mapped type gives them', () => {
    const config = ts.getParsedCommandLineOfConfigFile(join(REPO, 'tsconfig.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
    assert.ok(config !== undefined);
    const entry = join(REPO, 'packages', 'sdk', 'src', 'index.ts');
    const program = ts.createProgram([entry], config.options);
    const checker = program.getTypeChecker();
    const client = checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(entry)!)!).find((symbol) => symbol.name === 'GenesysBrain');
    assert.ok(client !== undefined);
    const methods = checker.getDeclaredTypeOfSymbol(client);
    assert.equal(Object.keys(OPERATIONS).length, clientTable(readSources()).operations.length, 'every operation of the table');
    for (const [id, operation] of Object.entries(OPERATIONS)) {
        const help = methods.getProperty(id)?.getDocumentationComment(checker);
        assert.equal(help === undefined ? null : ts.displayPartsToString(help), `${operation.summary} (${id}: ${operation.method} ${operation.path})\n\nNext step: ${operation.nextStep}`, id);
    }
    assert.equal(typedAsMapped, true, 'the type the client\'s methods are, the mapped type\'s');
    assert.ok(committed(GENERATED.typescript).includes('export interface OperationMethodsOf<Options> {'), 'the help is the generator\'s, in the table it writes');
    // A help no doc comment holds -- one that would end the comment, one of two lines -- is refused by the generator, never written.
    for (const [member, text] of [['summary', 'TEST */ ends a comment'], ['summary', 'TEST\non two lines'], ['x-gb-next-step', 'TEST, past the comment. */']] as const) {
        const edited = editedServed(readSources(), (served) => { served.paths['/v1/projects/{projectId}/jobs/{jobId}'].get[member] = text; });
        assert.throws(() => typescriptOf(clientTable(edited)), (error: unknown) => error instanceof GenerationRefused && /getJob: a summary or a next step no doc comment holds/.test(error.message),
            `${member}: ${JSON.stringify(text)}`);
    }
});

/** A deep copy of the sources, `edit` applied to the served document. */
function editedServed(sources: GeneratorSources, edit: (served: Record<string, any>) => void): GeneratorSources {
    const served = structuredClone(sources.served) as Record<string, any>;
    edit(served);
    return { ...sources, served };
}

test('the committed tables are the generator\'s output, byte for byte, in both languages, and so is the Python project\'s version', () => {
    const tables = generated();
    assert.deepEqual([...tables.keys()].sort(), [GENERATED.commands, GENERATED.python, GENERATED.typescript, ACCOUNT_GENERATED.python, ACCOUNT_GENERATED.typescript, ...Object.keys(PYTHON_PROJECT)].sort());
    for (const [path, text] of tables) assert.equal(committed(path), text, `${path} is not the generator's output: run ./tools/emit-clients`);
    // The positive control: the table holds every operation the core serves for the SDKs, by its id, and nothing else.
    const served = readSources().served as { paths: Record<string, Record<string, { operationId: string; tags?: string[] }>> };
    const ids = Object.values(served.paths).flatMap((item) => Object.values(item).filter(forTheSdks).map((o) => o.operationId)).sort();
    // The core's own, the catalog's three among them, and one an opened tool (packages/masker-wire/src/tools.ts).
    assert.equal(ids.length, 68 + OPENED_TOOL_NAMES.length);
    assert.deepEqual(clientTable(readSources()).operations.map((o) => o.operationId), ids);
});

// An SDK generated from the core's document has no server of the edge's -- at launch there is no SDK of the edge; the two SDKs are the
// core's surface's.
test('the SDKs are the core\'s surface\'s alone: generated from the core\'s served document, whose one server is the core\'s, neither table holds an operation of the edge\'s plane nor names the edge\'s server; the edge\'s document, the control, holds them', () => {
    const sources = readSources();
    const served = sources.served as { servers: Array<{ url: string }>; paths: Record<string, Record<string, { operationId?: string; servers?: Array<{ url: string }> }>> };
    assert.deepEqual(served.servers.map((server) => server.url), ['https://api.{domain}']);
    for (const [path, item] of Object.entries(served.paths)) {
        for (const [method, operation] of Object.entries(item)) {
            if (operation.servers !== undefined) assert.deepEqual(operation.servers.map((server) => server.url), ['https://api.{domain}'], `${method} ${path}: a server of its own, the core's`);
        }
    }
    const edgeText = committed('packages/surface/emitted/openapi-edge-served.json');
    const edge = JSON.parse(edgeText) as typeof served;
    const edgeIds = Object.values(edge.paths).flatMap((item) => Object.values(item)).map((o) => o.operationId).filter((id) => id !== undefined).sort();
    assert.deepEqual(edgeIds, ['edgeGetJob', 'edgeIngestMemory', 'edgeListIdentities', 'edgeListSpaces', 'edgeSearch', 'getEdgeSurface', 'getProtectedResourceMetadata'],
        'the control: the edge serves its seven');
    assert.deepEqual(edge.servers.map((server) => server.url), ['https://edge.{domain}']);
    assert.ok(edgeText.includes('https://edge.{domain}'), 'the control: the edge\'s server, as a text names it');
    const ids = new Set(clientTable(sources).operations.map((o) => o.operationId));
    for (const id of edgeIds) assert.ok(!ids.has(id), `${id} is in no SDK's table`);
    for (const [path, text] of generated(sources)) {
        assert.ok(!text.includes('https://edge.'), `${path} names no edge server`);
        for (const id of edgeIds) assert.ok(!text.includes(`"${id}"`) && !text.includes(`'${id}'`), `${path} holds no ${id}`);
    }
});

// @lesson -- red with the REST edge's defaults said nowhere (packages/surface/src/schemas/content.ts, writingAsked; operations/content.ts,
// edgeIngestMemory): an agent writing at the edge with its person's credential, declaring nothing, reads on every row as that person.
test('@lesson the REST edge\'s defaults, speaker person and source document, said wherever its ingest is, beside an agent declaring its class: in its help and its body\'s schema in both of the edge\'s documents, and in the ingest\'s speaker and source of both SDKs\' tables', () => {
    const agent = '"speaker": "agent"';
    const sayDefaults = (speaker: string, source: string, where: string) => {
        assert.match(speaker, /the REST edge's credential[^.]* write person by default/u, `${where}: the speaker's default`);
        assert.ok(speaker.includes(agent), `${where}: an agent declaring its class`);
        assert.match(source, /document, a text uploaded, by default[^;]* the REST edge/u, `${where}: the source's default`);
    };
    for (const name of ['openapi-edge.json', 'openapi-edge-served.json']) {
        const edge = JSON.parse(committed(`packages/surface/emitted/${name}`)) as { paths: Record<string, Record<string, { description: string }>>; components: { schemas: Record<string, { properties: Record<string, { description: string }> }> } };
        const help = edge.paths['/v1/projects/{projectId}/spaces/{spaceId}/memories']!.post!.description;
        assert.ok(help.includes('speaker person and source document') && help.includes(agent), `${name}: the edge's ingest's help: ${help}`);
        const body = edge.components.schemas.EdgeIngestRequest!.properties;
        sayDefaults(body.speaker!.description, body.source!.description, `${name}, EdgeIngestRequest`);
    }
    // The TypeScript SDK's table as the SDK reads it, and the Python SDK's holding the same words.
    const described = (name: string) => String((OPERATIONS.ingestMemory.inputs.find((input) => input.name === name)?.schema as { readonly description?: string }).description);
    sayDefaults(described('speaker'), described('source'), 'the TypeScript SDK');
    for (const name of ['speaker', 'source']) assert.ok(committed(GENERATED.python).includes(JSON.stringify(described(name))), `the Python SDK: its ${name}`);
});

test('a hand edit of a table, and an emission changed with the tables not written again, are each another output', () => {
    const sources = readSources();
    const tables = generated(sources);
    for (const path of [GENERATED.typescript, GENERATED.python]) {
        const edited = committed(path).replace('"sessionUse": "admin"', '"sessionUse": "data"');
        assert.notEqual(edited, committed(path), `the control edits ${path}`);
        assert.notEqual(edited, tables.get(path));
    }
    // createKey's session use moved in the served document: both tables written from it differ from the committed ones.
    const moved = generated(editedServed(sources, (served) => { served.paths['/v1/projects/{projectId}/keys'].post['x-gb-session-use'] = 'data'; }));
    for (const path of [GENERATED.typescript, GENERATED.python]) assert.notEqual(moved.get(path), committed(path), `${path} written from another declaration`);
});

/** A deep copy of the account service's document, `edit` applied to it. */
function editedAccount(sources: GeneratorSources, edit: (document: Record<string, any>) => void): GeneratorSources {
    const account = structuredClone(sources.account) as Record<string, any>;
    edit(account);
    return { ...sources, account };
}

test('@lesson the account service\'s tables are its pinned document\'s: a hand edit of either, and the document changed with the tables not written again, are each another output; the core\'s tables hold none of its operations', () => {
    const sources = readSources();
    const tables = generated(sources);
    for (const path of Object.values(ACCOUNT_GENERATED)) {
        const edited = committed(path).replace('projects.list', 'projects.lost');
        assert.notEqual(edited, committed(path), `the control edits ${path}`);
        assert.notEqual(edited, tables.get(path));
    }
    const moved = generated(editedAccount(sources, (document) => { document.paths['/v1/accounts/{account}/projects'].get.summary = 'TEST another summary'; }));
    for (const path of Object.values(ACCOUNT_GENERATED)) assert.notEqual(moved.get(path), committed(path), `${path} written from another document`);
    for (const path of Object.values(GENERATED)) assert.equal(moved.get(path), committed(path), `${path}: the core's, of its own declaration alone`);
    const document = sources.account as { paths: Record<string, Record<string, { operationId: string }>> };
    const ids = Object.values(document.paths).flatMap((item) => Object.values(item)).map((operation) => operation.operationId).sort();
    assert.ok(ids.length > 30, 'the control: the document read');
    assert.deepEqual(accountTable(sources.account).operations.map((operation) => operation.operationId).sort(), ids, 'every operation of the document, and no other');
});

test('@lesson the account service\'s generator refuses what it cannot place, never guessing: two inputs of one name, one of a name a call has, an id in a path of no pattern, a body of undeclared members, a page with no after, two answers of success, a group of the client\'s own name', () => {
    const sources = readSources();
    const PROJECTS = '/v1/accounts/{account}/projects';
    const refused = (edit: (document: Record<string, any>) => void, says: RegExp) => assert.throws(() => accountTable(editedAccount(sources, edit).account),
        (error: unknown) => error instanceof GenerationRefused && says.test(error.message), String(says));
    const parameter = (name: string) => ({ name, in: 'query', required: false, schema: { type: 'string' } });
    refused((d) => { d.paths[PROJECTS].get.parameters.push(parameter('account')); }, /projects\.list: two inputs named account/);
    refused((d) => { d.paths[PROJECTS].get.parameters.push(parameter('page')); }, /projects\.list: an input neither SDK names: page/);
    refused((d) => { d.paths[PROJECTS].get.parameters = d.paths[PROJECTS].get.parameters.map((p: any) => (p.in === 'path' ? { ...p, schema: { type: 'string' } } : p)); }, /projects\.list: a path's account of no pattern/);
    refused((d) => { d.paths[PROJECTS].get.parameters = d.paths[PROJECTS].get.parameters.filter((p: any) => p.name !== 'after'); }, /projects\.list: a page with no after/);
    refused((d) => { d.paths['/v1/accounts/{account}/configurations'].post.requestBody.content['application/json'].schema = { type: 'object', properties: {} }; }, /configurations\.create: a body whose members are not all declared/);
    refused((d) => { d.paths[PROJECTS].get.responses['202'] = d.paths[PROJECTS].get.responses['200']; }, /projects\.list: 2 answers of success/);
    refused((d) => { d.paths[PROJECTS].get.operationId = 'call.list'; }, /call\.list: a group of a name the clients have/);
    refused((d) => { d.paths[PROJECTS].get.operationId = 'listProjects'; }, /an operationId of no group and name/);
});

test('the generator refuses what it cannot classify: a body binding a key without its proof, two inputs of one name, an envelope\'s op it does not know, an operation with no next step, a client\'s own code on the wire', () => {
    const sources = readSources();
    const unproven = editedServed(sources, (served) => { delete served.components.schemas.AdoptionRequest.properties.clientKeyProof; });
    assert.throws(() => clientTable(unproven), (error: unknown) => error instanceof GenerationRefused && /adoptKey: a body with a public key the generator does not classify/.test(error.message));
    const twice = editedServed(sources, (served) => { served.components.schemas.SpaceCreate.properties.projectId = { type: 'string' }; });
    assert.throws(() => clientTable(twice), (error: unknown) => error instanceof GenerationRefused && /createSpace: two inputs named projectId/.test(error.message));
    const unknown = editedServed(sources, (served) => { served.paths['/v1/projects/{projectId}/spaces/{spaceId}/memories'].post['x-gb-sealed-payload'] = '#/components/schemas/IngestPayloadV2'; });
    assert.throws(() => clientTable(unknown), (error: unknown) => error instanceof GenerationRefused && /ingestMemory: a sealed payload whose envelope's op the generator does not know/.test(error.message));
    // A client's own code that travels on the wire too, whose step would be two.
    assert.throws(() => clientTable({ ...sources, clientProblems: { ...sources.clientProblems, not_found: { nextStep: 'TEST.' } } }),
        (error: unknown) => error instanceof GenerationRefused && /a client's own code that travels on the wire too: not_found/.test(error.message));
    // An operation that says no next step, which every door's help says: none, an empty one, or one of white space alone.
    for (const step of [undefined, '', '   ', '\u3000\n']) {
        const silent = editedServed(sources, (served) => { served.paths['/v1/projects/{projectId}/jobs/{jobId}'].get['x-gb-next-step'] = step; });
        assert.throws(() => clientTable(silent), (error: unknown) => error instanceof GenerationRefused && /getJob: no next step/.test(error.message), String(step));
    }
    // A shape the clients cannot build or open yet is refused, never generated as another: an answer encrypted by another profile, or for
    // a reply key its body does not carry or no proof of its place covers; a sealed chat whose path names no conversation; a search whose path names a Space, whose payload
    // does not require its Spaces or whose answer is not for its envelope's reply key; an ingest with no Space in its path.
    const reply = { profile: 'gbcrep/1', plaintext: { $ref: '#/components/schemas/Job' }, replyKey: { in: 'body', property: 'replyKey' } };
    const encryptedAs = (given: unknown) => editedServed(sources, (served) => { served.paths['/v1/projects/{projectId}/jobs/{jobId}'].get.responses['200']['x-gb-reply'] = given; });
    assert.throws(() => clientTable(encryptedAs({ ...reply, profile: 'gbcrep/2' })), (error: unknown) => error instanceof GenerationRefused && /getJob 200: an answer encrypted by a profile the clients do not open/.test(error.message));
    assert.throws(() => clientTable(encryptedAs({ ...reply, replyKey: { in: 'envelope', member: 'rpk' } })), (error: unknown) => error instanceof GenerationRefused && /getJob: a reply key no envelope proof covers/.test(error.message));
    assert.throws(() => clientTable(encryptedAs({ ...reply, plaintext: { $ref: '#/components/schemas/TestNothing' } })), (error: unknown) => error instanceof GenerationRefused && /getJob 200: an encrypted answer whose plaintext does not resolve/.test(error.message));
    assert.throws(() => clientTable(encryptedAs(reply)), (error: unknown) => error instanceof GenerationRefused && /getJob: an answer encrypted for a reply key its JSON body does not carry/.test(error.message));
    const onMedia = editedServed(sources, (served) => { served.paths['/v1/projects/{projectId}/jobs/{jobId}'].get.responses['200'].content['application/json']['x-gb-reply'] = reply; });
    assert.throws(() => clientTable(onMedia), (error: unknown) => error instanceof GenerationRefused && /getJob 200: an x-gb-reply on a media type/.test(error.message));
    const search = editedServed(sources, (served) => { served.paths['/v1/projects/{projectId}/spaces/{spaceId}/memories'].post['x-gb-sealed-payload'] = '#/components/schemas/SearchPayload'; });
    assert.throws(() => clientTable(search), (error: unknown) => error instanceof GenerationRefused && /ingestMemory: a sealed search whose path does not name its projectId alone/.test(error.message));
    const chat = editedServed(sources, (served) => { served.paths['/v1/projects/{projectId}/search'].post['x-gb-sealed-payload'] = '#/components/schemas/ChatPayload'; });
    assert.throws(() => clientTable(chat), (error: unknown) => error instanceof GenerationRefused && /search: a sealed chat whose path does not name its projectId, spaceId and conversationId/.test(error.message));
    const anySpaces = editedServed(sources, (served) => { served.components.schemas.SearchPayload.required = ['question']; });
    assert.throws(() => clientTable(anySpaces), (error: unknown) => error instanceof GenerationRefused && /search: a sealed search whose payload does not require its Spaces/.test(error.message));
    const inBody = editedServed(sources, (served) => { served.paths['/v1/projects/{projectId}/search'].post.responses['200']['x-gb-reply'].replyKey = { in: 'body', property: 'replyKey' }; });
    assert.throws(() => clientTable(inBody), (error: unknown) => error instanceof GenerationRefused && /search: a reply key no request proof covers/.test(error.message));
    const spaceless = editedServed(sources, (served) => {
        const ingest = served.paths['/v1/projects/{projectId}/spaces/{spaceId}/memories'].post;
        ingest.parameters = ingest.parameters.filter((p: { name?: string; $ref?: string }) => p.name !== 'spaceId' && !String(p.$ref ?? '').endsWith('/SpaceId'));
    });
    assert.throws(() => clientTable(spaceless), (error: unknown) => error instanceof GenerationRefused && /ingestMemory: a sealed ingest whose path does not name its projectId and spaceId/.test(error.message));
    // An answer given by a $ref is read as the one it names: the mark on it is seen; a $ref that names nothing is refused.
    const byRef = editedServed(sources, (served) => {
        const job = served.paths['/v1/projects/{projectId}/jobs/{jobId}'].get;
        served.components.responses = { ...(served.components.responses ?? {}), TestEncrypted: { ...job.responses['200'], 'x-gb-reply': { profile: 'gbcrep/2' } } };
        job.responses['200'] = { $ref: '#/components/responses/TestEncrypted' };
    });
    assert.throws(() => clientTable(byRef), (error: unknown) => error instanceof GenerationRefused && /getJob 200: an answer encrypted by a profile the clients do not open/.test(error.message));
    const dangling = editedServed(sources, (served) => { served.paths['/v1/projects/{projectId}/jobs/{jobId}'].get.responses['200'] = { $ref: '#/components/responses/TestNothing' }; });
    assert.throws(() => clientTable(dangling), (error: unknown) => error instanceof GenerationRefused && /getJob 200: an answer given by a \$ref the generator does not read/.test(error.message));
});

// @lesson -- red with a tuple written as a list of any of its places (generate.ts, typescriptType and pythonType): both SDKs' types take a
// record's id before its Space; or with a tuple of another length than its places written as one.
test('@lesson a tuple is one in both tables, by its places: unit_history\'s record readonly [string, string] in TypeScript, tuple[str, str] in Python, in its payload and its method\'s input; one of another length than its places refused', () => {
    const sources = readSources();
    const table = clientTable(sources);
    const typescript = typescriptOf(table);
    assert.match(typescript, /\nexport type UnitHistoryPayload = \{\n(?: {4}.*\n)*? {4}readonly record: readonly \[string, string\];\n/);
    assert.match(typescript, /\n {4}readonly toolUnitHistory: \{\n(?: {8}.*\n)*? {8}readonly record: readonly \[string, string\];\n/);
    assert.match(pythonOf(table), /\nclass UnitHistoryPayload\(TypedDict, total=False\):\n(?: {4}.*\n)*? {4}record: Required\[tuple\[str, str\]\]\n/);
    const edits: ReadonlyArray<readonly [string, (record: Record<string, unknown>) => void]> = [
        ['one short of its places', (record) => { record.minItems = 1; }],
        ['of no bound past its places', (record) => { delete record.maxItems; }],
        ['of items past its places', (record) => { record.maxItems = 3; record.items = { type: 'string' }; }],
    ];
    for (const [what, edit] of edits) {
        const edited = clientTable(editedServed(sources, (served) => { edit(served.components.schemas.UnitHistoryPayload.properties.record); }));
        for (const write of [typescriptOf, pythonOf]) {
            assert.throws(() => write(edited), (error: unknown) => error instanceof GenerationRefused && /^a tuple of 2 places/.test(error.message), `${what}, ${write.name}`);
        }
    }
});

/** The served document's operation of `operationId`, to edit. */
function operationIn(served: Record<string, any>, operationId: string): Record<string, any> {
    const found = Object.values(served.paths as Record<string, Record<string, any>>).flatMap((item) => Object.values(item)).find((o) => o?.operationId === operationId);
    assert.ok(found !== undefined, operationId);
    return found;
}

test('@lesson a request body given by a $ref is read as the one it names; one the generator does not read is refused by name, never a body of none', () => {
    const sources = readSources();
    const inline = clientTable(sources).operations.find((o) => o.operationId === 'createProject')!;
    // The control: the body written inline, as the emission writes it -- JSON, its name an input.
    assert.equal(inline.body, 'json');
    assert.ok(inline.inputs.some((input) => input.name === 'name' && input.in === 'body'));
    // The probe: the same body moved to components.requestBodies and named by a $ref, which a generator that does not follow it reads as
    // `body: null`, `name` lost.
    const moved = editedServed(sources, (served) => {
        const create = operationIn(served, 'createProject');
        served.components.requestBodies = { ...(served.components.requestBodies ?? {}), TestProjectCreate: create.requestBody };
        create.requestBody = { $ref: '#/components/requestBodies/TestProjectCreate' };
    });
    assert.deepEqual(clientTable(moved).operations.find((o) => o.operationId === 'createProject'), inline, 'the operation of its body by a $ref is the inline one');
    for (const [what, requestBody, refused] of [
        ['a $ref that names nothing', { $ref: '#/components/requestBodies/TestNothing' }, /createProject: a request body given by a \$ref the generator does not read/],
        ['a $ref outside the request bodies', { $ref: '#/components/schemas/ProjectCreate' }, /createProject: a request body given by a \$ref the generator does not read/],
        ['a request body with no content', { required: true }, /createProject: a request body with no content/],
    ] as const) {
        const edited = editedServed(sources, (served) => { operationIn(served, 'createProject').requestBody = requestBody; });
        assert.throws(() => clientTable(edited), (error: unknown) => error instanceof GenerationRefused && refused.test(error.message), what);
    }
});

// @lesson -- red with a member that Python reserves written as a class's attribute (generate.ts, pythonOf): the Python SDK's table does not
// import, a syntax error, and the SDK with it.
test('@lesson a schema holding a member Python reserves, an answer\'s from, is written in TypedDict\'s functional form, each member by its name; every other a class', () => {
    const python = pythonOf(clientTable(readSources()));
    assert.match(python, /\nSearchAnswer = TypedDict\("SearchAnswer", \{\n[^}]*?\n    "from": Literal\["memory", "knowledge", "unknown"\],\n[^]*?\n\}, total=False\)\n/);
    assert.doesNotMatch(python, /^ {4}(?:from|import|class|def|in|is|not|or|and|for|if|else|while|with|as|pass|return|global|lambda|yield|try|del|raise|assert|async|await|break|continue|elif|except|finally|nonlocal|None|True|False): /mu, 'no attribute of a reserved name');
    assert.match(python, /\nclass PartialRead\(TypedDict, total=False\):\n/, 'the control: a class');
});

test('createEdgeToken generated with its encrypted answer, the reply key the client\'s to mint and no input of the caller\'s, its plaintext the output, its token a Secret', () => {
    const sources = readSources();
    const table = clientTable(sources);
    const edge = table.operations.find((o) => o.operationId === 'createEdgeToken');
    assert.ok(edge !== undefined, 'the table holds createEdgeToken');
    assert.deepEqual(edge.inputs, [{ name: 'replyKey', in: 'reply', required: true, minted: true, schema: { $ref: '#/components/schemas/ReplyKey' }, python: 'reply_key' }]);
    assert.deepEqual(edge.responses, [{
        status: '201', schema: { $ref: '#/components/schemas/EncryptedReply' }, secrets: ['token'],
        reply: { profile: 'gbcrep/1', plaintext: { $ref: '#/components/schemas/EdgeTokenCreated' }, replyKey: { in: 'body', property: 'replyKey' } },
    }]);
    assert.deepEqual([edge.body, edge.proof, edge.idempotency, edge.credentials, edge.sessionUse, edge.keyBinding], ['json', 'request', 'none', ['session'], 'data', null]);
    const typescript = typescriptOf(table);
    assert.match(typescript, /\n    readonly createEdgeToken: \{\};\n/, 'its input holds nothing of the caller\'s');
    assert.match(typescript, /\n    readonly createEdgeToken: EdgeTokenCreated;\n/, 'its output the plaintext');
    assert.match(typescript, /export type EdgeTokenCreated = \{[^}]*readonly token: Secret;/, 'the token a Secret');
    assert.match(pythonOf(table), /class EdgeTokenCreated\(TypedDict, total=False\):[^]*?token: Required\["Secret"\]/);
    const command = table.cli.find((c) => c.operationId === 'createEdgeToken');
    assert.deepEqual(command?.outputs.map(({ status, kind, omit, reply }) => ({ status, kind, omit, reply })),
        [{ status: '201', kind: 'projection', omit: ['token'], reply: { profile: 'gbcrep/1', replyKey: { in: 'body', property: 'replyKey' } } }]);
    // The reply key the body carries must be the declared ReplyKey, required; and a request proof must cover it.
    const looser = { ...sources, served: structuredClone(sources.served) as Record<string, any> };
    looser.served.components.schemas.ReplyKeyBody.properties.replyKey = { type: 'object' };
    assert.throws(() => clientTable(looser as GeneratorSources), (error: unknown) => error instanceof GenerationRefused && /createEdgeToken: a reply key the body does not require as a ReplyKey/.test(error.message));
    const unproven = { ...sources, served: structuredClone(sources.served) as Record<string, any> };
    unproven.served.paths['/v1/edge-tokens'].post['x-gb-proof'] = 'none';
    assert.throws(() => clientTable(unproven as GeneratorSources), (error: unknown) => error instanceof GenerationRefused && /createEdgeToken: a reply key no request proof covers/.test(error.message));
});

test('@lesson search generated as the sealed search it is: its payload\'s members, none naming the asker, its Spaces required; the envelope\'s consent; the reply key the client mints into rpk, opened under the envelope proof; its output the plaintext, its fields over the row', () => {
    const table = clientTable(readSources());
    const search = table.operations.find((o) => o.operationId === 'search');
    assert.ok(search !== undefined, 'served, in the table');
    assert.deepEqual([search.body, search.envelopeOp, search.proof, search.safe], ['sealed', 'search', 'envelope', true]);
    assert.deepEqual(search.inputs.map(({ name, in: place, required, minted }) => [name, place, required, minted]), [
        ['projectId', 'path', true, false], ['endUser', 'header', false, false],
        ['clear', 'payload', false, false], ['fields', 'payload', false, false], ['limit', 'payload', false, false], ['question', 'payload', true, false],
        ['source', 'payload', false, false],
        ['spaces', 'payload', true, false], ['want', 'payload', false, false], ['writers', 'payload', false, false],
        ['consent', 'envelope', false, false], ['replyKey', 'reply', true, true],
    ]);
    assert.deepEqual(search.responses.map((r) => [r.status, r.reply?.replyKey]), [['200', { in: 'envelope', member: 'rpk' }]]);
    assert.deepEqual(search.fields, { names: [...SEARCH_FIELDS], always: [...SEARCH_WRITTEN_FIELDS], of: 'SearchRow' });
    const typescript = typescriptOf(table);
    assert.match(typescript, /\n    readonly search: SearchResult;\n/, 'its output the plaintext');
    assert.match(typescript, /export type SearchRowOf<F extends SearchRowField> = Pick<SearchRow, F \| "writtenAt" \| "order" \| "source" \| "speaker" \| "mine" \| "app" \| "host" \| "version" \| "day" \| "dayIs" \| "displaced" \| "alsoSaid">;/,
        'its fields over the row, its writing always there');
    const input = /\n    readonly search: \{\n([^]*?)\n    \};\n/.exec(typescript.slice(typescript.indexOf('export type Inputs')))?.[1] ?? '';
    assert.match(input, /readonly spaces: readonly string\[\];/, 'the Spaces the caller names');
    assert.doesNotMatch(input, /replyKey/, 'the reply key no input of the caller\'s');
    assert.deepEqual(table.cli.find((c) => c.operationId === 'search')?.outputs.map(({ status, kind }) => [status, kind]), [['200', 'decrypted']]);
    assert.ok(table.mcpTools.some((tool) => tool.name === 'genesysbrain_search' && tool.operationId === 'search'), 'the local MCP\'s tool');
});

// @lesson -- red with the generator building a turn's envelope alone (generate.ts, operationOf): a history's operation is refused, or
// generated as a read whose payload names its Spaces, or given a turn's own id and what it wants, which a history's header never names, or
// none of its page (packages/seal/src/conversation.ts, CONVERSATION_OPTIONS).
test('@lesson a history\'s envelope generated as a conversation\'s, by the members its header names: readHistory takes its path\'s conversation and Space, its page\'s size and cursor and the envelope\'s consent in its header, the reply key the client mints, no payload of its own and no turn\'s id nor want; its path naming no conversation, or its answer encrypted for no reply key, refused; a turn\'s and the masked history\'s the controls', () => {
    const sources = readSources();
    const table = clientTable(sources);
    const of = (operationId: string) => table.operations.find((o) => o.operationId === operationId)!;
    const shape = (operationId: string) => of(operationId).inputs.map(({ name, in: place, required, minted }) => [name, place, required, minted]);
    const read = of('readHistory');
    assert.deepEqual([read.body, read.envelopeOp, read.proof, read.safe, read.idempotency], ['sealed', 'history', 'envelope', true, 'none']);
    assert.deepEqual(shape('readHistory'), [
        ['projectId', 'path', true, false], ['spaceId', 'path', true, false], ['conversationId', 'path', true, false], ['endUser', 'header', false, false],
        ['limit', 'envelope', false, false], ['cursor', 'envelope', false, false], ['consent', 'envelope', false, false], ['replyKey', 'reply', true, true],
    ]);
    assert.deepEqual(read.responses.map((r) => [r.status, r.reply?.replyKey, r.reply?.rendered]), [['200', { in: 'envelope', member: 'rpk' }, 'gbreply/1']]);
    // The controls: a turn's own id minted, what it wants, the fact its gesture publishes and its speaker's zone given; the masked
    // history's reply key in its JSON body, its page in its query.
    assert.deepEqual(shape('sendMessage').slice(-6), [['message', 'envelope', false, true], ['want', 'envelope', true, false], ['publish', 'envelope', false, false],
        ['zone', 'envelope', false, false], ['consent', 'envelope', false, false], ['replyKey', 'reply', true, true]]);
    assert.deepEqual(of('sendMessage').inputs.find((input) => input.name === 'want')?.schema, { type: 'string', enum: [...QUESTION_WANTS] });
    assert.deepEqual([of('readMaskedHistory').body, of('readMaskedHistory').envelopeOp, of('readMaskedHistory').proof], ['json', null, 'request']);
    assert.deepEqual(shape('readMaskedHistory').filter(([, place]) => place === 'query').map(([name]) => name), ['limit', 'cursor']);
    assert.deepEqual(shape('readMaskedHistory').at(-1), ['replyKey', 'reply', true, true]);
    const history = (edit: (operation: Record<string, any>) => void) => editedServed(sources, (served) => edit(operationIn(served, 'readHistory')));
    const pathless = history((operation) => { operation.parameters = operation.parameters.filter((p: { $ref?: string }) => !String(p.$ref).endsWith('/ConversationId')); });
    assert.throws(() => clientTable(pathless), (error: unknown) => error instanceof GenerationRefused
        && /readHistory: a sealed history whose path does not name its projectId, spaceId and conversationId/.test(error.message));
    const unopened = history((operation) => {
        operation.responses['200'] = { description: 'A page in clear.', content: { 'application/json': { schema: { $ref: '#/components/schemas/HistoryResult' } } } };
    });
    assert.throws(() => clientTable(unopened), (error: unknown) => error instanceof GenerationRefused
        && /readHistory: a sealed history whose answer is not encrypted for its envelope's reply key/.test(error.message));
});

test('the authorization server\'s operations are left out of the SDKs by their tag, a declared rule: served, in no table; without the rule the generator refuses their forms', () => {
    assert.deepEqual(SDK_EXCLUDED_TAGS, ['oauth']);
    const sources = readSources();
    const served = sources.served as { paths: Record<string, Record<string, { operationId: string; tags?: string[] }>> };
    const tagged = Object.values(served.paths).flatMap((item) => Object.values(item)).filter((o) => !forTheSdks(o)).map((o) => o.operationId).sort();
    assert.deepEqual(tagged, ['getAuthorizationServerMetadata', 'oauthAuthorize', 'oauthCallback', 'oauthConsent', 'oauthToken'], 'the control: the served document serves them');
    const ids = clientTable(sources).operations.map((o) => o.operationId);
    for (const id of tagged) assert.ok(!ids.includes(id), `${id} is in no table of the SDKs`);
    assert.ok(ids.includes('createEdgeToken'), 'and the unit\'s other operation of the core is');
    const untagged = { ...sources, served: structuredClone(sources.served) as Record<string, any> };
    untagged.served.paths['/oauth/token'].post.tags = ['sessions'];
    assert.throws(() => clientTable(untagged as GeneratorSources), (error: unknown) => error instanceof GenerationRefused && /oauthToken: a body of application\/x-www-form-urlencoded/.test(error.message));
});

/** A schema `levels` deep by one kind of level the validator reads, an instance that walks it whole, and the resolver its `$ref` are read by. */
function chainOf(kind: string, levels: number): { readonly schema: Json; readonly instance: Json; readonly resolve: Resolver } {
    const schemas: Record<string, Json> = { L0: {} };
    let schema: Json = {};
    let instance: Json = 1;
    for (let level = 1; level <= levels; level++) {
        if (kind === 'a member') [schema, instance] = [{ properties: { a: schema } }, { a: instance }];
        if (kind === 'a member past the declared ones') [schema, instance] = [{ additionalProperties: schema }, { a: instance }];
        if (kind === 'an item') [schema, instance] = [{ items: schema }, [instance]];
        if (kind === 'a tuple\'s place') [schema, instance] = [{ prefixItems: [schema] }, [instance]];
        if (kind === 'a member\'s name, then branches') schema = level === levels ? { propertyNames: schema } : { allOf: [schema] };
        if (kind === 'a branch of allOf') schema = { allOf: [schema] };
        if (kind === 'a branch of anyOf') schema = { anyOf: [schema] };
        if (kind === 'a branch of oneOf') schema = { oneOf: [schema] };
        if (kind === 'a $ref') schemas[`L${level}`] = { $ref: `#/components/schemas/L${level - 1}` };
    }
    if (kind === 'a member\'s name, then branches') instance = { a: 1 };
    if (kind === 'a $ref') schema = { $ref: `#/components/schemas/L${levels - 1}` };
    return { schema, instance, resolve: resolverOf({ components: { schemas } }) };
}

// @lesson -- red with each client refusing, at a site no answer reaches, an answer read past its validator's levels and a reply no key was
// minted for (packages/sdk/src/client.ts, #accepted; genesysbrain/client.py, _accepted): the generator holds the table to both, so that
// neither is a refusal a client makes. Each kind of level the validator reads, VALIDATE_DEPTH of them read whole and one more past them,
// by the validator and by the generator's measure alike; a schema that reaches itself, or reads past them, refused by the generator.
test('@lesson every schema the clients read is read within the validator\'s levels, and every encrypted answer is for a reply key the call mints: the generator\'s measure is the validator\'s, level by level, and the table holds to both', () => {
    const kinds = ['a member', 'a member past the declared ones', 'an item', 'a tuple\'s place', 'a member\'s name, then branches', 'a branch of allOf', 'a branch of anyOf',
        'a branch of oneOf', 'a $ref'];
    for (const kind of kinds) {
        for (const levels of [VALIDATE_DEPTH, VALIDATE_DEPTH + 1]) {
            const { schema, instance, resolve } = chainOf(kind, levels);
            assert.deepEqual([readingDepth(schema, resolve), readWhole(schema, resolve)], [levels, levels <= VALIDATE_DEPTH], `${kind}, ${levels} levels: the generator's measure`);
            const read = () => validate(instance, schema, resolve);
            if (levels > VALIDATE_DEPTH) assert.throws(read, TooDeep, `${kind}: one level past them, refused by the validator`);
            else assert.doesNotThrow(read, `${kind}: read whole`);
        }
    }
    const sources = readSources();
    const reaching = editedServed(sources, (served) => { served.components.schemas.Job.properties.parent = { $ref: '#/components/schemas/Job' }; });
    assert.throws(() => clientTable(reaching), (error: unknown) => error instanceof GenerationRefused && /: a schema its clients read past 64 levels, or that reaches itself$/.test(error.message));
    const deep = editedServed(sources, (served) => { served.components.schemas.Job.properties.deep = chainOf('a member', VALIDATE_DEPTH).schema; });
    assert.throws(() => clientTable(deep), (error: unknown) => error instanceof GenerationRefused && /: a schema its clients read past 64 levels, or that reaches itself$/.test(error.message));
    // The table as made: its deepest schema within the levels, and each operation whose answer is encrypted minting the reply key it opens it with.
    const table = clientTable(sources);
    const resolve = resolverOf(sources.served as Json);
    const deepest = Math.max(...table.operations.flatMap((o) => [...o.inputs.map((i) => i.schema), ...o.responses.map((r) => r.reply?.plaintext ?? r.schema)]).map((s) => readingDepth(s, resolve)));
    assert.ok(deepest <= VALIDATE_DEPTH, `the table's deepest schema: ${deepest} levels`);
    const encrypted = table.operations.filter((o) => o.responses.some((r) => r.reply !== undefined));
    assert.ok(encrypted.length > 0 && encrypted.every((o) => o.inputs.some((input) => input.in === 'reply' && input.minted)), 'each encrypted answer\'s call mints its reply key');
});
