// The reading of JSON Schema the gate and the clients share: a pointer resolved against a document, JSON's equality, the
// vocabulary a schema of the surface may use (rule d), and a validator of an instance in that vocabulary -- what the job's
// outcome is checked with, against the worker's branches, in the gate (tools/surface/), and what the SDK checks a request with, against
// the schema the served document declares for it, and every answer with, against that schema opened (opened.ts; packages/sdk/src/client.ts).
// Its own code, and nothing of zod's:
// it reads what the declaration emits, not what zod meant. In the surface's package, which the clients import, so that the gate's
// reading and the clients' are one copy (tools/surface/jsonSchema.ts re-exports it).

import { firstItem, firstMember, inside, unless, type FormFault } from '../../masker-wire/src/formFault.ts';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

export function isObject(value: unknown): value is JsonObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Whether `key` is a member of `object` of its own: never one of Object's prototype, which
 * JavaScript's `in` and `object[key]` reach (`toString`, `constructor`). A name the declaration writes is looked up this
 * way, or a `required` naming `toString` would be among any schema's properties.
 */
export function has(object: object, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(object, key);
}

/** `object[key]` when it is the object's own member: undefined otherwise. */
export function own<T>(object: Readonly<Record<string, T>>, key: string): T | undefined {
    return has(object, key) ? object[key] : undefined;
}

/**
 * A JSON value as a message prints it: None for null or absent, True and False, a string quoted (pyStringRepr), a list and an object
 * by their members, each printed so.
 */
export function pyRepr(value: Json | undefined): string {
    if (value === undefined || value === null) return 'None';
    if (value === true) return 'True';
    if (value === false) return 'False';
    if (typeof value === 'string') return pyStringRepr(value);
    if (Array.isArray(value)) return `[${value.map(pyRepr).join(', ')}]`;
    if (isObject(value)) return `{${Object.entries(value).map(([k, v]) => `${pyStringRepr(k)}: ${pyRepr(v)}`).join(', ')}}`;
    return String(value);
}

/** The characters a quoted string writes escaped (pyStringRepr): the categories C and Z, but the space. */
const NOT_PRINTED = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u;

/**
 * A string as a message quotes it -- single quotes, or double ones when it holds a single one and no double one; the backslash and
 * that quote escaped; a tab, a newline and a carriage return by their letters; any other character of NOT_PRINTED by its code --, so
 * that a string holding a quote, a backslash or a control character reads as one value of one message.
 */
function pyStringRepr(text: string): string {
    const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
    let out = quote;
    for (const character of text) {
        const code = character.codePointAt(0) as number;
        if (character === quote || character === '\\') out += `\\${character}`;
        else if (character === '\t') out += '\\t';
        else if (character === '\n') out += '\\n';
        else if (character === '\r') out += '\\r';
        else if (character === ' ' || !NOT_PRINTED.test(character)) out += character;
        else if (code < 0x100) out += `\\x${code.toString(16).padStart(2, '0')}`;
        else if (code < 0x10000) out += `\\u${code.toString(16).padStart(4, '0')}`;
        else out += `\\U${code.toString(16).padStart(8, '0')}`;
    }
    return `${out}${quote}`;
}

/** `value` as JSON with every object's keys sorted, at every depth: what two values compare equal by. */
export function sortedJson(value: Json | undefined): string {
    const sortKeys = (v: Json | undefined): Json | undefined => {
        if (Array.isArray(v)) return v.map((x) => sortKeys(x) as Json);
        if (isObject(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k]) as Json]));
        return v;
    };
    return JSON.stringify(sortKeys(value) ?? null);
}

/** A value as a message names it: a string bare, anything else as pyRepr prints it. */
export const pyStr = (value: Json | undefined): string => (typeof value === 'string' ? value : pyRepr(value));

/**
 * A JSON value's truth as the gate reads it: null, false, 0, the empty string, list and object are false, and so is a member
 * absent. JavaScript's truth holds an empty list or object true, and a rule written with it would read true a flag given empty.
 */
export function pyTruthy(value: Json | undefined): boolean {
    if (value === undefined || value === null || value === false || value === 0 || value === '') return false;
    if (Array.isArray(value)) return value.length > 0;
    if (isObject(value)) return Object.keys(value).length > 0;
    return true;
}

