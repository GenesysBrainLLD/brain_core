// The collections a masking decision reads at run time, which no caller in the process can change but through the language's own builtins
// (THE BOUNDARY below). A module's export is a reference every importer shares: an exported Set, Map, array or object a decision reads at
// each write -- the floor, what a container decides for, the default profile, the model's labels -- is a policy any caller could rewrite
// for every write after it. Object.freeze does not reach a Set's or a Map's entries, ReadonlySet binds only the compiler, a Set's own
// methods called on it with `call` are the Set's, and a frozen instance reads its methods from a prototype a caller can replace: so such a
// collection is a SealedSet or a SealedMap, no Set and no Map, and an array or an object is frozen to every level (sealedDeep);
// tools/boundaries/policyObjects.test.ts tries each way to change every export of the modules a masking decision runs.
// THE BOUNDARY: the masker's own objects and their prototypes. Not the language's builtins, whose change reaches every module of the process
// and against which no module can defend; nor the process's inspector (node:inspector, a debugger attached), which reads and changes a private
// field: the masker's closure loads no such module (tools/boundaries.test.ts), and a debugger in the process is outside what a module can hold.

/** A set no caller changes but through the builtins (THE BOUNDARY): its members a private field, the instance, its prototype and its class frozen. */
export class SealedSet<T> {
    readonly #members: Set<T>;
    constructor(values: Iterable<T>) {
        this.#members = new Set(values);
        Object.freeze(this);
    }
    get size(): number {
        return this.#members.size;
    }
    has(value: T): boolean {
        return this.#members.has(value);
    }
    [Symbol.iterator]() {
        return this.#members.values();
    }
}
Object.freeze(SealedSet.prototype);
Object.freeze(SealedSet);

/** A map no caller changes but through the builtins (THE BOUNDARY): its entries a private field, the instance, its prototype and its class frozen. */
export class SealedMap<K, V> {
    readonly #entries: Map<K, V>;
    constructor(entries: Iterable<readonly [K, V]>) {
        this.#entries = new Map(entries);
        Object.freeze(this);
    }
    get size(): number {
        return this.#entries.size;
    }
    get(key: K): V | undefined {
        return this.#entries.get(key);
    }
    has(key: K): boolean {
        return this.#entries.has(key);
    }
    keys() {
        return this.#entries.keys();
    }
    [Symbol.iterator]() {
        return this.#entries.entries();
    }
}
Object.freeze(SealedMap.prototype);
Object.freeze(SealedMap);

/**
 * An array or a plain object frozen whole, every array or plain object it holds too, one frozen already among them, whose members may not
 * be: Object.freeze alone stops at the first level, and a model's labels -- an array of rows -- would keep every row changeable. A Set or a
 * Map inside is refused, changeable inside a frozen object: it is a SealedSet or a SealedMap. Returns its argument.
 */
export function sealedDeep<T>(value: T): T {
    sealing(value, new WeakSet());
    return value;
}

function sealing(value: unknown, seen: WeakSet<object>): void {
    if (value === null || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (value instanceof Set || value instanceof Map || value instanceof WeakMap || value instanceof WeakSet) {
        throw new TypeError('a Set or a Map is no sealed value: make it a SealedSet or a SealedMap');
    }
    for (const key of Reflect.ownKeys(value)) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (descriptor !== undefined && 'value' in descriptor) sealing(descriptor.value, seen);
    }
    Object.freeze(value);
}
