// The emitter: from the declaration's JSON form (describe.ts), its emissions (EMISSIONS) -- each plane's document, the core's
// and the edge's as served on the units built (served.ts), the CLI's view and MCP's -- each in canonical JSON, keys by their code
// points, indent 1, UTF-8 unescaped, one trailing newline, so that ./tools/check-surface compares them byte for byte, as
// ./tools/check-ddl compares the DDL with the schema. The emitter decides nothing: what an emission says, the declaration says.
// Each document holds the components its operations reach and no other, so no security scheme of one plane reaches another's;
// a response with an encrypted reply (x-gb-reply) has its views on the plaintext, which the CLI and the local MCP server read once
// they have opened it with the private key they hold in memory. What each emission must hold, the gate says (tools/surface/views.ts).

import type { DeclarationDocument, Json } from './describe.ts';
import { resolverOf } from './jsonSchema.ts';
import { opened } from './opened.ts';
import { projectDocument } from './served.ts';
import { WIDER_FORMS } from './widerForms.ts';

type JsonObject = { [key: string]: Json };

/** The documents of the planes and the views, by file name. */
export const EMISSIONS = ['openapi-core.json', 'openapi-edge.json', 'openapi-internal.json', 'openapi-served.json', 'openapi-edge-served.json', 'cli.json', 'mcp.json'] as const;
export type EmissionName = typeof EMISSIONS[number];

/** Where the emissions are committed, from the repository's root. */
export const EMISSIONS_DIRECTORY = 'packages/surface/emitted';

/** The declaration's module, as the documents name their source. */
const SOURCE = 'packages/surface/src/declaration.ts';

const POINTER_KEYS = new Set(['x-gb-sealed-payload', 'x-gb-fields-of']);

/**
 * What a declared operation says that its document does not: the method and the path, which the document's own structure says, and the
 * unit that builds it, which the gate and the projection read off the declaration and no caller of the API has a use for.
 */
const DECLARATIONS_OWN: ReadonlySet<string> = new Set(['method', 'path', 'x-gb-unit']);

function isObject(value: unknown): value is JsonObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Two strings in the order of their code points, as Python compares two str: the order its json.dumps(sort_keys=True)
 * writes an object's keys in. JavaScript's own sort compares UTF-16 code units, which put a character beyond the BMP
 * before one of U+E000 to U+FFFF.
 */
function byCodePoint(a: string, b: string): number {
    const left = a[Symbol.iterator]();
    const right = b[Symbol.iterator]();
    for (;;) {
        const x = left.next();
        const y = right.next();
        if (x.done === true || y.done === true) return x.done === true ? (y.done === true ? 0 : -1) : 1;
        const difference = (x.value.codePointAt(0) as number) - (y.value.codePointAt(0) as number);
        if (difference !== 0) return difference;
    }
}

/** `value` as the canonical JSON writes it at `indent`: an object's keys by their code points, one space a level. */
function written(value: Json, indent: string): string {
    const inner = `${indent} `;
    if (Array.isArray(value)) {
        if (value.length === 0) return '[]';
        return `[\n${value.map((item) => `${inner}${written(item, inner)}`).join(',\n')}\n${indent}]`;
    }
    if (isObject(value)) {
        const keys = Object.keys(value).sort(byCodePoint);
        if (keys.length === 0) return '{}';
        return `{\n${keys.map((key) => `${inner}${JSON.stringify(key)}: ${written(value[key], inner)}`).join(',\n')}\n${indent}}`;
    }
    return JSON.stringify(value);
}

/** The canonical JSON of `value`: what an emission's bytes are, the model's json.dumps(value, ensure_ascii=False,
 * sort_keys=True, indent=1) and a newline. Written key by key rather than by JSON.stringify of an object whose keys were
 * set in their order: an object holds its keys that look like integers first, in their numeric order, whatever the order
 * they were set in, so a response "2XX" beside 200 and 400 would come after both. The value is first what JSON.stringify
 * makes of it: a member undefined left out, an item undefined null. */
export function canonical(value: Json): string {
    return `${written(JSON.parse(JSON.stringify(value)) as Json, '')}\n`;
}

const copy = <T extends Json>(value: T): T => structuredClone(value);

