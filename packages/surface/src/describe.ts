// The declaration in its JSON form: the same object, each zod/v4 schema replaced by its JSON Schema 2020-12, from which the emissions
// come (emission.ts) and which the gate's rules read as they read each emission (tools/surface/gate.ts): the one form a reader, a
// generator and the gate share. ONE CONVERSION: every schema the declaration holds, its components and each place's inline one, goes to
// toJSONSchema in one registry, so that a component embedded anywhere is the `$ref` to it and nothing is written twice; a place's inline
// schema another embeds, or a component embedded and not listed, is refused. WHAT zod WRITES, AND WHAT THE JSON FORM HOLDS INSTEAD, each
// keeping what the schema validates in the one form the gate's vocabulary reads: no `$schema` nor `$id` on a component; beside a
// component's `$ref` the place's note alone; a typed schema or null as `type: [T, 'null']`, null added to an enum, a secret's form; no
// bound of an integer at Number's safe range, which zod adds to every integer; no pattern beside a date-time's format; no empty
// `properties` nor `additionalProperties: {}` of an open object, nor a record's `propertyNames` of strings; a member no value may hold,
// which zod writes `not: {}`, as `false`; and no `items: false` of a tuple, whose maxItems says it.

import { z, components, notes } from './zod.ts';
import type { Declaration } from './model.ts';

/** A JSON value. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** The declaration in its JSON form: the one object the emissions are written from and the gate's rules read. */
export type DeclarationDocument = { [key: string]: Json };

/** A declaration the conversion refuses: a schema that cannot be written where it is. */
export class DeclarationRefused extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'DeclarationRefused';
    }
}

const SCHEMA_POINTER = '#/components/schemas/';
const PLACE = '__place_';

function isZod(value: unknown): value is z.ZodType {
    return value instanceof z.ZodType;
}

/** Every zod schema `value` holds at a place, outside the components' map, each once. */
function placesOf(value: unknown, into: Set<z.ZodType>): void {
    if (isZod(value)) {
        into.add(value);
        return;
    }
    if (Array.isArray(value)) {
        for (const item of value) placesOf(item, into);
    } else if (value !== null && typeof value === 'object') {
        for (const item of Object.values(value)) placesOf(item, into);
    }
}

type JsonSchema = { [key: string]: Json };

