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

import { deref, has, isObject, jeq, jsonType, sortedJson, type Json, type JsonObject, type Resolver } from '../../packages/surface/src/jsonSchema.ts';
import { RULES, type RuleId } from './rules.ts';

export type Side = 'request' | 'answer';

/** Where a schema stands: what a finding says of it, the names a reader knows it by, and the component it is in, none for a schema an operation writes itself. */
export type Place = { readonly text: string; readonly names: readonly string[]; readonly component: string | null };

/** `names`: those of the thing that changed, a member's, a value's; where it has none of its own, the place's. `marks`: as a finding's (rules.ts). */
export type Found = { readonly rule: RuleId; readonly place: Place; readonly detail: string; readonly names: readonly string[]; readonly marks: readonly string[] };

export type Reading = {
    readonly before: Resolver;
    readonly after: Resolver;
    readonly side: Side;
    /** Whether the schema is of what a command prints or a tool answers, which hands its own with it: said to hold less, it sends nothing new. */
    readonly printed: boolean;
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

/** One thing a schema of the tree's documents lets an answer hold, as both halves of the gate name it: a schema's node, and what of it. */
export const mark = (node: object, kind: 'any' | 'member' | 'without' | 'value' | 'type' | 'bound' | 'form' | 'text' | 'repeat', name = ''): string => `${idOf(node)} ${kind} ${name}`;

/** The name of a member no document declares, which an object declared open may hold. */
export const UNDECLARED = '*';

/** What a schema says to a person, and to no program. */
const WORDS = ['description', 'title', 'examples', '$comment'];

/** The keywords the comparison reads, each by a rule; another is said to have changed. */
const READ = new Set(['type', 'properties', 'required', 'items', 'prefixItems', 'enum', 'const', 'oneOf', 'anyOf', 'allOf', 'additionalProperties', 'propertyNames',
    'minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'uniqueItems', 'pattern', 'format', '$ref', 'default', '$defs', 'deprecated', ...WORDS,
    'x-gb-secret', 'x-gb-outcome-by-state']);

const BOUNDS: Readonly<Record<string, ReadonlyArray<readonly [string, 1 | -1]>>> = {
    string: [['minLength', -1], ['maxLength', 1]], array: [['minItems', -1], ['maxItems', 1]], integer: [['minimum', -1], ['maximum', 1]], number: [['minimum', -1], ['maximum', 1]],
};

/** The keywords two schemas are held to one another by, part by part; the others, by being the same or left out. */
const BY_PART = new Set(['type', 'properties', 'required', 'items', 'prefixItems', 'enum', 'const', 'additionalProperties', 'propertyNames', '$defs', 'default', 'deprecated', ...WORDS]);

type Form = { readonly node: JsonObject; readonly type: string; readonly name: string | null };

/** The schema a node holds whole, under `allOf`, saying of it nothing but its type: a tool's output, whose root the protocol wants an object's. */
const WRAPPER = new Set(['type', 'allOf', '$defs']);
const wrapped = (node: JsonObject): Json | undefined => (Array.isArray(node.allOf) && node.allOf.length === 1 && Object.keys(node).every((key) => WRAPPER.has(key)) ? node.allOf[0] : undefined);

/** The component a schema names, whole. */
function componentOf(schema: Json | undefined): string | null {
    if (!isObject(schema)) return null;
    return typeof schema.$ref === 'string' ? (schema.$ref.split('/').at(-1) as string) : componentOf(wrapped(schema));
}

/** The schema that allows any value, one for them all: a schema read within itself ends where it is met again. */
const ANY: JsonObject = {};

/** The node a schema is, its references followed: false where no value is allowed, and an empty one where any is. */
export function nodeOf(schema: Json | undefined, resolve: Resolver): JsonObject | false {
    const node = schema === undefined ? ANY : deref(schema, resolve);
    if (node === false) return false;
    if (!isObject(node)) return ANY;
    const inner = wrapped(node);
    return inner === undefined ? node : nodeOf(inner, resolve);
}

/** A union's forms, where the node is one and says nothing of the value itself beside them. */
export function unionOf(node: JsonObject): readonly Json[] | null {
    const forms = node.oneOf ?? node.anyOf;
    return Array.isArray(forms) && node.properties === undefined && node.type === undefined ? forms : null;
}

/** The values a node is closed to: null where it takes any. */
const listOf = (node: JsonObject): readonly Json[] | null => ('const' in node ? [node.const as Json] : Array.isArray(node.enum) ? node.enum : null);

/** The types a node names; where it names none, its values', or an object's if it speaks of members. */
export function typesOf(node: JsonObject): readonly string[] {
    if (node.type !== undefined) return [node.type].flat() as string[];
    const values = listOf(node);
    if (values !== null) return [...new Set(values.map(jsonType))];
    return isObject(node.properties) || Array.isArray(node.required) ? ['object'] : [];
}

/** An object's members, but one whose schema allows no value, which the object refuses as if it did not declare it. */
export const membersOf = (node: JsonObject): JsonObject => (isObject(node.properties) ? Object.fromEntries(Object.entries(node.properties).filter(([, schema]) => schema !== false)) : {});

export const requiredOf = (node: JsonObject): ReadonlySet<string> => new Set(Array.isArray(node.required) ? (node.required as string[]) : []);

/** Whether an object refuses a member of this name, or of any it does not declare. */
export const refuses = (node: JsonObject, name?: string): boolean => node.additionalProperties === false || (name !== undefined && isObject(node.properties) && node.properties[name] === false);

function formsOf(schema: Json | undefined, resolve: Resolver, unions: Map<string, JsonObject> = new Map()): { readonly forms: readonly Form[]; readonly unions: ReadonlyMap<string, JsonObject> } {
    const node = nodeOf(schema, resolve);
    if (node === false) return { forms: [], unions };
    const name = componentOf(schema);
    const union = unionOf(node);
    if (union !== null) {
        if (name !== null) unions.set(name, node);
        return { forms: union.flatMap((form) => formsOf(form, resolve, unions).forms), unions };
    }
    const types = typesOf(node);
    return { forms: (types.length === 0 ? ['any'] : types).map((type) => ({ node, type, name })), unions };
}

/** The values a form is closed to, those of its own type: null where it takes any. */
function valuesOf({ node, type }: Form): readonly Json[] | null {
    const fits = (value: Json) => jsonType(value) === type || (type === 'number' && jsonType(value) === 'integer');
    return listOf(node)?.filter(fits) ?? null;
}

/** The constants a form's members are held to, by which a program tells it from the others. */
function constantsOf(form: Form, resolve: Resolver): ReadonlyMap<string, string> {
    const constants = new Map<string, string>();
    for (const [name, schema] of Object.entries(membersOf(form.node))) {
        const node = nodeOf(schema, resolve);
        if (node !== false && 'const' in node) constants.set(name, sortedJson(node.const));
    }
    return constants;
}

/** A value in a finding's words, a long one by its first. */
const quoted = (value: Json | undefined): string => {
    const text = typeof value === 'string' ? value : sortedJson(value);
    return text.length > 60 ? `${text.slice(0, 59)}…` : text;
};

/** A form in a finding's words: the component it is, the members it requires, or its type. */
const said = ({ node, type, name }: Form): string => name ?? (type === 'object' ? `{${[...requiredOf(node)].join(', ')}}` : 'const' in node ? quoted(node.const) : type);

const NUMBERS = new Set(['integer', 'number']);

/** The forms of the two schemas, paired; those left are less, or more. An integer and a number are two types and one kind of value. */
function paired(before: readonly Form[], after: readonly Form[], r: Reading): { readonly both: ReadonlyArray<readonly [Form, Form]>; readonly less: readonly Form[]; readonly more: readonly Form[] } {
    const less = new Set(before);
    const more = new Set(after);
    const both: Array<readonly [Form, Form]> = [];
    const kindOf = (type: string): string => (NUMBERS.has(type) ? 'number' : type);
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
    pair((x, y) => x.name !== null && x.name === y.name);
    pair((x, y) => sortedJson(x.node) === sortedJson(y.node));
    pair((x) => of(before, x.type) === 1 && of(after, x.type) === 1);
    pair((x, y) => { const [a, b] = constants(x, y); return a.size > 0 && same(a, b); });
    pair((x, y) => x.type === 'object' && requiredOf(x.node).size > 0 && same(requiredOf(x.node), requiredOf(y.node)));
    pair((x) => x.type !== 'object' && of(less, x.type) === 1 && of(more, x.type) === 1);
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

/**
 * Whether the later schema only says less of a value than the earlier: it takes each value the other took, and names no member, value or
 * type the other did not. Read by structure, so that a schema said another way may be called more than less, and never the reverse.
 */
export function saysLess(before: Json | undefined, from: Resolver, after: Json | undefined, to: Resolver): boolean {
    const [taken, named] = [new Set<string>(), new Set<string>()];
    const once = (seen: Set<string>, one: ReadonlyArray<object>, other: ReadonlyArray<object>): boolean => {
        const key = `${one.map(idOf).join()} ${other.map(idOf).join()}`;
        return !seen.has(key) && seen.add(key) !== undefined;
    };
    const takes = (one: Json | undefined, other: Json | undefined): boolean => {
        const [a, b] = [nodeOf(one, from), nodeOf(other, to)];
        if (a === false || b === false) return a === false;
        if (!once(taken, [a], [b])) return true;
        const forms = formsOf(other, to).forms;
        return formsOf(one, from).forms.every((x) => forms.some((y) => takesForm(x, y)));
    };
    const takesForm = (x: Form, y: Form): boolean => {
        const [a, b] = [x.node, y.node];
        const [was, is] = [valuesOf(x), valuesOf(y)];
        if (y.type !== 'any' && y.type !== x.type && !(y.type === 'number' && x.type === 'integer')) return false;
        if (is !== null && (was === null || was.some((value) => !is.some((known) => jeq(known, value))))) return false;
        if (Object.keys(b).some((key) => !BY_PART.has(key) && !jeq(a[key], b[key]))) return false;
        const [places, others] = [a.prefixItems, b.prefixItems].map((list) => (Array.isArray(list) ? list : [])) as [Json[], Json[]];
        const of = (type: string): boolean => x.type === type || x.type === 'any';
        if (of('array') && (others.length > places.length || places.some((place, at) => !takes(place, others[at] ?? b.items)) || !takes(a.items, b.items))) return false;
        if (!of('object')) return true;
        const [members, later] = [membersOf(a), membersOf(b)];
        const [others1, others2] = [a.additionalProperties, b.additionalProperties];
        return [...requiredOf(b)].every((name) => requiredOf(a).has(name))
            && Object.entries(members).every(([name, schema]) => (has(later, name) ? takes(schema, later[name]) : !refuses(b, name)))
            && Object.keys(later).every((name) => has(members, name) || refuses(a, name))
            && (!refuses(b) || refuses(a)) && (!isObject(others2) || refuses(a) || (isObject(others1) && takes(others1, others2)))
            && (b.propertyNames === undefined || takes(a.propertyNames, b.propertyNames));
    };
    const parts = (forms: readonly Form[], resolve: Resolver): ReadonlyMap<string, readonly Form[]> => {
        const found = new Map<string, readonly Form[]>();
        const add = (part: string, schema: Json | undefined) => found.set(part, [...(found.get(part) ?? []), ...formsOf(schema, resolve).forms]);
        for (const { node, type } of forms) {
            if (type === 'object') for (const [name, schema] of Object.entries(membersOf(node))) add(`.${name}`, schema);
            if (type === 'object' && isObject(node.additionalProperties)) add('{}', node.additionalProperties);
            if (type === 'array') for (const item of [...(Array.isArray(node.prefixItems) ? node.prefixItems : []), ...(node.items === undefined ? [] : [node.items])]) add('[]', item);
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
    return takes(before, after) && names(formsOf(before, from).forms, formsOf(after, to).forms);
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
    const name = componentOf(before);
    const place = name !== null && name === componentOf(after) ? { text: name, names: [name, ...at.names], component: name } : at;
    const say = (rule: RuleId, detail = '', names: readonly string[] = [], marks: readonly string[] = [], where: Place = place) => r.say({ rule, place: where, detail, names: names.length > 0 ? names : where.names, marks });
    // What stands beside a reference is said of this place alone.
    const [beside, besides] = [before, after].map((schema) => (isObject(schema) && typeof schema.$ref === 'string' ? schema : {})) as [JsonObject, JsonObject];
    for (const key of new Set([...Object.keys(beside), ...Object.keys(besides)])) {
        if (key === '$ref' || jeq(beside[key], besides[key])) continue;
        if (WORDS.includes(key)) say('words', '', [], [], at);
        else say(key === 'deprecated' ? 'schema.deprecated' : 'schema.keyword', key === 'deprecated' ? '' : key, [], [], at);
    }
    if (a === false || b === false) {
        if (a !== b) say(a === false ? `${r.side}.type.more` : `${r.side}.type.less`, 'any value, or none');
        return;
    }
    const pair = `${r.side} ${idOf(a)} ${idOf(b)}${ends === null ? '' : ' of a job'}`;
    if (r.read.has(pair)) return;
    r.read.add(pair);
    if (r.printed && saysLess(before, r.before, after, r.after) && !saysLess(after, r.after, before, r.before)) {
        say('output.declared', 'it says less than it did');
        return;
    }

    if (unionOf(a) !== null || unionOf(b) !== null) annotations(r, a, b, place);
    const [one, other] = [formsOf(before, r.before), formsOf(after, r.after)];
    for (const [union, node] of other.unions) {
        const was = one.unions.get(union);
        if (was !== undefined) annotations(r, was, node, { text: union, names: [union, ...at.names], component: union });
    }
    const { both, less, more } = paired(one.forms, other.forms, r);
    const several = [one, other].some(({ forms }) => forms.filter(({ type }) => type === 'object').length > 1);
    for (const [x, y] of both) {
        const named = x.name !== null && x.name === y.name ? { text: x.name, names: [x.name, ...place.names], component: x.name } : place;
        const own = several && x.type === 'object' && named === place ? { ...place, text: `${place.text}, the form ${said(x)}` } : named;
        compareForms(r, x, y, own, ends);
    }
    const [typesBefore, typesAfter] = [new Set(one.forms.map(({ type }) => type)), new Set(other.forms.map(({ type }) => type))];
    for (const form of more) {
        if (typesBefore.has('any')) continue;
        const constants = [...constantsOf(form, r.after).values()].map((value) => String(JSON.parse(value)));
        const told = [...(form.name === null ? [] : [form.name]), ...(constants.length > 0 ? constants : requiredOf(form.node)), ...(form.type === 'object' ? [] : place.names)];
        const shown = [mark(form.node, 'type', form.type), mark(form.node, 'any')];
        if (!typesBefore.has(form.type)) say(`${r.side}.type.more`, form.type, [], shown);
        else if (r.side === 'request') say('request.form.more', said(form), told);
        else if (holdsSecret(form.node, r.after)) say('answer.secret.more', said(form), told, shown);
        else say(keeps(form, one.forms, r) ? 'answer.form.more' : 'answer.form.other', said(form), told, shown);
    }
    for (const form of less) {
        if (typesAfter.has('any')) continue;
        say(typesAfter.has(form.type) ? `${r.side}.form.less` : `${r.side}.type.less`, typesAfter.has(form.type) ? said(form) : form.type);
    }
}

/** What a schema says of itself beside the values it allows: its words, its default, its secret, its outcomes, and any keyword no rule reads. */
function annotations(r: Reading, a: JsonObject, b: JsonObject, place: Place): void {
    const say = (rule: RuleId, detail = '') => r.say({ rule, place, detail, names: place.names, marks: [mark(b, 'any')] });
    if (WORDS.some((word) => !jeq(a[word], b[word]))) say('words');
    if (!jeq(a.deprecated, b.deprecated)) say('schema.deprecated');
    if (!jeq(a.default, b.default)) {
        if (r.side === 'answer') say('words', 'its default');
        else say(a.default === undefined ? 'request.default.said' : 'request.default.other', `${quoted(a.default)} is ${quoted(b.default)}`);
    }
    if (a['x-gb-secret'] !== b['x-gb-secret']) say('schema.secret');
    const [was, is] = [a['x-gb-outcome-by-state'], b['x-gb-outcome-by-state']].map((map) => (isObject(map) ? map : {})) as [JsonObject, JsonObject];
    if (Object.keys(was).some((state) => !jeq(was[state], is[state]))) say('schema.keyword', 'x-gb-outcome-by-state');
    for (const keyword of new Set([...Object.keys(a), ...Object.keys(b)])) if (!READ.has(keyword) && !jeq(a[keyword], b[keyword])) say('schema.keyword', keyword);
}

/** Two forms of one type: their values, their bounds, their text's form, their items and their members. */
function compareForms(r: Reading, x: Form, y: Form, place: Place, ends: ReadonlySet<string> | null): void {
    const pair = `${r.side} ${idOf(x.node)} ${idOf(y.node)} ${x.type}${ends === null ? '' : ' of a job'}`;
    if (r.read.has(pair)) return;
    r.read.add(pair);
    const say = (rule: RuleId, detail = '', names: readonly string[] = [], marks: readonly string[] = []) => r.say({ rule, place, detail, names: names.length > 0 ? names : place.names, marks });
    const { side } = r;
    annotations(r, x.node, y.node, place);
    if (x.type !== y.type) say(y.type === 'number' ? `${side}.type.more` : `${side}.type.less`, `${x.type} is ${y.type}`, [], [mark(y.node, 'type', y.type)]);
    values(r, x, y, say, ends);
    for (const [word, more] of BOUNDS[x.type] ?? []) {
        const [was, is] = [x.node[word], y.node[word]] as [number | undefined, number | undefined];
        if (was === is) continue;
        const wider = is === undefined || (was !== undefined && (is - was) * more > 0);
        say(`${side}.bound.${wider ? 'wider' : 'narrower'}`, `${word} ${was ?? 'none'} is ${is ?? 'none'}`, [], [mark(y.node, 'bound', word), mark(y.node, 'type', y.type)]);
    }
    if (x.type === 'string') {
        for (const word of ['pattern', 'format']) {
            const [was, is] = [x.node[word], y.node[word]];
            if (was === is) continue;
            const rule = side === 'answer' ? 'answer.text' : is === undefined ? 'request.text.free' : was === undefined ? 'request.text.asked' : 'request.text.other';
            say(rule, `${word} ${quoted(was ?? 'none')} is ${quoted(is ?? 'none')}`, [], [mark(y.node, 'text')]);
        }
    }
    if (x.type === 'array') {
        if ((x.node.uniqueItems === true) !== (y.node.uniqueItems === true)) say(y.node.uniqueItems === true ? `${side}.distinct` : `${side}.repeats`, '', [], [mark(y.node, 'repeat')]);
        const [was, is] = [x.node.prefixItems, y.node.prefixItems].map((places) => (Array.isArray(places) ? places : [])) as [Json[], Json[]];
        if (was.length !== is.length) say('schema.keyword', `prefixItems, ${was.length} places are ${is.length}`, [], [mark(y.node, 'any')]);
        was.slice(0, is.length).forEach((item, at) => compareSchemas(r, item, is[at], { ...place, text: `${place.text}[${at}]` }));
        compareSchemas(r, x.node.items, y.node.items, { ...place, text: `${place.text}[]` });
    }
    const [was, is] = [x.node.allOf, y.node.allOf].map((all) => (Array.isArray(all) ? all : [])) as [Json[], Json[]];
    if (was.length !== is.length) say('schema.keyword', `allOf, ${was.length} schemas are ${is.length}`, [], [mark(y.node, 'any')]);
    was.slice(0, is.length).forEach((all, at) => compareSchemas(r, all, is[at], place));
    if (x.type === 'object') members(r, x.node, y.node, place, say);
}

function values(r: Reading, x: Form, y: Form, say: (rule: RuleId, detail?: string, names?: readonly string[], marks?: readonly string[]) => void, ends: ReadonlySet<string> | null): void {
    const [was, is] = [valuesOf(x), valuesOf(y)];
    const shown = (value: Json): readonly string[] => [mark(y.node, 'value', sortedJson(value))];
    if (was === null && is === null) return;
    if (was === null || is === null) {
        say(was === null ? `${r.side}.values.closed` : `${r.side}.values.open`, '', [], is === null ? [mark(y.node, 'text'), mark(y.node, 'any')] : []);
        return;
    }
    const more = is.filter((value) => !was.some((known) => jeq(known, value)));
    const less = was.filter((value) => !is.some((known) => jeq(known, value)));
    if ('const' in x.node && 'const' in y.node && more.length > 0) {
        // A constant with a space in it is a sentence for a person: its words change, and nothing tells the answer apart by them.
        const sentence = typeof was[0] === 'string' && typeof is[0] === 'string' && was[0].includes(' ') && is[0].includes(' ');
        say(r.side === 'request' ? 'request.value.less' : sentence ? 'answer.sentence' : 'answer.constant', `${quoted(was[0])} is ${quoted(is[0])}`, [String(was[0]), String(is[0])], shown(is[0] as Json));
        return;
    }
    for (const value of more) {
        const rule = r.side === 'request' || ends === null ? `${r.side}.value.more` as const : ends.has(String(value)) ? 'answer.state.end' : 'answer.state.more';
        say(rule, quoted(value), [String(value)], shown(value));
    }
    for (const value of less) say(`${r.side}.value.less`, quoted(value), [String(value)]);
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
        if (side === 'request') sayAt(asks.has(name) ? 'request.member.more.required' : 'request.member.more', name);
        else if (holdsSecret(schema, r.after)) sayAt('answer.secret.more', name, shown);
        else if (asks.has(name)) sayAt('answer.member.more.required', name, shown);
        else sayAt(refuses(a, name) ? 'answer.member.more' : 'answer.member.more.open', name, shown);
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
    // A name asked for that no member declares, in an object that takes any.
    for (const name of new Set([...asked, ...asks])) if (!has(was, name) && !has(is, name) && asked.has(name) !== asks.has(name)) sayAt(asks.has(name) ? `${side}.member.required` : `${side}.member.optional`, name, [mark(b, 'any')]);
    const [others, others2] = [a.additionalProperties, b.additionalProperties];
    if (refuses(a) !== refuses(b)) say(refuses(b) ? `${side}.closed` : `${side}.open`, '', [], [mark(b, 'member', UNDECLARED)]);
    else if (isObject(others) || isObject(others2)) compareSchemas(r, others, others2, { ...place, text: `${place.text}{}` });
    if (a.propertyNames !== undefined || b.propertyNames !== undefined) compareSchemas(r, a.propertyNames, b.propertyNames, { ...place, text: `the names of ${place.text}` });
    // Beside the members it declares, an object may say which of them a request must hold: a union of what each choice requires.
    const choices = (node: JsonObject): Json | undefined => (node.oneOf === undefined && node.anyOf === undefined ? undefined : { oneOf: node.oneOf ?? node.anyOf } as JsonObject);
    if (choices(a) !== undefined || choices(b) !== undefined) compareSchemas(r, choices(a), choices(b), { ...place, text: `the choices of ${place.text}` });
}

/** The rules of an answer whose schema no reader of the last release keeps, a command's and a tool's, which hands its own with it. */
export function printed(rule: RuleId): RuleId {
    if (rule === 'answer.open' || rule === 'answer.member.required' || rule === 'answer.type.less') return 'output.declared';
    return RULES[rule].verdict === 'grows' || rule === 'answer.member.more.required' ? 'output.more' : rule;
}
