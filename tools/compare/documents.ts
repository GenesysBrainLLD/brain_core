// The public documents of two releases, the last one's and the tree's, compared: the operations the core and the edge serve
// (openapi-served.json, openapi-edge-served.json), the command line's (cli.json) and the MCP tools' (mcp.json), each difference by its
// rule (rules.ts). The sealed request of an operation (x-gb-sealed-payload) and its encrypted answer (x-gb-reply) are read as its body
// and its answer are: they are ours, and a reader of OpenAPI alone passes them by. Beside the four, what a refusal's code answers with
// -- its status, its action, whether to ask again --, which the SDKs hold and no document says whole.
//
// What is left unsaid here is said by nobody: a member of an operation, of a command, of a tool or of a document that no rule reads is
// said to have changed, for a person to read.

import { isObject, jeq, own, resolverOf, sortedJson, type Json, type JsonObject, type Resolver } from '../../packages/surface/src/jsonSchema.ts';
import { RULES, type Finding, type RuleId } from './rules.ts';
import { compareSchemas, printed, type Found, type Reading, type Side } from './schemas.ts';

export type Documents = { readonly core: JsonObject; readonly edge: JsonObject; readonly cli: JsonObject; readonly mcp: JsonObject; readonly problems: JsonObject };

/** The files the four are committed as, in packages/surface/emitted/. */
export const DOCUMENT_FILES = { core: 'openapi-served.json', edge: 'openapi-edge-served.json', cli: 'cli.json', mcp: 'mcp.json' } as const;

type Operation = { readonly id: string; readonly method: string; readonly path: string; readonly said: JsonObject };
type Say = (rule: RuleId, place: string, detail?: string, names?: readonly string[]) => void;

const objects = (value: Json | undefined): readonly JsonObject[] => (Array.isArray(value) ? value.filter(isObject) : []);
const object = (value: Json | undefined): JsonObject => (isObject(value) ? value : {});
const texts = (value: Json | undefined): readonly string[] => (Array.isArray(value) ? value.map((item) => (typeof item === 'string' ? item : sortedJson(item))) : []);

/** What an operation's member that no rule of its own reads is worth: what a caller must meet, what was never promised, what a person reads. */
const MEMBERS: Readonly<Record<string, 'words' | 'unpromised' | 'read'>> = {
    summary: 'words', description: 'words', tags: 'words', 'x-gb-next-step': 'words',
    'x-gb-unit': 'unpromised', 'x-gb-round-trips': 'unpromised',
    // Read below, by rules of their own, or in the command line's and the tools' own documents.
    operationId: 'read', parameters: 'read', requestBody: 'read', responses: 'read', deprecated: 'read', 'x-gb-stability': 'read', 'x-gb-errors': 'read', 'x-gb-fields': 'read',
    'x-gb-fields-always': 'read', 'x-gb-idempotency-window': 'read', 'x-gb-body-most': 'read', 'x-gb-sealed-payload': 'read', 'x-gb-cli': 'read', 'x-gb-cli-output': 'read', 'x-gb-mcp': 'read',
};

/** The parts of a document a person reads, and no program. */
const SAID = new Set(['description', 'summary', 'title', 'nextStep', 'source', 'x-gb-source', 'x-gb-conventions', 'tags', 'info']);

/** A part of a document without what a person reads in it: the members that hold it, and a sentence under any other name. */
function bare(value: Json | undefined): Json {
    if (typeof value === 'string' && /\s.*\.$/s.test(value)) return 'a sentence';
    if (Array.isArray(value)) return value.map(bare);
    if (isObject(value)) return Object.fromEntries(Object.entries(value).filter(([name]) => !SAID.has(name)).map(([name, part]) => [name, bare(part)]));
    return value ?? null;
}

/** Two parts no rule reads member by member: other words, or, for whoever reads them, another part. */
function parts(say: Say, rule: RuleId, place: string, detail: string, was: Json | undefined, is: Json | undefined): void {
    if (!jeq(bare(was), bare(is))) say(rule, place, detail);
    else if (!jeq(was, is)) say('words', place, detail);
}

