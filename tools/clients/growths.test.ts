// What a later 1.x release adds to an answer stops no client of this one: the opened schemas (packages/surface/src/opened.ts) the SDKs
// read an answer and a refusal by, and the ones the MCP's tools publish of theirs, on every place of every answer of the core and of the
// edge where a release may write more (testing/growths.ts) -- each growth refused by the declared schema where it is closed, and taken by
// the opened one --; and what no release may answer refused by both, but within a union, whose opened form asks what every form of it does.
// The Python SDK reads by the same table (packages/anchor/python/genesysbrain/generated.py, READ_SCHEMAS), its validator held to this one's
// by the common vectors. Then the same growths past the schema: through the whole TypeScript client, which hands each back as it came, and
// through each of the CLI's printers that reads inside an answer, in each format, the four that print a credential's among them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importClientKey, type PrivateKeyJwk, type PublicKeyJwk } from '../../packages/client/src/index.ts';
import { encryptReply } from '../../packages/seal/src/index.ts';
import { CLI_COMMANDS, GenesysBrain, MCP_TOOLS, OPERATIONS, Secret, type ClientOperation, type Credential, type OperationId } from '../../packages/sdk/src/index.ts';
import { READ_SCHEMAS } from '../../packages/sdk/src/generated.ts';
import { isObject, resolverOf, validate, type Json, type JsonObject } from '../../packages/surface/src/jsonSchema.ts';
import { opened } from '../../packages/surface/src/opened.ts';
import { WIDER_FORMS } from '../../packages/surface/src/widerForms.ts';
import type { CommandRun, Context, Handler } from '../../apps/cli/src/context.ts';
import { history, send } from '../../apps/cli/src/commands/chat.ts';
import { listIdentities } from '../../apps/cli/src/commands/identities.ts';
import { printReply, search } from '../../apps/cli/src/commands/search.ts';
import { TOOL_HANDLERS } from '../../apps/cli/src/commands/tools.ts';
import { projectionOf } from '../../apps/cli/src/output.ts';
import { forTheSdks } from './generate.ts';
import { growthsOf, instanceOf, type Growth } from './testing/growths.ts';
import { SDK_VECTORS_FILE } from './vectors.ts';

const REPO = join(import.meta.dirname, '..', '..');
const emitted = (name: string) => JSON.parse(readFileSync(join(REPO, 'packages', 'surface', 'emitted', name), 'utf8')) as JsonObject;
const SERVED = emitted('openapi-served.json');
const EDGE = emitted('openapi-edge-served.json');
const resolveRead = resolverOf({ components: { schemas: READ_SCHEMAS } } as unknown as Json);
const taken = (value: Json, schema: Json, resolve: ReturnType<typeof resolverOf>) => validate(value, schema, resolve).length === 0;
const said = (g: Growth) => `${g.kind}: ${g.operationId} ${g.status}, ${g.place}`;

/** The kinds a later release may write, and those no release may. */
const GROWS: ReadonlySet<Growth['kind']> = new Set(['member', 'value', 'bound', 'form']);

const CORE = growthsOf(SERVED, forTheSdks);

// @lesson -- red with an answer read against its declared schema (packages/sdk/src/client.ts), or with a word a release may write past left in the
// opened one (packages/surface/src/opened.ts, PASSED), a closed object's among them: what a later server adds there refused the whole answer,
// its write done.
test('@lesson each answer of the core grown at each place it may grow -- a member, a value, a bound, a form of a union -- is taken by the schemas the SDKs read by; what no release may answer -- a required member gone, another type, a text of another form -- is refused, but within a union, which asks what every form of it does', () => {
    const resolve = resolverOf(SERVED);
    assert.deepEqual(CORE.filter((g) => !taken(g.known, g.schema, resolve) || !taken(g.known, g.schema, resolveRead)).map(said), [], 'the control: each answer of today holds both');
    const grown = CORE.filter((g) => GROWS.has(g.kind));
    assert.deepEqual(grown.filter((g) => !taken(g.changed, g.schema, resolveRead)).map(said), []);
    const refusedToday = grown.filter((g) => !taken(g.changed, g.schema, resolve));
    assert.ok(refusedToday.length > 200, `the control: the declared schemas refuse ${refusedToday.length} of the ${grown.length}`);
    for (const kind of GROWS) assert.ok(refusedToday.some((g) => g.kind === kind), `the control: a ${kind} the declared schemas refuse`);
    const never = CORE.filter((g) => !GROWS.has(g.kind) && !g.inUnion);
    assert.ok(never.length > 300, `${never.length} answers of no release`);
    assert.deepEqual(never.filter((g) => taken(g.changed, g.schema, resolveRead)).map(said), []);
});

