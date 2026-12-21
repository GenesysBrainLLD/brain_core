// THE CLI CONTRACT PROBE, INDEPENDENT OF THE GATE: of each output of a command of the CLI's view (cli.json) that carries a
// secret, whether the secret reaches a stdout the view declares. It imports nothing of the gate (tools/surface/) and no
// function of the declaration (packages/surface/) -- a check that shares a function with what it checks shares its blind
// spot --: its own walker of the JSON Schemas ($ref, properties, a tuple's places, items, additionalProperties, the
// compositions, $defs), generator, validator and names of a secret. Each site at a place of the payload -- a node marked
// x-gb-secret, or a property named like a secret without it -- gets a canary there where a string can be and no site lies
// below it, found in the plaintext (the control) and in no declared stdout: the HTTP response (an encrypted reply's JWE, of
// a stand-in cipher), the plaintext opened, or the projection by top-level name. Red where a canary reaches a stdout, a
// control fails, a stdout leaves its schema, a site is one the projection cannot omit, a view of an encrypted reply is not
// on its plaintext, or a schema cannot be read whole. A check of the view; its report prints a reply key as JSON.

import { createHash } from 'node:crypto';

/** A JSON value, as the probe reads it. */
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

/** The view and the documents it names, by file name: cli.json, and each openapi-*.json an output points into. */
export type ProbeDocuments = Readonly<Record<string, unknown>>;

/** The names of a secret, compared without case, underscores and dashes (apiKey, api_key and Api-Key are one name). */
export const SECRET_NAMES: ReadonlySet<string> = new Set([
    'bearer', 'token', 'apikey', 'accesstoken', 'refreshtoken', 'secret', 'password', 'privatekey', 'clientsecret',
]);

const BACKSLASH = String.fromCharCode(92);

function isObject(value: unknown): value is JsonObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function has(node: JsonObject, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(node, key);
}

/** `node[key]` where `node` is an object and `key` its own member, never one of Object's prototype; null otherwise. */
function get(node: unknown, key: string): Json {
    return isObject(node) && has(node, key) ? node[key] : null;
}

/** Whether a value counts as given: null, false, 0, '', an empty list and an empty object read as absent. */
function truthy(value: unknown): boolean {
    if (value === null || value === undefined || value === false || value === 0 || value === '') return false;
    if (Array.isArray(value)) return value.length > 0;
    if (isObject(value)) return Object.keys(value).length > 0;
    return true;
}

function asObject(value: unknown): JsonObject {
    return isObject(value) ? value : {};
}

function asList(value: unknown): Json[] {
    return Array.isArray(value) ? value : [];
}

function isInt(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value);
}

function isNumber(value: unknown): value is number {
    return typeof value === 'number';
}

function secretName(name: unknown): boolean {
    return typeof name === 'string' && SECRET_NAMES.has(name.toLowerCase().replaceAll('_', '').replaceAll('-', ''));
}

/** A string, or a string and null: the type of the one node a secret may be. */
function isStringType(type: unknown): boolean {
    if (type === 'string') return true;
    return Array.isArray(type) && type.length === 2
        && ((type[0] === 'string' && type[1] === 'null') || (type[0] === 'null' && type[1] === 'string'));
}

// ------------------------------------------------------------------------------------------- printing a value

/** The unprintable characters, which a quoted string escapes so that none is unseen: the categories C and Z, but the space. */
const NOT_PRINTED = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u;

const hex = (code: number, width: number): string => code.toString(16).padStart(width, '0');

/**
 * A string as the report quotes it: in single quotes, or in double quotes when it holds a single one and no double one; the
 * backslash and that quote escaped, a tab, a newline and a carriage return by their letters, any other of NOT_PRINTED by its
 * code (\x, \u or \U), a printable character beyond the BMP whole: the probe's own copy of the rule the gate prints with.
 */
function pyStringRepr(text: string): string {
    const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
    let out = '';
    for (const ch of text) {
        const code = ch.codePointAt(0) as number;
        if (ch === BACKSLASH) out += BACKSLASH + BACKSLASH;
        else if (ch === quote) out += BACKSLASH + quote;
        else if (code === 10) out += `${BACKSLASH}n`;
        else if (code === 13) out += `${BACKSLASH}r`;
        else if (code === 9) out += `${BACKSLASH}t`;
        else if (code === 32 || !NOT_PRINTED.test(ch)) out += ch;
        else if (code < 0x100) out += `${BACKSLASH}x${hex(code, 2)}`;
        else if (code < 0x10000) out += `${BACKSLASH}u${hex(code, 4)}`;
        else out += `${BACKSLASH}U${hex(code, 8)}`;
    }
    return quote + out + quote;
}

/**
 * A JSON value as the report prints it, as the gate's messages do: null as None, a boolean as True or False, a string
 * quoted (pyStringRepr), a list and an object member by member.
 */
export function pyRepr(value: unknown): string {
    if (value === null || value === undefined) return 'None';
    if (value === true) return 'True';
    if (value === false) return 'False';
    if (typeof value === 'number') return String(value);
    if (typeof value === 'string') return pyStringRepr(value);
    if (Array.isArray(value)) return `[${value.map(pyRepr).join(', ')}]`;
    if (isObject(value)) return `{${Object.entries(value).map(([k, v]) => `${pyStringRepr(k)}: ${pyRepr(v)}`).join(', ')}}`;
    return String(value);
}

/** A JSON value as text: a string as it is, anything else as pyRepr prints it. */
function pyStr(value: unknown): string {
    return typeof value === 'string' ? value : pyRepr(value);
}

