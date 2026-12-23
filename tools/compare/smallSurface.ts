// A small surface of the comparison's lessons' own: one of each thing the four public documents may hold, so that a rule has a place to
// be tried on whatever the product's own surface comes to say. A lesson takes two, changes one, and reads the difference.

import type { Json, JsonObject } from '../../packages/surface/src/jsonSchema.ts';
import type { Documents } from './documents.ts';

const ref = (name: string): JsonObject => ({ $ref: `#/components/schemas/${name}` });
const closed = (required: string[], properties: JsonObject): JsonObject => ({ type: 'object', additionalProperties: false, required, properties });
const json = (schema: JsonObject): JsonObject => ({ 'application/json': { schema } });
const refused: JsonObject = { $ref: '#/components/responses/Refused' };
const app: JsonObject = { $ref: '#/components/parameters/App' };

const schemas = (): JsonObject => ({
    Thing: closed(['id', 'name', 'state', 'from'], {
        id: { type: 'string', pattern: '^thing_[a-z]{4}$' }, name: { type: 'string', maxLength: 80, description: 'What it is called.' }, state: ref('State'), from: ref('Origin'),
        note: { type: 'string' }, tags: { type: 'array', items: { type: 'string' }, maxItems: 10, uniqueItems: true }, size: { type: ['integer', 'null'], minimum: 0 },
        nextStep: { type: 'string', const: 'Read it again.' }, mode: { type: 'string', enum: ['all', 'some'] },
    }),
    ThingPage: closed(['items'], { items: { type: 'array', items: ref('Thing'), maxItems: 100 } }),
    State: { type: 'string', enum: ['open', 'done'] },
    Origin: { oneOf: [closed(['type', 'path'], { type: { const: 'file' }, path: { type: 'string' } }), closed(['type', 'page'], { type: { const: 'page' }, page: { type: 'integer' } })] },
    Space: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    ThingCreate: closed(['name'], {
        name: { type: 'string', minLength: 1, maxLength: 80 }, state: ref('State'), size: { type: 'integer', default: 1 }, at: { type: 'string', format: 'date-time' }, note: { type: ['string', 'null'] },
        tags: { type: 'array', items: { type: 'string' }, uniqueItems: true }, labels: { type: 'object', additionalProperties: { type: 'string' } }, word: { type: 'string' },
        from: { oneOf: [closed(['path'], { path: { type: 'string' } }), closed(['page'], { page: { type: 'integer' } })] },
    }),
    Which: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, name: { type: 'string' } }, oneOf: [{ required: ['id'] }, { required: ['name'] }] },
    Question: closed(['text'], { text: { type: 'string' } }),
    Found: closed(['rows'], { rows: { type: 'array', items: ref('Thing') } }),
    Envelope: { type: 'string' },
    Reply: closed(['reply'], { reply: { type: 'string', pattern: '^[a-z.]+$' } }),
    Job: closed(['id', 'state', 'outcome'], { id: { type: 'string' }, state: { type: 'string', enum: ['queued', 'succeeded', 'failed'] }, outcome: ref('Outcome') }),
    Outcome: {
        oneOf: [{ type: 'null' }, closed(['made'], { made: { type: 'integer' } }), closed(['reason'], { reason: { type: 'string' } })],
        'x-gb-outcome-by-state': { queued: null, succeeded: 'made', failed: 'reason' },
    },
    Problem: { type: 'object', required: ['code', 'status'], properties: { code: { type: 'string' }, status: { type: 'integer' } } },
});

