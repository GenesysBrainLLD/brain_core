// POST /v1/edge-tokens: a `gbe_` of the REST edge's audience minted from the bound session that asks, its child, for a `curl` of the same
// person, 15 minutes at most and never past its mother, through whom every admission reads it
// (packages/surface/src/operations/sessions.ts, createEdgeToken; services/core/src/repositories/edgeCredential.ts). From the headers alone:
// no bearer or none of a session's shape, 401 unauthorized; an edge credential, 401 unbound_credential_edge_only; an API key, 403
// edge_token_requires_session before its proof and any statement, a key's child going to whoever repeated its signed request first; no
// proof, 401 client_proof_missing. Then the proof in memory (requestProof.ts), whose `bh` covers the body; the body, 1 KiB, `{ replyKey }`
// alone, the key held to its grammar BEFORE ANY STATEMENT (packages/seal/src/gbcrep.ts), 400 reply_key_invalid, the client's ES256 key
// among those refused; then ONE STATEMENT, 2 ROUND TRIPS (repositories/edgeTokens.ts), a bearer without its key the uniform 401, an
// administrator's session 403 data_session_required. 201 `{ reply }`, no-store, encrypted for the reply key (gbcrep/1), never the `gbe_` in
// clear: a captured request repeated mints a child it cannot open. No Idempotency-Key; the core keeps the `gbe_`'s digest.

import type { IncomingHttpHeaders } from 'node:http';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { encryptReply, readReplyKey } from '../../../../packages/seal/src/index.ts';
import { ReplyKeyBodyRead } from '../../../../packages/surface/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { isApiKeyBearer } from '../keys/apiKeys.ts';
import { SessionStoreFailure } from '../repositories/authenticationSessions.ts';
import { mintEdgeChild } from '../repositories/edgeTokens.ts';
import type { SessionReader } from '../session/sessions.ts';
import { refusedBearer, statementFailure, thrown, unauthorized } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import { REQUEST_PROOF_HEADER, refusedNoRequestProof, type RequestProofVerifier } from './requestProof.ts';
import { EDGE_CREDENTIAL_PREFIX, presentedBearer } from './requestHeaders.ts';
import type { Handler, RouteAnswer } from './server.ts';

/** The operation the reply answers, its `op`. */
const OPERATION_ID = 'createEdgeToken';

/** The most bytes the body may hold: a reply key of some 126 bytes and its member's name. */
export const EDGE_TOKEN_BODY_LIMIT_BYTES = 1024;

/** The most structure the body may hold, twice its one valid shape's: { replyKey: { kty, crv, x, y } } -- two levels, six values, five keys. */
export const EDGE_TOKEN_BODY_STRUCTURE = twice({ depth: 2, values: 6, keys: 5 });

export type EdgeTokenRouteOptions = {
    /** The product's client: each request reads through its own, ended with the request. */
    readonly database: Pick<DatabaseHandle, 'forRequest'>;
    /** The session layer's read interface: its proof alone, which the mint's statement carries, at the layer's instant. */
    readonly reader: Pick<SessionReader, 'prove'>;
    /** The request proof's verifier, the composition's. */
    readonly verifyRequestProof: RequestProofVerifier;
};

/** What the route refuses from its headers alone, before the body: an API key first, which is of no session's shape. */
function refusedUnread(headers: IncomingHttpHeaders): RouteAnswer | null {
    const bearer = presentedBearer(headers);
    if (bearer !== null && isApiKeyBearer(bearer)) return refused('edge_token_requires_session');
    return refusedBearer(headers) ?? refusedNoRequestProof(headers);
}

/** The edge token's route, createEdgeToken. */
export function createEdgeTokenRoute(options: EdgeTokenRouteOptions): Handler {
    const { database, reader } = options;
    return Object.freeze({
        bodyLimitBytes: EDGE_TOKEN_BODY_LIMIT_BYTES,
        bodyStructure: EDGE_TOKEN_BODY_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle({ method, target, headers, body, bytes, signal }): Promise<RouteAnswer> {
            const early = refusedUnread(headers);
            if (early !== null) return early;
            const bearer = presentedBearer(headers) as string;
            const verified = options.verifyRequestProof({ method, target, headers, bearer, ...(bytes === undefined ? {} : { bytes }) });
            if ('refusal' in verified) return verified.refusal;
            const read = ReplyKeyBodyRead.safeParse(body ?? {});
            if (!read.success) return invalidRequest(schemaIssues(read.error.issues, body ?? {}), 'invalid_body');
            const replyKey = readReplyKey(read.data.replyKey, verified.thumbprint);
            if (replyKey === null) return refused('reply_key_invalid');
            const proof = reader.prove(bearer, verified.thumbprint);
            if (proof === null) return unauthorized('malformed_bearer');
            const token = `${EDGE_CREDENTIAL_PREFIX}${mintBearerSecret()}`;
            let minted;
            try {
                minted = await mintEdgeChild(database.forRequest(signal), { mother: proof, tokenHash: bearerSecretHash(token) });
            } catch (error) {
                return error instanceof SessionStoreFailure ? statementFailure(error.name, error.code) : thrown(error);
            }
            if (!minted.minted) return minted.reason === 'admin_session' ? refused('data_session_required') : unauthorized(minted.reason);
            const reply = encryptReply({
                replyKey, operationId: OPERATION_ID, proof: String(headers[REQUEST_PROOF_HEADER]),
                plaintext: JSON.stringify({ token, expiresAt: minted.expiresAt.toISOString(), audience: 'edge-rest' }),
            });
            return { status: 201, body: { reply }, outcome: { minted: minted.sessionId } };
        },
    });
}
