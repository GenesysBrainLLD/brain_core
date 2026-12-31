// The variants' helpers: an operation by its operationId, a component by its name, a pointer to either, a schema renamed
// with every pointer to it.

import type { Json } from '../../../packages/surface/src/describe.ts';
import type { JsonObject } from './types.ts';

export const CORE = 'openapi-core.json';
export const EDGE = 'openapi-edge.json';
export const INTERNAL = 'openapi-internal.json';
export const CLI = 'cli.json';
export const MCP = 'mcp.json';

export const JOB = '/v1/projects/{projectId}/jobs/{jobId}';
export const KEYS = '/v1/projects/{projectId}/keys';
export const SEARCH = '/v1/projects/{projectId}/search';
export const HISTORY = '/v1/projects/{projectId}/spaces/{spaceId}/conversations/{conversationId}/history/masked';

/** The G0 line of a declaration the served projection refuses (served.ts), which the gate prints beside the reason. */
export const SERVED_REFUSES = 'G0: the emitter fails on openapi-served.json: ProjectionRefused';
export const SERVED_REFUSES_WHY = 'the served projection (served.ts) refuses the declaration this variant leaves, so the gate\'s G0 says '
    + 'the emitter fails on openapi-served.json, and on the edge\'s served document, the same projection, and compares the others; the '
    + 'model emitted no served document: the G0 lines are admitted beside the reason (g0Admitted)';

export function isObject(value: unknown): value is JsonObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** `value` as an object, which the variant knows it is: a variant that finds anything else throws, and is not applied. */
export function obj(value: Json | undefined, what = 'a value'): JsonObject {
    if (!isObject(value)) throw new TypeError(`${what} is not an object`);
    return value;
}

/** `value` as a list, likewise. */
export function list(value: Json | undefined, what = 'a value'): Json[] {
    if (!Array.isArray(value)) throw new TypeError(`${what} is not a list`);
    return value;
}

const REQUEST_PROOF_CODES = ['client_proof_missing', 'client_proof_stale', 'client_proof_invalid'];

/** The declaration with the types' unit out of `built`: its three operations planned, a type declared, a version's state set and the catalog listed. */
export function withoutTypes(d: JsonObject): void {
    d.built = list(d.built, 'built').filter((unit) => unit !== 'types');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'types') o['x-gb-stability'] = 'planned';
}

/** The declaration with the feed's unit and the types' out of `built` (withoutTypes): its operation planned, what changed in a reader's Spaces. */
export function withoutFeed(d: JsonObject): void {
    withoutTypes(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'feed');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'feed') o['x-gb-stability'] = 'planned';
}

/** The declaration with the closing grants' unit and the feed's out of `built` (withoutFeed): its three operations planned, a grant given, listed and deleted. */
export function withoutClosing(d: JsonObject): void {
    withoutFeed(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'closing');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'closing') o['x-gb-stability'] = 'planned';
}

/** The declaration with the history's unit and the closing grants' out of `built` (withoutClosing): its operations planned, a conversation's history masked and in clear. */
export function withoutHistory(d: JsonObject): void {
    withoutClosing(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'H6');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'H6') o['x-gb-stability'] = 'planned';
}

/** The declaration with the conversations' unit and the history's out of `built` (withoutHistory): its operations planned, a conversation's creation and its turn. */
export function withoutConversations(d: JsonObject): void {
    withoutHistory(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== '4-bis/4');
    for (const o of operations(d)) if (o['x-gb-unit'] === '4-bis/4') o['x-gb-stability'] = 'planned';
}

/** The declaration with the deletions' unit and the conversations' out of `built` (withoutConversations): a document's, a Space's and a project's deletion planned. */
export function withoutDeletions(d: JsonObject): void {
    withoutConversations(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'deletions');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'deletions') o['x-gb-stability'] = 'planned';
}

/** The declaration with the policy's unit and the deletions' out of `built` (withoutDeletions): its operations planned, a project's exit switches read and set. */
export function withoutPolicy(d: JsonObject): void {
    withoutDeletions(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'policy');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'policy') o['x-gb-stability'] = 'planned';
}

/** The declaration with the end user's unit and the policy's out of `built` (withoutPolicy): its operations planned, the mint of an app's end user. */
export function withoutEndUser(d: JsonObject): void {
    withoutPolicy(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'end-user');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'end-user') o['x-gb-stability'] = 'planned';
}

