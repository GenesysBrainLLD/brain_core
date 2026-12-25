// The answers a document lets a server give, one for each thing its schemas allow: each member an object may hold and each it may leave
// out, each value of a list, each form of a union, each type, each length and number at its bound, or past any where it has none, a
// text of each way its form can be written, a member no document declares where the object takes one. What the last release's SDKs are
// asked to read (readers.ts), written from the tree's document alone, so that what they refuse is told by them and not by the comparison
// (schemas.ts).
//
// An answer is the least its schema allows but for the one thing it shows. Each carries the marks of all it holds (mark, schemas.ts),
// which a finding of the comparison carries too, so that the two halves of the gate can be held to one another.

import { has, isObject, jsonType, resolverOf, sortedJson, validate, type Json, type JsonObject, type Resolver } from '../../packages/surface/src/jsonSchema.ts';
import { answerOf, operationsOf } from './documents.ts';
import { UNDECLARED, mark, membersOf, nodeOf, refuses, requiredOf, typesOf, unionOf, unionsOf } from './schemas.ts';
import { Unwritten, textsOf } from './texts.ts';

/** A value a schema allows, and the marks of all it holds. */
export type Shown = { readonly value: Json; readonly marks: ReadonlySet<string> };

export type Answer = {
    readonly operationId: string;
    readonly status: number;
    /** The JSON of the answer once read, undefined for one with no body. */
    readonly body: Json | undefined;
    /** Whether the core encrypts it for the caller's reply key. */
    readonly encrypted: boolean;
    readonly marks: ReadonlySet<string>;
};

/** The longest list and the longest text written to stand at a bound: past it a bound is of a server's memory, and no reader's. */
const LONGEST = 10_000;
/** How many items and how many characters are written where no such bound is: more than any bound of an answer's, which a lesson holds. */
export const PAST = { items: 300, characters: LONGEST + 1 } as const;

const DATE_TIME = '2026-12-22T09:00:00.000Z';

/** The marks of the bounds a value of this size stands at: none is the least length a schema may ask for. */
const atBound = (node: JsonObject, size: number, ...words: readonly string[]): readonly string[] => words.filter((word) => (node[word] ?? (word.startsWith('min') ? 0 : undefined)) === size).map((word) => mark(node, 'bound', word));

const shown = (value: Json, ...marks: ReadonlyArray<string | ReadonlySet<string>>): Shown => ({ value, marks: new Set(marks.flatMap((one) => (typeof one === 'string' ? [one] : [...one]))) });

/** The values the schemas of one document allow. */
export class Values {
    readonly #resolve: Resolver;
    readonly #least = new Map<object, Shown>();
    readonly #within = new Set<object>();

    constructor(document: Json) {
        this.#resolve = resolverOf(document);
    }

