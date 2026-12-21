// POST /v1/sessions/current/rotations, a session's client key rotated (packages/surface/src/operations/sessions.ts, rotateClientKey): its
// two proofs in its body, `x-gb-proof body-c9`, and no GB-Request-Proof, the one route of the core bound with none. The bearer by its
// shape, from its headers; the body counted, then parsed; both proofs verified in memory (packages/seal/src/rotationProof.ts), before the
// ONE STATEMENT, 2 ROUND TRIPS: the UPDATE on the old key's thumbprint moves the row to the new key, the old one its previous for 65 s for
// the envelopes sealed before, one previous at a time. The old key not the row's is the uniform 401, its reason client_proof_invalid in
// the outcome, so that the thief of a bearer learns nothing of its session; rotation_requires_old_key_proof is the request's own lack.
// Left open: a thief with the old key rotates as its holder does until a new authentication (closeCompromise); a captured rotation moves
// again a row come back to the key it names as the old; and one asked again after its lost 204 is that 401, the client reading its key
// under the new one (docs/architecture/formats/client.md).

import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { configuredOrigins, verifyRotationProofs } from '../../../../packages/seal/src/index.ts';
import { ClientKeyRotationRead } from '../../../../packages/surface/src/index.ts';
import { PostgresSessionStore, SessionStoreFailure } from '../repositories/authenticationSessions.ts';
import { createSessionReader } from '../session/sessions.ts';
import { refusedBearer, refusedProof, refusedRotation, statementFailure, thrown, unauthorized } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { invalidRequest, schemaIssues } from './problem.ts';
import { presentedBearer } from './requestHeaders.ts';
import type { Handler, RouteAnswer } from './server.ts';

/** The most bytes a rotation's body may hold: two proofs of a few hundred bytes each, and a key. */
export const ROTATION_BODY_LIMIT_BYTES = 16 * 1024;

/**
 * The most structure a rotation's body may hold, twice its one valid shape's: { newClientKey: { kty, crv, x, y }, oldKeyProof,
 * newKeyProof } -- two levels, eight values as bodyStructure.ts counts them, seven keys.
 */
export const ROTATION_BODY_STRUCTURE = twice({ depth: 2, values: 8, keys: 7 });

export type RotationRouteOptions = {
    /** The product's client: each request reads through its own, ended with the request. */
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The configured public origins, held to their canonical form when the route is made. */
    readonly origins: readonly string[];
    /** Epoch milliseconds, the one clock of the proofs' window and of the overlap: `Date.now` unless given. */
    readonly now?: () => number;
};

/** The rotation's route, rotateClientKey. */
export function createRotationRoute(options: RotationRouteOptions): Handler {
    const origins = configuredOrigins(options.origins);
    const now = options.now ?? Date.now;
    return Object.freeze({
        bodyLimitBytes: ROTATION_BODY_LIMIT_BYTES,
        bodyStructure: ROTATION_BODY_STRUCTURE,
        refuseUnread: refusedBearer,
        async handle({ method, target, headers, body, signal }): Promise<RouteAnswer> {
            const early = refusedBearer(headers);
            if (early !== null) return early;
            const bearer = presentedBearer(headers) as string;
            const parsed = ClientKeyRotationRead.safeParse(body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, body ?? {}), 'invalid_body');
            const at = now();
            const verdict = verifyRotationProofs(parsed.data, { method, target, bearer }, origins, at);
            if (!verdict.ok) {
                return verdict.refusal === 'client_proof_stale' || verdict.refusal === 'client_proof_invalid' ? refusedProof(verdict.refusal, at) : refusedRotation(verdict.refusal);
            }
            const reader = createSessionReader({ store: new PostgresSessionStore(options.database.forRequest(signal)), now: () => at });
            let rotation;
            try {
                rotation = await reader.rotate(bearer, verdict.oldThumbprint, { jwk: verdict.newKey, thumbprint: verdict.newThumbprint });
            } catch (error) {
                return error instanceof SessionStoreFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (rotation === null) return unauthorized('malformed_bearer');
            if (!rotation.rotated) return unauthorized(rotation.reason);
            return { status: 204, outcome: { kind: 'session' } };
        },
    });
}