/** Whether a member is none, as the gate reads one: absent, or null. */
export const isNone = (value: Json | undefined): value is null | undefined => value === undefined || value === null;

/** Whether a member says something, as a step, a line or a count is read: a text holding more than white space. */
export const saysSomething = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

/** Values sorted by the text each is printed as (pyStr), equal texts in the order given. */
export function sortedByStr(values: Iterable<Json>): Json[] {
    const keyed = [...values].map((value) => [pyStr(value), value] as const);
    return keyed.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, value]) => value);
}

/** The node a local pointer `#/a/b` names in `root`, or undefined. */
export function pointerGet(root: Json, ref: unknown): Json | undefined {
    if (typeof ref !== 'string' || !ref.startsWith('#/')) return undefined;
    let node: Json | undefined = root;
    for (const raw of ref.slice(2).split('/')) {
        const part = raw.replaceAll('~1', '/').replaceAll('~0', '~');
        if (isObject(node) && Object.prototype.hasOwnProperty.call(node, part)) node = node[part];
        else if (Array.isArray(node) && /^\d+$/.test(part) && Number(part) < node.length) node = node[Number(part)];
        else return undefined;
    }
    return node;
}

/** JSON's equality: true is not 1, and an object's keys are a set. */
export function jeq(a: Json | undefined, b: Json | undefined): boolean {
    if (typeof a === 'boolean' || typeof b === 'boolean') return typeof a === typeof b && a === b;
    if (typeof a === 'number' && typeof b === 'number') return a === b;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => jeq(x, b[i]));
    if (isObject(a) && isObject(b)) {
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length && keys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && jeq(a[key], b[key]));
    }
    return a === b;
}

export function jsonType(value: Json | undefined): string {
    if (value === null) return 'null';
    if (typeof value === 'boolean') return 'boolean';
    if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
    if (typeof value === 'string') return 'string';
    if (Array.isArray(value)) return 'array';
    if (isObject(value)) return 'object';
    return 'unknown';
}

export const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Resolves `#/...` pointers against one root: a document, or a bundled schema's own root. */
export type Resolver = (ref: unknown) => Json | undefined;

export function resolverOf(root: Json): Resolver {
    return (ref) => pointerGet(root, ref);
}

/**
 * A schema with its `$ref` followed to the node it names, every hop of the chain: undefined when one does not resolve, or when the
 * chain comes back to a `$ref` it has followed -- a cycle of `$ref`s names no schema, and the gate's walk of every `$ref` reports
 * it (rules.ts, walkRefs). No bound on the hops: a bound would answer a `$ref` still, which a reader takes for a schema without members.
 */
export function deref(schema: Json | undefined, resolve: Resolver): Json | undefined {
    let node = schema;
    const followed = new Set<string>();
    while (isObject(node) && typeof node.$ref === 'string') {
        if (followed.has(node.$ref)) return undefined;
        followed.add(node.$ref);
        const target = resolve(node.$ref);
        if (target === undefined) return undefined;
        node = target;
    }
    return node;
}

/** Whether the chain of `$ref` from `node` comes back to one it has followed: a cycle of `$ref`s, which names no schema. */
export function refCycle(node: Json | undefined, resolve: Resolver): boolean {
    let at = node;
    const followed = new Set<string>();
    while (isObject(at) && typeof at.$ref === 'string') {
        if (followed.has(at.$ref)) return true;
        followed.add(at.$ref);
        at = resolve(at.$ref);
    }
    return false;
}

/** The keywords a schema of the surface may use, its annotations, its types and its formats. */
export const JS_KEYWORDS = new Set(['type', 'properties', 'required', 'items', 'prefixItems', 'enum', 'const', 'oneOf', 'anyOf', 'allOf',
    'additionalProperties', 'propertyNames', 'minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'uniqueItems', 'pattern',
    'format', '$ref', 'description', 'default', 'title', '$defs']);
/** The surface's own annotations of a schema. */
export const JS_ANNOTATIONS = new Set(['x-gb-secret', 'x-gb-outcome-by-state']);
export const JS_TYPES = new Set(['null', 'boolean', 'object', 'array', 'number', 'string', 'integer']);
export const JS_FORMATS = new Set(['date-time', 'date', 'time', 'duration', 'email', 'idn-email', 'hostname', 'idn-hostname', 'ipv4',
    'ipv6', 'uri', 'uri-reference', 'iri', 'iri-reference', 'uuid', 'uri-template', 'json-pointer', 'relative-json-pointer', 'regex']);

