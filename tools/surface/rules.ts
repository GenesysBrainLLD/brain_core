// The gate's semantic rules on one source: the declaration's JSON form, or one emitted document. The rules S, a-k, R and
// P, each printing the line its negative controls (tools/surface/variants/) expect, so that each control is red here for
// its own reason; a rule its line does not explain says why beside it.
//
// THE UNITS BUILT. A source is checked as of a set of units: the declaration and the arrival's documents as of every unit
// (the surface the units build towards), the served document as of the units built. A rule a unit brings -- the request
// proof, the closure of a compromise, the session's use -- holds only once it is built. So the served document is held to
// the rules in force, and the declaration to all of them.

import { NOT_ON_THE_WIRE, PROBLEMS } from '../../packages/surface/src/problems.ts';
import { UNITS } from '../../packages/surface/src/model.ts';
import {
    checkSchema, deref, has, isInt, isNone, isNum, isObject, isSecretStringType, jeq, own, pyRepr, pyStr, pyTruthy, refCycle, resolverOf, saysSomething, sortedByStr, TooDeep,
    validate, type Json, type JsonObject, type Report, type Resolver,
} from './jsonSchema.ts';
import {
    ADMIN_WRITES, ADOPTION, B64URL_43, BOUND_SCHEMES, CONTENT_OPS, CONTENT_REPLY_OPS, CREDENTIAL, DATA_PLANE_OPS, DELEGATION_COST, EDGE_CONSENT,
    EDGE_TOKENS, FILE_FLAG, HISTORY_OPS, IDEMPOTENCY, IDEMPOTENCY_EXEMPT, IDEMPOTENT_CREATIONS, JOB_FIELDS, JOB_FIELDS_ASKED, JOB_RETENTION_SECONDS, LATER_STAGE_FIELDS,
    JOB_STATUS_OPS, JWE_COMPACT_EMPTY_KEY, MASKED_INPUT_OPS, METHODS, NEVER_FIELDS_OF_A_JOB, NO_CREDENTIAL_OPS, OAUTH_OPS, OP_EXTENSIONS,
    PAGES, PLANES, PLANE_SCHEMES, PROOF, READ_HEADERS, RENDERED_PROFILE, REPEATABLE_WRITES, REPLY_PROFILE, RESPONSE_ROLES, ROLE_TABLE, ROTATION, SAFE_OPS, SECRET_OPS,
    SESSION_ROLE_BEFORE_USE, SESSION_USE, SESSION_USE_OF, STABILITY, STORE_KINDS, TOOL_NAME, WINDOW_BASIS, isSecretName,
    type ResponseRole,
} from './roles.ts';

/** The worker's outcomes the job's schema is checked against (tools/surface/workerOutcomes.ts). */
export type WorkerOutcomes = {
    readonly closedSets: {
        readonly pendingStates: readonly string[];
        readonly finishedStates: readonly string[];
        readonly maxAttempts: number;
        readonly abandonReasons: readonly string[];
        readonly refusalReasons: readonly string[];
    };
    readonly branches: ReadonlyArray<{ readonly id: string; readonly state: string; readonly site: string; readonly outcome: Json }>;
    readonly negative: ReadonlyArray<{ readonly id: string; readonly state: string; readonly outcome: Json; readonly why: string }>;
};

/** The units a source is checked as of: null for every unit, the arrival. */
export type Units = ReadonlySet<string> | null;

export const builtIn = (units: Units, unit: string): boolean => units === null || units.has(unit);

/** The declaration, or one OpenAPI document: its operations as (method, path, op), and its root for pointers. */
export class Source {
    readonly name: string;
    readonly root: JsonObject;
    readonly kind: 'declaration' | 'openapi';
    readonly resolve: Resolver;
    readonly components: JsonObject;
    readonly ops: Array<[string, string, Json]>;

    constructor(name: string, root: JsonObject, kind: 'declaration' | 'openapi') {
        this.name = name;
        this.root = root;
        this.kind = kind;
        this.resolve = resolverOf(root);
        this.components = isObject(root.components) ? root.components : {};
        this.ops = [];
        if (kind === 'declaration') {
            for (const o of Array.isArray(root.operations) ? root.operations : []) {
                const op = isObject(o) ? o : {};
                this.ops.push([String(op.method ?? '').toLowerCase(), String(op.path ?? ''), o]);
            }
        } else {
            for (const [path, item] of Object.entries(isObject(root.paths) ? root.paths : {})) {
                for (const [method, o] of Object.entries(isObject(item) ? item : {})) {
                    if ((METHODS as readonly string[]).includes(method)) this.ops.push([method, path, o]);
                }
            }
        }
    }
}

export function planeOf(op: JsonObject): [string | null, boolean] {
    const plane = op['x-gb-plane'];
    if (typeof plane === 'string' && PLANES.has(plane)) return [plane, true];
    if (!('x-gb-plane' in op) && op['x-gb-stability'] === 'internal') return ['internal', false];
    const names = schemeNames(op);
    if (names.size > 0 && [...names].every((n) => n === 'edgeToken')) return ['edge', false];
    if (names.size > 0 && [...names].every((n) => BOUND_SCHEMES.has(n))) return ['core', false];
    return [null, false];
}

export function schemeNames(op: JsonObject): Set<string> {
    const names = new Set<string>();
    for (const requirement of Array.isArray(op.security) ? op.security : []) if (isObject(requirement)) for (const name of Object.keys(requirement)) names.add(name);
    return names;
}

export function paramsOf(src: Source, op: JsonObject): JsonObject[] {
    const out: JsonObject[] = [];
    for (const p of Array.isArray(op.parameters) ? op.parameters : []) {
        const q = isObject(p) ? deref(p, src.resolve) : undefined;
        if (isObject(q)) out.push(q);
    }
    return out;
}

export function findParam(src: Source, op: JsonObject, name: string, where: string): JsonObject | null {
    return paramsOf(src, op).find((p) => p.name === name && p.in === where) ?? null;
}

