// The sessions and the credentials: the exchange of a provider's token for a session and what it answers, the rotation of a client's
// key, an edge token a session mints, and what a caller learns of its own credential. The projects it may name are projects.ts's.
//
// THE EXCHANGE'S BODY. SessionExchangeBound binds the session to a client's key (clientKey, nonceSalt, proof) and may ask the closure
// of a compromise (closeCompromise); SessionExchange, the one declared and served, extends it with the session's `use`, one copy of
// each field. services/core/src/http/listeners.test.ts holds the served document's body to the two, and
// packages/surface/src/surface.test.ts the projection of a declaration where `use` is not built to the first alone.

import { z, annotate, annotatedRef, component } from '../zod.ts';
import { EXIT_FAMILIES, type ExitFamily } from '../../../masker-wire/src/index.ts';
import { FamilyExit, NameRelease, Operation, PublicJwk } from './common.ts';

/**
 * The exchange's body as it is built: the identity provider's token, and the client's key it commits to. The route reads its
 * members in its own order (services/core/src/http/authenticationExchange.ts, ExchangeBodyRead): a body with no key is 400
 * exchange_key_required and a key out of its grammar exchange_proof_invalid, neither this schema's invalid_request.
 */
export const SessionExchangeBound = z.strictObject({
    providerToken: annotate(z.string().min(1), { description: "The identity provider's token, presented once, at a sign-in." }),
    clientKey: annotatedRef(PublicJwk, { description: "The client's key the session is bound to." }),
    nonceSalt: annotate(z.string(), { description: '16 bytes in base64url: the commitment to the key, in the nonce of the OIDC exchange.' }),
    proof: annotate(z.string(), { description: "The key's ES256 JWS over the canonical { htm, htu, iat, ath, closure? }, ath the SHA-256 of the provider's token, closure the text compromise exactly when the body asks for the closure." }),
    closeCompromise: annotate(z.boolean(), {
        description: "The closure of a compromise, under the proof: the subject's sessions ended at the provider, then, under its "
            + 'exclusive lock, every session of the subject and every key it holds revoked, and the new session inserted only when '
            + 'the subject is not barred, under a key no session of the subject was minted under or holds.',
        default: false,
    }).optional(),
});

/**
 * The exchange's body as the route first reads it: the token and the closure held to their schema, no member besides, and the
 * key, the salt and the proof taken as they came, for the route to hold each to its own refusal.
 */
export const SessionExchangeRead = z.strictObject({
    providerToken: SessionExchangeBound.shape.providerToken,
    clientKey: z.unknown().optional(),
    nonceSalt: z.unknown().optional(),
    proof: z.unknown().optional(),
    closeCompromise: SessionExchangeBound.shape.closeCompromise,
    use: z.enum(['data', 'admin']).optional(),
});

export const SessionExchange = component('SessionExchange', annotate(SessionExchangeBound.extend({
    use: annotate(SessionExchangeRead.shape.use.unwrap().clone(), {
        description: "The session's use: data, the data plane's ordinary session; admin, the administrator's, which works on "
            + 'the administration writes and the reads alone.',
        default: 'data',
    }).optional(),
}), { description: "The exchange's body." }));

export const SessionCreated = component('SessionCreated', annotate(z.looseObject({
    bearer: annotate(z.string(), { description: "gbs_...: the session's secret, shown once.", 'x-gb-secret': true }),
    expiresAt: z.iso.datetime(),
    use: z.enum(['data', 'admin']),
    closure: annotate(z.enum(['complete', 'provider_not_ended']), {
        description: "What the closure of a compromise came to, present exactly when one was asked for: complete, or provider_not_ended, our sessions revoked and the provider's not ended, so that a token it issued before can still mint until its exp: close again.",
    }).optional(),
}), { description: 'A session minted.' }));

/**
 * A rotation's body as the route first reads it: no member besides, each taken as it came, for the route to hold each to its
 * own refusal: no proof of the old key is rotation_requires_old_key_proof, no key or no proof of the new one rotation_new_key_unproven.
 */
export const ClientKeyRotationRead = z.strictObject({ newClientKey: z.unknown().optional(), oldKeyProof: z.unknown().optional(), newKeyProof: z.unknown().optional() });

export const ClientKeyRotation = component('ClientKeyRotation', annotate(z.strictObject({
    newClientKey: PublicJwk,
    oldKeyProof: annotate(z.string(), { description: "The old key's ES256 JWS over { htm, htu, iat, ath, new_jkt }." }),
    newKeyProof: annotate(z.string(), { description: "The new key's ES256 JWS over the same object." }),
}), { description: "The rotation of a session's client key, both keys' proofs in the body." }));

export const EdgeTokenCreated = component('EdgeTokenCreated', annotate(z.looseObject({
    token: annotate(z.string(), { description: 'gbe_...: shown once; every request mints a new one.', 'x-gb-secret': true }),
    expiresAt: annotate(z.iso.datetime(), { description: 'Within 15 minutes, provisional, and never past the session it comes from.' }),
    audience: annotate(z.literal('edge-rest'), { description: "The edge's REST routes; the hosted MCP's token, edge-mcp, is minted by the authorization server alone." }),
}), { description: 'The plaintext of the encrypted reply of POST /v1/edge-tokens (gbcrep/1).' }));

export const Credential = component('Credential', annotate(z.looseObject({
    kind: z.enum(['session', 'api_key']),
    bound: z.boolean(),
    subject: annotate(z.string(), { description: "For a session, its own subject, which names its person to an administrator (addAdministrator, addMember); a key's answer names none." }).optional(),
    keyId: z.string().optional(),
    appId: z.string().optional(),
    projectId: z.string().optional(),
    spaces: annotate(z.array(z.string()), { description: 'For a key, its write cone: the Spaces where it writes and reads its own rows.' }).optional(),
    readSpaces: annotate(z.array(z.string()), {
        description: 'For a key, its read cone: the Spaces where it also reads what is published, at readClear. A narrower key is a new one, this one revoked.',
    }).optional(),
    operations: z.array(Operation).optional(),
    clear: annotate(z.enum(['on_request', 'forbidden']), {
        description: "For a key, its levels' intersection: forbidden where no family may leave in clear -- its own level, its app's, an mcp_client "
            + "app's host no administrator approved, or every switch of its project forbids it.",
    }).optional(),
    readClear: annotate(z.enum(['on_request', 'forbidden']), {
        description: "For a key, the clear of what its read cone reads, where clear meets the cone's own level: forbidden, it stays masked whatever families "
            + 'say -- its issuer gives on_request with a new key --; on_request, as families say. Its own rows keep clear.',
    }).optional(),
    families: annotate(z.looseObject(Object.fromEntries(EXIT_FAMILIES.map((family) => [family, FamilyExit])) as Record<ExitFamily, typeof FamilyExit>), {
        description: "For a key, what it may ask in clear, family by family, under its levels: on_request, a family its request may "
            + "ask for, or forbidden by the project's switch, the key, its app or an mcp_client app's unapproved host. No consent: each request "
            + 'asks its own, masked unless it asks.',
    }).optional(),
    release: NameRelease.optional(),
    expiresAt: z.iso.datetime(),
    lineageId: annotate(z.string(), { description: "For a key: the first of its chain of rotations, its operations' actor." }).optional(),
    sessionUse: annotate(z.enum(['data', 'admin']).nullable(), { description: "For a session, its use; for a key, null." }).optional(),
}), { description: 'Who calls, and what it may do.' }));
