// What a suite expects of a refusal, and the check every refusal of the listeners is held to: a problem of the table
// (packages/surface/src/problems.ts), application/problem+json, a body the declared Problem schema takes, the table's
// code at its status with the table's members, and a code its operation declares or one of the boundary's own
// (BOUNDARY_CODES); or, where the operation's declaration answers its refusals of that status in a form of its own --
// OAuth's, an authorization server's endpoint (packages/surface/src/operations/oauth.ts) --, JSON that form's schema takes,
// by the declaration and never by a route's say. The harness holds every answer of 400 and more to it
// (services/core/src/http/testing/harness.ts), and a suite builds the body it expects with `refusal`, the one place that
// spells a problem out.

import { BOUNDARY_CODES, PROBLEMS, Problem, SURFACE, describe, problemOf, type ProblemCode } from '../../../../../packages/surface/src/index.ts';
import { isObject, resolverOf, validate, type Json, type Resolver } from '../../../../../packages/surface/src/jsonSchema.ts';
import type { ProblemExtras } from '../problem.ts';
import { servedDeclaration } from '../surface.ts';

/** A listener of the core's: the public plane's, or the internal one's. */
export type Listener = 'public' | 'internal';

/** The problem a refusal of `code` answers, with its extras: what a suite expects of a refusal's body. */
export function refusal(code: ProblemCode, extras: ProblemExtras = {}): Record<string, unknown> {
    return { ...problemOf(code), ...extras };
}

type ServedOperation = {
    readonly operationId: string; readonly method: string; readonly plane: string; readonly segments: readonly (string | null)[]; readonly errors: readonly string[]; readonly proof: string;
    /** The statuses whose refusals its declaration answers in a form of its own, JSON of a schema, with how to resolve it. */
    readonly forms: ReadonlyMap<number, { readonly schema: Json; readonly resolve: Resolver }>;
};

/** An operation's template as segments, a parameter's null; its declared codes, its proof and its refusals' own forms. */
const shapeOf = (resolve: Resolver) => (o: Record<string, unknown>): ServedOperation => ({
        operationId: String(o.operationId),
        method: String(o.method).toUpperCase(),
        plane: String(o['x-gb-plane']),
        segments: String(o.path).split('/').slice(1).map((part) => (/^\{[A-Za-z]+\}$/.test(part) ? null : part)),
        errors: Array.isArray(o['x-gb-errors']) ? o['x-gb-errors'].map(String) : [],
        proof: String(o['x-gb-proof']),
        forms: new Map(Object.entries(isObject(o.responses as Json) ? o.responses as Record<string, Json> : {}).flatMap(([status, response]) => {
            const json = isObject(response) && isObject(response.content) ? response.content['application/json'] : undefined;
            return Number(status) >= 400 && isObject(json) && json.schema !== undefined ? [[Number(status), { schema: json.schema, resolve }] as const] : [];
        })),
});

/**
 * The operations the core's two listeners serve, each with its path's template as segments, a parameter's null: the edge's plane, whose
 * paths the core's share, is the masker's, and its refusals its own world's to hold (tools/edge/testing/world.ts).
 */
const SERVED_DOCUMENT = servedDeclaration();
const SERVED: readonly ServedOperation[] = (SERVED_DOCUMENT.operations as Array<Record<string, unknown>>)
    .filter((o) => o['x-gb-stability'] !== 'planned' && o['x-gb-plane'] !== 'edge').map(shapeOf(resolverOf(SERVED_DOCUMENT as unknown as Json)));

/** The operations served whose template a path fits, its query left out. */
function servedAt(path: string): ServedOperation[] {
    const parts = path.split(/[?#]/)[0].replace(/(.)\/$/, '$1').split('/').slice(1);
    return SERVED.filter((o) => o.segments.length === parts.length && o.segments.every((s, i) => s === null ? parts[i].length > 0 : s === parts[i]));
}

/** Whether the operation at this method and path declares a request's proof: what a client that holds a key signs for. HEAD is its GET's. */
export function declaresRequestProof(method: string, path: string): boolean {
    return servedAt(path).some((o) => o.method === (method === 'HEAD' ? 'GET' : method) && o.proof === 'request');
}

/** The listener a path goes to: the internal one for an internal operation's path, the public one for any other. */
export function listenerOf(path: string): Listener {
    return servedAt(path).some((o) => o.plane === 'internal') ? 'internal' : 'public';
}

/**
 * The declaration a suite's own listener of operations built serves: the arrival's operations named, each served on `plane` as it is
 * declared, nothing else -- the boundary's forms on their real declarations, beside handlers of the suite's. An id that names none is the
 * suite's mistake, and so is a planned one, which no listener serves.
 */
export function builtSurface(operationIds: readonly string[], plane: 'core' | 'internal' = 'core'): ReturnType<typeof describe> {
    const arrival = describe(SURFACE);
    const operations = (arrival.operations as Array<Record<string, unknown>>).filter((o) => operationIds.includes(String(o.operationId)));
    for (const id of operationIds) {
        const operation = operations.find((o) => o.operationId === id);
        if (operation === undefined || operation['x-gb-plane'] !== plane || operation['x-gb-stability'] === 'planned') {
            throw new TypeError(`${id} is no operation built on the ${plane} plane: a suite's own listener serves those alone`);
        }
    }
    return { ...arrival, operations: structuredClone(operations) as never };
}

/**
 * Throws unless a refusal is a problem of the table, as every refusal of the listeners is: its media type, the declared
 * schema, the table's code at its status with the table's members, and a code its operation declares or the boundary's.
 */
export function checkRefusal(method: string, path: string, status: number, contentType: string | null, body: unknown): void {
    if (contentType === null && (body === undefined || body === '')) return;
    const where = `${method} ${path} answered ${status}`;
    const form = servedAt(path).find((o) => o.method === (method === 'HEAD' ? 'GET' : method))?.forms.get(status);
    if (form !== undefined) {
        if (contentType !== 'application/json; charset=utf-8') throw new Error(`${where} as ${String(contentType)}, not the JSON of the form its operation declares`);
        const issues = validate(body as Json, form.schema, form.resolve);
        if (issues.length > 0) throw new Error(`${where}, a body its operation's declared form refuses: ${JSON.stringify(body)} (${issues.join('; ')})`);
        return;
    }
    if (contentType !== 'application/problem+json') throw new Error(`${where} as ${String(contentType)}, not application/problem+json`);
    const parsed = Problem.safeParse(body);
    if (!parsed.success) throw new Error(`${where}, a body the Problem schema refuses: ${JSON.stringify(body)}`);
    const code = parsed.data.code;
    if (!Object.prototype.hasOwnProperty.call(PROBLEMS, code)) throw new Error(`${where}, a code out of the table: ${code}`);
    const known = problemOf(code as ProblemCode);
    for (const member of ['type', 'title', 'status', 'action', 'retryable', 'nextStep'] as const) {
        if ((parsed.data as Record<string, unknown>)[member] !== known[member]) throw new Error(`${where}: ${member} ${JSON.stringify((parsed.data as Record<string, unknown>)[member])} is not the table's for ${code}`);
    }
    if (status !== known.status) throw new Error(`${where} for ${code}, whose status is ${known.status}`);
    const operation = servedAt(path).find((o) => o.method === method);
    const allowed = new Set<string>([...BOUNDARY_CODES, ...(operation?.errors ?? [])]);
    if (!allowed.has(code)) throw new Error(`${where} with ${code}, which ${operation?.operationId ?? 'no operation'} does not declare`);
}
