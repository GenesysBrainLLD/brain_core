// A version's list of pages (packages/masker-wire/src/index.ts): its one spelling, its bound, its search, and the rule that reads a page's
// members together, which the masker and the core's contract both call (tools/sealed/pageRule.test.ts holds the two readings equal).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PAGE_LIST_RUNS, MAX_PAGE_NUMBER, PAGE_LIST_MAX_CHARACTERS, inPageList, pageListOf, pageListText, pageMembersIssue, parsePageList } from './index.ts';

test('a list reads as its runs in their order, each run its first and last page; another spelling of a set is no list', () => {
    assert.deepEqual(parsePageList('1-3,5-8'), [[1, 3], [5, 8]]);
    assert.deepEqual(parsePageList('7'), [[7, 7]]);
    assert.deepEqual(parsePageList('1,3,5'), [[1, 1], [3, 3], [5, 5]]);
    assert.deepEqual(parsePageList(`1-${MAX_PAGE_NUMBER}`), [[1, MAX_PAGE_NUMBER]]);
    for (const text of ['', '0', '01', '1-1', '3-2', '1-3,4-8', '1-3,3-8', '5,1', '1,,2', ',1', '1,', '1-', '-1', '1--3', '1 ,2', ' 1', '1\n', '+1', '1.0', '1e3',
        `1-${MAX_PAGE_NUMBER + 1}`, '12345678901', '１', 'one']) {
        assert.equal(parsePageList(text), null, JSON.stringify(text));
    }
    for (const value of [undefined, null, 3, ['1'], { 1: 1 }]) assert.equal(parsePageList(value), null, JSON.stringify(value));
});

test('the list is bounded: MAX_PAGE_LIST_RUNS runs read, one more refused; a text past the longest list is refused on its length, never split', () => {
    const runs = (n: number) => Array.from({ length: n }, (_, i) => String(2 * i + 1)).join(',');
    assert.equal(parsePageList(runs(MAX_PAGE_LIST_RUNS))?.length, MAX_PAGE_LIST_RUNS);
    assert.equal(parsePageList(runs(MAX_PAGE_LIST_RUNS + 1)), null);
    // The longest list there is, at its bound to the character, is read.
    const longest = Array.from({ length: MAX_PAGE_LIST_RUNS }, (_, i) => `${1_000_000_000 + 4 * i}-${1_000_000_001 + 4 * i}`).join(',');
    assert.equal(longest.length, PAGE_LIST_MAX_CHARACTERS);
    assert.equal(parsePageList(longest)?.length, MAX_PAGE_LIST_RUNS);
    // One character past it is refused whatever it holds: the split is never reached (String.prototype.split, watched).
    const split = String.prototype.split;
    let splits = 0;
    String.prototype.split = function (this: string, ...args: Parameters<typeof split>) { splits += 1; return split.apply(this, args); } as typeof split;
    try {
        assert.equal(parsePageList(`${longest},`), null);
        assert.equal(splits, 0);
        parsePageList('1-3');
        assert.equal(splits, 1, 'the control: a list within the bound is split');
    } finally {
        String.prototype.split = split;
    }
});

test('a page is in a list exactly when one run holds it: the search agrees with a reading of every run, over lists of every shape', () => {
    let seed = 0x5eed;
    const random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
    for (let round = 0; round < 500; round++) {
        const pages: number[] = [];
        for (let page = 1; page <= 60; page++) if (random() % 3 !== 0) pages.push(page);
        if (pages.length === 0) continue;
        const text = pageListOf(pages)!;
        const list = parsePageList(text)!;
        assert.notEqual(list, null, text);
        for (let page = 0; page <= 62; page++) assert.equal(inPageList(list, page), pages.includes(page), `${text} ${page}`);
        // The spelling is the list's one: written again from what it read, the same text, from its pages or its runs.
        assert.equal(pageListOf(list.flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, i) => first + i))), text);
        assert.equal(pageListText(list), text);
    }
});

test('the list of pages is written in its one spelling, and none past the bound', () => {
    assert.equal(pageListOf([1, 2, 3, 5, 6, 7, 8]), '1-3,5-8');
    assert.equal(pageListOf([1, 3]), '1,3');
    assert.equal(pageListOf([4]), '4');
    assert.equal(pageListOf([]), null);
    assert.equal(pageListOf(Array.from({ length: MAX_PAGE_LIST_RUNS }, (_, i) => 2 * i + 1))?.split(',').length, MAX_PAGE_LIST_RUNS);
    assert.equal(pageListOf(Array.from({ length: MAX_PAGE_LIST_RUNS + 1 }, (_, i) => 2 * i + 1)), null);
});

test('a page\'s members together: a page whole, its type, its version\'s list and id beside it; half a page, a list without its id or the page, refused', () => {
    const page = { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '4' };
    const version = 'b'.repeat(32);
    for (const members of [{}, page, { ...page, docType: 'pdf' }, { ...page, pages: '1-3,4', version }, { ...page, pages: '4', version }, { ...page, pageNumber: 4, pages: '1-8', version }]) {
        assert.equal(pageMembersIssue(members), null, JSON.stringify(members));
    }
    const issues: ReadonlyArray<readonly [Record<string, unknown>, string]> = [
        [{ sourceDoc: page.sourceDoc }, 'sourceDoc'], [{ pageNumber: '4' }, 'sourceDoc'], [{ docType: 'pdf' }, 'sourceDoc'],
        [{ pages: '1-3', version }, 'sourceDoc'], [{ sourceDoc: page.sourceDoc, pages: '1-3', version }, 'sourceDoc'],
        [{ ...page, pages: '1-8' }, 'pages'], [{ ...page, version }, 'pages'], [{ ...page, pages: '1-3', version }, 'pages'], [{ ...page, pages: '5-8', version }, 'pages'],
    ];
    for (const [members, member] of issues) assert.equal(pageMembersIssue(members)?.member, member, JSON.stringify(members));
});