export type Report = (source: string, where: string, message: string) => void;

/** Rule d: a schema well formed, in the vocabulary above, recursively; each problem reported where it is. */
export function checkSchema(schema: Json | undefined, where: string, resolve: Resolver, source: string, problem: Report): void {
    if (typeof schema === 'boolean') return;
    if (!isObject(schema)) {
        problem(source, where, 'a schema that is not an object');
        return;
    }
    for (const key of Object.keys(schema)) {
        if (!JS_KEYWORDS.has(key) && !JS_ANNOTATIONS.has(key)) problem(source, where, `unknown JSON Schema keyword ${pyRepr(key)}`);
    }
    if ('type' in schema) {
        const t = schema.type;
        if (typeof t === 'string') {
            if (!JS_TYPES.has(t)) problem(source, where, `type ${pyRepr(t)} is not a JSON Schema type`);
        } else if (Array.isArray(t) && t.length > 0 && t.every((x) => typeof x === 'string')) {
            const bad = (t as string[]).filter((x) => !JS_TYPES.has(x));
            if (bad.length > 0) problem(source, where, `type ${pyRepr(bad[0])} is not a JSON Schema type`);
            if (new Set(t).size !== t.length) problem(source, where, `type ${pyRepr(t)} repeats a type`);
        } else {
            problem(source, where, `type ${pyRepr(t)} is neither a type nor a list of types`);
        }
    }
    let props: JsonObject | null = null;
    if ('properties' in schema) {
        if (isObject(schema.properties)) props = schema.properties;
        else problem(source, where, 'properties is not an object');
    }
    if ('required' in schema) {
        const req = schema.required;
        if (!Array.isArray(req) || !req.every((x) => typeof x === 'string') || new Set(req).size !== req.length) {
            problem(source, where, 'required is not a list of distinct names');
        } else if (props === null) {
            if (req.length > 0) problem(source, where, 'required without properties');
        } else {
            for (const name of req as string[]) if (!has(props, name)) problem(source, where, `required ${name} is not among the properties`);
        }
    }
    if ('enum' in schema) {
        const e = schema.enum;
        if (!Array.isArray(e) || e.length === 0) problem(source, where, 'enum is empty or not a list');
        else if (e.some((x, i) => e.slice(i + 1).some((y) => jeq(x, y)))) problem(source, where, 'enum repeats a value');
    }
    for (const key of ['oneOf', 'anyOf', 'allOf', 'prefixItems']) {
        if (key in schema && (!Array.isArray(schema[key]) || (schema[key] as Json[]).length === 0)) problem(source, where, `${key} is empty or not a list`);
    }
    if ('additionalProperties' in schema && typeof schema.additionalProperties !== 'boolean' && !isObject(schema.additionalProperties)) {
        problem(source, where, 'additionalProperties is neither a boolean nor a schema');
    }
    if ('propertyNames' in schema && typeof schema.propertyNames !== 'boolean' && !isObject(schema.propertyNames)) problem(source, where, 'propertyNames is neither a boolean nor a schema');
    for (const key of ['minimum', 'maximum']) if (key in schema && !isNum(schema[key])) problem(source, where, `${key} is not a number`);
    if (isNum(schema.minimum) && isNum(schema.maximum) && schema.minimum > schema.maximum) problem(source, where, 'minimum above maximum');
    for (const [lo, hi] of [['minLength', 'maxLength'], ['minItems', 'maxItems']] as const) {
        for (const key of [lo, hi]) if (key in schema && (!isInt(schema[key]) || (schema[key] as number) < 0)) problem(source, where, `${key} is not a non-negative integer`);
        if (isInt(schema[lo]) && isInt(schema[hi]) && (schema[lo] as number) > (schema[hi] as number)) problem(source, where, `${lo} above ${hi}`);
    }
    if ('uniqueItems' in schema && typeof schema.uniqueItems !== 'boolean') problem(source, where, 'uniqueItems is not a boolean');
    if ('pattern' in schema) {
        if (typeof schema.pattern !== 'string') problem(source, where, 'pattern is not a string');
        else {
            try {
                new RegExp(schema.pattern, 'u');
            } catch (error) {
                problem(source, where, `pattern does not compile: ${(error as Error).message}`);
            }
        }
    }
    if ('format' in schema && !JS_FORMATS.has(schema.format as string)) problem(source, where, `format ${pyRepr(schema.format)} is not a known format`);
    if ('$ref' in schema) {
        if (typeof schema.$ref !== 'string' || resolve(schema.$ref) === undefined) problem(source, where, `$ref ${pyStr(schema.$ref)} does not resolve`);
        const extra = Object.keys(schema).filter((key) => key !== '$ref' && key !== 'description').sort();
        if (extra.length > 0) problem(source, where, `$ref beside ${pyRepr(extra)}`);
    }
    for (const key of ['description', 'title']) if (key in schema && typeof schema[key] !== 'string') problem(source, where, `${key} is not a string`);
    if ('x-gb-secret' in schema) {
        if (schema['x-gb-secret'] !== true) problem(source, where, 'x-gb-secret is not true');
        if (!isSecretStringType(schema.type)) problem(source, where, 'x-gb-secret on a schema that is not a string');
    }
    if ('x-gb-outcome-by-state' in schema) {
        const m = schema['x-gb-outcome-by-state'];
        if (!isObject(m) || !Object.values(m).every((v) => typeof v === 'string' && resolve(v) !== undefined)) {
            problem(source, where, 'x-gb-outcome-by-state is not a map of states to resolving pointers');
        }
    }
    if (props !== null) for (const [name, sub] of Object.entries(props)) checkSchema(sub, `${where}/properties/${name}`, resolve, source, problem);
    if ('items' in schema) {
        if (isObject(schema.items) || typeof schema.items === 'boolean') checkSchema(schema.items, `${where}/items`, resolve, source, problem);
        else problem(source, where, 'items is not a schema');
    }
    for (const key of ['oneOf', 'anyOf', 'allOf', 'prefixItems']) {
        if (Array.isArray(schema[key])) (schema[key] as Json[]).forEach((sub, i) => checkSchema(sub, `${where}/${key}/${i}`, resolve, source, problem));
    }
    if (isObject(schema.additionalProperties)) checkSchema(schema.additionalProperties, `${where}/additionalProperties`, resolve, source, problem);
    if (isObject(schema.propertyNames)) checkSchema(schema.propertyNames, `${where}/propertyNames`, resolve, source, problem);
    if ('$defs' in schema) {
        if (!isObject(schema.$defs)) problem(source, where, '$defs is not an object');
        else for (const [name, sub] of Object.entries(schema.$defs)) checkSchema(sub, `${where}/$defs/${name}`, resolve, source, problem);
    }
}

