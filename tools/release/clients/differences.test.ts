// What two values are said to differ in: each place by itself, and no place left out.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { differences } from './differences.ts';

const says = (value: unknown, expected: unknown, lines: readonly string[]): void => assert.deepEqual(differences(value, expected).map(({ at, what }) => (at === '' ? what : `${at}: ${what}`)), lines);

test('each member that is more, less or another is told by itself, with its place', () => {
    says({ a: 1, b: { c: 'x', more: { d: [1] } } }, { a: 2, b: { c: 'x', less: null } }, ['a: 2 -> 1', 'b: - less: null', 'b: + more: { d: [ 1 ] }']);
    says({ a: undefined }, {}, ['+ a: undefined']);
    says({ a: { b: [{ c: 1 }] } }, { a: { b: [{ c: 2 }] } }, ['a.b[0]: c: 2 -> 1']);
    says({ a: 1 }, { a: 1 }, []);
    for (const [value, expected, line] of [[1, '1', '\'1\' -> 1'], [null, undefined, 'undefined -> null'], [[], {}, '{} -> []'], [{ a: 1 }, null, 'null -> { a: 1 }'], [new Map([[1, 2]]), new Map(), 'Map(0) {} -> Map(1) { 1 => 2 }']] as const) says(value, expected, [line]);
});

test('lists are set side by side as they differ least: what is put in or taken out is told once', () => {
    says([1, 2, 3, 4], [1, 3, 4], ['+ 2']);
    says([1, 4], [1, 2, 3, 4], ['- 2', '- 3']);
    says([], ['a'], ['- \'a\'']);
    const tools = (...names: readonly string[]) => names.map((name) => ({ name, takes: { query: `of ${name}`, limit: 1, more: false } }));
    const without = (list: ReturnType<typeof tools>) => list.map(({ name, takes: { query, limit } }) => ({ name, takes: { query, limit } }));
    // One more in the middle, and a change in each other: each is told where it is, the new one whole.
    says(without(tools('a', 'new', 'b', 'c')), tools('a', 'b', 'c'), ['[0].takes: - more: false', '+ { name: \'new\', takes: { query: \'of new\', limit: 1 } }', '[1].takes: - more: false', '[2].takes: - more: false']);
    says(without(tools('a', 'c')), tools('a', 'b', 'c'), ['[0].takes: - more: false', '- { name: \'b\', takes: { query: \'of b\', limit: 1, more: false } }', '[2].takes: - more: false']);
    // Lists too long to be tried so are set side by side by their places, and nothing of them is left out.
    const long = Array.from({ length: 300 }, (_, i) => i);
    assert.equal(differences(long.map((i) => i + 1_000), long.slice(1)).length, 300);
});

test('of two long texts of one line the words between their like ends are told, and short ones whole', () => {
    const long = (...words: readonly string[]): string => ['every operation of the core', ...words, 'and of the edge, with what each of them asks of whoever calls it, and answers'].join(' ');
    says(long('built or planned'), long('built'), ['\'… …\' -> \'… or planned …\'']);
    says({ a: long('one', 'two', 'three') }, { a: long('1', 'two', '3') }, ['a: \'… 1 two 3 …\' -> \'… one two three …\'']);
    says(`new ${long()}`, long(), ['\'…\' -> \'new …\'']);
    says(`${long()} more`, long(), ['\'…\' -> \'… more\'']);
    says('one more word', 'one word', ['\'one word\' -> \'one more word\'']);
});

test('texts are read by their lines, and those that write JSON as what they write', () => {
    says('one\ntwo\nfour\n', 'one\nthree\nfour\nfive\n', ['[1]: \'three\' -> \'two\'', '- \'five\'']);
    says('one', 'two', ['\'two\' -> \'one\'']);
    says('{"a":1,"b":[1]}\n', '{\n  "a": 1,\n  "b": [1, 2]\n}\n', ['b: - 2']);
    says('{"a":1}', '{ "a": 1 }', ['\'{ "a": 1 }\' -> \'{"a":1}\'']);
    says('{"a":1', '{"a":1}', ['\'{"a":1}\' -> \'{"a":1\'']);
    says('1', '2', ['\'2\' -> \'1\'']);
});
