// The second reading through a document's session's cache, in mask(): with the cache every page is masked exactly as without it, under two
// profiles that switch a container off, the model asked fewer texts; the cache holds what the model read, never a decision -- a page whose
// registry knows the person inside a switched-off organization's name masks her, with the cache as without, where an earlier page released
// her; under the default no container is off, the second reading never starts, and the cache is asked for the names' runs alone; the stamp
// carries the registry's generation the call names, and null where it names none. Every name here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profileOf, TAG_TYPE, type Category, type Profile, type Reading } from '../categories.ts';
import type { NameType } from '../entities.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { identify } from '../tags/identity.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { mask, type MaskDeps, type MaskResult } from './mask.ts';
import { SecondaryCache } from './secondaryCache.ts';

type Given = { readonly surface: string; readonly category: Reading };

/**
 * A model that reads a container's text alone as `alone` says, and any other text -- a page's window -- as `given` says, at every occurrence;
 * every text it is sent, counted.
 */
function model(given: readonly Given[], alone: Readonly<Record<string, readonly Given[]>>): NerPort & { readonly sent: string[] } {
    const base = nerDouble();
    const sent: string[] = [];
    const read = (text: string, list: readonly Given[]): NerSpan[] => list.flatMap((g) => {
        const out: NerSpan[] = [];
        for (let at = text.indexOf(g.surface); at >= 0; at = text.indexOf(g.surface, at + 1)) {
            out.push({ start: at, end: at + g.surface.length, type: TAG_TYPE[g.category], category: g.category, score: 0.9 });
        }
        return out;
    }).sort((a, b) => a.start - b.start || a.end - b.end);
    return {
        sent, identity: base.identity, maxChars: base.maxChars,
        detect: async (texts) => {
            sent.push(...texts);
            return texts.map((t) => read(t, alone[t] ?? given));
        },
    };
}

const signal = () => new AbortController().signal;
function deps(ner: NerPort, profile: Profile | undefined, secondary?: SecondaryCache, knownTypes?: ReadonlyMap<string, NameType>, registryGeneration?: number): MaskDeps {
    return {
        keys: TEST_KEYS, ner, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(9),
        findNames: (p, text, s) => detectWindowed(p, text, WINDOW_PLAN, s),
        ...(profile === undefined ? {} : { profile }), ...(secondary === undefined ? {} : { secondary }),
        ...(knownTypes === undefined ? {} : { knownTypes }), ...(registryGeneration === undefined ? {} : { registryGeneration }),
    };
}
const off = (...c: Category[]) => profileOf(c);
/** What a page's masking gives, but how many texts its second reading sent the model: the one thing a cache changes. */
const asMasked = (r: MaskResult) => ({ ...r, counts: { ...r.counts, secondSent: 0 } });

const ORG = 'Velt Quenmere Holdings';
const TRUST = 'Ashby Trust';
const GIVEN: readonly Given[] = [{ surface: ORG, category: 'organization' }, { surface: TRUST, category: 'organization' }];
const ALONE = { [ORG]: [{ surface: 'Velt Quenmere', category: 'person' }], [TRUST]: [] } as const;
const PAGES = [
    `The board of ${ORG} met on Monday. ${ORG} paid the invoice.`,
    `${ORG} wrote to ${TRUST} about the lease.`,
    `${TRUST} and ${ORG} agreed the terms; ${TRUST} signed first.`,
];

