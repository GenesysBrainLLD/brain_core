// The answers a document lets a server give, one for each thing its schemas allow: each member an object may hold and each it may leave
// out, each value of a list, each form of a union, each type, each length at its bound, a text of each way its form can be written, a
// member no document declares where the object takes one. What the last release's SDKs are asked to read (readers.ts), written from the
// tree's document alone, so that what they refuse is told by them and not by the comparison (schemas.ts).
//
// An answer is the least its schema allows but for the one thing it shows. Each carries the marks of all it holds (mark, schemas.ts),
// which a finding of the comparison carries too, so that the two halves of the gate can be held to one another.

import { isObject, jsonType, resolverOf, sortedJson, validate, type Json, type JsonObject, type Resolver } from '../../packages/surface/src/jsonSchema.ts';
import { answerOf, operationsOf } from './documents.ts';
import { UNDECLARED, mark, membersOf, nodeOf, refuses, requiredOf, typesOf, unionOf, unionsOf } from './schemas.ts';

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

/** What a schema may say of an answer and this module writes no value of: a part of the tree's document that no SDK has then read. */
export class Unwritten extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'Unwritten';
    }
}

/** The longest list and the longest text written to stand at a bound: past it a bound is of a server's memory, and no reader's. */
const LONGEST = 10_000;

const DATE_TIME = '2026-12-22T09:00:00.000Z';

/** The marks of the bounds a value of this size stands at. */
const atBound = (node: JsonObject, size: number, ...words: readonly string[]): readonly string[] => words.filter((word) => node[word] === size).map((word) => mark(node, 'bound', word));

const shown = (value: Json, ...marks: ReadonlyArray<string | ReadonlySet<string>>): Shown => ({ value, marks: new Set(marks.flatMap((one) => (typeof one === 'string' ? [one] : [...one]))) });

/** The texts a form of a text allows, one for each of its choices: classes by their first character, repetitions by their fewest. */
export function textsOf(pattern: string): readonly string[] {
    let at = 0;
    const joined = (parts: ReadonlyArray<readonly string[]>): readonly string[] => {
        const least = parts.map(([first]) => first as string);
        return [least.join(''), ...parts.flatMap((texts, place) => texts.slice(1).map((text) => [...least.slice(0, place), text, ...least.slice(place + 1)].join('')))];
    };
    const escaped = (): string => {
        const character = pattern[at++] as string;
        if (character !== 'x' && character !== 'u') return { d: '0', w: 'a', s: ' ' }[character] ?? character;
        const digits = character === 'x' ? 2 : 4;
        at += digits;
        return String.fromCodePoint(Number.parseInt(pattern.slice(at - digits, at), 16));
    };
    const one = (): readonly string[] => {
        const character = pattern[at++] as string;
        if (character === '^' || character === '$') return [''];
        if (character === '\\') return [escaped()];
        if (character === '.') return ['a'];
        if (character === '(') {
            if (pattern.startsWith('?:', at)) at += 2;
            const texts = choices();
            at++;
            return texts;
        }
        if (character !== '[') return [character];
        const from = at - 1;
        const first = pattern[at++] === '\\' ? escaped() : (pattern[at - 1] as string);
        while (pattern[at] !== ']') at += pattern[at] === '\\' ? 2 : 1;
        // The class's first character, or, of a class of what it leaves out, one it does not name.
        const within = new RegExp(`^${pattern.slice(from, ++at)}$`, 'u');
        return [[first, ...'aA0-_. '].find((one) => within.test(one)) ?? first];
    };
    const repeated = (texts: readonly string[]): readonly string[] => {
        const [quantifier, fewest] = /^(?:\{(\d+)(?:,\d*)?\}|[*+?])/.exec(pattern.slice(at)) ?? [];
        if (quantifier === undefined) return texts;
        at += quantifier.length;
        const times = fewest === undefined ? (quantifier === '+' ? 1 : 0) : Number(fewest);
        // What may be left out is a choice of the form's as well: written once beside not at all.
        return times === 0 ? ['', ...texts] : [(texts[0] as string).repeat(times), ...(times === 1 ? texts.slice(1) : [])];
    };
    const choices = (): readonly string[] => {
        const found: string[] = [];
        let parts: Array<readonly string[]> = [];
        while (at < pattern.length && pattern[at] !== ')') {
            if (pattern[at] === '|') {
                at++;
                found.push(...joined(parts));
                parts = [];
            } else parts.push(repeated(one()));
        }
        return [...found, ...joined(parts)];
    };
    const texts = [...new Set(choices())];
    const wrong = texts.find((text) => !new RegExp(pattern, 'u').test(text));
    if (wrong !== undefined) throw new Unwritten(`a text of the form ${pattern}, for which textsOf writes ${JSON.stringify(wrong)}`);
    return texts;
}

/** The values the schemas of one document allow. */
export class Values {
    readonly #resolve: Resolver;
    readonly #least = new Map<object, Shown>();

    constructor(document: Json) {
        this.#resolve = resolverOf(document);
    }

