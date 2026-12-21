// GET /v1/projects, listProjects: the discovery of the workspaces (packages/surface/src/operations/sessions.ts), a handler factory the
// composition serves on the public listener. THE ORDER: the bearer, of a session's shape (answers.ts, refusedBearer); the request's proof
// verified in memory (requestProof.ts); the page asked for, `?limit` 1 to 100, 25 unless given, and `?cursor`, opaque, held to their
// declared schemas by the boundary (server.ts) -- a cursor this route did not write is 400 invalid_request, invalid_cursor --; then ONE
// STATEMENT, two round trips: the session the proof's key holds, either use, and the page of the projects its subject may see, each with
// its role, who administers it and its masking profile (repositories/discovery.ts). No live session: 401; no project seen: an empty page.
// THE CURSOR names the page's last project, which the next page starts after: base64url of the project's id behind a version's mark, which
// a client reads as nothing; asked by another caller, it starts that caller's page after the same id.

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { MINTED_PROJECT_ID } from '../../../../packages/seal/src/index.ts';
import { DiscoveryReadFailure, discoverProjects, type DiscoveredProject } from '../repositories/discovery.ts';
import type { SessionReader } from '../session/sessions.ts';
import { refusedBearer, statementFailure, thrown, unauthorized } from './answers.ts';
import { invalidRequest } from './problem.ts';
import type { RequestProofVerifier } from './requestProof.ts';
import { presentedBearer } from './requestHeaders.ts';
import type { Handler, RouteAnswer } from './server.ts';

/** A page's length when the request asks for none: the surface's default of ?limit. */
export const DISCOVERY_PAGE_DEFAULT = 25;

/** The mark of the cursor's form, before the project's id. */
const CURSOR_MARK = 'p1:';

/** The cursor after `projectId`. */
export function cursorAfter(projectId: string): string {
    return Buffer.from(`${CURSOR_MARK}${projectId}`, 'utf8').toString('base64url');
}

/** The project's id a cursor names, or null for a text this route never wrote. */
export function readCursor(cursor: string): string | null {
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
    const text = Buffer.from(cursor, 'base64url').toString('utf8');
    if (!text.startsWith(CURSOR_MARK) || cursorAfter(text.slice(CURSOR_MARK.length)) !== cursor) return null;
    const projectId = text.slice(CURSOR_MARK.length);
    return MINTED_PROJECT_ID.test(projectId) ? projectId : null;
}

/** A project as the discovery answers it. */
function projectOf(project: DiscoveredProject): Record<string, unknown> {
    return {
        projectId: project.projectId, name: project.name, role: project.role, status: project.status, ownerId: project.ownerId,
        administrators: project.administeredBy, recordExtraction: project.recordExtraction, masking: project.masking, createdAt: project.createdAt.toISOString(),
    };
}

export type DiscoveryRouteOptions = {
    /** The product's client: each request reads through its own, ended with the request. */
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The session layer's: the proof the statement carries. */
    readonly reader: Pick<SessionReader, 'prove'>;
    /** The request proof's verifier, the composition's. */
    readonly verifyRequestProof: RequestProofVerifier;
};

/** The discovery's route, listProjects. */
export function createDiscoveryRoute(options: DiscoveryRouteOptions): Handler {
    const { database, reader } = options;
    return Object.freeze({
        bodyLimitBytes: 0,
        refuseUnread: refusedBearer,
        async handle({ method, target, headers, query, signal }): Promise<RouteAnswer> {
            const early = refusedBearer(headers);
            if (early !== null) return early;
            const bearer = presentedBearer(headers) as string;
            const verified = options.verifyRequestProof({ method, target, headers, bearer });
            if ('refusal' in verified) return verified.refusal;
            const limit = query.limit === undefined ? DISCOVERY_PAGE_DEFAULT : Number(query.limit);
            const after = query.cursor === undefined ? null : readCursor(query.cursor);
            if (after === null && query.cursor !== undefined) return invalidRequest([{ in: 'query', name: 'cursor', code: 'invalid_cursor' }]);
            const proof = reader.prove(bearer, verified.thumbprint);
            if (proof === null) return unauthorized('malformed_bearer');
            let read;
            try {
                read = await discoverProjects(database.forRequest(signal), proof, { after, limit });
            } catch (error) {
                return error instanceof DiscoveryReadFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (read.session === null) return unauthorized(read.reason);
            const last = read.projects.at(-1);
            return {
                status: 200,
                body: { data: read.projects.map(projectOf), nextCursor: read.more && last !== undefined ? cursorAfter(last.projectId) : null },
                outcome: { rows: read.projects.length },
            };
        },
    });
}