/** The declaration with the erasure's unit and the end user's out of `built` (withoutEndUser): its operations planned, a proposal, a confirmation, an erasure's state, their list and whom one's names were shown. */
export function withoutErasure(d: JsonObject): void {
    withoutEndUser(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'erasure');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'erasure') o['x-gb-stability'] = 'planned';
}

/** The declaration with the classes' unit and the erasure's out of `built` (withoutErasure): its four operations planned, a link, a veto, an unmerge and its removal. */
export function withoutClasses(d: JsonObject): void {
    withoutErasure(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'classes');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'classes') o['x-gb-stability'] = 'planned';
}

/** The declaration with the MCP's unit and the classes' out of `built` (withoutClasses): its three operations planned, the Spaces' lists of the core, the edge and the channel. */
export function withoutMcp(d: JsonObject): void {
    withoutClasses(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'mcp');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'mcp') o['x-gb-stability'] = 'planned';
}

/** The declaration with the people's unit and the MCP's out of `built` (withoutMcp): the people's six operations planned, the members' and the administrators'. */
export function beforePeople(d: JsonObject): void {
    withoutMcp(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'people');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'people') o['x-gb-stability'] = 'planned';
}

/**
 * The declaration with the search's unit, the answer's built on it, and the people's out of `built` (beforePeople): their operations
 * planned, the sealed search and the edge's with its calls.
 */
export function beforeIR3(d: JsonObject): void {
    beforePeople(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'IR-3' && unit !== 'IR-4');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'IR-3' || o['x-gb-unit'] === 'IR-4') o['x-gb-stability'] = 'planned';
}

/** The declaration with the settings' unit and the search's out of `built` (beforeIR3): its operation planned, a project's settings. */
export function beforeIR2(d: JsonObject): void {
    beforeIR3(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'IR-2');
    for (const o of operations(d)) if (o['x-gb-unit'] === 'IR-2') o['x-gb-stability'] = 'planned';
}

/**
 * The declaration with the edge's unit and the settings' out of `built` (beforeIR2): its operations planned -- the edge's, the masker's
 * calls on the channel, the edge token and the authorization server's.
 */
export function before4bis2(d: JsonObject): void {
    beforeIR2(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== '4-bis/2');
    for (const o of operations(d)) if (o['x-gb-unit'] === '4-bis/2') o['x-gb-stability'] = 'planned';
}

/**
 * The declaration with the administrator's session's unit and the edge's out of `built` (before4bis2): its operations planned, what it
 * brings named in x-gb-since -- the session's use of the job's state, the logout, the rotation and the credential, the job's
 * data_session_required, the exchange's `use`. A variant of the gate's rules of that world plants its change here (beforeH3 too).
 */
export function before4bis1(d: JsonObject): void {
    before4bis2(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== '4-bis/1');
    for (const o of operations(d)) if (o['x-gb-unit'] === '4-bis/1') o['x-gb-stability'] = 'planned';
    op(d, 'getJob')['x-gb-since'] = { '4-bis/1': { sessionUse: true, errors: ['data_session_required'] } };
    op(d, 'createSession')['x-gb-since'] = { '4-bis/1': { requestBody: ['use'], responses: { '201': ['use'] } } };
    for (const oid of ['deleteCurrentSession', 'rotateClientKey', 'getCurrentCredential']) op(d, oid)['x-gb-since'] = { '4-bis/1': { sessionUse: true } };
}

/**
 * The declaration with the request proof's unit and the administrator's session's out of `built` (before4bis1): its rotation planned,
 * what it brings named in x-gb-since. The gate's rules of that world stay, as the keys' rule of the world before the keys stays
 * (tools/surface/gate.test.ts): a variant of one of them plants its change here, otherwise clean.
 */
export function beforeH3(d: JsonObject): void {
    before4bis1(d);
    d.built = list(d.built, 'built').filter((unit) => unit !== 'H3');
    op(d, 'rotateClientKey')['x-gb-stability'] = 'planned';
    op(d, 'internalIngestMasked')['x-gb-unit'] = 'today';
    const requestProof = { parameters: ['GB-Request-Proof'], proof: true, errors: [...REQUEST_PROOF_CODES] };
    for (const oid of ['getJob', 'getCurrentCredential', 'deleteCurrentSession']) obj(op(d, oid)['x-gb-since'], 'x-gb-since').H3 = structuredClone(requestProof);
    obj(op(d, 'createSession')['x-gb-since'], 'x-gb-since').H3 = {
        requestBody: ['clientKey', 'nonceSalt', 'proof', 'closeCompromise'], errors: ['exchange_key_unbound', 'exchange_key_required', 'exchange_proof_invalid'],
    };
}