/**
 * A copy of a member the declaration may lack, a missing one written as null: the model's emitter reads these with
 * dict.get, and dropping them would emit another cli.json for a declaration without a store or a reply key.
 */
const member = (value: Json | undefined): Json => (value === undefined ? null : structuredClone(value));

const escape = (token: string): string => token.replaceAll('~', '~0').replaceAll('/', '~1');

/** Every local pointer a node holds: its `$ref` values, and the pointer-valued extensions. */
function refsIn(node: Json, into: Set<string>): void {
    if (Array.isArray(node)) {
        for (const item of node) refsIn(item, into);
    } else if (isObject(node)) {
        for (const [key, value] of Object.entries(node)) {
            if (key === '$ref' && typeof value === 'string') into.add(value);
            else if (POINTER_KEYS.has(key) && typeof value === 'string') into.add(value);
            else if (key === 'x-gb-outcome-by-state' && isObject(value)) {
                for (const target of Object.values(value)) if (typeof target === 'string') into.add(target);
            } else refsIn(value, into);
        }
    }
}

/** The components reached from `roots`, transitively: their names, by kind. */
function componentClosure(components: JsonObject, roots: Iterable<string>): Map<string, Set<string>> {
    const need = new Map<string, Set<string>>();
    const frontier = [...roots];
    const seen = new Set<string>();
    while (frontier.length > 0) {
        const ref = frontier.pop() as string;
        if (seen.has(ref) || !ref.startsWith('#/components/')) continue;
        seen.add(ref);
        const parts = ref.slice('#/components/'.length).split('/');
        const kind = components[parts[0]];
        if (parts.length !== 2 || !isObject(kind) || !(parts[1] in kind)) continue;
        if (!need.has(parts[0])) need.set(parts[0], new Set());
        need.get(parts[0])?.add(parts[1]);
        const more = new Set<string>();
        refsIn(kind[parts[1]], more);
        frontier.push(...more);
    }
    return need;
}

type Operation = JsonObject & { method: string; path: string; operationId: string };

function operationsOf(declaration: DeclarationDocument): Operation[] {
    return declaration.operations as Operation[];
}

function planeOf(declaration: DeclarationDocument, plane: string): JsonObject {
    return (declaration.planes as JsonObject)[plane] as JsonObject;
}

/** The document of one plane: its operations, each with the plane's server, and the components they reach. */
export function buildDocument(declaration: DeclarationDocument, plane: string): JsonObject {
    const spec = planeOf(declaration, plane);
    const paths: JsonObject = {};
    const roots = new Set<string>();
    const schemes = new Set<string>();
    const tags = new Set<string>();
    for (const operation of operationsOf(declaration).filter((o) => o['x-gb-plane'] === plane)) {
        const emitted: JsonObject = {};
        for (const [key, value] of Object.entries(operation)) if (!DECLARATIONS_OWN.has(key)) emitted[key] = copy(value);
        emitted.servers = [copy(spec.server)];
        const item = (paths[operation.path] ?? {}) as JsonObject;
        item[operation.method] = emitted;
        paths[operation.path] = item;
        refsIn(emitted, roots);
        for (const requirement of (operation.security as Json[] | undefined) ?? []) if (isObject(requirement)) for (const name of Object.keys(requirement)) schemes.add(name);
        for (const tag of (operation.tags as string[] | undefined) ?? []) tags.add(tag);
    }
    const all = declaration.components as JsonObject;
    const components: JsonObject = {};
    for (const [kind, names] of [...componentClosure(all, roots)].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const out: JsonObject = {};
        for (const name of [...names].sort()) out[name] = copy((all[kind] as JsonObject)[name]);
        components[kind] = out;
    }
    const known = (all.securitySchemes ?? {}) as JsonObject;
    if (schemes.size > 0) {
        const out: JsonObject = {};
        for (const name of [...schemes].sort()) if (name in known) out[name] = copy(known[name]);
        components.securitySchemes = out;
    }
    const info = copy(declaration.info as JsonObject);
    info.description = `${String(info.description)} ${String(spec.description)}`;
    return {
        openapi: declaration.openapi,
        info,
        jsonSchemaDialect: declaration.jsonSchemaDialect,
        servers: [copy(spec.server)],
        'x-gb-plane': plane,
        'x-gb-public': spec.public,
        'x-gb-source': SOURCE,
        'x-gb-conventions': copy(declaration['x-gb-conventions']),
        tags: (declaration.tags as JsonObject[]).filter((tag) => tags.has(tag.name as string)).map((tag) => copy(tag)),
        paths,
        components,
    };
}

