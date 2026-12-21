// The declaration projected on the units built: what the core serves today. The operations whose unit is built, and of
// each the requirements in force -- an element a later unit brings (x-gb-since) left out until that unit is built, and the
// problem response of a status only those elements' codes answer. Two readers, one projection: the document GET
// /v1/openapi.json serves (emission.ts, openapi-served.json), and the routes each listener of the core serves
// (services/core/src/http/server.ts). It is a function of the declaration's JSON form, so that the gate projects a
// declaration it mutated as the emitter projects the honest one.
//
// A PROJECTED SCHEMA IS ITS OPERATION'S ALONE. A body or an answer that loses a property is written under the
// component's name; a component another schema embeds, or another operation holds, would change for it as well, and is
// refused here rather than projected for both.

import type { DeclarationDocument, Json } from './describe.ts';
import { PROBLEMS } from './problems.ts';

type JsonObject = { [key: string]: Json };

const PROBLEM_RESPONSE = '#/components/responses/Problem';

/** The status a code of the problem table answers with. */
const statusOf = (code: string): string | undefined => (Object.prototype.hasOwnProperty.call(PROBLEMS, code) ? String(PROBLEMS[code as keyof typeof PROBLEMS].status) : undefined);

/** A projection the declaration does not allow. */
export class ProjectionRefused extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ProjectionRefused';
    }
}

const SCHEMA_POINTER = '#/components/schemas/';

function isObject(value: unknown): value is JsonObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Every component a JSON value names by its `$ref`, by name. */
function namedSchemas(value: Json, into: Set<string>): void {
    if (Array.isArray(value)) for (const item of value) namedSchemas(item, into);
    else if (isObject(value)) {
        for (const [key, item] of Object.entries(value)) {
            if (key === '$ref' && typeof item === 'string' && item.startsWith(SCHEMA_POINTER)) into.add(item.slice(SCHEMA_POINTER.length));
            else namedSchemas(item, into);
        }
    }
}

const PARAMETER_POINTER = '#/components/parameters/';

/**
 * A parameter's name, its chain of `$ref` followed to the parameter it names, every hop of it, so that a parameter a later unit
 * brings, reached through two, leaves the projection too; null when the chain does not resolve, or comes back to a `$ref` it has
 * followed, which names no parameter.
 */
function parameterName(components: JsonObject, parameter: Json): string | null {
    const declared = isObject(components.parameters) ? components.parameters : {};
    let resolved: Json | undefined = parameter;
    const followed = new Set<string>();
    while (isObject(resolved) && typeof resolved.$ref === 'string') {
        const ref: string = resolved.$ref;
        if (followed.has(ref) || !ref.startsWith(PARAMETER_POINTER)) return null;
        followed.add(ref);
        const key: string = ref.slice(PARAMETER_POINTER.length);
        resolved = Object.prototype.hasOwnProperty.call(declared, key) ? declared[key] : undefined;
    }
    return isObject(resolved) && typeof resolved.name === 'string' ? resolved.name : null;
}

/** The units of an operation's x-gb-since that are not built, and what each adds. */
function laterUnits(operation: JsonObject, built: ReadonlySet<string>): JsonObject[] {
    const since = isObject(operation['x-gb-since']) ? operation['x-gb-since'] : {};
    for (const unit of Object.keys(since)) {
        if (built.has(unit)) throw new ProjectionRefused(`${String(operation.operationId)} names ${unit} in x-gb-since, a unit built: fold it into the operation`);
    }
    return Object.values(since).filter(isObject);
}

const strings = (value: Json | undefined): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

/**
 * The JSON form projected on `built` (the declaration's own `built` by default): the operations not planned, each with
 * its requirements in force and its x-gb-since consumed, and the components a projection changes under their names.
 */
