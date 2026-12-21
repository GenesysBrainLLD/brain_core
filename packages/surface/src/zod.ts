// How the declaration's schemas are written: zod/v4, which zod 3.25.76 ships beside its v3 API and which alone has toJSONSchema,
// so that one schema is both what a route validates with and what the descriptions say; the repository's other modules import
// 'zod', the v3 API, and the surface nothing of zod but 'zod/v4'. TWO REGISTRIES, BOTH THE SURFACE'S: `components`, a component
// with its id, written as a `$ref` wherever it is embedded, and `notes`, what a schema says beside its constraints, which
// toJSONSchema merges into it. The surface never calls `.describe()` or `.meta()`: they write to zod's global registry, which
// reaches no description. A NOTE BELONGS TO ONE INSTANCE: one on a component would be on every place that embeds it, so a place
// with a note of its own holds a clone (`annotatedRef`); a registry's `get` answers a clone with its parent's entry merged in, so
// whether a schema holds an entry of its own is `has`. AN EXCLUSIVE UNION: zod's union is JSON Schema's anyOf, which is what it
// validates, the first branch that matches; one whose branches no value matches twice is written oneOf (`exclusive`), which says
// so to a reader and to a generator, and services/core's suites and the gate hold each such union's branches apart.

import { z } from 'zod/v4';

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
