// A schema opened: what a reader of a later release's answers holds one to. A 1.x release may add to an answer: a member, a value of a
// list, a form of a union, a text, a list or a number past the bound it had. Read against the schema its own release declares, most of
// those refuse the answer whole, its write done: it takes one only where it leaves an object open. Opened, a schema asks what no 1.x
// release may take away: each value's type, each member required, each text's form -- an id's, a day's, a tag's --, and of a union what
// every form of it asks; whatever else an answer holds is taken as it came. The clients' generator opens the schemas both SDKs read an
// answer by (tools/clients/generate.ts), the emitter those of the MCP's tools (emission.ts), the CLI the ones it prints a credential's
// answer by (apps/cli/src/output.ts) and reads an answer's members by for its text (commands/search.ts). A request, and whatever is sealed
// or signed, is held to its schema closed: a typing error there is said.

import { deref, isObject, jeq, jsonType, type Json, type JsonObject, type Resolver } from './jsonSchema.ts';

/** What a schema is opened with: how its `$ref`s resolve, the texts whose form is a list, and whether what is known stands beside. */
export type Opening = {
    readonly resolve: Resolver;
    /** The form a text of a closed form is read by, by the closed one's pattern: a list written as a form, opened as a list is (widerForms.ts). */
    readonly wider?: ReadonlyMap<string, string>;
    /**
     * Whether the values and the forms the schema lists stay written beside what it asks, each in an `anyOf` whose last branch, `{}`, takes
     * any other: for a schema a model or a person reads as well, an MCP tool's.
     */
    readonly known?: boolean;
};

/** The words of a schema a later release may write past: a list's values, a constant, a bound. */
const PASSED: ReadonlySet<string> = new Set(['enum', 'const', 'minLength', 'maxLength', 'minItems', 'maxItems', 'uniqueItems', 'minimum', 'maximum']);

const listOf = (value: Json | undefined): readonly Json[] => (Array.isArray(value) ? value : []);
const typesOf = (schema: JsonObject): readonly Json[] => (Array.isArray(schema.type) ? schema.type : schema.type === undefined ? [] : [schema.type]);

/**
 * `schema` opened: a `$ref` kept as it is, its component opened where it stands, a bundled schema's `$defs` with it. A member no value may
 * hold today is one a later release may answer.
 */
export function opened(schema: Json, how: Opening): Json {
    if (schema === false) return {};
    if (!isObject(schema) || typeof schema.$ref === 'string') return schema;
    const out: JsonObject = {};
    for (const [word, value] of Object.entries(schema)) {
        if (PASSED.has(word) || word === 'oneOf' || word === 'anyOf') continue;
        if ((word === 'properties' || word === '$defs') && isObject(value)) out[word] = Object.fromEntries(Object.entries(value).map(([name, of]) => [name, opened(of, how)]));
        else if (word === 'additionalProperties' || word === 'items') {
            if (isObject(value)) out[word] = opened(value, how);
        } else if (word === 'propertyNames') out[word] = opened(value, how);
        else if (word === 'prefixItems' || word === 'allOf') out[word] = listOf(value).map((of) => opened(of, how));
        else if (word === 'pattern') out[word] = how.wider?.get(String(value)) ?? value;
        else out[word] = value;
    }
    // A tuple's place is a member it requires: a longer one is taken, one that lacks a place is not.
    if (Array.isArray(schema.prefixItems) && typeof schema.minItems === 'number') out.minItems = Math.min(schema.minItems, schema.prefixItems.length);
    const values = 'const' in schema ? [schema.const as Json] : 'enum' in schema ? listOf(schema.enum) : null;
    if (values !== null) {
        // A list's or a constant's type, where the schema leaves its values to say it.
        const types = [...new Set(values.map(jsonType))];
        if (out.type === undefined) out.type = types.length === 1 ? types[0]! : types;
        if (how.known === true) out.anyOf = [{ enum: [...values] }, {}];
    }
    // What a union asks holds beside the words it stands with, each union of a schema in turn.
    for (const forms of [schema.oneOf, schema.anyOf]) {
        if (!Array.isArray(forms)) continue;
        const asked = common(forms, how);
        if (how.known === true) asked.anyOf = [...forms.filter((form) => form !== false).map((form) => opened(form, how)), {}];
        if (Object.keys(asked).some((word) => word in out)) out.allOf = [...listOf(out.allOf), asked];
        else Object.assign(out, asked);
    }
    return out;
}

/** The words a type of value reads, each with nothing to say of another's. */
const WORDS_OF = Object.freeze({ object: ['properties', 'required', 'additionalProperties', 'propertyNames'], array: ['items', 'prefixItems', 'minItems'], string: ['pattern'] });

/**
 * What every form of a union asks, opened: one of their types; and of an object, a list or a text, what each form that takes one asks of
 * it -- the members all require, and each member all declare held to what they ask of it alike. A form that names no type asks nothing.
 */
function common(forms: readonly Json[], how: Opening): JsonObject {
    const plain = { ...how, known: false };
    const closed = forms.map((form) => deref(form, how.resolve) ?? {}).filter((form) => form !== false);
    const read = closed.map((form) => opened(form, plain));
    if (!read.every((form): form is JsonObject => isObject(form) && form.type !== undefined)) return {};
    // A member one form never holds says nothing of what another's is: an answer that holds it is of a form that does.
    const never = new Map(read.map((form, at) => [form, Object.entries((closed[at] as JsonObject).properties ?? {}).filter(([, of]) => of === false).map(([name]) => name)]));
    const types = [...new Set(read.flatMap(typesOf))];
    const out: JsonObject = { type: types.length === 1 ? types[0]! : types };
    for (const [type, words] of Object.entries(WORDS_OF)) {
        const taking = read.filter((form) => typesOf(form).includes(type));
        if (taking.length === 1) for (const word of words) if (word in taking[0]!) out[word] = taking[0]![word]!;
        if (taking.length < 2) continue;
        const each = (word: string) => taking.map((form) => form[word]);
        if (type === 'object') {
            const [first, ...others] = each('required').map(listOf);
            const required = first!.filter((name) => others.every((names) => names.includes(name)));
            const declared = taking.map((form) => (isObject(form.properties) ? form.properties : {}));
            const names = Object.keys(declared[0]!).filter((name) => declared.every((of) => Object.hasOwn(of, name)));
            out.properties = Object.fromEntries(names.map((name) => [name, alike(taking.flatMap((form, at) => (never.get(form)!.includes(name) ? [] : [declared[at]![name]!])), how)]));
            if (required.length > 0) out.required = required;
        } else if (type === 'array') {
            if (each('items').every((items) => items !== undefined) && each('prefixItems').every((places) => places === undefined)) out.items = alike(each('items') as Json[], how);
        } else if (each('pattern').every((pattern) => pattern !== undefined && pattern === each('pattern')[0])) out.pattern = each('pattern')[0]!;
    }
    return out;
}

/** What several schemas ask alike: the one they are, or what every one of them asks as a union's forms do; none asks nothing. */
const alike = (schemas: readonly Json[], how: Opening): Json => (schemas.every((schema) => jeq(schema, schemas[0])) ? schemas[0] ?? {} : common(schemas, how));
