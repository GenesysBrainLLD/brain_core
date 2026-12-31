// The public documents of two releases, the last one's and the tree's, compared: the operations the core and the edge serve
// (openapi-served.json, openapi-edge-served.json), the command line's (cli.json) and the MCP tools' (mcp.json), each difference by its
// rule (rules.ts). The sealed request of an operation (x-gb-sealed-payload) and its encrypted answer (x-gb-reply) are read as its body
// and its answer are: they are ours, and a reader of OpenAPI alone passes them by. What such an answer travels in is a format of the wire,
// and no answer a program reads. Beside the four, what a refusal's code answers with -- its status, its action, whether to ask again --,
// which the SDKs hold and no document says whole.
//
// What is left unsaid here is said by nobody: a member of an operation, of a command, of a tool or of a document that no rule reads is
// said to have changed, for a person to read.

import { has, isObject, jeq, own, resolverOf, sortedJson, type Json, type JsonObject, type Resolver } from '../../packages/surface/src/jsonSchema.ts';
import { RULES, type Finding, type RuleId } from './rules.ts';
import { changed, compareSchemas, mark, membersOf, nodeOf, printed, refuses, type Found, type Place, type Reading, type Side } from './schemas.ts';

export type Documents = { readonly core: JsonObject; readonly edge: JsonObject; readonly cli: JsonObject; readonly mcp: JsonObject; readonly problems: JsonObject };

/** The files the four are committed as, in packages/surface/emitted/. */
export const DOCUMENT_FILES = { core: 'openapi-served.json', edge: 'openapi-edge-served.json', cli: 'cli.json', mcp: 'mcp.json' } as const;

type Operation = { readonly id: string; readonly method: string; readonly path: string; readonly said: JsonObject };
type Say = (rule: RuleId, place: string, detail?: string, names?: readonly string[], marks?: readonly string[]) => void;

const objects = (value: Json | undefined): readonly JsonObject[] => (Array.isArray(value) ? value.filter(isObject) : []);
const object = (value: Json | undefined): JsonObject => (isObject(value) ? value : {});
const texts = (value: Json | undefined): readonly string[] => (Array.isArray(value) ? value.map((item) => (typeof item === 'string' ? item : sortedJson(item))) : []);

