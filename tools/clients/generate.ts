// `./tools/emit-clients` -- writes the clients' tables from the surface's emissions: one generator, two languages. The SDKs, the CLI
// and the local MCP call no operation written by hand: each reads the table this writes from the document the core serves
// (packages/surface/emitted/openapi-served.json), the CLI's view (cli.json), the MCP's (mcp.json), the problem table
// (packages/surface/src/problems.ts) and what each call asks of a key (packages/kernel-authorization, KEY_OPERATION_OF), written beside
// each tool of the local MCP server's: packages/sdk/src/generated.ts, a type for each schema and each operation's input and output;
// packages/sdk/src/generatedCommands.ts, the CLI's commands and the local MCP server's tools, which no program that uses the SDK reads; and
// packages/anchor/python/genesysbrain/generated.py, a TypedDict for each schema; deterministic, and tools/clients/generated.test.ts
// refuses a committed table that is not this output. An operation's inputs are flattened by the names the declaration gives them -- its
// path's, query's and effect headers', its body's or sealed payload's members, the client's key a body binds and the reply key it
// carries, which the client mints --; two inputs of one name, or a body member of a shape the generator cannot classify, refuse the
// generation: a new shape is a decision. THE OPERATIONS OF THE SDKs are the served document's but those a third party calls
// (SDK_EXCLUDED_TAGS): the authorization server's and an MCP host's, which neither SDK nor the CLI calls.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KEY_OPERATION_OF } from '../../packages/kernel-authorization/src/index.ts';
import { CLIENT_MEMORY_ID, PAGE_MOST, PAGE_UNSAID, QUESTION_WANTS, RESERVED_MEMORY_ID, ZONE_LEAST, ZONE_MOST } from '../../packages/masker-wire/src/index.ts';
import { CONVERSATION_HEADERS, CONVERSATION_OPTIONS, type ConversationMember } from '../../packages/seal/src/conversation.ts';
import { ENVELOPE_OPERATIONS } from '../../packages/seal/src/gbenv.ts';
import { BOUNDARY_CODES, CLIENT_PROBLEMS, CLIENT_STEPS, PROBLEMS } from '../../packages/surface/src/index.ts';
import { PAYLOAD_FORMS, PLACE_CODES } from '../../packages/surface/src/payloadForms.ts';
import { VALIDATE_DEPTH, resolverOf, saysSomething, type Json as JsonSchemaJson, type Resolver } from '../../packages/surface/src/jsonSchema.ts';
import { opened } from '../../packages/surface/src/opened.ts';
import { WIDER_FORMS } from '../../packages/surface/src/widerForms.ts';
import type { CliCommandView, CliOutput, LocalCommandView, McpToolView } from '../../packages/sdk/src/commandTable.ts';
import type { ClientBinding, ClientInput, ClientOperation, ClientProblemEntry, ClientResponse, ProblemEntry, TableJson } from '../../packages/sdk/src/table.ts';
import { invokedAsScript } from '../script.ts';

/** The repository the generator's module is in. */
export const REPO = join(import.meta.dirname, '..', '..');

/** What the tables are made from. */
export const SOURCES = Object.freeze({
    served: 'packages/surface/emitted/openapi-served.json',
    cli: 'packages/surface/emitted/cli.json',
    mcp: 'packages/surface/emitted/mcp.json',
});

/** Where each table is committed. */
export const GENERATED = Object.freeze({
    typescript: 'packages/sdk/src/generated.ts',
    commands: 'packages/sdk/src/generatedCommands.ts',
    python: 'packages/anchor/python/genesysbrain/generated.py',
});

/** The Python project and its lock, each with the line that gives its version, after a name the project alone says: the generator writes the release there, in the form PEP 440 gives it. */
export const PYTHON_PROJECT: Readonly<Record<string, RegExp>> = Object.freeze({
    'packages/anchor/python/pyproject.toml': /(?<=^\[project\]\nname = "[^"]*"\nversion = ")[^"]*(?="$)/mu,
    'packages/anchor/python/uv.lock': /(?<=^name = "[^"]*"\nversion = ")[^"]*(?="\nsource = \{ virtual = "\." \}$)/mu,
});

/** A release as PEP 440 writes it: the number, and between two releases a development release of the next, 1.0.1.dev0. */
export const pep440 = (release: string): string => release.replace(/-dev$/u, '.dev0');

type Json = TableJson;
type JsonObject = { readonly [key: string]: Json };

const isObject = (value: Json | undefined): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value);
const SCHEMA_REF = '#/components/schemas/';
const PARAMETER_REF = '#/components/parameters/';

/**
 * The tags of the operations the SDKs leave out of their tables, and so of the checks that hold the clients to the served document:
 * `oauth`, the authorization server's -- its metadata, the authorization and the token --, which an MCP host calls in OAuth's own
 * forms (a form's body, a redirect), never a client of the core.
 */
export const SDK_EXCLUDED_TAGS: readonly string[] = Object.freeze(['oauth']);

/** Whether the SDKs call an operation of the served document: none tagged with SDK_EXCLUDED_TAGS. */
export function forTheSdks(operation: { readonly tags?: unknown }): boolean {
    return !(Array.isArray(operation.tags) && operation.tags.some((tag) => SDK_EXCLUDED_TAGS.includes(String(tag))));
}

/** The one profile of an encrypted answer the clients open, the rendering beside it, and the schema of the reply key it is opened with. */
const REPLY_PROFILE = 'gbcrep/1';
const RENDERED_PROFILE = 'gbreply/1';
const REPLY_KEY_SCHEMA = '#/components/schemas/ReplyKey';

/** A refusal of the generator: the emissions hold a shape it does not classify. */
export class GenerationRefused extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'GenerationRefused';
    }
}

/** The emissions, the problem table, the clients' own codes and what each call asks of a key, read. */
export type GeneratorSources = {
    readonly served: JsonObject; readonly cli: JsonObject; readonly mcp: JsonObject; readonly problems: Readonly<Record<string, ProblemEntry>>;
    readonly clientProblems: Readonly<Record<string, ClientProblemEntry>>;
    readonly clientSteps: Readonly<Record<string, string>>;
    readonly payloadForms: Readonly<Record<string, Readonly<Record<string, string>>>>;
    readonly placeCodes: Readonly<Record<string, string>>;
    readonly keyOperations: Readonly<Record<string, string | null>>;
};

/** The sources as `repo` holds them. */
export function readSources(repo: string = REPO): GeneratorSources {
    const read = (path: string) => JSON.parse(readFileSync(join(repo, path), 'utf8')) as JsonObject;
    const problems = Object.fromEntries(Object.entries(PROBLEMS).map(([code, spec]) => [code, { status: spec.status, action: spec.action, retryable: spec.retryable, nextStep: spec.nextStep }]));
    const clientProblems = Object.fromEntries(Object.entries(CLIENT_PROBLEMS).map(([code, spec]) => [code, { nextStep: spec.nextStep }]));
    return { served: read(SOURCES.served), cli: read(SOURCES.cli), mcp: read(SOURCES.mcp), problems, clientProblems, clientSteps: { ...CLIENT_STEPS }, payloadForms: PAYLOAD_FORMS, placeCodes: PLACE_CODES, keyOperations: KEY_OPERATION_OF };
}

