// How the clients' generators write a table's data and its schemas' types in both languages, one copy that the core's table
// (tools/clients/generate.ts) and the account service's (tools/clients/account.ts) share: JSON with its members sorted, a table parsed
// once at its load, a schema as a TypeScript type and as a Python annotation. A shape neither language is written for refuses the
// generation (GenerationRefused).

import type { TableJson } from '../../packages/sdk/src/table.ts';

/** A refusal of the generator: the emissions hold a shape it does not classify. */
export class GenerationRefused extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'GenerationRefused';
    }
}

export type Json = TableJson;
export type JsonObject = { readonly [key: string]: Json };

export const isObject = (value: Json | undefined): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value);
export const SCHEMA_REF = '#/components/schemas/';

export function sortedJson(value: Json, indent = ''): string {
    if (Array.isArray(value)) {
        if (value.length === 0) return '[]';
        const inner = `${indent} `;
        return `[\n${value.map((item) => `${inner}${sortedJson(item, inner)}`).join(',\n')}\n${indent}]`;
    }
    if (isObject(value)) {
        const keys = Object.keys(value).sort();
        if (keys.length === 0) return '{}';
        const inner = `${indent} `;
        return `{\n${keys.map((key) => `${inner}${JSON.stringify(key)}: ${sortedJson(value[key]!, inner)}`).join(',\n')}\n${indent}}`;
    }
    return JSON.stringify(value);
}

/**
 * A table the SDK holds, as the text of its JSON sortedJson writes, parsed once at its load: one string to the type checker, where an object
 * literal of the same data is a type of each of its objects, every one held at once by every program that reads the SDK.
 */
export function parsedTable(value: Json): string {
    return `JSON.parse(\`${sortedJson(value).replace(/\\/gu, '\\\\').replace(/`/gu, '\\`').replace(/\$\{/gu, '\\${')}\`)`;
}

export function pythonLiteral(value: Json, indent = ''): string {
    if (value === null) return 'None';
    if (value === true) return 'True';
    if (value === false) return 'False';
    if (Array.isArray(value)) {
        if (value.length === 0) return '[]';
        const inner = `${indent}    `;
        return `[\n${value.map((item) => `${inner}${pythonLiteral(item, inner)}`).join(',\n')},\n${indent}]`;
    }
    if (isObject(value)) {
        const keys = Object.keys(value).sort();
        if (keys.length === 0) return '{}';
        const inner = `${indent}    `;
        return `{\n${keys.map((key) => `${inner}${JSON.stringify(key)}: ${pythonLiteral(value[key]!, inner)}`).join(',\n')},\n${indent}}`;
    }
    return JSON.stringify(value);
}

export const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
export const tsKey = (name: string) => (IDENTIFIER.test(name) ? name : JSON.stringify(name));
export const literal = (value: Json) => (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null ? JSON.stringify(value) : 'unknown');

/** A tuple's places, by their position: the one tuple a table writes holds each place, minItems and maxItems their count, none past them. */
export function tuplePlaces(schema: JsonObject): readonly Json[] {
    const places = schema.prefixItems as readonly Json[];
    const fixed = schema.minItems === places.length && schema.maxItems === places.length && (!Object.hasOwn(schema, 'items') || schema.items === false);
    if (!fixed) throw new GenerationRefused(`a tuple of ${places.length} places, ${String(schema.minItems)} to ${String(schema.maxItems)} items: not each place and none past them`);
    return places;
}

/** A schema's TypeScript type, its components by their names and a secret as the Secret the SDK hands back. */
export function typescriptType(schema: Json | undefined, indent: string): string {
    // A member no value may hold is one the answer never names.
    if (schema === false) return 'never';
    if (schema === undefined || schema === true || (isObject(schema) && Object.keys(schema).length === 0)) return 'unknown';
    if (!isObject(schema)) return 'unknown';
    if (typeof schema.$ref === 'string') {
        if (schema.$ref.startsWith(SCHEMA_REF)) return schema.$ref.slice(SCHEMA_REF.length);
        return 'unknown';
    }
    const union = (members: readonly string[]) => (members.length === 1 ? members[0]! : members.map((m) => (m.includes(' ') && !m.startsWith('{') ? `(${m})` : m)).join(' | '));
    for (const key of ['oneOf', 'anyOf'] as const) {
        const branches = schema[key];
        if (Array.isArray(branches)) return union(branches.map((branch) => typescriptType(branch, indent)));
    }
    if (Array.isArray(schema.allOf)) return schema.allOf.map((branch) => typescriptType(branch, indent)).join(' & ');
    const secret = schema['x-gb-secret'] === true;
    if (Object.hasOwn(schema, 'const')) return literal(schema.const!);
    if (Array.isArray(schema.enum)) return union(schema.enum.map(literal));
    const types = Array.isArray(schema.type) ? schema.type.map(String) : typeof schema.type === 'string' ? [schema.type] : [];
    if (types.length === 0) return 'unknown';
    return union(types.map((type) => {
        switch (type) {
            case 'string': return secret ? 'Secret' : 'string';
            case 'integer':
            case 'number': return 'number';
            case 'boolean': return 'boolean';
            case 'null': return 'null';
            case 'array': {
                if (Array.isArray(schema.prefixItems)) return `readonly [${tuplePlaces(schema).map((place) => typescriptType(place, indent)).join(', ')}]`;
                const item = typescriptType(schema.items, indent);
                return `readonly ${/[ |&]/.test(item) ? `(${item})` : item}[]`;
            }
            case 'object': {
                const properties = isObject(schema.properties) ? schema.properties : {};
                const required = Array.isArray(schema.required) ? schema.required : [];
                const inner = `${indent}    `;
                const lines = Object.keys(properties).sort().map((name) => `${inner}readonly ${tsKey(name)}${required.includes(name) ? '' : '?'}: ${typescriptType(properties[name], inner)};`);
                if (schema.additionalProperties !== false) lines.push(`${inner}readonly [member: string]: unknown;`);
                return lines.length === 0 ? '{}' : `{\n${lines.join('\n')}\n${indent}}`;
            }
            default: throw new GenerationRefused(`a schema of type ${type}`);
        }
    }));
}

