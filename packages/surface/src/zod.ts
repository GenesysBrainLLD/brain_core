// How the declaration's schemas are written: zod's v4 form, which alone has toJSONSchema, so that one schema is both what a route
// validates with and what the descriptions say. WHICH FORM A MODULE TAKES: the surface's, v4 through units.ts, whose texts count UTF-16
// units; the ingest's contract and the permissions' rule, 'zod/v3'; none the bare 'zod', which is v4 counting code points
// (.dependency-cruiser.cjs, zod-v4-only-behind-the-surface). TWO REGISTRIES, BOTH THE SURFACE'S: `components`, each with the id a `$ref`
// names it by, and `notes`, what a schema says beside its constraints; never `.describe()` or `.meta()`, zod's global registry, which
// reaches no description. A NOTE BELONGS TO ONE INSTANCE: a place with a note of its own holds a clone of the component (`annotatedRef`),
// and a registry's `get` answers a clone with its parent's entry merged in, so whether a schema holds its own is `has`. AN EXCLUSIVE
// UNION: zod's union is JSON Schema's anyOf, the first branch that matches; one whose branches no value matches twice is written oneOf
// (`exclusive`), and services/core's suites and the gate hold each such union's branches apart.

import * as z from './units.ts';

export { z };

/** What a note may hold: JSON, as the descriptions carry it. */
export type Note = Readonly<Record<string, unknown>>;

/** The surface's components, each with the id a `$ref` names it by. */
export const components = z.registry<{ readonly id: string }>();

/** What each schema says beside its constraints, merged into its JSON Schema. */
export const notes = z.registry<Note>();

const exclusives = new WeakSet<z.ZodType>();

/** `schema` registered as the component `id`: the place that embeds it is written as a `$ref`. */
export function component<T extends z.ZodType>(id: string, schema: T): T {
    if (components.has(schema)) throw new TypeError(`a schema registered twice as a component: ${id}`);
    components.add(schema, { id });
    return schema;
}

/** `schema` with a note; one note an instance, so a schema noted twice is a defect of the declaration. */
export function annotate<T extends z.ZodType>(schema: T, note: Note): T {
    if (notes.has(schema)) throw new TypeError(`a schema noted twice: ${JSON.stringify(note).slice(0, 80)}`);
    if (components.has(schema)) throw new TypeError(`a component noted where it is embedded: ${components.get(schema)?.id}; annotate a clone (annotatedRef)`);
    notes.add(schema, note);
    return schema;
}

/** A component embedded with a note of the place's own: a clone, written as the `$ref` with the note beside it. */
export function annotatedRef<T extends z.ZodType>(target: T, note: Note): T {
    if (!components.has(target)) throw new TypeError('annotatedRef takes a component');
    const clone = target.clone() as T;
    notes.add(clone, note);
    return clone;
}

/** A union whose branches no value matches twice, written oneOf. */
export function exclusive<const T extends readonly [z.ZodType, z.ZodType, ...z.ZodType[]]>(options: T): z.ZodUnion<T> {
    const union = z.union(options);
    exclusives.add(union);
    return union;
}

/** Whether `schema` was declared exclusive. */
export function isExclusive(schema: z.ZodType): boolean {
    return exclusives.has(schema);
}