/** A name in Python's spelling: `idempotencyKey` is `idempotency_key`. */
export function pythonName(name: string): string {
    return name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

const member = (object: JsonObject, key: string): Json | undefined => (Object.hasOwn(object, key) ? object[key] : undefined);

/** Where a $ref to a response of the components starts. */
const RESPONSE_REF = '#/components/responses/';

/** Where a $ref to a request body of the components starts. */
const REQUEST_BODY_REF = '#/components/requestBodies/';

/**
 * An operation's request body, its content the media types it is sent in, or null for none: one given by a $ref
 * (components.requestBodies) is read as the one it names, as an answer is -- read as none, its members would be lost --; a $ref the
 * generator does not read, and a body with no content, are refused by the operation's name, never a body of none.
 */
function requestContentOf(served: JsonObject, operationId: string, given: Json | undefined): JsonObject | null {
    if (given === undefined) return null;
    const body = isObject(given) && typeof given.$ref === 'string'
        ? (given.$ref.startsWith(REQUEST_BODY_REF) ? member(((served.components as JsonObject).requestBodies ?? {}) as JsonObject, given.$ref.slice(REQUEST_BODY_REF.length)) : undefined)
        : given;
    if (!isObject(body)) throw new GenerationRefused(`${operationId}: a request body given by a $ref the generator does not read: ${String(isObject(given) ? given.$ref ?? '' : given)}`);
    if (!isObject(body.content)) throw new GenerationRefused(`${operationId}: a request body with no content`);
    return body.content;
}

/**
 * The most levels the clients' validator reads of a schema (packages/surface/src/jsonSchema.ts, validate): each `$ref`, member, member's
 * name, item and branch one more, so that its depth is the schema's own and never its instance's; Infinity where a `$ref` reaches itself.
 */
export function readingDepth(schema: Json | undefined, resolve: Resolver, refs: readonly unknown[] = []): number {
    if (!isObject(schema)) return 0;
    if ('$ref' in schema) return refs.includes(schema.$ref) ? Infinity : 1 + readingDepth(resolve(schema.$ref) as Json | undefined, resolve, [...refs, schema.$ref]);
    const levels = [
        ...(isObject(schema.properties) ? Object.values(schema.properties) : []), ...('propertyNames' in schema ? [schema.propertyNames] : []),
        ...(isObject(schema.additionalProperties) ? [schema.additionalProperties] : []), ...(Array.isArray(schema.prefixItems) ? schema.prefixItems : []),
        ...('items' in schema ? [schema.items] : []), ...['allOf', 'anyOf', 'oneOf'].flatMap((branches) => (Array.isArray(schema[branches]) ? schema[branches] : [])),
    ] as Json[];
    return Math.max(0, ...levels.map((level) => 1 + readingDepth(level, resolve, refs)));
}

/** Whether the clients' validator reads a schema whole, by the generator's measure: VALIDATE_DEPTH levels at the most. */
export function readWhole(schema: Json | undefined, resolve: Resolver): boolean {
    return readingDepth(schema, resolve) <= VALIDATE_DEPTH;
}

function resolved(served: JsonObject, schema: Json | undefined): Json | undefined {
    if (!isObject(schema) || typeof schema.$ref !== 'string' || !schema.$ref.startsWith(SCHEMA_REF)) return schema;
    const schemas = (served.components as JsonObject).schemas as JsonObject;
    return member(schemas, schema.$ref.slice(SCHEMA_REF.length));
}

const isPublicJwk = (schema: Json | undefined): boolean => isObject(schema) && schema.$ref === `${SCHEMA_REF}PublicJwk`;
const isString = (schema: Json | undefined): boolean => isObject(schema) && schema.type === 'string';

/** The members a body binds to a key the caller hands the client, read from the body's shape and the operation's proof. */
function bindingOf(operation: JsonObject, body: JsonObject): ClientBinding | null {
    const properties = isObject(body.properties) ? body.properties : {};
    const keys = Object.keys(properties).filter((name) => isPublicJwk(properties[name]));
    if (keys.length === 0) return null;
    if (keys.length > 1) throw new GenerationRefused(`${String(operation.operationId)}: a body binding ${keys.length} keys`);
    const key = keys[0]!;
    const proofs = Object.keys(properties).filter((name) => name !== key && /Proof$|^proof$/.test(name) && isString(properties[name]));
    if (operation['x-gb-proof'] === 'body-c9') {
        if (proofs.length !== 2 || !proofs.includes('oldKeyProof') || !proofs.includes('newKeyProof')) {
            throw new GenerationRefused(`${String(operation.operationId)}: a rotation whose proofs are not oldKeyProof and newKeyProof`);
        }
        return { form: 'rotation', key, oldProof: 'oldKeyProof', newProof: 'newKeyProof' };
    }
    const security = operation.security;
    if (Array.isArray(security) && security.length === 0 && proofs.length === 1 && proofs[0] === 'proof' && Object.hasOwn(properties, 'providerToken')) {
        return { form: 'exchange', key, proof: 'proof' };
    }
    if (proofs.length === 1 && proofs[0] === `${key}Proof`) return { form: 'key', key, proof: proofs[0] };
    throw new GenerationRefused(`${String(operation.operationId)}: a body with a public key the generator does not classify (${key}; proofs ${proofs.join(', ') || 'none'})`);
}

/** The headers an input may name, by the header's name: the effect headers, and the page of a document the sealed ingest names. */
const EFFECT_HEADERS: Readonly<Record<string, string>> = Object.freeze({ 'Idempotency-Key': 'idempotencyKey', 'GB-End-User': 'endUser', 'If-Match': 'ifMatch', 'GB-Document-Page': 'documentPage' });

/** The proof headers, which the client signs and the caller never gives. */
const PROOF_HEADERS: ReadonlySet<string> = new Set(['GB-Request-Proof', 'GB-Envelope-Proof']);

/**
 * The headers the client writes by itself, which no input names: the memory a memory's write names as replaced, read off its sealed
 * payload, and whether other pages follow a document's, which ingestDocument knows of each page it sends.
 */
const CLIENT_HEADERS: ReadonlySet<string> = new Set(['GB-Replaces', 'GB-Pages-Follow']);

/**
 * A parameter's schema as its input's: the parameter's description in it where the schema has none, so that an argument's help -- the
 * CLI's `--help` and `gb describe`, which print an input's schema -- says what the declaration says of it.
 */
function parameterSchema(parameter: JsonObject): Json {
    const schema = parameter.schema ?? {};
    return typeof parameter.description === 'string' && isObject(schema) && schema.description === undefined ? { ...schema, description: parameter.description } : schema;
}

/**
 * An answer's encryption as the clients open it, or the generator's refusal: the profile they open, gbcrep/1; the reply key in a member
 * of the JSON body, under the request's proof, or a sealed search's in its envelope's `rpk`, under the envelope's; a plaintext that
 * resolves to an object, whose secrets the client hands back.
 */
function replyOf(served: JsonObject, where: string, given: Json): ClientResponse['reply'] & object {
    if (!isObject(given) || given.profile !== REPLY_PROFILE) throw new GenerationRefused(`${where}: an answer encrypted by a profile the clients do not open: ${JSON.stringify(isObject(given) ? given.profile ?? null : given)}`);
    const key = given.replyKey;
    const inBody = isObject(key) && key.in === 'body' && typeof key.property === 'string';
    if (!inBody && !(isObject(key) && key.in === 'envelope' && key.member === 'rpk')) {
        throw new GenerationRefused(`${where}: an answer encrypted for a reply key the clients do not place: ${JSON.stringify(key ?? null)}`);
    }
    const plaintext = given.plaintext;
    const body = resolved(served, plaintext);
    if (plaintext === undefined || !isObject(body) || !isObject(body.properties)) throw new GenerationRefused(`${where}: an encrypted answer whose plaintext does not resolve to an object`);
    if (given.rendered !== undefined && given.rendered !== RENDERED_PROFILE) throw new GenerationRefused(`${where}: a rendering the clients do not open: ${JSON.stringify(given.rendered)}`);
    return {
        profile: REPLY_PROFILE, plaintext, replyKey: inBody ? { in: 'body', property: String(key.property) } : { in: 'envelope', member: 'rpk' },
        ...(given.rendered === undefined ? {} : { rendered: RENDERED_PROFILE }),
    };
}

/** Where a reply key travels, as one string: a body's member by its name, the envelope's `rpk` as `envelope`. */
const replyPlace = (reply: NonNullable<ClientResponse['reply']>) => (reply.replyKey.in === 'body' ? reply.replyKey.property : 'envelope');

/** What a turn's gesture is, as every client's help says it: the asker's own act, which the model cannot make. */
const PUBLISH_DESCRIPTION = 'The id of a fact this conversation kept private after an agent\'s text, which this turn publishes: written again, read by the '
    + 'Space\'s members, beside the private one, marked as published by this credential. The asker\'s gesture alone publishes a fact; the model cannot.';

/** A turn's speaker's zone in its envelope's header, as every client's help says it: what the facts it remembers are written with. */
const ZONE_DESCRIPTION = `The speaker's zone: her offset from UTC at the turn, in whole minutes east of UTC (UTC+9 540, UTC-8 -480), from ${ZONE_LEAST} to ${ZONE_MOST}. `
    + "Each fact the turn remembers is written with it: the day the fact attests, on which its relative times are placed, is the turn's date "
    + "in this zone; with none, in UTC. The client sends the machine's own at the turn unless given.";

/** A history's page in its envelope's header, as a list's query says it (the surface's Limit and Cursor). */
const HISTORY_LIMIT_DESCRIPTION = `How many messages the page holds at the most, from the cursor's on: ${PAGE_UNSAID} unless given, ${PAGE_MOST} at the most.`;
const HISTORY_CURSOR_DESCRIPTION = "Opaque: a page's nextCursor, never one a client builds.";

/** A sealed read's consent, a search's or a tool's, in its envelope: masked unless the caller asks it clear, as the MCP tool's input names it. */
const SEARCH_CONSENT: Json = { type: 'object', additionalProperties: false, required: ['mode'], properties: { mode: { type: 'string', enum: ['masked', 'clear'] } } };

/**
 * A conversation's member of its envelope's header as an input, or null for one its path gives -- conv its conversationId, csp its
 * spaceId --: a turn's own id, a client's memory id the client mints, and what the turn wants, the caller's to give; its gesture, pub; its
 * speaker's zone; a history's page, its size and its cursor, named as every page's (a client pages a history by its cursor as any list).
 */
const CONVERSATION_INPUTS: Readonly<Record<ConversationMember, Omit<ClientInput, 'python'> | null>> = Object.freeze({
    conv: null, csp: null,
    msg: { name: 'message', in: 'envelope', required: false, minted: true, schema: { type: 'string', pattern: CLIENT_MEMORY_ID.source } },
    want: { name: 'want', in: 'envelope', required: true, minted: false, schema: { type: 'string', enum: [...QUESTION_WANTS] } },
    pub: { name: 'publish', in: 'envelope', required: false, minted: false, schema: { type: 'string', pattern: RESERVED_MEMORY_ID.source, description: PUBLISH_DESCRIPTION } },
    zone: { name: 'zone', in: 'envelope', required: false, minted: false, schema: { type: 'integer', minimum: ZONE_LEAST, maximum: ZONE_MOST, description: ZONE_DESCRIPTION } },
    lim: { name: 'limit', in: 'envelope', required: false, minted: false, schema: { type: 'integer', minimum: 1, maximum: PAGE_MOST, description: HISTORY_LIMIT_DESCRIPTION } },
    cur: { name: 'cursor', in: 'envelope', required: false, minted: false, schema: { type: 'string', pattern: '^[1-9][0-9]{0,9}$', description: HISTORY_CURSOR_DESCRIPTION } },
});

function operationOf(served: JsonObject, method: string, path: string, operation: JsonObject): ClientOperation {
    const operationId = String(operation.operationId);
    const parameters = ((served.components as JsonObject).parameters as JsonObject);
    const inputs: ClientInput[] = [];
    const add = (input: Omit<ClientInput, 'python'>) => {
        if (inputs.some((other) => other.name === input.name)) throw new GenerationRefused(`${operationId}: two inputs named ${input.name}`);
        inputs.push({ ...input, python: pythonName(input.name) });
    };
    for (const given of (Array.isArray(operation.parameters) ? operation.parameters : [])) {
        const parameter = isObject(given) && typeof given.$ref === 'string' && given.$ref.startsWith(PARAMETER_REF)
            ? member(parameters, given.$ref.slice(PARAMETER_REF.length)) : given;
        if (!isObject(parameter)) throw new GenerationRefused(`${operationId}: a parameter that does not resolve`);
        const name = String(parameter.name);
        const schema = parameterSchema(parameter);
        if (parameter.in === 'path') add({ name, in: 'path', required: true, minted: false, schema });
        else if (parameter.in === 'query') add({ name, in: 'query', required: parameter.required === true, minted: false, schema });
        else if (parameter.in === 'header' && (PROOF_HEADERS.has(name) || CLIENT_HEADERS.has(name))) continue;
        else if (parameter.in === 'header' && Object.hasOwn(EFFECT_HEADERS, name)) {
            const minted = name === 'Idempotency-Key';
            add({ name: EFFECT_HEADERS[name]!, in: 'header', header: name, required: minted ? false : parameter.required === true, minted, schema });
        } else throw new GenerationRefused(`${operationId}: a parameter the generator does not place: ${String(parameter.in)} ${name}`);
    }
    const responses: ClientResponse[] = Object.entries(isObject(operation.responses) ? operation.responses : {})
        .filter(([status]) => /^2\d\d$/.test(status))
        .map(([status, given]) => {
            // An answer given by a $ref (components.responses) is read as the one it names, the mark there or on its media; a $ref
            // the generator does not read is refused, never an answer with no schema.
            const answer = isObject(given) && typeof given.$ref === 'string'
                ? (given.$ref.startsWith(RESPONSE_REF) ? member(((served.components as JsonObject).responses ?? {}) as JsonObject, given.$ref.slice(RESPONSE_REF.length)) : undefined)
                : given;
            if (!isObject(answer)) throw new GenerationRefused(`${operationId} ${status}: an answer given by a $ref the generator does not read: ${String((given as JsonObject).$ref ?? '')}`);
            const media = isObject(answer) && isObject(answer.content) ? answer.content : null;
            if (Object.values(media ?? {}).some((m) => isObject(m) && m['x-gb-reply'] !== undefined)) {
                throw new GenerationRefused(`${operationId} ${status}: an x-gb-reply on a media type, where the declaration marks the answer`);
            }
            const schema = media === null ? null : (media['application/json'] as JsonObject | undefined)?.schema ?? null;
            const reply = answer['x-gb-reply'] === undefined ? null : replyOf(served, `${operationId} ${status}`, answer['x-gb-reply']);
            // An encrypted answer's secrets are its plaintext's: what the client hands back once it opened it.
            const body = resolved(served, reply === null ? schema ?? undefined : reply.plaintext);
            const properties = isObject(body) && isObject(body.properties) ? body.properties : {};
            const secrets = Object.keys(properties).filter((name) => isObject(properties[name]) && (properties[name] as JsonObject)['x-gb-secret'] === true).sort();
            return { status, schema, secrets, ...(reply === null ? {} : { reply }) };
        });
    const replyKeys = [...new Set(responses.flatMap((response) => (response.reply === undefined ? [] : [replyPlace(response.reply)])))];
    if (replyKeys.length > 1) throw new GenerationRefused(`${operationId}: answers encrypted for ${replyKeys.length} reply keys`);
    const replyKey = replyKeys[0] ?? null;
    // A body's reply key is the request proof's to cover, the envelope's the envelope proof's.
    const covering = replyKey === 'envelope' ? 'envelope' : 'request';
    if (replyKey !== null && operation['x-gb-proof'] !== covering) throw new GenerationRefused(`${operationId}: a reply key no ${covering} proof covers`);
    let body: ClientOperation['body'] = null;
    let envelopeOp: string | null = null;
    let binding: ClientBinding | null = null;
    const content = requestContentOf(served, operationId, operation.requestBody);
    if (content !== null) {
        const media = Object.keys(content);
        if (media.length !== 1) throw new GenerationRefused(`${operationId}: a body of ${media.length} media types`);
        if (media[0] === 'application/jose') {
            body = 'sealed';
            // The payload's component names its envelope's op, in PascalCase: RecordSearchPayload is record_search's.
            const named = /^#\/components\/schemas\/((?:[A-Z][a-z]+)+)Payload$/.exec(String(operation['x-gb-sealed-payload']));
            const op = named === null ? null : named[1]!.replace(/(?<=[a-z])(?=[A-Z])/g, '_').toLowerCase();
            if (op === null || !(ENVELOPE_OPERATIONS as readonly string[]).includes(op)) {
                throw new GenerationRefused(`${operationId}: a sealed payload whose envelope's op the generator does not know: ${String(operation['x-gb-sealed-payload'])}`);
            }
            envelopeOp = op;
            // What the clients seal: an ingest, its envelope's ws and sp the path's projectId and spaceId; a read -- a search, an opened
            // tool --, its ws the path's projectId and its sp the first of the Spaces its payload names; and a conversation's operation, its
            // ws, sp and csp the path's projectId and spaceId, its conv the path's conversationId, each other member its header names an
            // input (CONVERSATION_INPUTS). A read's reply key, and a conversation's, minted into rpk.
            const conversation = Object.hasOwn(CONVERSATION_HEADERS, envelopeOp) ? CONVERSATION_HEADERS[envelopeOp as keyof typeof CONVERSATION_HEADERS] : null;
            // A conversation's options beside its header (a turn's gesture, pub; a history's page, lim and cur): inputs as its header's members are.
            const options = conversation === null ? null : CONVERSATION_OPTIONS[envelopeOp as keyof typeof CONVERSATION_OPTIONS];
            const names = new Set(inputs.filter((input) => input.in === 'path').map((input) => input.name));
            const search = envelopeOp !== 'ingest' && conversation === null;
            if (!names.has('projectId') || names.has('spaceId') === search || names.has('conversationId') !== (conversation !== null)) {
                throw new GenerationRefused(`${operationId}: a sealed ${envelopeOp} whose path does not name ${search ? 'its projectId alone'
                    : conversation !== null ? 'its projectId, spaceId and conversationId' : 'its projectId and spaceId'}, which its envelope's header is made of`);
            }
            const payload = resolved(served, { $ref: String(operation['x-gb-sealed-payload']) });
            if (!isObject(payload) || !isObject(payload.properties)) throw new GenerationRefused(`${operationId}: a sealed payload that does not resolve to an object`);
            const required = Array.isArray(payload.required) ? payload.required : [];
            if (search && (!required.includes('spaces') || (payload.properties.spaces as JsonObject | undefined)?.type !== 'array' || replyKey !== 'envelope')) {
                throw new GenerationRefused(`${operationId}: a sealed ${envelopeOp} whose payload does not require its Spaces, or whose answer is not encrypted for its envelope's reply key`);
            }
            if (conversation !== null && replyKey !== 'envelope') {
                throw new GenerationRefused(`${operationId}: a sealed ${envelopeOp} whose answer is not encrypted for its envelope's reply key`);
            }
            for (const [name, schema] of Object.entries(payload.properties)) {
                // The zeros beside a search's mark are no input: the client writes them as it seals, from the mark (packages/sdk, padded).
                if (name === 'pad') continue;
                const minted = name === 'memoryId';
                add({ name, in: 'payload', required: minted ? false : required.includes(name), minted, schema });
            }
            for (const member of [...(conversation ?? []), ...(options ?? [])]) {
                const input = CONVERSATION_INPUTS[member];
                if (input !== null) add(input);
            }
            if (search || conversation !== null) {
                add({ name: 'consent', in: 'envelope', required: false, minted: false, schema: SEARCH_CONSENT });
                add({ name: 'replyKey', in: 'reply', required: true, minted: true, schema: { $ref: REPLY_KEY_SCHEMA } });
            }
        } else if (media[0] === 'application/json') {
            body = 'json';
            const schema = resolved(served, (content['application/json'] as JsonObject).schema);
            if (!isObject(schema)) throw new GenerationRefused(`${operationId}: a JSON body that does not resolve`);
            binding = bindingOf(operation, schema);
            const computed = new Set(binding === null ? [] : binding.form === 'rotation' ? [binding.oldProof, binding.newProof] : [binding.proof]);
            const required = Array.isArray(schema.required) ? schema.required : [];
            for (const [name, member] of Object.entries(isObject(schema.properties) ? schema.properties : {})) {
                if (computed.has(name)) continue;
                if (binding !== null && name === binding.key) add({ name, in: 'key', required: true, minted: false, schema: member });
                else if (name === replyKey) {
                    if (!isObject(member) || member.$ref !== REPLY_KEY_SCHEMA || !required.includes(name)) throw new GenerationRefused(`${operationId}: a reply key the body does not require as a ReplyKey`);
                    add({ name, in: 'reply', required: true, minted: true, schema: member });
                } else add({ name, in: 'body', required: required.includes(name), minted: false, schema: member });
            }
        } else throw new GenerationRefused(`${operationId}: a body of ${media[0]}`);
    }
    if (replyKey !== null && !inputs.some((input) => input.in === 'reply')) throw new GenerationRefused(`${operationId}: an answer encrypted for a reply key its JSON body does not carry`);
    const security = Array.isArray(operation.security) ? operation.security : [];
    const credentials = security.flatMap((requirement) => (isObject(requirement) ? Object.keys(requirement) : []))
        .filter((scheme): scheme is 'session' | 'apiKey' => scheme === 'session' || scheme === 'apiKey');
    const declaredErrors = Array.isArray(operation['x-gb-errors']) ? operation['x-gb-errors'].map(String) : [];
    const fieldsOf = String(operation['x-gb-fields-of'] ?? '');
    if (Array.isArray(operation['x-gb-fields']) && !fieldsOf.startsWith(SCHEMA_REF)) throw new GenerationRefused(`${operationId}: fields of no component`);
    const nextStep = operation['x-gb-next-step'];
    if (!saysSomething(nextStep)) throw new GenerationRefused(`${operationId}: no next step, which every door's help says (x-gb-next-step)`);
    const fields = Array.isArray(operation['x-gb-fields'])
        ? { names: operation['x-gb-fields'].map(String), always: (Array.isArray(operation['x-gb-fields-always']) ? operation['x-gb-fields-always'] : []).map(String), of: fieldsOf.slice(SCHEMA_REF.length) }
        : null;
    return {
        operationId, method: method.toUpperCase() as ClientOperation['method'], path, summary: String(operation.summary ?? ''), inputs, body, envelopeOp, keyBinding: binding, credentials,
        nextStep,
        sessionUse: (operation['x-gb-session-use'] as ClientOperation['sessionUse'] | undefined) ?? null,
        proof: operation['x-gb-proof'] as ClientOperation['proof'],
        idempotency: operation['x-gb-idempotency'] as ClientOperation['idempotency'],
        safe: method === 'get' || operation['x-gb-safe'] === true,
        repeatable: operation['x-gb-repeatable'] === true,
        fields, responses,
        errors: [...new Set([...declaredErrors, ...BOUNDARY_CODES])].sort(),
        cli: typeof operation['x-gb-cli'] === 'string' ? operation['x-gb-cli'] : null,
        mcp: typeof operation['x-gb-mcp'] === 'string' ? operation['x-gb-mcp'] : null,
        bodyMost: typeof operation['x-gb-body-most'] === 'number' ? operation['x-gb-body-most'] : null,
    };
}

/** The words of a schema that say something to a reader and hold no value to anything: no schema an answer is read by keeps them. */
const SAID: ReadonlySet<string> = new Set(['description', 'title', 'default', 'format', 'x-gb-secret', 'x-gb-outcome-by-state']);

/** A schema with nothing said in it (SAID): a member of an object named by one of those words is a member, and stays. */
function unsaid(schema: Json): Json {
    if (Array.isArray(schema)) return schema.map(unsaid);
    if (!isObject(schema)) return schema;
    return Object.fromEntries(Object.entries(schema).filter(([word]) => !SAID.has(word)).map(([word, value]) => [word,
        word === 'properties' && isObject(value) ? Object.fromEntries(Object.entries(value).map(([name, of]) => [name, unsaid(of)])) : unsaid(value)]));
}

/**
 * The schemas both SDKs read an answer and a refusal by: each component an answer or the problem reaches, opened (opened.ts), so that what
 * a later release adds is taken. One table, made once here, so that the two SDKs read every answer alike. An answer whose own schema is no
 * component and is closed is refused: its opened form would stand in no table.
 */
function readsOf(schemas: JsonObject, answers: ReadonlyArray<readonly [string, Json | null]>): Readonly<Record<string, Json>> {
    const how = { resolve: resolverOf({ components: { schemas } } as unknown as JsonSchemaJson), wider: WIDER_FORMS };
    const open = (schema: Json): Json => unsaid(opened(schema as JsonSchemaJson, how) as Json);
    const reads: Record<string, Json> = {};
    const reached = [...answers.map(([, schema]) => schema), { $ref: `${SCHEMA_REF}Problem` } as Json];
    for (let node = reached.pop(); node !== undefined; node = reached.pop()) {
        if (Array.isArray(node)) reached.push(...node);
        if (!isObject(node)) continue;
        const name = typeof node.$ref === 'string' && node.$ref.startsWith(SCHEMA_REF) ? node.$ref.slice(SCHEMA_REF.length) : null;
        if (name === null) reached.push(...Object.values(node));
        else if (!Object.hasOwn(reads, name)) {
            reads[name] = open(member(schemas, name)!);
            reached.push(reads[name]!);
        }
    }
    const closed = answers.find(([, schema]) => isObject(schema ?? undefined) && !('$ref' in (schema as JsonObject)) && sortedJson(open(schema!)) !== sortedJson(unsaid(schema!)));
    if (closed !== undefined) throw new GenerationRefused(`${closed[0]}: an answer of a closed schema of its own, which no table opens: name it a component`);
    return Object.fromEntries(Object.keys(reads).sort().map((name) => [name, reads[name]!]));
}

/** The clients' table, read off the sources. */
export type ClientTable = {
    /** The release the served document names (`info.version`), which each client says it is. */
    readonly release: string;
    readonly operations: readonly ClientOperation[];
    readonly schemas: Readonly<Record<string, Json>>;
    /** The schemas an answer and a refusal are read by, opened (readsOf). */
    readonly reads: Readonly<Record<string, Json>>;
    readonly problems: Readonly<Record<string, ProblemEntry>>;
    readonly clientProblems: Readonly<Record<string, ClientProblemEntry>>;
    /** The SDKs' own causes whose code's step reads what their refusal does not carry: each one's step. */
    readonly clientSteps: Readonly<Record<string, string>>;
    /** The forms of each payload the SDKs seal, by place. */
    readonly payloadForms: Readonly<Record<string, Readonly<Record<string, string>>>>;
    readonly placeCodes: Readonly<Record<string, string>>;
    readonly cli: readonly CliCommandView[];
    readonly localCommands: readonly LocalCommandView[];
    readonly mcpProtocolVersion: string;
    /** How long the local server keeps the key and the memory id it mints for a call's arguments: its view's server's word. */
    readonly mcpKeepsSeconds: number;
    readonly mcpTools: readonly McpToolView[];
};

export function clientTable(sources: GeneratorSources): ClientTable {
    const { served } = sources;
    if (served['x-gb-plane'] !== 'core') throw new GenerationRefused('the served document is not the core\'s');
    const operations: ClientOperation[] = [];
    for (const [path, item] of Object.entries(served.paths as JsonObject)) {
        for (const [method, operation] of Object.entries(item as JsonObject)) {
            if (!isObject(operation) || !forTheSdks(operation)) continue;
            operations.push(operationOf(served, method, path, operation));
        }
    }
    operations.sort((a, b) => (a.operationId < b.operationId ? -1 : 1));
    const servedIds = new Set(operations.map((o) => o.operationId));
    const commands = (sources.cli.commands as readonly JsonObject[]).filter((command) => servedIds.has(String(command.operationId)));
    const cli: CliCommandView[] = commands.map((command) => ({
        command: String(command.command), operationId: String(command.operationId),
        session: (command.session as CliCommandView['session'] | undefined) ?? null,
        outputs: (command.outputs as readonly JsonObject[]).map((output) => {
            const kind = output.kind as CliOutput['kind'];
            return {
                status: String(output.status), kind,
                ...(output.omit === undefined ? {} : { omit: (output.omit as readonly string[]) }),
                ...(output.store === undefined ? {} : { store: output.store as NonNullable<CliOutput['store']> }),
                ...(output.stdout === undefined ? {} : { stdout: output.stdout }),
                ...(output.reply === undefined ? {} : { reply: output.reply as NonNullable<CliOutput['reply']> }),
            };
        }),
    }));
    const localCommands: LocalCommandView[] = (sources.cli.localCommands as readonly JsonObject[]).map((command) => ({
        command: String(command.command), usage: String(command.usage ?? ''), description: String(command.description ?? ''), nextStep: String(command.nextStep ?? ''),
        calls: typeof command.calls === 'string' ? command.calls : null,
        use: typeof command.use === 'string' ? command.use : null,
        stores: isObject(command.store) && Array.isArray(command.store.kinds) ? command.store.kinds.map(String) : [],
    }));
    const mcpTools: McpToolView[] = [];
    for (const tool of sources.mcp.tools as readonly JsonObject[]) {
        if (tool.server !== 'local') continue;
        const ids = (tool.operations as readonly JsonObject[]).map((o) => String(o.operationId));
        if (!ids.every((id) => servedIds.has(id))) continue;
        if (ids.length !== 1) throw new GenerationRefused(`the local tool ${String(tool.name)} maps ${ids.length} operations, which no tool of a built unit does yet`);
        const keyOperation = Object.hasOwn(sources.keyOperations, ids[0]!) ? sources.keyOperations[ids[0]!]! : undefined;
        if (keyOperation === undefined) throw new GenerationRefused(`the local tool ${String(tool.name)} calls ${ids[0]!}, which no key may call: a list of a key's tools could not say whether it holds it`);
        mcpTools.push({
            name: String(tool.name), description: String(tool.description), operationId: ids[0]!, keyOperation, annotations: tool.annotations ?? {},
            inputSchema: tool.inputSchema ?? {}, outputSchema: tool.outputSchema ?? {},
        });
    }
    mcpTools.sort((a, b) => (a.name < b.name ? -1 : 1));
    const schemas = (served.components as JsonObject).schemas as JsonObject;
    // Every schema a client reads -- an input's, an answer's, a plaintext's, a problem's -- read whole within the validator's levels, so that
    // no answer, however deep, makes it refuse a schema: one past them, or one that reaches itself, is no table the clients read.
    const resolve = resolverOf(served as JsonSchemaJson);
    const read = [...operations.flatMap((o) => [...o.inputs.map((input) => [o.operationId, input.schema] as const),
        ...o.responses.map((response) => [o.operationId, response.reply?.plaintext ?? response.schema] as const)]), ['Problem', schemas.Problem] as const];
    const past = read.find(([, schema]) => !readWhole(schema, resolve));
    if (past !== undefined) throw new GenerationRefused(`${past[0]}: a schema its clients read past ${VALIDATE_DEPTH} levels, or that reaches itself`);
    const reads = readsOf(schemas, operations.flatMap((o) => o.responses.map((response) => [o.operationId, response.reply?.plaintext ?? response.schema] as const)));
    const problems = Object.fromEntries(Object.keys(sources.problems).sort().map((code) => [code, sources.problems[code]!]));
    const clientProblems = Object.fromEntries(Object.keys(sources.clientProblems).sort().map((code) => [code, sources.clientProblems[code]!]));
    const shared = Object.keys(clientProblems).filter((code) => Object.hasOwn(problems, code));
    if (shared.length > 0) throw new GenerationRefused(`a client's own code that travels on the wire too: ${shared.join(', ')}`);
    const keeps = (((sources.mcp.servers as JsonObject).local as JsonObject).minting as JsonObject | undefined)?.keepsSeconds;
    if (typeof keeps !== 'number' || !Number.isSafeInteger(keeps) || keeps <= 0) throw new GenerationRefused('the local MCP server keeps no minted call for a time its view says');
    const clientSteps = Object.fromEntries(Object.keys(sources.clientSteps).sort().map((cause) => [cause, sources.clientSteps[cause]!]));
    const release = String((served.info as JsonObject).version);
    // The payloads the SDKs seal, and no other: the edge's own no SDK sends.
    const sealed = new Set(operations.map((operation) => operation.envelopeOp));
    const payloadForms = Object.fromEntries(Object.entries(sources.payloadForms).filter(([of]) => sealed.has(of)).sort(([a], [b]) => (a < b ? -1 : 1)));
    return { release, operations, schemas, reads, problems, clientProblems, clientSteps, payloadForms, placeCodes: sources.placeCodes, cli, localCommands, mcpProtocolVersion: String((sources.mcp.protocolVersion as readonly Json[])[0]), mcpKeepsSeconds: keeps, mcpTools };
}

// ------------------------------------------------------------------------------------------------------------------------------
// The renderings. Data as JSON with its members sorted (the emissions' canonical order), one level a line for a reader of a diff.

function sortedJson(value: Json, indent = ''): string {
    if (Array.isArray(value)) {
        if (value.length === 0) return '[]';
        const inner = `${indent} `;
        return `[\n${value.map((item) => `${inner}${sortedJson(item, inner)}`).join(',\n')}\n${indent}]`;
    }
    if (isObject(value)) {
        const keys = Object.keys(value).sort();
        if (keys.length === 0) return '{}';
        const inner = `${indent} `;
        return `{\n${keys.map((key) => `${inner}${JSON.stringify(key)}: ${sortedJson(value[key]!, inner)}`).join(',\n')}\n${indent}}`;
    }
    return JSON.stringify(value);
}

/**
 * A table the SDK holds, as the text of its JSON sortedJson writes, parsed once at its load: one string to the type checker, where an object
 * literal of the same data is a type of each of its objects, every one held at once by every program that reads the SDK.
 */
function parsedTable(value: Json): string {
    return `JSON.parse(\`${sortedJson(value).replace(/\\/gu, '\\\\').replace(/`/gu, '\\`').replace(/\$\{/gu, '\\${')}\`)`;
}