export function successResponses(src: Source, op: JsonObject): Array<[string, JsonObject]> {
    const out: Array<[string, JsonObject]> = [];
    for (const [status, response] of Object.entries(isObject(op.responses) ? op.responses : {})) {
        if (status.startsWith('2')) {
            const r = deref(response, src.resolve);
            out.push([status, isObject(r) ? r : {}]);
        }
    }
    return out.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

export function responseSchemas(response: JsonObject): Array<[string, Json | undefined]> {
    return Object.entries(isObject(response.content) ? response.content : {}).filter(([, mt]) => isObject(mt)).map(([media, mt]) => [media, (mt as JsonObject).schema]);
}

// THE VISITS ARE COMPLETE. Each walk of a schema here ends where the schema ends, or at a `$ref` it has already followed,
// never at a depth: cut at one, it answers what it saw as the whole, and a property, a required name, a value, an
// alternative, a reason or a secret below the cut passes the check that looks for it. Each runs on an explicit stack, so
// that a deep schema is read and not a RangeError; a walk whose answer is a union ends at a `$ref` followed anywhere, one
// whose answer depends on the way to a node (a secret's label, an alternative, a single value) at one followed on that way.

/**
 * `node` with its `$ref` followed, each recorded in `followed`: undefined when the chain meets one recorded already --
 * a node visited, or being visited above, which adds nothing new to a union -- or one that does not resolve.
 */
function unvisited(node: Json | undefined, resolve: Resolver, followed: Set<string>): Json | undefined {
    let at = node;
    while (isObject(at) && typeof at.$ref === 'string') {
        if (followed.has(at.$ref)) return undefined;
        followed.add(at.$ref);
        at = resolve(at.$ref);
    }
    return at;
}

/** `object[key] = value` as a member of the object's own, whatever the key: `__proto__` too, which an assignment takes for the prototype. */
function put(object: JsonObject, key: string, value: Json): void {
    Object.defineProperty(object, key, { value, writable: true, enumerable: true, configurable: true });
}

/** Pushes `items` on `stack` so that they are taken in their order: a walk on a stack visits them as a recursion would. */
function pushInOrder<T>(stack: T[], items: readonly T[]): void {
    for (let i = items.length - 1; i >= 0; i--) stack.push(items[i]);
}

/**
 * The properties of an object schema at its top: its own, and those of its allOf, oneOf and anyOf members at every depth
 * of the compositions, each the first a walk in their order meets.
 */
export function topProperties(schema: Json | undefined, resolve: Resolver): JsonObject {
    const props: JsonObject = {};
    const followed = new Set<string>();
    const stack: Array<Json | undefined> = [schema];
    while (stack.length > 0) {
        const s = unvisited(stack.pop(), resolve, followed);
        if (!isObject(s)) continue;
        for (const [k, v] of Object.entries(isObject(s.properties) ? s.properties : {})) if (!has(props, k)) put(props, k, v);
        pushInOrder(stack, ['allOf', 'oneOf', 'anyOf'].flatMap((key) => (Array.isArray(s[key]) ? s[key] as Json[] : [])));
    }
    return props;
}

/** The names an object schema requires at its top: its own, and those of its allOf members at every depth. */
export function topRequired(schema: Json | undefined, resolve: Resolver): string[] {
    const req: string[] = [];
    const followed = new Set<string>();
    const stack: Array<Json | undefined> = [schema];
    let top = true;
    while (stack.length > 0) {
        const s = unvisited(stack.pop(), resolve, followed);
        if (!isObject(s)) continue;
        // the schema's own names as it lists them, a name it repeats repeated; a member's each once
        for (const r of (Array.isArray(s.required) ? s.required : []).filter((x): x is string => typeof x === 'string')) if (top || !req.includes(r)) req.push(r);
        top = false;
        pushInOrder(stack, Array.isArray(s.allOf) ? s.allOf : []);
    }
    return req;
}

/** The top properties with x-gb-secret, and those named like a secret without it. */
export function secretsOf(schema: Json | undefined, resolve: Resolver): [Set<string>, Set<string>] {
    const marked = new Set<string>();
    const unmarked = new Set<string>();
    for (const [name, sub] of Object.entries(topProperties(schema, resolve))) {
        const s = deref(sub, resolve);
        if (isObject(s) && s['x-gb-secret'] === true) marked.add(name);
        else if (isSecretName(name)) unmarked.add(name);
    }
    return [marked, unmarked];
}

export function isSecretString(node: Json | undefined): boolean {
    return isObject(node) && node['x-gb-secret'] === true && isSecretStringType(node.type);
}

/**
 * A secret's site: its path -- a property by its name (edge.token), an array's items with [] (credentials[]), a tuple's place by
 * its position (pair[1]), a map's values with .* (credentials.*), a member of a composition below a property with /allOf/0 --, its
 * level -- root (the schema itself, or a member of a composition at its top), top (a property of a root node) or nested --, its node.
 */
export type SecretSite = [label: string, level: 'root' | 'top' | 'nested', node: Json | undefined];

/**
 * Every x-gb-secret marker, and every property named like a secret without it, anywhere in a schema's tree, each at its
 * site: the marker looked at on the node visited, its $ref resolved first, whatever the way to it. At every depth: the
 * walk ends at a `$ref` already followed on the way to the node, nowhere else: a secret marked however deep is a site.
 */
export function secretWalk(schema: Json | undefined, resolve: Resolver): [SecretSite[], SecretSite[]] {
    const markers: SecretSite[] = [];
    const names: SecretSite[] = [];
    // A node to visit: its label, level and prefix, the $refs followed on the way to it, and, for a property, its name,
    // looked at as the visit is taken, so that each list is in the order a recursion fills it.
    type Visit = { readonly node: Json | undefined; readonly label: string; readonly level: SecretSite[1]; readonly prefix: string; readonly refs: ReadonlySet<string>; readonly name?: string };
    const stack: Visit[] = [{ node: schema, label: '', level: 'root', prefix: '', refs: new Set() }];
    while (stack.length > 0) {
        const { node: start, label, level, prefix, refs, name: property } = stack.pop() as Visit;
        if (property !== undefined) {
            const target = deref(start, resolve);
            if (isSecretName(property) && !(isObject(target) && target['x-gb-secret'] === true)) names.push([label, level, target]);
        }
        let node = start;
        let seen = refs;
        while (isObject(node) && typeof node.$ref === 'string' && !seen.has(node.$ref)) {
            seen = new Set([...seen, node.$ref]);
            node = resolve(node.$ref);
        }
        // a $ref already followed on the way: the walk has been there
        if (!isObject(node) || typeof node.$ref === 'string') continue;
        if ('x-gb-secret' in node) markers.push([label || '(the schema itself)', level, node]);
        const next: Visit[] = [];
        for (const [name, sub] of Object.entries(isObject(node.properties) ? node.properties : {})) {
            const subLabel = prefix ? `${prefix}.${name}` : name;
            next.push({ node: sub, label: subLabel, level: level === 'root' ? 'top' : 'nested', prefix: subLabel, refs: seen, name });
        }
        (Array.isArray(node.prefixItems) ? node.prefixItems : []).forEach((sub, i) => next.push({ node: sub, label: `${prefix}[${i}]`, level: 'nested', prefix: `${prefix}[${i}]`, refs: seen }));
        if (isObject(node.items)) next.push({ node: node.items, label: `${prefix}[]`, level: 'nested', prefix: `${prefix}[]`, refs: seen });
        if (isObject(node.additionalProperties)) {
            const lbl = prefix ? `${prefix}.*` : '*';
            next.push({ node: node.additionalProperties, label: lbl, level: 'nested', prefix: lbl, refs: seen });
        }
        for (const key of ['allOf', 'anyOf', 'oneOf']) {
            (Array.isArray(node[key]) ? node[key] as Json[] : []).forEach((sub, i) => {
                const member = prefix ? `${prefix}/${key}/${i}` : `${key}/${i}`;
                next.push({ node: sub, label: member, level: level === 'root' ? 'root' : 'nested', prefix, refs: seen });
            });
        }
        for (const [name, sub] of Object.entries(isObject(node.$defs) ? node.$defs : {})) {
            const lbl = prefix ? `${prefix}/$defs/${name}` : `$defs/${name}`;
            next.push({ node: sub, label: lbl, level: 'nested', prefix: lbl, refs: seen });
        }
        pushInOrder(stack, next);
    }
    return [markers, names];
}

export const deepSecretNames = (schema: Json | undefined, resolve: Resolver): Set<string> => new Set(secretWalk(schema, resolve)[1].map(([label]) => label));

export function replyOf(response: Json | undefined): JsonObject | null {
    const r = isObject(response) ? response['x-gb-reply'] : undefined;
    return isObject(r) ? r : null;
}

/** The response's content schemas, and the plaintext of its encrypted reply, which is what the client reads. */
export function payloadSchemas(response: JsonObject): Array<[string, string, Json | undefined]> {
    const out: Array<[string, string, Json | undefined]> = responseSchemas(response).map(([media, s]) => ['http', media, s]);
    const reply = replyOf(response);
    if (reply !== null && isObject(reply.plaintext)) out.push(['plaintext', 'application/json', reply.plaintext]);
    return out;
}

/** The members of a oneOf or an anyOf that is the whole schema, or null. */
function alternatives(s: JsonObject): Json[] | null {
    for (const key of ['oneOf', 'anyOf']) {
        const members = s[key];
        if (Array.isArray(members) && members.length > 0 && Object.keys(s).every((k) => k === key || k === 'description' || k === 'title')) return members;
    }
    return null;
}

/**
 * The alternatives of a response's schema: the members of a oneOf or an anyOf that is the whole schema, split again at every
 * depth, so that no encrypted reply however deep is an alternative in clear; each as written, its `$ref` unresolved. A member
 * back at a `$ref` split on its way adds none; a chain of `$ref` back to itself names no schema, one alternative as one unresolved.
 */
export function branches(schema: Json | undefined, resolve: Resolver): Array<Json | undefined> {
    const out: Array<Json | undefined> = [];
    const stack: Array<readonly [Json | undefined, ReadonlySet<string>]> = [[schema, new Set()]];
    while (stack.length > 0) {
        const [node, refs] = stack.pop() as readonly [Json | undefined, ReadonlySet<string>];
        let s = node;
        let seen = refs;
        const chain = new Set<string>();
        let back = false;
        while (isObject(s) && typeof s.$ref === 'string') {
            if (chain.has(s.$ref)) {
                s = undefined;
                break;
            }
            if (seen.has(s.$ref)) {
                back = true;
                break;
            }
            chain.add(s.$ref);
            seen = new Set([...seen, s.$ref]);
            s = resolve(s.$ref);
        }
        if (back) continue;
        const members = isObject(s) ? alternatives(s) : null;
        if (members === null) out.push(node);
        else pushInOrder(stack, members.map((sub) => [sub, seen] as const));
    }
    return out;
}

/** The encrypted reply of gbcrep/1, by its structure: an object with the only member reply, the compact JWE. */
export function isEncryptedReply(schema: Json | undefined, resolve: Resolver): boolean {
    const s = deref(schema, resolve);
    if (!isObject(s)) return false;
    const props = s.properties;
    if (s.type !== 'object' || s.additionalProperties !== false || !isObject(props) || !jeq(Object.keys(props).sort(), ['reply']) || !jeq(s.required, ['reply'])) return false;
    const r = deref(props.reply, resolve);
    return isObject(r) && r.type === 'string' && r.pattern === JWE_COMPACT_EMPTY_KEY;
}

/**
 * The encrypted reply of gbcrep/1 with the masker's rendering beside it (gbreply/1), by its structure: an object of the members reply,
 * the compact JWE, required, and rendered, its head and its piece, each a text and both required, no member more at either level.
 */
export function isRenderedReply(schema: Json | undefined, resolve: Resolver): boolean {
    const s = deref(schema, resolve);
    if (!isObject(s)) return false;
    const props = s.properties;
    if (s.type !== 'object' || s.additionalProperties !== false || !isObject(props) || !jeq(Object.keys(props).sort(), ['rendered', 'reply']) || !jeq(s.required, ['reply'])) return false;
    const r = deref(props.reply, resolve);
    const rendered = deref(props.rendered, resolve);
    const rp = isObject(rendered) ? rendered.properties : undefined;
    if (!(isObject(r) && r.type === 'string' && r.pattern === JWE_COMPACT_EMPTY_KEY) || !isObject(rendered) || rendered.additionalProperties !== false || !isObject(rp)
        || !jeq(Object.keys(rp).sort(), ['head', 'piece']) || !jeq([...(Array.isArray(rendered.required) ? rendered.required : [])].sort(), ['head', 'piece'])) return false;
    return ['head', 'piece'].every((name) => { const member = deref(rp[name], resolve); return isObject(member) && member.type === 'string'; });
}

/** The reply key, by its structure: a public JWK P-256 with kty EC, crv P-256, x and y of 43 characters, nothing else. */
export function isReplyKey(schema: Json | undefined, resolve: Resolver): boolean {
    const s = deref(schema, resolve);
    if (!isObject(s)) return false;
    const props = s.properties;
    const required = Array.isArray(s.required) ? [...s.required].sort() : [];
    if (s.additionalProperties !== false || !isObject(props) || !jeq(Object.keys(props).sort(), ['crv', 'kty', 'x', 'y'])
        || !jeq(required, ['crv', 'kty', 'x', 'y']) || (s.type ?? 'object') !== 'object') return false;
    const kty = deref(props.kty, resolve);
    const crv = deref(props.crv, resolve);
    if (!(isObject(kty) && kty.const === 'EC' && isObject(crv) && crv.const === 'P-256')) return false;
    return ['x', 'y'].every((c) => {
        const n = deref(props[c], resolve);
        return isObject(n) && n.type === 'string' && n.pattern === B64URL_43;
    });
}

type ReplySite = [status: string, media: string, kind: 'encrypted' | 'clear', schema: Json | undefined, reply: JsonObject | null];

export function replySites(src: Source, op: JsonObject): ReplySite[] {
    const out: ReplySite[] = [];
    for (const [status, response] of successResponses(src, op)) {
        const reply = replyOf(response);
        for (const [media, s] of responseSchemas(response)) {
            for (const b of branches(s, src.resolve)) {
                if (isEncryptedReply(b, src.resolve)) out.push([status, media, 'encrypted', b, reply]);
                else out.push([status, media, 'clear', b, null]);
            }
        }
    }
    return out;
}

type Signature = { top: Set<string>; secrets: Set<string>; consts: Record<string, Json>; replaced: Set<string> | null };

/**
 * The one value a schema admits, when it admits one alone: its const, an enum of one, the same one on every branch of an
 * anyOf or a oneOf, or one an allOf's part admits, at every depth, as zod writes a union of one literal (anyOf), a string and
 * the literal (allOf), and a union of unions (nested): a gbe_ in clear on the core is seen in each. A `$ref` cycle names none.
 */
function singleValue(schema: Json | undefined, resolve: Resolver): { readonly value: Json } | undefined {
    type Value = { readonly value: Json } | undefined;
    type Group = 'anyOf' | 'oneOf' | 'allOf';
    // Each schema met, in the order of a walk that takes a node before its members: what it answers by itself, or the
    // members it answers by, which come after it, so that the answers are made from the last to the first.
    type Met = { readonly s: JsonObject | undefined; value: Value; decided: boolean; readonly members: Record<Group, number[]> };
    const met: Met[] = [];
    const stack: Array<readonly [Json | undefined, ReadonlySet<string>, number, Group | null]> = [[schema, new Set(), -1, null]];
    while (stack.length > 0) {
        const [node, refs, parent, group] = stack.pop() as readonly [Json | undefined, ReadonlySet<string>, number, Group | null];
        let s = node;
        let seen = refs;
        while (isObject(s) && typeof s.$ref === 'string' && !seen.has(s.$ref)) {
            seen = new Set([...seen, s.$ref]);
            s = resolve(s.$ref);
        }
        const schemaMet = isObject(s) && typeof s.$ref !== 'string' ? s : undefined;
        const entry: Met = { s: schemaMet, value: undefined, decided: true, members: { anyOf: [], oneOf: [], allOf: [] } };
        if (parent >= 0 && group !== null) met[parent].members[group].push(met.length);
        met.push(entry);
        if (schemaMet === undefined) continue;
        if ('const' in schemaMet) entry.value = { value: schemaMet.const };
        else if (Array.isArray(schemaMet.enum) && schemaMet.enum.length === 1) entry.value = { value: schemaMet.enum[0] };
        else {
            entry.decided = false;
            const index = met.length - 1;
            pushInOrder(stack, (['anyOf', 'oneOf', 'allOf'] as const).flatMap((key) => (Array.isArray(schemaMet[key]) ? schemaMet[key] as Json[] : []).map((sub) => [sub, seen, index, key] as const)));
        }
    }
    for (let i = met.length - 1; i >= 0; i--) {
        const entry = met[i];
        if (entry.decided) continue;
        entry.value = undefined;
        for (const key of ['anyOf', 'oneOf'] as const) {
            const values = entry.members[key].map((m) => met[m].value);
            const [first] = values;
            if (first !== undefined && values.every((v) => v !== undefined && jeq(v.value, first.value))) {
                entry.value = first;
                break;
            }
        }
        if (entry.value === undefined) entry.value = entry.members.allOf.map((m) => met[m].value).find((v) => v !== undefined);
    }
    return met.length > 0 ? met[0].value : undefined;
}

export function signature(schema: Json | undefined, resolve: Resolver): Signature {
    const props = topProperties(schema, resolve);
    const secrets = new Set<string>();
    const consts: Record<string, Json> = {};
    for (const [name, sub] of Object.entries(props)) {
        const s = deref(sub, resolve);
        if (isObject(s)) {
            if (s['x-gb-secret'] === true) secrets.add(name);
            const single = singleValue(s, resolve);
            if (single !== undefined) consts[name] = single.value;
        }
    }
    let replaced: Set<string> | null = null;
    const r = 'replaced' in props ? deref(props.replaced, resolve) : undefined;
    if (isObject(r)) replaced = new Set(topRequired(r, resolve));
    return { top: new Set(Object.keys(props)), secrets, consts, replaced };
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((x) => b.has(x));

export function matchesRole(sig: Signature, role: ResponseRole): boolean {
    if (!sameSet(sig.top, role.top) || !sameSet(sig.secrets, role.secrets)) return false;
    for (const [name, value] of Object.entries(role.consts)) if (!(name in sig.consts) || !jeq(sig.consts[name], value)) return false;
    if (role.replaced !== undefined) return sig.replaced !== null && [...role.replaced].every((x) => (sig.replaced as Set<string>).has(x));
    return true;
}

const labelOf = (schema: Json | undefined): string => (isObject(schema) && typeof schema.$ref === 'string' ? schema.$ref : 'an inline schema');

/** Every object node of a JSON value, the value itself included. */
export function schemaNodes(node: Json | undefined): JsonObject[] {
    const out: JsonObject[] = [];
    const stack: Array<Json | undefined> = [node];
    while (stack.length > 0) {
        const n = stack.pop();
        if (isObject(n)) {
            out.push(n);
            stack.push(...Object.values(n));
        } else if (Array.isArray(n)) stack.push(...n);
    }
    return out;
}

/** Whether `schema` reaches the schema object `target` through $ref, properties, a tuple's places, items and the compositions. */
export function reaches(schema: Json | undefined, target: Json, resolve: Resolver, seen: Set<string> = new Set()): boolean {
    if (schema === target) return true;
    if (!isObject(schema)) return false;
    if ('$ref' in schema) {
        const ref = String(schema.$ref);
        if (seen.has(ref)) return false;
        seen.add(ref);
        return reaches(resolve(schema.$ref), target, resolve, seen);
    }
    const subs: Array<Json | undefined> = [...Object.values(isObject(schema.properties) ? schema.properties : {})];
    subs.push(...(Array.isArray(schema.prefixItems) ? schema.prefixItems : []));
    if (isObject(schema.items)) subs.push(schema.items);
    for (const key of ['allOf', 'oneOf', 'anyOf']) subs.push(...(Array.isArray(schema[key]) ? schema[key] as Json[] : []));
    return subs.some((s) => reaches(s, target, resolve, seen));
}

/** Every property name anywhere in a schema's tree, following $ref. */
export function propertyNames(schema: Json | undefined, resolve: Resolver, seen: Set<string> = new Set()): Set<string> {
    const names = new Set<string>();
    if (!isObject(schema)) return names;
    if ('$ref' in schema) {
        const ref = String(schema.$ref);
        if (!seen.has(ref)) {
            seen.add(ref);
            for (const n of propertyNames(resolve(schema.$ref), resolve, seen)) names.add(n);
        }
        return names;
    }
    for (const [name, sub] of Object.entries(isObject(schema.properties) ? schema.properties : {})) {
        names.add(name);
        for (const n of propertyNames(sub, resolve, seen)) names.add(n);
    }
    if (isObject(schema.items)) for (const n of propertyNames(schema.items, resolve, seen)) names.add(n);
    for (const key of ['prefixItems', 'allOf', 'oneOf', 'anyOf']) for (const sub of Array.isArray(schema[key]) ? schema[key] as Json[] : []) for (const n of propertyNames(sub, resolve, seen)) names.add(n);
    if (isObject(schema.additionalProperties)) for (const n of propertyNames(schema.additionalProperties, resolve, seen)) names.add(n);
    return names;
}

const sorted = (values: Iterable<string>): string[] => [...values].sort();
const repr = pyRepr;

/** A name without case, as HTTP compares a field's name: its ASCII letters folded (RFC 9110, 5.1). */
const foldCase = (name: string): string => name.replace(/[A-Z]/g, (c) => c.toLowerCase());

/** Values unique by JSON's equality, in their first order: a set of a member's values, never of their texts, so that 1 is not '1'. */
function distinct(values: Iterable<Json>): Json[] {
    const out: Json[] = [];
    for (const value of values) if (!out.some((x) => jeq(x, value))) out.push(value);
    return out;
}

/** Whether a list holds a value, by JSON's equality: a list or an object is found by what it holds, never by identity. */
const holds = (values: readonly Json[], value: Json | undefined): boolean => values.some((x) => jeq(x, value));

/** The gbcrep/1 rules of an operation's responses: x-gb-reply in its closed form, and where its reply key comes from. */
function checkReplies(src: Source, op: JsonObject, w: string, problem: Report): void {
    const errors = Array.isArray(op['x-gb-errors']) ? op['x-gb-errors'] : [];
    for (const [status, response] of successResponses(src, op)) {
        const reply = replyOf(response);
        const forms = responseSchemas(response).flatMap(([, s]) => branches(s, src.resolve));
        const renders = forms.filter((b) => isRenderedReply(b, src.resolve));
        const encrypted = [...forms.filter((b) => isEncryptedReply(b, src.resolve)), ...(reply?.rendered === RENDERED_PROFILE ? renders : [])];
        if (reply === null) {
            if ('x-gb-reply' in response) problem(src.name, w, `response ${status}: x-gb-reply is not an object`);
            if (encrypted.length > 0) {
                problem(src.name, w, `response ${status} answers an encrypted reply without x-gb-reply: its plaintext and the origin of its reply key are undeclared`);
            }
            continue;
        }
        const extra = Object.keys(reply).filter((k) => !['profile', 'plaintext', 'replyKey', 'rendered', 'description'].includes(k)).sort();
        if (extra.length > 0) problem(src.name, w, `x-gb-reply of response ${status} holds ${pyRepr(extra)}: its members are profile, plaintext, replyKey, rendered and description`);
        if ('rendered' in reply && reply.rendered !== RENDERED_PROFILE) {
            problem(src.name, w, `response ${status} declares the rendering ${repr(reply.rendered)}, not ${RENDERED_PROFILE}: the masker's one rendering beside a reply`);
        }
        if (renders.length > 0 && reply.rendered !== RENDERED_PROFILE) {
            problem(src.name, w, `response ${status} answers a reply with a rendering beside it, and its x-gb-reply declares none: what it is and who seals it are undeclared`);
        }
        if (reply.profile !== REPLY_PROFILE) {
            problem(src.name, w, `response ${status} declares the reply profile ${repr(reply.profile)}, not ${REPLY_PROFILE}: an encrypted reply has one profile`);
        }
        const pt = reply.plaintext;
        const pts = isObject(pt) ? deref(pt, src.resolve) : undefined;
        if (!isObject(pts)) problem(src.name, w, `the plaintext of response ${status} (x-gb-reply) is not a schema that resolves`);
        else if (isEncryptedReply(pt, src.resolve)) problem(src.name, w, `the plaintext of response ${status} (x-gb-reply) is itself an encrypted reply`);
        if (encrypted.length === 0) {
            problem(src.name, w, `response ${status} declares x-gb-reply and answers no encrypted reply: an object with the only member reply, the compact JWE of ${REPLY_PROFILE} (five segments, the second empty)`);
        }
        const cc = deref((isObject(response.headers) ? response.headers : {})['Cache-Control'], src.resolve);
        if (!(isObject(cc) && isObject(cc.schema) && cc.schema.const === 'no-store')) {
            problem(src.name, w, `response ${status}, an encrypted reply, without Cache-Control: no-store: the body of ${REPLY_PROFILE} is { reply } with no-store`);
        }
        const key = reply.replyKey;
        if (isObject(key) && jeq(Object.keys(key).sort(), ['in', 'property']) && key.in === 'body' && typeof key.property === 'string') {
            const prop = key.property;
            const body = isObject(op.requestBody) ? op.requestBody : {};
            const content = isObject(body.content) ? body.content : {};
            const jschema = isObject(content['application/json']) ? (content['application/json'] as JsonObject).schema : undefined;
            const js = deref(jschema, src.resolve);
            const rp = findParam(src, op, 'GB-Request-Proof', 'header');
            if (op['x-gb-sealed'] === true || op['x-gb-proof'] !== 'request' || rp === null || rp.required !== true) {
                problem(src.name, w, `the reply key of response ${status} comes from the body, which no required GB-Request-Proof covers (bh): the body the proof covers`);
            }
            const required = isObject(js) && Array.isArray(js.required) ? js.required : [];
            if (body.required !== true || !jeq(Object.keys(content), ['application/json']) || !isObject(js) || js.additionalProperties !== false
                || !required.includes(prop) || !isReplyKey(topProperties(js, src.resolve)[prop], src.resolve)) {
                problem(src.name, w, `the reply key of response ${status} is not required in the body: an application/json body, required and closed (additionalProperties false), with ${prop} required, a public JWK P-256 (kty EC, crv P-256, x and y of 43 characters, nothing else)`);
            }
            if (!errors.includes('reply_key_invalid')) problem(src.name, w, `the reply key of response ${status} in the body without reply_key_invalid`);
        } else if (jeq(key, { in: 'envelope', member: 'rpk' })) {
            if (op['x-gb-sealed'] !== true || op['x-gb-proof'] !== 'envelope') {
                problem(src.name, w, `the reply key of response ${status} is rpk of the envelope, on an operation that is not sealed`);
            }
            for (const code of ['reply_key_required', 'reply_key_invalid']) {
                if (!errors.includes(code)) problem(src.name, w, `rpk required in the envelope for response ${status} without ${code}`);
            }
        } else {
            problem(src.name, w, `the reply key of response ${status} comes from ${pyRepr(key)}: only from the body that the request proof covers ({in: body, property}) or from rpk of the envelope ({in: envelope, member: rpk}), never a header nor the query`);
        }
    }
}

/** The role a response plays where it plays one; the session's before the administrator's session is built. */
function rolesOf(units: Units): ReadonlyArray<readonly [string, string, ResponseRole]> {
    if (builtIn(units, '4-bis/1')) return RESPONSE_ROLES;
    return RESPONSE_ROLES.map(([oid, status, role]) => (oid === 'createSession' ? [oid, status, SESSION_ROLE_BEFORE_USE] as const : [oid, status, role] as const));
}

/** P: the roles, bound to the operation and never to a name. */
function checkRoles(src: Source, method: string, path: string, op: JsonObject, w: string, plane: string | null, names: Set<string>, responses: JsonObject, units: Units, problem: Report): void {
    const oid = op.operationId as string;
    // the operationId as a message prints a value (pyStr): an absent one is None
    const id = pyStr(op.operationId);
    const security = Array.isArray(op.security) ? op.security : [];
    const bound = own(ROLE_TABLE, oid);
    if (bound === undefined) {
        problem(src.name, w, `${id} is not in the role table: a new operation is red until its role is declared (ROLE_TABLE and the lists of the roles)`);
    } else if (bound[0] !== plane || bound[1] !== method || bound[2] !== path) {
        problem(src.name, w, `${id} is declared at ${method.toUpperCase()} ${path} on plane ${pyStr(plane)}, but the role table binds it to ${bound[1].toUpperCase()} ${bound[2]} on plane ${bound[0]}: a rename or a swap moves no role`);
    }
    if (method === 'post') {
        const lists = ([['creation', IDEMPOTENT_CREATIONS], ['safe', SAFE_OPS], ['exception', IDEMPOTENCY_EXEMPT]] as const).filter(([, l]) => l.has(oid)).map(([n]) => n);
        if (lists.length !== 1) {
            problem(src.name, w, `${id}, a POST, is in ${lists.length > 0 ? pyRepr(lists) : 'no list'} of the creations, the safe POSTs and the declared exceptions: exactly one`);
        }
    }
    if (IDEMPOTENT_CREATIONS.has(oid) && op['x-gb-idempotency'] !== 'required') problem(src.name, w, `${id}, a creation, without a required Idempotency-Key`);
    for (const [status, response] of Object.entries(responses)) {
        const r = deref(response, src.resolve);
        for (const [hname, header] of Object.entries(isObject(r) && isObject(r.headers) ? r.headers : {})) {
            const h = deref(header, src.resolve);
            const hs = isObject(h) ? deref(h.schema, src.resolve) : undefined;
            if (JSON.stringify(h ?? null).includes('"x-gb-secret"') || JSON.stringify(hs ?? null).includes('"x-gb-secret"') || /token|secret|bearer|api.?key/i.test(hname)) {
                problem(src.name, w, `response ${status} carries the secret-like header ${hname}: a secret travels only at the top of a secret operation's body, which the CLI projects`);
            }
        }
    }
    if (oid === 'createSession' && builtIn(units, 'H3')) {
        const body = isObject(op.requestBody) && isObject(op.requestBody.content) ? op.requestBody.content['application/json'] : undefined;
        const jschema = isObject(body) ? body.schema : undefined;
        const close = jschema !== undefined ? deref(topProperties(jschema, src.resolve).closeCompromise, src.resolve) : undefined;
        if (!(isObject(close) && close.type === 'boolean')) problem(src.name, w, 'the exchange does not declare the closure of a compromise (closeCompromise, a boolean)');
    }
    if (security.length === 0 && !NO_CREDENTIAL_OPS.has(oid)) {
        problem(src.name, w, `${id} takes no credential, and is not one of the operations without a credential ${pyRepr(sorted(NO_CREDENTIAL_OPS))}`);
    }
    if (names.has('apiKey') && !DATA_PLANE_OPS.has(oid)) problem(src.name, w, `${id} admits an API key outside the data plane: a key never emits keys, apps or policies`);
    if (CONTENT_OPS.has(oid) && !(op['x-gb-sealed'] === true && plane === 'core')) problem(src.name, w, `${id} carries content and is not sealed on the core`);
    const masked = op['x-gb-masked-input'] === true;
    if (masked && !MASKED_INPUT_OPS.has(oid)) problem(src.name, w, `${id} takes content already masked, and is not one of ${pyRepr(sorted(MASKED_INPUT_OPS))}`);
    if (MASKED_INPUT_OPS.has(oid) && !(masked && plane === 'internal')) problem(src.name, w, `${id}, a route that takes content already masked, is not internal and masked`);
    if (op['x-gb-safe'] === true && !SAFE_OPS.has(oid)) problem(src.name, w, `${id} declared safe (x-gb-safe), and is not one of ${pyRepr(sorted(SAFE_OPS))}`);
    if (op['x-gb-repeatable'] === true && !REPEATABLE_WRITES.has(oid)) problem(src.name, w, `${id} declared repeatable (x-gb-repeatable), and is not one of ${pyRepr(sorted(REPEATABLE_WRITES))}`);
    const window = op['x-gb-idempotency-window'];
    if (isObject(window) && window.basis === 'job_finished' && isInt(window.seconds) && window.seconds < JOB_RETENTION_SECONDS) {
        problem(src.name, w, `the window of a job, ${window.seconds} s, is shorter than the retention, ${JOB_RETENTION_SECONDS} s`);
    }
    if (JOB_STATUS_OPS.has(oid)) {
        const always = new Set(Array.isArray(op['x-gb-fields-always']) ? op['x-gb-fields-always'] as string[] : []);
        if (!(always.has('jobId') && always.has('state'))) problem(src.name, w, `${id}: jobId and state are not always present: every selection of the job's fields holds them`);
        const of = op['x-gb-fields-of'];
        const target = typeof of === 'string' ? src.resolve(of) : undefined;
        if (isObject(target)) {
            const props = new Set(Object.keys(topProperties(target, src.resolve)));
            const fields = new Set(Array.isArray(op['x-gb-fields']) ? op['x-gb-fields'] as string[] : []);
            if (!sameSet(props, fields)) {
                problem(src.name, w, `${id}: the job status's properties ${pyRepr(sorted(props))} are not exactly its fields ${pyRepr(sorted(fields))}: never the job's body, under any name`);
            }
            // The status's properties are the gate's closed list of the job's fields (roles.ts, JOB_FIELDS), and the status is
            // closed: held to x-gb-fields alone, the declaration's as well, a synonym of the body declared in both, or a status
            // left open, would pass.
            if (!sameSet(props, JOB_FIELDS)) {
                problem(src.name, w, `${id}: the job status's properties ${pyRepr(sorted(props))} are not the job's fields ${pyRepr(sorted(JOB_FIELDS))}: never the job's body, under any name`);
            }
            const asked = new Set(Array.isArray(op['x-gb-fields-asked']) ? op['x-gb-fields-asked'] as string[] : []);
            if (!sameSet(asked, JOB_FIELDS_ASKED)) {
                problem(src.name, w, `${id}: the job's fields answered only where asked ${pyRepr(sorted(asked))} are not ${pyRepr(sorted(JOB_FIELDS_ASKED))}: a client of the first release refuses an answer with a field it does not know`);
            }
            if (target.additionalProperties !== false) {
                problem(src.name, w, `${id}: the job status ${of} is open: its fields are a closed list (additionalProperties false), never the job's body under any name`);
            }
            const required = new Set(topRequired(target, src.resolve));
            if (!(required.has('jobId') && required.has('state'))) problem(src.name, w, `${id}: the job status does not require jobId and state, which every selection of its fields holds`);
        }
    }
    // ---- the secrets, on the node visited, whatever the way to it
    for (const [status, response] of successResponses(src, op)) {
        for (const [via, , s] of payloadSchemas(response)) {
            const where = via === 'plaintext' ? ' (in the plaintext of the encrypted reply)' : '';
            const [markers] = secretWalk(s, src.resolve);
            const nested = sorted(new Set(markers.filter(([, level]) => level === 'nested').map(([label]) => label)));
            if (nested.length > 0) {
                problem(src.name, w, `a secret nested at ${pyRepr(nested)}${where}: the only admitted form is a top-level string property of a secret operation's response, marked on itself, which its CLI projection omits by name; a secret in a container or below a property it cannot represent`);
            }
            for (const [label, level, node] of markers) {
                if (level === 'root') {
                    problem(src.name, w, `x-gb-secret at ${label} of response ${status}${where}, on the response itself or on a member of its composition: a secret is a top-level property`);
                } else if (level === 'top' && !isSecretString(node)) {
                    problem(src.name, w, `x-gb-secret at ${label} of response ${status}${where} on a node that is not a string marked true: the only admitted form is a string`);
                }
            }
            const deep = sorted(new Set(markers.map(([label]) => label)));
            if (deep.length > 0 && !SECRET_OPS.has(oid)) problem(src.name, w, `${id} answers a secret ${pyRepr(deep)}, and is not one of the secret operations ${pyRepr(sorted(SECRET_OPS))}`);
        }
    }
    // ---- the roles of the responses, bound to the route and to a structural signature
    const sites = replySites(src, op);
    for (const [roleOid, roleStatus, role] of rolesOf(units)) {
        if (oid === roleOid) {
            const mine = sites.filter(([status]) => status === roleStatus);
            let ok = mine.length === 1;
            if (ok && role.reply === null) {
                ok = mine[0][2] === 'clear' && matchesRole(signature(mine[0][3], src.resolve), role);
            } else if (ok && role.reply !== null) {
                const reply = mine[0][4] ?? {};
                const plaintext = reply.plaintext;
                ok = mine[0][2] === 'encrypted' && reply.profile === role.reply.profile && jeq(reply.replyKey, role.reply.replyKey as unknown as Json)
                    && isObject(plaintext) && matchesRole(signature(plaintext, src.resolve), role);
            }
            if (!ok) {
                problem(src.name, w, `${id} ${roleStatus} does not answer ${role.role}: the role of a response is bound to its route and to the signature of its resolved schema (top-level properties ${pyRepr(sorted(role.top))}, secrets ${pyRepr(sorted(role.secrets))}`
                    + (Object.keys(role.consts).length > 0 ? `, consts ${pyRepr(role.consts)}` : '')
                    + (role.replaced !== undefined ? `, replaced with ${pyRepr(sorted(role.replaced))}` : '')
                    + (role.reply !== null ? `, encrypted ${role.reply.profile} for the reply key ${pyRepr(role.reply.replyKey as unknown as Json)}` : '') + '), never to a name');
            }
        }
        for (const [status, , kind, b, reply] of sites) {
            if (oid === roleOid && status === roleStatus) continue;
            const target = kind === 'encrypted' ? (reply ?? {}).plaintext : b;
            if (isObject(target) && matchesRole(signature(target, src.resolve), role)) {
                problem(src.name, w, `${id} ${status} answers the signature of ${role.role}, which only ${roleOid} ${roleStatus} answers: a delivery is bound to its route, whatever the schema's name`);
            }
        }
    }
    const adoption = RESPONSE_ROLES.find(([o]) => o === 'adoptKey')?.[2] as ResponseRole;
    const answersAdoption = sites.some(([, , kind, b, reply]) => {
        const target = kind === 'encrypted' ? (reply ?? {}).plaintext : b;
        return isObject(target) && matchesRole(signature(target, src.resolve), adoption);
    });
    if (oid === 'adoptKey' || answersAdoption) {
        const body = isObject(op.requestBody) && isObject(op.requestBody.content) ? op.requestBody.content['application/json'] : undefined;
        const jschema = isObject(body) ? body.schema : undefined;
        const req = jschema !== undefined ? topRequired(jschema, src.resolve) : [];
        if (!(req.includes('clientKey') && req.includes('clientKeyProof'))) problem(src.name, w, `${id}: the adoption takes ${pyRepr(sorted(req))}, not a new client key and its proof: never the material of who held it`);
    }
    // ---- the encrypted reply: never a gbe_ in clear on the core; the reply key and its proof
    if (plane === 'core') {
        for (const [status, , kind, b] of sites) {
            const sig = kind === 'clear' ? signature(b, src.resolve) : null;
            if (sig !== null && sig.secrets.size > 0 && jeq(sig.consts.audience, 'edge-rest')) {
                problem(src.name, w, `${id} ${status} answers an edge token in clear (a secret beside audience edge-rest): on the core a gbe_ is delivered only encrypted, gbcrep/1, for the reply key of the body that the request proof covers`);
            }
        }
    }
    checkReplies(src, op, w, problem);
    if (CONTENT_REPLY_OPS.has(oid)) {
        for (const [status, response] of successResponses(src, op)) {
            const content = isObject(response.content) ? response.content : {};
            if (Object.keys(content).length === 0) problem(src.name, w, `${id} ${status} answers no content: a content route answers an encrypted form`);
            for (const [, s] of responseSchemas(response)) {
                for (const b of branches(s, src.resolve)) {
                    const encrypted = (isEncryptedReply(b, src.resolve) && replyOf(response) !== null)
                        || (isRenderedReply(b, src.resolve) && replyOf(response)?.rendered === RENDERED_PROFILE);
                    if (!encrypted) {
                        problem(src.name, w, `${id} ${status} answers ${labelOf(b)} in clear: a content route of the core answers only an encrypted form, gbcrep/1 for the reply key and the masker's rendering beside it, never the masked in clear`);
                    }
                }
            }
        }
    }
    if (HISTORY_OPS.has(oid) && method !== 'post') {
        problem(src.name, w, `${id} reads the history with a ${method.toUpperCase()}: the history is a POST, with the reply key in its body or in the envelope, never a GET`);
    }
    if (!OAUTH_OPS.has(oid)) {
        for (const [status, response] of Object.entries(responses)) {
            if (/^[45][0-9][0-9]$/.test(status)) {
                const r = deref(response, src.resolve);
                const media = sorted(Object.keys(isObject(r) && isObject(r.content) ? r.content : {}));
                if (!jeq(media, ['application/problem+json'])) problem(src.name, w, `response ${status} is ${pyRepr(media)}, not application/problem+json`);
            }
        }
    }
    // ---- a page where PAGES holds one alone, the consent page; no operation takes one
    for (const [status, response] of Object.entries(responses)) {
        const r = deref(response, src.resolve);
        if (isObject(r) && isObject(r.content) && Object.hasOwn(r.content, 'text/html') && !(own(PAGES, oid) ?? []).includes(status)) {
            problem(src.name, w, `${id} ${status} answers text/html: a page is the consent page alone, the provider's return's 200`);
        }
    }
    if (isObject(op.requestBody) && isObject(op.requestBody.content) && Object.hasOwn(op.requestBody.content, 'text/html')) {
        problem(src.name, w, `${id} takes text/html: no operation takes a page`);
    }
    // ---- the session's use, the administrator's session's: in force once its unit is built
    if (names.has('session')) {
        const use = op['x-gb-session-use'];
        const errors = Array.isArray(op['x-gb-errors']) ? op['x-gb-errors'] : [];
        if (!builtIn(units, '4-bis/1')) {
            if (use !== undefined) problem(src.name, w, `${id} declares x-gb-session-use before the administrator's session is built`);
            return;
        }
        const want = own(SESSION_USE_OF, oid);
        if (typeof use !== 'string' || !SESSION_USE.has(use)) problem(src.name, w, `${id} takes a session without x-gb-session-use in ${pyRepr(sorted(SESSION_USE))}: every operation that takes a session declares its use`);
        else if (want === undefined) problem(src.name, w, `${id} takes a session and is in none of the lists of the session's uses (admin, any, data): no use by default`);
        else if (ADMIN_WRITES.has(oid) && use !== 'admin') problem(src.name, w, `${id}, an administration write, takes the session use '${use}', not admin: an administration write runs under the administrator's session`);
        else if (use !== want) problem(src.name, w, `${id} takes the session use '${use}', not ${want}${want === 'data' ? ": an administrator's session does not work on the data plane" : ''}`);
        if (use === 'admin' && !errors.includes('admin_session_required')) problem(src.name, w, `${id} wants the administrator's session without admin_session_required`);
        if (use === 'data' && plane !== 'internal' && !errors.includes('data_session_required')) problem(src.name, w, `${id} wants the data plane's session without data_session_required`);
    } else if (!isNone(op['x-gb-session-use'])) {
        problem(src.name, w, `${id} declares x-gb-session-use without a session`);
    }
}

function walkRefs(node: Json | undefined, where: string, src: Source, problem: Report): void {
    if (isObject(node)) {
        if (typeof node.$ref === 'string' && node.$ref.startsWith('#/')) {
            if (src.resolve(node.$ref) === undefined) problem(src.name, where, `$ref ${node.$ref} does not resolve`);
            // A chain of $ref that comes back to itself names no schema: a deref cut at a depth would answer a node of it,
            // which a rule reads as a schema without members, and passes.
            else if (refCycle(node, src.resolve)) problem(src.name, where, `$ref ${node.$ref} is a cycle of references: it names no schema`);
        }
        for (const [key, value] of Object.entries(node)) walkRefs(value, `${where}/${key}`, src, problem);
    } else if (Array.isArray(node)) node.forEach((value, i) => walkRefs(value, `${where}/${i}`, src, problem));
}

/** Every schema a source holds, and where. */
function* schemaSites(src: Source): Generator<[string, Json | undefined]> {
    const comps = src.components;
    for (const [name, s] of Object.entries(isObject(comps.schemas) ? comps.schemas : {})) yield [`#/components/schemas/${name}`, s];
    for (const [name, p] of Object.entries(isObject(comps.parameters) ? comps.parameters : {})) if (isObject(p) && 'schema' in p) yield [`#/components/parameters/${name}/schema`, p.schema];
    for (const [name, r] of Object.entries(isObject(comps.responses) ? comps.responses : {})) for (const [media, s] of responseSchemas(isObject(r) ? r : {})) yield [`#/components/responses/${name}/${media}`, s];
    for (const [method, path, o] of src.ops) {
        const op = isObject(o) ? o : {};
        const w = `${method.toUpperCase()} ${path}`;
        for (const p of Array.isArray(op.parameters) ? op.parameters : []) if (isObject(p) && 'schema' in p) yield [`${w} parameter ${pyStr(p.name)}`, p.schema];
        for (const [media, mt] of Object.entries(isObject(op.requestBody) && isObject(op.requestBody.content) ? op.requestBody.content : {})) if (isObject(mt) && 'schema' in mt) yield [`${w} body ${media}`, mt.schema];
        for (const [status, r] of Object.entries(isObject(op.responses) ? op.responses : {})) {
            if (!isObject(r) || '$ref' in r) continue;
            for (const [media, s] of responseSchemas(r)) yield [`${w} ${status} ${media}`, s];
            const reply = replyOf(r);
            if (reply !== null && 'plaintext' in reply) yield [`${w} ${status} x-gb-reply plaintext`, reply.plaintext];
            for (const [h, header] of Object.entries(isObject(r.headers) ? r.headers : {})) if (isObject(header) && 'schema' in header) yield [`${w} ${status} header ${h}`, header.schema];
        }
    }
}

/** The status each code that travels on the wire answers with; and whether the problem table knows a code at all. */
const wireStatus = (code: string): string | undefined => (has(PROBLEMS, code) ? String(PROBLEMS[code as keyof typeof PROBLEMS].status) : undefined);
const knownCode = (code: string): boolean => has(PROBLEMS, code) || has(NOT_ON_THE_WIRE, code);

const SINCE_MEMBERS = new Set(['security', 'parameters', 'errors', 'sessionUse', 'proof', 'requestBody', 'responses']);

/** x-gb-unit and x-gb-since, the arrival's own extensions: a unit of the closed set, and what each later unit adds. */
function checkUnits(src: Source, op: JsonObject, w: string, built: ReadonlySet<string> | null, problem: Report): void {
    const unit = op['x-gb-unit'];
    if (typeof unit === 'string' && !(UNITS as readonly string[]).includes(unit)) problem(src.name, w, `x-gb-unit '${unit}' is not a unit of the surface ${pyRepr([...UNITS])}`);
    if (built !== null && typeof unit === 'string') {
        const planned = op['x-gb-stability'] === 'planned';
        if (planned && built.has(unit)) problem(src.name, w, `planned, though its unit ${unit} is built: a built operation is served`);
        if (!planned && !built.has(unit)) problem(src.name, w, `${String(op['x-gb-stability'])} while its unit ${unit} is not built: an operation not built is planned, and not served`);
    }
    if (!('x-gb-since' in op)) return;
    const since = op['x-gb-since'];
    if (!isObject(since)) {
        problem(src.name, w, 'x-gb-since is not a map of units to what each adds');
        return;
    }
    for (const [later, adds] of Object.entries(since)) {
        if (!(UNITS as readonly string[]).includes(later)) problem(src.name, w, `x-gb-since names '${later}', not a unit of the surface`);
        if (built !== null && built.has(later)) problem(src.name, w, `x-gb-since names ${later}, a unit built: what it adds is the operation's now`);
        if (!isObject(adds)) {
            problem(src.name, w, `x-gb-since ${later} is not an object`);
            continue;
        }
        for (const key of Object.keys(adds)) if (!SINCE_MEMBERS.has(key)) problem(src.name, w, `x-gb-since ${later} holds '${key}', not one of ${pyRepr(sorted(SINCE_MEMBERS))}`);
        const names = schemeNames(op);
        for (const scheme of Array.isArray(adds.security) ? adds.security : []) if (!names.has(String(scheme))) problem(src.name, w, `x-gb-since ${later} adds the scheme ${String(scheme)}, which the operation does not take`);
        const parameters = new Set(paramsOf(src, op).map((p) => String(p.name)));
        for (const name of Array.isArray(adds.parameters) ? adds.parameters : []) if (!parameters.has(String(name))) problem(src.name, w, `x-gb-since ${later} adds the parameter ${String(name)}, which the operation does not take`);
        const errors = Array.isArray(op['x-gb-errors']) ? op['x-gb-errors'] : [];
        for (const code of Array.isArray(adds.errors) ? adds.errors : []) if (!errors.includes(code)) problem(src.name, w, `x-gb-since ${later} adds the code ${String(code)}, which x-gb-errors does not list`);
        if (adds.sessionUse !== undefined && (adds.sessionUse !== true || op['x-gb-session-use'] === undefined)) problem(src.name, w, `x-gb-since ${later} adds a session's use the operation does not declare`);
        if (adds.proof !== undefined && (adds.proof !== true || op['x-gb-proof'] === 'none')) problem(src.name, w, `x-gb-since ${later} adds a proof the operation does not take`);
    }
}

/** The schemes each credential wants, on its plane, and whether exactly those. */
const CREDENTIAL_SCHEMES: Readonly<Record<string, readonly [ReadonlySet<string>, string, boolean]>> = {
    bound: [new Set(['session', 'apiKey']), 'core', false],
    'bound-session': [new Set(['session']), 'core', true],
    unbound: [new Set(['edgeToken']), 'edge', true],
    session: [new Set(['session']), 'internal', true],
    service: [new Set(['maskerService']), 'internal', true],
};

/** The rules on one source, as of `units`; `built` the declaration's units built, for its own consistency. */
export function checkSource(src: Source, outcomes: WorkerOutcomes | null, units: Units, built: ReadonlySet<string> | null, problem: Report): void {
    const seenIds = new Map<string, string>();
    const planesPaths = new Map<string, string>();
    for (const [method, path, o] of src.ops) {
        const w = `${method.toUpperCase()} ${path}`;
        if (!isObject(o)) {
            problem(src.name, w, 'an operation that is not an object');
            continue;
        }
        const op = o;
        const [plane, declared] = planeOf(op);
        // ---- S: the structural rules
        // the operationId and a value of the declaration printed as a message prints a value (pyStr): None for one absent
        const oid = op.operationId;
        if (!oid) problem(src.name, w, 'no operationId');
        else if (seenIds.has(String(oid))) problem(src.name, w, `operationId ${pyStr(oid)} also at ${seenIds.get(String(oid))}`);
        else seenIds.set(String(oid), w);
        if (src.kind === 'declaration' && !(METHODS as readonly string[]).includes(method)) problem(src.name, w, `method ${pyRepr(method)}`);
        const key = `${String(op['x-gb-plane'])}\0${method}\0${path}`;
        if (planesPaths.has(key)) problem(src.name, w, `declared twice on plane ${pyStr(op['x-gb-plane'])}, also by ${planesPaths.get(key)}`);
        planesPaths.set(key, pyStr(oid));
        const template = new Set([...path.matchAll(/\{([A-Za-z]+)\}/g)].map((m) => m[1]));
        const declaredParams: Json[] = [];
        for (const p of paramsOf(src, op)) {
            if (p.in === 'path') {
                if (!holds(declaredParams, p.name ?? null)) declaredParams.push(p.name ?? null);
                if (!p.required) problem(src.name, w, `path parameter ${pyStr(p.name)} not required`);
            }
        }
        if (!(declaredParams.length === template.size && declaredParams.every((name) => typeof name === 'string' && template.has(name)))) {
            problem(src.name, w, `template params ${pyRepr(sorted(template))} but declared ${pyRepr(sortedByStr(declaredParams))}`);
        }
        let responses: JsonObject = isObject(op.responses) ? op.responses : {};
        if (!isObject(op.responses) || Object.keys(op.responses).length === 0) {
            problem(src.name, w, 'no responses');
            responses = {};
        }
        for (const [status, response] of Object.entries(responses)) {
            if (!/^([1-5][0-9][0-9]|default)$/.test(status)) problem(src.name, w, `response status ${pyRepr(status)}`);
            if (isObject(response) && !('$ref' in response) && typeof response.description !== 'string') problem(src.name, w, `response ${status} without a description (OpenAPI 3.1.2, Response Object)`);
        }
        for (const k of Object.keys(op)) if (k.startsWith('x-gb-') && !OP_EXTENSIONS.has(k)) problem(src.name, w, `unknown extension ${k}`);
        // A body's bound, which each client holds before it sends: a whole number of bytes, on an operation whose body is JSON.
        if (op['x-gb-body-most'] !== undefined && !(Number.isInteger(op['x-gb-body-most']) && (op['x-gb-body-most'] as number) > 0)) problem(src.name, w, 'x-gb-body-most is no whole number of bytes');
        if (!STABILITY.has(op['x-gb-stability'] as string)) problem(src.name, w, `x-gb-stability ${repr(op['x-gb-stability'])} not in its closed set`);
        if (!CREDENTIAL.has(op['x-gb-credential'] as string)) problem(src.name, w, `x-gb-credential ${repr(op['x-gb-credential'])} not in its closed set`);
        if (!IDEMPOTENCY.has(op['x-gb-idempotency'] as string)) problem(src.name, w, `x-gb-idempotency ${repr(op['x-gb-idempotency'])} not in its closed set`);
        if (!PLANES.has(op['x-gb-plane'] as string)) problem(src.name, w, 'x-gb-plane' in op ? `x-gb-plane ${repr(op['x-gb-plane'])} not in its closed set` : `no x-gb-plane in ${pyRepr(sorted(PLANES))}`);
        if (!PROOF.has(op['x-gb-proof'] as string)) problem(src.name, w, 'x-gb-proof' in op ? `x-gb-proof ${repr(op['x-gb-proof'])} not in its closed set` : 'no x-gb-proof');
        for (const flag of ['x-gb-sealed', 'x-gb-safe', 'x-gb-repeatable', 'x-gb-masked-input']) if (flag in op && typeof op[flag] !== 'boolean') problem(src.name, w, `${flag} is not a boolean`);
        for (const view of ['x-gb-cli', 'x-gb-mcp']) if (view in op && !(op[view] === false || (typeof op[view] === 'string' && op[view]))) problem(src.name, w, `${view} is neither a name nor false`);
        for (const k of ['x-gb-round-trips', 'x-gb-next-step']) if (!saysSomething(op[k])) problem(src.name, w, `no ${k}`);
        // The unit is the declaration's own: every operation there names one, and no document does.
        if (src.kind === 'declaration' && !saysSomething(op['x-gb-unit'])) problem(src.name, w, 'no x-gb-unit');
        if (src.kind === 'openapi' && 'x-gb-unit' in op) problem(src.name, w, "x-gb-unit in a document: the unit is the declaration's own, which no caller of the API reads");
        if (op['x-gb-sealed'] && 'x-gb-sealed-payload' in op && src.resolve(op['x-gb-sealed-payload']) === undefined) problem(src.name, w, 'x-gb-sealed-payload does not resolve');
        checkUnits(src, op, w, built, problem);
        let errors = op['x-gb-errors'] as Json | undefined;
        if (errors !== undefined && !Array.isArray(errors)) {
            problem(src.name, w, 'x-gb-errors is not a list');
            errors = [];
        }
        const codes = (Array.isArray(errors) ? errors : []).map(String);
        for (const code of codes) {
            if (codes.filter((c) => c === code).length > 1) problem(src.name, w, `error code ${code} listed twice`);
            if (!knownCode(code)) problem(src.name, w, `error code ${code} not in the problem table`);
            else if (wireStatus(code) === undefined) problem(src.name, w, `error code ${code} does not travel on the wire in the problem table`);
            else if (!(String(wireStatus(code)) in responses)) problem(src.name, w, `error code ${code} is a ${wireStatus(code)}, not among the responses`);
        }
        // security true by pyTruthy: a security that is no list, a text, still asks for a 401 and for its schemes
        const security = op.security as Json | undefined;
        if (pyTruthy(security) && !('401' in responses)) problem(src.name, w, 'takes a credential but declares no 401');
        const cred = op['x-gb-credential'];
        if ((cred === 'none') !== (Array.isArray(security) && security.length === 0)) problem(src.name, w, `x-gb-credential ${repr(cred)} with security ${pyRepr(security)}`);
        const names = schemeNames(op);
        const expect = typeof cred === 'string' ? own(CREDENTIAL_SCHEMES, cred) : undefined;
        if (expect !== undefined && pyTruthy(security)) {
            const schemesOk = expect[2] ? sameSet(names, expect[0]) : names.size > 0 && [...names].every((n) => expect[0].has(n));
            const declaredPlane = 'x-gb-plane' in op ? op['x-gb-plane'] : expect[1];
            if (!schemesOk || declaredPlane !== expect[1]) {
                problem(src.name, w, `x-gb-credential ${repr(cred)} wants ${expect[2] ? 'the schemes' : 'schemes among'} ${pyRepr(sorted(expect[0]))} on plane ${expect[1]}, not ${pyRepr(sorted(names))} on ${repr(op['x-gb-plane'])}`);
            }
        }
        const isPublic = declared ? plane === 'core' || plane === 'edge' : op['x-gb-stability'] !== 'internal';
        if (isPublic && !Array.isArray(op['x-gb-errors'])) problem(src.name, w, 'public operation without x-gb-errors');
        const dry = findParam(src, op, 'dryRun', 'query');
        if (dry !== null) {
            let ok = false;
            const r200 = '200' in responses ? deref(responses['200'], src.resolve) : undefined;
            for (const [, s] of responseSchemas(isObject(r200) ? r200 : {})) {
                const sig = signature(s, src.resolve);
                if (sameSet(sig.top, new Set(['wouldAccept'])) && jeq(sig.consts.wouldAccept, true) && sig.secrets.size === 0) ok = true;
            }
            if (!ok) problem(src.name, w, "dryRun without a 200 response of DryRunResult: the dry run's result, { wouldAccept: true }, by its structure");
            if (op['x-gb-sealed']) problem(src.name, w, 'dryRun on a sealed operation');
        }
        // ---- a: security
        let requirements: Json[] = [];
        if (!Array.isArray(security)) problem(src.name, w, 'security is not a list');
        else requirements = security;
        if (!isNone(cred) && cred !== 'none' && requirements.length === 0) problem(src.name, w, 'takes a credential but security is empty');
        const schemes = isObject(src.components.securitySchemes) ? src.components.securitySchemes : {};
        for (const requirement of requirements) {
            if (!isObject(requirement) || Object.keys(requirement).length === 0) {
                problem(src.name, w, 'empty security requirement {}');
                continue;
            }
            for (const [name, scopes] of Object.entries(requirement)) {
                if (!has(schemes, name)) problem(src.name, w, `security scheme ${name} is not declared`);
                else if (isObject(schemes[name]) && (schemes[name] as JsonObject).type === 'http' && !jeq(scopes, [])) problem(src.name, w, `security scheme ${name} takes no scopes`);
                if (plane !== null && own(PLANE_SCHEMES, plane)?.has(name) === false) problem(src.name, w, `security scheme ${name} is not allowed on plane ${plane}`);
            }
        }
        if (`${method} ${path}` === EDGE_TOKENS && !(requirements.length === 1 && jeq(requirements[0], { session: [] }))) {
            problem(src.name, w, 'POST /v1/edge-tokens accepts only session (an edge token minted under an API key is deferred, by the owner\'s decision)');
        }
        // ---- the request headers the gate reads, by their names (roles.ts, READ_HEADERS): an HTTP field's name has no case
        // (RFC 9110, 5.1), and the gate finds a header by its name, so that one under another case of its name, a proof
        // among them, would pass every rule that reads it.
        const headers = paramsOf(src, op).filter((p) => p.in === 'header' && typeof p.name === 'string').map((p) => p.name as string);
        const byKey = new Map<string, string[]>();
        for (const name of headers) {
            const read = READ_HEADERS.find((h) => foldCase(h) === foldCase(name));
            if (read !== undefined && name !== read) problem(src.name, w, `header ${pyRepr(name)} is ${read} under another case: an HTTP field's name has no case (RFC 9110, 5.1), and the gate reads it as ${read}`);
            byKey.set(foldCase(name), [...(byKey.get(foldCase(name)) ?? []), name]);
        }
        for (const same of byKey.values()) if (same.length > 1) problem(src.name, w, `header parameters ${pyRepr(sorted(same))} are one header: an HTTP field's name has no case (RFC 9110, 5.1)`);
        // ---- b: proofs; the request proof's rules in force once its unit is built
        const rp = findParam(src, op, 'GB-Request-Proof', 'header');
        const ep = findParam(src, op, 'GB-Envelope-Proof', 'header');
        const sealed = op['x-gb-sealed'] === true;
        const body = isObject(op.requestBody) && isObject(op.requestBody.content) ? op.requestBody.content : {};
        const proof = op['x-gb-proof'];
        if (builtIn(units, 'H3') && plane === 'core' && [...names].some((n) => BOUND_SCHEMES.has(n)) && !sealed && proof !== 'body-c9') {
            if (rp === null) problem(src.name, w, 'bound credential on the core without GB-Request-Proof');
            else if (rp.required !== true) problem(src.name, w, 'GB-Request-Proof is not required');
        }
        if (proof === 'body-c9' || (`${method} ${path}` === ROTATION && rp === null && !declared)) {
            if (`${method} ${path}` !== ROTATION) problem(src.name, w, "x-gb-proof 'body-c9' outside the key rotation");
            else {
                const bschema = isObject(body['application/json']) ? (body['application/json'] as JsonObject).schema : undefined;
                const props = topProperties(bschema, src.resolve);
                if (!('oldKeyProof' in props && 'newKeyProof' in props)) problem(src.name, w, 'the key rotation without its two proofs in the body');
            }
        }
        if (builtIn(units, 'H3') && proof === 'request' && rp === null) problem(src.name, w, "x-gb-proof 'request' without GB-Request-Proof");
        if ((proof === 'none' || proof === 'body-c9' || proof === 'envelope') && rp !== null) problem(src.name, w, `GB-Request-Proof with x-gb-proof ${repr(proof)}`);
        if (proof === 'envelope' && !sealed) problem(src.name, w, "x-gb-proof 'envelope' on an operation that is not sealed");
        if (sealed) {
            if (plane === 'edge') problem(src.name, w, 'sealed on an edge operation');
            if (!('application/jose' in body)) problem(src.name, w, 'sealed but no application/jose body');
            else if (!jeq(Object.keys(body), ['application/jose'])) problem(src.name, w, `sealed but the body takes ${pyRepr(sorted(Object.keys(body).filter((m) => m !== 'application/jose')))} besides application/jose`);
            if (ep === null) problem(src.name, w, 'sealed operation without GB-Envelope-Proof');
            else if (ep.required !== true) problem(src.name, w, 'GB-Envelope-Proof is not required');
            if (!isNone(proof) && proof !== 'envelope') problem(src.name, w, `sealed with x-gb-proof ${repr(proof)}`);
        } else if (ep !== null) problem(src.name, w, 'GB-Envelope-Proof on an operation that is not sealed');
        if (plane === 'edge') {
            for (const p of [rp, ep]) if (p !== null) problem(src.name, w, `proof parameter ${String(p.name)} on an edge operation`);
            if ('application/jose' in body) problem(src.name, w, 'edge operation takes application/jose');
            if (Object.keys(body).length > 0 && !jeq(Object.keys(body), ['application/json'])) problem(src.name, w, `edge operation body ${pyRepr(sorted(Object.keys(body)))} is not application/json`);
        }
        if (findParam(src, op, 'GB-End-User', 'header') !== null && !names.has('apiKey')) problem(src.name, w, 'GB-End-User without apiKey');
        if (plane === 'edge' && 'application/json' in body) {
            const consent = deref(topProperties((body['application/json'] as JsonObject).schema, src.resolve).consent, src.resolve);
            const mode = isObject(consent) ? deref((isObject(consent.properties) ? consent.properties : {}).mode, src.resolve) : undefined;
            // the values the consent admits, unique by JSON's equality (distinct): the values, never their texts
            let admits: Json[] | null = null;
            if (isObject(mode)) admits = 'const' in mode ? [mode.const] : distinct(Array.isArray(mode.enum) ? mode.enum : []);
            const admitted = admits === null ? 'None' : admits.length === 0 ? 'set()' : pyRepr(sortedByStr(admits));
            const exactly = (want: ReadonlySet<string>): boolean => admits !== null && admits.length === want.size && admits.every((x) => typeof x === 'string' && want.has(x));
            if (!has(EDGE_CONSENT, String(oid)) && consent !== undefined) {
                problem(src.name, w, 'an edge operation with a consent that is neither the edge ingest, the edge search nor the edge list of identities');
            }
            if (oid === 'edgeIngestMemory') {
                if (!exactly(EDGE_CONSENT.edgeIngestMemory)) problem(src.name, w, `the edge ingest's consent admits ${admitted}, not masked only (C.6.1: the clear on an ingest is a 400)`);
            } else if (oid === 'edgeSearch') {
                if (!exactly(EDGE_CONSENT.edgeSearch)) problem(src.name, w, `the edge search's consent admits ${admitted}, not masked and clear`);
            } else if (oid === 'edgeListIdentities') {
                if (!exactly(EDGE_CONSENT.edgeListIdentities)) problem(src.name, w, `the edge list of identities' consent admits ${admitted}, not masked and clear`);
            }
        }
        // ---- R: the rules of single routes, the delegation's cost and the adoption's new client key
        const route = `${method} ${path}`;
        if (has(DELEGATION_COST, route) && !String(op['x-gb-round-trips'] ?? '').startsWith(DELEGATION_COST[route])) {
            problem(src.name, w, `a writer of the delegation costs ${DELEGATION_COST[route]}, its caller read first (DELEGATION_COST), not ${repr(op['x-gb-round-trips'])}`);
        }
        const jschema = isObject(body['application/json']) ? (body['application/json'] as JsonObject).schema : undefined;
        // A rotation names the key it replaces, by its id, a string; a memory's write names an object, the memory and why, which rotates no key.
        const replaced = deref(topProperties(jschema, src.resolve).replaces, src.resolve);
        if (isObject(replaced) && replaced.type === 'string') {
            for (const code of ['key_not_found', 'key_already_replaced', 'key_not_held']) if (!codes.includes(code)) problem(src.name, w, `a rotation (replaces) without ${code}`);
        }
        if (route === ADOPTION) {
            const req = jschema !== undefined ? topRequired(jschema, src.resolve) : [];
            if (!(req.includes('clientKey') && req.includes('clientKeyProof'))) problem(src.name, w, `the adoption takes ${pyRepr(sorted(req))}, not a new client key and its proof: never the material of who held it`);
            const r201 = deref(responses['201'], src.resolve);
            const s201 = responseSchemas(isObject(r201) ? r201 : {}).map(([, s]) => s);
            const marked = new Set(s201.flatMap((s) => [...secretsOf(s, src.resolve)[0]]));
            const req201 = new Set(s201.flatMap((s) => topRequired(s, src.resolve)));
            const replaced = s201.length > 0 ? deref(topProperties(s201[0], src.resolve).replaced, src.resolve) : undefined;
            const replacedReq = isObject(replaced) && Array.isArray(replaced.required) ? replaced.required : [];
            if (marked.size === 0 || !req201.has('replaced') || !isObject(replaced) || !(replacedReq.includes('keyId') && replacedReq.includes('revokedAt'))) {
                problem(src.name, w, "the adoption's 201 is not a new key with its secret and the old one revoked (replaced: keyId, revokedAt)");
            }
            if (!codes.includes('key_already_replaced') || !codes.includes('key_not_found')) problem(src.name, w, 'the adoption without key_not_found and key_already_replaced');
        }
        // ---- c: idempotency
        const idem = op['x-gb-idempotency'];
        const ikey = findParam(src, op, 'Idempotency-Key', 'header');
        const window = op['x-gb-idempotency-window'];
        if (idem === 'required') {
            if (ikey === null) problem(src.name, w, 'idempotency required but no Idempotency-Key parameter');
            else if (ikey.required !== true) problem(src.name, w, 'idempotency required but the Idempotency-Key header is not required');
            if (!('x-gb-idempotency-window' in op)) problem(src.name, w, 'takes an idempotency key but publishes no x-gb-idempotency-window');
            else if (isNum(window)) problem(src.name, w, `x-gb-idempotency-window ${String(window)} is a bare number, not {basis, seconds}${window < 0 ? ', and negative' : ''}`);
            else if (typeof window === 'string') problem(src.name, w, `x-gb-idempotency-window ${pyRepr(window)} is free text, not {basis, seconds}`);
            else if (!isObject(window)) problem(src.name, w, `x-gb-idempotency-window ${pyRepr(window)} is not {basis, seconds}`);
            else {
                if (!jeq(Object.keys(window).sort(), ['basis', 'seconds'])) problem(src.name, w, `x-gb-idempotency-window keys ${pyRepr(sorted(Object.keys(window)))} are not ['basis', 'seconds']`);
                if (!WINDOW_BASIS.has(window.basis as string)) problem(src.name, w, `x-gb-idempotency-window basis ${repr(window.basis)} not in ${pyRepr(sorted(WINDOW_BASIS))}`);
                const s = window.seconds;
                if (!isInt(s)) problem(src.name, w, `x-gb-idempotency-window seconds ${repr(s)} is not an integer`);
                else if (s < 0) problem(src.name, w, `x-gb-idempotency-window seconds ${s} is negative`);
            }
        } else if (idem === 'none') {
            if (ikey !== null) problem(src.name, w, 'idempotency none but takes an Idempotency-Key');
            if ('x-gb-idempotency-window' in op) problem(src.name, w, 'idempotency none but publishes an x-gb-idempotency-window');
        }
        // ---- e: a 2xx answers with a schema
        for (const [status, response] of successResponses(src, op)) {
            const sch = responseSchemas(response);
            if (status === '204') {
                if (sch.length > 0) problem(src.name, w, 'response 204 has content');
            } else if (sch.length === 0 || sch.some(([, s]) => s === undefined || s === null)) problem(src.name, w, `response ${status} has no content with a schema`);
        }
        // ---- f, g: fields, never fields
        const fieldsParam = findParam(src, op, 'fields', 'query');
        let fields = op['x-gb-fields'] as Json | undefined;
        if (fieldsParam !== null && isNone(fields)) problem(src.name, w, 'Fields parameter without x-gb-fields');
        if (!isNone(fields)) {
            if (!Array.isArray(fields) || fields.length === 0) {
                problem(src.name, w, 'x-gb-fields is not a list of names');
                fields = [];
            }
            const payload = typeof op['x-gb-sealed-payload'] === 'string' ? deref({ $ref: op['x-gb-sealed-payload'] }, src.resolve) : undefined;
            const jbody = isObject(body['application/json']) ? (body['application/json'] as JsonObject).schema : undefined;
            const asks = fieldsParam !== null || 'fields' in topProperties(payload, src.resolve) || 'fields' in topProperties(jbody, src.resolve);
            if (!asks) problem(src.name, w, 'x-gb-fields but no way to ask for them (no Fields parameter, no fields in the payload)');
            let always = op['x-gb-fields-always'] as Json | undefined;
            if (!Array.isArray(always)) {
                problem(src.name, w, 'x-gb-fields without x-gb-fields-always');
                always = [];
            }
            for (const name of always) if (!(fields as Json[]).includes(name)) problem(src.name, w, `x-gb-fields-always ${pyStr(name)} is not in x-gb-fields`);
            const asked = op['x-gb-fields-asked'] as Json | undefined;
            if (!isNone(asked) && (!Array.isArray(asked) || asked.length === 0)) problem(src.name, w, 'x-gb-fields-asked is not a list of names');
            for (const name of Array.isArray(asked) ? asked : []) {
                if (!(fields as Json[]).includes(name)) problem(src.name, w, `x-gb-fields-asked ${pyStr(name)} is not in x-gb-fields`);
                if (always.includes(name)) problem(src.name, w, `x-gb-fields-asked ${pyStr(name)} is in x-gb-fields-always too`);
            }
            let of = op['x-gb-fields-of'] as Json | undefined;
            let target = typeof of === 'string' ? src.resolve(of) : undefined;
            if (isNone(of)) {
                problem(src.name, w, 'x-gb-fields without x-gb-fields-of, the schema the fields select from');
                for (const [, r] of successResponses(src, op)) {
                    for (const [, s] of responseSchemas(r)) {
                        if (isObject(s) && typeof s.$ref === 'string') {
                            of = s.$ref;
                            target = src.resolve(s.$ref);
                        }
                    }
                }
            }
            if (!isObject(target)) {
                if (!isNone(of)) problem(src.name, w, `x-gb-fields-of ${pyStr(of)} does not resolve`);
            } else {
                const label = String(of).slice(String(of).lastIndexOf('/') + 1);
                const props = topProperties(target, src.resolve);
                for (const name of fields as Json[]) if (!has(props, String(name))) problem(src.name, w, `x-gb-fields ${pyStr(name)} is not a property of ${label}`);
                const req = topRequired(target, src.resolve);
                if (!jeq([...req].sort(), [...(always as string[])].sort())) problem(src.name, w, `${label} required ${pyRepr(sorted(req))} differs from x-gb-fields-always ${pyRepr([...(always as string[])].sort())}`);
                const reached = successResponses(src, op).some(([, r]) => payloadSchemas(r).some(([, , s]) => reaches(s, target as Json, src.resolve)));
                if (!reached) problem(src.name, w, `x-gb-fields-of ${label} is not reached by the response`);
            }
        }
        const jobRefs = [...new Set(src.ops.map(([, , x]) => x).filter((x): x is JsonObject => isObject(x) && JOB_STATUS_OPS.has(String(x.operationId)) && typeof x['x-gb-fields-of'] === 'string')
            .map((x) => String(x['x-gb-fields-of'])))].sort();
        const jobs = (jobRefs.length > 0 ? jobRefs : ['#/components/schemas/Job']).map((ref) => src.resolve(ref)).filter(isObject);
        const returnsJob = JOB_STATUS_OPS.has(String(oid)) || jobs.some((j) => successResponses(src, op).some(([, r]) => payloadSchemas(r).some(([, , s]) => reaches(s, j, src.resolve))));
        const never = op['x-gb-never-fields'];
        if (returnsJob && !(Array.isArray(never) && [...NEVER_FIELDS_OF_A_JOB].every((n) => never.includes(n)))) problem(src.name, w, `returns a Job without x-gb-never-fields ${pyRepr(sorted(NEVER_FIELDS_OF_A_JOB))}`);
        if (Array.isArray(never)) {
            // A never-field under another case is that field: the fields and the response's names are compared with it
            // without case, so that Body is the job's body.
            const exposed = new Set<string>();
            for (const [, r] of successResponses(src, op)) for (const [, , s] of payloadSchemas(r)) for (const n of propertyNames(s, src.resolve)) exposed.add(foldCase(n));
            const selected = (Array.isArray(fields) ? fields : []).filter((f): f is string => typeof f === 'string').map(foldCase);
            for (const name of never) {
                const folded = typeof name === 'string' ? foldCase(name) : null;
                if (Array.isArray(fields) && (folded !== null ? selected.includes(folded) : holds(fields, name))) problem(src.name, w, `never-field ${pyStr(name)} is in x-gb-fields`);
                if (folded !== null && exposed.has(folded)) problem(src.name, w, `the response exposes never-field ${pyStr(name)}`);
            }
        }
        // ---- i: planes (operation level)
        if (op['x-gb-masked-input'] && plane !== 'internal') problem(src.name, w, 'x-gb-masked-input on a non-internal operation: an operation that takes content already masked is internal');
        if (declared) {
            if (plane === 'internal' && op['x-gb-stability'] !== 'internal' && op['x-gb-stability'] !== 'planned') problem(src.name, w, `x-gb-stability ${repr(op['x-gb-stability'])} on an internal operation`);
            if (plane !== 'internal' && op['x-gb-stability'] === 'internal') problem(src.name, w, `x-gb-stability 'internal' on plane ${plane}`);
        }
        if (src.kind === 'openapi' && src.root['x-gb-plane'] === undefined && !('servers' in op)) problem(src.name, w, 'no operation-level servers: the plane is not part of the description');
        // ---- j: secrets, on the response and on the plaintext of its encrypted reply; a name of a secret at every depth
        for (const [status, response] of successResponses(src, op)) {
            const marked = new Set<string>();
            const unmarked = new Set<string>();
            for (const [via, , s] of payloadSchemas(response)) {
                const [m, u] = secretsOf(s, src.resolve);
                for (const x of m) marked.add(x);
                for (const x of u) unmarked.add(x);
                for (const label of sorted([...deepSecretNames(s, src.resolve)].filter((x) => !u.has(x)))) {
                    problem(src.name, w, `property ${label} of response ${status}${via === 'plaintext' ? ' (in the plaintext of the encrypted reply)' : ''} looks like a secret but has no x-gb-secret`);
                }
            }
            for (const name of sorted(unmarked)) problem(src.name, w, `property ${name} of response ${status} looks like a secret but has no x-gb-secret`);
            if (marked.size + unmarked.size > 0) {
                const cc = deref((isObject(response.headers) ? response.headers : {})['Cache-Control'], src.resolve);
                if (!(isObject(cc) && isObject(cc.schema) && cc.schema.const === 'no-store')) problem(src.name, w, `response ${status} carries a secret without Cache-Control: no-store`);
            }
            const cliOut = (isObject(op['x-gb-cli-output']) ? op['x-gb-cli-output'] : {})[status];
            const secret = new Set([...marked, ...unmarked]);
            if (typeof op['x-gb-cli'] === 'string' && secret.size > 0) {
                if (!isObject(cliOut) || cliOut.kind !== 'projection') problem(src.name, w, `CLI output of ${status} carries the secret(s) ${pyRepr(sorted(secret))} but declares no projection`);
                else {
                    const omit = cliOut.omit;
                    const omitted = Array.isArray(omit) ? distinct(omit) : [];
                    if (!Array.isArray(omit) || !(omitted.length === secret.size && omitted.every((x) => typeof x === 'string' && secret.has(x)))) {
                        problem(src.name, w, `CLI projection of ${status} omits ${pyRepr(sortedByStr(Array.isArray(omit) ? omit : []))} but the secrets are ${pyRepr(sorted(secret))}`);
                    }
                    const store = cliOut.store;
                    if (!isObject(store)) problem(src.name, w, `CLI projection of ${status} declares no store`);
                    else {
                        const kinds = store.kinds;
                        if (!Array.isArray(kinds) || kinds.length === 0 || !kinds.every((k) => STORE_KINDS.has(String(k)))) problem(src.name, w, `CLI store kinds ${pyRepr(kinds)} not a non-empty subset of ${pyRepr(sorted(STORE_KINDS))}`);
                        else if (kinds.includes('file-0600') && store.fileFlag !== FILE_FLAG) problem(src.name, w, `CLI store file-0600 without the explicit destination ${FILE_FLAG}`);
                        if ('byUse' in store) problem(src.name, w, "CLI store by use: the administrator's session is gb --admin's, a local command; a projection stores the data session");
                        if (!(Array.isArray(kinds) ? kinds : []).includes(store.default as Json)) problem(src.name, w, 'CLI store default is not one of its kinds');
                    }
                }
            } else if (cliOut !== undefined) problem(src.name, w, `CLI projection of ${status} on a response without a secret: the output is the response's schema`);
        }
        for (const [status, response] of Object.entries(responses)) {
            if (status.startsWith('2')) continue;
            const r = deref(response, src.resolve);
            for (const [, , s] of payloadSchemas(isObject(r) ? r : {})) {
                const [markers, unnamed] = secretWalk(s, src.resolve);
                if (markers.length > 0) problem(src.name, w, `response ${status} carries x-gb-secret at ${pyRepr(sorted(new Set(markers.map(([l]) => l))))}: a secret never travels in an error`);
                for (const label of sorted(new Set(unnamed.map(([l]) => l)))) problem(src.name, w, `property ${label} of response ${status} looks like a secret but has no x-gb-secret`);
            }
        }
        const successStatuses = new Set(successResponses(src, op).map(([s]) => s));
        for (const status of Object.keys(isObject(op['x-gb-cli-output']) ? op['x-gb-cli-output'] : {})) if (!successStatuses.has(status)) problem(src.name, w, `x-gb-cli-output for ${status}, not a 2xx response`);
        if (op['x-gb-cli-output'] !== undefined && typeof op['x-gb-cli'] !== 'string') problem(src.name, w, 'x-gb-cli-output without a CLI command');
        // ---- k: views, as the operation declares them
        if (typeof op['x-gb-cli'] === 'string' && plane !== null && plane !== 'core') problem(src.name, w, `CLI command on a plane ${plane} operation: the CLI is a bound client and seals`);
        if (typeof op['x-gb-mcp'] === 'string') {
            if (plane === 'internal' || op['x-gb-stability'] === 'internal') problem(src.name, w, `internal operation declares MCP tool ${op['x-gb-mcp']}`);
            if (!TOOL_NAME.test(op['x-gb-mcp'])) problem(src.name, w, `MCP tool name ${op['x-gb-mcp']} outside the alphabet`);
        }
        // ---- P: the roles
        if (declared || src.kind === 'declaration') checkRoles(src, method, path, op, w, plane, names, responses, units, problem);
    }
    // ---- d: every schema of the source
    walkRefs(src.root, '#', src, problem);
    for (const [where, schema] of schemaSites(src)) checkSchema(schema, where, src.resolve, src.name, problem);
    // ---- h: the job, then its outcome against the worker
    if (outcomes !== null) checkJob(src, outcomes, problem);
}

/**
 * The values of `reason` a refusal's schema admits, across its compositions at every depth, so that a reason however deep
 * is counted: the values, unique by JSON's equality (distinct), never their texts.
 */
function reasonsOf(schema: Json | undefined, resolve: Resolver): Json[] {
    const out: Json[] = [];
    const followed = new Set<string>();
    const stack: Array<Json | undefined> = [schema];
    while (stack.length > 0) {
        const s = unvisited(stack.pop(), resolve, followed);
        if (!isObject(s)) continue;
        const r = deref((isObject(s.properties) ? s.properties : {}).reason, resolve);
        if (isObject(r)) {
            if ('const' in r) out.push(r.const);
            out.push(...(Array.isArray(r.enum) ? r.enum : []));
        }
        pushInOrder(stack, ['oneOf', 'anyOf', 'allOf'].flatMap((key) => (Array.isArray(s[key]) ? s[key] as Json[] : [])));
    }
    return distinct(out);
}

/** Every member's name in a JSON value, at every depth: what an outcome the worker writes holds. */
function memberNames(value: Json, into: Set<string>): Set<string> {
    if (Array.isArray(value)) for (const item of value) memberNames(item, into);
    else if (isObject(value)) {
        for (const [name, item] of Object.entries(value)) {
            into.add(name);
            memberNames(item, into);
        }
    }
    return into;
}

/** h: first and alone the job's controls, then its outcome's, on the schema the job status names; every absence a problem. */
function checkJob(src: Source, outcomes: WorkerOutcomes, problem: Report): void {
    const sets = outcomes.closedSets;
    const statusOps = src.ops.filter(([, , o]) => isObject(o) && JOB_STATUS_OPS.has(String(o.operationId)));
    if (statusOps.length === 0) {
        if (src.kind === 'declaration') problem(src.name, 'the job status', `no operation of the job status (${pyRepr(sorted(JOB_STATUS_OPS))}): the job's contract is not declared`);
        return;
    }
    const jobs = new Map<string, [string, Json | undefined]>();
    for (const [m, p, o] of statusOps) {
        const op = o as JsonObject;
        const w = `${m.toUpperCase()} ${p}`;
        const oid = String(op.operationId);
        let of = op['x-gb-fields-of'];
        if (typeof of !== 'string') {
            problem(src.name, w, `${oid}: no x-gb-fields-of: the job status names no schema, and the job cannot be checked on what the route answers`);
            of = '#/components/schemas/Job';
        }
        const job = src.resolve(of);
        if (!isObject(job)) {
            problem(src.name, w, `${oid}: the schema the job status names, ${of}, is not there or does not resolve: the job's states, attempts and outcome cannot be checked`);
            continue;
        }
        const props = topProperties(job, src.resolve);
        const state = deref(props.state, src.resolve);
        const states = isObject(state) ? state.enum : undefined;
        if (!Array.isArray(states)) problem(src.name, of, 'the job has no state with its closed set of values');
        else if (!jeq(sortedByStr(states), [...sets.pendingStates, ...sets.finishedStates].sort())) problem(src.name, of, `state ${pyRepr(sortedByStr(states))} is not the worker's states`);
        // The job's tree names its fields, a later stage's and the members of the outcomes the worker writes, and nothing else: held at the
        // status's top alone, the job's body nested in an outcome -- an optional input of a success -- would pass.
        const written = new Set<string>();
        for (const b of outcomes.branches) memberNames(b.outcome, written);
        const foreign = [...propertyNames(job, src.resolve)].filter((name) => !JOB_FIELDS.has(name) && !LATER_STAGE_FIELDS.has(name) && !written.has(name));
        if (foreign.length > 0) {
            problem(src.name, w, `${oid}: the job ${of} names ${pyRepr(sorted(foreign))}, neither a field of the job status nor a member of an outcome the worker writes: never the job's body, under any name`);
        }
        // A later stage says its own state and outcome as the job does: the same states, and the outcome the worker's branches are checked
        // against.
        const later = deref(props.laterStages, src.resolve);
        const stage = isObject(later) ? deref(later.items, src.resolve) : undefined;
        if (stage !== undefined && isObject(stage)) {
            const members = topProperties(stage, src.resolve);
            if (!sameSet(new Set(Object.keys(members)), LATER_STAGE_FIELDS) || stage.additionalProperties !== false) {
                problem(src.name, w, `${oid}: a later stage of the job ${of} names ${pyRepr(sorted(Object.keys(members)))}, not ${pyRepr(sorted(LATER_STAGE_FIELDS))} alone, closed`);
            }
            for (const name of ['state', 'outcome']) if (!jeq(members[name], props[name])) problem(src.name, w, `${oid}: a later stage's ${name} is not the job's own`);
        }
        const attempts = deref(props.attempts, src.resolve);
        if (!isObject(attempts)) problem(src.name, of, 'the job has no attempts');
        else if (attempts.maximum !== sets.maxAttempts) problem(src.name, of, `attempts maximum ${repr(attempts.maximum)} is not ${sets.maxAttempts}`);
        if (!('outcome' in props)) problem(src.name, w, `${oid}: the job ${of} has no outcome among its properties: the worker's outcome is part of the job status, and its schema is checked against the worker's branches`);
        if (!(Array.isArray(op['x-gb-fields']) ? op['x-gb-fields'] : []).includes('outcome')) problem(src.name, w, `${oid}: outcome is not among x-gb-fields: the job status selects the worker's outcome like its other fields`);
        if ('outcome' in props) jobs.set(of, [w, props.outcome]);
    }
    for (const [of, [, outcomeRef]] of jobs) {
        const outcome = deref(outcomeRef, src.resolve);
        const where = isObject(outcomeRef) && typeof outcomeRef.$ref === 'string' ? outcomeRef.$ref : `${of}/properties/outcome`;
        if (!isObject(outcome)) {
            problem(src.name, where, `the outcome of the job ${of} does not resolve to a schema`);
            continue;
        }
        checkOutcome(src, outcomes, where, outcome, problem);
    }
}

/**
 * Where an object schema under `schema` admits members it does not declare -- no `additionalProperties: false` --, by the
 * component it is or the path to it, following $ref, properties, a tuple's places, items and the compositions' branches at every
 * depth, so that an object left open however deep is found: a component is visited once, by its pointer.
 */
function openObjects(schema: Json | undefined, resolve: Resolver, at: string): string[] {
    const open: string[] = [];
    const seen = new Set<string>();
    const stack: Array<readonly [Json | undefined, string]> = [[schema, at]];
    while (stack.length > 0) {
        let [node, where] = stack.pop() as readonly [Json | undefined, string];
        while (isObject(node) && typeof node.$ref === 'string' && !seen.has(node.$ref)) {
            seen.add(node.$ref);
            where = node.$ref;
            node = resolve(node.$ref);
        }
        // a component already visited, or nothing a walk reads
        if (!isObject(node) || typeof node.$ref === 'string') continue;
        const declaresMembers = node.type === 'object' || isObject(node.properties);
        if (declaresMembers && node.additionalProperties !== false) open.push(where);
        const next: Array<readonly [Json | undefined, string]> = [];
        for (const [name, sub] of Object.entries(isObject(node.properties) ? node.properties : {})) next.push([sub, `${where}/properties/${name}`]);
        if (isObject(node.items)) next.push([node.items, `${where}/items`]);
        if (isObject(node.additionalProperties)) next.push([node.additionalProperties, `${where}/additionalProperties`]);
        for (const key of ['oneOf', 'anyOf', 'allOf', 'prefixItems']) {
            (Array.isArray(node[key]) ? node[key] as Json[] : []).forEach((sub, i) => next.push([sub, `${where}/${key}/${i}`]));
        }
        pushInOrder(stack, next);
    }
    return open;
}

/** The pointer of a state's branch, as a schema that refers to it. */
const byStateOf = (byState: Json | undefined, state: string): Json => ({ $ref: String((byState as JsonObject)[state]) });

function checkOutcome(src: Source, outcomes: WorkerOutcomes, w: string, outcome: JsonObject, problem: Report): void {
    const sets = outcomes.closedSets;
    let byState = outcome['x-gb-outcome-by-state'] as Json | undefined;
    if (!isObject(byState) || !jeq(Object.keys(byState).sort(), [...sets.finishedStates].sort())) {
        problem(src.name, w, 'JobOutcome is not one branch per finished state (x-gb-outcome-by-state)');
        byState = {};
    }
    const branchRefs = (Array.isArray(outcome.oneOf) ? outcome.oneOf : []).filter(isObject).map((s) => s.$ref);
    if (Object.keys(byState).length > 0 && !jeq(branchRefs.map(String).sort(), Object.values(byState).map(String).sort())) problem(src.name, w, 'x-gb-outcome-by-state does not name the branches of oneOf');
    const targets = new Map(Object.entries(byState).map(([state, p]) => [state, src.resolve(p)]));
    // the state's branch, or the outcome where it has none: a branch {} is none (pyTruthy), and the outcome, not {}, judges the state
    const schemaFor = (state: string): Json => {
        const branch = targets.get(state);
        return pyTruthy(branch) ? branch as Json : outcome;
    };
    // A schema the validator cannot read whole is a problem of its own, never a verdict: `too deep` read as one error among
    // the others would be a branch of anyOf that does not match, and a negative control an outcome that does not validate,
    // the control holding with nothing checked.
    const errorsOf = (instance: Json, schema: Json | undefined, what: string): string[] | null => {
        try {
            return validate(instance, schema, src.resolve);
        } catch (error) {
            if (!(error instanceof TooDeep)) throw error;
            problem(src.name, w, `${what} cannot be validated: ${error.message}: the gate does not judge an outcome on a schema it cannot read whole`);
            return null;
        }
    };
    for (const b of outcomes.branches) {
        const errs = errorsOf(b.outcome, schemaFor(b.state), `worker branch ${b.id} (${b.site}) against the ${b.state} outcome`);
        if (errs === null) continue;
        if (errs.length > 0) problem(src.name, w, `worker branch ${b.id} (${b.site}) does not validate against the ${b.state} outcome: ${errs[0]}`);
        else if (targets.size > 0) {
            const n = [...targets].filter(([state, t]) => {
                const other = errorsOf(b.outcome, t, `worker branch ${b.id} (${b.site}) against the ${state} outcome`);
                return other !== null && other.length === 0;
            }).map(([state]) => state);
            if (!jeq(n, [b.state])) problem(src.name, w, `worker branch ${b.id} matches the outcome of ${pyRepr(n)}, not of ${b.state} alone`);
        }
    }
    for (const n of outcomes.negative) {
        const errs = errorsOf(n.outcome, schemaFor(n.state), `negative control ${n.id} against the ${n.state} outcome`);
        if (errs !== null && errs.length === 0) problem(src.name, w, `negative control ${n.id} validates against the ${n.state} outcome (${n.why})`);
    }
    // An outcome is a closed object all the way down, and each state's names are the members the worker writes in that
    // state: the negative controls with a member more reach three states' tops alone, so that a refusal's branch or a
    // temporal index's omission left open would pass, and the job's tree read against every state's members at once
    // lets a success name a refusal's member.
    for (const [state, target] of targets) {
        if (!isObject(target)) continue;
        for (const at of [...new Set(openObjects(byStateOf(byState, state), src.resolve, `the ${state} outcome`))]) {
            problem(src.name, w, `the ${state} outcome is open at ${at}: an outcome is a closed object, its members the worker's`);
        }
        const written = new Set<string>();
        for (const b of outcomes.branches) if (b.state === state) memberNames(b.outcome, written);
        const foreign = [...propertyNames(target, src.resolve)].filter((name) => !written.has(name));
        if (foreign.length > 0) problem(src.name, w, `the ${state} outcome names ${pyRepr(sorted(foreign))}, which no outcome the worker writes in that state holds`);
    }
    const refused = targets.get('refused');
    if (refused !== undefined) {
        const got = reasonsOf(refused, src.resolve);
        const want = sets.refusalReasons;
        const missing = want.filter((x) => !holds(got, x));
        const extra = got.filter((x) => !(typeof x === 'string' && want.includes(x)));
        if (missing.length > 0 || extra.length > 0) problem(src.name, w, `refused reasons differ from the worker's: missing ${pyRepr(sorted(missing))}, extra ${pyRepr(sortedByStr(extra))}`);
    }
    const abandoned = targets.get('abandoned');
    if (abandoned !== undefined) {
        const got = reasonsOf(abandoned, src.resolve);
        const want = sets.abandonReasons;
        if (!(got.length === new Set(want).size && got.every((x) => typeof x === 'string' && want.includes(x)))) {
            problem(src.name, w, `abandoned reasons ${pyRepr(sortedByStr(got))} are not ${pyRepr([...want])}`);
        }
    }
}
