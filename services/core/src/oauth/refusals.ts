// Why the authorization server refuses, as closed sets: what OAuth answers on the wire, and the reasons a request's line holds,
// never the wire's (services/core/src/log/events.ts reads them into its closed set of refusals). A module of nothing but these,
// so that the log reads them without reaching the routes.

/** OAuth's own error codes, as this server answers them: the token endpoint's, and the authorization response's (OAuth 2.1, 3.2.4 and 4.1.2.1; RFC 8707). */
export const OAUTH_ERRORS = [
    'invalid_request', 'invalid_client', 'invalid_grant', 'unauthorized_client', 'unsupported_grant_type', 'invalid_scope', 'invalid_target',
    'access_denied', 'unsupported_response_type', 'server_error', 'temporarily_unavailable',
] as const;
export type OAuthErrorCode = typeof OAUTH_ERRORS[number];

/** Why a client's metadata is refused: its id, the fetch, or the document (services/core/src/oauth/clientMetadata.ts). */
export const METADATA_REFUSALS = [
    'cimd_client_id_invalid', 'cimd_unresolved', 'cimd_address_refused', 'cimd_unreachable', 'cimd_timeout', 'cimd_redirect', 'cimd_status',
    'cimd_media_type', 'cimd_too_large', 'cimd_malformed', 'cimd_client_id_mismatch', 'cimd_document_invalid',
] as const;
export type MetadataRefusal = typeof METADATA_REFUSALS[number];

/** Every reason the authorization server's routes give a refusal, the line's and never the wire's. */
export const AUTHORIZATION_REFUSALS = Object.freeze([
    ...OAUTH_ERRORS, ...METADATA_REFUSALS,
    // the authorization endpoint
    'redirect_missing', 'redirect_not_registered', 'redirect_unsafe', 'pkce_required', 'pkce_method_refused', 'pkce_malformed',
    // the provider's return and the consent
    'state_unknown', 'provider_refused', 'provider_unavailable', 'subject_not_storable', 'consent_unknown', 'consent_denied', 'state_cookie_invalid', 'state_cookie_expired',
    // the token endpoint
    'client_authenticated', 'grant_type_missing', 'code_unknown', 'code_not_bound', 'code_expired', 'code_reused', 'code_ended', 'pkce_mismatch', 'refresh_unknown',
    'refresh_other_client', 'refresh_reused', 'family_closed', 'subject_disabled', 'subject_unknown', 'subject_barred', 'state_unavailable', 'grant_abandoned',
    // the logout's epoch: a code whose flow began before a kill of its subject
    'begun_before_kill',
] as const);
export type AuthorizationRefusal = typeof AUTHORIZATION_REFUSALS[number];