export function projectDocument(document: DeclarationDocument, built?: readonly string[]): DeclarationDocument {
    const units = new Set(built ?? strings(document.built));
    const components = structuredClone(document.components) as JsonObject;
    const schemas = components.schemas as JsonObject;
    const operations = (document.operations as JsonObject[]).filter((operation) => operation['x-gb-stability'] !== 'planned');
    // Which components each schema and each operation of the arrival names: a component a projection changes must have no
    // other holder.
    const holders = new Map<string, Set<string>>();
    const hold = (owner: string, value: Json) => {
        const named = new Set<string>();
        namedSchemas(value, named);
        for (const name of named) {
            if (!holders.has(name)) holders.set(name, new Set());
            holders.get(name)?.add(owner);
        }
    };
    for (const [name, schema] of Object.entries(schemas)) hold(`the component ${name}`, schema);
    for (const operation of document.operations as JsonObject[]) hold(`the operation ${String(operation.operationId)}`, operation);
    const withoutProperties = (owner: string, schema: Json, omit: readonly string[], where: string): Json => {
        if (omit.length === 0) return schema;
        if (!isObject(schema) || typeof schema.$ref !== 'string' || !schema.$ref.startsWith(SCHEMA_POINTER)) {
            throw new ProjectionRefused(`${where} is no component, and a projection changes components alone`);
        }
        const name = schema.$ref.slice(SCHEMA_POINTER.length);
        const others = [...(holders.get(name) ?? [])].filter((holder) => holder !== owner);
        if (others.length > 0) throw new ProjectionRefused(`${where}: the component ${name} is held by ${others.join(', ')} as well, and would change for each`);
        const target = schemas[name];
        if (!isObject(target) || !isObject(target.properties)) throw new ProjectionRefused(`${where}: ${name} is no object`);
        const properties: JsonObject = {};
        for (const [property, value] of Object.entries(target.properties)) if (!omit.includes(property)) properties[property] = value;
        for (const property of omit) if (!(property in target.properties)) throw new ProjectionRefused(`${where}: ${name} has no property ${property}`);
        schemas[name] = { ...target, properties, ...(Array.isArray(target.required) ? { required: strings(target.required).filter((p) => !omit.includes(p)) } : {}) };
        return schema;
    };
    const projected = operations.map((source) => {
        const operation = structuredClone(source);
        const owner = `the operation ${String(operation.operationId)}`;
        const later = laterUnits(operation, units);
        delete operation['x-gb-since'];
        const schemes = new Set(later.flatMap((since) => strings(since.security)));
        const parameters = new Set(later.flatMap((since) => strings(since.parameters)));
        const errors = new Set(later.flatMap((since) => strings(since.errors)));
        if (Array.isArray(operation.security)) operation.security = operation.security.filter((requirement) => !isObject(requirement) || !Object.keys(requirement).some((name) => schemes.has(name)));
        if (Array.isArray(operation.parameters)) operation.parameters = operation.parameters.filter((parameter) => !parameters.has(parameterName(components, parameter) ?? ''));
        if (Array.isArray(operation['x-gb-errors'])) operation['x-gb-errors'] = operation['x-gb-errors'].filter((code) => !errors.has(String(code)));
        // A problem response whose every code a later unit brings goes with them: the document describes no status its
        // route does not answer.
        const answered = new Set(strings(operation['x-gb-errors']).map(statusOf));
        const responses = isObject(operation.responses) ? operation.responses : {};
        for (const code of errors) {
            const status = statusOf(code);
            const response = status === undefined ? undefined : responses[status];
            if (status !== undefined && !answered.has(status) && isObject(response) && response.$ref === PROBLEM_RESPONSE) delete responses[status];
        }
        if (later.some((since) => since.sessionUse === true)) delete operation['x-gb-session-use'];
        if (later.some((since) => since.proof === true)) operation['x-gb-proof'] = 'none';
        const body = later.flatMap((since) => strings(since.requestBody));
        if (body.length > 0) {
            const content = (operation.requestBody as JsonObject | undefined)?.content as JsonObject | undefined;
            const media = content?.['application/json'] as JsonObject | undefined;
            if (media === undefined) throw new ProjectionRefused(`${String(operation.operationId)} has no JSON body to project`);
            withoutProperties(owner, media.schema, body, `${String(operation.operationId)}'s body`);
        }
        for (const since of later) {
            for (const [status, names] of Object.entries(isObject(since.responses) ? since.responses : {})) {
                const response = (operation.responses as JsonObject)[status] as JsonObject | undefined;
                const media = (response?.content as JsonObject | undefined)?.['application/json'] as JsonObject | undefined;
                if (media === undefined) throw new ProjectionRefused(`${String(operation.operationId)} has no JSON answer at ${status} to project`);
                withoutProperties(owner, media.schema, strings(names), `${String(operation.operationId)}'s ${status}`);
            }
        }
        return operation;
    });
    return { ...structuredClone(document), built: [...units], operations: projected, components };
}
