// The pages the final proof sends of a document (pages.ts, pagesOf): each page of its corpus as it is where the client takes it, and one past
// the client's bound cut at its last line's end before the bound, so that no page is refused whole and none is cut inside a line.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagesOf } from './pages.ts';

// @lesson -- red with a long page sent whole, or cut at the bound wherever it falls (pages.ts, pagesOf): a document the client refuses whole,
// or a name or an amount split across two pages, which neither page holds as written.
test('@lesson a page past the client\'s bound is cut at its last line\'s end before the bound, the rest a page of its own; a page within the bound is sent as it is', () => {
    const line = `TEST ${'a'.repeat(994)}.`;
    const long = Array.from({ length: 25 }, () => line).join('\n');
    const pages = pagesOf(['TEST short page', long]);
    assert.equal(pages[0], 'TEST short page');
    assert.ok(pages.slice(1).every((page) => page.length <= 20_000), JSON.stringify(pages.map((p) => p.length)));
    assert.deepEqual(pages.slice(1).map((page) => page.split('\n').length), [19, 6], 'the nineteen whole lines the bound holds, then the other six');
    assert.equal(pages.slice(1).join('\n'), long, 'nothing lost or added at the cut');
    assert.deepEqual(pagesOf(['x'.repeat(20_001)]).map((page) => page.length), [20_000, 1], 'a page of no line\'s end cut at the bound');
});
