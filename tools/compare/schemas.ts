// One schema against its later one, each difference found by the rule that says what it is worth (rules.ts). The comparison reads what a
// schema of the surface may hold (packages/surface/src/jsonSchema.ts), and says of a keyword it does not read that it changed, for a
// person to read, rather than nothing.
//
// A SCHEMA IS READ BY ITS SIDE. The one a server takes and the one it answers are worth two things, and a component may be both: a pair
// of schemas is read once for each side, never once for both, or a value taken away would be judged as the first operation holds it.
//
// A SCHEMA IS READ BY ITS FORMS. A union, a list of types and a type alone are one thing said three ways: each is the list of the forms
// a value may have, a union's own flattened, and the forms of the two schemas are paired before anything in them is compared: by the
// component each names, by what each holds, by the constants that tell it apart, by what it requires, by most of its members' names.
// A union beside a type or beside members is one more thing asked of a value, and is read by itself (compareForms); but one that lists
// what is known beside any other asks nothing, and is a union with all the node takes (known). Of `oneOf` one form alone may hold: where
// nothing tells two of them apart, a change of either is a person's to read (atOnce).

import { createHash } from 'node:crypto';
import { deref, has, isObject, jeq, jsonType, sortedJson, validate, type Json, type JsonObject, type Resolver } from '../../packages/surface/src/jsonSchema.ts';
import { RULES, type RuleId } from './rules.ts';
import { takesTexts } from './texts.ts';

export type Side = 'request' | 'answer';

/** Where a schema stands: what a finding says of it, the names a reader knows it by, and the component it is in, none for a schema an operation writes itself. */
export type Place = { readonly text: string; readonly names: readonly string[]; readonly component: string | null };

/** `names`: those of the thing that changed, a member's, a value's; where it has none of its own, the place's. `marks`: as a finding's (rules.ts). */
export type Found = { readonly rule: RuleId; readonly place: Place; readonly detail: string; readonly names: readonly string[]; readonly marks: readonly string[] };

export type Reading = {
    readonly before: Resolver;
    readonly after: Resolver;
    readonly side: Side;
    /**
     * Of what a command prints or a tool answers, which hands its own schema with it, the components an operation answers: said to hold
     * less, one of them sends nothing new, and what it loses is said where its operation is read. Null for an operation's own schema.
     */
    readonly printed: ReadonlySet<string> | null;
    /** Who holds what no component names: a parameter the operations share is read once for each, so that each is said to meet its change. */
    readonly holder: string;
    /** Each pair of schemas already read, on its side. */
    readonly read: Set<string>;
    readonly say: (found: Found) => void;
};

const ids = new WeakMap<object, number>();
let next = 0;
const idOf = (node: object): number => {
    if (!ids.has(node)) ids.set(node, next++);
    return ids.get(node) as number;
};

/** One thing a schema of the tree's documents lets an answer hold, as both halves of the gate name it: a schema's node, and what of it; or a form (`form`), of which no answer shows the whole. */
export const mark = (node: object, kind: 'any' | 'member' | 'without' | 'value' | 'type' | 'bound' | 'form' | 'text' | 'repeat', name = ''): string => `${idOf(node)} ${kind} ${name}`;

/** The name of a member no document declares, which an object declared open may hold. */
export const UNDECLARED = '*';

/** What a schema says to a person, and to no program. */
const WORDS = ['description', 'title', 'examples', '$comment'];

/** The two unions: of one a value has a single form, of the other one at the least. */
const UNIONS = ['oneOf', 'anyOf'] as const;

