// The measure composes the product's masking as the masker's call does (measure.ts): a document's session's cache it is given answers the
// second reading's texts the document's pages read before, each page masked as without it, and the stamp carries the registry's generation
// it is given. Every name here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profileOf } from '../../services/masker/src/categories.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { SecondaryCache } from '../../services/masker/src/pipeline/secondaryCache.ts';
import { contentTokens, MAX_MODEL_TOKENS } from '../../services/masker/src/ner/tokens.ts';
import { MAX_CONTENT_UNITS, MAX_ENTITY_ANCHORS, MAX_MENTION_LOOKUP_PAIRS, MAX_URL_WRITINGS } from '../../packages/masker-wire/src/index.ts';
import { measure, routeRefusal } from './measure.ts';

const PAGES = ['Torvane Ashby Holdings opened the depot.', 'The depot of Torvane Ashby Holdings closed.'];
const NAMES = [{ surface: 'Torvane Ashby Holdings', category: 'organization' as const }];

test('@lesson a session\'s cache given to the measure answers what the document read before, every page masked as without it; the stamp carries the registry\'s generation', async () => {
    const profile = profileOf(['organization']);
    const plain = nerDouble({ names: NAMES });
    const cached = nerDouble({ names: NAMES });
    const cache = new SecondaryCache();
    for (const [i, page] of PAGES.entries()) {
        const without = await measure(page, plain, { id: `page/${i}`, profile });
        const withCache = await measure(page, cached, { id: `page/${i}`, profile, secondary: cache, registryGeneration: 5 });
        assert.equal(withCache.result?.masked, without.result?.masked);
        assert.deepEqual(withCache.spans, without.spans);
        assert.equal(withCache.result?.maskedBy.registryGeneration, 5);
        assert.equal(without.result?.maskedBy.registryGeneration, null);
    }
    const sent = (calls: ReadonlyArray<{ readonly texts: readonly string[] }>) => calls.flatMap((c) => c.texts).filter((t) => t === NAMES[0]!.surface).length;
    assert.deepEqual([sent(plain.calls), sent(cached.calls)], [2, 1], 'the second page\'s organization answered by the cache');
});

// @lesson -- red with the model's readings of a page taken from anything but the product's one reading of the page (measure.ts): a page
// read in parts recording the last part's alone, or at the part's offsets.
test('@lesson the model\'s readings of a page past its tokens are the windows\' over the whole page, at the clear text\'s offsets, an escaped literal before them', async () => {
    const literal = String.fromCharCode(0x27e6);
    const page = `${literal} Report by Wendeline Corrbrook.\n${'~'.repeat(9_000)}\nSigned by Gesine Fallerstedt.`;
    assert.ok(page.length <= MAX_CONTENT_UNITS && contentTokens(page) > MAX_MODEL_TOKENS, 'the case: past the tokens');
    const m = await measure(page, nerDouble({ names: [{ surface: 'Wendeline Corrbrook', category: 'person' }, { surface: 'Gesine Fallerstedt', category: 'person' }] }), { id: 'long' });
    assert.deepEqual(m.model.map((s) => page.slice(s.start, s.end)), ['Wendeline Corrbrook', 'Gesine Fallerstedt']);
});

// @lesson -- red with the measure's refusal of a write past a row's lists read otherwise than the route reads it (measure.ts,
// routeRefusal): a page of 513 URL writings, which the route refuses, measured as masked.
test('@lesson the measure refuses a masking past a row\'s lists by the route\'s own bound: its anchors, its lookup pairs, its URL writings', () => {
    const of = (anchors: number, pairs: number, writings: number) => routeRefusal({
        anchors: Array.from({ length: anchors }, (_, i) => `a${i}`), mentionLookup: Array.from({ length: pairs }, () => ({})) as never,
        urlWritings: Array.from({ length: writings }, () => ({})) as never,
    });
    assert.deepEqual([of(MAX_ENTITY_ANCHORS, MAX_MENTION_LOOKUP_PAIRS, MAX_URL_WRITINGS), of(MAX_ENTITY_ANCHORS + 1, 0, 0), of(0, MAX_MENTION_LOOKUP_PAIRS + 1, 0),
        of(0, 0, MAX_URL_WRITINGS + 1)], [null, 'too_many_identities', 'too_many_identities', 'too_many_identities']);
});