test('the opened table holds the components an answer or the problem reaches, each asking no list, no constant, no bound, no closed object and no union', () => {
    const words = (schema: Json): string[] => (Array.isArray(schema) ? schema.flatMap(words) : !isObject(schema) ? [] : Object.entries(schema).flatMap(([word, value]) => (
        word === 'properties' ? Object.values(value as JsonObject).flatMap(words) : [word, ...words(value)])));
    assert.deepEqual([...new Set(Object.values(READ_SCHEMAS).flatMap((schema) => words(schema as Json)))].sort(), ['$ref', 'items', 'pattern', 'required', 'type']);
    assert.ok(['Problem', 'Job', 'SearchResult', 'ListedIdentity'].every((name) => name in READ_SCHEMAS) && !('ApiKeyCreate' in READ_SCHEMAS), 'a request\'s body in none of it');
});

// @lesson -- red with the MCP's output schemas the operations' as declared (packages/surface/src/emission.ts, buildMcp): a host that holds a
// tool's answer to its schema, as the protocol asks one to, refused the answer of a server a release later; and with what the schema lists left
// out of the opened one: a model read no value of a job's state.
test('@lesson the answer of each MCP tool, the local server\'s and the hosted one\'s, grown at each place it may grow, holds the output schema its server lists; which still writes each value and each form a release knows', () => {
    type Tool = { readonly name: string; readonly server: 'local' | 'hosted'; readonly operations: ReadonlyArray<{ readonly operationId: string }>; readonly outputSchema: JsonObject };
    const view = emitted('mcp.json').tools as unknown as readonly Tool[];
    assert.deepEqual(MCP_TOOLS.map((tool) => tool.outputSchema), [...view].filter((tool) => tool.server === 'local').sort((a, b) => (a.name < b.name ? -1 : 1)).map((tool) => tool.outputSchema), 'the local server\'s table');
    let [held, listed] = [0, 0];
    for (const tool of view) {
        const [document, operationId] = [tool.server === 'local' ? SERVED : EDGE, tool.operations[0]!.operationId];
        const growths = growthsOf(document, (operation) => operation.operationId === operationId);
        const resolve = resolverOf(tool.outputSchema);
        const grown = growths.filter((g) => GROWS.has(g.kind));
        assert.ok(grown.length > 0, tool.name);
        assert.deepEqual(grown.filter((g) => !taken(g.changed, tool.outputSchema, resolve)).map(said), [], `${tool.server} ${tool.name}`);
        assert.deepEqual(growths.filter((g) => !GROWS.has(g.kind) && !g.inUnion && taken(g.changed, tool.outputSchema, resolve)).map(said), [], `${tool.server} ${tool.name}: what no release answers`);
        held += grown.length;
        // Each list its operation's answer declares, and each constant, stays written for a model that reads the schema, beside the open branch.
        const declared = listsIn((document.components as JsonObject).schemas!, growths.map((g) => g.schema));
        assert.deepEqual(declared.filter((list) => !listsIn(tool.outputSchema.$defs!, [tool.outputSchema]).includes(list)), [], `${tool.server} ${tool.name}: the lists of values left out`);
        listed += declared.length;
    }
    assert.ok(listed > 100, `the control: ${listed} lists`);
    assert.ok(held > 300, `${held} growths held`);
    const job = view.find((tool) => tool.name === 'genesysbrain_get_job')!.outputSchema as { readonly $defs: { readonly Job: { readonly properties: { readonly state: Json } }; readonly JobOutcome: { readonly anyOf: Json } } };
    assert.deepEqual(job.$defs.Job.properties.state, { type: 'string', anyOf: [{ enum: ['queued', 'running', 'succeeded', 'refused', 'failed', 'abandoned'] }, {}] });
    assert.deepEqual(job.$defs.JobOutcome.anyOf, [...['Succeeded', 'Refused', 'Failed', 'Abandoned'].map((state) => ({ $ref: `#/$defs/${state}Outcome` })), {}]);
});