export const operationsOf = (document: JsonObject): ReadonlyMap<string, Operation> => new Map(Object.entries(object(document.paths)).flatMap(([path, item]) =>
    Object.entries(object(item)).filter(([, said]) => isObject(said) && typeof said.operationId === 'string')
        .map(([method, said]) => [(said as JsonObject).operationId as string, { id: (said as JsonObject).operationId as string, method, path, said: said as JsonObject }])));

/**
 * One schema an operation holds: a request's input, body or sealed body, or an answer's body, plaintext or header. `of` is what holds it,
 * the request or a status, by which it is paired with its later one; `place` is where a finding says it stands.
 */
type Held = {
    readonly side: Side; readonly kind: 'input' | 'body' | 'sealed' | 'answer' | 'plaintext' | 'header'; readonly of: string; readonly place: string; readonly name: string;
    readonly schema: Json | undefined; readonly required: boolean;
    /** What is said of it beside its name, its schema and whether it must be given. */
    readonly rest: JsonObject;
};

const without = (value: Json | undefined, ...names: readonly string[]): JsonObject => Object.fromEntries(Object.entries(object(value)).filter(([name]) => !names.includes(name)));
const resolved = (value: Json | undefined, resolve: Resolver): JsonObject => object(isObject(value) && typeof value.$ref === 'string' ? resolve(value.$ref) : value);

/** A response of an operation's, with where it stands: its own, or one the operations share, which is said once. */
type Response = { readonly place: string; readonly said: JsonObject };

/** The schema of the JSON a success of an operation is once read: the plaintext of an encrypted one; undefined where it has none. */
export function answerOf(response: JsonObject): { readonly schema: Json | undefined; readonly encrypted: boolean } {
    const reply = own(response, 'x-gb-reply');
    return isObject(reply) ? { schema: reply.plaintext, encrypted: true } : { schema: object(object(response.content)['application/json']).schema, encrypted: false };
}

const responsesOf = (operation: Operation, resolve: Resolver): ReadonlyMap<string, Response> => new Map(Object.entries(object(operation.said.responses)).map(([status, response]) => {
    const shared = own(object(response), '$ref');
    return [status, { place: typeof shared === 'string' ? `the response ${shared.split('/').at(-1)}` : `${operation.id} ${status}`, said: resolved(response, resolve) }];
}));

function heldOf(operation: Operation, resolve: Resolver): ReadonlyMap<string, Held> {
    const held: Held[] = [];
    const { said, id } = operation;
    for (const parameter of objects(said.parameters).map((given) => resolved(given, resolve))) {
        const name = String(parameter.name);
        const place = `${id} ${parameter.in === 'query' ? `?${name}` : parameter.in === 'path' ? `{${name}}` : name}`;
        held.push({ side: 'request', kind: 'input', of: String(parameter.in), place, name, schema: parameter.schema, required: parameter.required === true, rest: without(parameter, 'name', 'in', 'schema', 'required') });
    }
    const body = object(said.requestBody);
    for (const [media, content] of Object.entries(object(body.content))) held.push({ side: 'request', kind: 'body', of: 'request', place: `${id} body`, name: media, schema: object(content).schema, required: body.required === true, rest: { ...without(body, 'content', 'required'), ...without(content, 'schema') } });
    if (typeof said['x-gb-sealed-payload'] === 'string') held.push({ side: 'request', kind: 'sealed', of: 'request', place: `${id} sealed body`, name: 'x-gb-sealed-payload', schema: { $ref: said['x-gb-sealed-payload'] }, required: true, rest: {} });
    for (const [status, { place, said: response }] of responsesOf(operation, resolve)) {
        for (const [media, content] of Object.entries(object(response.content))) held.push({ side: 'answer', kind: 'answer', of: status, place, name: media, schema: object(content).schema, required: true, rest: without(content, 'schema') });
        if (isObject(response['x-gb-reply'])) held.push({ side: 'answer', kind: 'plaintext', of: status, place, name: 'x-gb-reply', schema: response['x-gb-reply'].plaintext, required: true, rest: {} });
        for (const [name, header] of Object.entries(object(response.headers))) held.push({ side: 'answer', kind: 'header', of: status, place: `${place} ${name}`, name, schema: resolved(header, resolve).schema, required: false, rest: without(resolved(header, resolve), 'schema') });
    }
    return new Map(held.map((one) => [`${one.kind} ${one.of} ${one.name}`, one]));
}