const core = (): JsonObject => ({
    openapi: '3.1.0', info: { title: 'The core', version: '1.0.0' }, servers: [{ url: 'https://api.example.invalid' }],
    paths: {
        '/v1/things': {
            post: {
                operationId: 'createThing', description: 'Makes a thing.', 'x-gb-stability': 'stable', 'x-gb-errors': ['invalid_request', 'internal'], 'x-gb-proof': 'request', 'x-gb-unit': 'one', 'x-gb-cli': 'gb things create',
                'x-gb-idempotency-window': { seconds: 600, basis: 'created' }, 'x-gb-body-most': 1000,
                parameters: [{ name: 'dryRun', in: 'query', schema: { type: 'boolean' } }, app], requestBody: { required: true, content: json(ref('ThingCreate')) },
                responses: { 201: { description: 'Made.', content: json(ref('Thing')), headers: { Location: { schema: { type: 'string' } } } }, 400: refused },
            },
            get: {
                operationId: 'listThings', 'x-gb-stability': 'preview', 'x-gb-errors': ['invalid_request'], 'x-gb-fields': ['id', 'name'], 'x-gb-proof': 'request',
                parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } }, app], responses: { 200: { description: 'A page.', content: json(ref('ThingPage')) }, 400: refused },
            },
        },
        '/v1/things/which': { post: { operationId: 'whichThing', 'x-gb-stability': 'stable', 'x-gb-errors': [], requestBody: { required: true, content: json(ref('Which')) }, responses: { 200: { description: 'It.', content: json(ref('Space')) }, 204: { description: 'None.' } } } },
        '/v1/search': {
            post: {
                operationId: 'search', 'x-gb-stability': 'stable', 'x-gb-errors': [], 'x-gb-sealed-payload': '#/components/schemas/Question', requestBody: { required: true, content: { 'application/jose': { schema: ref('Envelope') } } },
                responses: { 200: { description: 'Found.', content: json(ref('Reply')), 'x-gb-reply': { profile: 'gbcrep/1', replyKey: { in: 'envelope' }, plaintext: ref('Found') } } },
            },
        },
        '/v1/jobs/{jobId}': { get: { operationId: 'getJob', 'x-gb-stability': 'stable', 'x-gb-errors': [], parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'It.', content: json(ref('Job')) } } } },
    },
    components: {
        schemas: schemas(), parameters: { App: { name: 'appId', in: 'query', schema: { type: 'string', maxLength: 40 } } }, securitySchemes: { key: { type: 'http', scheme: 'dpop', description: 'A key.' } },
        responses: { Refused: { description: 'Refused.', 'x-gb-errors': ['too_large'], headers: { 'Retry-After': { schema: { type: 'integer' } } }, content: { 'application/problem+json': { schema: ref('Problem') } } } },
    },
});

const edge = (): JsonObject => ({
    openapi: '3.1.0', info: { title: 'The edge', version: '1.0.0' },
    paths: { '/v1/things/{thingId}': { get: { operationId: 'edgeThing', 'x-gb-stability': 'stable', 'x-gb-errors': [], responses: { 200: { description: 'It.', content: json(ref('Thing')) } } } } }, components: { schemas: schemas() },
});

const cli = (): JsonObject => ({
    format: 'gb-cli-view/1', description: 'The commands.', stores: { keychain: 'The keychain.' },
    commands: [{ command: 'gb things create', operationId: 'createThing', session: 'data', usage: 'gb things create --name <text> [--dry-run]', outputs: [{ status: '201', kind: 'projection', stdout: closed(['id'], { id: { type: 'string' }, state: { type: 'string', enum: ['open'] } }) }] }],
    localCommands: [{ command: 'gb init', use: 'Makes the manifest.', usage: 'gb init [<folder>]' }],
});

/** The components as a tool's answer holds them, beside its own schema. */
export const bundled = (components: Json | undefined): JsonObject => JSON.parse(JSON.stringify(components).replaceAll('#/components/schemas/', '#/$defs/')) as JsonObject;

const mcp = (): JsonObject => ({
    format: 'gb-mcp-view/1', protocolVersion: '2026-07-28', servers: { local: { command: 'gb mcp serve', inputs: { name: 'What it is called.' } } },
    tools: [{
        name: 'things_create', server: 'local', operations: [{ operationId: 'createThing' }], description: 'Makes a thing.', annotations: { readOnlyHint: false }, inputSchema: closed(['name'], { name: { type: 'string' } }),
        outputSchema: { type: 'object', allOf: [{ $ref: '#/$defs/Thing' }], $defs: bundled(schemas()) },
    }],
});

/** The small surface, new at each call: a lesson changes what it is given. */
export const smallSurface = (): Documents => ({ core: core(), edge: edge(), cli: cli(), mcp: mcp(), problems: { invalid_request: { status: 400, action: 'correct_request', retryable: false, title: 'Invalid.' } } });
