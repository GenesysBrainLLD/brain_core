// The comparison held to the validator the SDKs carry, on schemas made and changed at random: a request that was taken and is refused
// after a change has to be a break, or a person's to read, and an answer the earlier schema refuses has to be one, or to grow. The rules'
// own cases (compare.test.ts) are the changes someone thought of; these are nobody's, and what a longer run of them found stands here by
// its least pair of schemas. So is what is said to say less, which has to take all that was taken, and what a tool or a command answers,
// of which nothing new may go unsaid. All is drawn from a seed, the same at each run.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isObject, resolverOf, validate, type Json, type JsonObject } from '../../packages/surface/src/jsonSchema.ts';
import { Values } from './answers.ts';
import { RULES } from './rules.ts';
import { compareSchemas, saysLess, type Found, type Side } from './schemas.ts';
import { Unwritten } from './texts.ts';

const NAMES = ['a', 'b', 'c'];
const TEXTS = ['', 'a', 'b', 'ab', 'abc'];
const ASKED: readonly JsonObject[] = [{ minLength: 1 }, { minLength: 2 }, { maxLength: 1 }, { maxLength: 2 }, { pattern: '^[a-z]+$' }, { pattern: '^a' }, { minimum: 1 }, { maximum: 2 }];

/** What is drawn from a seed (mulberry32): a schema, a change of one, a value. */
class Drawn {
    #state: number;

    constructor(seed: number) {
        this.#state = seed;
    }

