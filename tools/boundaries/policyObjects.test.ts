import { test } from 'node:test';
import assert from 'node:assert/strict';
import { builtinModules } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CATEGORIES, profileOf, TAG_TYPE, type Category, type Profile, type Reading } from '../../services/masker/src/categories.ts';
import { WINDOW_PLAN } from '../../services/masker/src/ner/model.ts';
import type { NerPort, NerSpan } from '../../services/masker/src/ner/port.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { detectWindowed } from '../../services/masker/src/ner/windows.ts';
import { mask, type MaskDeps } from '../../services/masker/src/pipeline/mask.ts';
import { TEST_KEYS } from '../../services/masker/src/tags/testing/testKeys.ts';
import { reach, treeCruise } from './maskerClosure.ts';

// @lesson No caller in the masker's process can change what a masking decision reads: the floor, what a container decides for, the default
// profile's set and its prototype, the model's labels and thresholds, the IBAN registry's lengths, the precedence's table, the tag schema's
// types. The modules are those the decision runs -- mask(), the product's deps, the production NER port --, found by their imports as gate
// 2's cruise finds them; every object one exports is walked up to the language's own objects (services/masker/src/sealed.ts), a class's
// prototype and statics with it, a plain function not, as an importer cannot rebind an export. Here: the walk imports each module it finds.

const REPO = join(import.meta.dirname, '..', '..');
const ENTRIES = ['services/masker/src/pipeline/mask.ts', 'services/masker/src/pipeline/product.ts', 'services/masker/src/ner/adapter.ts'];