function isPlainObject(value: unknown): value is JsonSchema {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Takes away what zod leaves beside the `$ref` of a component embedded as it is but the note of the place: the `allOf` of a text of two
 * patterns or of an intersection. A component given a bound at the place is another definition: the bound stays, and gate 16 refuses it.
 */
function keepNote(schema: z.ZodType, json: JsonSchema): void {
    const note = notes.get(schema) ?? {};
    for (const word of Object.keys(json)) if (word !== '$ref' && !Object.hasOwn(note, word)) delete json[word];
}

/**
 * Refuses a tuple whose length, as zod writes it or as its parse reads it, is not its places: one with a rest, with a place that is optional
 * or has a default, or with a bound of its own. `json` is what zod wrote of it; one written as a `$ref` is its component, refused there.
 */
function refuseUnevenTuple(schema: z.ZodType, json: JsonSchema): void {
    const { type, items, rest } = schema._zod.def as unknown as { readonly type: string; readonly items: readonly z.ZodType[]; readonly rest: z.ZodType | null };
    if (type !== 'tuple' || json.$ref !== undefined) return;
    const even = rest === null && items.every((item) => item._zod.optin === undefined) && json.minItems === items.length && json.maxItems === items.length;
    if (!even) throw new DeclarationRefused('a tuple with a rest or an optional place, one of a default too, or with a bound of its own: its places, each required');
}

/** The schemas `json` holds, at each word of the surface's vocabulary that takes one (jsonSchema.ts) but `$defs`, which this conversion never writes. */
function partsOf(json: JsonSchema): JsonSchema[] {
    const named = isPlainObject(json.properties) ? Object.values(json.properties) : [];
    const listed = [json.anyOf, json.oneOf, json.allOf, json.prefixItems].flatMap((list) => (Array.isArray(list) ? list : []));
    return [...named, ...listed, json.items, json.additionalProperties, json.propertyNames].filter(isPlainObject);
}

/** The normalisations of the header, in place, on a schema of the finished conversion: its parts first, so that each is read as it stays. */
function normalise(json: JsonSchema): void {
    for (const part of partsOf(json)) normalise(part);
    if (Array.isArray(json.anyOf) && json.anyOf.length === 2) {
        const [inner, nul] = json.anyOf;
        const typed = isPlainObject(inner) && typeof inner.type === 'string' && !('$ref' in inner) && !('const' in inner);
        if (typed && isPlainObject(nul) && nul.type === 'null' && Object.keys(nul).length === 1) {
            delete json.anyOf;
            for (const [key, value] of Object.entries(inner)) if (!(key in json)) json[key] = value;
            json.type = [inner.type as string, 'null'];
        }
    }
    if (Array.isArray(json.type) && json.type.includes('null') && Array.isArray(json.enum) && !json.enum.includes(null)) json.enum = [...json.enum, null];
    if (Array.isArray(json.prefixItems) && json.items === false) delete json.items;
    if (json.type === 'integer') {
        if (json.minimum === Number.MIN_SAFE_INTEGER) delete json.minimum;
        if (json.maximum === Number.MAX_SAFE_INTEGER) delete json.maximum;
    }
    if (json.format === 'date-time') delete json.pattern;
    if (isPlainObject(json.properties) && Object.keys(json.properties).length === 0 && isPlainObject(json.additionalProperties)) delete json.properties;
    if (isPlainObject(json.additionalProperties) && Object.keys(json.additionalProperties).length === 0) delete json.additionalProperties;
    if (isPlainObject(json.propertyNames) && Object.keys(json.propertyNames).length === 1 && json.propertyNames.type === 'string') delete json.propertyNames;
    if (isPlainObject(json.properties)) {
        for (const [name, member] of Object.entries(json.properties)) {
            const never = isPlainObject(member) && Object.keys(member).length === 1 && isPlainObject(member.not) && Object.keys(member.not).length === 0;
            if (never) json.properties[name] = false;
        }
    }
}

/** Every `$ref` a JSON value holds. */
function refsIn(value: Json, into: Set<string>): void {
    if (Array.isArray(value)) {
        for (const item of value) refsIn(item, into);
    } else if (isPlainObject(value)) {
        for (const [key, item] of Object.entries(value)) {
            if (key === '$ref' && typeof item === 'string') into.add(item);
            else refsIn(item, into);
        }
    }
}

/** `value` with each zod schema replaced by what `written` holds for it. */
function replaced(value: unknown, written: Map<z.ZodType, Json>): Json {
    if (isZod(value)) {
        const json = written.get(value);
        if (json === undefined) throw new DeclarationRefused('a schema the conversion did not write');
        // A copy at each place: a schema shared by two places is two values of the JSON form, which one can change alone.
        return structuredClone(json);
    }
    if (Array.isArray(value)) return value.map((item) => replaced(item, written));
    if (value !== null && typeof value === 'object') {
        const out: { [key: string]: Json } = {};
        for (const [key, item] of Object.entries(value)) if (item !== undefined) out[key] = replaced(item, written);
        return out;
    }
    if (value === undefined) throw new DeclarationRefused('undefined where JSON is written');
    return value as Json;
}

/**
 * The declaration's JSON form. Refuses a component listed under another name than its registered id, a schema embedded
 * that the declaration does not list, and a place's schema embedded by another.
 */
export function describe(declaration: Declaration): DeclarationDocument {
    const registry = z.registry<{ readonly id: string }>();
    const byId = new Map<string, z.ZodType>();
    const listed = new Map<z.ZodType, string>();
    for (const [name, schema] of Object.entries(declaration.components.schemas)) {
        // A component is listed under the id it is registered with; a schema registered as none is a projection of one
        // (served.ts), listed under the name of the component it projects.
        const id = components.has(schema) ? components.get(schema)?.id : undefined;
        if (id !== undefined && id !== name) throw new DeclarationRefused(`the component ${name} is registered as ${id}`);
        registry.add(schema, { id: name });
        byId.set(name, schema);
        listed.set(schema, name);
    }
    const { schemas: _schemas, ...otherComponents } = declaration.components;
    const places = new Set<z.ZodType>();
    placesOf({ ...declaration, components: otherComponents }, places);
    let index = 0;
    for (const place of places) {
        if (listed.has(place)) continue;
        if (components.has(place)) throw new DeclarationRefused(`the component ${components.get(place)?.id} is not listed in the declaration`);
        const id = `${PLACE}${index++}`;
        registry.add(place, { id });
        byId.set(id, place);
    }
    const out = z.toJSONSchema(registry, {
        target: 'draft-2020-12',
        io: 'output',
        unrepresentable: 'throw',
        cycles: 'throw',
        metadata: notes,
        uri: (id: string) => `${SCHEMA_POINTER}${id}`,
        override: ({ zodSchema, jsonSchema }) => {
            const [schema, json] = [zodSchema as unknown as z.ZodType, jsonSchema as JsonSchema];
            const parent = schema._zod.parent as z.ZodType | undefined;
            if (parent !== undefined && registry.has(parent) && parent._zod.def === schema._zod.def) keepNote(schema, json);
            refuseUnevenTuple(schema, json);
        },
    }) as { schemas: Record<string, JsonSchema> };
    if ('__shared' in out.schemas) throw new DeclarationRefused('a schema the conversion could only share: a cycle, or a schema reused where it cannot be written inline');
    const written = new Map<z.ZodType, Json>();
    const componentJson: { [key: string]: Json } = {};
    for (const [id, json] of Object.entries(out.schemas)) {
        const { $schema: _dialect, $id: _id, ...schema } = json;
        normalise(schema);
        const references = new Set<string>();
        refsIn(schema, references);
        for (const ref of references) {
            const target = ref.startsWith(SCHEMA_POINTER) ? ref.slice(SCHEMA_POINTER.length) : null;
            if (target !== null && target.startsWith(PLACE)) throw new DeclarationRefused(`a place's inline schema is embedded by ${id.startsWith(PLACE) ? 'another place' : id}: make it a component`);
            if (target !== null && !(target in declaration.components.schemas)) throw new DeclarationRefused(`${id} embeds ${target}, which the declaration does not list`);
        }
        const schemaOf = byId.get(id);
        if (schemaOf === undefined) throw new DeclarationRefused(`the conversion wrote ${id}, which no schema of the declaration is`);
        if (id.startsWith(PLACE)) written.set(schemaOf, schema);
        else {
            componentJson[id] = schema;
            written.set(schemaOf, { $ref: `${SCHEMA_POINTER}${id}` });
        }
    }
    const document = replaced({ ...declaration, components: otherComponents }, written) as { [key: string]: Json };
    const componentsOut = document.components as { [key: string]: Json };
    const sortedSchemas: { [key: string]: Json } = {};
    for (const name of Object.keys(declaration.components.schemas)) sortedSchemas[name] = componentJson[name];
    componentsOut.schemas = sortedSchemas;
    return document;
}