/** The keywords that say which values a schema allows. */
const ASKING = ['type', 'properties', 'required', 'items', 'prefixItems', 'enum', 'const', ...UNIONS, 'allOf', 'additionalProperties', 'propertyNames',
    'minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'uniqueItems', 'pattern', 'format', '$ref'];

/** Those that say something else, and allow whatever is allowed without them. */
const BESIDE = new Set([...WORDS, 'default', 'deprecated', '$defs', 'x-gb-secret', 'x-gb-outcome-by-state']);

/** The keywords the comparison reads, each by a rule; another is said to have changed. */
const READ = new Set([...ASKING, ...BESIDE]);

type Bounds = ReadonlyArray<readonly [string, 1 | -1]>;
const [LENGTH, COUNT, SIZE]: readonly [Bounds, Bounds, Bounds] = [[['minLength', -1], ['maxLength', 1]], [['minItems', -1], ['maxItems', 1]], [['minimum', -1], ['maximum', 1]]];
/** The bounds of each type; of a value of any, all of them. */
const BOUNDS: Readonly<Record<string, Bounds>> = { string: LENGTH, array: COUNT, integer: SIZE, number: SIZE, any: [...LENGTH, ...COUNT, ...SIZE] };

/** The keywords two schemas are held to one another by, part by part; the others, by being the same or left out. */
const BY_PART = new Set(['type', 'properties', 'required', 'items', 'prefixItems', 'enum', 'const', ...UNIONS, 'allOf', 'additionalProperties', 'propertyNames', '$defs', 'default', 'deprecated', ...WORDS]);

type Form = { readonly node: JsonObject; readonly type: string; readonly name: string | null };

/** What a keyword says where it asks nothing, as if it were not there. */
const NOTHING: Readonly<Record<string, Json>> = { minLength: 0, minItems: 0, uniqueItems: false };
const asks = (node: JsonObject, word: string): Json | undefined => (node[word] === NOTHING[word] ? undefined : node[word]);

/** The keywords of a node that holds another schema whole, under an `allOf` of one, and asks nothing beside it but its type. */
const WRAPPER = new Set(['type', 'allOf', '$defs', 'default', 'deprecated', ...WORDS]);
const wraps = (node: JsonObject): boolean => Array.isArray(node.allOf) && node.allOf.length === 1 && Object.keys(node).every((key) => WRAPPER.has(key));

const narrowedAs = new WeakMap<JsonObject, { readonly made: JsonObject | false | null }>();

/**
 * What a node allows that holds another schema whole and names a type beside it: the forms and the values of that schema which are of that
 * type. Null where the type leaves out none of them, as at a tool's root, which the protocol wants an object's.
 */
function narrowed(node: JsonObject, resolve: Resolver): JsonObject | false | null {
    const known = narrowedAs.get(node);
    if (known !== undefined) return known.made;
    const [inner] = node.allOf as [Json];
    const types = [node.type].flat() as string[];
    const of = (type: string): boolean => types.includes(type) || (type === 'integer' && types.includes('number'));
    const make = (): JsonObject | false | null => {
        const held = nodeOf(inner, resolve);
        if (held === false || formsOf(inner, resolve).forms.every(({ node: form, type }) => of(type) && !typeless(form))) return null;
        const beside = Object.fromEntries(Object.entries(node).filter(([key]) => key !== 'type' && key !== 'allOf'));
        const union = unionOf(held);
        if (union !== null) {
            const forms = union.map((form) => ({ type: node.type as Json, allOf: [form] })).filter((form) => nodeOf(form, resolve) !== false);
            return forms.length > 0 && { ...held, ...beside, [unionsOf(held)[0] as string]: forms };
        }
        const kept = new Set(typeless(held) ? types : typesOf(held).flatMap((type) => (of(type) ? [type] : type === 'number' && types.includes('integer') ? ['integer'] : [])));
        return kept.size > 0 && { ...held, ...beside, type: kept.size === 1 ? ([...kept][0] as string) : [...kept] };
    };
    const made = make();
    narrowedAs.set(node, { made });
    return made;
}

/** The schema a node holds whole, where it allows nothing else by itself: a tool's output, and a component described where it is used. */
const wrapped = (node: JsonObject, resolve: Resolver): Json | undefined => (wraps(node) && (node.type === undefined || narrowed(node, resolve) === null) ? (node.allOf as Json[])[0] : undefined);

/** What a schema says beside the one it names, by a `$ref` or whole under an `allOf`: it is said of this place alone. */
function besideOf(schema: Json | undefined, resolve: Resolver): JsonObject {
    if (!isObject(schema)) return {};
    const inner = typeof schema.$ref === 'string' ? null : wrapped(schema, resolve);
    if (inner === undefined) return {};
    const named = inner === null ? ['$ref'] : ['type', 'allOf', '$defs'];
    return { ...(inner === null ? {} : besideOf(inner, resolve)), ...Object.fromEntries(Object.entries(schema).filter(([key]) => !named.includes(key))) };
}

/** The component a schema names, whole. */
function componentOf(schema: Json | undefined, resolve: Resolver): string | null {
    if (!isObject(schema)) return null;
    return typeof schema.$ref === 'string' ? (schema.$ref.split('/').at(-1) as string) : componentOf(wrapped(schema, resolve), resolve);
}

/** The schema that allows any value, one for them all: a schema read within itself ends where it is met again. */
const ANY: JsonObject = {};

/** Whether a value is of a type: an integer is a number too. */
const isOf = (value: Json, type: string): boolean => jsonType(value) === type || (type === 'number' && jsonType(value) === 'integer');

/** The values a node is closed to: null where it takes any. */
const listOf = (node: JsonObject): readonly Json[] | null => ('const' in node ? [node.const as Json] : Array.isArray(node.enum) ? node.enum : null);

/** Whether a node names no type and no value: one that speaks of members takes whatever is no object too. */
const typeless = (node: JsonObject): boolean => node.type === undefined && listOf(node) === null;

/** The unions a node holds, by their words. */
export const unionsOf = (node: JsonObject): ReadonlyArray<(typeof UNIONS)[number]> => UNIONS.filter((word) => Array.isArray(node[word]));

const CONSTANT = new Set(['const', 'enum', 'type', ...WORDS]);
const lists = new WeakMap<JsonObject, JsonObject>();

/**
 * A union's constants as the one list of values they are: `oneOf: [{ const: 'a' }, { const: 'b' }]` is an enum said another way, each
 * value with its words. One node for each it is made of, which both halves of the gate mark.
 */
function listed(node: JsonObject): JsonObject {
    const known = lists.get(node);
    if (known !== undefined) return known;
    const [word, second] = unionsOf(node);
    if (word === undefined || second !== undefined || listOf(node) !== null) return node;
    const forms = node[word] as Json[];
    const constants = forms.filter((form): form is JsonObject => isObject(form) && (listOf(form) !== null || form.type === 'null') && Object.keys(form).every((key) => CONSTANT.has(key)));
    const values = constants.flatMap((form) => (listOf(form) ?? [null]).filter((value) => form.type === undefined || [form.type].flat().some((type) => isOf(value, String(type)))));
    if (constants.length < Math.min(2, forms.length) || new Set(values.map((value) => sortedJson(value))).size < values.length) return node;
    const said = constants.map((form) => WORDS.map((name) => form[name] ?? null));
    const list: JsonObject = { type: [...new Set(values.map(jsonType))], enum: values, ...(said.flat().some((one) => one !== null) ? { $comment: said } : {}) };
    const rest = Object.fromEntries(Object.entries(node).filter(([key]) => key !== word));
    const others = forms.filter((form) => !(constants as Json[]).includes(form));
    const made: JsonObject = others.length === 0 ? { ...list, ...rest } : { ...rest, [word]: [list, ...others] };
    lists.set(node, made);
    return made;
}

const knownAs = new WeakMap<JsonObject, JsonObject>();

/**
 * A node that lists, beside what it asks, the forms that are known and any value at all, as an MCP tool's answer may: the list asks nothing.
 * It is read as the union it is, of the forms known and of whatever the node takes; or, where one of them is of a value the node refuses,
 * without them, their change a word's.
 */
function known(node: JsonObject, resolve: Resolver): JsonObject {
    const made = knownAs.get(node);
    if (made !== undefined) return made;
    const forms = Array.isArray(node.anyOf) ? node.anyOf : [];
    const named = forms.filter((form) => form !== true && !(isObject(form) && Object.keys(form).every((key) => BESIDE.has(key))));
    const asks = ASKING.filter((key) => key !== 'anyOf' && node[key] !== undefined);
    if (asks.length === 0 || named.length === forms.length) return node;
    // Met again within itself while it is read, it is as it is written.
    knownAs.set(node, node);
    const asked = Object.fromEntries(asks.map((key) => [key, node[key] as Json]));
    const beside = Object.fromEntries(Object.entries(node).filter(([key]) => key !== 'anyOf' && !asks.includes(key)));
    const takes = taking(resolve, resolve, { bounds: true });
    const union = named.every((form) => takes(form, asked)) ? { ...beside, anyOf: [...named, asked] } : { ...beside, ...asked, $comment: [node.$comment ?? null, ...named] };
    knownAs.set(node, union);
    return union;
}

/** The node a schema is, its references followed: false where no value is allowed, and an empty one where any is. */
export function nodeOf(schema: Json | undefined, resolve: Resolver): JsonObject | false {
    const node = schema === undefined ? ANY : deref(schema, resolve);
    if (node === false) return false;
    if (!isObject(node)) return ANY;
    const inner = wrapped(node, resolve);
    if (inner !== undefined) return nodeOf(inner, resolve);
    return wraps(node) ? (narrowed(node, resolve) as JsonObject | false) : known(listed(node), resolve);
}

/** A union's forms, where the node is one and asks nothing else of the value beside them. */
export function unionOf(node: JsonObject): readonly Json[] | null {
    const [word] = unionsOf(node);
    return word !== undefined && ASKING.every((key) => key === word || node[key] === undefined) ? (node[word] as Json[]) : null;
}

/** A union that stands beside what else a node asks, by itself. */
const alone = (node: JsonObject, word: string): JsonObject => ({ [word]: node[word] as Json });

/** The types a node names; where it names none, its values', or an object's if it speaks of members. */
export function typesOf(node: JsonObject): readonly string[] {
    if (node.type !== undefined) return [node.type].flat() as string[];
    const values = listOf(node);
    if (values !== null) return [...new Set(values.map(jsonType))];
    return isObject(node.properties) || Array.isArray(node.required) ? ['object'] : [];
}

/** An object's members, but one whose schema allows no value, which the object refuses as if it did not declare it. */
export const membersOf = (node: JsonObject): JsonObject => (isObject(node.properties) ? Object.fromEntries(Object.entries(node.properties).filter(([, schema]) => schema !== false)) : {});

/** The names an object refuses, one by one. */
const refusedBy = (node: JsonObject): readonly string[] => (isObject(node.properties) ? Object.entries(node.properties).filter(([, schema]) => schema === false).map(([name]) => name) : []);

export const requiredOf = (node: JsonObject): ReadonlySet<string> => new Set(Array.isArray(node.required) ? (node.required as string[]) : []);

/** Whether an object refuses a member of this name, or of any it does not declare. */
export const refuses = (node: JsonObject, name?: string): boolean => node.additionalProperties === false || (name !== undefined && isObject(node.properties) && node.properties[name] === false);

function formsOf(schema: Json | undefined, resolve: Resolver, unions: Map<string, JsonObject> = new Map()): { readonly forms: readonly Form[]; readonly unions: ReadonlyMap<string, JsonObject> } {
    const node = nodeOf(schema, resolve);
    if (node === false) return { forms: [], unions };
    const name = componentOf(schema, resolve);
    const union = unionOf(node);
    if (union !== null) {
        if (name !== null) unions.set(name, node);
        return { forms: union.flatMap((form) => formsOf(form, resolve, unions).forms), unions };
    }
    const types = typesOf(node);
    return { forms: (types.length === 0 ? ['any'] : types).map((type) => ({ node, type, name })), unions };
}

/** The values a form is closed to, those of its own type: null where it takes any. */
const valuesOf = ({ node, type }: Form): readonly Json[] | null => listOf(node)?.filter((value) => isOf(value, type)) ?? (type === 'null' ? [null] : null);

/** Whether a form is any value at all, and not one of any type that something else is asked of. */
const free = ({ node, type }: Form): boolean => type === 'any' && Object.keys(node).every((key) => BESIDE.has(key));

/** Whether a schema asks anything of a value. */
const asking = (schema: Json | undefined, resolve: Resolver): boolean => { const node = nodeOf(schema, resolve); return node === false || Object.keys(node).some((key) => !BESIDE.has(key)); };

/** The constants a form's members are held to, by which a program tells it from the others. */
function constantsOf(form: Form, resolve: Resolver): ReadonlyMap<string, string> {
    const constants = new Map<string, string>();
    for (const [name, schema] of Object.entries(membersOf(form.node))) {
        const node = nodeOf(schema, resolve);
        if (node !== false && 'const' in node) constants.set(name, sortedJson(node.const));
    }
    return constants;
}

/** A value in a finding's words, a long one by its first and by a digest of the whole: two that differ never read alike. */
const quoted = (value: Json | undefined): string => {
    const text = typeof value === 'string' ? value : sortedJson(value);
    return text.length > 60 ? `${text.slice(0, 48)}… #${createHash('sha256').update(text).digest('hex').slice(0, 8)}` : text;
};

/** What changed, from what to what: an entry of accepted.json lets this through, and no other change of the same part. */
export const changed = (was: Json | undefined, is: Json | undefined): string => `${was === undefined ? 'none' : quoted(was)} is ${is === undefined ? 'none' : quoted(is)}`;

/** A form in a finding's words: the component it is, the members it requires, or its type. */
const said = (form: Form): string => {
    const { node, type, name } = form;
    const values = type === 'null' ? null : valuesOf(form);
    return name ?? (type === 'object' ? `{${[...requiredOf(node)].join(', ')}}` : values === null ? type : values.map(quoted).join(', '));
};

const NUMBERS = new Set(['integer', 'number']);
const kindOf = (type: string): string => (NUMBERS.has(type) ? 'number' : type);

/** The forms of two schemas: those of the one that are of the other, and those it has less, and more. */
type Paired = { readonly both: ReadonlyArray<readonly [Form, Form]>; readonly less: readonly Form[]; readonly more: readonly Form[] };

/** The forms of the two schemas, paired; those left are less, or more. An integer and a number are two types and one kind of value. */
function paired(before: readonly Form[], after: readonly Form[], r: Reading): Paired {
    const less = new Set(before);
    const more = new Set(after);
    const both: Array<readonly [Form, Form]> = [];
    const pair = (alike: (x: Form, y: Form) => boolean): void => {
        for (const x of less) {
            const y = [...more].find((form) => kindOf(form.type) === kindOf(x.type) && alike(x, form));
            if (y === undefined) continue;
            both.push([x, y]);
            less.delete(x);
            more.delete(y);
        }
    };
    const constants = (x: Form, y: Form): readonly [ReadonlyMap<string, string>, ReadonlyMap<string, string>] => [constantsOf(x, r.before), constantsOf(y, r.after)];
    const same = (one: Iterable<unknown>, other: Iterable<unknown>): boolean => sortedJson([...one].map(String).sort()) === sortedJson([...other].map(String).sort());
    const of = (forms: Iterable<Form>, type: string): number => [...forms].filter((form) => kindOf(form.type) === kindOf(type)).length;
    const lists = (forms: Iterable<Form>, type: string): number => of([...forms].filter((form) => valuesOf(form) !== null), type);
    const others = (forms: Iterable<Form>, type: string): number => of(forms, type) - lists(forms, type);
    const wordless = ({ node, type }: Form): string => sortedJson({ ...Object.fromEntries(Object.entries(node).filter(([key]) => !BESIDE.has(key))), type });
    pair((x, y) => x.name !== null && x.name === y.name);
    pair((x, y) => sortedJson(x.node) === sortedJson(y.node));
    pair((x, y) => wordless(x) === wordless(y));
    pair((x, y) => { const [a, b] = [valuesOf(x), valuesOf(y)]; return a !== null && b !== null && same(a.map(sortedJson), b.map(sortedJson)); });
    pair((x) => of(before, x.type) === 1 && of(after, x.type) === 1);
    pair((x, y) => { const [a, b] = constants(x, y); return a.size > 0 && same(a, b); });
    pair((x, y) => x.type === 'object' && requiredOf(x.node).size > 0 && same(requiredOf(x.node), requiredOf(y.node)));
    pair((x) => x.type !== 'object' && of(less, x.type) === 1 && of(more, x.type) === 1);
    pair((x, y) => valuesOf(x) !== null && valuesOf(y) !== null && lists(less, x.type) === 1 && lists(more, x.type) === 1);
    pair((x, y) => x.type !== 'object' && valuesOf(x) === null && valuesOf(y) === null && others(less, x.type) === 1 && others(more, x.type) === 1);
    pair((x, y) => {
        const [a, b] = constants(x, y);
        const [one, other] = [Object.keys(membersOf(x.node)), Object.keys(membersOf(y.node))];
        const told = [...a].some(([name, value]) => b.has(name) && b.get(name) !== value);
        return x.type === 'object' && !told && 2 * one.filter((name) => other.includes(name)).length >= Math.max(one.length, other.length, 1);
    });
    return { both, less: [...less], more: [...more] };
}

/** Whether a schema holds a secret, at any depth. */
export function holdsSecret(schema: Json | undefined, resolve: Resolver, seen: Set<object> = new Set()): boolean {
    const node = nodeOf(schema, resolve);
    if (node === false || seen.has(node)) return false;
    seen.add(node);
    const parts = [...Object.values(membersOf(node)), node.items, node.additionalProperties, ...[node.oneOf, node.anyOf, node.allOf, node.prefixItems].flatMap((list) => (Array.isArray(list) ? list : []))];
    return node['x-gb-secret'] === true || parts.some((part) => isObject(part) && holdsSecret(part, resolve, seen));
}

/**
 * Whether a new form of a union an answer holds keeps what each form had: each member they all require, required, of a type one of them
 * gave it. A program that reads those and nothing else reads the new form too.
 */
function keeps(form: Form, before: readonly Form[], r: Reading): boolean {
    const others = before.filter((other) => other.type === form.type);
    const typesIn = (other: Form, name: string, resolve: Resolver) => formsOf(membersOf(other.node)[name], resolve).forms.map(({ type }) => type);
    const common = [...requiredOf((others[0] as Form).node)].filter((name) => others.every((other) => requiredOf(other.node).has(name)));
    return common.every((name) => {
        const known = new Set(others.flatMap((other) => typesIn(other, name, r.before)));
        return requiredOf(form.node).has(name) && (known.has('any') || typesIn(form, name, r.after).every((type) => known.has(type)));
    });
}

/** Whether two lists of nodes are held to one another for the first time: a schema read within itself ends where it is met again. */
const once = (seen: Set<string>, one: ReadonlyArray<object>, other: ReadonlyArray<object>): boolean => {
    const key = `${one.map(idOf).join()} ${other.map(idOf).join()}`;
    return !seen.has(key) && seen.add(key) !== undefined;
};

type Takes = (one: Json | undefined, other: Json | undefined) => boolean;

/** What else than itself takes a text's form, one that writes what the other did (`texts`), or a bound, a wider one (`bounds`); or `formats` set aside. */
type Looser = { readonly texts?: boolean; readonly bounds?: boolean; readonly formats?: boolean };

/**
 * Whether a later schema takes each value an earlier one takes. Read by structure, so that a schema said another way may be called one
 * that does not, and never the reverse; but, with `texts`, for a text's form, which is held to the texts the earlier one writes. `back`
 * is the same asked the other way about, and `held` what the two have found: a pair met again within itself is taken for true.
 */
function taking(from: Resolver, to: Resolver, looser: Looser = {}, back?: Takes, held: Map<string, boolean> = new Map()): Takes {
    const takes: Takes = (one, other) => {
        const [a, b] = [nodeOf(one, from), nodeOf(other, to)];
        if (a === false || b === false) return a === false;
        const pair = `${idOf(a)} ${idOf(b)}`;
        const found = held.get(pair);
        if (found !== undefined) return found;
        const before = held.size;
        held.set(pair, true);
        if (takesNode(one, other, a, b)) return true;
        // What was found true meanwhile may lean on this one.
        for (const later of [...held.keys()].slice(before)) if (held.get(later) === true) held.delete(later);
        held.set(pair, false);
        return false;
    };
    const reverse = back ?? taking(to, from, looser, takes, held);
    const takesNode = (one: Json | undefined, other: Json | undefined, a: JsonObject, b: JsonObject): boolean => {
        const [forms, later] = [formsOf(one, from).forms, formsOf(other, to).forms];
        if (rivals(other, to).length === 0) return forms.every((x) => later.some((y) => takesForm(x, y)));
        // One form alone may hold, where a value might be of several: the same forms by the same word take the same values, and of others nobody can say.
        const [was, is] = [unionOf(a), unionOf(b)];
        if (was === null || is === null || was.length !== is.length || unionsOf(a)[0] !== unionsOf(b)[0]) return false;
        const left = [...is];
        return was.every((x) => { const at = left.findIndex((y) => takes(x, y) && reverse(y, x)); return at >= 0 && left.splice(at, 1).length === 1; });
    };
    const takesForm = (x: Form, y: Form): boolean => {
        const [a, b] = [x.node, y.node];
        const [was, is] = [valuesOf(x), valuesOf(y)];
        if (y.type !== 'any' && y.type !== x.type && !(y.type === 'number' && x.type === 'integer')) return false;
        if (typeless(a) && b.type !== undefined) return false;
        if (is !== null && (was === null || was.some((value) => !is.some((known) => jeq(known, value))))) return false;
        const wider = (key: string): boolean => (BOUNDS.any as Bounds).some(([word, more]) => word === key && typeof a[key] === 'number' && (Number(b[key]) - a[key]) * more >= 0);
        const alike = (key: string): boolean => asks(b, key) === undefined || jeq(a[key], b[key]) || (looser.bounds === true && wider(key)) || (looser.formats === true && key === 'format') || (looser.texts === true && key === 'pattern' && typeof a.pattern === 'string' && takesTexts(a.pattern, String(b.pattern)));
        if (Object.keys(b).some((key) => !BY_PART.has(key) && !alike(key))) return false;
        // What a value is of beside its own form: a component one of them names may have changed under the same name.
        if (!together(b).every((y) => together(a).some((x) => takes(x, y))) || !unionsOf(b).every((word) => a[word] !== undefined && takes(alone(a, word), alone(b, word)))) return false;
        const [places, others] = [a.prefixItems, b.prefixItems].map((list) => (Array.isArray(list) ? list : [])) as [Json[], Json[]];
        const of = (type: string): boolean => x.type === type || x.type === 'any';
        if (of('array') && (others.length > places.length || places.some((place, at) => !takes(place, others[at] ?? b.items)) || !takes(a.items, b.items))) return false;
        if (!of('object')) return true;
        const [members, later] = [membersOf(a), membersOf(b)];
        const [others1, others2] = [a.additionalProperties, b.additionalProperties];
        return [...requiredOf(b)].every((name) => requiredOf(a).has(name))
            && Object.entries(members).every(([name, schema]) => (has(later, name) ? takes(schema, later[name]) : !refuses(b, name) && takes(schema, others2)))
            && [...Object.keys(later), ...refusedBy(b)].every((name) => has(members, name) || refuses(a, name))
            && (!refuses(b) || refuses(a)) && (!isObject(others2) || refuses(a) || (isObject(others1) && takes(others1, others2)))
            && (b.propertyNames === undefined || takes(a.propertyNames, b.propertyNames));
    };
    return takes;
}

/** How a schema takes a value, or all that is of a form. No SDK reads a text's `format`, and a program may: what is taken but for one is no more of the same. */
type Taken = 'taken' | 'format' | 'refused';

/** A schema that takes no text for its format, at any depth: a form that no text has stands in each one's place. */
const unformatted = new WeakMap<object, JsonObject>();
function withoutFormats(schema: Json | undefined): Json | undefined {
    if (Array.isArray(schema)) return schema.map((one) => withoutFormats(one) as Json);
    if (!isObject(schema)) return schema;
    const { format, ...others } = schema;
    const read = typeof format === 'string' ? { ...others, pattern: '^(?!)' } : schema;
    const made = unformatted.get(schema) ?? Object.fromEntries(Object.entries(read).map(([key, one]) => [key, key === 'enum' || key === 'const' ? one : withoutFormats(one) as Json]));
    unformatted.set(schema, made);
    return made;
}

function takenValue(value: Json, schema: Json | undefined, resolve: Resolver): Taken {
    if (validate(value, schema ?? ANY, resolve).length > 0) return 'refused';
    return validate(value, withoutFormats(schema) ?? ANY, (reference) => withoutFormats(resolve(reference))).length === 0 ? 'taken' : 'format';
}

/** How the other release's schema takes whatever is of a form: each of its values, where it lists them, and else by structure. */
function takenBy(form: Form, from: Resolver, schema: Json | undefined, to: Resolver): Taken {
    const { node, type } = form;
    const each = valuesOf(form)?.map((value) => takenValue(value, schema, to));
    if (each !== undefined) return (['refused', 'format'] as const).find((one) => each.includes(one)) ?? 'taken';
    const takes = (formats: boolean): boolean => taking(from, to, { bounds: true, formats })(type === 'any' || typeless(node) ? node : { ...node, type }, schema);
    return takes(false) ? 'taken' : takes(true) ? 'format' : 'refused';
}

/**
 * Whether the later schema only says less of a value than the earlier: it takes each value the other took (`taking`), and names no member,
 * value or type the other did not. With `whole`, each member the earlier names is named still, and one always there is still so.
 */
export function saysLess(before: Json | undefined, from: Resolver, after: Json | undefined, to: Resolver, { whole = false, texts = false }: { readonly whole?: boolean; readonly texts?: boolean } = {}): boolean {
    const [named, kept] = [new Set<string>(), new Set<string>()];
    const parts = (forms: readonly Form[], resolve: Resolver): ReadonlyMap<string, readonly Form[]> => {
        const found = new Map<string, readonly Form[]>();
        // Each form once: a schema that holds itself twice would else be read of twice as many forms at each turn, and never end.
        const add = (part: string, schema: Json | undefined) => found.set(part, [...new Map([...(found.get(part) ?? []), ...formsOf(schema, resolve).forms].map((form) => [keyOf(form), form])).values()]);
        for (const { node, type } of forms) {
            if (type === 'object') for (const [name, schema] of Object.entries(membersOf(node))) add(`.${name}`, schema);
            if (type === 'object' && isObject(node.additionalProperties)) add('{}', node.additionalProperties);
            if (type === 'array') for (const item of [...(Array.isArray(node.prefixItems) ? node.prefixItems : []), ...(node.items === undefined ? [] : [node.items])]) add('[]', item);
            for (const one of [...together(node), ...unionsOf(node).map((word) => alone(node, word))]) add('&', one);
        }
        return found;
    };
    const names = (one: readonly Form[], other: readonly Form[]): boolean => {
        if (!once(named, one.map(({ node }) => node), other.map(({ node }) => node))) return true;
        const values = one.flatMap((form) => valuesOf(form) ?? []);
        const [known, later] = [parts(one, from), parts(other, to)];
        return other.every((y) => (y.type === 'any' || one.some((x) => x.type === y.type || (y.type === 'number' && x.type === 'integer')))
            && (valuesOf(y) ?? []).every((value) => values.some((one) => jeq(one, value))))
            && [...later].every(([part, forms]) => known.has(part) && names(known.get(part) as readonly Form[], forms));
    };
    const always = (forms: readonly Form[]): readonly string[] => {
        const [first, ...others] = forms.filter(({ type }) => type === 'object').map(({ node }) => requiredOf(node));
        return [...(first ?? [])].filter((name) => others.every((names) => names.has(name)));
    };
    const keepsAll = (one: readonly Form[], other: readonly Form[]): boolean => {
        if (!once(kept, one.map(({ node }) => node), other.map(({ node }) => node))) return true;
        const [there, known, later] = [new Set(always(other)), parts(one, from), parts(other, to)];
        return always(one).every((name) => there.has(name)) && [...known].every(([part, forms]) => later.has(part) && keepsAll(forms, later.get(part) as readonly Form[]));
    };
    const [one, other] = [formsOf(before, from).forms, formsOf(after, to).forms];
    return taking(from, to, { texts })(before, after) && names(one, other) && (!whole || keepsAll(one, other));
}

/** Whether no value is of both forms, for certain: of two types, of other values, or of a member one asks for and the other refuses, or holds to other values. */
function apart(x: Form, y: Form, resolve: Resolver, within: readonly string[] = []): boolean {
    const [values, others] = [valuesOf(x), valuesOf(y)];
    if (x.type === 'any' || y.type === 'any' || typeless(x.node) || typeless(y.node)) return false;
    if (kindOf(x.type) !== kindOf(y.type)) return true;
    if (values !== null && others !== null && !values.some((value) => others.some((other) => jeq(value, other)))) return true;
    const pair = `${idOf(x.node)} ${idOf(y.node)}`;
    if (x.type !== 'object' || y.type !== 'object' || within.includes(pair)) return false;
    const tells = (one: JsonObject, other: JsonObject): boolean => {
        const [members, later] = [membersOf(one), membersOf(other)];
        const alike = (name: string): boolean => formsOf(members[name], resolve).forms.some((a) => formsOf(later[name], resolve).forms.some((b) => !apart(a, b, resolve, [...within, pair])));
        return [...requiredOf(one)].some((name) => (has(later, name) ? !alike(name) : refuses(other, name)));
    };
    return tells(x.node, y.node) || tells(y.node, x.node);
}

/** Two forms of a schema of which one alone may hold (`oneOf`), and nothing says for certain that no value is of both. */
type Rivals = {
    readonly pair: readonly [Form, Form];
    /** Within how many forms, of which one alone may hold, they stand: what they refuse, another form beside those may then take. */
    readonly depth: number;
};

const keyOf = ({ node, type }: Form): string => `${idOf(node)} ${type}`;

function rivals(schema: Json | undefined, resolve: Resolver): readonly Rivals[] {
    const node = nodeOf(schema, resolve);
    const union = node === false ? null : unionOf(node);
    if (node === false || union === null) return [];
    const alone = node.oneOf !== undefined;
    const within = union.map((form) => formsOf(form, resolve).forms);
    const across = alone ? within.flatMap((forms, at) => within.slice(at + 1).flat().flatMap((y) => forms.filter((x) => !apart(x, y, resolve)).map((x) => ({ pair: [x, y] as const, depth: 0 })))) : [];
    return [...across, ...union.flatMap((form) => rivals(form, resolve)).map(({ pair, depth }) => ({ pair, depth: depth + (alone ? 1 : 0) }))];
}

/**
 * A value of two forms at once is refused where one alone may hold. Of two that nothing tells apart for certain, whatever changes in
 * either moves what is refused so, and so does the other word: a request of both that was taken is refused once they are rivals, and an
 * answer of both that was never sent may be once they no longer are; within a form of another such union, either way. A form that is taken
 * no more (`gone`) is said by itself, and of two that both come, what they move is said of the others.
 */
function atOnce(r: Reading, was: readonly Rivals[], is: readonly Rivals[], { both }: Paired, gone: readonly Form[], place: Place): void {
    const request = r.side === 'request';
    const same = (x: Form, y: Form): boolean => x.type === y.type && saysLess(x.node, r.before, y.node, r.after) && saysLess(y.node, r.after, x.node, r.before);
    // As many unions have to tell two forms apart as did: with one of them fewer, a value of both goes through it.
    const times = (held: readonly Rivals[], depth: number, ...forms: readonly Form[]): number => held.filter((rival) => rival.depth === depth && rival.pair.map(keyOf).sort().join() === forms.map(keyOf).sort().join()).length;
    const tell = (held: readonly Rivals[], others: readonly Rivals[], partner: ReadonlyMap<string, Form>, passes: (form: Form, other: Form) => boolean, alike: (one: Form, other: Form) => boolean): void => {
        for (const { pair: [x, y], depth } of held) {
            const [one, other] = [partner.get(keyOf(x)), partner.get(keyOf(y))];
            if (passes(x, y)) continue;
            const still = one !== undefined && other !== undefined && alike(x, one) && alike(y, other) && times(others, depth, one, other) >= times(held, depth, x, y);
            const marks = [x, y, one, other].flatMap((form) => (form === undefined ? [] : [mark(form.node, 'any')]));
            if (!still) r.say({ rule: `${r.side}.form.both`, place, detail: `${said(x)} and ${said(y)}`, names: place.names, marks });
        }
    };
    const [later, earlier] = [new Map(both.map(([x, y]) => [keyOf(x), y])), new Map(both.map(([x, y]) => [keyOf(y), x]))];
    const less = new Set(gone.map(keyOf));
    tell(was.filter(({ depth }) => depth > 0 || !request), is, later, (...forms) => forms.some((form) => less.has(keyOf(form))), same);
    tell(is.filter(({ depth }) => depth > 0 || request), was, earlier, (...forms) => forms.every((form) => !earlier.has(keyOf(form))), (y, x) => same(x, y));
}

/** The ends of a job, off the member that maps each to its outcome, and the member that says the state, whose values hold them all. */
function endsOf(before: JsonObject, after: JsonObject, r: Reading): { readonly member: string; readonly ends: ReadonlySet<string> } | null {
    const mapOf = (node: JsonObject, resolve: Resolver): readonly string[] => Object.values(membersOf(node)).flatMap((schema) => {
        const found = [...formsOf(schema, resolve).unions.values()].find((union) => isObject(union['x-gb-outcome-by-state']));
        return found === undefined ? [] : Object.keys(found['x-gb-outcome-by-state'] as JsonObject);
    });
    const known = mapOf(before, r.before);
    if (known.length === 0) return null;
    const member = Object.keys(membersOf(before)).find((name) => {
        const values = formsOf(membersOf(before)[name], r.before).forms.flatMap((form) => valuesOf(form) ?? []);
        return known.every((end) => values.includes(end));
    });
    return member === undefined ? null : { member, ends: new Set(mapOf(after, r.after)) };
}

export function compareSchemas(r: Reading, before: Json | undefined, after: Json | undefined, at: Place, ends: ReadonlySet<string> | null = null): void {
    const [a, b] = [nodeOf(before, r.before), nodeOf(after, r.after)];
    const name = componentOf(before, r.before);
    const place = name !== null && name === componentOf(after, r.after) ? { text: name, names: [name, ...at.names], component: name } : at;
    const say = (rule: RuleId, detail = '', names: readonly string[] = [], marks: readonly string[] = [], where: Place = place) => r.say({ rule, place: where, detail, names: names.length > 0 ? names : where.names, marks });
    // What stands beside a reference is said of this place alone.
    const [beside, besides] = [besideOf(before, r.before), besideOf(after, r.after)];
    for (const key of new Set([...Object.keys(beside), ...Object.keys(besides)])) {
        if (jeq(beside[key], besides[key])) continue;
        if (WORDS.includes(key)) say('words', '', [], [], at);
        else say(key === 'deprecated' ? 'schema.deprecated' : 'schema.keyword', key === 'deprecated' ? '' : `${key} ${changed(beside[key], besides[key])}`, [], [], at);
    }
    if (a === false || b === false) {
        if (a !== b) say(a === false ? `${r.side}.type.more` : `${r.side}.type.less`, 'any value, or none');
        return;
    }
    const pair = `${r.side} ${idOf(a)} ${idOf(b)}${ends === null ? '' : ' of a job'}${place.component === null ? ` ${r.holder}` : ''}`;
    if (r.read.has(pair)) return;
    r.read.add(pair);
    if (r.printed !== null && saysLess(before, r.before, after, r.after, { whole: name === null || !r.printed.has(name), texts: true }) && !saysLess(after, r.after, before, r.before)) {
        say('output.declared', 'it says less than it did');
        return;
    }
    if (together(a).length !== together(b).length) {
        say('schema.keyword', `allOf ${changed(a.allOf, b.allOf)}`, [], [mark(b, 'any')]);
        return;
    }

    if (unionOf(a) !== null || unionOf(b) !== null) annotations(r, a, b, place);
    const [one, other] = [formsOf(before, r.before), formsOf(after, r.after)];
    for (const [union, node] of other.unions) {
        const was = one.unions.get(union);
        if (was !== undefined) annotations(r, was, node, { text: union, names: [union, ...at.names], component: union });
    }
    const pairs = paired(one.forms, other.forms, r);
    const [was, is] = [rivals(before, r.before), rivals(after, r.after)];
    // Any value at all, but for one that is of another form as well, where one alone may hold.
    const any = (forms: readonly Form[], held: readonly Rivals[]): boolean => forms.some((form) => free(form) && !held.some(({ pair }) => pair.some((rival) => keyOf(rival) === keyOf(form))));
    const [took, takes] = [any(one.forms, was), any(other.forms, is)];
    // What is taken still is no loss of a caller's; of an answer, a program may wait for a form or a value by its name.
    const still = (form: Form): boolean => (r.side === 'request' || (form.type !== 'object' && valuesOf(form) === null)) && (takes || takenBy(form, r.before, after, r.after) === 'taken');
    const gone = pairs.less.filter((form) => !still(form));
    atOnce(r, was, is, pairs, takes ? [] : gone, place);
    const [word, later] = [a, b].map((node) => (unionOf(node) === null ? undefined : unionsOf(node)[0]));
    if (word !== undefined && later !== undefined && word !== later) say('words', `${word} is ${later}`);
    const several = [one, other].some(({ forms }) => forms.filter(({ type }) => type === 'object').length > 1);
    const beyond: Beyond | null = one.forms.length + other.forms.length > 2 ? { of: `${idOf(a)} ${idOf(b)}`, took: (value) => takenValue(value, before, r.before), takes: (value) => takenValue(value, after, r.after) } : null;
    for (const [x, y] of pairs.both) {
        const named = x.name !== null && x.name === y.name ? { text: x.name, names: [x.name, ...place.names], component: x.name } : place;
        const own = several && x.type === 'object' && named === place ? { ...place, text: `${place.text}, the form ${said(x)}` } : named;
        compareForms(r, x, y, own, ends, beyond);
    }
    const [typesBefore, typesAfter] = [new Set(one.forms.map(({ type }) => type)), new Set(other.forms.map(({ type }) => type))];
    // From any value to some, or from some to any, what else comes or goes is within that.
    for (const form of took && !takes ? [] : pairs.more) {
        const constants = [...constantsOf(form, r.after).values()].map((value) => String(JSON.parse(value)));
        const told = [...(form.name === null ? [] : [form.name]), ...(constants.length > 0 ? constants : requiredOf(form.node)), ...(form.type === 'object' ? [] : place.names)];
        const shown = [...(form.type === 'object' || valuesOf(form) !== null ? [] : [mark(form.node, 'form')]), mark(form.node, 'type', form.type), mark(form.node, 'any')];
        const secret = r.side === 'answer' && holdsSecret(form.node, r.after);
        const taken = r.side === 'request' || secret ? 'refused' : took ? 'taken' : takenBy(form, r.after, before, r.before);
        if (taken === 'taken') {
            // Nothing its schema refused: one more of those it named, or a value listed of what it named none.
            if (form.type === 'object' || one.forms.length > 1) say('answer.form.more.open', said(form), told, shown);
            else say('words', `${said(form)} is said by itself`);
        } else if (taken === 'format') say('answer.text', said(form), told, shown);
        else if (!typesBefore.has(form.type)) say(`${r.side}.type.more`, form.type, [], shown);
        else if (r.side === 'request') say('request.form.more', said(form), told);
        else if (secret) say('answer.secret.more', said(form), told, shown);
        else say(keeps(form, one.forms, r) ? 'answer.form.more' : 'answer.form.other', said(form), told, shown);
    }
    for (const form of takes && !took ? [] : pairs.less) {
        if (!gone.includes(form)) say('words', `${said(form)} is said by itself no more`);
        else say(typesAfter.has(form.type) ? `${r.side}.form.less` : `${r.side}.type.less`, typesAfter.has(form.type) ? said(form) : form.type);
    }
}

/** What a schema of several forms takes beside two of them that are paired, by both releases: `of` names the two schemas. */
type Beyond = { readonly of: string; readonly took: (value: Json) => Taken; readonly takes: (value: Json) => Taken };

/** The schemas a value is of all together: those of two nodes are read one with one, and where one has more of them than the other, by a person. */
const together = (node: JsonObject): readonly Json[] => (Array.isArray(node.allOf) ? node.allOf : []);

/** What a schema says of itself beside the values it allows: its words, its default, its secret, its outcomes, and any keyword no rule reads. */
function annotations(r: Reading, a: JsonObject, b: JsonObject, place: Place): void {
    const say = (rule: RuleId, detail = '') => r.say({ rule, place, detail, names: place.names, marks: [mark(b, 'any')] });
    if (WORDS.some((word) => !jeq(a[word], b[word]))) say('words');
    if (!jeq(a.deprecated, b.deprecated)) say('schema.deprecated');
    if (!jeq(a.default, b.default)) {
        if (r.side === 'answer') say('words', 'its default');
        else say(a.default === undefined ? 'request.default.said' : 'request.default.other', changed(a.default, b.default));
    }
    if (a['x-gb-secret'] !== b['x-gb-secret']) say('schema.secret', `x-gb-secret ${changed(a['x-gb-secret'], b['x-gb-secret'])}`);
    const [was, is] = [a['x-gb-outcome-by-state'], b['x-gb-outcome-by-state']].map((map) => (isObject(map) ? map : {})) as [JsonObject, JsonObject];
    for (const state of Object.keys(was)) if (!jeq(was[state], is[state])) say('schema.keyword', `x-gb-outcome-by-state, ${state} ${changed(was[state], is[state])}`);
    for (const keyword of new Set([...Object.keys(a), ...Object.keys(b)])) if (!READ.has(keyword) && !jeq(a[keyword], b[keyword])) say('schema.keyword', `${keyword} ${changed(a[keyword], b[keyword])}`);
}

/** Two forms of one type: their values, their bounds, their text's form, their items, their members, and the unions beside them. */
function compareForms(r: Reading, x: Form, y: Form, place: Place, ends: ReadonlySet<string> | null, beyond: Beyond | null): void {
    const pair = `${r.side} ${idOf(x.node)} ${idOf(y.node)} ${x.type}${ends === null ? '' : ' of a job'}${place.component === null ? ` ${r.holder}` : ''}${beyond === null ? '' : ` among ${beyond.of}`}`;
    if (r.read.has(pair)) return;
    r.read.add(pair);
    const say = (rule: RuleId, detail = '', names: readonly string[] = [], marks: readonly string[] = []) => r.say({ rule, place, detail, names: names.length > 0 ? names : place.names, marks });
    const { side } = r;
    // A form of any type may say something of the values of each, and so may one that names none.
    const open = x.type === 'any' || typeless(x.node) || typeless(y.node);
    const of = (type: string): boolean => x.type === type || open;
    annotations(r, x.node, y.node, place);
    const [all, others] = [together(x.node), together(y.node)];
    if (all.length !== others.length) say('schema.keyword', `allOf ${changed(x.node.allOf, y.node.allOf)}`, [], [mark(y.node, 'any')]);
    else all.forEach((one, at) => compareSchemas(r, one, others[at], place));
    // A schema that speaks of members and names no type allows whatever is no object as well.
    if (x.type === 'object' && y.type === 'object' && (x.node.type === undefined) !== (y.node.type === undefined)) say('schema.keyword', `type ${changed(x.node.type, y.node.type)}`, [], [mark(y.node, 'any')]);
    if (x.type !== y.type) say(y.type === 'number' ? `${side}.type.more` : `${side}.type.less`, `${x.type} is ${y.type}`, [], [mark(y.node, 'type', y.type)]);
    values(r, x, y, say, ends, beyond);
    // Of values listed where any was held, each is read by what was asked of them, and nothing else is.
    const closed = valuesOf(x) === null && valuesOf(y) !== null;
    for (const [word, more] of closed ? [] : BOUNDS[open ? 'any' : x.type] ?? []) {
        const [was, is] = [asks(x.node, word), asks(y.node, word)] as [number | undefined, number | undefined];
        if (was === is) {
            if (x.node[word] !== y.node[word]) say('words', `${word} ${changed(x.node[word], y.node[word])}`);
            continue;
        }
        const wider = is === undefined || (was !== undefined && (is - was) * more > 0);
        say(`${side}.bound.${wider ? 'wider' : 'narrower'}`, `${word} ${changed(was, is)}`, [], [mark(y.node, 'bound', word), mark(y.node, 'type', y.type)]);
    }
    if (of('string') && !closed) {
        for (const word of ['pattern', 'format']) {
            const [was, is] = [x.node[word], y.node[word]];
            if (was === is) continue;
            const looser = is === undefined || (word === 'pattern' && was !== undefined && takesTexts(String(was), String(is)));
            const rule = side === 'answer' ? (r.printed !== null && looser ? 'output.declared' : 'answer.text') : is === undefined ? 'request.text.free' : was === undefined ? 'request.text.asked' : 'request.text.other';
            say(rule, `${word} ${changed(was, is)}`, [], [mark(y.node, 'text')]);
        }
    }
    if (of('array')) {
        if ((x.node.uniqueItems === true) !== (y.node.uniqueItems === true)) say(y.node.uniqueItems === true ? `${side}.distinct` : `${side}.repeats`, '', [], [mark(y.node, 'repeat')]);
        const [was, is] = [x.node.prefixItems, y.node.prefixItems].map((places) => (Array.isArray(places) ? places : [])) as [Json[], Json[]];
        if (was.length !== is.length) say('schema.keyword', `prefixItems ${changed(x.node.prefixItems, y.node.prefixItems)}`, [], [mark(y.node, 'any')]);
        was.slice(0, is.length).forEach((item, at) => compareSchemas(r, item, is[at], { ...place, text: `${place.text}[${at}]` }));
        compareSchemas(r, x.node.items, y.node.items, { ...place, text: `${place.text}[]` });
    }
    if (of('object')) members(r, x.node, y.node, place, say);
    // A union beside them is one more thing asked of the value: the two by one word or by the other, or each word's by itself.
    const beside = (node: JsonObject, word: string): Json | undefined => (node[word] === undefined ? undefined : alone(node, word));
    const [one, other] = [unionsOf(x.node), unionsOf(y.node)];
    const words = one.length === 1 && other.length === 1 ? [[one[0] as string, other[0] as string] as const] : UNIONS.map((word) => [word, word] as const);
    for (const [was, is] of words) {
        if (x.node[was] !== undefined || y.node[is] !== undefined) compareSchemas(r, beside(x.node, was), beside(y.node, is), { ...place, text: `the choices of ${place.text}` });
    }
}

function values(r: Reading, x: Form, y: Form, say: (rule: RuleId, detail?: string, names?: readonly string[], marks?: readonly string[]) => void, ends: ReadonlySet<string> | null, beyond: Beyond | null): void {
    const [was, is] = [valuesOf(x), valuesOf(y)];
    const shown = (value: Json): readonly string[] => [mark(y.node, 'value', sortedJson(value))];
    if (was === null && is === null) return;
    const another = (value: Json, taken: Taken): void => say(taken === 'taken' ? 'answer.value.more.open' : taken === 'format' ? 'answer.text' : 'answer.value.more', quoted(value), [String(value)], shown(value));
    if (was === null || is === null) {
        say(was === null ? `${r.side}.values.closed` : `${r.side}.values.open`, '', [], is === null ? [mark(y.node, 'text'), mark(y.node, 'any')] : []);
        for (const value of r.side === 'answer' && is !== null ? is : []) {
            const taken = (beyond?.took ?? ((one) => takenValue(one, x.node, r.before)))(value);
            if (taken !== 'taken') another(value, taken);
        }
        return;
    }
    const more = is.filter((value) => !was.some((known) => jeq(known, value)));
    const less = was.filter((value) => !is.some((known) => jeq(known, value)));
    // One constant in place of another: a value more and one less, where what stands beside them takes it all the same.
    const open = (r.side === 'request' ? beyond?.takes(was[0] as Json) : beyond?.took(is[0] as Json)) === 'taken';
    const constants = 'const' in x.node && 'const' in y.node && more.length > 0;
    // A constant with a space in it is a sentence for a person: its words change, and nothing tells the answer apart by them.
    const sentence = constants && r.side === 'answer' && [...was, ...is].every((value) => typeof value === 'string' && value.includes(' '));
    if (constants && !open) {
        say(r.side === 'request' ? 'request.value.less' : sentence ? 'answer.sentence' : 'answer.constant', changed(was[0], is[0]), [String(was[0]), String(is[0])], shown(is[0] as Json));
        return;
    }
    for (const value of more) {
        if (r.side === 'answer' && ends === null) another(value, beyond?.took(value) ?? 'refused');
        else say(ends === null ? 'request.value.more' : ends.has(String(value)) ? 'answer.state.end' : 'answer.state.more', quoted(value), [String(value)], shown(value));
    }
    for (const value of less) {
        if (sentence || (r.side === 'request' && beyond?.takes(value) === 'taken')) say('words', `${quoted(value)} is listed no more`);
        else say(`${r.side}.value.less`, quoted(value), [String(value)]);
    }
}

function members(r: Reading, a: JsonObject, b: JsonObject, place: Place, say: (rule: RuleId, detail?: string, names?: readonly string[], marks?: readonly string[]) => void): void {
    const { side } = r;
    const [was, is] = [membersOf(a), membersOf(b)];
    const [asked, asks] = [requiredOf(a), requiredOf(b)];
    const job = endsOf(a, b, r);
    const at = (name: string): Place => ({ ...place, text: `${place.text}.${name}`, names: [name] });
    const sayAt = (rule: RuleId, name: string, marks: readonly string[] = []) => r.say({ rule, place: at(name), detail: '', names: [name], marks });
    for (const [name, schema] of Object.entries(is)) {
        if (has(was, name)) continue;
        const shown = [mark(b, 'member', name)];
        const known = refuses(a, name) ? null : a.additionalProperties === true ? undefined : a.additionalProperties;
        if (side === 'request') sayAt(asks.has(name) ? 'request.member.more.required' : known === undefined && asking(schema, r.after) ? 'request.member.more.open' : 'request.member.more', name);
        else if (holdsSecret(schema, r.after)) sayAt('answer.secret.more', name, shown);
        else if (asks.has(name)) sayAt('answer.member.more.required', name, shown);
        else sayAt(known === null ? 'answer.member.more' : 'answer.member.more.open', name, shown);
        // Members of any name were held to a schema already, and this one with them.
        if (isObject(known)) compareSchemas(r, known, schema, at(name));
    }
    for (const [name, schema] of Object.entries(was)) {
        if (!has(is, name)) {
            sayAt(`${side}.member.less`, name, [mark(b, 'any')]);
            continue;
        }
        if (asked.has(name) && !asks.has(name)) sayAt(`${side}.member.optional`, name, [mark(b, 'without', name)]);
        if (!asked.has(name) && asks.has(name)) sayAt(`${side}.member.required`, name);
        compareSchemas(r, schema, is[name], at(name), job !== null && job.member === name && side === 'answer' ? job.ends : null);
    }
    // A name that one of them refuses by itself, and of which the other says nothing and takes any.
    for (const name of refusedBy(a)) if (!has(is, name) && !refuses(b, name)) sayAt(`${side}.member.more`, name, [mark(b, 'member', name)]);
    for (const name of refusedBy(b)) if (!has(was, name) && !refuses(a, name)) sayAt(side === 'request' ? 'request.member.less' : 'answer.closed', name);
    // A name asked for that no member declares, in an object that takes any.
    for (const name of new Set([...asked, ...asks])) if (!has(was, name) && !has(is, name) && asked.has(name) !== asks.has(name)) sayAt(asks.has(name) ? `${side}.member.required` : `${side}.member.optional`, name, [mark(b, 'any')]);
    const [others, others2] = [a.additionalProperties, b.additionalProperties];
    if (refuses(a) !== refuses(b)) say(refuses(b) ? `${side}.closed` : `${side}.open`, '', [], [mark(b, 'member', UNDECLARED)]);
    else if (isObject(others) || isObject(others2)) compareSchemas(r, others, others2, { ...place, text: `${place.text}{}` });
    if (a.propertyNames !== undefined || b.propertyNames !== undefined) compareSchemas(r, a.propertyNames, b.propertyNames, { ...place, text: `the names of ${place.text}` });
}

/** The rules of an answer whose schema no reader of the last release keeps, a command's and a tool's, which hands its own with it. */
export function printed(rule: RuleId): RuleId {
    if (rule === 'answer.open' || rule === 'answer.member.required' || rule === 'answer.type.less' || rule === 'answer.form.both') return 'output.declared';
    return RULES[rule].verdict === 'grows' || rule === 'answer.member.more.required' ? 'output.more' : rule;
}