/** Each list of values and each constant `schemas` write, and the components they reach among `components`: each once, as JSON. */
function listsIn(components: Json, schemas: readonly Json[]): string[] {
    const found = new Set<string>();
    const seen = new Set<string>();
    const walk = (schema: Json): void => {
        if (Array.isArray(schema)) schema.forEach(walk);
        if (!isObject(schema)) return;
        const name = typeof schema.$ref === 'string' ? schema.$ref.slice(schema.$ref.lastIndexOf('/') + 1) : null;
        if (name !== null && !seen.has(name)) {
            seen.add(name);
            walk((components as JsonObject)[name]!);
        }
        for (const [word, value] of Object.entries(schema)) {
            if (word === 'enum') found.add(JSON.stringify(value));
            else if (word === 'const') found.add(JSON.stringify([value]));
            else if (word === 'properties') Object.values(value as JsonObject).forEach(walk);
            else walk(value);
        }
    };
    schemas.forEach(walk);
    return [...found];
}

const VECTORS = JSON.parse(readFileSync(SDK_VECTORS_FILE, 'utf8')) as {
    readonly origin: string; readonly nowMs: number; readonly keys: { readonly client: PrivateKeyJwk };
    readonly sealing: { readonly environment: 'dev'; readonly anchor: unknown; readonly certificates: unknown };
};

/** A value as the client hands it back, a secret the text it wraps. */
const revealed = (value: unknown): unknown => (value instanceof Secret ? value.reveal() : Array.isArray(value) ? value.map(revealed)
    : value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([name, member]) => [name, revealed(member)])) : value);