    /** The least value of a schema: its first form, its first value, the members it requires. */
    least(schema: Json | undefined): Shown {
        const node = nodeOf(schema, this.#resolve);
        const known = node === false ? undefined : this.#least.get(node);
        if (known !== undefined) return known;
        const [value] = node === false ? [] : this.#every(node, null);
        if (node === false || value === undefined) throw new Unwritten('a part that is always there and allows no value');
        this.#least.set(node, value);
        return value;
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
            const forms = seen === null ? union.slice(0, 1) : union;
            return forms.flatMap((form) => inner(form)).map(({ value, marks }) => shown(value, any, marks));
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
            const [least, most] = [node.minimum, node.maximum] as [number | undefined, number | undefined];
            const one = Math.max(least ?? 1, Math.min(1, most ?? 1));
            return [...new Set([one, least ?? one, most ?? one])].map((value) => typed(value, ...atBound(node, value, 'minimum', 'maximum')));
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
            const [name] = node.propertyNames === undefined ? ['name'] : [String(this.least(node.propertyNames).value)];
            for (const value of inner(node.additionalProperties)) objects.push(object(new Map([[name as string, value]])));
        } else if (!refuses(node)) objects.push(object(new Map([['notDeclared', shown('x')]]), mark(node, 'member', UNDECLARED)));
        return objects;
    }

    #lists(node: JsonObject, inner: (schema: Json | undefined) => readonly Shown[]): readonly Shown[] {
        const places = Array.isArray(node.prefixItems) ? node.prefixItems : [];
        const fewest = Math.max((node.minItems as number | undefined) ?? 0, places.length);
        const distinct = node.uniqueItems === true;
        const items = node.items === false ? [] : inner(node.items);
        const list = (values: readonly Shown[], ...marks: readonly string[]): Shown => shown(values.map(({ value }) => value), ...marks, ...atBound(node, values.length, 'minItems', 'maxItems'), ...values.map((value) => value.marks));
        const filled = (first: readonly Shown[], length: number): readonly Shown[] | null => {
            const values = [...first];
            const held = new Set(distinct ? values.map(({ value }) => sortedJson(value)) : []);
            for (let count = values.length; count < length; count++) {
                const next = distinct ? another(held, items, node, this.#resolve) : items[0];
                if (next === undefined) return null;
                values.push(next);
                if (distinct) held.add(sortedJson(next.value));
            }
            return values;
        };
        const heads = places.map((place) => inner(place));
        const least = heads.map(([first]) => first as Shown);
        const lists = [filled(least, fewest), ...heads.flatMap((values, at) => values.slice(1).map((value) => filled([...least.slice(0, at), value, ...least.slice(at + 1)], fewest))),
            ...items.map((item) => filled([...least, item], fewest))].filter((values) => values !== null).map((values) => list(values));
        if (items.length > 0 && !distinct) lists.push(list([...least, items[0] as Shown, items[0] as Shown], mark(node, 'repeat')));
        const most = node.maxItems as number | undefined;
        const longest = most === undefined || most > LONGEST || items.length === 0 ? null : filled(least, most);
        const within = (one: Shown): boolean => most === undefined || (one.value as Json[]).length <= most;
        const held = [...lists.filter(within), ...(longest === null ? [] : [list(longest)])];
        if (held.length === 0) throw new Unwritten(`a list of ${fewest} distinct items`);
        return held;
    }
}

/** An item unlike those a list holds already, `held`: another the items' schema allows, or a text of theirs with its last characters counted on. */
function another(held: ReadonlySet<string>, items: readonly Shown[], node: JsonObject, resolve: Resolver): Shown | undefined {
    const free = items.find(({ value }) => !held.has(sortedJson(value)));
    if (free !== undefined) return free;
    const first = items.find(({ value }) => typeof value === 'string' && value.length > 3);
    if (first === undefined) return undefined;
    const text = first.value as string;
    for (const digits of [held.size.toString(16), String(held.size)]) {
        const counted = `${text.slice(0, text.length - digits.length)}${digits}`;
        if (!held.has(sortedJson(counted)) && validate(counted, node.items, resolve).length === 0) return { value: counted, marks: first.marks };
    }
    return undefined;
}

function textValues(node: JsonObject): readonly Shown[] {
    if (typeof node.pattern === 'string') return textsOf(node.pattern).map((text) => shown(text));
    if (node.format === 'date-time') return [shown(DATE_TIME)];
    const [least, most] = [node.minLength, node.maxLength] as [number | undefined, number | undefined];
    const one = Math.max(least ?? 1, Math.min(1, most ?? 1));
    const lengths = new Set([one, least ?? one, most === undefined || most > LONGEST ? one : most]);
    return [...lengths].map((length) => shown('x'.repeat(length), ...atBound(node, length, 'minLength', 'maxLength')));
}

/**
 * Every answer a served document allows of the operations `asked` names: each one's successes, and the refusals, whose problem is one
 * for them all and is answered by the first that declares it. And what could be written of none, by the operations it stands in.
 */
export function answersOf(document: JsonObject, asked: ReadonlySet<string>): { readonly answers: readonly Answer[]; readonly unwritten: ReadonlyMap<string, readonly string[]> } {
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
                for (const { value, marks } of written(operationId, () => values.every(schema, seen))) answers.push({ operationId, status: Number(status), body: value, encrypted, marks: new Set([whole, ...marks]) });
                continue;
            }
            const problem = isObject(target.content) && isObject(target.content['application/problem+json']) ? nodeOf(target.content['application/problem+json'].schema, resolve) : false;
            if (problem === false || !/^[45]/.test(status) || refusals.has(problem)) continue;
            refusals.add(problem);
            // A problem says its answer's status, which no schema can hold it to.
            for (const { value, marks } of written(operationId, () => values.every(problem))) answers.push({ operationId, status: Number(status), body: { ...(value as JsonObject), status: Number(status) }, encrypted: false, marks });
        }
    }
    return { answers, unwritten };
}
