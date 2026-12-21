import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROFILE, FLOOR, NESTED_BY_NATURE, profileOf, TAG_TYPE, type Category, type Profile, type Reading } from './categories.ts';
import { WINDOW_PLAN } from './ner/model.ts';
import type { NerPort, NerSpan } from './ner/port.ts';
import { nerDouble } from './ner/testing/nerDouble.ts';
import { detectWindowed } from './ner/windows.ts';
import { mask, type MaskDeps } from './pipeline/mask.ts';
import { SealedMap, SealedSet, sealedDeep } from './sealed.ts';
import { TEST_KEYS } from './tags/testing/testKeys.ts';

// What a masking decision reads, sealed. Every export of the decision's modules is walked by tools/boundaries/policyObjects.test.ts; here,
// the sealed collections themselves and three changes a caller could try, through mask().

/** A port that reads the surfaces given, each as its category, in every text the windows give it. */
function port(given: ReadonlyArray<{ readonly surface: string; readonly category: Reading }>): NerPort {
    const base = nerDouble();
    return {
        identity: base.identity, maxChars: base.maxChars,
        detect: async (texts) => texts.map((t) => given.flatMap((g): NerSpan[] => {
            const out: NerSpan[] = [];
            for (let at = t.indexOf(g.surface); at >= 0; at = t.indexOf(g.surface, at + 1)) out.push({ start: at, end: at + g.surface.length, type: TAG_TYPE[g.category], category: g.category, score: 0.9 });
            return out;
        })),
    };
}
const deps = (ner: NerPort, profile?: Profile): MaskDeps => ({
    keys: TEST_KEYS, ner, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
    findNames: (p, text, s) => detectWindowed(p, text, WINDOW_PLAN, s), ...(profile === undefined ? {} : { profile }),
});

test('@lesson a sealed set or map reads as a Set or a Map and refuses every change: no Set or Map method takes it, its prototype and class are frozen', () => {
    const set = new SealedSet(['card', 'iban']);
    const map = new SealedMap([['person', 0.2]] as const);
    assert.deepEqual([...set], ['card', 'iban']);
    assert.equal(set.has('iban') && set.size === 2 && map.get('person') === 0.2 && map.has('person') && map.size === 1, true);
    assert.deepEqual([...map.keys()], ['person']);
    for (const change of [() => Set.prototype.add.call(set, 'passport'), () => Set.prototype.delete.call(set, 'card'), () => Set.prototype.clear.call(set),
        () => Map.prototype.set.call(map, 'person', 0), () => Map.prototype.delete.call(map, 'person'), () => Map.prototype.clear.call(map),
        () => { (Object.getPrototypeOf(set) as Record<string, unknown>).has = () => false; }, () => Object.defineProperty(Object.getPrototypeOf(map), 'get', { value: () => 0 }),
        () => Object.setPrototypeOf(set, {}), () => { (SealedSet as unknown as Record<string, unknown>).prototype = {}; }]) {
        assert.throws(change, TypeError);
    }
    assert.deepEqual([[...set], [...map]], [['card', 'iban'], [['person', 0.2]]]);
    // A value sealed whole, every level of it; a Set or a Map inside one is refused: it would stay changeable.
    const labels = sealedDeep({ labels: [['person name', 'person', 0.2]], limits: { maxTexts: 8 } });
    assert.throws(() => { (labels.labels[0] as unknown as string[]).push('x'); }, TypeError);
    assert.throws(() => { (labels.limits as { maxTexts: number }).maxTexts = 1; }, TypeError);
    assert.throws(() => sealedDeep({ floor: new Set(['card']) }), TypeError);
});

// Three changes a caller could try, on invented texts: each tried, refused, and what it would have changed read through mask(). Each
// restores what it changed, should a change get through.
const signal = () => new AbortController().signal;
const refused = (f: () => unknown): boolean => {
    try {
        f();
        return false;
    } catch (error) {
        return error instanceof TypeError;
    }
};