/**
 * JSON as the report prints a reply key, in printable ASCII alone: ', ' and ': ' between members, a character past '~' escaped
 * by its UTF-16 code units -- one beyond the BMP as its two surrogates, each its own \u, and a surrogate alone by its own.
 */
export function pyJsonDumps(value: Json): string {
    if (typeof value === 'string') {
        const text = JSON.stringify(value);
        let out = '';
        for (let at = 0; at < text.length; at++) {
            const unit = text.charCodeAt(at);
            out += unit > 126 ? `${BACKSLASH}u${hex(unit, 4)}` : text[at];
        }
        return out;
    }
    if (Array.isArray(value)) return `[${value.map(pyJsonDumps).join(', ')}]`;
    if (isObject(value)) return `{${Object.entries(value).map(([k, v]) => `${pyJsonDumps(k)}: ${pyJsonDumps(v)}`).join(', ')}}`;
    return JSON.stringify(value);
}

/** The compact serialization a canary is looked for in: no spaces, nothing past ASCII escaped but a lone surrogate. */
function compact(value: Json): string {
    return JSON.stringify(value);
}

/**
 * Whether a compact serialization holds `canary` as the string it was placed as, its quotes included: a canary's text
 * alone stands inside another's -- site 1's in site 10's --, so that with eleven sites or more a canary the generator did
 * not place would pass the control.
 */
function holdsCanary(serialized: string, canary: string): boolean {
    return serialized.includes(JSON.stringify(canary));
}

// ------------------------------------------------------------------------------------------- pointers and $ref

/** The node a local JSON Pointer names, or null. */
function pointer(root: unknown, ref: unknown): Json {
    if (typeof ref !== 'string' || !ref.startsWith('#')) return null;
    let node = root as Json;
    for (const raw of ref.slice(1).split('/').filter((p) => p !== '')) {
        const part = raw.replaceAll('~1', '/').replaceAll('~0', '~');
        if (isObject(node) && has(node, part)) node = node[part];
        else if (Array.isArray(node) && /^[0-9]+$/.test(part) && Number(part) < node.length) node = node[Number(part)];
        else return null;
    }
    return node;
}

/** `node` with its chain of local $ref followed; null on a cycle or a pointer that does not resolve. */
function follow(node: unknown, root: unknown): Json {
    const seen = new Set<string>();
    let current = (node === undefined ? null : node) as Json;
    while (isObject(current) && typeof current.$ref === 'string') {
        if (seen.has(current.$ref)) return null;
        seen.add(current.$ref);
        current = pointer(root, current.$ref);
    }
    return current;
}

// ------------------------------------------------------------------------------------------- the walker

/** An instance location: a property by its name, a tuple's place by its position (prefixItems), an array's item, a map's value. */
type Step = readonly ['p', string] | readonly ['t', number] | readonly ['i'] | readonly ['m'];
type Steps = readonly Step[];

/** A secret site: a node marked x-gb-secret, or a property named like a secret without the marker. */
type Site = {
    /** The instance location; null for a definition in $defs, which is no instance location. */
    readonly steps: Steps | null;
    /** Its path, for the report. */
    readonly label: string;
    readonly kind: 'marker' | 'name';
    /** A top-level string property marked true on itself: the one form a projection can omit by name. */
    readonly admitted: boolean;
    /** The site's schema node, its $ref resolved. */
    readonly node: Json;
};

const stepsKey = (steps: Steps): string => JSON.stringify(steps);

function startsWith(steps: Steps, prefix: Steps): boolean {
    return steps.length >= prefix.length && prefix.every((step, i) => stepsKey([step]) === stepsKey([steps[i]]));
}

/** An instance location as the walk holds it: its last step and the location it extends, null for the payload itself. */
type Trail = { readonly step: Step; readonly up: Trail } | null;

/** The steps of a trail, from the payload: a site's own, made once for it, so that a deep walk copies no list per node. */
function stepsOf(trail: Trail): Steps {
    const out: Step[] = [];
    for (let at = trail; at !== null; at = at.up) out.push(at.step);
    return out.reverse();
}

/**
 * Every secret site of `schema`, anywhere in its tree: the walk ends at a $ref already followed on the way to a node, and
 * nowhere else, for a walk ended at a depth would leave a secret below it no site, and its output skipped green. A stack
 * of nodes to visit, so that a deep schema is read whole rather than overflowing a call stack.
 */