/** The operations that hold each component on each side, `<side> <component>`: who meets a change of it. */
function reachOf(document: JsonObject): ReadonlyMap<string, ReadonlySet<string>> {
    const resolve = resolverOf(document);
    const reach = new Map<string, Set<string>>();
    for (const operation of operationsOf(document).values()) {
        for (const { side, schema } of heldOf(operation, resolve).values()) {
            const walk = (node: Json | undefined): void => {
                if (Array.isArray(node)) node.forEach(walk);
                else if (isObject(node)) {
                    if (typeof node.$ref === 'string') {
                        const key = `${side} ${node.$ref.split('/').at(-1)}`;
                        const by = reach.get(key) ?? new Set();
                        reach.set(key, by);
                        if (by.has(operation.id)) return;
                        by.add(operation.id);
                        walk(resolve(node.$ref));
                    } else Object.values(node).forEach(walk);
                }
            };
            walk(schema);
        }
    }
    return reach;
}

/** The findings gathered, one said twice kept once: a component of the core's document and the edge's, or a change two operations meet. */
class Findings {
    readonly #found = new Map<string, Finding>();
    /** The components a difference was found in, an operation's. */
    readonly components = new Set<string>();

    static #key({ rule, place, detail }: Pick<Finding, 'rule' | 'place' | 'detail'>): string {
        return `${rule}\n${place}\n${detail}`;
    }

    has(finding: Pick<Finding, 'rule' | 'place' | 'detail'>): boolean {
        return this.#found.has(Findings.#key(finding));
    }

    add(finding: Finding): void {
        const key = Findings.#key(finding);
        const known = this.#found.get(key);
        const both = (one: readonly string[], other: readonly string[] | undefined) => [...new Set([...(other ?? []), ...one])];
        this.#found.set(key, { ...finding, names: both(finding.names, known?.names), operations: both(finding.operations, known?.operations).sort(), marks: both(finding.marks, known?.marks) });
    }

    all(): readonly Finding[] {
        return [...this.#found.values()];
    }
}

/** Every difference between the last release's documents and the tree's. */
export function compareDocuments(before: Documents, after: Documents): readonly Finding[] {
    const findings = new Findings();
    for (const plane of ['core', 'edge'] as const) compareOpenapi(before[plane], after[plane], findings);
    compareRefusals(before.problems, after.problems, findings);
    const say: Say = (rule, place, detail = '', names = [place]) => findings.add({ rule, place, detail, names, operations: [], marks: [] });
    compareCommands(before.cli, after.cli, say, findings);
    compareTools(before.mcp, after.mcp, say, findings);
    return findings.all();
}