/** The one admitted form of a secret's type: a string, or a string and null for the repeat without the secret. */
export function isSecretStringType(type: Json | undefined): boolean {
    return type === 'string' || jeq(type, ['string', 'null']) || jeq(type, ['null', 'string']);
}

/** How many levels -- a `$ref`, a composition, a member or an item -- the validator reads before it refuses a schema. */
export const VALIDATE_DEPTH = 64;

/**
 * The refusal of a schema the validator cannot read whole: deeper than VALIDATE_DEPTH levels, where a cycle of `$ref` that never
 * reaches a member of the instance ends as well. Thrown, never an error among the others: as one, anyOf and oneOf would read it as a
 * branch that does not match, and a negative control as an outcome that does not validate.
 */
export class TooDeep extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'TooDeep';
    }
}

/**
 * A place, from 0, as every refusal names one where it would otherwise send back what the caller wrote: in a list, in a command line,
 * among an object's members in the order JSON.parse lists them, its integer-like names first.
 */
export const atPlace = (position: number): string => `at place ${position}, from 0`;

/** What a refusal says of a member its object does not declare: the member by its place among the object's, never its name. */
export const unknownMember = (position: number): string => `the member ${atPlace(position)}, is none the object declares`;

/**
 * The errors of `instance` against `schema`, in the vocabulary of checkSchema; throws TooDeep past VALIDATE_DEPTH levels. With `names`
 * false, a client's refusal: a member's name no property declares is said by its place among the members (atPlace), never written.
 */