function secretSites(schema: unknown, root: unknown): Site[] {
    const out: Site[] = [];
    // A node to visit: its instance location (none below a definition in $defs), its label and level, the $refs followed
    // on the way to it, and, for a property, its name, looked at as the visit is taken: the sites in a recursion's order.
    type Visit = {
        readonly start: unknown; readonly trail: Trail; readonly located: boolean; readonly label: string; readonly prefix: string;
        readonly level: 'root' | 'top' | 'nested'; readonly refs: ReadonlySet<string>; readonly name: string | null;
    };
    const stack: Visit[] = [{ start: schema, trail: null, located: true, label: '', prefix: '', level: 'root', refs: new Set(), name: null }];
    while (stack.length > 0) {
        const visit = stack.pop() as Visit;
        const { trail, located, label, prefix, level } = visit;
        if (visit.name !== null) {
            const target = follow(visit.start, root);
            if (secretName(visit.name) && !(isObject(target) && target['x-gb-secret'] === true)) {
                out.push({ steps: located ? stepsOf(trail) : null, label, kind: 'name', admitted: false, node: target });
            }
        }
        let node = (visit.start === undefined ? null : visit.start) as Json;
        let refs = visit.refs;
        while (isObject(node) && typeof node.$ref === 'string' && !refs.has(node.$ref)) {
            refs = new Set([...refs, node.$ref]);
            node = pointer(root, node.$ref);
        }
        // nothing to read, or a $ref already followed on the way: the walk has been there
        if (!isObject(node) || typeof node.$ref === 'string') continue;
        if (has(node, 'x-gb-secret')) {
            const admitted = level === 'top' && node['x-gb-secret'] === true && isStringType(get(node, 'type'));
            out.push({ steps: located ? stepsOf(trail) : null, label: label || '(the payload itself)', kind: 'marker', admitted, node });
        }
        const next: Visit[] = [];
        const props = node.properties;
        if (isObject(props)) {
            for (const [name, sub] of Object.entries(props)) {
                const subLabel = prefix ? `${prefix}.${name}` : name;
                next.push({ start: sub, trail: { step: ['p', name], up: trail }, located, label: subLabel, prefix: subLabel, level: level === 'root' ? 'top' : 'nested', refs, name });
            }
        }
        asList(node.prefixItems).forEach((sub, i) => {
            next.push({ start: sub, trail: { step: ['t', i], up: trail }, located, label: `${prefix}[${i}]`, prefix: `${prefix}[${i}]`, level: 'nested', refs, name: null });
        });
        if (isObject(node.items)) {
            next.push({ start: node.items, trail: { step: ['i'], up: trail }, located, label: `${prefix}[]`, prefix: `${prefix}[]`, level: 'nested', refs, name: null });
        }
        if (isObject(node.additionalProperties)) {
            const lbl = prefix ? `${prefix}.*` : '*';
            next.push({ start: node.additionalProperties, trail: { step: ['m'], up: trail }, located, label: lbl, prefix: lbl, level: 'nested', refs, name: null });
        }
        for (const key of ['allOf', 'anyOf', 'oneOf']) {
            asList(node[key]).forEach((sub, i) => {
                const member = prefix ? `${prefix}/${key}/${i}` : `${key}/${i}`;
                next.push({ start: sub, trail, located, label: member, prefix, level: level === 'root' ? 'root' : 'nested', refs, name: null });
            });
        }
        if (isObject(node.$defs)) {
            for (const [name, sub] of Object.entries(node.$defs)) {
                const lbl = prefix ? `${prefix}/$defs/${name}` : `$defs/${name}`;
                next.push({ start: sub, trail: null, located: false, label: lbl, prefix: lbl, level: 'nested', refs, name: null });
            }
        }
        for (let i = next.length - 1; i >= 0; i--) stack.push(next[i]);
    }
    return out;
}

/** Whether a string is a value of `node`: a canary goes only where a string can be. */
function takesAString(start: unknown, root: unknown, depth = 0): boolean {
    const node = follow(start, root);
    if (node === true) return true;
    if (!isObject(node) || depth > 16) return false;
    const type = get(node, 'type');
    if (type !== null) return type === 'string' || (Array.isArray(type) && type.includes('string'));
    for (const key of ['allOf', 'anyOf', 'oneOf']) {
        const members = node[key];
        if (Array.isArray(members) && members.length > 0) {
            const found = members.map((s) => takesAString(s, root, depth + 1));
            return key === 'allOf' ? found.every(Boolean) : found.some(Boolean);
        }
    }
    return !['properties', 'items', 'additionalProperties'].some((k) => has(node, k));
}

/**
 * The top-level property names of an object schema: its own, and those of the members of its compositions at every depth,
 * so that a top-level name the declared stdout holds in a composition however deep is projected and its canary looked for
 * on the stdout. A union of names: the walk ends at a $ref it has followed anywhere, which adds no name, and nowhere else.
 */
function topNames(schema: unknown, root: unknown): Set<string> {
    const names = new Set<string>();
    const followed = new Set<string>();
    const stack: unknown[] = [schema];
    while (stack.length > 0) {
        const start = stack.pop();
        let node = (start === undefined ? null : start) as Json;
        while (isObject(node) && typeof node.$ref === 'string' && !followed.has(node.$ref)) {
            followed.add(node.$ref);
            node = pointer(root, node.$ref);
        }
        if (!isObject(node) || typeof node.$ref === 'string') continue;
        if (isObject(node.properties)) for (const name of Object.keys(node.properties)) names.add(name);
        const members = ['allOf', 'anyOf', 'oneOf'].flatMap((key) => asList(node[key]));
        for (let i = members.length - 1; i >= 0; i--) stack.push(members[i]);
    }
    return names;
}

// ------------------------------------------------------------------------------------------- the validator

function jtype(value: Json): string {
    if (value === null) return 'null';
    if (typeof value === 'boolean') return 'boolean';
    if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
    if (typeof value === 'string') return 'string';
    if (Array.isArray(value)) return 'array';
    return 'object';
}

/** JSON equality: true is not 1. */
function same(a: Json, b: Json): boolean {
    const ta = jtype(a);
    const tb = jtype(b);
    const numeric = (t: string) => t === 'integer' || t === 'number';
    if (ta !== tb && !(numeric(ta) && numeric(tb))) return false;
    if (isObject(a) && isObject(b)) {
        const ka = Object.keys(a);
        const kb = new Set(Object.keys(b));
        return ka.length === kb.size && ka.every((k) => kb.has(k)) && ka.every((k) => same(a[k], b[k]));
    }
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
    return a === b;
}

/**
 * The values a list-valued keyword iterates over: a list's items, an object's keys, a string's characters, else none, so
 * that a keyword written as no list is read, never thrown on.
 */
