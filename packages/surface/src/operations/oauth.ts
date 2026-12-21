// The hosted MCP's authorization: the core is its authorization server (RFC 8414, OAuth 2.1 with PKCE S256, Client ID
// Metadata Documents), the edge publishes the protected resource's metadata (RFC 9728).
// OAuth's own errors keep OAuth's shape, not problem+json (OAuth 2.1, 3.2.4): an endpoint whose 400 is the OAuthError
// component has the boundary write its own 400s in it, and ignore a query's parameter it does not declare (RFC 6749, 3.1).
// The person's part is two operations of their own: the provider's return, which answers the consent page, and the page's
// approval, which mints the code and sends the browser back to the client.

import { z } from '../zod.ts';
import type { Operation, Parameter } from '../model.ts';
import { AuthorizationServerMetadata, ConsentDecision, OAuthError, ProtectedResourceMetadata, TokenRequest, TokenResponse } from '../schemas/oauth.ts';
import { boundaryProblem, edgeProblem, json, noStore, PROBLEM } from './shared.ts';

const anonymous = {
    'x-gb-unit': '4-bis/2',
    'x-gb-stability': 'preview',
    'x-gb-credential': 'none',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-cli': false,
    'x-gb-mcp': false,
    'x-gb-errors': [],
} as const;

/** The most characters of a client's `state`: what the browser's cookie carries sealed across the provider's round trip, never stored. */
export const OAUTH_STATE_MAX = 1_024;

/** A query's parameter of OAuth's, optional, held to printable ASCII and `max` characters: what it is worth is the route's to decide, and refuse in OAuth's way. */
const oauthParameter = (name: string, max: number, description: string): Parameter => ({
    name, in: 'query', required: false, description, schema: z.string().regex(/^[\x20-\x7e]*$/).max(max),
});

/** OAuth's refusal, as JSON in its own form, with `headers` beside it. */
const oauthRefusal = (description: string, headers?: Record<string, { readonly schema: z.ZodType }>) => ({
    description, content: json(OAuthError), ...(headers === undefined ? {} : { headers }),
});

/** Where a redirect sends the browser. */
const location = () => ({ Location: { schema: z.string() } });

export const getAuthorizationServerMetadata: Operation = {
    ...anonymous,
    method: 'get',
    path: '/.well-known/oauth-authorization-server',
    operationId: 'getAuthorizationServerMetadata',
    tags: ['oauth'],
    summary: "The hosted MCP's authorization server metadata (RFC 8414): PKCE S256, Client ID Metadata Documents, no dynamic registration.",
    security: [],
    responses: { '200': { description: 'The metadata.', content: json(AuthorizationServerMetadata) }, ...boundaryProblem() },
    'x-gb-plane': 'core',
    'x-gb-round-trips': '0 statements',
    'x-gb-next-step': "Send the person to its authorization_endpoint with PKCE S256 and the hosted MCP's resource, then exchange the code at its token_endpoint.",
};