    chance(part: number): boolean {
        this.#state = (this.#state + 0x6D2B79F5) | 0;
        let next = Math.imul(this.#state ^ (this.#state >>> 15), 1 | this.#state);
        next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
        return ((next ^ (next >>> 14)) >>> 0) / 4294967296 < part;
    }

    of<One>(list: readonly One[]): One {
        return (list.find((_, at) => this.chance(1 / (list.length - at))) ?? list.at(-1)) as One;
    }

    some<One>(list: readonly One[]): One[] {
        return list.filter(() => this.chance(0.5));
    }

    /** A schema, and sometimes with what is known of it written beside any other value: forms of its own, held to more, or another's. */
    schema(depth: number): JsonObject {
        const made = this.plain(depth);
        if (made.anyOf !== undefined || Object.keys(made).length === 0 || !this.chance(0.12)) return made;
        const known = (): Json => this.of<() => Json>([() => ({ ...made, ...this.of(ASKED) }), () => ({ enum: this.some(TEXTS) }), () => this.plain(0)])();
        return { ...made, anyOf: [known(), ...(this.chance(0.5) ? [known()] : []), {}] };
    }

    plain(depth: number): JsonObject {
        const many = (most: number, make: () => Json): Json[] => Array.from({ length: this.of([1, 2, most]) }, make);
        const kind = this.of(['text', 'number', 'values', 'any', 'null', ...(depth > 0 ? ['object', 'object', 'object', 'list', 'union', 'union', 'together'] : [])]);
        if (kind === 'object') {
            const names = this.some(NAMES);
            return {
                type: 'object', properties: Object.fromEntries(names.map((name) => [name, this.chance(0.1) ? false : this.schema(depth - 1)])), required: this.some(names), ...this.of<JsonObject>([{}, { additionalProperties: false }, { additionalProperties: false }, { additionalProperties: this.schema(0) }]),
                ...(this.chance(0.2) ? { [this.of(['oneOf', 'anyOf'])]: many(2, () => ({ required: [this.of(NAMES)] })) } : {}),
            };
        }
        if (kind === 'list') return { type: 'array', items: this.schema(depth - 1), ...this.of<JsonObject>([{}, { maxItems: 1 }, { minItems: 1 }, { uniqueItems: true }]) };
        if (kind === 'union') return { [this.of(['oneOf', 'anyOf'])]: many(3, () => this.schema(depth - 1)) };
        if (kind === 'together') return { ...(this.chance(0.4) ? this.typed() : {}), allOf: many(2, () => this.schema(depth - 1)), description: 'x' };
        if (kind === 'values') return this.of<JsonObject>([{ const: this.of(TEXTS) }, { type: 'string', enum: [...new Set(many(3, () => this.of(TEXTS)))] }, { enum: ['a', null] }]);
        if (kind === 'any') return this.of([{}, this.of(ASKED)]);
        if (kind === 'null') return { type: 'null' };
        return { type: kind === 'text' ? this.of(['string', 'string', ['string', 'null']]) as Json : this.of<Json>(['integer', 'number', ['integer', 'number']]), ...this.of(ASKED) };
    }

    /** A type to stand beside a schema held whole. */
    typed(): JsonObject {
        return { type: this.of<Json>(['object', 'string', 'integer', ['string', 'null'], ['object', 'array']]) };
    }

    /** One change of a node, anywhere in a schema. */
    changed(schema: Json, depth: number): Json {
        if (Array.isArray(schema)) {
            if (schema.length === 0 || this.chance(0.3)) return this.chance(0.5) && schema.length > 1 ? schema.slice(1) : [...schema, this.schema(depth)];
            const at = this.of([...schema.keys()]);
            return schema.map((one, place) => (place === at ? this.changed(one, depth) : one));
        }
        if (!isObject(schema) || this.chance(0.15)) return this.schema(depth);
        const [members, unions] = [isObject(schema.properties) ? schema.properties : {}, ['oneOf', 'anyOf', 'allOf'].filter((word) => Array.isArray(schema[word]))];
        const [name, word] = [this.of(NAMES), this.of(['oneOf', 'anyOf'])];
        const less = (...gone: readonly string[]): JsonObject => Object.fromEntries(Object.entries(schema).filter(([key]) => !gone.includes(key)));
        const required = Array.isArray(schema.required) ? schema.required : [];
        if (unions.length > 0 && this.chance(0.6)) {
            const [union] = unions as [string];
            return this.chance(0.3) && union !== 'allOf' ? { ...less(union), [word]: schema[union] as Json } : { ...schema, [union]: this.changed(schema[union] as Json, depth) };
        }
        if (isObject(schema.properties) && this.chance(0.7)) {
            return this.of<() => Json>([
                () => ({ ...schema, properties: { ...members, [name]: name in members ? this.changed(members[name] as Json, depth) : this.schema(depth) } }),
                () => ({ ...schema, properties: { ...members, [name]: members[name] === false ? {} : false } }),
                () => ({ ...schema, properties: Object.fromEntries(Object.entries(members).filter(([one]) => one !== name)), required: required.filter((one) => one !== name) }),
                () => ({ ...schema, required: required.includes(name) ? required.filter((one) => one !== name) : [...required, name] }),
                () => (schema.additionalProperties === undefined ? { ...schema, additionalProperties: false } : less('additionalProperties')),
            ])();
        }
        if (isObject(schema.items) && this.chance(0.5)) return { ...schema, items: this.changed(schema.items, depth) };
        return this.of<() => Json>([
            () => ({ ...schema, ...this.of(ASKED) }), () => less(this.of(Object.keys(schema)) ?? ''), () => ({ ...(this.chance(0.4) ? this.typed() : {}), allOf: [schema], description: 'y' }), () => ({ ...less('oneOf', 'anyOf'), [word]: [this.of([...ASKED, { required: [name] }, { const: this.of(TEXTS) }])] }),
        ])();
    }

    value(depth: number): Json {
        if (depth === 0 || this.chance(0.3)) return this.of<Json>([...TEXTS, 0, 1, 2, 3, 1.5, true, null]);
        return this.chance(0.75) ? Object.fromEntries(this.some([...NAMES, 'd']).map((name) => [name, this.value(depth - 1)])) : Array.from({ length: this.of([0, 1, 2]) }, () => this.value(depth - 1));
    }
}

const NOWHERE = resolverOf({});
const allows = (schema: Json, value: Json): boolean => validate(value, schema, NOWHERE).length === 0;

function saidOf(side: Side, before: Json, after: Json, printed: ReadonlySet<string> | null = null): readonly Found[] {
    const found: Found[] = [];
    compareSchemas({ before: NOWHERE, after: NOWHERE, side, printed, holder: 'it', read: new Set(), say: (one) => found.push(one) }, before, after, { text: 'it', names: ['it'], component: null });
    return found;
}

test('whatever changes, what a caller sees change is refused, or left to a person, and what is said to say less does', () => {
    const drawn = new Drawn(1);
    const held = { request: 0, answer: 0, less: 0, printed: 0 };
    for (let count = 0; count < 10_000; count++) {
        const before = drawn.schema(2);
        const after = drawn.changed(structuredClone(before), 1);
        const values = [before, after].flatMap((schema) => { try { return new Values({}).every(schema).map(({ value }) => value); } catch (error) { if (error instanceof Unwritten) return []; throw error; } });
        const judged = [...values, ...Array.from({ length: 40 }, () => drawn.value(2))].map((value) => ({ value, was: allows(before, value), is: allows(after, value) }));
        for (const texts of [false, true]) {
            if (!saysLess(before, NOWHERE, after, NOWHERE, { texts })) continue;
            held.less++;
            const lost = judged.find(({ was, is }) => was && !is);
            assert.ok(lost === undefined, `said to say less: ${JSON.stringify({ before, after, ...lost })}`);
        }
        const fresh = judged.find(({ was, is }) => is && !was);
        if (fresh !== undefined) {
            held.printed++;
            assert.ok(saidOf('answer', before, after, new Set()).some(({ rule }) => rule !== 'words'), `printed: ${JSON.stringify({ before, after, ...fresh })}`);
        }
        for (const side of ['request', 'answer'] as const) {
            const seen = judged.find(({ was, is }) => (side === 'request' ? was && !is : is && !was));
            if (seen === undefined) continue;
            held[side]++;
            const verdicts = saidOf(side, before, after).map(({ rule }) => RULES[rule].verdict);
            assert.ok(verdicts.some((verdict) => verdict === 'break' || verdict === 'person' || (side === 'answer' && verdict === 'grows')), `${side}: ${JSON.stringify({ before, after, ...seen, verdicts })}`);
        }
    }
    assert.ok(Object.values(held).every((count) => count > 2_000), `the control: ${JSON.stringify(held)} changes a caller sees`);
});

const [SHORT, LONG, TEXT]: readonly [JsonObject, JsonObject, JsonObject] = [{ type: 'string', maxLength: 3 }, { type: 'string', minLength: 1 }, { type: 'string' }];
const [A, B] = ['a', 'b'].map((name): JsonObject => ({ type: 'object', required: [name] })) as [JsonObject, JsonObject];
const holding = (a: Json): JsonObject => ({ required: ['a'], properties: { a: { const: a } } });

/** A side, a schema and its later one, the rules they call for, and a value that a caller sees change, where there is one. */
const PAIRS: ReadonlyArray<readonly [Side, Json, Json, readonly string[], Json?]> = [
    // One form alone, within another: what the inner one refuses, the form beside it takes.
    ['request', { oneOf: [{ oneOf: [SHORT, LONG] }, TEXT] }, { oneOf: [{ anyOf: [SHORT, LONG] }, TEXT] }, ['request.form.both'], 'a'],
    ['answer', { oneOf: [{ anyOf: [SHORT, LONG] }, TEXT] }, { oneOf: [{ oneOf: [SHORT, LONG] }, TEXT] }, ['answer.form.both'], 'a'],
    ['request', { oneOf: [{ oneOf: [SHORT, LONG] }, TEXT] }, { oneOf: [SHORT, LONG, TEXT] }, ['request.form.both'], 'a'],
    // One of the forms gone, or two, of which another takes each value, but the value of both.
    ['answer', { oneOf: [SHORT, TEXT] }, { oneOf: [TEXT] }, ['answer.form.both', 'words'], 'a'],
    ['request', { oneOf: [SHORT, TEXT] }, { oneOf: [TEXT] }, ['words']],
    // One of the forms gone where any value is taken after it, but the value of two.
    ['answer', { oneOf: [SHORT, LONG] }, { anyOf: [SHORT, {}] }, ['answer.form.both', 'answer.type.more', 'words'], 'a'],
    // A schema that names no type takes what is no object, whatever it says of members; one that names one no longer does.
    ['request', { anyOf: [holding(1), holding(2)] }, { oneOf: [holding(1), holding(2)] }, ['request.form.both', 'words'], 'x'],
    ['request', holding(1), { type: 'object', ...holding(1) }, ['schema.keyword'], 'x'],
    // What nothing but its own type, its values or a constant tells apart is of one form, whatever the word.
    ['request', { anyOf: [{ enum: ['a', 'b'], minLength: 1 }, { enum: ['c'], maxLength: 3 }] }, { oneOf: [{ enum: ['a', 'b'], minLength: 1 }, { enum: ['c'], maxLength: 3 }] }, ['words']],
    ['request', { type: 'null' }, { const: null }, []],
    // What is asked of a value of any type, and of one of several schemas together.
    ['request', { maxLength: 3 }, { maxLength: 2 }, ['request.bound.narrower'], 'abc'],
    ['request', { allOf: [TEXT, { maxLength: 3 }] }, { allOf: [TEXT, { maxLength: 2 }] }, ['request.bound.narrower'], 'abc'],
    // Two forms that two unions of a schema both hold, and that one of them goes on telling apart.
    ['answer', { anyOf: [{ oneOf: [SHORT, TEXT] }, { oneOf: [SHORT, TEXT] }] }, { anyOf: [{ anyOf: [SHORT, TEXT] }, { oneOf: [SHORT, TEXT] }] }, ['answer.form.both'], 'a'],
    // A form that stands twice in one union is no pair of two others; a number beside the integers it holds is one type more.
    ['request', { anyOf: [A, { oneOf: [B, B, B] }] }, { anyOf: [{ oneOf: [A, B] }, { oneOf: [B, B] }] }, ['request.form.both'], { a: 1, b: 1 }],
    ['answer', { type: 'integer', allOf: [{ type: ['integer', 'number'] }] }, { type: 'number', allOf: [{ type: ['integer', 'number'] }] }, ['answer.type.more'], 1.5],
];

test('the least pairs of schemas a change was found unsaid by, and what is no change', () => {
    assert.deepEqual(PAIRS.map(([side, was, is]) => [...new Set(saidOf(side, was, is).map(({ rule }) => rule))].sort()), PAIRS.map(([, , , rules]) => rules));
    for (const [side, was, is, , value] of PAIRS) if (value !== undefined) assert.deepEqual([allows(was, value), allows(is, value)], side === 'request' ? [true, false] : [false, true], JSON.stringify({ was, is, value }));
});
