// The `route` table: each route a listener of the core serves, read off the composition's source and the declaration the boundary
// compiles its routes from. The composition (services/core/src/http/application.ts) hands each listener its plane and its handlers
// by operationId, a factory's call or the member of that name of what a factory made (`listApps: apps.listApps`); the declaration
// projected on the units built (packages/surface) gives each operation's method, path and plane. A row: the method and the path's
// template, the plane whose listener serves it, the module of the factory that makes the handler, and where the composition binds
// it. As the boundary's construction (services/core/src/http/server.ts) fails the process's start, a handler for an operation the
// declaration does not serve, one on another plane's listener, or a served operation no handler serves fails the generation.
// THE EDGE'S PLANE is the masker's: a row for each edge operation served whose route the edge's table holds at its method
// (services/masker/src/edge/server.ts, ROUTES); one with no route there fails the generation, and so does a route whose segments
// (`:name` for `{name}`) are not its operation's path: the edge matches by the segments, and the row would name a path it does not serve.

import { Node, SyntaxKind, type SourceFile } from 'ts-morph';
import { describe, projectDocument, SURFACE, type DeclarationDocument } from '../../packages/surface/src/index.ts';
import type { Row } from './emit.ts';
import { resolveSpecifier } from './modules.ts';

/** The module that composes the listeners. */
export const COMPOSITION = 'services/core/src/http/application.ts';

/** The module that composes the edge's routes, in the masker: its table, ROUTES. */
export const EDGE_COMPOSITION = 'services/masker/src/edge/server.ts';

type Served = { readonly method: string; readonly path: string; readonly plane: string };

/** The operations the declaration serves, by operationId: its method and its path. */
function servedOperations(declaration: DeclarationDocument): Map<string, Served> {
    const projected = projectDocument(declaration);
    const out = new Map<string, Served>();
    for (const operation of projected.operations as Array<Record<string, unknown>>) {
        if (operation['x-gb-stability'] === 'planned') continue;
        out.set(String(operation.operationId), { method: String(operation.method).toUpperCase(), path: String(operation.path), plane: String(operation['x-gb-plane']) });
    }
    return out;
}

/** The rows of the edge's routes, from its composition's table: each edge operation served, at its route of the same method. */
function edgeRows(edge: SourceFile, served: ReadonlyMap<string, Served>, bound: Set<string>): Row[] {
    const table = edge.getVariableDeclaration('ROUTES')?.getInitializer();
    if (!Node.isArrayLiteralExpression(table)) throw new Error(`${EDGE_COMPOSITION}: ROUTES is no array literal`);
    const rows: Row[] = [];
    for (const element of table.getElements()) {
        if (!Node.isObjectLiteralExpression(element)) throw new Error(`${EDGE_COMPOSITION}:${element.getStartLineNumber()}: a route that is no object literal`);
        const text = (name: string) => {
            const property = element.getProperty(name);
            const value = Node.isPropertyAssignment(property) ? property.getInitializer() : undefined;
            if (value === undefined || !Node.isStringLiteral(value)) throw new Error(`${EDGE_COMPOSITION}:${element.getStartLineNumber()}: a route whose ${name} is no string literal`);
            return value.getLiteralValue();
        };
        const operationId = text('operationId');
        const operation = served.get(operationId);
        if (operation === undefined || operation.plane !== 'edge' || operation.method !== text('method')) continue;
        const property = element.getProperty('segments');
        const list = Node.isPropertyAssignment(property) ? property.getInitializer() : undefined;
        if (!Node.isArrayLiteralExpression(list) || !list.getElements().every((segment) => Node.isStringLiteral(segment))) {
            throw new Error(`${EDGE_COMPOSITION}:${element.getStartLineNumber()}: the route of ${operationId} has segments that are no list of string literals`);
        }
        const segments = list.getElements().map((segment) => (Node.isStringLiteral(segment) ? segment.getLiteralValue().replace(/^:(.+)$/, '{$1}') : ''));
        if (`/${segments.join('/')}` !== operation.path) {
            throw new Error(`${EDGE_COMPOSITION}:${element.getStartLineNumber()}: the route of ${operationId} is /${segments.join('/')}, where the declaration serves it at ${operation.path}`);
        }
        bound.add(operationId);
        rows.push({ method: operation.method, path: operation.path, plane: 'edge', handler_module: EDGE_COMPOSITION, file: EDGE_COMPOSITION, line: element.getStartLineNumber() });
    }
    return rows;
}