// @lesson -- red with anything past the schema's check that reads an answer by this release's form of it (packages/client/src/rendering.ts;
// packages/sdk/src/client.ts, #accepted): a growth its schema takes stops the call, or comes back otherwise than it was sent.
test('@lesson each answer grown at each place it may grow comes back from the whole client as it was sent, in clear or encrypted for its call; the ones a rendering gives refused without it, as today\'s are', async () => {
    const clientKey = await importClientKey(VECTORS.keys.client);
    const make = instanceOf(SERVED);
    const called = async (g: Growth, body: Json): Promise<unknown> => {
        const operation = OPERATIONS[g.operationId as OperationId] as ClientOperation;
        const encrypted = operation.responses.find((response) => response.status === g.status)?.reply !== undefined;
        const fetch = (async (url: string, init: { readonly headers: Readonly<Record<string, string>>; readonly body?: string }) => {
            const [status, headers] = [Number(g.status), { 'content-type': 'application/json' }];
            if (url.endsWith('/v1/masker/certificates') && g.operationId !== 'getMaskerCertificates') return new Response(JSON.stringify(VECTORS.sealing.certificates), { status: 200, headers });
            if (!encrypted) return new Response(JSON.stringify(body), { status, headers });
            const sealed = init.headers['gb-envelope-proof'];
            const replyKey = (sealed === undefined ? (JSON.parse(init.body!) as { replyKey: PublicKeyJwk }).replyKey
                : (JSON.parse(Buffer.from(init.body!.split('.')[0]!, 'base64url').toString('utf8')) as { rpk: PublicKeyJwk }).rpk);
            return new Response(JSON.stringify({ reply: encryptReply({ replyKey, operationId: g.operationId, proof: sealed ?? init.headers['gb-request-proof']!, plaintext: JSON.stringify(body) }) }), { status, headers });
        }) as unknown as typeof globalThis.fetch;
        const credential: Credential | null = operation.credentials.length === 0 ? null : operation.credentials.includes('apiKey') ? { kind: 'apiKey', bearer: `gbk_${'T'.repeat(43)}`, clientKey }
            : { kind: 'session', bearer: `gbs_${'T'.repeat(43)}`, clientKey, use: operation.sessionUse === 'admin' ? 'admin' : 'data' };
        const client = new GenesysBrain({ endpoint: VECTORS.origin, credential, now: () => VECTORS.nowMs, fetch, retries: 0, environment: VECTORS.sealing.environment, anchor: VECTORS.sealing.anchor as never });
        const input = Object.fromEntries(operation.inputs.filter((one) => (one.required && !one.minted && one.in !== 'reply') || (operation.operationId === 'ingestMemory' && one.name === 'content'))
            .map((one) => [one.name, one.in === 'key' ? clientKey : make(one.schema as Json)]));
        return revealed(await client.call(g.operationId as OperationId, input as never).catch((error: unknown) => `${(error as { code?: string }).code}`));
    };
    const [other, rendered] = [[] as string[], new Set<string>()];
    let taken = 0;
    for (const g of CORE.filter((one) => GROWS.has(one.kind))) {
        // A type of identity more is written in its tag too, as every identity's is: held to it, it is another identity's tag.
        const changed = g.place === 'ListedIdentity.type' ? JSON.parse(JSON.stringify(g.changed).replaceAll('later_value', 'VEHICLE').replaceAll('[PERSON_', '[VEHICLE_')) as Json : g.changed;
        if (await called(g, g.known) === 'reply_malformed') {
            rendered.add(g.place.split(/[./[]/u)[0]!);
            continue;
        }
        const came = await called(g, changed);
        if (JSON.stringify(came) === JSON.stringify(changed)) taken += 1;
        else other.push(`${said(g)}: ${JSON.stringify(came)?.slice(0, 160)}`);
    }
    assert.deepEqual(other, []);
    assert.ok(taken > 270, `${taken} growths taken`);
    assert.deepEqual([...rendered].sort(), ['ClearPresentation', 'HandleResult', 'SearchAnswer', 'TagValue', 'UndefinedResult'], 'what a rendering alone gives, its values the frame\'s');
});

/** The CLI's own printers of an answer, each by the operation it reads: every command's whose handler looks inside the reply. */
const PRINTERS: Readonly<Record<string, Handler<never>>> = Object.freeze({
    search: search as Handler<never>, sendMessage: send as Handler<never>, listIdentities: listIdentities as Handler<never>, readHistory: history as Handler<never>, readMaskedHistory: history as Handler<never>,
    ...Object.fromEntries(CLI_COMMANDS.flatMap((view) => { const handler = TOOL_HANDLERS[view.command.split(' ').slice(1).join(' ')]; return handler === undefined ? [] : [[view.operationId, handler as Handler<never>]]; })),
});

// @lesson -- red with a printer that reads a member not every form of an answer holds, or lets one take another's line (apps/cli/src/commands/
// search.ts), one that leaves out of NDJSON what a reply adds (tools.ts), or a credential's projection held to a list of this release's
// (apps/cli/src/output.ts, projectionOf): the command ends in `internal`, or refused, its turn written or its key made.
test('@lesson each of the CLI\'s printers prints each growth of the answer it reads, in each format: JSON as it came, NDJSON with what it adds, text by what it holds; and a credential\'s, its known members alone', async () => {
    let printed = 0;
    for (const g of CORE.filter((one) => GROWS.has(one.kind) && one.operationId in PRINTERS)) {
        for (const format of ['json', 'ndjson', 'text'] as const) {
            const out: string[] = [];
            const ctx = { format, shell: false, globals: new Map(), io: { signal: new AbortController().signal, streams: { out: (text: string) => out.push(text), err: () => {} } } } as unknown as Context;
            const run = { client: { call: async () => structuredClone(g.changed) }, options: {}, status: () => 200, pattern: { view: { operationId: g.operationId } }, operation: OPERATIONS[g.operationId as OperationId], parsed: { flags: new Map() } } as unknown as CommandRun;
            const ended = await PRINTERS[g.operationId]!.run(ctx, run, {} as never).catch((error: unknown) => error);
            assert.equal(ended, 0, `${said(g)}, ${format}: ${String(ended)}`);
            if (format === 'json') assert.deepEqual(JSON.parse(out.join('')), g.changed, said(g));
            if (format === 'ndjson' && (g.kind === 'form' || g.kind === 'member')) assert.ok(out.join('').includes('"later":"TEST"'), `${said(g)}: what it adds on no line`);
            printed += 1;
        }
    }
    assert.ok(printed > 300, `${printed} printed`);
    // An answer a later release gives in text, for a person: by what it holds, a member named as a line of this CLI's a line more; said to come from
    // where it says, never as the memory's; and with no text, still why none came.
    const inText = (answer: object): readonly string[] => {
        const out: string[] = [];
        printReply({ format: 'text', io: { streams: { out: (text: string) => out.push(text), err: () => {} } } } as unknown as Context, { data: [], partial: false, answer });
        return out.join('').trimEnd().split('\n').slice(0, -2);
    };
    const kept = { want: 'answer', reasoned: false, steps: 1 };
    assert.deepEqual(inText({ ...kept, clarify: 'TEST which depot?' }), ['clarify: TEST which depot?']);
    assert.deepEqual(inText({ ...kept, text: 'TEST it did.', from: 'web', restsOn: [{ step: 1 }], rows: 3, answer: 'TEST' }), ['answer, from web: TEST it did.', 'rows: [{"step":1}]', 'rows: 3', 'answer: TEST']);
    assert.deepEqual(inText({ ...kept, noAnswer: { cause: 'quota_spent', action: 'ask_later' } }), ['no answer (quota_spent, ask_later): ']);
    const credentials = CLI_COMMANDS.flatMap((view) => view.outputs.flatMap((output) => (output.kind === 'projection' ? [{ view, output }] : [])));
    assert.equal(credentials.length, 4, 'the control: the four commands that make or adopt a credential');
    for (const { view, output } of credentials) {
        const answers = growthsOf(SERVED, (operation) => operation.operationId === view.operationId).filter((g) => g.status === output.status && GROWS.has(g.kind));
        assert.ok(answers.length > 0, view.command);
        for (const g of answers) {
            const { printed: held, left } = projectionOf(output, g.changed as JsonObject, { kind: 'keychain', location: 'TEST' });
            assert.ok(!('later' in held) && (g.kind !== 'member' || left > 0), `${view.command}, ${said(g)}: ${JSON.stringify(held)}`);
        }
    }
});

/** What a schema asks once opened, by an instance it takes and one it refuses. */
const OPENED: ReadonlyArray<readonly [what: string, schema: Json, takes: readonly Json[], refuses: readonly Json[]]> = [
    ['a closed list of texts', { type: 'string', enum: ['a', 'b'] }, ['a', 'c'], [1, null]],
    ['a list that names no type: its values\'', { enum: ['a', null] }, ['c', null], [1]],
    ['a constant', { type: 'integer', const: 1 }, [2], ['1']],
    ['a closed object', { type: 'object', additionalProperties: false, properties: { a: { type: 'string', maxLength: 1 } }, required: ['a'] }, [{ a: 'xx', b: 1 }], [{ b: 1 }, { a: 1 }]],
    ['a map of a closed list of names', { type: 'object', propertyNames: { type: 'string', enum: ['a'] }, additionalProperties: { type: 'integer', maximum: 3 } }, [{ a: 1, b: 9 }], [{ b: 'x' }]],
    ['a list and its bounds', { type: 'array', items: { type: 'integer' }, minItems: 1, maxItems: 1, uniqueItems: true }, [[1, 1], []], [['x']]],
    ['a tuple: its places each required, one more taken', { type: 'array', prefixItems: [{ type: 'string' }, { type: 'integer' }], items: false, minItems: 2, maxItems: 2 }, [['x', 1], ['x', 1, 'later']], [['x'], [1, 1]]],
    ['a member no value may hold', { type: 'object', properties: { a: false } }, [{ a: 1 }], []],
    ['a union: what every form asks, one of their types', { oneOf: [{ type: 'object', properties: { k: { const: 'a', type: 'string' }, n: { type: 'integer' } }, required: ['k', 'n'] },
        { type: 'object', properties: { k: { const: 'b', type: 'string' }, t: { type: 'string' } }, required: ['k', 't'] }] }, [{ k: 'c' }, { k: 'a', n: 1 }, { k: 'a', n: 'later' }], [{}, { k: 1 }, 'a']],
    ['a union with null: the object it is', { anyOf: [{ type: 'object', properties: { a: { type: 'string' }, b: { type: 'integer' } }, required: ['a'] }, { type: 'null' }] }, [null, { a: 'x' }], [{}, { a: 'x', b: 'x' }, 1]],
    ['a union of texts of two forms', { anyOf: [{ type: 'string', pattern: '^a$' }, { type: 'string', pattern: '^b$' }] }, ['c'], [1]],
    ['a union of texts of one form', { anyOf: [{ type: 'string', pattern: '^a$', maxLength: 1 }, { type: ['string', 'null'], pattern: '^a$' }] }, ['a', null], ['c']],
    ['a union of lists: what their items are alike', { anyOf: [{ type: 'array', items: { type: 'string' } }, { type: 'array', items: { type: 'integer' } }] }, [['x', 1]], [[true]]],
    ['a union beside words of its own', { type: 'object', required: ['z'], properties: { z: { type: 'string' } }, oneOf: [{ type: 'object', properties: { a: { type: 'string' } }, required: ['a'] },
        { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } }, required: ['a', 'b'] }] }, [{ z: 'x', a: 'x' }], [{ a: 'x' }, { z: 'x' }]],
    ['a member one form of a union never holds: another\'s, held to it', { oneOf: [{ type: 'object', properties: { id: { type: 'string', pattern: '^x$' } }, required: ['id'] }, { type: 'object', properties: { id: false } }] },
        [{}, { id: 'x' }], [{ id: 'y' }, { id: 1 }]],
    ['a union one form of which asks nothing', { anyOf: [{ type: 'string' }, {}] }, ['x', 1], []],
    ['a text whose form is a list of types', { type: 'string', pattern: [...WIDER_FORMS.keys()][0]! }, ['[PERSON_0123456789abcdef]', '[VEHICLE_0123456789abcdef]', '[LICENCE_PLATE_0123456789abcdef]'], ['[person_0123456789abcdef]', 'PERSON_0123456789abcdef', '[PERSON_01]', 'TEST Ada']],
    ['a text whose form is a list of classes', { type: 'string', pattern: [...WIDER_FORMS.keys()][1]! }, ['person', 'person_agent', 'host_0a1b2c', `app_${'0'.repeat(24)}`, 'service', 'service_account', 'connector_v2', 'oauth2_app', 'service_0a1b2c'],
        ['Person', 'TEST Ada', 'ada@test.example', '', 'app_', 'app_1', 'host_0a1b', 'app_0a1b2z', `key_${'0'.repeat(24)}_1`]],
];