    /** The least value of a schema: its first form, its first value, the members it requires. */
    least(schema: Json | undefined): Shown {
        const node = nodeOf(schema, this.#resolve);
        const known = node === false ? undefined : this.#least.get(node);
        if (known !== undefined) return known;
        if (node === false) throw new Unwritten('a part that is always there and allows no value');
        if (this.#within.has(node)) throw new Unwritten('a part that always holds another of itself');
        this.#within.add(node);
        try {
            const [value] = this.#every(node, null);
            if (value === undefined) throw new Unwritten('a part that is always there and allows no value');
            this.#least.set(node, value);
            return value;
        } finally {
            this.#within.delete(node);
        }
    }

    /** A value for each thing a schema allows, the least first; a component read once, its least value where it stands again. */
    every(schema: Json | undefined, seen: Set<object> = new Set()): readonly Shown[] {
        const node = nodeOf(schema, this.#resolve);
        if (node === false) return [];
        if (seen.has(node)) return [this.least(node)];
        seen.add(node);
        return this.#every(node, seen);
    }

    /** With `seen` null, the first value alone is wanted, and what the schema holds is read for its least. */
    #every(node: JsonObject, seen: Set<object> | null): readonly Shown[] {
        const any = mark(node, 'any');
        const inner = (schema: Json | undefined): readonly Shown[] => (seen === null ? [this.least(schema)] : this.every(schema, seen));
        const union = unionOf(node);
        if (union !== null) {
            if (seen === null) return inner(union[0]).map(({ value, marks }) => shown(value, any, marks));
            return [...union.flatMap((form) => inner(form)), ...this.#beside(node, union)].map(({ value, marks }) => shown(value, any, marks));
        }
        const types = typesOf(node);
        if (Array.isArray(node.allOf)) throw new Unwritten('an answer of several schemas together (allOf)');
        if (unionsOf(node).length > (types.join() === 'object' ? 1 : 0)) throw new Unwritten('an answer of a union beside what is asked of it as well');
        const list = 'const' in node ? [node.const as Json] : Array.isArray(node.enum) ? node.enum : null;
        if (list !== null) return list.map((value) => shown(value, any, mark(node, 'value', sortedJson(value)), mark(node, 'type', types.includes(jsonType(value)) ? jsonType(value) : 'number')));
        const texts = mark(node, 'text');
        return (types.length === 0 ? ['any'] : types).flatMap((type) => {
            const typed = (value: Json, ...marks: ReadonlyArray<string | ReadonlySet<string>>) => shown(value, any, mark(node, 'type', type), ...marks);
            if (type === 'object') return this.#objects(node, inner, seen === null).map(({ value, marks }) => typed(value, marks));
            if (type === 'array') return this.#lists(node, inner).map(({ value, marks }) => typed(value, marks));
            if (type === 'string') return textValues(node).map(({ value, marks }) => typed(value, texts, marks));
            if (type === 'boolean') return [typed(true), typed(false)];
            if (type === 'null') return [typed(null)];
            if (type === 'any') return [typed('x', texts)];
            const least = (node.minimum as number | undefined) ?? Math.min(0, (node.maximum as number | undefined) ?? 0) - 1;
            const most = (node.maximum as number | undefined) ?? Math.max(least, Number.MAX_SAFE_INTEGER);
            const one = Math.max(least, Math.min(1, most));
            return [...new Set([one, least, most])].map((value) => typed(value, ...(value === least ? [mark(node, 'bound', 'minimum')] : []), ...(value === most ? [mark(node, 'bound', 'maximum')] : [])));
        });
    }

    /** Of a union's forms, each that takes members of any name with one that another form declares, where the union allows it. */
    #beside(union: JsonObject, forms: readonly Json[]): readonly Shown[] {
        const nodes = forms.map((form) => nodeOf(form, this.#resolve)).filter((node): node is JsonObject => node !== false && unionOf(node) === null && typesOf(node).join() === 'object');
        return nodes.filter((node) => !refuses(node) && node.additionalProperties === undefined).flatMap((node) => {
            const others = new Map(nodes.flatMap((other) => Object.entries(membersOf(other))).filter(([name]) => !(isObject(node.properties) && has(node.properties, name))));
            return [...others].flatMap(([name, schema]) => {
                const [{ value, marks }, member] = [this.least(node), this.least(schema)];
                const both = { ...(value as JsonObject), [name]: member.value };
                return validate(both, union, this.#resolve).length === 0 ? [shown(both, marks, member.marks, mark(node, 'member', name), mark(node, 'member', UNDECLARED))] : [];
            });
        });
    }

    #objects(node: JsonObject, inner: (schema: Json | undefined) => readonly Shown[], least: boolean): readonly Shown[] {
        const members = membersOf(node);
        // Beside its members an object may say which a request must hold: the first choice's are given.
        const choice = nodeOf(((node.oneOf ?? node.anyOf) as Json[] | undefined)?.[0], this.#resolve);
        const required = new Set([...requiredOf(node), ...(choice === false ? [] : requiredOf(choice))]);
        const held = new Map([...required].map((name) => [name, this.least(members[name])]));
        const object = (more: ReadonlyMap<string, Shown>, ...marks: readonly string[]): Shown => {
            const all = new Map([...held, ...more]);
            const absent = Object.keys(members).filter((name) => !all.has(name)).map((name) => mark(node, 'without', name));
            const names = Object.keys(members).filter((name) => all.has(name)).map((name) => mark(node, 'member', name));
            return shown(Object.fromEntries([...all].map(([name, { value }]) => [name, value])), ...absent, ...names, ...marks, ...[...all.values()].map((one) => one.marks));
        };
        const objects = [object(new Map())];
        if (least) return objects;
        for (const [name, schema] of Object.entries(members)) {
            for (const value of inner(schema).slice(required.has(name) ? 1 : 0)) objects.push(object(new Map([[name, value]])));
        }
        if (isObject(node.additionalProperties)) {
            const name = node.propertyNames === undefined ? 'notDeclared' : String(this.least(node.propertyNames).value);
            for (const value of inner(node.additionalProperties)) objects.push(object(new Map([[name, value]]), mark(node, 'member', UNDECLARED)));
        } else if (!refuses(node)) objects.push(object(new Map([['notDeclared', shown('x')]]), mark(node, 'member', UNDECLARED)));
        return objects;
    }

    #lists(node: JsonObject, inner: (schema: Json | undefined) => readonly Shown[]): readonly Shown[] {
        const places = Array.isArray(node.prefixItems) ? node.prefixItems : [];
        const fewest = Math.max((node.minItems as number | undefined) ?? 0, places.length);
        const items = node.items === false ? [] : inner(node.items);
        const list = (values: readonly Shown[], ...marks: readonly string[]): Shown => {
            const kinds = [...new Set(values)];
            const repeats = new Set(kinds.map(({ value }) => sortedJson(value))).size < values.length;
            return shown(values.map(({ value }) => value), ...marks, ...(repeats ? [mark(node, 'repeat')] : []), ...atBound(node, values.length, 'minItems', 'maxItems'), ...kinds.map((value) => value.marks));
        };
        // As many as are wanted, or as there are items to tell apart.
        const filled = (first: readonly Shown[], wanted: number): readonly Shown[] => {
            if (node.uniqueItems !== true) return [...first, ...Array.from({ length: items.length === 0 ? 0 : Math.max(0, wanted - first.length) }, () => items[0] as Shown)];
            const [values, held] = [[...first], new Set(first.map(({ value }) => sortedJson(value)))];
            for (const item of itemsApart(items, node.items, this.#resolve)) {
                if (values.length >= wanted) break;
                if (held.has(sortedJson(item.value))) continue;
                held.add(sortedJson(item.value));
                values.push(item);
            }
            return values;
        };
        const least = places.map((place) => this.least(place));
        const heads = places.map((place) => inner(place));
        const lists = [least, ...heads.flatMap((values, at) => values.slice(1).map((value) => [...least.slice(0, at), value, ...least.slice(at + 1)])), ...items.map((item) => [...least, item])]
            .map((first) => filled(first, fewest)).filter((values) => values.length >= fewest).map((values) => list(values));
        if (items.length > 0 && node.uniqueItems !== true) lists.push(list([...least, items[0] as Shown, items[0] as Shown]));
        const most = node.maxItems as number | undefined;
        const bounded = most !== undefined && most <= LONGEST;
        const longest = filled(least, bounded ? most : Math.max(fewest, PAST.items));
        const past = !bounded && longest.length >= PAST.items;
        const held = [...lists.filter(({ value }) => most === undefined || (value as Json[]).length <= most), ...(items.length === 0 ? [] : [list(longest, ...(past ? [mark(node, 'bound', 'maxItems')] : []))])];
        if (held[0] === undefined || (held[0].value as Json[]).length < fewest) throw new Unwritten(`a list of ${fewest} distinct items`);
        return held;
    }
}

/** The items a list of distinct ones is made of: each its schema allows, and then each of them with a number written in it, for as long as it takes the next. */
function* itemsApart(items: readonly Shown[], schema: Json | undefined, resolve: Resolver): Generator<Shown> {
    yield* items;
    let count = 1;
    const numbered = (value: Json): Json | undefined => {
        for (const other of withNumber(value, count)) if (validate(other, schema, resolve).length === 0) return other;
        return undefined;
    };
    for (const { value, marks } of items) {
        for (let other = numbered(value); other !== undefined; other = numbered(value)) {
            yield { value: other, marks };
            count++;
        }
    }
}

/** How far from a text's end a number is written in it. */
const NEAR_THE_END = 100;

const inLetters = (count: number): string => `${count < 26 ? '' : inLetters(Math.floor(count / 26))}${String.fromCharCode(0x61 + (count % 26))}`;

/** A value with a number in the place of a text or of a part of it, in hexadecimal digits, in decimal ones and in letters, small or capital, or in one of its members. */
function* withNumber(value: Json, count: number): Generator<Json> {
    if (typeof value === 'number') yield value + count;
    if (typeof value === 'string') {
        const digits = new Set([count.toString(16), String(count), inLetters(count)].flatMap((one) => [one, one.toUpperCase()]));
        yield* digits;
        for (const one of digits) for (let at = value.length - one.length; at >= Math.max(0, value.length - NEAR_THE_END); at--) yield `${value.slice(0, at)}${one}${value.slice(at + one.length)}`;
    }
    if (isObject(value)) for (const [name, inner] of Object.entries(value)) for (const other of withNumber(inner, count)) yield { ...value, [name]: other };
}

function textValues(node: JsonObject): readonly Shown[] {
    const [least, most] = [node.minLength, node.maxLength] as [number | undefined, number | undefined];
    if (typeof node.pattern === 'string') {
        const texts = textsOf(node.pattern).filter(({ length }) => length >= (least ?? 0) && length <= (most ?? Infinity));
        if (texts.length === 0) throw new Unwritten(`a text of the form ${node.pattern}, from ${least ?? 0} characters to ${most ?? 'any'}`);
        return texts.map((text) => shown(text));
    }
    if (node.format === 'date-time') return [shown(DATE_TIME)];
    const one = Math.max(least ?? 0, Math.min(1, most ?? 1));
    const longest = most === undefined || most > LONGEST ? Math.max(one, PAST.characters) : most;
    return [...new Set([one, least ?? 0, longest])].map((length) => shown('x'.repeat(length), ...atBound(node, length, 'minLength'), ...(length === longest ? [mark(node, 'bound', 'maxLength')] : [])));
}

/**
 * Every answer a served document allows of the operations `asked` names: each one's successes, and the refusals, whose problem is one
 * for them all and is answered by the first that declares it. And what could be written of none, by the operations it stands in; and the
 * operations of which some of it stands in no answer but those the document itself refuses (`refused`), which nobody sends.
 */
export function answersOf(document: JsonObject, asked: ReadonlySet<string>): { readonly answers: readonly Answer[]; readonly unwritten: ReadonlyMap<string, readonly string[]>; readonly refused: readonly string[] } {
    const values = new Values(document);
    const resolve = resolverOf(document);
    const answers: Answer[] = [];
    const unwritten = new Map<string, readonly string[]>();
    const written = (operation: string, write: () => readonly Shown[]): readonly Shown[] => {
        try {
            return write();
        } catch (error) {
            if (!(error instanceof Unwritten)) throw error;
            unwritten.set(error.message, [...(unwritten.get(error.message) ?? []), operation]);
            return [];
        }
    };
    const refusals = new Set<object>();
    const barred: Array<readonly [string, ReadonlySet<string>]> = [];
    for (const { id: operationId, said } of operationsOf(document).values()) {
        if (!asked.has(operationId)) continue;
        const seen = new Set<object>();
        for (const [status, response] of Object.entries(isObject(said.responses) ? said.responses : {})) {
            const target = isObject(response) && typeof response.$ref === 'string' ? resolve(response.$ref) : response;
            if (!isObject(target)) continue;
            if (/^2/.test(status)) {
                const { schema, encrypted } = answerOf(target);
                // The status is a thing to read as well: an SDK knows those its release answers.
                const whole = mark(target, 'any');
                if (schema === undefined) {
                    if (target.content === undefined) answers.push({ operationId, status: Number(status), body: undefined, encrypted, marks: new Set([whole]) });
                    continue;
                }
                for (const { value, marks } of written(operationId, () => values.every(schema, seen))) {
                    if (validate(value, schema, resolve).length === 0) answers.push({ operationId, status: Number(status), body: value, encrypted, marks: new Set([whole, ...marks]) });
                    else barred.push([operationId, marks]);
                }
                continue;
            }
            const problem = isObject(target.content) && isObject(target.content['application/problem+json']) ? nodeOf(target.content['application/problem+json'].schema, resolve) : false;
            if (problem === false || !/^[45]/.test(status) || refusals.has(problem)) continue;
            refusals.add(problem);
            // A problem says its answer's status, which no schema can hold it to.
            for (const { value, marks } of written(operationId, () => values.every(problem))) answers.push({ operationId, status: Number(status), body: { ...(value as JsonObject), status: Number(status) }, encrypted: false, marks });
        }
    }
    const held = new Set(answers.flatMap(({ marks }) => [...marks]));
    const refused = barred.filter(([, marks]) => [...marks].some((one) => !held.has(one))).map(([operation]) => operation);
    return { answers, unwritten, refused: [...new Set(refused)] };
}