/** What an operation's member that no rule of its own reads is worth: what a caller must meet, what was never promised, what a person reads. */
const MEMBERS: Readonly<Record<string, 'words' | 'unpromised' | 'read'>> = {
    summary: 'words', description: 'words', tags: 'words', 'x-gb-next-step': 'words',
    'x-gb-unit': 'unpromised', 'x-gb-round-trips': 'unpromised',
    // Read below, by rules of their own, or in the command line's and the tools' own documents.
    operationId: 'read', parameters: 'read', requestBody: 'read', responses: 'read', deprecated: 'read', 'x-gb-stability': 'read', 'x-gb-errors': 'read', 'x-gb-fields': 'read',
    'x-gb-fields-always': 'read', 'x-gb-fields-asked': 'read', 'x-gb-idempotency-window': 'read', 'x-gb-body-most': 'read', 'x-gb-sealed-payload': 'read', 'x-gb-cli': 'read', 'x-gb-cli-output': 'read', 'x-gb-mcp': 'read',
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

/** What changed of a part, by its path, as deep as it alone did, from what to what. */
function narrowed(name: string, was: Json | undefined, is: Json | undefined): string {
    const [key, other] = isObject(was) && isObject(is) ? [...new Set([...Object.keys(was), ...Object.keys(is)])].filter((one) => !jeq(was[one], is[one])) : [];
    return key === undefined || other !== undefined ? `${name} ${changed(was, is)}` : narrowed(`${name}.${key}`, (was as JsonObject)[key], (is as JsonObject)[key]);
}

/** A part no rule reads member by member, by its name: other words, or, for whoever reads it, what it was and what it is. */
function parts(say: Say, rule: RuleId, place: string, name: string, was: Json | undefined, is: Json | undefined): void {
    const of = (value: Json | undefined): Json | undefined => (value === undefined ? undefined : own(bare({ [name]: value }) as JsonObject, name));
    if (!jeq(of(was), of(is))) say(rule, place, narrowed(name, of(was), of(is)), [name]);
    else if (!jeq(was, is)) say('words', place, name);
}

/** The detail of a difference said under another rule than its own: what it is by its own, and then its detail. */
const under = (rule: RuleId, found: RuleId, detail: string): string => (rule === found ? detail : `${RULES[found].what}${detail === '' ? '' : `: ${detail}`}`);

/** The codes of a list of refusals: what an operation's, or a response's that several share, may answer. */
function codes(say: Say, place: string, was: readonly string[], is: readonly string[]): void {
    for (const code of is) if (!was.includes(code)) say('refusal.more', place, code, [code]);
    for (const code of was) if (!is.includes(code)) say(code === 'internal' ? 'refusal.unexplained.less' : 'refusal.less', place, code, [code]);
}

export const operationsOf = (document: JsonObject): ReadonlyMap<string, Operation> => new Map(Object.entries(object(document.paths)).flatMap(([path, item]) =>
    Object.entries(object(item)).filter(([, said]) => isObject(said) && typeof said.operationId === 'string')
        .map(([method, said]) => [(said as JsonObject).operationId as string, { id: (said as JsonObject).operationId as string, method, path, said: said as JsonObject }])));

/** Where a finding says something stands: in one operation, and, where the operations share it, a parameter or a response, by its own name. */
type Stands = { readonly place: string; readonly shared: string | null };

/** Where two releases' part of an operation stands: what they share by one name changes for all who hold it, and is said once. */
const placeOf = (was: Stands | undefined, is: Stands | undefined): string => (was?.shared != null && was.shared === is?.shared ? was.shared : ((is ?? was) as Stands).place);

/**
 * One schema an operation holds: a request's input, body or sealed body, or an answer's body, plaintext or header. `of` is what holds it,
 * the request or a status, by which it is paired with its later one.
 */
type Held = Stands & {
    readonly side: Side; readonly kind: 'input' | 'body' | 'sealed' | 'answer' | 'plaintext' | 'header'; readonly of: string; readonly name: string;
    readonly schema: Json | undefined; readonly required: boolean;
    /** What is said of it beside its name, its schema and whether it must be given. */
    readonly rest: JsonObject;
};

const without = (value: Json | undefined, ...names: readonly string[]): JsonObject => Object.fromEntries(Object.entries(object(value)).filter(([name]) => !names.includes(name)));
const resolved = (value: Json | undefined, resolve: Resolver): JsonObject => object(isObject(value) && typeof value.$ref === 'string' ? resolve(value.$ref) : value);

/** What the operations share a part by, `the parameter Limit`: null for a part of one's own. */
function sharedAs(kind: string, value: Json | undefined): string | null {
    const named = own(object(value), '$ref');
    return typeof named === 'string' ? `the ${kind} ${named.split('/').at(-1)}` : null;
}

/** A response of an operation's, its own or one the operations share. */
type Response = Stands & { readonly said: JsonObject };

/** The schema of the JSON a success of an operation is once read: the plaintext of an encrypted one; undefined where it has none. */
export function answerOf(response: JsonObject): { readonly schema: Json | undefined; readonly encrypted: boolean } {
    const reply = own(response, 'x-gb-reply');
    return isObject(reply) ? { schema: reply.plaintext, encrypted: true } : { schema: object(object(response.content)['application/json']).schema, encrypted: false };
}

const responsesOf = (operation: Operation, resolve: Resolver): ReadonlyMap<string, Response> => new Map(Object.entries(object(operation.said.responses)).map(([status, response]) =>
    [status, { place: `${operation.id} ${status}`, shared: sharedAs('response', response), said: resolved(response, resolve) }]));

/** The schema of what an operation answers with a status, its references followed: false where it answers nothing so. */
type Roots = (operation: string, status: string) => JsonObject | false;

function rootsOf(document: JsonObject): Roots {
    const [operations, resolve] = [operationsOf(document), resolverOf(document)];
    return (id, status) => {
        const operation = operations.get(id);
        const response = operation === undefined ? undefined : responsesOf(operation, resolve).get(status);
        return response !== undefined && nodeOf(answerOf(response.said).schema, resolve);
    };
}

function heldOf(operation: Operation, resolve: Resolver): ReadonlyMap<string, Held> {
    const held: Held[] = [];
    const { said, id } = operation;
    for (const given of objects(said.parameters)) {
        const parameter = resolved(given, resolve);
        const name = String(parameter.name);
        const place = `${id} ${parameter.in === 'query' ? `?${name}` : parameter.in === 'path' ? `{${name}}` : name}`;
        held.push({ side: 'request', kind: 'input', of: String(parameter.in), place, shared: sharedAs('parameter', given), name, schema: parameter.schema, required: parameter.required === true, rest: without(parameter, 'name', 'in', 'schema', 'required') });
    }
    const body = resolved(said.requestBody, resolve);
    for (const [media, content] of Object.entries(object(body.content))) {
        held.push({ side: 'request', kind: 'body', of: 'request', place: `${id} body`, shared: sharedAs('body', said.requestBody), name: media, schema: object(content).schema, required: body.required === true, rest: { ...without(body, 'content', 'required'), ...without(content, 'schema') } });
    }
    if (typeof said['x-gb-sealed-payload'] === 'string') held.push({ side: 'request', kind: 'sealed', of: 'request', place: `${id} sealed body`, shared: null, name: 'x-gb-sealed-payload', schema: { $ref: said['x-gb-sealed-payload'] }, required: true, rest: {} });
    for (const [status, { place, shared, said: response }] of responsesOf(operation, resolve)) {
        for (const [media, content] of Object.entries(object(response.content))) held.push({ side: 'answer', kind: 'answer', of: status, place, shared, name: media, schema: object(content).schema, required: true, rest: without(content, 'schema') });
        if (isObject(response['x-gb-reply'])) held.push({ side: 'answer', kind: 'plaintext', of: status, place, shared, name: 'x-gb-reply', schema: response['x-gb-reply'].plaintext, required: true, rest: {} });
        for (const [name, header] of Object.entries(object(response.headers))) {
            const said = resolved(header, resolve);
            held.push({ side: 'answer', kind: 'header', of: status, place: `${place} ${name}`, shared: sharedAs('header', header) ?? (shared === null ? null : `${shared} ${name}`), name, schema: said.schema, required: false, rest: without(said, 'schema') });
        }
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

/** Who says what of the command line and of the tools: `of` names the operations a command or a tool is of, whose promise is its own. */
type Teller = { readonly findings: Findings; readonly of: (operations: readonly string[]) => Say; readonly answered: ReadonlySet<string> };

/** Every difference between the last release's documents and the tree's. */
export function compareDocuments(before: Documents, after: Documents): readonly Finding[] {
    const findings = new Findings();
    const answered = new Set<string>();
    for (const plane of ['core', 'edge'] as const) {
        const reach = reachOf(before[plane]);
        for (const key of reach.keys()) if (key.startsWith('answer ')) answered.add(key.slice('answer '.length));
        compareOpenapi(before[plane], after[plane], reach, findings);
    }
    compareRefusals(before.problems, after.problems, findings);
    const teller: Teller = { findings, answered, of: (operations) => (rule, place, detail = '', names = [place], marks = []) => findings.add({ rule, place, detail, names, operations, marks }) };
    const [answers, later] = [before.core, after.core].map(rootsOf) as [Roots, Roots];
    compareCommands(before.cli, after.cli, teller, (operation, status) => {
        const [was, is] = [answers(operation, status), later(operation, status)];
        return was === false || is === false ? [] : Object.keys(membersOf(is)).filter((name) => !has(membersOf(was), name) && !refuses(was, name));
    });
    compareTools(before.mcp, after.mcp, teller);
    return findings.all();
}

function compareOpenapi(before: JsonObject, after: JsonObject, reachBefore: ReturnType<typeof reachOf>, findings: Findings): void {
    const [a, b] = [operationsOf(before), operationsOf(after)];
    const reachAfter = reachOf(after);
    const [read, carried] = [new Set<string>(), new Set<string>()];
    const say: Say = (rule, place, detail = '', names = [detail === '' ? place : detail]) => findings.add({ rule, place, detail, names, operations: [], marks: [] });
    const [resolveBefore, resolveAfter] = [resolverOf(before), resolverOf(after)];
    // `carries`: that the schema is of what an encrypted answer travels in, of which nothing may change but its words and what is declared tighter.
    const reading = (id: string, side: Side, carries: boolean): Reading => ({
        before: resolveBefore, after: resolveAfter, side, printed: null, holder: id, read: carries ? carried : read,
        say: ({ rule: found, place, detail: said, names, marks }: Found) => {
            const rule = carries && !['words', 'declared'].includes(RULES[found].verdict) ? 'answer.envelope' : found;
            const detail = under(rule, found, said);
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
        else compareOperation(operation, later, (side, carries = false) => reading(id, side, carries), (rule, place, detail = '', names = namesOf(later), marks = []) => findings.add({ rule, place, detail, names, operations: [id], marks }));
    }
    // What a path says beside its operations, an input of them all or a server of its own.
    const [paths, later] = [object(before.paths), object(after.paths)];
    for (const path of new Set([...Object.keys(paths), ...Object.keys(later)])) {
        const besides = (item: Json | undefined): JsonObject => Object.fromEntries(Object.entries(object(item)).filter(([, said]) => !isObject(said) || typeof said.operationId !== 'string'));
        const [beside, others] = [besides(paths[path]), besides(later[path])];
        for (const part of new Set([...Object.keys(beside), ...Object.keys(others)])) parts(say, 'document.other', path, part, beside[part], others[part]);
    }
    for (const part of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (part === 'paths' || part === 'components') continue;
        if (part !== 'info') {
            parts(say, 'document.other', "a document's root", part, before[part], after[part]);
            continue;
        }
        const [was, is] = [object(before.info), object(after.info)];
        if (!jeq(was.version, is.version)) say('number', 'info.version', `${String(was.version)} is ${String(is.version)}`);
        if (!jeq({ ...was, version: null }, { ...is, version: null })) say('words', "a document's root", part);
    }
    // The components an operation holds are read where it holds them.
    const [components, others] = [object(before.components), object(after.components)];
    for (const kind of new Set([...Object.keys(components), ...Object.keys(others)])) if (!HELD.has(kind)) parts(say, 'document.other', 'the components', kind, components[kind], others[kind]);
    const [schemes, asked] = [object(components.securitySchemes), object(others.securitySchemes)];
    for (const name of new Set([...Object.keys(schemes), ...Object.keys(asked)])) parts(say, 'operation.requirement', 'the security schemes', name, schemes[name], asked[name]);
}

/** The components read through the operations that hold them, and the security schemes, each by its name. */
const HELD = new Set(['schemas', 'parameters', 'responses', 'headers', 'requestBodies', 'securitySchemes']);

/** What the changelog may call an operation: its id, its path, its command and its tool. */
const namesOf = ({ id, method, path, said }: Operation): readonly string[] => [id, path, `${method.toUpperCase()} ${path}`, ...[said['x-gb-cli'], said['x-gb-mcp']].filter((name): name is string => typeof name === 'string')];

function compareOperation(before: Operation, after: Operation, reading: (side: Side, carries?: boolean) => Reading, say: Say): void {
    const { id, said: a } = before;
    const { said: b } = after;
    const [ra, rb] = [reading('request').before, reading('request').after];
    if (before.method !== after.method || before.path !== after.path) say('operation.moved', id, `${before.method.toUpperCase()} ${before.path} is ${after.method.toUpperCase()} ${after.path}`);
    if (a.deprecated !== b.deprecated) say(b.deprecated === true ? 'operation.deprecated' : 'operation.undeprecated', id);
    const [was, is] = [a['x-gb-stability'], b['x-gb-stability']];
    if (was !== is) say(is === 'stable' ? 'operation.stable' : is === 'preview' ? 'operation.preview' : 'operation.requirement', id, `x-gb-stability, ${String(was)} is ${String(is)}`, ['x-gb-stability', String(is), ...namesOf(after)]);

    const [answers, answered] = [responsesOf(before, ra), responsesOf(after, rb)];
    const [one, other] = [heldOf(before, ra), heldOf(after, rb)];
    // What a response holds more or less of is the response's own change where the operations share it, and else the operation's.
    const within = (held: Held): string => (held.side === 'request' ? held.place : `${placeOf(answers.get(held.of), answered.get(held.of))}${held.kind === 'header' ? ` ${held.name}` : ''}`);
    for (const [key, held] of other) {
        const known = one.get(key);
        if (known !== undefined) {
            const place = placeOf(known, held);
            if (held.side === 'request' && known.required !== held.required) say(held.required ? 'request.member.required' : 'request.member.optional', place, '', [held.name]);
            for (const part of new Set([...Object.keys(known.rest), ...Object.keys(held.rest)])) {
                if (part !== 'deprecated') parts(say, 'operation.requirement', place, part, known.rest[part], held.rest[part]);
                else if (!jeq(known.rest[part], held.rest[part])) say('schema.deprecated', place, '', [held.name]);
            }
            const carries = held.kind === 'answer' && [answers, answered].every((responses) => isObject(responses.get(held.of)?.said['x-gb-reply']));
            compareSchemas(reading(held.side, carries), known.schema, held.schema, { text: place, names: held.kind === 'input' || held.kind === 'header' ? [held.name] : namesOf(after), component: null });
        } else if (held.kind === 'input' || (held.kind === 'body' && !isObject(a.requestBody))) say(held.required ? 'request.member.more.required' : 'request.member.more', held.place, '', [held.name]);
        else if (held.side === 'answer' && !answers.has(held.of)) continue;     // a status more, said below
        else if (held.kind === 'header') say('operation.header.more', within(held), '', [held.name]);
        else if (held.kind === 'body' || held.kind === 'answer') say('operation.media.more', within(held), held.name, [held.name]);
        else say('operation.requirement', within(held), `${held.name} ${changed(undefined, held.schema)}`, [held.name]);
    }
    for (const [key, held] of one) {
        if (other.has(key) || (held.side === 'answer' && !answered.has(held.of))) continue;
        if (held.kind === 'input') say('request.member.less', held.place, '', [held.name]);
        else if (held.kind === 'header') say('operation.header.less', within(held), '', [held.name]);
        else if (held.kind === 'body' || held.kind === 'answer') say('operation.media.less', within(held), held.name, [held.name]);
        else say('operation.requirement', within(held), `${held.name} ${changed(held.schema, undefined)}`, [held.name]);
    }

    const [refusals, later] = [texts(a['x-gb-errors']), texts(b['x-gb-errors'])];
    codes(say, id, refusals, later);
    for (const status of new Set([...answers.keys(), ...answered.keys()])) {
        const [x, y] = [answers.get(status)?.said, answered.get(status)?.said];
        const success = /^[23]/.test(status);
        if (x === undefined || y === undefined) {
            // A refusal's status is its codes' own: said by itself only where no code explains it.
            if (success) say(x === undefined ? 'operation.success.more' : 'operation.success.less', id, status, [status], y === undefined ? [] : [mark(y, 'any')]);
            else if (jeq(refusals as Json, later as Json)) say(x === undefined ? 'refusal.more' : 'refusal.less', id, status, [status]);
            continue;
        }
        const place = placeOf(answers.get(status), answered.get(status));
        const wire = (response: JsonObject): Json => (isObject(response['x-gb-reply']) ? { ...response['x-gb-reply'], plaintext: null } : null);
        if (x['x-gb-reply'] !== undefined && y['x-gb-reply'] !== undefined) parts(say, 'operation.requirement', place, 'x-gb-reply', wire(x), wire(y));
        codes(say, place, texts(x['x-gb-errors']), texts(y['x-gb-errors']));
        for (const part of new Set([...Object.keys(x), ...Object.keys(y)])) if (!['content', 'headers', 'x-gb-reply', 'x-gb-errors'].includes(part)) parts(say, 'document.other', place, part, x[part], y[part]);
    }
    for (const list of ['x-gb-fields', 'x-gb-fields-always', 'x-gb-fields-asked']) {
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
    // Two windows that differ in how long they are, and in nothing else, are longer or shorter; any other two, a person's to read.
    if (isObject(window) && isObject(other) && [window, other].every(({ seconds }) => typeof seconds === 'number') && jeq(without(window, 'seconds'), without(other, 'seconds'))) say(Number(other.seconds) > Number(window.seconds) ? 'operation.window.longer' : 'operation.window.shorter', id, `${String(window.seconds)} seconds are ${String(other.seconds)}`);
    else parts(say, 'operation.requirement', id, 'x-gb-idempotency-window', window, other);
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

/** What a line of usage takes under one name: a flag's own, or an argument's place, whose name in the line is words. */
export type Taken = {
    readonly said: string;
    /** Whether a line must give it, which it need not within brackets. */
    readonly required: boolean;
    /** What follows a flag: no value, any, or one of a closed list, `<a|b>`; an argument is a value itself. */
    readonly value: 'none' | 'any' | readonly string[];
    /** What the line writes for the value, `<id>`: words, but where the other line's list holds it, a list of one. */
    readonly word: string;
    /** Whether one value may be several, `<id>,...`, and whether a line may give it again, `[--space <id>]...`. */
    readonly several: boolean;
    readonly again: boolean;
    /** What a line gives in its place, and never with it: `[--all | --one <id>]`. */
    readonly instead: readonly string[];
    /** What a line that gives it gives as well, itself among them, and may leave out with it: `--a` and `--b` of `[--a [--b]]`, for `--b`. */
    readonly needs: readonly string[];
};

/** What a line of usage takes, each flag by its name and each argument by its place. */
export function usageOf(usage: Json | undefined): ReadonlyMap<string, Taken> {
    const taken = new Map<string, { -readonly [Part in keyof Taken]: Taken[Part] }>();
    // Each bracket still open, and the line itself: the names of each of its choices, and of them those that stand in no bracket within it.
    type Choice = { readonly names: string[]; readonly own: string[] };
    const open: Choice[][] = [[{ names: [], own: [] }]];
    const close = (again: boolean): void => {
        const choices = open.pop() as Choice[];
        for (const [at, { names, own }] of choices.entries()) {
            for (const name of names) {
                const one = taken.get(name) as { again: boolean; instead: readonly string[]; needs: readonly string[] };
                one.again ||= again;
                one.instead = [...one.instead, ...choices.flatMap((others, other) => (other === at ? [] : others.names))].sort();
                // What the line itself holds it gives whatever else it does, and asks of no name by itself.
                if (open.length > 0) one.needs = [...one.needs, ...own].sort();
            }
        }
        open.at(-1)?.at(-1)?.names.push(...choices.flatMap(({ names }) => names));
    };
    let [flag, places]: [string | null, number] = [null, 0];
    for (const [token, value, several] of String(usage ?? '').matchAll(/\[|\](?:\.\.\.)?|\||--[\w-]+|<([^>]*)>(,\.\.\.)?|[^\s[\]|<>]+/g)) {
        const after = flag;
        flag = null;
        if (token === '[') open.push([{ names: [], own: [] }]);
        else if (token.startsWith(']') && open.length > 1) close(token !== ']');
        else if (token === '|') open.at(-1)?.push({ names: [], own: [] });
        else if (value !== undefined && after !== null) Object.assign(taken.get(after) as object, { value: value.includes('|') ? value.split('|').sort() : 'any', word: value, several: several !== undefined });
        else if (value !== undefined || token.startsWith('--')) {
            const name = value === undefined ? token : `argument ${++places}`;
            if (value === undefined) flag = name;
            taken.set(name, { said: value === undefined ? token : `<${value}>`, required: open.length === 1, value: value === undefined ? 'none' : value.includes('|') ? value.split('|').sort() : 'any', word: value ?? '', several: several !== undefined, again: false, instead: [], needs: [] });
            for (const names of Object.values(open.at(-1)?.at(-1) as Choice)) names.push(name);
        }
    }
    close(false);
    return taken;
}

/** The two lines of a command: what it no longer takes, what it takes more, and what it must be given. */
function compareUsage(say: Say, command: string, was: ReadonlyMap<string, Taken>, is: ReadonlyMap<string, Taken>): void {
    for (const [name, y] of is) {
        const x = was.get(name);
        const more = (what: string) => say('command.flag.more', command, what, [y.said]);
        const less = (what: string) => say('command.flag.less', command, what, [y.said]);
        if (x === undefined) {
            if (y.required) say('command.flag.required', command, y.said, [y.said]);
            else more(y.said);
            continue;
        }
        if (x.required !== y.required) say(y.required ? 'command.flag.required' : 'command.flag.optional', command, y.said, [y.said]);
        const listOf = (one: Taken, other: Taken): Taken['value'] => (one.value === 'any' && typeof other.value === 'object' && other.value.includes(one.word) ? [one.word] : one.value);
        const [taken, takes] = [listOf(x, y), listOf(y, x)];
        if (typeof taken === 'object' && typeof takes === 'object') {
            for (const value of takes) if (!taken.includes(value)) more(`${y.said} ${value}`);
            for (const value of taken) if (!takes.includes(value)) less(`${y.said} ${value}`);
        } else if (typeof taken === 'object' && takes === 'any') more(`${y.said} with any value`);
        else if (taken !== takes) less(`${y.said} ${taken === 'none' ? 'with no value' : 'with any value'}`);
        for (const [part, what] of [['several', 'with several values at once'], ['again', 'given again']] as const) if (x[part] !== y[part]) (y[part] ? more : less)(`${y.said} ${what}`);
        // What a line that gives it must give as well now, or no longer must: but what every line gave, or gives, whatever else it does.
        const named = (names: readonly string[]): string => names.map((third) => is.get(third)?.said).join(', ');
        const asked = y.needs.filter((third) => !x.needs.includes(third) && was.get(third)?.required !== true);
        if (asked.length > 0) less(`${y.said} without ${named(asked)}`);
        const spared = x.needs.filter((third) => !y.needs.includes(third) && is.get(third)?.required === false);
        if (spared.length > 0) more(`${y.said} without ${named(spared)}`);
        // Two that a line gave together, or may give together now: said once, by the first of them.
        const beside = (one: Taken, other: Taken, line: ReadonlyMap<string, Taken>): readonly string[] => one.instead.filter((third) => third > name && !other.instead.includes(third) && line.has(third));
        for (const third of beside(y, x, was)) less(`${y.said} beside ${is.get(third)?.said}`);
        for (const third of beside(x, y, is)) more(`${y.said} beside ${is.get(third)?.said}`);
    }
    for (const [name, { said }] of was) if (!is.has(name)) say('command.flag.less', command, said, [said]);
}

const byName = (list: Json | undefined, nameOf: (one: JsonObject) => string): ReadonlyMap<string, JsonObject> => new Map(objects(list).map((one) => [nameOf(one), one]));

/** `came`: the members an operation answers with a status, and neither did in the last release nor refused. */
function compareCommands(before: JsonObject, after: JsonObject, teller: Teller, came: (operation: string, status: string) => readonly string[]): void {
    const line = teller.of([]);
    for (const list of ['commands', 'localCommands']) {
        const [a, b] = [before[list], after[list]].map((commands) => byName(commands, (command) => String(command.command))) as [ReadonlyMap<string, JsonObject>, ReadonlyMap<string, JsonObject>];
        const operationsIn = ({ operationId }: JsonObject): readonly string[] => (typeof operationId === 'string' ? [operationId] : []);
        for (const [name, command] of b) if (!a.has(name)) teller.of(operationsIn(command))('command.more', name);
        for (const [name, was] of a) {
            const is = b.get(name);
            const operations = operationsIn(was);
            const say = teller.of(operations);
            if (is === undefined) {
                say('command.less', name);
                continue;
            }
            const [taken, takes] = [usageOf(was.usage), usageOf(is.usage)];
            compareUsage(say, name, taken, takes);
            // The same line in other words, an argument by another name or a flag in another place.
            const plain = (line: ReadonlyMap<string, Taken>): Json => Object.fromEntries([...line].map(([one, { said, word, ...rest }]) => [one, rest])) as unknown as Json;
            if (was.usage !== is.usage && jeq(plain(taken), plain(takes))) say('words', name, 'usage');
            const [outputs, others] = [was.outputs, is.outputs].map((said) => byName(said, (output) => String(output.status))) as [ReadonlyMap<string, JsonObject>, ReadonlyMap<string, JsonObject>];
            for (const status of new Set([...outputs.keys(), ...others.keys()])) {
                const [x, y] = [outputs.get(status), others.get(status)];
                parts(say, 'command.other', name, `outputs ${status}`, x && without(x, 'stdout'), y && without(y, 'stdout'));
                const place: Place = { text: `${name} output`, names: [name], component: null };
                // The last release's CLI held an answer whose secret it does not print to a schema of its own: it refuses the whole for a member
                // its SDK took, whatever the new one prints of it.
                const refused = x?.kind === 'projection' ? operations.flatMap((operation) => came(operation, status)) : [];
                for (const member of refused) say('answer.member.more', `${place.text}.${member}`, '', [member]);
                const own = ownReading(teller, object(x?.stdout), object(y?.stdout), 'answer', name, operations, refused.map((member) => `${place.text}.${member}`));
                if (x?.stdout !== undefined || y?.stdout !== undefined) compareSchemas(own, x?.stdout, y?.stdout, place);
            }
            for (const member of new Set([...Object.keys(was), ...Object.keys(is)])) if (!['usage', 'outputs'].includes(member)) parts(say, 'command.other', name, member, was[member], is[member]);
        }
    }
    const [stores, others] = [before, after].map(({ stores: kinds }) => Object.keys(object(kinds)).sort()) as [string[], string[]];
    if (!jeq(stores, others)) line('command.other', 'the command line', `stores ${changed(stores, others)}`, ['stores']);
    else if (!jeq(before.stores, after.stores)) line('words', 'the command line', 'stores');
    for (const part of new Set([...Object.keys(before), ...Object.keys(after)])) if (!['commands', 'localCommands', 'stores'].includes(part)) parts(line, 'document.other', 'cli.json', part, before[part], after[part]);
}

function compareTools(before: JsonObject, after: JsonObject, teller: Teller): void {
    const say = teller.of([]);
    const nameOf = (tool: JsonObject): string => `${String(tool.name)} (${String(tool.server)})`;
    const operationsIn = (tool: JsonObject): readonly string[] => objects(tool.operations).map(({ operationId }) => String(operationId));
    const [a, b] = [byName(before.tools, nameOf), byName(after.tools, nameOf)];
    for (const [name, tool] of b) if (!a.has(name)) teller.of(operationsIn(tool))('tool.more', name, '', [String(tool.name)]);
    for (const [name, was] of a) {
        const is = b.get(name);
        const operations = operationsIn(was);
        const tell = teller.of(operations);
        if (is === undefined) {
            tell('tool.less', name, '', [String(was.name)]);
            continue;
        }
        for (const [member, side] of [['inputSchema', 'request'], ['outputSchema', 'answer']] as const) {
            // An answer that says nothing of itself is no longer held to anything by the host: a person reads who took it for a schema.
            if (is[member] === undefined) parts(tell, 'tool.other', name, member, was[member], undefined);
            else compareSchemas(ownReading(teller, object(was[member]), object(is[member]), side, String(was.name), operations), was[member], is[member], { text: `${name} ${side === 'request' ? 'input' : 'output'}`, names: [String(was.name)], component: null });
        }
        for (const member of new Set([...Object.keys(was), ...Object.keys(is)])) if (!['inputSchema', 'outputSchema'].includes(member)) parts(tell, 'tool.other', name, member, was[member], is[member]);
    }
    const revisions = (document: JsonObject): readonly string[] => (Array.isArray(document.protocolVersion) ? texts(document.protocolVersion) : [String(document.protocolVersion)]);
    for (const revision of revisions(after)) if (!revisions(before).includes(revision)) say('tool.protocol.more', 'the MCP servers', revision, [revision]);
    for (const revision of revisions(before)) if (!revisions(after).includes(revision)) say('tool.protocol.less', 'the MCP servers', revision, [revision]);
    for (const part of new Set([...Object.keys(before), ...Object.keys(after)])) if (!['tools', 'protocolVersion'].includes(part)) parts(say, 'document.other', 'mcp.json', part, before[part], after[part]);
}

/**
 * The reading of a schema that stands whole where it is, a tool's or a command's, whose answers no reader of the last release holds to
 * one. A change of a component its operation holds too is the operation's, said there; and what the tool says more of one that an
 * operation answers, and the operation does not, is how it is declared. `told`: the places of members already said to come.
 */
function ownReading({ findings, answered }: Teller, before: JsonObject, after: JsonObject, side: Side, name: string, operations: readonly string[], told: readonly string[] = []): Reading {
    return {
        before: resolverOf(before), after: resolverOf(after), side, printed: side === 'answer' ? answered : null, holder: name, read: new Set(),
        say: ({ rule, place, detail, names }) => {
            const more = side === 'answer' && place.component !== null && answered.has(place.component) && ['grows', 'adds'].includes(RULES[rule].verdict);
            const own = more ? 'output.declared' : printed(rule);
            if (place.component !== null && (findings.has({ rule, place: place.text, detail }) || (own === 'output.declared' && findings.components.has(place.component)))) return;
            if (own === 'output.more' && place.component === null && told.includes(place.text)) return;
            findings.add({ rule: own, place: place.component === null ? place.text : `${name}: ${place.text}`, detail: under(own, rule, detail), names, operations, marks: [] });
        },
    };
}
