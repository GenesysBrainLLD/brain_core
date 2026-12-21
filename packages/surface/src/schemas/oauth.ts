// The hosted MCP's authorization, the core its authorization server: OAuth 2.1 with PKCE S256, Client ID Metadata
// Documents and no dynamic registration, its requests in forms and its refusals in OAuth's own form; and the masker's
// certificates, which a client reads before it seals.

import { z, annotate, component } from '../zod.ts';

const uri = () => annotate(z.string(), { format: 'uri' });

export const AuthorizationServerMetadata = component('AuthorizationServerMetadata', annotate(z.looseObject({
    issuer: uri(),
    authorization_endpoint: uri(),
    token_endpoint: uri(),
    response_types_supported: z.array(z.literal('code')),
    grant_types_supported: z.array(z.enum(['authorization_code', 'refresh_token'])),
    code_challenge_methods_supported: z.array(z.literal('S256')),
    token_endpoint_auth_methods_supported: annotate(z.array(z.literal('none')), { description: 'Public clients alone: RFC 8414 reads client_secret_basic where none is named.' }),
    scopes_supported: z.array(z.string()),
    client_id_metadata_document_supported: z.literal(true),
    authorization_response_iss_parameter_supported: z.literal(true),
}), { description: 'RFC 8414: PKCE S256 required, Client ID Metadata Documents (their draft makes client_id_metadata_document_supported a MUST), iss in every authorization response (RFC 9207), public clients, no dynamic registration.' }));

/** OAuth's own refusal (OAuth 2.1, 3.2.4; RFC 8707 for invalid_target): its code and a description a person reads, nothing of the request's. */
export const OAuthError = component('OAuthError', annotate(z.strictObject({
    error: z.enum([
        'invalid_request', 'invalid_client', 'invalid_grant', 'unauthorized_client', 'unsupported_grant_type', 'invalid_scope', 'invalid_target',
        'unsupported_response_type', 'access_denied',
    ]),
    error_description: z.string().max(200).optional(),
}), {
    description: "OAuth's form, not problem+json: an authorization server's refusal an OAuth client reads. The authorization endpoint and the "
        + "provider's return answer theirs to the user agent, never redirected: every refusal before the person signs in; the token endpoint, "
        + "every refusal of a token request; and the boundary's own refusals of a request at 400 are written in it, as invalid_request.",
}));

/** A request of the token endpoint, in a form (OAuth 2.1, 3.2.2): every field a string, those of the grant read; any other ignored. */
export const TokenRequest = component('TokenRequest', annotate(z.looseObject({
    grant_type: z.string(),
    code: z.string().optional(),
    code_verifier: z.string().optional(),
    client_id: z.string().optional(),
    redirect_uri: z.string().optional(),
    resource: z.string().optional(),
    refresh_token: z.string().optional(),
    scope: z.string().optional(),
}), { description: 'authorization_code: code, code_verifier, client_id, redirect_uri, resource; refresh_token: refresh_token, client_id, resource and scope if named.' }));

/** The consent page's approval or denial, in a form: the page's token, which its cookie must accompany, and the decision. */
export const ConsentDecision = component('ConsentDecision', annotate(z.looseObject({
    consent_token: z.string(),
    decision: z.enum(['approve', 'deny']),
}), { description: "Posted by the consent page's own form, its cookie (SameSite=Strict) beside it: a page of another site posts neither." }));

export const TokenResponse = component('TokenResponse', annotate(z.looseObject({
    access_token: annotate(z.string(), { description: 'gbe_...: an unbound edge credential, 15 minutes provisional, audience edge-mcp, never past its family\'s life.', 'x-gb-secret': true }),
    token_type: z.literal('Bearer'),
    expires_in: z.number().int().min(1),
    refresh_token: annotate(z.string(), { description: 'Rotated at every use, its reuse detected: presented again, it closes its family.', 'x-gb-secret': true }),
    scope: z.string(),
}), { description: 'OAuth 2.1, with Cache-Control: no-store.' }));

export const ProtectedResourceMetadata = component('ProtectedResourceMetadata', annotate(z.looseObject({
    resource: annotate(z.string(), { description: 'https://edge.{domain}/mcp', format: 'uri' }),
    authorization_servers: annotate(z.array(uri()).min(1), { description: "The core's authorization server, https://api.{domain}." }),
    scopes_supported: z.array(z.string()).optional(),
    bearer_methods_supported: z.array(z.literal('header')).optional(),
    resource_documentation: uri().optional(),
}), { description: 'RFC 9728, with one authorization server at least, as MCP wants it.' }));

/**
 * A gbkey/1 text on the wire (docs/architecture/formats/anchor.md): two base64url segments, unpadded, joined by one dot -- the payload, the canonical
 * JSON of its body, at most 2,048 bytes, so 2,731 characters at most; and the root's ECDSA P-256 signature in the P1363 form, 64 bytes, 86
 * characters. A certificate and a revocation alike, never a JSON object: the core serves each as signed, the client's anchor verifies it.
 */
export const GBKEY_COMPACT = /^[A-Za-z0-9_-]{2,2731}\.[A-Za-z0-9_-]{86}$/;

export const Certificates = component('Certificates', annotate(z.looseObject({
    certificates: z.array(annotate(z.string().regex(GBKEY_COMPACT), {
        description: "A gbkey/1 certificate of one of the masker's two keys -- the ingress key or the reply's signing key --, its compact text as the main root signed it.",
    })),
    rootRevocations: z.array(annotate(z.string().regex(GBKEY_COMPACT), {
        description: "A revocation of a main root (gbkey-revocation/1), signed by a recovery root, its compact text.",
    })).optional(),
}), { description: "The masker's certificates and the main root's revocations, as the client verifies them with the anchor its release compiles: a transport, which the core does not vouch for." }));