/** A schema's Python annotation, its components by their names and a secret as the Secret the SDK hands back. */
export function pythonType(schema: Json | undefined): string {
    if (schema === undefined || schema === true || !isObject(schema) || Object.keys(schema).length === 0) return 'Any';
    if (typeof schema.$ref === 'string') return schema.$ref.startsWith(SCHEMA_REF) ? JSON.stringify(schema.$ref.slice(SCHEMA_REF.length)) : 'Any';
    const union = (members: readonly string[]) => (members.length === 1 ? members[0]! : `Union[${members.join(', ')}]`);
    for (const key of ['oneOf', 'anyOf'] as const) {
        const branches = schema[key];
        if (Array.isArray(branches)) return union(branches.map((branch) => pythonType(branch)));
    }
    if (Array.isArray(schema.allOf)) return 'Any';
    const secret = schema['x-gb-secret'] === true;
    const pyLiteral = (value: Json) => (value === null ? 'None' : value === true ? 'True' : value === false ? 'False' : JSON.stringify(value));
    if (Object.hasOwn(schema, 'const')) return `Literal[${pyLiteral(schema.const!)}]`;
    if (Array.isArray(schema.enum)) {
        const values = schema.enum.filter((value) => value !== null);
        const literalType = `Literal[${values.map(pyLiteral).join(', ')}]`;
        return schema.enum.includes(null) ? `Optional[${literalType}]` : literalType;
    }
    const types = Array.isArray(schema.type) ? schema.type.map(String) : typeof schema.type === 'string' ? [schema.type] : [];
    const mapped = types.map((type) => {
        switch (type) {
            case 'string': return secret ? '"Secret"' : 'str';
            case 'integer': return 'int';
            case 'number': return 'float';
            case 'boolean': return 'bool';
            case 'null': return 'None';
            case 'array': return Array.isArray(schema.prefixItems) ? `tuple[${tuplePlaces(schema).map(pythonType).join(', ')}]` : `list[${pythonType(schema.items)}]`;
            case 'object': return 'dict[str, Any]';
            default: throw new GenerationRefused(`a schema of type ${type}`);
        }
    });
    if (mapped.length === 0) return 'Any';
    const nonNull = mapped.filter((m) => m !== 'None');
    if (nonNull.length === 0) return 'None';
    if (nonNull.length < mapped.length) return `Optional[${union(nonNull)}]`;
    return union(mapped);
}

/** Python's keywords, which no attribute is named: a schema holding one as a member is written in TypedDict's functional form. */
export const PYTHON_KEYWORDS: ReadonlySet<string> = new Set(['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
    'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try',
    'while', 'with', 'yield']);

/** The schemas as Python types, by their names: a TypedDict for each object, its members those required and those not, then the others' aliases. */
export function pythonSchemas(schemas: Readonly<Record<string, Json>>): string[] {
    const out: string[] = [];
    const aliases: string[] = [];
    for (const name of Object.keys(schemas).sort()) {
        const schema = schemas[name];
        if (isObject(schema) && schema.type === 'object' && isObject(schema.properties)) {
            const properties = schema.properties;
            const required = Array.isArray(schema.required) ? schema.required : [];
            const names = Object.keys(properties).sort();
            if (names.some((n) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(n))) throw new GenerationRefused(`${name}: a member Python cannot name`);
            const typed = (member: string) => { const type = pythonType(properties[member]); return required.includes(member) ? `Required[${type}]` : type; };
            out.push('');
            if (names.some((member) => PYTHON_KEYWORDS.has(member))) {
                out.push(`${name} = TypedDict(${JSON.stringify(name)}, {`);
                for (const member of names) out.push(`    ${JSON.stringify(member)}: ${typed(member)},`);
                out.push('}, total=False)');
                continue;
            }
            out.push(`class ${name}(TypedDict, total=False):`);
            for (const member of names) out.push(`    ${member}: ${typed(member)}`);
            if (names.length === 0) out.push('    pass');
        } else {
            aliases.push(`${name} = ${pythonType(schema)}`);
        }
    }
    out.push('');
    out.push('');
    out.push(...aliases);
    return out;
}