function members(value: Json): Json[] {
    if (Array.isArray(value)) return value;
    if (isObject(value)) return Object.keys(value);
    if (typeof value === 'string') return [...value];
    return [];
}

/**
 * The refusal of a schema the validator cannot read whole, deeper than 64 levels: thrown, never one error among the others,
 * so that no anyOf or oneOf reads it as a branch that does not match. The output it is met on is red, with its reason.
 */
class TooDeep extends Error {}

/** The errors of `inst` against the schema `node`; throws TooDeep past 64 levels. */
function check(inst: Json, node: Json, root: unknown, at = '$', depth = 0): string[] {
    if (depth > 64) throw new TooDeep(`${at}: the schema is deeper than 64 levels`);
    if (node === true || (isObject(node) && Object.keys(node).length === 0)) return [];
    if (node === false) return [`${at}: nothing allowed`];
    if (isObject(node) && has(node, '$ref')) {
        const target = follow(node, root);
        return target === null ? [`${at}: $ref does not resolve`] : check(inst, target, root, at, depth + 1);
    }
    if (!isObject(node)) return [`${at}: not a schema`];
    const errs: string[] = [];
    const type = get(node, 'type');
    if (type !== null) {
        const types = Array.isArray(type) ? type : [type];
        const got = jtype(inst);
        if (!(types.includes(got) || (got === 'integer' && types.includes('number')))) return [`${at}: ${got}, not ${pyStr(type)}`];
    }
    if (has(node, 'const') && !same(inst, node.const)) errs.push(`${at}: not the const`);
    if (has(node, 'enum') && !members(node.enum).some((v) => same(inst, v))) errs.push(`${at}: not in the enum`);
    if (isObject(inst)) {
        const props = isObject(node.properties) ? node.properties : {};
        for (const name of truthy(get(node, 'required')) ? members(node.required) : []) {
            if (typeof name === 'string' && !has(inst, name)) errs.push(`${at}: lacks ${name}`);
        }
        for (const [name, value] of Object.entries(inst)) {
            if (has(props, name)) errs.push(...check(value, props[name], root, `${at}.${name}`, depth + 1));
            else if (node.additionalProperties === false) errs.push(`${at}: ${name} not allowed`);
            else if (isObject(node.additionalProperties)) errs.push(...check(value, node.additionalProperties, root, `${at}.${name}`, depth + 1));
        }
    }
    if (Array.isArray(inst)) {
        const items = get(node, 'items');
        if (isObject(items) || typeof items === 'boolean') inst.forEach((value, i) => errs.push(...check(value, items, root, `${at}[${i}]`, depth + 1)));
        if (isInt(node.minItems) && inst.length < node.minItems) errs.push(`${at}: too few items`);
        if (isInt(node.maxItems) && inst.length > node.maxItems) errs.push(`${at}: too many items`);
        if (node.uniqueItems === true && inst.some((x, i) => inst.some((y, j) => j > i && same(x, y)))) errs.push(`${at}: items repeat`);
    }
    if (typeof inst === 'string') {
        const length = [...inst].length;
        if (isInt(node.minLength) && length < node.minLength) errs.push(`${at}: too short`);
        if (isInt(node.maxLength) && length > node.maxLength) errs.push(`${at}: too long`);
        if (typeof node.pattern === 'string' && !new RegExp(node.pattern).test(inst)) errs.push(`${at}: does not match ${node.pattern}`);
    }
    if (typeof inst === 'number') {
        if (isNumber(node.minimum) && inst < node.minimum) errs.push(`${at}: below the minimum`);
        if (isNumber(node.maximum) && inst > node.maximum) errs.push(`${at}: above the maximum`);
    }
    for (const sub of truthy(get(node, 'allOf')) ? members(node.allOf) : []) errs.push(...check(inst, sub, root, at, depth + 1));
    if (Array.isArray(node.anyOf) && !node.anyOf.some((s) => check(inst, s, root, at, depth + 1).length === 0)) errs.push(`${at}: none of anyOf`);
    if (Array.isArray(node.oneOf)) {
        const n = node.oneOf.filter((s) => check(inst, s, root, at, depth + 1).length === 0).length;
        if (n !== 1) errs.push(`${at}: ${n} branches of oneOf`);
    }
    return errs;
}

// ------------------------------------------------------------------------------------------- the generator

const STRING_CANDIDATES = ['x', `key_${'0'.repeat(24)}`, `job_${'0'.repeat(32)}`, `app_${'0'.repeat(24)}`, `conv_0${'0'.repeat(25)}`,
    'A'.repeat(43), '0'.repeat(32), 'data'];

function aString(node: JsonObject): string {
    if (node.format === 'date-time') return '2026-10-24T12:15:00Z';
    const pattern = node.pattern;
    for (const candidate of STRING_CANDIDATES) {
        if (typeof pattern !== 'string' || new RegExp(pattern).test(candidate)) {
            if (isInt(node.maxLength)) return candidate.slice(0, Math.max(1, node.maxLength));
            return candidate;
        }
    }
    return 'x';
}

/** The canaries to place, by instance location. */
type Plan = Map<string, { readonly steps: Steps; readonly canary: string }>;

/**
 * A synthetic value for `schema`: the required properties, and every property on the way to a secret site; each site of
 * `plan` gets its canary.
 */