test('a schema opened asks each value\'s type, each member required, each text\'s form, and of a union what every form of it does; opened again it is the same; written with what is known, it asks no more and no less', () => {
    for (const [what, schema, takes, refuses] of OPENED) {
        const resolve = resolverOf(schema);
        const how = { resolve, wider: WIDER_FORMS };
        for (const read of [opened(schema, how), opened(opened(schema, how), how), opened(schema, { ...how, known: true })]) {
            for (const value of takes) assert.deepEqual(validate(value, read, resolve), [], `${what}: ${JSON.stringify(value)} by ${JSON.stringify(read)}`);
            for (const value of refuses) assert.ok(!taken(value, read, resolve), `${what}: ${JSON.stringify(value)} by ${JSON.stringify(read)}`);
        }
    }
});

test('a text of an answer whose form lists alternatives is one of those the clients read by a wider form, or an id or a day of forms no release may add to', () => {
    const patterns = new Set<string>();
    const collect = (schema: Json): void => {
        if (Array.isArray(schema)) schema.forEach(collect);
        else if (isObject(schema)) for (const [word, value] of Object.entries(schema)) if (word === 'pattern' && typeof value === 'string') patterns.add(value); else collect(value);
    };
    collect(Object.fromEntries(Object.keys(READ_SCHEMAS).map((name) => [name, ((SERVED.components as JsonObject).schemas as JsonObject)[name]!])));
    const lists = [...patterns].filter((pattern) => /\|/u.test(pattern));
    const forms = lists.filter((pattern) => !WIDER_FORMS.has(pattern));
    assert.deepEqual([...WIDER_FORMS.keys()].filter((pattern) => !patterns.has(pattern)), [], 'each wider form is of a text an answer holds');
    assert.ok(forms.every((pattern) => new RegExp(pattern, 'u').test('2028-02-29') || new RegExp(pattern, 'u').test(`doc_${'0'.repeat(32)}`)), forms.join('\n'));
});