/** The operations of the declaration's JSON form. */
export function operations(d: JsonObject): JsonObject[] {
    return list(d.operations, 'operations').map((o) => obj(o, 'an operation'));
}

/** The operation `oid` of the declaration. */
export function op(d: JsonObject, oid: string): JsonObject {
    const found = operations(d).find((o) => o.operationId === oid);
    if (found === undefined) throw new TypeError(`no operation ${oid}`);
    return found;
}

/** The operation at `path` and `method` of an emitted document. */
export function pathOp(doc: JsonObject, path: string, method: string): JsonObject {
    return obj(obj(obj(doc.paths, 'paths')[path], path)[method], `${method} ${path}`);
}

/** The component `name` of the declaration's schemas. */
export function sch(d: JsonObject, name: string): JsonObject {
    return obj(schemas(d)[name], `the schema ${name}`);
}

export function schemas(d: JsonObject): JsonObject {
    return obj(obj(d.components, 'components').schemas, 'schemas');
}

export function parameters(d: JsonObject): JsonObject {
    return obj(obj(d.components, 'components').parameters, 'parameters');
}

/** A property of a schema, as an object. */
export function prop(schema: JsonObject, name: string): JsonObject {
    return obj(obj(schema.properties, 'properties')[name], `the property ${name}`);
}

/** A pointer to a component: a parameter by default. */
export function ref(name: string, kind = 'parameters'): JsonObject {
    return { $ref: `#/components/${kind}/${name}` };
}

/** A pointer to a schema. */
export function sref(name: string): JsonObject {
    return ref(name, 'schemas');
}

/** JSON equality, keys in any order: Python's == on JSON values. */
export function jsonEqual(a: Json | undefined, b: Json | undefined): boolean {
    if (isObject(a) && isObject(b)) {
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length && keys.every((k) => k in b && jsonEqual(a[k], b[k]));
    }
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => jsonEqual(x, b[i]));
    return a === b;
}

/** An operation's parameters, less the pointer to `name`. */
export function dropParameter(o: JsonObject, name: string): void {
    o.parameters = (Array.isArray(o.parameters) ? o.parameters : []).filter((p) => !jsonEqual(p, ref(name)));
}

/** A copy of a JSON value. */
export function clone<T extends Json>(value: T): T {
    return structuredClone(value);
}

/** The schema `old` renamed `new`, and every pointer to it rewritten. */
export function renameSchema(d: JsonObject, old: string, renamedTo: string): void {
    const all = schemas(d);
    const moved = all[old];
    delete all[old];
    all[renamedTo] = moved;
    const target = `#/components/schemas/${old}`;
    const walk = (x: Json): void => {
        if (isObject(x)) {
            for (const [k, v] of Object.entries(x)) {
                if (typeof v === 'string' && v === target) x[k] = `#/components/schemas/${renamedTo}`;
                else walk(v);
            }
        } else if (Array.isArray(x)) {
            for (const v of x) walk(v);
        }
    };
    walk(d);
}

/** Two schemas exchange their names. */
export function swapNames(d: JsonObject, a: string, b: string): void {
    renameSchema(d, a, 'SwapTmp');
    renameSchema(d, b, a);
    renameSchema(d, 'SwapTmp', b);
}

/** Python's dict.update: each key of `values` set on `target`, a key already there in its place, a new one last. */
export function update(target: JsonObject, values: JsonObject): void {
    for (const [k, v] of Object.entries(values)) target[k] = v;
}

/** Python's dict.pop: the key removed; a key that is not there throws, as Python's pop does. */
export function pop(target: JsonObject, key: string): Json {
    if (!(key in target)) throw new TypeError(`no ${key} to remove`);
    const value = target[key];
    delete target[key];
    return value;
}

/** Python's list.remove: the first equal element removed; one that is not there throws. */
export function remove(target: Json[], value: Json): void {
    const at = target.findIndex((x) => jsonEqual(x, value));
    if (at < 0) throw new TypeError(`no ${JSON.stringify(value)} to remove`);
    target.splice(at, 1);
}