function compareOpenapi(before: JsonObject, after: JsonObject, findings: Findings): void {
    const [a, b] = [operationsOf(before), operationsOf(after)];
    const [reachBefore, reachAfter] = [reachOf(before), reachOf(after)];
    const read = new Set<string>();
    const say: Say = (rule, place, detail = '', names = [detail === '' ? place : detail]) => findings.add({ rule, place, detail, names, operations: [], marks: [] });
    const [resolveBefore, resolveAfter] = [resolverOf(before), resolverOf(after)];
    const reading = (id: string, side: Side): Reading => ({
        before: resolveBefore, after: resolveAfter, side, printed: false, read,
        say: ({ rule, place, detail, names, marks }: Found) => {
            const key = `${side} ${place.component}`;
            const operations = place.component === null ? [id] : [...new Set([...(reachBefore.get(key) ?? []), ...(reachAfter.get(key) ?? [])])];
            if (place.component !== null) findings.components.add(place.component);
            findings.add({ rule, place: place.text, detail, names, operations, marks });
        },
    });
    for (const [id, operation] of b) if (!a.has(id)) findings.add({ rule: 'operation.more', place: id, detail: `${operation.method.toUpperCase()} ${operation.path}`, names: namesOf(operation), operations: [id], marks: [] });
    for (const [id, operation] of a) {
        const later = b.get(id);
        if (later === undefined) findings.add({ rule: 'operation.less', place: id, detail: '', names: namesOf(operation), operations: [id], marks: [] });
        else compareOperation(operation, later, (side) => reading(id, side), (rule, place, detail = '', names = namesOf(later)) => findings.add({ rule, place, detail, names, operations: [id], marks: [] }));
    }
    // What a path says beside its operations, an input of them all or a server of its own.
    const besides = (document: JsonObject): JsonObject => Object.fromEntries(Object.entries(object(document.paths)).flatMap(([path, item]) =>
        Object.entries(object(item)).filter(([, said]) => !isObject(said) || typeof said.operationId !== 'string').map(([part, said]) => [`${path} ${part}`, { [part]: said }])));
    const [beside, later] = [besides(before), besides(after)];
    for (const part of new Set([...Object.keys(beside), ...Object.keys(later)])) parts(say, 'document.other', part, '', beside[part] ?? {}, later[part] ?? {});
    for (const part of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (part === 'paths' || part === 'components') continue;
        if (part !== 'info') {
            parts(say, 'document.other', "a document's root", part, SAID.has(part) ? {} : before[part], SAID.has(part) ? {} : after[part]);
            if (SAID.has(part) && !jeq(before[part], after[part])) say('words', "a document's root", part);
            continue;
        }
        const [was, is] = [object(before.info), object(after.info)];
        if (!jeq(was.version, is.version)) say('number', 'info.version', `${String(was.version)} is ${String(is.version)}`);
        if (!jeq({ ...was, version: null }, { ...is, version: null })) say('words', "a document's root", part);
    }
    const [schemes, others] = [object(object(before.components).securitySchemes), object(object(after.components).securitySchemes)];
    for (const name of new Set([...Object.keys(schemes), ...Object.keys(others)])) parts(say, 'operation.requirement', 'the security schemes', name, schemes[name], others[name]);
}

/** What the changelog may call an operation: its id, its path, its command and its tool. */
const namesOf = ({ id, method, path, said }: Operation): readonly string[] => [id, path, `${method.toUpperCase()} ${path}`, ...[said['x-gb-cli'], said['x-gb-mcp']].filter((name): name is string => typeof name === 'string')];