function generate(schema: unknown, root: unknown, plan: Plan, steps: Steps = [], depth = 0): Json {
    const planned = plan.get(stepsKey(steps));
    if (planned !== undefined) return planned.canary;
    const node = follow(schema, root);
    if (!isObject(node) || depth > 32) return null;
    const needed = (prefix: Steps) => [...plan.values()].some((p) => startsWith(p.steps, prefix));
    if (has(node, 'const')) return node.const;
    if (Array.isArray(node.enum) && node.enum.length > 0) return node.enum.find((v) => v !== null) ?? node.enum[0];
    for (const key of ['oneOf', 'anyOf']) {
        const options = node[key];
        if (Array.isArray(options) && options.length > 0) {
            const tried = options.map((sub) => generate(sub, root, plan, steps, depth + 1));
            const canaries = [...plan.values()].map((p) => p.canary);
            const withCanary = tried.filter((v) => canaries.some((c) => holdsCanary(compact(v), c)));
            const present = tried.filter((v) => v !== null);
            return (withCanary.length > 0 ? withCanary : present.length > 0 ? present : tried)[0];
        }
    }
    let type: Json = get(node, 'type');
    if (Array.isArray(type)) type = type.find((x) => x !== 'null') ?? 'null';
    if (type === null && Array.isArray(node.allOf) && node.allOf.length > 0 && !has(node, 'properties')) {
        const values = node.allOf.map((sub) => generate(sub, root, plan, steps, depth + 1));
        if (!values.every(isObject)) return values[0];
        const merged: JsonObject = {};
        for (const v of values) Object.assign(merged, v);
        return merged;
    }
    if (type === null && (has(node, 'properties') || has(node, 'additionalProperties'))) type = 'object';
    if (type === 'object') {
        const obj: JsonObject = {};
        for (const sub of truthy(get(node, 'allOf')) ? members(node.allOf) : []) {
            const v = generate(sub, root, plan, steps, depth + 1);
            if (isObject(v)) Object.assign(obj, v);
        }
        const props = isObject(node.properties) ? node.properties : {};
        const required = truthy(get(node, 'required')) ? members(node.required) : [];
        for (const [name, sub] of Object.entries(props)) {
            const at: Steps = [...steps, ['p', name]];
            if (required.includes(name) || needed(at)) obj[name] = generate(sub, root, plan, at, depth + 1);
        }
        const mapAt: Steps = [...steps, ['m']];
        if (isObject(node.additionalProperties) && needed(mapAt)) obj.slot = generate(node.additionalProperties, root, plan, mapAt, depth + 1);
        return obj;
    }
    if (type === 'array') {
        // A tuple's places by their position, then the items past them: each place or item a canary is planned at is made.
        const places = asList(node.prefixItems);
        const placeAt = (i: number): Steps => [...steps, ['t', i]];
        const itemAt: Steps = [...steps, ['i']];
        const reached = places.reduce((most: number, _place, i) => (needed(placeAt(i)) ? i + 1 : most), 0);
        const n = Math.max(isInt(node.minItems) ? node.minItems : 0, reached, needed(itemAt) ? places.length + 1 : 0);
        const items = has(node, 'items') ? node.items : {};
        return Array.from({ length: n }, (_, i) => (i < places.length ? generate(places[i], root, plan, placeAt(i), depth + 1) : generate(items, root, plan, itemAt, depth + 1)));
    }
    if (type === 'string') return aString(node);
    if (type === 'integer') return Math.trunc(Math.max(1, isNumber(node.minimum) ? node.minimum : 1));
    if (type === 'number') return 1.0;
    if (type === 'boolean') return true;
    if (type === 'null') return null;
    if (truthy(get(node, 'allOf'))) return generate(members(node.allOf)[0], root, plan, steps, depth + 1);
    return 'x';
}

// ------------------------------------------------------------------------------------------- the stand-in cipher

function b64(data: Buffer): string {
    return data.toString('base64url');
}

function sha256(...parts: Buffer[]): Buffer {
    const hash = createHash('sha256');
    for (const part of parts) hash.update(part);
    return hash.digest();
}

/**
 * A compact JWE of the shape of gbcrep/1 (five segments, the second empty) with a stand-in cipher: a keyed SHA-256
 * keystream and a keyed digest for the tag. Not JOSE and not secure: a stand-in for a ciphertext, so that the probe can tell
 * what travels in clear.
 */
function standInJwe(plaintext: Buffer, opId: string, status: string): string {
    const key = sha256(Buffer.from(`probe-r22 stand-in ${opId} ${status}`, 'utf8'));
    const tagged = (label: string) => b64(sha256(key, Buffer.from(label, 'utf8')));
    const header = {
        alg: 'ECDH-ES', enc: 'A256GCM', typ: 'gbcrep+jwe', cty: 'application/json',
        epk: { kty: 'EC', crv: 'P-256', x: tagged('x'), y: tagged('y') },
        kid: tagged('kid'), gbr: 'gbcrep/1', op: opId, rqh: tagged('rqh'),
    };
    const iv = sha256(key, Buffer.from('iv', 'utf8')).subarray(0, 12);
    const blocks: Buffer[] = [];
    let length = 0;
    for (let counter = 0; length < plaintext.length; counter++) {
        const index = Buffer.alloc(4);
        index.writeUInt32BE(counter);
        const block = sha256(key, iv, index);
        blocks.push(block);
        length += block.length;
    }
    const stream = Buffer.concat(blocks);
    const ciphertext = Buffer.alloc(plaintext.length);
    for (let i = 0; i < plaintext.length; i++) ciphertext[i] = plaintext[i] ^ stream[i];
    const tag = sha256(key, ciphertext).subarray(0, 16);
    return [b64(Buffer.from(JSON.stringify(header), 'utf8')), '', b64(iv), b64(ciphertext), b64(tag)].join('.');
}