/**
 * A schema or a response with its `$ref` followed, against the declaration's components: every hop of the chain, and a
 * chain that comes back to a `$ref` it has followed refused, naming it. No count of hops bounds the walk, for a long
 * chain is no cycle.
 */
function resolve(declaration: DeclarationDocument, node: Json): Json {
    let current = node;
    const followed = new Set<string>();
    while (isObject(current) && typeof current.$ref === 'string') {
        if (followed.has(current.$ref)) throw new Error(`a $ref cycle, back at ${current.$ref}`);
        followed.add(current.$ref);
        const [kind, name] = current.$ref.slice('#/components/'.length).split('/');
        current = ((declaration.components as JsonObject)[kind] as JsonObject)[name];
    }
    return current;
}

/** The properties and the required names of an object schema, its `$ref` followed and its allOf merged. */
function flatten(declaration: DeclarationDocument, schema: Json): { props: JsonObject; required: string[] } {
    const resolved = resolve(declaration, schema);
    const props: JsonObject = {};
    const required: string[] = [];
    if (!isObject(resolved)) return { props, required };
    for (const part of (resolved.allOf as Json[] | undefined) ?? []) {
        const inner = flatten(declaration, part);
        Object.assign(props, inner.props);
        for (const name of inner.required) if (!required.includes(name)) required.push(name);
    }
    Object.assign(props, copy((resolved.properties ?? {}) as JsonObject));
    for (const name of (resolved.required as string[] | undefined) ?? []) if (!required.includes(name)) required.push(name);
    return { props, required };
}

/** `schema` made self-contained: every component it reaches copied into $defs, every `$ref` rewritten to #/$defs/<name>. */
function bundle(declaration: DeclarationDocument, schema: Json): JsonObject {
    const roots = new Set<string>();
    refsIn(schema, roots);
    const need = componentClosure(declaration.components as JsonObject, roots);
    const rewrite = (node: Json): Json => {
        if (Array.isArray(node)) return node.map(rewrite);
        if (!isObject(node)) return node;
        const out: JsonObject = {};
        for (const [key, value] of Object.entries(node)) {
            if (key === '$ref' && typeof value === 'string' && value.startsWith('#/components/schemas/')) out[key] = `#/$defs/${value.slice(value.lastIndexOf('/') + 1)}`;
            else if (key === 'x-gb-outcome-by-state' && isObject(value)) {
                const states: JsonObject = {};
                for (const [state, pointer] of Object.entries(value)) states[state] = `#/$defs/${String(pointer).slice(String(pointer).lastIndexOf('/') + 1)}`;
                out[key] = states;
            } else out[key] = rewrite(value);
        }
        return out;
    };
    const out = rewrite(copy(schema)) as JsonObject;
    const schemas = (declaration.components as JsonObject).schemas as JsonObject;
    const defs: JsonObject = {};
    for (const name of [...(need.get('schemas') ?? [])].sort()) defs[name] = rewrite(copy(schemas[name]));
    if (Object.keys(defs).length > 0) out.$defs = defs;
    return out;
}

function successStatuses(operation: Operation): string[] {
    return Object.keys(operation.responses as JsonObject).filter((status) => status.startsWith('2')).sort();
}

/**
 * The CLI's stdout for a response whose secret it does not print: the response less the secret, and where it went -- null only for an
 * operation an Idempotency-Key names (`repeatable`), whose repeat answers with no secret.
 */