function pythonLiteral(value: Json, indent = ''): string {
    if (value === null) return 'None';
    if (value === true) return 'True';
    if (value === false) return 'False';
    if (Array.isArray(value)) {
        if (value.length === 0) return '[]';
        const inner = `${indent}    `;
        return `[\n${value.map((item) => `${inner}${pythonLiteral(item, inner)}`).join(',\n')},\n${indent}]`;
    }
    if (isObject(value)) {
        const keys = Object.keys(value).sort();
        if (keys.length === 0) return '{}';
        const inner = `${indent}    `;
        return `{\n${keys.map((key) => `${inner}${JSON.stringify(key)}: ${pythonLiteral(value[key]!, inner)}`).join(',\n')},\n${indent}}`;
    }
    return JSON.stringify(value);
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const tsKey = (name: string) => (IDENTIFIER.test(name) ? name : JSON.stringify(name));
const literal = (value: Json) => (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null ? JSON.stringify(value) : 'unknown');

/** A tuple's places, by their position: the one tuple a table writes holds each place, minItems and maxItems their count, none past them. */
function tuplePlaces(schema: JsonObject): readonly Json[] {
    const places = schema.prefixItems as readonly Json[];
    const fixed = schema.minItems === places.length && schema.maxItems === places.length && (!Object.hasOwn(schema, 'items') || schema.items === false);
    if (!fixed) throw new GenerationRefused(`a tuple of ${places.length} places, ${String(schema.minItems)} to ${String(schema.maxItems)} items: not each place and none past them`);
    return places;
}

/** A schema's TypeScript type, its components by their names and a secret as the Secret the SDK hands back. */
function typescriptType(schema: Json | undefined, indent: string): string {
    // A member no value may hold is one the answer never names.
    if (schema === false) return 'never';
    if (schema === undefined || schema === true || (isObject(schema) && Object.keys(schema).length === 0)) return 'unknown';
    if (!isObject(schema)) return 'unknown';
    if (typeof schema.$ref === 'string') {
        if (schema.$ref.startsWith(SCHEMA_REF)) return schema.$ref.slice(SCHEMA_REF.length);
        return 'unknown';
    }
    const union = (members: readonly string[]) => (members.length === 1 ? members[0]! : members.map((m) => (m.includes(' ') && !m.startsWith('{') ? `(${m})` : m)).join(' | '));
    for (const key of ['oneOf', 'anyOf'] as const) {
        const branches = schema[key];
        if (Array.isArray(branches)) return union(branches.map((branch) => typescriptType(branch, indent)));
    }
    if (Array.isArray(schema.allOf)) return schema.allOf.map((branch) => typescriptType(branch, indent)).join(' & ');
    const secret = schema['x-gb-secret'] === true;
    if (Object.hasOwn(schema, 'const')) return literal(schema.const!);
    if (Array.isArray(schema.enum)) return union(schema.enum.map(literal));
    const types = Array.isArray(schema.type) ? schema.type.map(String) : typeof schema.type === 'string' ? [schema.type] : [];
    if (types.length === 0) return 'unknown';
    return union(types.map((type) => {
        switch (type) {
            case 'string': return secret ? 'Secret' : 'string';
            case 'integer':
            case 'number': return 'number';
            case 'boolean': return 'boolean';
            case 'null': return 'null';
            case 'array': {
                if (Array.isArray(schema.prefixItems)) return `readonly [${tuplePlaces(schema).map((place) => typescriptType(place, indent)).join(', ')}]`;
                const item = typescriptType(schema.items, indent);
                return `readonly ${/[ |&]/.test(item) ? `(${item})` : item}[]`;
            }
            case 'object': {
                const properties = isObject(schema.properties) ? schema.properties : {};
                const required = Array.isArray(schema.required) ? schema.required : [];
                const inner = `${indent}    `;
                const lines = Object.keys(properties).sort().map((name) => `${inner}readonly ${tsKey(name)}${required.includes(name) ? '' : '?'}: ${typescriptType(properties[name], inner)};`);
                if (schema.additionalProperties !== false) lines.push(`${inner}readonly [member: string]: unknown;`);
                return lines.length === 0 ? '{}' : `{\n${lines.join('\n')}\n${indent}}`;
            }
            default: throw new GenerationRefused(`a schema of type ${type}`);
        }
    }));
}

/** An operation's input, as the caller of the TypeScript SDK writes it. */
function typescriptInput(operation: ClientOperation): string {
    // The reply key is the client's to mint, never the caller's to give.
    const lines = operation.inputs.filter((input) => input.in !== 'reply').map((input) => {
        const type = input.in === 'key' ? 'KeyHeld' : typescriptType(input.schema, '    ');
        return `    readonly ${tsKey(input.name)}${input.required ? '' : '?'}: ${type};`;
    });
    return lines.length === 0 ? '{}' : `{\n${lines.join('\n')}\n}`;
}

function typescriptOutput(operation: ClientOperation): string {
    // An encrypted answer is its plaintext, once the client opened it.
    const members = operation.responses.map((response) => (response.reply !== undefined ? typescriptType(response.reply.plaintext, '')
        : response.schema === null ? 'null' : typescriptType(response.schema, '')));
    return [...new Set(members)].join(' | ') || 'null';
}

/**
 * The help of an operation's method in both SDKs: its summary, its operation and its route, and its next step -- the TypeScript method's
 * doc comment, the Python method's help(). A text of more than one line, or one that would end a comment, is refused.
 */
export function methodHelp(operation: ClientOperation): string {
    const texts = [operation.summary, operation.nextStep];
    if (texts.some((text) => /[\r\n\u2028\u2029]|\*\//u.test(text))) throw new GenerationRefused(`${operation.operationId}: a summary or a next step no doc comment holds`);
    return `${operation.summary} (${operation.operationId}: ${operation.method} ${operation.path})\n\nNext step: ${operation.nextStep}`;
}

/** The TypeScript table: packages/sdk/src/generated.ts. */
export function typescriptOf(table: ClientTable): string {
    const ids = table.operations.map((o) => o.operationId);
    const out: string[] = [];
    out.push('// GENERATED by ./tools/emit-clients (tools/clients/generate.ts) from packages/surface/emitted/openapi-served.json and the problem table: the');
    out.push('// operations the core serves, as an SDK of the core calls them, their schemas and the codes of their refusals. Do not edit:');
    out.push('// tools/clients/generated.test.ts refuses a table that is not the generator\'s output.');
    out.push('');
    out.push("import type { KeyHeld } from '../../client/src/index.ts';");
    out.push("import type { Secret } from './secret.ts';");
    out.push("import type { ClientOperation, ClientProblemEntry, ProblemEntry, TableJson } from './table.ts';");
    out.push('');
    out.push('/** The release this SDK, the CLI and the local MCP server are of, which each request says and the server\'s document names as its own. */');
    out.push(`export const RELEASE = ${JSON.stringify(table.release)};`);
    out.push('');
    out.push('/** The operations the core serves, by their operationId. */');
    out.push(`export type OperationId =\n${ids.map((id) => `    | ${JSON.stringify(id)}`).join('\n')};`);
    out.push('');
    out.push('/** Each operation, as the clients call it. */');
    out.push(`export const OPERATIONS: Readonly<Record<OperationId, ClientOperation>> = ${parsedTable(Object.fromEntries(table.operations.map((o) => [o.operationId, o as unknown as Json])))};`);
    out.push('');
    out.push('/** The schemas the operations reach, as the served document declares them: what the SDK holds a request to. */');
    out.push(`export const SCHEMAS: Readonly<Record<string, TableJson>> = ${parsedTable(table.schemas as Json)};`);
    out.push('');
    out.push('/** The schemas the SDK reads an answer and a refusal by, by the same names: opened, so that what a later release adds is taken. */');
    out.push(`export const READ_SCHEMAS: Readonly<Record<string, TableJson>> = ${parsedTable(table.reads as Json)};`);
    out.push('');
    out.push('/** The codes of the problem table, each of which travels on the wire. */');
    out.push(`export type ProblemCode =\n${Object.keys(table.problems).map((code) => `    | ${JSON.stringify(code)}`).join('\n')};`);
    out.push('');
    out.push('/** The problem table: each code\'s status, action, whether a retry may answer, and its next step. */');
    out.push(`export const PROBLEMS: Readonly<Record<string, ProblemEntry>> = ${parsedTable(table.problems as unknown as Json)};`);
    out.push('');
    out.push('/** The codes a client alone makes, never on the wire. */');
    out.push(`export type ClientProblemCode =\n${Object.keys(table.clientProblems).map((code) => `    | ${JSON.stringify(code)}`).join('\n')};`);
    out.push('');
    out.push('/** The clients\' own codes: each one\'s next step. */');
    out.push(`export const CLIENT_PROBLEMS: Readonly<Record<string, ClientProblemEntry>> = ${sortedJson(table.clientProblems as unknown as Json)};`);
    out.push('');
    out.push('/** The SDKs\' own causes whose code\'s step reads what their refusal does not carry, an issue. */');
    out.push(`export type ClientCause =\n${Object.keys(table.clientSteps).map((cause) => `    | ${JSON.stringify(cause)}`).join('\n')};`);
    out.push('');
    out.push('/** Each of those causes\' next step, which the SDK gives its refusal of it. */');
    out.push(`export const CLIENT_STEPS: Readonly<Record<ClientCause, string>> = ${sortedJson(table.clientSteps as unknown as Json)};`);
    out.push('');
    for (const name of Object.keys(table.schemas).sort()) {
        out.push(`export type ${name} = ${typescriptType(table.schemas[name], '')};`);
    }
    out.push('');
    for (const operation of table.operations.filter((o) => o.fields !== null)) {
        const { of, names, always } = operation.fields!;
        if (!IDENTIFIER.test(of) || table.schemas[of] === undefined) throw new GenerationRefused(`${operation.operationId}: fields of ${of}, which is no component`);
        out.push(`/** The members the fields select of ${of}. */`);
        out.push(`export type ${of}Field = ${names.map((n) => JSON.stringify(n)).join(' | ')};`);
        out.push(`/** A ${of} with the members \`F\` and those always there. */`);
        out.push(`export type ${of}Of<F extends ${of}Field> = Pick<${of}, ${['F', ...always.map((n) => JSON.stringify(n))].join(' | ')}>;`);
    }
    out.push('');
    out.push('/** Each operation\'s input: its parameters, effect headers and body members by their names, the keys a body binds as keys held. */');
    out.push(`export type Inputs = {\n${table.operations.map((o) => `    readonly ${o.operationId}: ${typescriptInput(o).replaceAll('\n', '\n    ')};`).join('\n')}\n};`);
    out.push('');
    out.push('/** Each operation\'s answer: its success bodies, null for one with none, a secret member a Secret. */');
    out.push(`export type Outputs = {\n${table.operations.map((o) => `    readonly ${o.operationId}: ${typescriptOutput(o).replaceAll('\n', '\n    ')};`).join('\n')}\n};`);
    out.push('');
    out.push('/** The client\'s methods, one an operation, `Options` the call\'s own: each with its help, what an editor shows of it (methodHelp). */');
    out.push('export interface OperationMethodsOf<Options> {');
    for (const operation of table.operations) {
        out.push('    /**', ...methodHelp(operation).split('\n').map((line) => (line === '' ? '     *' : `     * ${line}`)), '     */');
        const id = JSON.stringify(operation.operationId);
        out.push(`    readonly ${tsKey(operation.operationId)}: (input: Inputs[${id}], options?: Options) => Promise<Outputs[${id}]>;`);
    }
    out.push('}');
    return `${out.join('\n')}\n`;
}

/** The tables of the CLI and of the local MCP server: packages/sdk/src/generatedCommands.ts. */
export function commandsOf(table: ClientTable): string {
    const out: string[] = [];
    out.push('// GENERATED by ./tools/emit-clients (tools/clients/generate.ts) from packages/surface/emitted/cli.json and mcp.json and what each call asks of a');
    out.push('// key (packages/kernel-authorization, KEY_OPERATION_OF): the CLI\'s commands and the local MCP\'s tools over the operations the core serves. Do');
    out.push('// not edit: tools/clients/generated.test.ts refuses a table that is not the generator\'s output.');
    out.push('');
    out.push("import type { CliCommandView, LocalCommandView, McpToolView } from './commandTable.ts';");
    out.push('');
    out.push('/** The CLI\'s commands over the operations the core serves, as its view declares them. */');
    out.push(`export const CLI_COMMANDS: readonly CliCommandView[] = ${parsedTable(table.cli as unknown as Json)};`);
    out.push('');
    out.push('/** The CLI\'s own commands, a closed set. */');
    out.push(`export const LOCAL_COMMANDS: readonly LocalCommandView[] = ${parsedTable(table.localCommands as unknown as Json)};`);
    out.push('');
    out.push('/** The newest revision of MCP the local server speaks, how long it keeps a call\'s minted ids, and its tools over the operations the core serves. */');
    out.push(`export const MCP_PROTOCOL_VERSION = ${JSON.stringify(table.mcpProtocolVersion)};`);
    out.push(`export const MCP_KEEPS_SECONDS = ${table.mcpKeepsSeconds};`);
    out.push(`export const MCP_TOOLS: readonly McpToolView[] = ${parsedTable(table.mcpTools as unknown as Json)};`);
    return `${out.join('\n')}\n`;
}

/** A schema's Python annotation, its components by their names and a secret as the Secret the SDK hands back. */
function pythonType(schema: Json | undefined): string {
    if (schema === undefined || schema === true || !isObject(schema) || Object.keys(schema).length === 0) return 'Any';
    if (typeof schema.$ref === 'string') return schema.$ref.startsWith(SCHEMA_REF) ? JSON.stringify(schema.$ref.slice(SCHEMA_REF.length)) : 'Any';
    const union = (members: readonly string[]) => (members.length === 1 ? members[0]! : `Union[${members.join(', ')}]`);
    for (const key of ['oneOf', 'anyOf'] as const) {
        const branches = schema[key];
        if (Array.isArray(branches)) return union(branches.map((branch) => pythonType(branch)));
    }
    if (Array.isArray(schema.allOf)) return 'Any';
    const secret = schema['x-gb-secret'] === true;
    const pyLiteral = (value: Json) => (value === null ? 'None' : value === true ? 'True' : value === false ? 'False' : JSON.stringify(value));
    if (Object.hasOwn(schema, 'const')) return `Literal[${pyLiteral(schema.const!)}]`;
    if (Array.isArray(schema.enum)) {
        const values = schema.enum.filter((value) => value !== null);
        const literalType = `Literal[${values.map(pyLiteral).join(', ')}]`;
        return schema.enum.includes(null) ? `Optional[${literalType}]` : literalType;
    }
    const types = Array.isArray(schema.type) ? schema.type.map(String) : typeof schema.type === 'string' ? [schema.type] : [];
    const mapped = types.map((type) => {
        switch (type) {
            case 'string': return secret ? '"Secret"' : 'str';
            case 'integer': return 'int';
            case 'number': return 'float';
            case 'boolean': return 'bool';
            case 'null': return 'None';
            case 'array': return Array.isArray(schema.prefixItems) ? `tuple[${tuplePlaces(schema).map(pythonType).join(', ')}]` : `list[${pythonType(schema.items)}]`;
            case 'object': return 'dict[str, Any]';
            default: throw new GenerationRefused(`a schema of type ${type}`);
        }
    });
    if (mapped.length === 0) return 'Any';
    const nonNull = mapped.filter((m) => m !== 'None');
    if (nonNull.length < mapped.length) return `Optional[${union(nonNull)}]`;
    return union(mapped);
}

/** Python's keywords, which no attribute is named: a schema holding one as a member is written in TypedDict's functional form. */
const PYTHON_KEYWORDS: ReadonlySet<string> = new Set(['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
    'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try',
    'while', 'with', 'yield']);

/** The Python table: packages/anchor/python/genesysbrain/generated.py. */
export function pythonOf(table: ClientTable): string {
    const out: string[] = [];
    out.push('# GENERATED by ./tools/emit-clients (tools/clients/generate.ts) from packages/surface/emitted/openapi-served.json and the problem');
    out.push('# table: the operations the core serves, as an SDK of the core calls them, and their schemas. Do not edit:');
    out.push("# tools/clients/generated.test.ts refuses a table that is not the generator's output.");
    out.push('');
    out.push('from typing import TYPE_CHECKING, Any, Literal, Optional, Required, TypedDict, Union');
    out.push('');
    out.push('if TYPE_CHECKING:');
    out.push('    from .secret import Secret');
    out.push('');
    out.push("# The release this SDK is of, which each request says and the server's document names as its own.");
    out.push(`RELEASE = ${JSON.stringify(table.release)}`);
    out.push('');
    out.push('# Each operation, as the clients call it, by its operationId.');
    out.push(`OPERATIONS: dict[str, Any] = ${pythonLiteral(Object.fromEntries(table.operations.map((o) => [o.operationId, o as unknown as Json])))}`);
    out.push('');
    out.push('# The schemas the operations reach, as the served document declares them: what the SDK holds a request to.');
    out.push(`SCHEMAS: dict[str, Any] = ${pythonLiteral(table.schemas as Json)}`);
    out.push('');
    out.push('# The schemas the SDK reads an answer and a refusal by, by the same names: opened, so that what a later release adds is taken.');
    out.push(`READ_SCHEMAS: dict[str, Any] = ${pythonLiteral(table.reads as Json)}`);
    out.push('');
    out.push("# The problem table: each code's status, action, whether a retry may answer, and its next step.");
    out.push(`PROBLEMS: dict[str, Any] = ${pythonLiteral(table.problems as unknown as Json)}`);
    out.push('');
    out.push("# The clients' own codes, never on the wire: each one's next step.");
    out.push(`CLIENT_PROBLEMS: dict[str, Any] = ${pythonLiteral(table.clientProblems as unknown as Json)}`);
    out.push('');
    out.push("# The SDKs' own causes whose code's step reads what their refusal does not carry, an issue: each one's next step.");
    out.push(`CLIENT_STEPS: dict[str, str] = ${pythonLiteral(table.clientSteps as unknown as Json)}`);
    out.push('');
    out.push("# The forms of each sealed payload by place, what a refusal of a member off its own says (packages/surface/src/payloadForms.ts): a JSON Pointer of");
    out.push("# the names declared, * any place of a list, {} any member whose name is the caller's. The TypeScript SDK reads the module itself.");
    out.push(`PAYLOAD_FORMS: dict[str, dict[str, str]] = ${pythonLiteral(table.payloadForms as unknown as Json)}`);
    out.push('# The places a refusal of a member has a code of its own for; of any other it is payload_invalid.');
    out.push(`PLACE_CODES: dict[str, str] = ${pythonLiteral(table.placeCodes as unknown as Json)}`);
    out.push('');
    const aliases: string[] = [];
    for (const name of Object.keys(table.schemas).sort()) {
        const schema = table.schemas[name];
        if (isObject(schema) && schema.type === 'object' && isObject(schema.properties)) {
            const properties = schema.properties;
            const required = Array.isArray(schema.required) ? schema.required : [];
            const names = Object.keys(properties).sort();
            if (names.some((n) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(n))) throw new GenerationRefused(`${name}: a member Python cannot name`);
            const typed = (member: string) => { const type = pythonType(properties[member]); return required.includes(member) ? `Required[${type}]` : type; };
            out.push('');
            if (names.some((member) => PYTHON_KEYWORDS.has(member))) {
                out.push(`${name} = TypedDict(${JSON.stringify(name)}, {`);
                for (const member of names) out.push(`    ${JSON.stringify(member)}: ${typed(member)},`);
                out.push('}, total=False)');
                continue;
            }
            out.push(`class ${name}(TypedDict, total=False):`);
            for (const member of names) out.push(`    ${member}: ${typed(member)}`);
            if (names.length === 0) out.push('    pass');
        } else {
            aliases.push(`${name} = ${pythonType(schema)}`);
        }
    }
    out.push('');
    out.push('');
    out.push(...aliases);
    return `${out.join('\n')}\n`;
}

/** Every file the generator writes, by the path it is committed at: the tables whole, and of the Python project its version alone. */
export function generated(sources: GeneratorSources = readSources()): Map<string, string> {
    const table = clientTable(sources);
    const project = Object.entries(PYTHON_PROJECT).map(([file, version]) => {
        const text = readFileSync(join(REPO, file), 'utf8');
        if (!version.test(text)) throw new GenerationRefused(`${file}: no version of the Python project where one is written`);
        return [file, text.replace(version, pep440(table.release))] as const;
    });
    return new Map([[GENERATED.typescript, typescriptOf(table)], [GENERATED.commands, commandsOf(table)], [GENERATED.python, pythonOf(table)], ...project]);
}

if (invokedAsScript(import.meta.filename)) {
    for (const [file, text] of generated()) {
        writeFileSync(join(REPO, file), text, 'utf8');
        process.stdout.write(`emit-clients: wrote ${file} (${Buffer.byteLength(text, 'utf8')} bytes)\n`);
    }
}