test('@lesson with the cache every page is masked exactly as without it, under two profiles that switch a container off; the model is asked fewer texts', async () => {
    for (const profile of [off('organization'), off('organization', 'person')]) {
        const plain = model(GIVEN, ALONE);
        const cached = model(GIVEN, ALONE);
        const cache = new SecondaryCache();
        for (const page of PAGES) {
            const without = await mask(page, deps(plain, profile), signal());
            const withCache = await mask(page, deps(cached, profile, cache), signal());
            assert.deepEqual(asMasked(withCache), asMasked(without), page);
            assert.equal(without.counts.secondSent, without.counts.secondTexts);
        }
        const second = (sent: readonly string[]) => sent.filter((t) => t === ORG || t === TRUST).length;
        assert.equal(second(plain.sent), 5, 'without: every page\'s containers');
        assert.equal(second(cached.sent), 2, 'with: each text once');
        assert.deepEqual(plain.sent.filter((t) => t !== ORG && t !== TRUST), cached.sent.filter((t) => t !== ORG && t !== TRUST), 'the windows the same');
    }
});

test('@lesson the cache holds what the model read, never a decision: a page whose registry knows the person inside the released organization masks her, with the cache as without', async () => {
    const profile = off('organization', 'person');
    const known = new Map<string, NameType>([[identify(TEST_KEYS, 'PERSON', 'velt quenmere').id, 'PERSON']]);
    const cache = new SecondaryCache();
    const first = await mask(PAGES[0] as string, deps(model(GIVEN, ALONE), profile, cache), signal());
    assert.ok(first.masked.includes('Velt Quenmere Holdings'), `released on the first page: ${first.masked}`);
    const withCache = await mask(PAGES[1] as string, deps(model(GIVEN, ALONE), profile, cache, known), signal());
    const without = await mask(PAGES[1] as string, deps(model(GIVEN, ALONE), profile, undefined, known), signal());
    assert.ok(!without.masked.includes('Quenmere'), `the permission: known to the registry, masked: ${without.masked}`);
    assert.deepEqual(asMasked(withCache), asMasked(without));
    assert.equal(withCache.counts.secondSent, 1, 'the organization answered by the cache, the trust asked');
});

test('under the default no container is off: the second reading never starts, and the cache is asked for the names\' runs alone', async () => {
    const cache = new SecondaryCache();
    let runs = 0;
    for (const page of PAGES) {
        const result = await mask(page, deps(model(GIVEN, ALONE), undefined, cache), signal());
        assert.deepEqual([result.counts.secondTexts, result.counts.secondSent], [0, 0]);
        runs += result.counts.aloneTexts;
    }
    assert.ok(runs > 0, 'the pages\' runs read');
    assert.deepEqual(cache.counts(), { asked: runs, sent: runs, answered: 0, evicted: 0, dropped: 0 });
});

test('@lesson the stamp carries the registry\'s generation the masking read, null where none is named', async () => {
    const named = await mask(PAGES[0] as string, deps(model(GIVEN, ALONE), undefined, undefined, undefined, 41), signal());
    assert.equal(named.maskedBy.registryGeneration, 41);
    const none = await mask(PAGES[0] as string, deps(model(GIVEN, ALONE), undefined), signal());
    assert.equal(none.maskedBy.registryGeneration, null);
    assert.deepEqual({ ...named.maskedBy, registryGeneration: null }, none.maskedBy, 'and nothing else of the stamp moves');
});

test('@lesson the cache is asked what the model reads -- a container\'s view, its digits of another script in ASCII --, so a page is masked through it as without it', async () => {
    // The organization's name holds an Arabic-Indic digit, which the model's view writes "7": alone, the view holds a person.
    const page = `The lease went to Kestrel Vahn ${String.fromCodePoint(0x0667)} Partners on Monday.`;
    const given = [{ surface: 'Kestrel Vahn 7 Partners', category: 'organization' }] as const;
    const alone = { 'Kestrel Vahn 7 Partners': [{ surface: 'Kestrel Vahn', category: 'person' }] } as const;
    const without = await mask(page, deps(model(given, alone), profileOf(['organization'])), signal());
    const through = await mask(page, deps(model(given, alone), profileOf(['organization']), new SecondaryCache()), signal());
    assert.match(without.masked, /\[PERSON_[0-9a-f]{16}\]/u, 'the person inside, read in the view');
    assert.equal(through.masked, without.masked);
});