export function validate(instance: Json | undefined, schema: Json | undefined, resolve: Resolver, at = '$', depth = 0, names = true): string[] {
    if (depth > VALIDATE_DEPTH) throw new TooDeep(`${at}: the schema is deeper than ${VALIDATE_DEPTH} levels`);
    if (schema === true || (isObject(schema) && Object.keys(schema).length === 0)) return [];
    if (schema === false) return [`${at}: no value is allowed`];
    if (!isObject(schema)) return [];
    if ('$ref' in schema) {
        const target = resolve(schema.$ref);
        if (target === undefined) return [`${at}: $ref ${pyStr(schema.$ref)} does not resolve`];
        return validate(instance, target, resolve, at, depth + 1, names);
    }
    const errors: string[] = [];
    const t = schema.type;
    if (t !== undefined) {
        const types = Array.isArray(t) ? t : [t];
        const actual = jsonType(instance);
        if (!(types.includes(actual) || (actual === 'integer' && types.includes('number')))) return [`${at}: a ${actual}, not ${pyStr(t)}`];
    }
    if ('const' in schema && !jeq(instance, schema.const)) errors.push(`${at}: not ${pyRepr(schema.const)}`);
    if ('enum' in schema && Array.isArray(schema.enum) && !schema.enum.some((v) => jeq(instance, v))) errors.push(`${at}: not one of ${pyRepr(schema.enum)}`);
    if (isObject(instance)) {
        const props = isObject(schema.properties) ? schema.properties : {};
        for (const name of (Array.isArray(schema.required) ? schema.required : []) as string[]) if (!has(instance, name)) errors.push(`${at}: lacks ${name}`);
        for (const [index, [name, value]] of Object.entries(instance).entries()) {
            // A member's name read against propertyNames, as a value is: the name is the instance there.
            const member = names ? name : `the member ${atPlace(index)}`;
            if ('propertyNames' in schema) errors.push(...validate(name, schema.propertyNames, resolve, `${at}: the name of ${member}`, depth + 1, names));
            if (has(props, name)) errors.push(...validate(value, props[name], resolve, `${at}.${name}`, depth + 1, names));
            else if (schema.additionalProperties === false) errors.push(names ? `${at}: property ${name} is not allowed` : `${at}: ${member}, is not allowed`);
            else if (isObject(schema.additionalProperties)) errors.push(...validate(value, schema.additionalProperties, resolve, names ? `${at}.${name}` : `${at}[${member}]`, depth + 1, names));
        }
    }
    if (Array.isArray(instance)) {
        // A list past its bound is refused by its bound alone, before its items are read and before the scan for repetitions: a client's
        // thousands of items cost one comparison.
        if (isInt(schema.maxItems) && instance.length > schema.maxItems) return [...errors, `${at}: more than ${schema.maxItems} items`];
        // A tuple's place read against its own schema, by its position (prefixItems), and items against the places past them alone, as
        // draft 2020-12 reads the two; a place the list does not reach is a length's to refuse (minItems), never prefixItems'.
        const places = Array.isArray(schema.prefixItems) ? schema.prefixItems : [];
        instance.forEach((value, i) => {
            if (i < places.length) errors.push(...validate(value, places[i], resolve, `${at}[${i}]`, depth + 1, names));
            else if ('items' in schema) errors.push(...validate(value, schema.items, resolve, `${at}[${i}]`, depth + 1, names));
        });
        if (isInt(schema.minItems) && instance.length < schema.minItems) errors.push(`${at}: fewer than ${schema.minItems} items`);
        // A repeat named by its place, from 0, never by what it holds: a list of ids refused quotes none of them.
        if (schema.uniqueItems === true) instance.forEach((y, j) => { if (instance.slice(0, j).some((x) => jeq(x, y))) errors.push(`${at}[${j}]: repeats an item before it`); });
    }
    if (typeof instance === 'string') {
        // Lengths in code points, as JSON Schema counts a string's length.
        const length = [...instance].length;
        if (isInt(schema.minLength) && length < schema.minLength) errors.push(`${at}: shorter than ${schema.minLength}`);
        if (isInt(schema.maxLength) && length > schema.maxLength) errors.push(`${at}: longer than ${schema.maxLength}`);
        if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern, 'u').test(instance)) errors.push(`${at}: does not match ${schema.pattern}`);
    }
    if (isNum(instance)) {
        if (isNum(schema.minimum) && instance < schema.minimum) errors.push(`${at}: below ${schema.minimum}`);
        if (isNum(schema.maximum) && instance > schema.maximum) errors.push(`${at}: above ${schema.maximum}`);
    }
    for (const sub of (Array.isArray(schema.allOf) ? schema.allOf : [])) errors.push(...validate(instance, sub, resolve, at, depth + 1, names));
    if (Array.isArray(schema.anyOf) && !schema.anyOf.some((sub) => validate(instance, sub, resolve, at, depth + 1, names).length === 0)) errors.push(`${at}: matches none of anyOf`);
    if (Array.isArray(schema.oneOf)) {
        const branches = schema.oneOf.map((sub) => validate(instance, sub, resolve, at, depth + 1, names));
        const n = branches.filter((found) => found.length === 0).length;
        // Where no branch holds, each one's first error says the form it asks, so that a refusal names what would hold.
        const forms = () => branches.map((found) => (found[0]!.startsWith(`${at}: `) ? found[0]!.slice(at.length + 2) : found[0]!)).join(', or ');
        if (n === 0) errors.push(`${at}: matches 0 branches of oneOf, not one: ${forms()}`);
        else if (n !== 1) errors.push(`${at}: matches ${n} branches of oneOf, not one`);
    }
    return errors;
}