function stdoutSchema(declaration: DeclarationDocument, schema: Json, projection: JsonObject, repeatable: boolean): JsonObject {
    const { props, required } = flatten(declaration, schema);
    const omit = new Set((projection.omit as string[] | undefined) ?? []);
    const store = (projection.store ?? {}) as JsonObject;
    const kinds = [...((store.kinds as string[] | undefined) ?? [])];
    const kept: JsonObject = {};
    for (const [name, value] of Object.entries(props)) if (!omit.has(name)) kept[name] = value;
    kept.stored = {
        type: repeatable ? ['object', 'null'] : 'object',
        additionalProperties: false,
        required: ['kind', 'location'],
        description: repeatable
            ? 'Where the CLI put the secret, never the secret: null when the answer carries none (a repeat with the same Idempotency-Key).'
            : 'Where the CLI put the secret, never the secret.',
        properties: {
            kind: kinds.length > 0 ? { type: 'string', enum: kinds } : { type: 'string' },
            location: { type: 'string', description: 'The keychain entry, or the path of the 0600 file.' },
        },
    };
    return bundle(declaration, { type: 'object', additionalProperties: false, required: [...required.filter((name) => !omit.has(name)), 'stored'], properties: kept });
}

/** The CLI's view: each command an operation's, with its outputs. */
export function buildCli(declaration: DeclarationDocument): JsonObject {
    const commands: JsonObject[] = [];
    for (const operation of operationsOf(declaration)) {
        const command = operation['x-gb-cli'];
        if (typeof command !== 'string') continue;
        const document = planeOf(declaration, operation['x-gb-plane'] as string).document as string;
        const base = `${document}#/paths/${escape(operation.path)}/${operation.method}/responses`;
        const outputs: JsonObject[] = [];
        const repeatable = ((operation.parameters as Json[] | undefined) ?? [])
            .some((p) => { const parameter = resolve(declaration, p) as JsonObject; return parameter.in === 'header' && parameter.name === 'Idempotency-Key'; });
        for (const status of successStatuses(operation)) {
            const response = resolve(declaration, (operation.responses as JsonObject)[status]) as JsonObject;
            const content = (response.content ?? {}) as JsonObject;
            const projection = ((operation['x-gb-cli-output'] ?? {}) as JsonObject)[status] as JsonObject | undefined;
            const reply = isObject(response['x-gb-reply']) ? response['x-gb-reply'] : null;
            if (Object.keys(content).length === 0) {
                outputs.push({ status, kind: 'empty' });
                continue;
            }
            for (const media of Object.keys(content).sort()) {
                const pointer = `${base}/${status}/content/${escape(media)}/schema`;
                if (reply !== null) {
                    const plaintext = `${base}/${status}/x-gb-reply/plaintext`;
                    const how = { profile: member(reply.profile), replyKey: member(reply.replyKey) };
                    if (projection) {
                        outputs.push({
                            status, kind: 'projection', mediaType: media, from: plaintext, reply: how, omit: [...((projection.omit as string[] | undefined) ?? [])],
                            store: member(projection.store), stdout: stdoutSchema(declaration, reply.plaintext ?? {}, projection, repeatable),
                        });
                    } else {
                        outputs.push({ status, kind: 'decrypted', mediaType: media, from: pointer, reply: how, schema: plaintext });
                    }
                } else if (projection) {
                    outputs.push({
                        status, kind: 'projection', mediaType: media, from: pointer, omit: [...((projection.omit as string[] | undefined) ?? [])],
                        store: member(projection.store), stdout: stdoutSchema(declaration, (content[media] as JsonObject).schema ?? {}, projection, repeatable),
                    });
                } else {
                    outputs.push({ status, kind: 'response', mediaType: media, schema: pointer });
                }
            }
        }
        commands.push({
            command, operationId: operation.operationId, plane: operation['x-gb-plane'], method: operation.method, path: operation.path,
            document, session: operation['x-gb-session-use'] ?? null, outputs,
        });
    }
    commands.sort((a, b) => (`${a.command}\0${a.operationId}` < `${b.command}\0${b.operationId}` ? -1 : 1));
    const cli = declaration.cli as JsonObject;
    return {
        format: 'gb-cli-view/1',
        source: SOURCE,
        description: cli.description,
        stores: copy(cli.stores),
        commands,
        localCommands: [...(cli.localCommands as JsonObject[])].map((c) => copy(c)).sort((a, b) => (String(a.command) < String(b.command) ? -1 : 1)),
    };
}

