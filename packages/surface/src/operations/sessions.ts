// The sessions and the credentials: the exchange and the logout, the rotation of the client key a session is bound to, the
// caller's own credential, the projects it may name, and an edge token minted by a session.

import type { Operation } from '../model.ts';
import { param } from '../parameters.ts';
import { EncryptedReply, ReplyKeyBody } from '../schemas/common.ts';
import { ProjectPage } from '../schemas/projects.ts';
import { ClientKeyRotation, Credential, EdgeTokenCreated, SessionCreated, SessionExchange } from '../schemas/sessions.ts';
import { KEY_CONES_READ, REQUEST_PROOF_CODES, boundaryProblem, json, noStore, problems, projection } from './shared.ts';

export const createSession: Operation = {
    method: 'post',
    path: '/v1/sessions',
    operationId: 'createSession',
    tags: ['sessions'],
    summary: "The exchange: the identity provider's token, once, for a session of ours.",
    description: "The bound profile alone, { providerToken, clientKey, nonceSalt, proof }: the client's key, the salt of the "
        + "commitment in the token's nonce, and the key's proof of possession over { htm, htu, iat, ath, closure? }. A body with no key, or a "
        + 'token that commits to no key, is 400 exchange_key_required; a token that commits to another key, exchange_key_unbound; a '
        + 'proof that does not hold, exchange_proof_invalid. closeCompromise, under the proof, closes a compromise: the subject\'s '
        + "sessions ended at the provider and revoked here under its exclusive lock, and this session minted unless it is barred; a key a "
        + "session of the subject was minted under or holds is exchange_key_not_new, with nothing asked of the provider, and the 201's closure says what it came to. use admin mints the "
        + "administrator's session, short and bound to a key of its own, which gb --admin makes and keeps with it, in the system's keychain or in its process's memory alone. Not "
        + 'idempotent: every exchange mints a session, each bound to the key its token commits to.',
    security: [],
    requestBody: { required: true, content: json(SessionExchange) },
    responses: {
        '201': { description: 'The session.', headers: noStore(), content: json(SessionCreated) },
        ...problems('400', '401', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': 'today',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'none',
    'x-gb-sealed': false,
    'x-gb-proof': 'none',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb auth login',
    'x-gb-cli-output': { '201': projection('bearer') },
    'x-gb-mcp': false,
    'x-gb-round-trips': '6 statements, 9 round trips: the logout\'s order, once the token is verified and before the provider is asked, one statement of no parameter; the barrier and the logout\'s epoch read and the session inserted under the subject\'s lock; 6 statements and 12 round trips more with closeCompromise -- whether a row holds the key, before the provider is asked and again behind the lock, the subject\'s sessions revoked, its API keys, its MCP hosts\' flows and refresh families closed with its logout\'s epoch raised, then their codes in a statement of their own --, and the provider\'s end of the subject\'s sessions; the key, the salt, the proof and the commitment in memory; the provider\'s token verified once, locally, and one call to the provider, its introspection of the token, the user\'s state asked once per exchange',
    'x-gb-next-step': 'Sign each request with the client key the session is bound to: rotate that key with rotateClientKey, and end the session with '
        + 'deleteCurrentSession.',
    'x-gb-errors': ['invalid_request', 'unauthorized', 'exchange_key_unbound', 'exchange_key_required', 'exchange_key_not_new', 'exchange_proof_invalid', 'unavailable'],
};

export const deleteCurrentSession: Operation = {
    method: 'delete',
    path: '/v1/sessions/current',
    operationId: 'deleteCurrentSession',
    tags: ['sessions'],
    summary: 'The logout of the session the bearer names.',
    description: "One statement revokes the session, conditioned on the key of its proof, and with it the edge credentials it minted. Asked again "
        + 'it finds the session ended -- nothing written -- and answers the same 204, so the logout is repeatable (x-gb-repeatable): the SDKs '
        + "and the CLI send it again on a retryable answer or a lost one within their retries, gb --admin's closing logout among them, and any "
        + 'other caller asks again until the 204.',
    security: [{ session: [] }],
    parameters: [param('RequestProof')],
    responses: {
        '204': { description: 'Revoked, or ended already: the same answer.' },
        ...problems('401', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': 'today',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-repeatable': true,
    'x-gb-cli': 'gb auth logout',
    'x-gb-mcp': false,
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'The session and the edge credentials it minted hold no more: a request needs another session (createSession).',
    'x-gb-errors': [...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'unavailable'],
    'x-gb-session-use': 'any',
};

export const rotateClientKey: Operation = {
    method: 'post',
    path: '/v1/sessions/current/rotations',
    operationId: 'rotateClientKey',
    tags: ['sessions'],
    summary: "The rotation of the session's client key: the old key's proof and the new key's, over the same object.",
    description: 'Both proofs sign { htm, htu, iat, ath, new_jkt }, iat required (client_proof_invalid without it), and a rotation '
        + 'outside 60 s, or for another URL, is client_proof_stale. The update is conditioned on the old key\'s thumbprint, and '
        + 'with another key\'s proof writes nothing and answers unauthorized. The proofs travel in the body (x-gb-proof '
        + 'body-c9): no GB-Request-Proof besides. A rotation asked again after its 204 was lost is that unauthorized, though it took '
        + 'effect: the client asks with a request\'s proof under the new key before it reauthenticates.',
    security: [{ session: [] }],
    requestBody: { required: true, content: json(ClientKeyRotation) },
    responses: {
        '204': { description: 'The session moved to the new key; the old one still holds 65 s, for the envelopes sealed before.' },
        ...problems('400', '401', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': 'H3',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'body-c9',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb auth rotate-key',
    'x-gb-mcp': false,
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': "Sign each later request with the new key; where the 204 was lost, ask one request with the new key's proof before signing in "
        + 'again (createSession).',
    'x-gb-errors': ['invalid_request', 'rotation_requires_old_key_proof', 'rotation_new_key_unproven', 'unbound_credential_edge_only', 'unauthorized', 'client_proof_stale', 'client_proof_invalid', 'unavailable'],
    'x-gb-session-use': 'any',
};

export const createEdgeToken: Operation = {
    method: 'post',
    path: '/v1/edge-tokens',
    operationId: 'createEdgeToken',
    tags: ['credentials'],
    summary: "An edge credential (gbe_, 15 minutes provisional, audience edge-rest), a child of the bound session that asks for it, revoked with it.",
    description: 'From a bound session alone, with the request proof; an API key here is 403 edge_token_requires_session. '
        + 'The body carries the reply key, { replyKey }, an ephemeral public P-256 JWK the request proof covers; the 201 is '
        + 'the encrypted reply of gbcrep/1 for it, its plaintext EdgeTokenCreated: whoever repeats a captured request '
        + 'receives a token it cannot open. No Idempotency-Key: every request mints a new token.',
    security: [{ session: [] }],
    parameters: [param('RequestProof')],
    requestBody: { required: true, content: json(ReplyKeyBody) },
    responses: {
        '201': {
            description: "The credential, encrypted for the body's reply key (gbcrep/1).",
            headers: noStore(),
            content: json(EncryptedReply),
            'x-gb-reply': { profile: 'gbcrep/1', plaintext: EdgeTokenCreated, replyKey: { in: 'body', property: 'replyKey' } },
        },
        ...problems('400', '401', '403', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/2',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb auth edge-token',
    'x-gb-cli-output': { '201': projection('token') },
    'x-gb-mcp': false,
    'x-gb-round-trips': '1 statement, 2 round trips; an ECDH and an AEAD in the core (gbcrep/1)',
    'x-gb-next-step': 'Call the edge with it as the bearer, no proof beside it, until it ends, 15 minutes at most and never past the session that '
        + 'minted it; then mint another.',
    'x-gb-errors': [...REQUEST_PROOF_CODES, 'reply_key_invalid', 'unbound_credential_edge_only', 'unauthorized', 'edge_token_requires_session', 'data_session_required', 'unavailable'],
    'x-gb-session-use': 'data',
};

export const getCurrentCredential: Operation = {
    method: 'get',
    path: '/v1/credentials/current',
    operationId: 'getCurrentCredential',
    tags: ['credentials'],
    summary: 'Who calls and what it may do: its kind, a session\'s subject, its project and Spaces, its operations, whether it may ask for the clear text, which names\' families its project releases to a model, its end.',
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('RequestProof')],
    responses: {
        '200': { description: 'The credential.', content: json(Credential) },
        ...problems('401', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/0b',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb auth status',
    'x-gb-mcp': false,
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': KEY_CONES_READ,
    'x-gb-errors': [...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'rate_limited', 'unavailable'],
    'x-gb-session-use': 'any',
};

export const listProjects: Operation = {
    method: 'get',
    path: '/v1/projects',
    operationId: 'listProjects',
    tags: ['projects'],
    summary: 'The projects the session sees, each with its role: the discovery of the workspaces.',
    description: "The projects the session's subject owns, holds a live grant in, or is a member of through a live Space, either session's "
        + 'use: a page in their id\'s order, ?limit 1 to 100 and the opaque ?cursor a page\'s nextCursor names, one statement whatever the '
        + 'page holds. Each with the caller\'s role and who administers it, rebuilt from the owner and the live grants. A cursor the route '
        + 'did not write is 400 invalid_request, its issue invalid_cursor, or malformed_parameter past its 512 characters.',
    security: [{ session: [] }],
    parameters: [param('RequestProof'), param('Limit'), param('Cursor')],
    responses: {
        '200': { description: 'A page.', content: json(ProjectPage) },
        ...problems('400', '401', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': '4-bis/1',
    'x-gb-stability': 'stable',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb projects list',
    'x-gb-mcp': false,
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': 'Name a project by its projectId in the calls that take one; for one it does not list, ask its owner or an administrator to add '
        + 'the person to a Space (addMember) or to its administration (addAdministrator).',
    'x-gb-errors': ['invalid_request', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'unavailable'],
    'x-gb-session-use': 'any',
};