export const oauthAuthorize: Operation = {
    ...anonymous,
    method: 'get',
    path: '/oauth/authorize',
    operationId: 'oauthAuthorize',
    tags: ['oauth'],
    summary: "The authorization (OAuth 2.1, code and PKCE S256), its resource the hosted MCP's URI; the sign-in is the identity provider's.",
    description: "The client's metadata document fetched at its client_id, https alone, to an address checked global and to that address alone, "
        + 'no redirect followed, 5 KB and 5 s at most; the redirect matched exactly against its redirect_uris, a loopback one on any port, '
        + 'an https one on the host of the client_id alone. Every refusal is answered 400 to the user agent and never redirected: the person '
        + "has not signed in, and any https host is a client by its document (OAuth 2.1, 7.13.2); the client hears of it from its own wait. "
        + 'Limited per address, before the fetch.',
    security: [],
    parameters: [
        oauthParameter('response_type', 32, 'code, the only response type.'),
        oauthParameter('client_id', 2048, "The https URL of the client's metadata document."),
        oauthParameter('redirect_uri', 2048, "One of the document's redirect_uris, exactly; a loopback one on any port."),
        oauthParameter('code_challenge', 128, "The S256 challenge of the client's PKCE verifier: required."),
        oauthParameter('code_challenge_method', 16, 'S256, required; plain is refused.'),
        oauthParameter('resource', 2048, "The hosted MCP's URI (RFC 8707), required: its scheme and host compared in lower case, every other byte exactly."),
        oauthParameter('scope', 256, 'genesysbrain, the one scope, when named.'),
        oauthParameter('state', OAUTH_STATE_MAX, "The client's own, handed back with the code or the error, never stored: the browser carries it sealed in a cookie."),
    ],
    responses: {
        '302': { description: 'To the identity provider to sign in.', headers: location() },
        '400': oauthRefusal('A refusal before the person signs in -- the client_id, the redirect_uri, the response type, PKCE, the resource, the scope --: answered to the user agent, never redirected.'),
        '429': PROBLEM,
        '503': PROBLEM,
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-round-trips': "1 statement, 2 round trips, for the flow's state; the client's metadata document fetched once",
    'x-gb-next-step': 'The person signs in at the identity provider and consents; the client then exchanges the code its redirect carries at the token '
        + 'endpoint (oauthToken).',
    'x-gb-errors': ['rate_limited', 'unavailable'],
};

export const oauthCallback: Operation = {
    ...anonymous,
    method: 'get',
    path: '/oauth/callback',
    operationId: 'oauthCallback',
    tags: ['oauth'],
    summary: "The identity provider's return: the code exchanged at the provider, its ID token verified, and the consent page answered.",
    description: 'The flow named by its state, taken once; the provider\'s code exchanged with this server\'s own PKCE verifier and credentials, the '
        + "ID token verified by the identity port and held to the flow's nonce. Answers the consent page: no content of the person's, the "
        + "client's name and the redirect's host, a loopback client named as a program of this computer that presents itself so, never as "
        + 'verified, and localhost warned; its form carries a token of the flow, and its cookie, SameSite=Strict, goes beside it. A sign-in '
        + 'the provider refused is 400 to the user agent, one it could not finish 503, neither redirected to the client.',
    security: [],
    parameters: [
        oauthParameter('code', 2048, "The provider's code."),
        oauthParameter('state', 128, "This server's state of the flow."),
        oauthParameter('iss', 2048, "The provider's issuer (RFC 9207), when it names one."),
        oauthParameter('error', 128, "The provider's refusal of the sign-in."),
        oauthParameter('error_description', 1024, "The provider's words for it, never shown."),
    ],
    responses: {
        '200': { description: 'The consent page.', headers: { 'Set-Cookie': { schema: z.string() } }, content: { 'text/html': { schema: z.string() } } },
        '400': oauthRefusal('A state of no flow in flight, or one used already; a sign-in the provider refused: answered to the user agent, never redirected.'),
        '503': PROBLEM,
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-round-trips': "2 statements, 4 round trips: the flow's state taken, then the sign-in written; 1 call to the provider, the code exchanged",
    'x-gb-next-step': "The person approves or denies on its consent page (oauthConsent); only the identity provider's redirect calls it.",
    'x-gb-errors': ['unavailable'],
};

export const oauthConsent: Operation = {
    ...anonymous,
    method: 'post',
    path: '/oauth/consent',
    operationId: 'oauthConsent',
    tags: ['oauth'],
    summary: "The consent page's approval or denial: the code minted, and the browser sent back to the client with code, state and iss.",
    description: "Bound to the flow by the page's token and to the page's own session by its cookie, which a page of another site cannot post "
        + 'beside it (CSRF). An approval mints the code, 60 s, bound to the client, the redirect, the challenge and the resource; a denial sends '
        + 'access_denied.',
    security: [],
    requestBody: { required: true, content: { 'application/x-www-form-urlencoded': { schema: ConsentDecision } } },
    responses: {
        '302': { description: "To the client's redirect, with the code or access_denied, state and iss.", headers: location() },
        '400': oauthRefusal('No flow of this page: its token, or its cookie, of none, or a flow decided already or past its life.'),
        '503': PROBLEM,
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-round-trips': '1 statement, 2 round trips: the flow ended and, approved, its code minted from it',
    'x-gb-next-step': 'The client exchanges the code its redirect carries, with its PKCE verifier, at the token endpoint (oauthToken) within 60 seconds.',
    'x-gb-errors': ['unavailable'],
};

export const oauthToken: Operation = {
    ...anonymous,
    method: 'post',
    path: '/oauth/token',
    operationId: 'oauthToken',
    tags: ['oauth'],
    summary: "The token: an unbound gbe_ edge credential (15 minutes) with the hosted MCP's audience; the code and the refresh mint as the exchange does, under the subject's lock, the provider asked for the user's state; the refresh rotated at every use, its reuse detected.",
    security: [],
    requestBody: { required: true, content: { 'application/x-www-form-urlencoded': { schema: TokenRequest } } },
    responses: {
        '200': { description: 'The tokens.', headers: noStore(), content: json(TokenResponse) },
        '400': oauthRefusal("An OAuth error in OAuth 2.1's shape, not problem+json: invalid_request, invalid_grant (a code or a refresh presented again among them, which closes its family), unsupported_grant_type, invalid_scope, invalid_target.", noStore()),
        '401': oauthRefusal('invalid_client: a client that authenticates, which a public client of this server never does.', { ...noStore(), 'WWW-Authenticate': { schema: z.string() } }),
        '503': PROBLEM,
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-round-trips': "5 statements, 8 round trips: the family's (or the code's) read, which gives the subject; 1 call to the provider a minting, before the transaction, never a request; BEGIN, the subject's shared lock, then in one statement the barrier, the refresh consumed atomically, the new one and the gbe_, COMMIT",
    'x-gb-next-step': 'Call the hosted MCP with the access token until it ends, then refresh it at the token endpoint with the refresh token, a new one at each use.',
    'x-gb-errors': ['unavailable'],
};

export const getProtectedResourceMetadata: Operation = {
    ...anonymous,
    method: 'get',
    path: '/.well-known/oauth-protected-resource/mcp',
    operationId: 'getProtectedResourceMetadata',
    tags: ['oauth'],
    summary: "The hosted MCP's Protected Resource Metadata (RFC 9728): the resource https://edge.{domain}/mcp, and its authorization server, in the core.",
    description: "The path RFC 9728 forms by putting /.well-known/oauth-protected-resource between the host and the resource's path. The MCP endpoint itself is no operation of this document: it is in mcp.json.",
    security: [],
    responses: { '200': { description: 'The metadata.', content: json(ProtectedResourceMetadata) }, ...edgeProblem() },
    'x-gb-plane': 'edge',
    'x-gb-round-trips': '0 statements',
    'x-gb-next-step': "Read its authorization server's metadata (getAuthorizationServerMetadata) and authorize with PKCE S256 for this resource.",
};