/** The modules a masking decision runs: the entries and every module they import for a value, by the gate's cruise, type-only imports aside. */
async function decisionModules(): Promise<string[]> {
    const result = await treeCruise(REPO);
    const reached = reach(result, ENTRIES, (_, d) => !d.coreModule && !d.couldNotResolve && !(d.dependencyTypes as readonly string[]).includes('type-only')
        && !/(^|\/)node_modules\//.test(d.resolved));
    return [...reached.keys()].sort();
}

/** A class, not a plain function: its prototype property is not writable. A method or an arrow has none, a function declaration a writable one. */
const isClass = (value: unknown): boolean => typeof value === 'function' && Object.getOwnPropertyDescriptor(value, 'prototype')?.writable === false;

/** The language's and the runtime's own objects: every global and its prototype, Node's own modules' exports and theirs, the iterators'. */
async function intrinsics(): Promise<Set<unknown>> {
    const out = new Set<unknown>();
    const add = (value: unknown) => {
        if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return;
        out.add(value);
        const prototype = Object.getOwnPropertyDescriptor(value, 'prototype')?.value as unknown;
        // Function.prototype is itself a function: a prototype is an intrinsic whatever its type.
        if (prototype !== null && prototype !== undefined && (typeof prototype === 'object' || typeof prototype === 'function')) out.add(prototype);
    };
    for (const name of Object.getOwnPropertyNames(globalThis)) add(Object.getOwnPropertyDescriptor(globalThis, name)?.value);
    for (const name of builtinModules) {
        if (name.startsWith('_')) continue;
        let namespace: Record<string, unknown>;
        try {
            namespace = await import(`node:${name}`) as Record<string, unknown>;
        } catch {
            continue;
        }
        for (const value of Object.values(namespace)) add(value);
    }
    for (const it of [[][Symbol.iterator](), new Set().values(), new Map().entries(), ''[Symbol.iterator](), 'a'.matchAll(/a/g)]) {
        out.add(Object.getPrototypeOf(it));
        out.add(Object.getPrototypeOf(Object.getPrototypeOf(it)));
    }
    for (const made of [Uint8Array, function* made() {}, async () => {}]) out.add(Object.getPrototypeOf(made));
    out.add(Object.getPrototypeOf(Uint8Array.prototype));
    return out;
}

/**
 * Every object the roots reach through what they hold and their prototypes, short of an intrinsic, each by the first path that reaches it;
 * a plain function is a leaf.
 */
function reachable(roots: ReadonlyArray<readonly [unknown, string]>, intrinsic: ReadonlySet<unknown>): Map<object, string> {
    const out = new Map<object, string>();
    const stack = [...roots].reverse();
    while (stack.length > 0) {
        const [value, path] = stack.pop()!;
        if (value === null || (typeof value !== 'object' && typeof value !== 'function')) continue;
        if (intrinsic.has(value) || out.has(value)) continue;
        if (typeof value === 'function' && !isClass(value)) continue;
        out.set(value, path);
        const next: Array<readonly [unknown, string]> = [];
        for (const key of Reflect.ownKeys(value)) {
            const descriptor = Object.getOwnPropertyDescriptor(value, key);
            if (descriptor !== undefined && 'value' in descriptor) next.push([descriptor.value, `${path}.${String(key)}`]);
        }
        next.push([Object.getPrototypeOf(value), `${path} (its prototype)`]);
        stack.push(...next.reverse());
    }
    return out;
}

/** What a caller could see change of an object: its prototype, every own property's descriptor, and a collection's members. */
function snapshot(o: object): unknown {
    const properties = Reflect.ownKeys(o).map((key) => {
        const d = Object.getOwnPropertyDescriptor(o, key)!;
        return [String(key), d.value, d.get, d.set, d.writable, d.enumerable, d.configurable];
    });
    const members = o instanceof Set ? [...Set.prototype.values.call(o)] : o instanceof Map ? [...Map.prototype.entries.call(o)]
        : Symbol.iterator in o && typeof o !== 'function' && !Array.isArray(o) ? membersOf(o) : undefined;
    return { prototype: Object.getPrototypeOf(o), extensible: Object.isExtensible(o), properties, members };
}
function membersOf(o: object): unknown {
    try {
        return [...(o as Iterable<unknown>)];
    } catch {
        return 'not iterable';
    }
}
const same = (a: unknown, b: unknown): boolean => {
    try {
        assert.deepStrictEqual(a, b);
        return true;
    } catch {
        return false;
    }
};

function probe(): boolean {
    return true;
}

/**
 * Every way tried to change an object: a Set's, a Map's and an Array's own methods called on it, its own properties and its prototype's
 * written, defined and deleted, a property added to each, and its prototype set. Returns the paths of what changed; an attempt that throws
 * changed nothing.
 */
function tryToChange(o: object, intrinsic: ReadonlySet<unknown>, path = 'it'): string[] {
    const before = [...reachable([[o, path]], intrinsic)].map(([x, at]) => [x, at, snapshot(x)] as const);
    const attempt = (f: () => unknown) => {
        try {
            f();
        } catch {
            // Refused: nothing changed.
        }
    };
    const members = Symbol.iterator in o && typeof o !== 'function' ? membersOf(o) : [];
    const member = Array.isArray(members) ? members[0] : undefined;
    for (const method of ['add', 'delete', 'clear'] as const) attempt(() => (Set.prototype[method] as (...a: unknown[]) => unknown).call(o, method === 'delete' ? member : 'person'));
    for (const method of ['set', 'delete', 'clear'] as const) {
        attempt(() => (Map.prototype[method] as (...a: unknown[]) => unknown).call(o, Array.isArray(member) ? member[0] : 'person', 0));
    }
    for (const method of ['push', 'pop', 'shift', 'unshift', 'splice', 'fill', 'reverse', 'sort', 'copyWithin'] as const) {
        attempt(() => (Array.prototype[method] as (...a: unknown[]) => unknown).call(o, 0, 1));
    }
    const targets = [o, Object.getPrototypeOf(o)].filter((x): x is object => x !== null && !intrinsic.has(x));
    for (const target of targets) {
        for (const key of Reflect.ownKeys(target)) {
            attempt(() => { (target as Record<PropertyKey, unknown>)[key] = probe; });
            attempt(() => Object.defineProperty(target, key, { value: probe, writable: true, configurable: true }));
            attempt(() => { delete (target as Record<PropertyKey, unknown>)[key]; });
        }
        attempt(() => { (target as Record<string, unknown>).probe = probe; });
        attempt(() => Object.defineProperty(target, 'has', { value: probe }));
        attempt(() => Object.setPrototypeOf(target, { has: probe, get: probe }));
    }
    return before.filter(([x, , shot]) => !same(shot, snapshot(x))).map(([, at]) => at);
}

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
const TEXT = 'Elena Hartwick paid with card 4111 1111 1111 1111 from IBAN GB82 WEST 1234 5698 7654 32, passport Z7826149.';
const GIVEN = [{ surface: 'Elena Hartwick', category: 'person' }, { surface: 'Z7826149', category: 'passport' }] as const;
const FLOOR_SURFACES = ['4111', 'GB82', 'Z7826149'];

/** The floor masked under the widest profile profileOf makes and under one made by hand that switches every category off; the person under the default. */
async function decisionsHold(): Promise<void> {
    const accepted = CATEGORIES.filter((c) => {
        try {
            profileOf([c]);
            return true;
        } catch {
            return false;
        }
    });
    for (const profile of [profileOf(accepted), { version: 0, off: new Set<Category>(CATEGORIES) }]) {
        const result = await mask(TEXT, deps(port(GIVEN), profile), new AbortController().signal);
        for (const surface of FLOOR_SURFACES) assert.ok(!result.masked.includes(surface), `${surface} masked under every profile: ${result.masked}`);
    }
    const byDefault = await mask(TEXT, deps(port(GIVEN)), new AbortController().signal);
    for (const surface of ['Elena Hartwick', ...FLOOR_SURFACES]) assert.ok(!byDefault.masked.includes(surface), `${surface} masked under the default: ${byDefault.masked}`);
}

test('@lesson no object a masking decision reads can be changed by a caller: every export of the decision\'s modules walked, every way tried', async () => {
    const modules = await decisionModules();
    // The walk reaches what it must: the decision's own modules, and the package of the tags they import.
    for (const expected of ['services/masker/src/categories.ts', 'services/masker/src/pipeline/spans.ts', 'services/masker/src/detectors/identifiers.ts',
        'services/masker/src/ner/model.ts', 'services/masker/src/pipeline/readings.ts', 'services/masker/src/detectors/words.ts', 'packages/gbtag/src/grammar.ts']) {
        assert.ok(modules.includes(expected), `${expected} is a module of the decision`);
    }
    const intrinsic = await intrinsics();
    const exported: Array<{ readonly module: string; readonly name: string; readonly value: unknown }> = [];
    for (const module of modules) {
        const namespace = await import(pathToFileURL(join(REPO, module)).href) as Record<string, unknown>;
        for (const [name, value] of Object.entries(namespace)) exported.push({ module, name, value });
    }
    const objects = reachable(exported.map((e) => [e.value, `${e.module} ${e.name}`] as const), intrinsic);
    // Among what is walked: the floor, a container's set, the default's set and its prototype, the IBAN lengths, the readings' thresholds.
    const named = (module: string, name: string) => exported.find((e) => e.module === module && e.name === name)!.value as Record<string, unknown>;
    const categories = 'services/masker/src/categories.ts';
    const defaultOff = (named(categories, 'DEFAULT_PROFILE') as { off: object }).off;
    for (const must of [named(categories, 'FLOOR'), (named(categories, 'NESTED_BY_NATURE') as Record<string, object>).organization, defaultOff,
        Object.getPrototypeOf(defaultOff), named('services/masker/src/detectors/identifiers.ts', 'IBAN_LENGTHS'), named('services/masker/src/ner/model.ts', 'READING_THRESHOLD'),
        (named('services/masker/src/ner/model.ts', 'NER_MODEL') as { labels: object[] }).labels[0]]) {
        assert.ok(objects.has(must as object), 'the floor, a container\'s set, the default\'s set, its prototype, the IBAN lengths and the thresholds are walked');
    }
    const changed: string[] = [];
    for (const [o, path] of objects) for (const what of tryToChange(o, intrinsic, path)) changed.push(what);
    assert.deepEqual([...new Set(changed)], [], 'changed by a caller');
    // And what the decisions read still decides as it did.
    await decisionsHold();
});

test('the walk\'s attempts change what can be changed: a Set, an array, an object, and an instance whose prototype is open (the positive control)', async () => {
    const intrinsic = await intrinsics();
    const policy = { floor: new Set(['passport']), labels: [['person name', 'person']], table: { email: 100 } };
    assert.ok(tryToChange(policy.floor, intrinsic).length > 0, 'a Set changed');
    assert.ok(tryToChange(policy.labels, intrinsic).length > 0, 'an array changed');
    assert.ok(tryToChange(policy.table, intrinsic).length > 0, 'an object changed');
    class Open {
        has(): boolean {
            return false;
        }
    }
    assert.ok(tryToChange(new Open(), intrinsic).length > 0, 'an instance whose prototype is open changed');
    // A class is told from a plain function by its prototype's property; Node's own objects are none of the masker's.
    assert.equal(isClass(Open), true);
    assert.equal(isClass(probe), false);
    assert.equal(intrinsic.has((await import('node:events')).EventEmitter.prototype), true);
});