function compareOperation(before: Operation, after: Operation, reading: (side: Side) => Reading, say: Say): void {
    const { id, said: a } = before;
    const { said: b } = after;
    const [ra, rb] = [reading('request').before, reading('request').after];
    if (before.method !== after.method || before.path !== after.path) say('operation.moved', id, `${before.method.toUpperCase()} ${before.path} is ${after.method.toUpperCase()} ${after.path}`);
    if (a.deprecated !== b.deprecated) say(b.deprecated === true ? 'operation.deprecated' : 'operation.undeprecated', id);
    const [was, is] = [a['x-gb-stability'], b['x-gb-stability']];
    if (was !== is) say(is === 'stable' ? 'operation.stable' : is === 'preview' ? 'operation.preview' : 'operation.requirement', id, `x-gb-stability, ${String(was)} is ${String(is)}`, ['x-gb-stability', String(is), ...namesOf(after)]);

    const [answers, answered] = [responsesOf(before, ra), responsesOf(after, rb)];
    const [one, other] = [heldOf(before, ra), heldOf(after, rb)];
    for (const [key, held] of other) {
        const known = one.get(key);
        if (known !== undefined) {
            if (held.side === 'request' && known.required !== held.required) say(held.required ? 'request.member.required' : 'request.member.optional', held.place, '', [held.name]);
            for (const part of new Set([...Object.keys(known.rest), ...Object.keys(held.rest)])) {
                if (part !== 'deprecated') parts(say, 'operation.requirement', held.place, part, { [part]: known.rest[part] ?? null }, { [part]: held.rest[part] ?? null });
                else if (!jeq(known.rest[part], held.rest[part])) say('schema.deprecated', held.place, '', [held.name]);
            }
            compareSchemas(reading(held.side), known.schema, held.schema, { text: held.place, names: held.kind === 'input' || held.kind === 'header' ? [held.name] : namesOf(after), component: null });
        } else if (held.kind === 'input' || (held.kind === 'body' && !isObject(a.requestBody))) say(held.required ? 'request.member.more.required' : 'request.member.more', held.place, '', [held.name]);
        else if (held.side === 'answer' && !answers.has(held.of)) continue;     // a status more, said below
        else if (held.kind === 'header') say('operation.header.more', held.place, '', [held.name]);
        else if (held.kind === 'body' || held.kind === 'answer') say('operation.media.more', held.place, held.name, [held.name]);
        else say('operation.requirement', held.place, held.name);
    }
    for (const [key, held] of one) {
        if (other.has(key) || (held.side === 'answer' && !answered.has(held.of))) continue;
        if (held.kind === 'input') say('request.member.less', held.place, '', [held.name]);
        else if (held.kind === 'header') say('operation.header.less', held.place, '', [held.name]);
        else if (held.kind === 'body' || held.kind === 'answer') say('operation.media.less', held.place, held.name, [held.name]);
        else say('operation.requirement', held.place, held.name);
    }

    const [codes, later] = [texts(a['x-gb-errors']), texts(b['x-gb-errors'])];
    for (const code of later) if (!codes.includes(code)) say('refusal.more', id, code, [code]);
    for (const code of codes) if (!later.includes(code)) say(code === 'internal' ? 'refusal.unexplained.less' : 'refusal.less', id, code, [code]);
    for (const status of new Set([...answers.keys(), ...answered.keys()])) {
        const [x, y] = [answers.get(status)?.said, answered.get(status)?.said];
        const success = /^[23]/.test(status);
        const place = answered.get(status)?.place ?? '';
        if (x === undefined || y === undefined) {
            // A refusal's status is its codes' own: said by itself only where no code explains it.
            if (success) say(x === undefined ? 'operation.success.more' : 'operation.success.less', id, status, [status]);
            else if (jeq(codes as Json, later as Json)) say(x === undefined ? 'refusal.more' : 'refusal.less', id, status, [status]);
            continue;
        }
        if (x.description !== y.description) say('words', place);
        const wire = (response: JsonObject): Json => (isObject(response['x-gb-reply']) ? { ...response['x-gb-reply'], plaintext: null } : null);
        if (x['x-gb-reply'] !== undefined && y['x-gb-reply'] !== undefined) parts(say, 'operation.requirement', place, 'x-gb-reply', wire(x), wire(y));
        for (const part of new Set([...Object.keys(x), ...Object.keys(y)])) if (!['description', 'content', 'headers', 'x-gb-reply'].includes(part)) parts(say, 'document.other', place, part, x[part], y[part]);
    }
    for (const list of ['x-gb-fields', 'x-gb-fields-always']) {
        const [names, others] = [texts(a[list]), texts(b[list])];
        for (const name of others) if (!names.includes(name)) say('operation.fields.more', id, `${list} ${name}`, [name]);
        for (const name of names) if (!others.includes(name)) say('operation.fields.less', id, `${list} ${name}`, [name]);
    }
    bounds(say, id, a, b);
    for (const member of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (jeq(a[member], b[member])) continue;
        const worth = own(MEMBERS, member);
        if (worth === 'words') say('words', id, member);
        else if (worth === 'unpromised') say(b[member] === undefined ? 'unpromised.less' : 'unpromised.more', id, member, [member]);
        else if (worth === undefined) parts(say, 'operation.requirement', id, member, a[member], b[member]);
    }
}