function toolInput(declaration: DeclarationDocument, operation: Operation, tool: JsonObject): { props: JsonObject; required: string[] } {
    const props: JsonObject = {};
    const required: string[] = [];
    for (const parameter of ((operation.parameters as Json[] | undefined) ?? []).map((p) => resolve(declaration, p) as JsonObject)) {
        if (parameter.in === 'path') {
            props[parameter.name as string] = copy(parameter.schema);
            required.push(parameter.name as string);
        } else if (parameter.in === 'query') {
            props[parameter.name as string] = copy(parameter.schema);
        }
    }
    let body: Json | null = null;
    const requestContent = ((operation.requestBody as JsonObject | undefined)?.content ?? {}) as JsonObject;
    if (operation['x-gb-sealed'] && typeof operation['x-gb-sealed-payload'] === 'string') body = { $ref: operation['x-gb-sealed-payload'] };
    else if ('application/json' in requestContent) body = (requestContent['application/json'] as JsonObject).schema ?? null;
    if (body !== null) {
        const inner = flatten(declaration, body);
        Object.assign(props, inner.props);
        for (const name of inner.required) if (!required.includes(name)) required.push(name);
    }
    // No tool takes its operation's key, a header its server mints, nor what its declaration withholds: no model writes an id the core keeps.
    for (const name of (tool.withheld as string[] | undefined) ?? []) {
        delete props[name];
        if (required.includes(name)) required.splice(required.indexOf(name), 1);
    }
    const modes = tool.consent as string[] | undefined;
    if (modes && !('consent' in props)) {
        props.consent = { $ref: modes.length === 1 && modes[0] === 'masked' ? '#/components/schemas/ConsentMasked' : '#/components/schemas/Consent' };
    }
    return { props, required };
}

/** A tool's result: the JSON of every 2xx, one of them when there are more, the plaintext of an encrypted reply. */
function toolOutput(declaration: DeclarationDocument, operation: Operation): Json | null {
    const out: Json[] = [];
    for (const status of successStatuses(operation)) {
        const response = resolve(declaration, (operation.responses as JsonObject)[status]) as JsonObject;
        const content = (response.content ?? {}) as JsonObject;
        const reply = isObject(response['x-gb-reply']) ? response['x-gb-reply'] : null;
        if ('application/json' in content && reply !== null) out.push(member(reply.plaintext));
        else if ('application/json' in content) out.push(member((content['application/json'] as JsonObject).schema));
    }
    if (out.length === 0) return null;
    return out.length === 1 ? out[0] : { oneOf: out };
}

