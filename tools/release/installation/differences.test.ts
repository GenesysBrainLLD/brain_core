// Two answers compared: a member gone, new or other said at its path; an item taken from a list, put into it or changed said once, at its
// place, whatever its place among many; the order of an object's members no difference.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { differences, lineOf } from './differences.ts';

const said = (was: unknown, is: unknown): readonly string[] => differences(was, is).map(lineOf);

test('two answers alike have no difference, whatever the order of their members; a member absent and one undefined are one', () => {
    assert.deepEqual(said({ a: 1, b: { c: [1, { d: null }] } }, { b: { c: [1, { d: null }] }, a: 1 }), []);
    assert.deepEqual(said({ a: 1, b: undefined }, { a: 1 }), []);
    assert.deepEqual(said([], []), []);
});

test('a member gone, one new and one other are each said at their path', () => {
    assert.deepEqual(said({ a: 1, b: { c: 'x', d: 2 } }, { a: 1, b: { c: 'y', e: 3 } }), ['b.c: was "x", is "y"', 'b.d: was 2, is nothing', 'b.e: was nothing, is 3']);
    assert.deepEqual(said({ a: null }, { a: 0 }), ['a: was null, is 0']);
    assert.deepEqual(said('x', { a: 1 }), ['the answer: was "x", is {"a":1}']);
});

test('an item taken from the middle of a list, or put there, is said once and not at every place after it; one changed is said by its member', () => {
    const list = ['a', 'b', 'c', 'd'].map((id) => ({ id, text: `the text of ${id}` }));
    assert.deepEqual(said({ data: list }, { data: list.filter(({ id }) => id !== 'b') }), ['data[1]: was {"id":"b","text":"the text of b"}, is nothing']);
    assert.deepEqual(said({ data: list.filter(({ id }) => id !== 'c') }, { data: list }), ['data[2]: was nothing, is {"id":"c","text":"the text of c"}']);
    assert.deepEqual(said({ data: list }, { data: list.map((item) => (item.id === 'c' ? { ...item, text: 'another' } : item)) }), ['data[2].text: was "the text of c", is "another"']);
    assert.deepEqual(said([1, 1, 2], [1, 2]), ['[1]: was 1, is nothing']);
});

test('an item changed beside one put there, or taken away, is said by its member, and the other as new, or gone: neither is taken for the other', () => {
    const [mail, port, one] = [{ id: 'b', kind: 'mail', forms: [1] }, { id: 'd', kind: 'port', forms: [2] }, { id: 'a', kind: 'mail', forms: [3] }];
    const other = { ...mail, forms: [1, 4] };
    assert.deepEqual(said([mail, port], [one, other, port]), ['[0]: was nothing, is {"id":"a","kind":"mail","forms":[3]}', '[0].forms[1]: was nothing, is 4']);
    assert.deepEqual(said([one, mail, port], [other, port]), ['[0]: was {"id":"a","kind":"mail","forms":[3]}, is nothing', '[1].forms[1]: was nothing, is 4']);
    assert.deepEqual(said([mail], [{ count: 1 }, other]), ['[0]: was nothing, is {"count":1}', '[0].forms[1]: was nothing, is 4'], 'a member one lacks is nothing alike');
    assert.deepEqual(said([port], [one]), ['[0].id: was "d", is "a"', '[0].kind: was "port", is "mail"', '[0].forms[0]: was 2, is 3'], 'with nothing alike, by its place');
});

test('two items that change places are a difference: an answer promises its order', () => {
    assert.equal(differences([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'a' }]).length > 0, true);
});
