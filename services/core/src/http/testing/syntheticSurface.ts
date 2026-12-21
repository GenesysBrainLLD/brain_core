// A surface of a suite's own, in the declaration's JSON form (packages/surface/src/describe.ts), for the boundary under
// test with routes of the suite's (services/core/src/http/server.test.ts): each operation its id, its method, its path,
// its plane and stability, its parameters with the schema each is held to -- a string's pattern, or a schema whole --, and
// its fields; the Problem the surface declares, which the boundary holds every refusal's members to.

import type { DeclarationDocument, Json } from '../../../../../packages/surface/src/index.ts';
import { servedDeclaration } from '../surface.ts';

export type SyntheticParameter = {
    readonly name: string;
    readonly in: 'path' | 'query' | 'header';
    /** The pattern of a string's schema; none, any string. */
    readonly pattern?: string;
    /** The parameter's schema whole, in place of a string's held to `pattern`. */
    readonly schema?: Json;
    /** A path's parameter is required, any other not, unless given. */
    readonly required?: boolean;
};

export type SyntheticOperation = {
    readonly operationId: string;
    readonly method: string;
    readonly path: string;
    /** 'core' unless given. */
    readonly plane?: 'core' | 'internal';
    /** 'preview' unless given; a 'planned' operation is not served. */
    readonly stability?: string;
    readonly parameters?: readonly SyntheticParameter[];
    /** x-gb-fields: what ?fields= may name. */
    readonly fields?: readonly string[];
};

/** The surface `operations` declare, with the served declaration's Problem. */
export function syntheticSurface(operations: readonly SyntheticOperation[]): DeclarationDocument {
    const served = servedDeclaration() as { components: { schemas: { Problem: Json } } };
    return {
        components: { schemas: { Problem: served.components.schemas.Problem }, parameters: {} },
        operations: operations.map((o) => ({
            operationId: o.operationId,
            method: o.method.toLowerCase(),
            path: o.path,
            'x-gb-plane': o.plane ?? 'core',
            'x-gb-stability': o.stability ?? 'preview',
            parameters: (o.parameters ?? []).map((p) => ({
                name: p.name, in: p.in, required: p.required ?? p.in === 'path',
                schema: p.schema ?? { type: 'string', ...(p.pattern === undefined ? {} : { pattern: p.pattern }) },
            })),
            ...(o.fields === undefined ? {} : { 'x-gb-fields': [...o.fields] }),
        })),
    };
}