/**
 * The rows of the route table, from the composition's source and the edge's (the masker's edge composition, when it is there), of the
 * declaration projected on its units built: the surface's own unless a suite gives another.
 */
export function routeRows(repo: string, sf: SourceFile, aliases: Map<string, string[]>, known: Set<string>, edge?: SourceFile, declaration: DeclarationDocument = describe(SURFACE)): Row[] {
    const served = servedOperations(declaration);
    // The module each identifier the composition imports comes from.
    const origins = new Map<string, string>();
    for (const declaration of sf.getImportDeclarations()) {
        const target = resolveSpecifier(repo, COMPOSITION, declaration.getModuleSpecifierValue(), aliases, known);
        if (target === null) continue;
        for (const named of declaration.getNamedImports()) origins.set((named.getAliasNode() ?? named.getNameNode()).getText(), target);
    }
    // What each const of the composition is made by: the factory its initializer calls, when it calls one by name.
    const made = new Map<string, string>();
    for (const variable of sf.getDescendantsOfKind(SyntaxKind.VariableDeclaration)) {
        const initializer = variable.getInitializer();
        const callee = Node.isCallExpression(initializer) ? initializer.getExpression() : null;
        if (callee !== null && Node.isIdentifier(callee)) made.set(variable.getName(), callee.getText());
    }
    /** The factory that makes a handler: called by name, or the factory of the const whose member of the operation's name it is. */
    const factoryOf = (operationId: string, value: Node | undefined, line: number): string | undefined => {
        if (Node.isCallExpression(value)) {
            const callee = value.getExpression();
            return Node.isIdentifier(callee) ? callee.getText() : undefined;
        }
        if (Node.isPropertyAccessExpression(value) && Node.isIdentifier(value.getExpression())) {
            if (value.getName() !== operationId) throw new Error(`${COMPOSITION}:${line}: ${operationId} is bound to the handler of ${value.getName()}`);
            return made.get(value.getExpression().getText());
        }
        return undefined;
    };
    const rows: Row[] = [];
    const bound = new Set<string>();
    for (const property of sf.getDescendantsOfKind(SyntaxKind.PropertyAssignment)) {
        if (property.getName() !== 'handlers') continue;
        const handlers = property.getInitializer();
        if (!Node.isObjectLiteralExpression(handlers)) throw new Error(`${COMPOSITION}:${property.getStartLineNumber()}: handlers is no object literal`);
        // The plane the listener these handlers are handed to serves: its `plane` beside them, a string literal.
        const listener = property.getParent();
        const planeProperty = Node.isObjectLiteralExpression(listener) ? listener.getProperty('plane') : undefined;
        const planeValue = Node.isPropertyAssignment(planeProperty) ? planeProperty.getInitializer() : undefined;
        if (planeValue === undefined || !Node.isStringLiteral(planeValue)) throw new Error(`${COMPOSITION}:${property.getStartLineNumber()}: handlers handed to no listener of a plane`);
        const plane = planeValue.getLiteralValue();
        for (const entry of handlers.getProperties()) {
            if (!Node.isPropertyAssignment(entry)) throw new Error(`${COMPOSITION}:${entry.getStartLineNumber()}: a handler not bound by name`);
            const operationId = entry.getName();
            const factory = factoryOf(operationId, entry.getInitializer(), entry.getStartLineNumber());
            const module = factory === undefined ? undefined : origins.get(factory);
            if (module === undefined) throw new Error(`${COMPOSITION}:${entry.getStartLineNumber()}: ${operationId}'s handler is made by no factory the composition imports`);
            const operation = served.get(operationId);
            if (operation === undefined) throw new Error(`${COMPOSITION}:${entry.getStartLineNumber()}: a handler for ${operationId}, which the declaration does not serve`);
            if (operation.plane !== plane) throw new Error(`${COMPOSITION}:${entry.getStartLineNumber()}: a handler for ${operationId}, of the ${operation.plane} plane, on the ${plane} plane's listener`);
            bound.add(operationId);
            rows.push({ method: operation.method, path: operation.path, plane, handler_module: module, file: COMPOSITION, line: entry.getStartLineNumber() });
        }
    }
    if (edge !== undefined) rows.push(...edgeRows(edge, served, bound));
    const unbound = [...served.keys()].filter((operationId) => !bound.has(operationId)).sort();
    if (unbound.length > 0) throw new Error(`${COMPOSITION}: the declaration serves ${unbound.join(', ')}, which no handler of the composition serves`);
    return rows;
}