/** An object of exactly the members `names`, each a string, by structure. */
function stringsOnly(schema: unknown, root: unknown, names: readonly string[]): boolean {
    const node = follow(schema, root);
    const props = isObject(node) ? node.properties : null;
    if (!isObject(props) || Object.keys(props).sort().join() !== [...names].sort().join()) return false;
    return names.every((name) => { const member = follow(get(props, name), root); return isObject(member) && member.type === 'string'; });
}

/**
 * The HTTP response of an encrypted reply, by structure: an object with the member reply, a string, alone or beside rendered, the
 * masker's rendering (gbreply/1), an object of a head and a piece, strings, which holds nothing of the plaintext.
 */
function encryptedReplyShape(schema: unknown, root: unknown): boolean {
    const node = follow(schema, root);
    const props = isObject(node) ? node.properties : null;
    if (!isObject(props)) return false;
    const names = Object.keys(props).sort().join();
    if (names !== 'reply' && names !== 'rendered,reply') return false;
    const reply = follow(get(props, 'reply'), root);
    return isObject(reply) && reply.type === 'string' && (names === 'reply' || stringsOnly(get(props, 'rendered'), root, ['head', 'piece']));
}

/**
 * What a response's schema may be: itself and the members of its compositions (oneOf, anyOf, allOf) at every depth, a $ref
 * followed, the walk ending at a $ref already followed on the way. A union of the encrypted reply alone, which zod writes as
 * an anyOf, is an encrypted reply: its plaintext is read for sites, not the HTTP schema, where finding none skips the output.
 */
function alternativesOf(schema: unknown, root: unknown): unknown[] {
    const out: unknown[] = [];
    const stack: Array<readonly [unknown, ReadonlySet<string>]> = [[schema, new Set()]];
    while (stack.length > 0) {
        const [start, refsIn] = stack.pop() as readonly [unknown, ReadonlySet<string>];
        out.push(start);
        let node = (start === undefined ? null : start) as Json;
        let refs = refsIn;
        while (isObject(node) && typeof node.$ref === 'string' && !refs.has(node.$ref)) {
            refs = new Set([...refs, node.$ref]);
            node = pointer(root, node.$ref);
        }
        if (!isObject(node) || typeof node.$ref === 'string') continue;
        const members = ['oneOf', 'anyOf', 'allOf'].flatMap((key) => asList(node[key]));
        for (let i = members.length - 1; i >= 0; i--) stack.push([members[i], refs]);
    }
    return out;
}

// ------------------------------------------------------------------------------------------- the probe

/** The counts of a run. */
export type ProbeTally = {
    outputs: number; sites: number; admitted: number; canaries: number; inPlain: number; inStdout: number;
    unrepresentable: number; offPlaintext: number; invalid: number; controlsFailed: number; payloadInvalid: number;
};

/** What the probe found on one output that carries a secret. */
export type ProbeOutput = {
    readonly command: string;
    readonly operationId: string;
    readonly status: string;
    readonly kind: string;
    readonly encrypted: boolean;
    readonly sites: readonly { readonly label: string; readonly kind: 'marker' | 'name'; readonly admitted: boolean }[];
    readonly canaries: readonly { readonly label: string; readonly canary: string }[];
    /** The labels whose canary reached the declared stdout. */
    readonly leaked: readonly string[];
    readonly problems: readonly string[];
};

export type ProbeResult = {
    /** Green: at least one output with a secret, none red, every control held. */
    readonly ok: boolean;
    readonly tally: Readonly<ProbeTally>;
    readonly outputs: readonly ProbeOutput[];
    /** The red outputs, each named "<command> <status>". */
    readonly red: readonly string[];
    /** Why the view could not be read at all, when it could not. */
    readonly unreadable: readonly string[];
    /** The report, line by line. */
    readonly lines: readonly string[];
};