/** Of a union's forms, the one that reads a value of this kind: a list's, or the object's that names most of its members; none for a plain value. */
function formOf(instance: Json, forms: readonly JsonObject[]): JsonObject | undefined {
    if (Array.isArray(instance)) return forms.find((form) => form.type === 'array');
    if (!isObject(instance)) return undefined;
    const names = (form: JsonObject) => Object.keys(isObject(form.properties) ? form.properties : {});
    const named = (form: JsonObject) => names(form).filter((name) => has(instance, name)).length;
    return forms.filter((form) => form.type === 'object').sort((a, b) => named(b) - named(a) || names(b).length - names(a).length)[0];
}

/**
 * Where `instance` is first off `schema`, as a payload's reader says where one is (packages/masker-wire/src/formFault.ts): what leads to the
 * value off its form, or to the name no property declares, a name's fault before a missing member's and that before a value's; null where it
 * holds. Of a union, the place inside the form that reads a value of its kind (formOf). The twin of the Python SDK's fault_in.
 */
export function faultIn(instance: Json, schema: Json | undefined, resolve: Resolver): FormFault | null {
    if (validate(instance, schema, resolve, '$', 0, false).length === 0) return null;
    const node = deref(schema, resolve);
    if (!isObject(node)) return unless(false);
    const forms = [node.oneOf, node.anyOf].flatMap((union) => (Array.isArray(union) ? union : [])).map((form) => deref(form, resolve)).filter(isObject);
    if (forms.length > 0) {
        const form = formOf(instance, forms);
        return (form === undefined ? null : faultIn(instance, form, resolve)) ?? unless(false);
    }
    if (Array.isArray(instance) && !(isInt(node.maxItems) && instance.length > node.maxItems) && !(isInt(node.minItems) && instance.length < node.minItems)) {
        const places = Array.isArray(node.prefixItems) ? node.prefixItems : [];
        return firstItem(instance, (item, place) => faultIn(item, place < places.length ? places[place] : own(node, 'items'), resolve)) ?? unless(false);
    }
    if (isObject(instance)) {
        const declared = isObject(node.properties) ? node.properties : {};
        const stranger = Object.keys(instance).find((name) => (!has(declared, name) && node.additionalProperties === false)
            || ('propertyNames' in node && validate(name, node.propertyNames, resolve, '$', 0, false).length > 0));
        if (stranger !== undefined) return { at: [stranger], stranger: true };
        const missing = (Array.isArray(node.required) ? node.required as string[] : []).find((name) => !has(instance, name));
        if (missing !== undefined) return inside(missing, unless(false));
        return firstMember(instance, (held, name) => faultIn(held as Json, has(declared, name) ? declared[name] : own(node, 'additionalProperties'), resolve)) ?? unless(false);
    }
    return unless(false);
}
