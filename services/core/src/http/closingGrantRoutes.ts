// The routes of a project's closing grants: createClosingGrant, listClosingGrants and deleteClosingGrant, each a handler the composition
// serves on the public listener (application.ts), in the order of every administration's route (administrationRoute.ts): the bearer and the
// request's proof, a creation's Idempotency-Key and body, before any statement; a write's caller read first (admittedWriter), then its one
// statement, the caller read again behind their lock (repositories/closingGrants.ts); a list's one statement. A creation's refusals of what
// it names, in their order: an app that is none of the project's, then a key that is the lineage of none of its keys, each by its places in
// writerPositions; then its type or its Space. Asked again with its key and the same request, a creation answers the grant it made while it
// stands, another request under the key 422 (administrationOperation.ts, the fingerprint); a deletion asked again finds none, 404.

import { randomBytes } from 'node:crypto';
import { WRITERS_MOST } from '../../../../packages/masker-wire/src/index.ts';
import { CLOSING_GRANT_ID, ClosingGrantCreate } from '../../../../packages/surface/src/index.ts';
import { AdministrationReadFailure } from '../repositories/administration.ts';
import {
    ClosingGrantStoreFailure, createClosingGrant, deleteClosingGrant, listClosingGrants, readClosingGrantOperation, type ClosingGrant,
} from '../repositories/closingGrants.ts';
import { idempotencyKeyDigest, operationFingerprint, readIdempotencyKey } from './administrationOperation.ts';
import { admittedWriter, callerRefused, provenRequest, refusedUnread, type AdministrationRouteOptions } from './administrationRoute.ts';
import { statementFailure, thrown } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import type { Handler, RouteAnswer } from './server.ts';

/**
 * The most bytes a creation's body may hold: WRITERS_MOST writers of 28 characters, a type's id of 28 and a Space's of 30, each character,
 * its members' names' among them, written as six, under 4 KiB.
 */
export const CLOSING_GRANT_BODY_LIMIT_BYTES = 4 * 1024;

/** Twice the structure of a creation's largest body, { writers: [ids], typeId, spaceId }: the root, its two containers and a value a comma. */
const CLOSING_GRANT_STRUCTURE = twice({ depth: 2, values: WRITERS_MOST + 4, keys: 3 });

/** A new grant's id: 'grt_' and 24 lowercase hex from the CSPRNG, the surface's CLOSING_GRANT_ID. */
export function mintGrantId(): string {
    return `grt_${randomBytes(12).toString('hex')}`;
}

/** A grant as the surface's ClosingGrant writes it. */
const grantAnswer = (grant: ClosingGrant): Record<string, unknown> => ({
    grantId: grant.grantId, writers: [...grant.writers], typeId: grant.typeId, spaceId: grant.spaceId, grantedBy: grant.grantedBy,
    grantedAt: grant.grantedAt.toISOString(),
});

/** A statement's failure as a route answers it. */
function failed(error: unknown): RouteAnswer {
    if (error instanceof ClosingGrantStoreFailure || error instanceof AdministrationReadFailure) return statementFailure(error.name, error.code);
    return thrown(error);
}

/** The places of the writers of one kind among those a creation found none of the project's, or null for none. */
function placesOf(absent: ReadonlyArray<{ readonly writer: string; readonly place: number }>, kind: 'app_' | 'key_'): number[] | null {
    const places = absent.filter((a) => a.writer.startsWith(kind)).map((a) => a.place);
    return places.length === 0 ? null : places;
}