/** An operation's own bounds: the bytes its body may have, and how long the key of a write is remembered. */
function bounds(say: Say, id: string, a: JsonObject, b: JsonObject): void {
    const [most, later] = [a['x-gb-body-most'], b['x-gb-body-most']] as [number | undefined, number | undefined];
    if (most !== later) say(later === undefined || (most !== undefined && later > most) ? 'request.bound.wider' : 'request.bound.narrower', id, `x-gb-body-most ${most ?? 'none'} is ${later ?? 'none'}`);
    const [window, other] = [a['x-gb-idempotency-window'], b['x-gb-idempotency-window']];
    if (jeq(window, other)) return;
    // Two windows counted from one moment are longer or shorter; from another, a person's to read.
    if (isObject(window) && isObject(other) && window.basis === other.basis) say(Number(other.seconds) > Number(window.seconds) ? 'operation.window.longer' : 'operation.window.shorter', id, `${String(window.seconds)} seconds are ${String(other.seconds)}`);
    else say('operation.requirement', id, 'x-gb-idempotency-window');
}

/** What each code of a refusal answers with, by the table the SDKs hold. */
function compareRefusals(before: JsonObject, after: JsonObject, findings: Findings): void {
    for (const [code, was] of Object.entries(before)) {
        const is = own(after, code);
        if (!isObject(was) || !isObject(is)) continue;
        for (const member of ['status', 'action', 'retryable']) {
            if (!jeq(was[member], is[member])) findings.add({ rule: 'refusal.other', place: `the refusal ${code}`, detail: `${member} ${String(was[member])} is ${String(is[member])}`, names: [code], operations: [], marks: [] });
        }
        if (was.title !== is.title || was.nextStep !== is.nextStep) findings.add({ rule: 'words', place: `the refusal ${code}`, detail: '', names: [code], operations: [], marks: [] });
    }
}

/**
 * What a line of usage takes: each flag and each argument, and whether a line must give it, which it need not within brackets; each
 * value a flag is closed to, `--to <a|b>`; and what a line may give again, `[--space <id>]...`.
 */
export function usageOf(usage: Json | undefined): ReadonlyMap<string, boolean> {
    const taken = new Map<string, boolean>();
    const open: string[][] = [];
    for (const [token, name, value] of String(usage ?? '').matchAll(/\[|\](?:\.\.\.)?|(--[\w-]+|<[^>]*>)(?: <([^>]*)>)?/g)) {
        if (token === '[') open.push([]);
        else if (name === undefined) {
            const within = open.pop() ?? [];
            if (token !== ']') for (const one of within) taken.set(`${one}...`, false);
        } else {
            open.at(-1)?.push(name);
            taken.set(name, (taken.get(name) ?? false) || open.length === 0);
            if (value?.includes('|') === true) for (const one of value.split('|')) taken.set(`${name} ${one}`, false);
        }
    }
    return taken;
}

const byName = (list: Json | undefined, nameOf: (one: JsonObject) => string): ReadonlyMap<string, JsonObject> => new Map(objects(list).map((one) => [nameOf(one), one]));

function compareCommands(before: JsonObject, after: JsonObject, say: Say, findings: Findings): void {
    for (const list of ['commands', 'localCommands']) {
        const [a, b] = [before[list], after[list]].map((commands) => byName(commands, (command) => String(command.command))) as [ReadonlyMap<string, JsonObject>, ReadonlyMap<string, JsonObject>];
        for (const name of b.keys()) if (!a.has(name)) say('command.more', name);
        for (const [name, was] of a) {
            const is = b.get(name);
            if (is === undefined) {
                say('command.less', name);
                continue;
            }
            const [taken, takes] = [usageOf(was.usage), usageOf(is.usage)];
            for (const [flag, required] of takes) {
                if (required && taken.get(flag) !== true) say('command.flag.required', name, flag, [flag]);
                else if (!taken.has(flag)) say('command.flag.more', name, flag, [flag]);
                else if (!required && taken.get(flag) === true) say('command.flag.optional', name, flag, [flag]);
            }
            for (const flag of taken.keys()) if (!takes.has(flag)) say('command.flag.less', name, flag, [flag]);
            if (was.usage !== is.usage && sortedJson([...taken]) === sortedJson([...takes])) say('words', name, 'usage');
            const [outputs, others] = [was.outputs, is.outputs].map((said) => byName(said, (output) => String(output.status))) as [ReadonlyMap<string, JsonObject>, ReadonlyMap<string, JsonObject>];
            for (const status of new Set([...outputs.keys(), ...others.keys()])) {
                const [x, y] = [object(outputs.get(status)), object(others.get(status))];
                parts(say, 'command.other', name, `outputs ${status}`, { ...x, stdout: null }, { ...y, stdout: null });
                if (x.stdout !== undefined || y.stdout !== undefined) compareSchemas(ownReading({}, {}, 'answer', name, findings), x.stdout, y.stdout, { text: `${name} output`, names: [name], component: null });
            }
            for (const member of new Set([...Object.keys(was), ...Object.keys(is)])) if (!['usage', 'outputs'].includes(member)) parts(say, 'command.other', name, member, { [member]: was[member] ?? null }, { [member]: is[member] ?? null });
        }
    }
    const [stores, others] = [before, after].map(({ stores: kinds }) => Object.keys(object(kinds)).sort()) as [string[], string[]];
    if (!jeq(stores, others)) say('command.other', 'the command line', 'stores');
    else if (!jeq(before.stores, after.stores)) say('words', 'the command line', 'stores');
    for (const part of new Set([...Object.keys(before), ...Object.keys(after)])) if (!['commands', 'localCommands', 'stores'].includes(part)) parts(say, 'document.other', 'cli.json', part, { [part]: before[part] ?? null }, { [part]: after[part] ?? null });
}