test('@lesson the floor is no Set a caller changes -- Set.prototype.delete.call(FLOOR, "passport") is refused, a profile still refuses the passport, and it is masked', async () => {
    let deleted = false;
    try {
        const wasRefused = refused(() => { deleted = Set.prototype.delete.call(FLOOR, 'passport'); });
        const text = 'Elena Hartwick submitted passport Z7826149.';
        const given = [{ surface: 'Elena Hartwick', category: 'person' }, { surface: 'Z7826149', category: 'passport' }] as const;
        // The profile that switches the passport off, made after the change; and one made by hand.
        let made: Profile | undefined;
        try {
            made = profileOf(['passport']);
        } catch (error) {
            assert.ok(error instanceof RangeError);
        }
        for (const profile of [made ?? profileOf(['person']), { version: 0, off: new Set<Category>(['passport', 'person']) }]) {
            const result = await mask(text, deps(port(given), profile), signal());
            assert.ok(!result.masked.includes('Z7826149'), `the passport masked: ${result.masked}`);
        }
        assert.equal(made, undefined, 'profileOf refuses the passport');
        assert.ok(wasRefused, 'Set.prototype.delete.call on the floor is refused');
    } finally {
        if (deleted) Set.prototype.add.call(FLOOR, 'passport');
    }
});

test('@lesson what a container decides for is no Set a caller changes -- a person added to an organization\'s set is refused, and the person stays masked inside it', async () => {
    let added = false;
    try {
        const wasRefused = refused(() => { Set.prototype.add.call(NESTED_BY_NATURE.organization, 'person'); added = true; });
        const text = 'Elena Hartwick Research Ltd received the file.';
        const given = [{ surface: 'Elena Hartwick Research Ltd', category: 'organization' }, { surface: 'Elena Hartwick', category: 'person' }] as const;
        const result = await mask(text, deps(port(given), profileOf(['organization'])), signal());
        assert.ok(!result.masked.includes('Elena Hartwick'), `the person masked inside the switched-off organization: ${result.masked}`);
        assert.ok(wasRefused, 'Set.prototype.add.call on a container\'s set is refused');
    } finally {
        if (added) Set.prototype.delete.call(NESTED_BY_NATURE.organization, 'person');
    }
});

test('@lesson the default profile\'s prototype is no caller\'s -- a method replaced on it is refused, and the default masks the person', async () => {
    const prototype = Object.getPrototypeOf(DEFAULT_PROFILE.off) as Record<string, unknown>;
    const original = Object.getOwnPropertyDescriptor(prototype, 'has');
    let replaced = false;
    try {
        const wasRefused = refused(() => { prototype.has = (category: string) => category === 'person'; replaced = true; });
        const text = 'Elena Hartwick submitted passport Z7826149.';
        const given = [{ surface: 'Elena Hartwick', category: 'person' }, { surface: 'Z7826149', category: 'passport' }] as const;
        const result = await mask(text, deps(port(given)), signal());
        assert.ok(!result.masked.includes('Elena Hartwick') && !result.masked.includes('Z7826149'), `the person masked under the default: ${result.masked}`);
        assert.ok(wasRefused, 'a method replaced on the prototype is refused');
    } finally {
        if (replaced && original !== undefined) Object.defineProperty(prototype, 'has', original);
    }
});

test('@lesson sealedDeep freezes every level, an object that is frozen already and what it holds too, and refuses a Set inside one', () => {
    // Red with the sealing stopping at an object already frozen: what that object holds stays changeable -- latent, no export of the masker
    // so made, the policy's walk the only guard.
    const top = sealedDeep(Object.freeze({ inner: [1, 2] }));
    assert.ok(Object.isFrozen(top.inner));
    assert.throws(() => (top.inner as number[]).push(3), TypeError);
    const nested = sealedDeep({ middle: Object.freeze({ inner: [1, 2] }) });
    assert.ok(Object.isFrozen(nested.middle.inner));
    assert.throws(() => sealedDeep(Object.freeze({ held: new Set([1]) })), TypeError);
    // A cycle is sealed once.
    const a: { self?: unknown; list: number[] } = { list: [1] };
    a.self = a;
    assert.ok(Object.isFrozen(sealedDeep(a).list));
});