/** The routes of a project's closing grants, by operationId. */
export function createClosingGrantRoutes(options: AdministrationRouteOptions): Readonly<Record<'createClosingGrant' | 'listClosingGrants' | 'deleteClosingGrant', Handler>> {
    const createRoute: Handler = {
        bodyLimitBytes: CLOSING_GRANT_BODY_LIMIT_BYTES,
        bodyStructure: CLOSING_GRANT_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const key = readIdempotencyKey(request.headers);
            if (!key.ok) return refused(key.reason);
            const parsed = ClosingGrantCreate.safeParse(request.body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, request.body ?? {}), 'invalid_body');
            const body = parsed.data;
            if (new Set(body.writers).size !== body.writers.length) return invalidRequest([{ path: '/writers', code: 'writer_twice', message: 'Each writer once' }], 'invalid_body');
            if ((body.typeId === undefined) === (body.spaceId === undefined)) {
                return invalidRequest([{ path: '', code: 'one_scope', message: 'One scope: a typeId or a spaceId' }], 'invalid_body');
            }
            const projectId = request.params.projectId as string;
            const typeId = body.typeId ?? null;
            const spaceId = body.spaceId ?? null;
            const operation = {
                keyDigest: idempotencyKeyDigest(key.key), fingerprint: operationFingerprint('createClosingGrant', [projectId, [...body.writers], typeId, spaceId]),
            };
            try {
                const allowed = await admittedWriter(proven, projectId);
                if ('answer' in allowed) return allowed.answer;
                const creation = await createClosingGrant(proven.db, proven.proof, {
                    grantId: mintGrantId(), projectId, writers: body.writers, typeId, spaceId, at: proven.at, operation,
                });
                const refusal = callerRefused(creation.caller, 'admin');
                if (refusal !== null) return refusal;
                if (creation.created !== null) return { status: 201, body: grantAnswer(creation.created) };
                let named = creation.named;
                // Nothing written, nothing refused, and no grant of the operation on this snapshot: a creation of it committed while this
                // one waited, read again with its caller, which answers first.
                if (named === null && creation.absent.length === 0 && creation.scope) {
                    const again = await readClosingGrantOperation(proven.db, proven.proof, projectId, allowed.caller.session.subject, operation.keyDigest);
                    const changed = callerRefused(again.caller, 'admin');
                    if (changed !== null) return changed;
                    if (again.named === null) return refused('idempotency_key_reused');
                    named = again.named;
                }
                // The fingerprint covers the project: an operation of another project's grant is another request.
                if (named !== null) {
                    if (named.fingerprint !== operation.fingerprint) return refused('idempotency_key_reused');
                    return { status: 201, body: grantAnswer(named.grant), outcome: { repeated: true } };
                }
                const apps = placesOf(creation.absent, 'app_');
                if (apps !== null) return refused('app_not_found', { writerPositions: apps });
                const keys = placesOf(creation.absent, 'key_');
                if (keys !== null) return refused('key_not_found', { writerPositions: keys });
                return refused(typeId === null ? 'space_not_found' : 'type_not_found');
            } catch (error) {
                return failed(error);
            }
        },
    };

    const listRoute: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const after = request.query.cursor ?? null;
            if (after !== null && !CLOSING_GRANT_ID.test(after)) return invalidRequest([{ in: 'query', name: 'cursor', code: 'malformed_parameter' }]);
            const limit = request.query.limit === undefined ? 25 : Number(request.query.limit);
            try {
                const page = await listClosingGrants(proven.db, proven.proof, request.params.projectId as string, after, limit + 1);
                const refusal = callerRefused(page.caller, 'any');
                if (refusal !== null) return refusal;
                const grants = page.grants ?? [];
                const shown = grants.slice(0, limit);
                return { status: 200, body: { data: shown.map(grantAnswer), nextCursor: grants.length > limit ? shown.at(-1)?.grantId ?? null : null }, outcome: { rows: shown.length } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    const deleteRoute: Handler = {
        bodyLimitBytes: 0,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const projectId = request.params.projectId as string;
            try {
                const allowed = await admittedWriter(proven, projectId);
                if ('answer' in allowed) return allowed.answer;
                const deletion = await deleteClosingGrant(proven.db, proven.proof, projectId, request.params.grantId as string);
                const refusal = callerRefused(deletion.caller, 'admin');
                if (refusal !== null) return refusal;
                return deletion.deleted ? { status: 204, outcome: { rows: 1 } } : refused('closing_grant_not_found');
            } catch (error) {
                return failed(error);
            }
        },
    };

    return Object.freeze({ createClosingGrant: createRoute, listClosingGrants: listRoute, deleteClosingGrant: deleteRoute });
}