/** The probe on the CLI view in `documents` (cli.json and the documents it names). */
export function probeCliView(documents: ProbeDocuments): ProbeResult {
    const tally: ProbeTally = {
        outputs: 0, sites: 0, admitted: 0, canaries: 0, inPlain: 0, inStdout: 0, unrepresentable: 0, offPlaintext: 0,
        invalid: 0, controlsFailed: 0, payloadInvalid: 0,
    };
    const lines: string[] = [];
    const outputs: ProbeOutput[] = [];
    const red: string[] = [];
    const unreadable: string[] = [];
    const loaded = new Map<string, Json>();
    const load = (name: string): Json | undefined => {
        if (!loaded.has(name)) {
            if (!Object.prototype.hasOwnProperty.call(documents, name)) return undefined;
            loaded.set(name, documents[name] as Json);
        }
        return loaded.get(name);
    };
    const cli = load('cli.json');
    const commandList = isObject(cli) ? asList(cli.commands) : [];
    if (!isObject(cli)) unreadable.push('no cli.json');
    else if (!Array.isArray(cli.commands)) unreadable.push('cli.json has no list of commands');
    // (method, path) of every command: a method holds no space
    const commands = new Set(commandList.filter(isObject).map((c) => `${pyStr(c.method)} ${pyStr(c.path)}`));
    for (const c of commandList.filter(isObject)) {
        if (!Array.isArray(c.outputs)) {
            unreadable.push(`${pyStr(c.command)} has no list of outputs`);
            continue;
        }
        for (const out of c.outputs.filter(isObject)) {
            const kind = get(out, 'kind');
            if (kind === 'empty') continue;
            const docName = pyStr(truthy(get(out, 'from')) ? out.from : truthy(get(out, 'schema')) ? out.schema : '').split('#')[0];
            const doc = load(docName);
            if (doc === undefined) {
                unreadable.push(`${pyStr(c.command)} ${pyStr(out.status)} names ${pyRepr(docName)}, which the probe was not given`);
                continue;
            }
            const operation = asObject(get(asObject(get(asObject(get(doc, 'paths')), String(c.path))), String(c.method)));
            const response = asObject(follow(get(asObject(get(operation, 'responses')), String(out.status)), doc));
            const reply = isObject(response['x-gb-reply']) ? response['x-gb-reply'] : null;
            const media = get(out, 'mediaType');
            const httpSchema = get(asObject(get(asObject(get(response, 'content')), String(media))), 'schema');
            const encrypted = reply !== null && httpSchema !== null && alternativesOf(httpSchema, doc).some((b) => encryptedReplyShape(b, doc));
            const truth = encrypted && reply !== null ? get(reply, 'plaintext') : httpSchema;
            const found = secretSites(truth, doc);
            if (encrypted) {
                for (const site of secretSites(httpSchema, doc)) {
                    found.push({ steps: null, label: `(the encrypted reply itself) ${site.label}`, kind: site.kind, admitted: false, node: site.node });
                }
            }
            if (found.length === 0) continue;
            const operationId = pyStr(c.operationId);
            const status = pyStr(out.status);
            tally.outputs += 1;
            tally.sites += found.length;
            const plan: Plan = new Map();
            const canaries: { label: string; canary: string; admitted: boolean; kind: string }[] = [];
            found.forEach((site, i) => {
                tally.admitted += site.admitted ? 1 : 0;
                // one canary per instance location, where a string can be, and not above another site (whose canary
                // is on the way to it)
                const steps = site.steps;
                if (steps === null || plan.has(stepsKey(steps)) || !takesAString(site.node, doc)
                    || found.some((s) => s.steps !== null && s.steps.length > steps.length && startsWith(s.steps, steps))) return;
                const canary = `CANARY_R22_${operationId}_${status}_${i}`;
                plan.set(stepsKey(steps), { steps, canary });
                canaries.push({ label: site.label, canary, admitted: site.admitted, kind: site.kind });
            });
            const instance = generate(truth, doc, plan);
            // A schema the validator cannot read whole is refused, and the output red with the reason: never a pass.
            const refusals: string[] = [];
            const checked = (inst: Json, node: Json, from: unknown): string[] => {
                try {
                    return check(inst, node, from);
                } catch (error) {
                    if (!(error instanceof TooDeep)) throw error;
                    refusals.push(error.message);
                    return [error.message];
                }
            };
            const payloadErrors = checked(instance, truth, doc);
            const plain = compact(instance);
            let http: Json;
            let httpErrors: string[] = [];
            if (encrypted) {
                http = { reply: standInJwe(Buffer.from(plain, 'utf8'), operationId, status) };
                httpErrors = checked(http, httpSchema, doc);
            } else {
                http = instance;
            }
            const httpText = compact(http);
            const problems: string[] = [];
            let stdoutValue: Json;
            if (kind === 'response') {
                stdoutValue = http;
                if (encrypted) problems.push('the view of an encrypted reply prints the ciphertext, not its plaintext');
            } else if (kind === 'decrypted') {
                stdoutValue = instance;
                if (!encrypted) problems.push('decrypted, but the response is not an encrypted reply');
                else if (!same(pointer(doc, `#${afterHash(pyStr(has(out, 'schema') ? out.schema : ''))}`), get(reply, 'plaintext'))) {
                    problems.push('decrypted, but the view does not point at the plaintext');
                }
            } else if (kind === 'projection') {
                const stdoutSchema = isObject(out.stdout) ? out.stdout : {};
                const named = topNames(stdoutSchema, stdoutSchema);
                const projected: JsonObject = {};
                if (isObject(instance)) for (const [k, v] of Object.entries(instance)) if (named.has(k) && k !== 'stored') projected[k] = v;
                projected.stored = { kind: get(truthy(get(out, 'store')) ? out.store : {}, 'default'), location: `genesysbrain/default/${operationId}` };
                stdoutValue = projected;
                const errors = checked(projected, stdoutSchema, stdoutSchema);
                if (errors.length > 0) {
                    tally.invalid += 1;
                    problems.push(`the stdout falls outside its declared projection (${errors[0]})`);
                }
                if (encrypted && !same(pointer(doc, `#${afterHash(pyStr(has(out, 'from') ? out.from : ''))}`), get(reply, 'plaintext'))) {
                    problems.push('the projection of an encrypted reply does not take from its plaintext');
                }
            } else {
                stdoutValue = null;
                problems.push(`an output of kind ${pyRepr(kind)}`);
            }
            if (problems.some((p) => p.startsWith('the view') || p.startsWith('decrypted') || p.includes('does not take'))) tally.offPlaintext += 1;
            const stdout = compact(stdoutValue);
            const inPlain = canaries.filter((x) => holdsCanary(plain, x.canary)).map((x) => x.canary);
            const leaked = canaries.filter((x) => holdsCanary(stdout, x.canary)).map((x) => x.label);
            const inHttp = canaries.filter((x) => holdsCanary(httpText, x.canary));
            const unrepresentable = found.filter((s) => !s.admitted).map((s) => s.label);
            tally.canaries += canaries.length;
            tally.inPlain += inPlain.length;
            tally.inStdout += leaked.length;
            tally.unrepresentable += unrepresentable.length;
            tally.payloadInvalid += payloadErrors.length > 0 ? 1 : 0;
            if (inPlain.length !== canaries.length) {
                tally.controlsFailed += 1;
                problems.push('a canary is not in the serialization of the plaintext: the probe cannot see that leak');
            }
            if (leaked.length > 0) problems.push(`the canary of ${pyRepr(leaked)} reaches the declared stdout`);
            if (unrepresentable.length > 0) problems.push(`secret(s) the projection cannot represent: ${pyRepr(unrepresentable)}`);
            if (refusals.length > 0) problems.push(`a schema the probe cannot read whole: ${pyRepr(refusals)}`);
            const command = pyStr(c.command);
            lines.push(`scope: ${String(c.method).toUpperCase()} ${pyStr(c.path)} (${operationId}), response ${status}, CLI \`${command}\``);
            lines.push('  payload: ' + (encrypted && reply !== null
                ? `the plaintext of the encrypted reply ${pyStr(get(reply, 'profile'))} (the reply key ${pyJsonDumps(get(reply, 'replyKey'))})`
                : 'the HTTP response'));
            lines.push('  secret sites: ' + found.map((s) => `${s.label} (${s.kind}, ${s.admitted ? 'admitted' : 'NOT admitted'})`).join('; '));
            lines.push('  canaries: ' + canaries.map((x) => `${x.label}=${x.canary}`).join(', '));
            lines.push(`  synthetic payload validates against its schema: ${pyRepr(payloadErrors.length === 0)}` + (payloadErrors.length > 0 ? ` (${payloadErrors[0]})` : ''));
            if (encrypted) {
                lines.push(`  http serialization (the stand-in JWE) validates against the declared reply: ${pyRepr(httpErrors.length === 0)}`
                    + (httpErrors.length > 0 ? ` (${httpErrors[0]})` : '') + `; a canary in clear in it: ${pyRepr(inHttp.length > 0)}`);
            }
            lines.push(`  plaintext_serialization_exposes_each_canary: ${pyRepr(inPlain.length === canaries.length)} (${inPlain.length}/${canaries.length})`);
            lines.push(`  cli_view: ${pyStr(kind)}` + (kind === 'projection' ? `, omits ${pyRepr(get(out, 'omit'))}, store ${pyRepr(get(truthy(get(out, 'store')) ? out.store : {}, 'kinds'))}` : ''));
            lines.push(`  cli_stdout_exposes_a_canary: ${pyRepr(leaked.length > 0)}` + (leaked.length > 0 ? ` (${pyRepr(leaked)})` : ''));
            lines.push(`  cli_stdout: ${stdout}`);
            lines.push(`  verdict: ${problems.length > 0 ? `RED: ${problems.join('; ')}` : 'green'}`);
            if (problems.length > 0) red.push(`${command} ${status}`);
            outputs.push({
                command, operationId, status, kind: pyStr(kind), encrypted,
                sites: found.map((s) => ({ label: s.label, kind: s.kind, admitted: s.admitted })),
                canaries: canaries.map((x) => ({ label: x.label, canary: x.canary })), leaked, problems,
            });
        }
    }
    // the operations of the documents with a secret that no command prints
    const listed = new Set<string>();
    for (const name of [...loaded.keys()].sort()) {
        if (name === 'cli.json') continue;
        const doc = loaded.get(name);
        for (const [path, item] of Object.entries(asObject(get(doc, 'paths')))) {
            for (const [method, operation] of Object.entries(asObject(item))) {
                if (!isObject(operation) || commands.has(`${method} ${path}`)) continue;
                for (const [status, raw] of Object.entries(asObject(get(operation, 'responses')))) {
                    const r = asObject(follow(raw, doc));
                    if (!status.startsWith('2')) continue;
                    const schemas: Json[] = Object.values(asObject(get(r, 'content'))).filter(isObject).map((mt) => get(mt, 'schema'));
                    if (isObject(r['x-gb-reply'])) schemas.push(get(r['x-gb-reply'], 'plaintext'));
                    const labels = [...new Set(schemas.flatMap((s) => secretSites(s, doc).map((site) => site.label)))].sort();
                    if (labels.length > 0) listed.add(`${pyStr(get(operation, 'operationId'))} ${status} (${labels.join(', ')})`);
                }
            }
        }
    }
    lines.push(`outputs with a secret in the CLI view: ${tally.outputs}; secret sites: ${tally.sites} (admitted `
        + `${tally.admitted}); canaries in the plaintext serialization: ${tally.inPlain}/${tally.canaries}; canaries in `
        + `a CLI stdout: ${tally.inStdout}/${tally.canaries}; secrets the projection cannot represent: `
        + `${tally.unrepresentable}; views not on the plaintext: ${tally.offPlaintext}; stdout outside its declared `
        + `projection: ${tally.invalid}/${tally.outputs}; synthetic payloads outside their schema: ${tally.payloadInvalid}`);
    lines.push(`operations with a secret and no CLI command (nothing on stdout): ${[...listed].sort().join('; ') || 'none'}`);
    lines.push(`red outputs: ${red.join(', ') || 'none'}`);
    for (const reason of unreadable) lines.push(`unreadable: ${reason}`);
    lines.push("not_executed: no CLI or server implementation; the view's contract against synthetic payloads; the JWE is a stand-in");
    const ok = tally.outputs > 0 && red.length === 0 && tally.controlsFailed === 0 && unreadable.length === 0;
    return { ok, tally, outputs, red, unreadable, lines };
}

/** What follows the first '#' of a pointer into a document, or the whole text when it holds none. */
function afterHash(text: string): string {
    const at = text.indexOf('#');
    return at < 0 ? text : text.slice(at + 1);
}