/** MCP's view: the tools of the local server and of the hosted one, each one operation of its server. */
export function buildMcp(declaration: DeclarationDocument): JsonObject {
    const mcp = declaration.mcp as JsonObject;
    const planes = declaration.planes as JsonObject;
    const servers: JsonObject = {};
    const serverOfPlane = new Map<string, string>();
    for (const [name, server] of Object.entries(mcp.servers as JsonObject)) {
        servers[name] = copy(server);
        serverOfPlane.set((server as JsonObject).plane as string, name);
    }
    const hosted = servers.hosted as JsonObject | undefined;
    if (hosted && isObject(hosted.authorization)) {
        const auth = hosted.authorization;
        const metadata = operationsOf(declaration).find((o) => o.operationId === auth.protectedResourceMetadataOperation);
        if (metadata) auth.protectedResourceMetadata = `${String(((planes[metadata['x-gb-plane'] as string] as JsonObject).server as JsonObject).url)}${metadata.path}`;
        auth.authorizationServer = ((planes.core as JsonObject).server as JsonObject).url;
    }
    const groups = new Map<string, Operation[]>();
    for (const operation of operationsOf(declaration)) {
        const name = operation['x-gb-mcp'];
        if (typeof name !== 'string') continue;
        const server = serverOfPlane.get(operation['x-gb-plane'] as string) ?? `none:${String(operation['x-gb-plane'])}`;
        const key = `${server}\0${name}`;
        groups.set(key, [...(groups.get(key) ?? []), operation]);
    }
    const tools: JsonObject[] = [];
    for (const key of [...groups.keys()].sort()) {
        const [server, name] = key.split('\0');
        const group = groups.get(key) as Operation[];
        // A call names its tool and no operation: two of one server under one name would leave that server to choose between them.
        if (group.length > 1) throw new Error(`tool ${name} maps ${group.length} operations on server ${server}: a tool is one operation of its server`);
        const operation = group[0] as Operation;
        const tool = ((mcp.tools as JsonObject)[name] ?? {}) as JsonObject;
        const operations: JsonObject[] = [{
            operationId: operation.operationId, document: ((planes[operation['x-gb-plane'] as string] ?? {}) as JsonObject).document ?? null,
            method: operation.method, path: operation.path,
        }];
        const { props, required: asked } = toolInput(declaration, operation, tool);
        let required = asked;
        // An input the server takes from the working folder's manifest where the call names none is no call's to name: its manifest's word.
        for (const [input, said] of Object.entries(((servers[server] as JsonObject | undefined)?.manifest ?? {}) as JsonObject)) {
            if (!(input in props)) continue;
            props[input] = { ...(props[input] as JsonObject), description: said };
            required = required.filter((name) => name !== input);
        }
        const readOnly = operation.method === 'get' || operation['x-gb-safe'] === true;
        const annotations: JsonObject = { readOnlyHint: readOnly, destructiveHint: false };
        // A write with its key is idempotent where its server keeps the key it mints for the call's arguments, and says why, or why not.
        const keyed = !readOnly && operation['x-gb-idempotency'] === 'required';
        const minting = ((servers[server] as JsonObject | undefined)?.minting ?? null) as JsonObject | null;
        if (!readOnly) annotations.idempotentHint = keyed && Number(minting?.keepsSeconds ?? 0) > 0;
        // Its description is what a model reads of it in tools/list: what it does, what its server mints, and its operation's next step.
        const said = [tool.description ?? '', keyed && minting !== null ? minting.description : '', operation['x-gb-next-step'] ?? ''].map(String).filter((part) => part !== '').join(' ');
        for (const [input, words] of Object.entries(((keyed ? minting?.inputs : undefined) ?? {}) as JsonObject)) {
            if (input in props) props[input] = { ...(props[input] as JsonObject), description: words };
        }
        const entry: JsonObject = {
            name, server, description: said, operations, annotations,
            inputSchema: bundle(declaration, { type: 'object', additionalProperties: false, required, properties: props }),
        };
        // A result of no JSON is the gate's to refuse, by its operation's rules: the tool says none.
        const output = toolOutput(declaration, operation);
        // Opened, since a host may hold an answer to it: what a later release's holds beside stops none, and a model still reads each value
        // and each form a release knows.
        if (output !== null) {
            const answered = bundle(declaration, { type: 'object', allOf: [output] });
            entry.outputSchema = opened(answered, { resolve: resolverOf(answered), wider: WIDER_FORMS, known: true });
        }
        tools.push(entry);
    }
    return { format: 'gb-mcp-view/1', source: SOURCE, protocolVersion: mcp.protocolVersion, servers, tools };
}

/** The emissions of the declaration's JSON form, by file name: the served document from its projection on the units built. */
export function emit(declaration: DeclarationDocument): Record<EmissionName, JsonObject> {
    const builders = emissionBuilders(declaration);
    return Object.fromEntries(EMISSIONS.map((name) => [name, builders[name]()])) as Record<EmissionName, JsonObject>;
}

/**
 * How each emission is made of the declaration, one maker each, so that the gate makes each on its own and a declaration
 * the served projection refuses is still compared on the others (tools/surface/gate.ts, G0). Throws for a
 * declaration that names an emission no plane writes, or no plane one of them.
 */
export function emissionBuilders(declaration: DeclarationDocument): Record<EmissionName, () => JsonObject> {
    const planes = declaration.planes as JsonObject;
    const out: Partial<Record<EmissionName, () => JsonObject>> = {};
    for (const [plane, spec] of Object.entries(planes)) out[(spec as JsonObject).document as EmissionName] = () => buildDocument(declaration, plane);
    out['openapi-served.json'] = () => buildDocument(projectDocument(declaration), 'core');
    out['openapi-edge-served.json'] = () => buildDocument(projectDocument(declaration), 'edge');
    out['cli.json'] = () => buildCli(declaration);
    out['mcp.json'] = () => buildMcp(declaration);
    for (const name of EMISSIONS) if (out[name] === undefined) throw new Error(`the declaration emits no ${name}`);
    return out as Record<EmissionName, () => JsonObject>;
}
