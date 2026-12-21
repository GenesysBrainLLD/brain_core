// What a request's headers name, with nothing read yet: the credential it presents, and the one Space a write of the internal plane
// names. THE CREDENTIAL is `Authorization: Bearer <bearer>`, the scheme in any case and one space or more after it (RFC 7235,
// RFC 6750); its bearer is a session's or a key's, read by its shape (services/core/src/session/sessions.ts, `prove`), and a
// provider's token presented there is none: the request is answered 401, as a session that ended is. THE SCOPE of a write is
// `x-memory-project-id` and `x-memory-cluster-id`, the Space held to the domain's rule, the kernel's one copy (normalizeReadScope).
// HTTP takes the spaces and tabs around a header's value off before any of this; a header sent twice is one value, Node's, its
// two values joined with ', '.

import type { IncomingHttpHeaders } from 'node:http';
import { normalizeReadScope } from '../../../../packages/kernel-authorization/src/index.ts';
import { BEARER_AUTHORIZATION, BEARER_PREFIXES } from '../../../../packages/masker-wire/src/index.ts';

/** One header's value: the text Node joined, an empty one read as none. */
function headerOf(headers: IncomingHttpHeaders, name: string): string | undefined {
    const value = headers[name];
    const text = Array.isArray(value) ? value[0] : value;
    return text === undefined || text === '' ? undefined : text;
}

const BEARER = BEARER_AUTHORIZATION;

/**
 * What an edge credential starts with (packages/surface/src/declaration.ts, edgeToken): unbound, it holds at the edge
 * alone, and the core refuses it on sight with a code of its own, decided from the request alone
 * (services/core/src/http/answers.ts, refusedBearer). Its mints take the prefix from here.
 */
export const EDGE_CREDENTIAL_PREFIX = BEARER_PREFIXES.edge;

/** The bearer the request presents, or null when it presents none: no Authorization header, or one of another scheme. */
export function presentedBearer(headers: IncomingHttpHeaders): string | null {
    const value = headerOf(headers, 'authorization');
    return value === undefined ? null : BEARER.exec(value)?.[1] ?? null;
}

/** The headers of a scope, as an issue names them. */
export type ScopeHeader = 'x-memory-project-id' | 'x-memory-cluster-id' | 'x-memory-cluster-ids';

/** Why the headers name no Space to write into: each a 400, an issue of invalid_request, of the header it names. */
export type WriteScopeRefusal = 'no_project' | 'no_scope' | 'one_space_a_write' | 'malformed_space_id';

export type WriteScopeHeaders =
    | { readonly ok: true; readonly projectId: string; readonly clusterId: string }
    | { readonly ok: false; readonly reason: WriteScopeRefusal; readonly header: ScopeHeader };

/**
 * The project and the one Space a write names: `x-memory-project-id` and `x-memory-cluster-id`, the Space held to the
 * domain's rule of a Space's id, as a read's are (normalizeReadScope). A write names one Space: `x-memory-cluster-ids`, a
 * list, is refused, for a write admitted on a list and written into one Space is admitted on the others it never touches.
 */
export function readWriteScopeHeaders(headers: IncomingHttpHeaders): WriteScopeHeaders {
    const projectId = headerOf(headers, 'x-memory-project-id');
    if (projectId === undefined) return { ok: false, reason: 'no_project', header: 'x-memory-project-id' };
    if (headerOf(headers, 'x-memory-cluster-ids') !== undefined) return { ok: false, reason: 'one_space_a_write', header: 'x-memory-cluster-ids' };
    const clusterId = headerOf(headers, 'x-memory-cluster-id');
    if (clusterId === undefined) return { ok: false, reason: 'no_scope', header: 'x-memory-cluster-id' };
    const scope = normalizeReadScope([clusterId]);
    if (!scope.ok) return { ok: false, reason: scope.reason === 'scope_too_large' ? 'malformed_space_id' : scope.reason, header: 'x-memory-cluster-id' };
    return { ok: true, projectId, clusterId: scope.spaceIds[0] };
}