function compareTools(before: JsonObject, after: JsonObject, say: Say, findings: Findings): void {
    const nameOf = (tool: JsonObject): string => `${String(tool.name)} (${String(tool.server)})`;
    const [a, b] = [byName(before.tools, nameOf), byName(after.tools, nameOf)];
    for (const [name, tool] of b) if (!a.has(name)) say('tool.more', name, '', [String(tool.name)]);
    for (const [name, was] of a) {
        const is = b.get(name);
        if (is === undefined) {
            say('tool.less', name, '', [String(was.name)]);
            continue;
        }
        for (const [member, side] of [['inputSchema', 'request'], ['outputSchema', 'answer']] as const) {
            compareSchemas(ownReading(object(was[member]), object(is[member]), side, String(was.name), findings), was[member], is[member], { text: `${name} ${side === 'request' ? 'input' : 'output'}`, names: [String(was.name)], component: null });
        }
        for (const member of new Set([...Object.keys(was), ...Object.keys(is)])) if (!['inputSchema', 'outputSchema'].includes(member)) parts(say, 'tool.other', name, member, { [member]: was[member] ?? null }, { [member]: is[member] ?? null });
    }
    const revisions = (document: JsonObject): readonly string[] => (Array.isArray(document.protocolVersion) ? texts(document.protocolVersion) : [String(document.protocolVersion)]);
    for (const revision of revisions(after)) if (!revisions(before).includes(revision)) say('tool.protocol.more', 'the MCP servers', revision, [revision]);
    for (const revision of revisions(before)) if (!revisions(after).includes(revision)) say('tool.protocol.less', 'the MCP servers', revision, [revision]);
    for (const part of new Set([...Object.keys(before), ...Object.keys(after)])) if (!['tools', 'protocolVersion'].includes(part)) parts(say, 'document.other', 'mcp.json', part, { [part]: before[part] ?? null }, { [part]: after[part] ?? null });
}

/**
 * The reading of a schema that stands whole where it is, a tool's or a command's, whose answers no reader of the last release holds to
 * one. A change of a component its operation holds too is the operation's, said there.
 */
function ownReading(before: JsonObject, after: JsonObject, side: Side, name: string, findings: Findings): Reading {
    return {
        before: resolverOf(before), after: resolverOf(after), side, printed: side === 'answer', read: new Set(),
        say: ({ rule, place, detail, names }) => {
            const told = printed(rule);
            if (place.component !== null && (findings.has({ rule, place: place.text, detail }) || (told === 'output.declared' && findings.components.has(place.component)))) return;
            findings.add({ rule: told, place: place.component === null ? place.text : `${name}: ${place.text}`, detail: told === rule ? detail : `${RULES[rule].what}${detail === '' ? '' : `: ${detail}`}`, names, operations: [], marks: [] });
        },
    };
}
