// An identity provider for the session's suites: the identity port itself, built through its one door, in front of a provider this file
// stands in for -- its key set, and the state of its users and of their sessions there. Not a fake verifier: one that returns a subject
// proves only that the session layer calls something, where the port's own proves what a token is worth; its terminator is the port's
// too. The port's transport seams are its package's alone (`auth-server-single-entry`), and it takes the platform's fetch and clock
// when built: so this file puts its own in place while it builds the port, and the platform's back at once. That fetch answers the
// provider's addresses, keeps the counts the suites read, and refuses any other address as a refused connection would. Its answers
// follow the realm's lifetimes (tools/idp/lifetimes.ts) in whole seconds, as the provider's, and are held to a live provider's by
// tools/idp/scenarios.ts, which providerScenarios.test.ts runs on this double and tools/idp/oracle.ts on a live one; the code flow and
// the question of a user's state by subject are in no scenario. The tokens are signed here over WebCrypto, sharing no code with the
// verifier, so a mistake in one is not cancelled by the other; the port reads this provider's clock, the session layer the suite's own.

import { Buffer } from 'node:buffer';
import { createHash, randomBytes, webcrypto } from 'node:crypto';
import {
    createProviderSignIn, createSessionTerminator, createTokenVerifier, createUserStateReader, type ProviderSignIn, type SessionTerminator, type TokenVerifier,
    type UserStateReader, type VerifiedSubject,
} from '../../../../../packages/auth-server/src/index.ts';
import { REALM_LIFETIMES, type ProviderLifetimes } from '../../../../../tools/idp/lifetimes.ts';

const { subtle } = webcrypto;

export const ISSUER = 'https://issuer.session-suite.example';
/** This service's audience, and its client at the provider: a token is introspected `active` only for a client it names. */
export const AUDIENCE = 'session-suite';
export const JWKS_URI = 'https://issuer.session-suite.example/keys';
export const INTROSPECTION_URI = 'https://issuer.session-suite.example/introspect';
export const TOKEN_URI = 'https://issuer.session-suite.example/token';
export const END_SESSIONS_URI_TEMPLATE = 'https://issuer.session-suite.example/users/{subject}/logout';
/** The authorization endpoint a person's browser signs in at, and where a user's state is asked by subject: the authorization server's. */
export const AUTHORIZATION_URI = 'https://issuer.session-suite.example/authorize';
export const USER_STATE_URI_TEMPLATE = 'https://issuer.session-suite.example/users/{subject}';
/** A TEST secret, the provider's for this suite's client. */
export const CLIENT_SECRET = 'session-suite-secret-TEST';
/** A client this provider grants a token but does not allow to end a user's sessions: a deployment that forgot the role. */
const WITHOUT_PERMISSION = 'session-suite-without-permission';
const WITHOUT_PERMISSION_SECRET = 'session-suite-without-permission-secret-TEST';
const CLIENTS = new Map([[AUDIENCE, CLIENT_SECRET], [WITHOUT_PERMISSION, WITHOUT_PERMISSION_SECRET]]);
/** An address this provider does not answer, for a port that cannot reach it. */
const UNREACHABLE = 'https://unreachable.session-suite.example';
const KEY_ID = 'session-suite-key-1';

/**
 * How a port is built against this provider: as configured, with a secret it refuses, at an address it does not answer,
 * or as the client it does not allow to end a user's sessions.
 */
export type PortVariant = 'configured' | 'refused_credentials' | 'unreachable' | 'without_permission';

export type ProviderPort = { readonly verifier: TokenVerifier; readonly terminator: SessionTerminator; readonly userState: UserStateReader };

export type IdentityProvider = {
    /** The port's verifier, as configured, counting the calls made to it. */
    readonly verifier: TokenVerifier;
    /** The port's terminator, as configured. */
    readonly terminator: SessionTerminator;
    /** Another port against this provider, built as `variant` says; its calls are not counted by verifyCalls. */
    port(variant: PortVariant): ProviderPort;
    /** How many times verify() or admit() was called on `verifier`, refused or not: the port asked anything. */
    verifyCalls(): number;
    /** How many times the verifier fetched the key set: requests the provider received. */
    keySetFetches(): number;
    /** How many introspections the provider received: the exchange's questions about a user's state. */
    introspections(): number;
    /** How many end-sessions calls the provider received: the logouts everywhere that reached it. */
    terminations(): number;
    /** The port's question of a user's state by subject, as configured: what the authorization server asks at every mint. */
    readonly userState: UserStateReader;
    /** The port's sign-in at this provider for a callback at `redirectUri`, built as `variant` says. */
    signIn(redirectUri: string, variant?: PortVariant): ProviderSignIn;
    /**
     * A person's browser at the authorization endpoint, `location` the address the sign-in sent it to: signed in as `subject`,
     * the callback the provider sends it back to, with a code and the request's state; with `error=access_denied` while the user
     * is disabled, or for a request that is no code flow of a client this provider knows, with PKCE S256 and the openid scope.
     */
    authorize(location: string, subject: string): string;
    /** How many codes the token endpoint exchanged: the authorization server's sign-ins that reached it. */
    codeExchanges(): number;
    /** How many questions of a user's state the provider received: the authorization server's mints that asked it. */
    userStates(): number;
    /**
     * A token for `subject`, from a new sign-in (a new session at the provider), valid for `seconds` from now -- the
     * lifetime's unless given --, never past its session's maximum. A sign-in that asks offline access is refused, and so
     * is a disabled user's, with no session made and no token issued.
     */
    token(subject: string, options?: { readonly seconds?: number; readonly audience?: string; readonly claims?: Record<string, unknown>; readonly offline?: boolean }): Promise<string>;
    /**
     * The client's refresh of `token`: a new token of its session, which renews it, or null when the session ended -- at
     * its idle end or its maximum, or by a logout everywhere --, the refresh token itself ended, or its user is not enabled.
     */
    refresh(token: string): Promise<string | null>;
    /**
     * An authentication with no prompt, in the provider's session `token` belongs to: a new token of that session, which
     * renews it and carries the new request's `claims`; or null when the provider asks for a login -- the session ended, or
     * its user is not enabled.
     */
    silent(token: string, signIn?: { readonly claims?: Record<string, unknown> }): Promise<string | null>;
    /** The provider creates `subject`, enabled, with no session: the administrator's creation, a scenario's start. */
    create(subject: string): void;
    /** The provider disables `subject`: their tokens are inactive while it lasts. Their sessions stay. */
    disable(subject: string): void;
    /** The provider enables `subject` again. */
    enable(subject: string): void;
    /** The provider deletes `subject`: forgotten, sessions and all. */
    remove(subject: string): void;
    /** What the provider answers at its addresses, as the ports built here ask it: for a port elsewhere, which a server of TLS stands before. */
    readonly answered: (input: string, init?: RequestInit) => Promise<Response>;
};

const segment = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

/** A token this provider issued: whose, of which session, for whom, until when, and until when its refresh renews it. */
type Issued = { readonly subject: string; readonly session: string; readonly audience: string; readonly expiresAt: number; readonly refreshUntil: number };
/** A session at the provider: its sign-in and its last renewal, in seconds since the epoch, whole as the provider's are. */
type Session = { readonly started: number; renewed: number };
type User = { enabled: boolean; readonly sessions: Map<string, Session> };

export type IdentityProviderOptions = {
    /** Epoch milliseconds: this provider's clock, and the port's, which it is built on. The system's unless given. */
    readonly now?: () => number;
    /** The realm's lifetimes (tools/idp/lifetimes.ts, REALM_LIFETIMES) unless given: a time realm's, of seconds. */
    readonly lifetimes?: ProviderLifetimes;
    /** Claims every sign-in's token carries unless it says otherwise: the `nonce` a suite's one client commits to its key with. */
    readonly claims?: Record<string, unknown>;
};

function basic(id: string, secret: string): string {
    const encode = (value: string): string => new URLSearchParams({ v: value }).toString().slice(2);
    return `Basic ${Buffer.from(`${encode(id)}:${encode(secret)}`, 'utf8').toString('base64')}`;
}

export async function identityProvider(options: IdentityProviderOptions = {}): Promise<IdentityProvider> {
    const now = options.now ?? Date.now;
    const lifetimes = options.lifetimes ?? REALM_LIFETIMES;
    /** The instant, in seconds since the epoch; and in whole seconds, as a token's and a session's instants are. */
    const instant = () => now() / 1000;
    const second = () => Math.floor(instant());
    /** Whether a session lives now: before its maximum after its sign-in, and before its idle end after its last renewal. */
    const lives = (session: Session | undefined): session is Session => session !== undefined
        && instant() < session.started + lifetimes.sessionMaxSeconds && instant() < session.renewed + lifetimes.sessionIdleSeconds;
    const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as webcrypto.CryptoKeyPair;
    const jwk = await subtle.exportKey('jwk', pair.publicKey);
    const keySet = { keys: [{ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, kid: KEY_ID, alg: 'ES256', use: 'sig' }] };

    const users = new Map<string, User>();
    const removed = new Set<string>();
    const issued = new Map<string, Issued>();
    /** The tokens this provider granted, by the client it granted each to. */
    const granted = new Map<string, string>();
    let fetches = 0;
    let introspections = 0;
    let terminations = 0;
    let codeExchanges = 0;
    let userStates = 0;
    /** The codes the authorization endpoint issued, each once, to the client and the redirect it named, for its challenge and nonce. */
    const codes = new Map<string, { readonly subject: string; readonly session: string; readonly clientId: string; readonly redirectUri: string; readonly challenge: string; readonly nonce: string }>();

    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const authenticatedClient = (headers: Record<string, string>): string | null => {
        for (const [id, secret] of CLIENTS) if (headers.authorization === basic(id, secret)) return id;
        return null;
    };

    function introspect(form: URLSearchParams, client: string): Response {
        const token = issued.get(form.get('token') ?? '');
        const user = token === undefined ? undefined : users.get(token.subject);
        const active = token !== undefined && user !== undefined && user.enabled && lives(user.sessions.get(token.session))
            && token.audience === client && token.expiresAt > second();
        return json(200, active ? { active: true, sub: token.subject, client_id: client, exp: token.expiresAt } : { active: false });
    }

    const endSessionsPattern = new RegExp(`^${END_SESSIONS_URI_TEMPLATE.replace(/[.]/g, '\\.').replace('{subject}', '([^/]+)')}$`);
    const userStatePattern = new RegExp(`^${USER_STATE_URI_TEMPLATE.replace(/[.]/g, '\\.').replace('{subject}', '([^/]+)')}$`);

    const answered = (async (input: unknown, init?: RequestInit) => {
        const address = input instanceof URL ? input.href : String(input);
        const method = init?.method ?? 'GET';
        const headers = (init?.headers ?? {}) as Record<string, string>;
        const form = new URLSearchParams(typeof init?.body === 'string' ? init.body : '');
        if (method === 'GET' && address === JWKS_URI) {
            fetches++;
            return json(200, keySet);
        }
        if (method === 'POST' && address === INTROSPECTION_URI) {
            introspections++;
            const client = authenticatedClient(headers);
            if (client === null) return json(401, { error: 'invalid_client' });
            return introspect(form, client);
        }
        if (method === 'POST' && address === TOKEN_URI && form.get('grant_type') === 'authorization_code') {
            // The authorization server's code exchange: its client's credentials, the code once, its redirect and its verifier.
            const client = authenticatedClient(headers);
            if (client === null) return json(401, { error: 'invalid_client' });
            const code = codes.get(form.get('code') ?? '');
            codes.delete(form.get('code') ?? '');
            const verifier = form.get('code_verifier') ?? '';
            if (code === undefined || code.clientId !== client || code.redirectUri !== form.get('redirect_uri')
                || createHash('sha256').update(verifier, 'ascii').digest('base64url') !== code.challenge) return json(400, { error: 'invalid_grant' });
            codeExchanges++;
            const idToken = await sign(code.subject, code.session, client, lifetimes.tokenSeconds, { nonce: code.nonce });
            return json(200, { access_token: randomBytes(24).toString('base64url'), token_type: 'Bearer', expires_in: lifetimes.tokenSeconds, id_token: idToken });
        }
        if (method === 'POST' && address === TOKEN_URI) {
            const client = authenticatedClient(headers);
            if (client === null || form.get('grant_type') !== 'client_credentials') return json(401, { error: 'invalid_client' });
            const accessToken = randomBytes(24).toString('base64url');
            granted.set(accessToken, client);
            return json(200, { access_token: accessToken, token_type: 'Bearer', expires_in: 300 });
        }
        const asking = method === 'GET' ? userStatePattern.exec(address) : null;
        if (asking !== null) {
            userStates++;
            const client = granted.get((headers.authorization ?? '').replace(/^Bearer /, ''));
            if (client === undefined) return json(401, { error: 'HTTP 401 Unauthorized' });
            if (client !== AUDIENCE) return json(403, { error: 'HTTP 403 Forbidden' });
            const subject = decodeURIComponent(asking[1] as string);
            const user = users.get(subject);
            if (user === undefined) return json(404, { error: 'User not found' });
            return json(200, { id: subject, enabled: user.enabled });
        }
        const ending = method === 'POST' ? endSessionsPattern.exec(address) : null;
        if (ending !== null) {
            terminations++;
            const client = granted.get((headers.authorization ?? '').replace(/^Bearer /, ''));
            if (client === undefined) return json(401, { error: 'HTTP 401 Unauthorized' });
            if (client !== AUDIENCE) return json(403, { error: 'HTTP 403 Forbidden' });
            const user = users.get(decodeURIComponent(ending[1] as string));
            if (user === undefined) return json(404, { error: 'User not found' });
            user.sessions.clear();
            return new Response(null, { status: 204 });
        }
        // As a refused connection: the address is not this provider's, or a port built to reach nothing asked it.
        throw new TypeError(`the session suite's provider does not answer ${method} ${address}`);
    }) as typeof fetch;

    function configurationOf(variant: PortVariant) {
        return {
            issuer: ISSUER, audience: AUDIENCE, jwksUri: JWKS_URI, algorithms: ['ES256'],
            introspectionUri: variant === 'unreachable' ? `${UNREACHABLE}/introspect` : INTROSPECTION_URI,
            tokenUri: variant === 'unreachable' ? `${UNREACHABLE}/token` : TOKEN_URI,
            endSessionsUriTemplate: END_SESSIONS_URI_TEMPLATE,
            clientId: variant === 'without_permission' ? WITHOUT_PERMISSION : AUDIENCE,
            clientSecret: variant === 'refused_credentials' ? 'a-secret-this-provider-never-issued'
                : variant === 'without_permission' ? WITHOUT_PERMISSION_SECRET : CLIENT_SECRET,
        };
    }
    /** The sign-in's addresses at this provider, for a callback at `redirectUri`. */
    const endpointsOf = (variant: PortVariant, redirectUri: string) => ({
        authorizationUri: AUTHORIZATION_URI, redirectUri,
        userStateUriTemplate: variant === 'unreachable' ? `${UNREACHABLE}/users/{subject}` : USER_STATE_URI_TEMPLATE,
    });

    /**
     * What the port builds, built as the port closes over the platform's fetch and clock: this provider's, put in place for that and
     * put back at once, so it reads the instants this provider decides at.
     */
    function built<T>(make: () => T): T {
        const platform = { fetch: globalThis.fetch, now: Date.now };
        globalThis.fetch = answered;
        Date.now = now;
        try {
            return make();
        } finally {
            globalThis.fetch = platform.fetch;
            Date.now = platform.now;
        }
    }

    function build(variant: PortVariant): ProviderPort {
        const configuration = configurationOf(variant);
        return built(() => ({
            verifier: createTokenVerifier(configuration), terminator: createSessionTerminator(configuration),
            userState: createUserStateReader(configuration, endpointsOf(variant, 'https://unused.session-suite.example/callback')),
        }));
    }

    const configured = build('configured');
    let calls = 0;
    const verifier: TokenVerifier = {
        verify(token: string): Promise<VerifiedSubject> {
            calls++;
            return configured.verifier.verify(token);
        },
        admit(token: string, options?: Parameters<TokenVerifier['admit']>[1]): Promise<VerifiedSubject> {
            calls++;
            return configured.verifier.admit(token, options);
        },
    };
    async function sign(subject: string, session: string, audience: string, seconds: number, claims: Record<string, unknown> | undefined): Promise<string> {
        const issuedAt = second();
        const held = users.get(subject)?.sessions.get(session) as Session;
        // Never past the session's maximum, as the live provider issues it; the refresh to the idle end of its renewal.
        const maximum = held.started + lifetimes.sessionMaxSeconds;
        const expiresAt = Math.min(issuedAt + seconds, maximum);
        const refreshUntil = Math.min(held.renewed + lifetimes.sessionIdleSeconds, maximum);
        const header = segment({ alg: 'ES256', kid: KEY_ID, typ: 'JWT' });
        const payload = segment({ ...claims, iss: ISSUER, aud: audience, sub: subject, iat: issuedAt, exp: expiresAt, sid: session });
        const signature = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, Buffer.from(`${header}.${payload}`, 'ascii'));
        const token = `${header}.${payload}.${Buffer.from(signature).toString('base64url')}`;
        issued.set(token, { subject, session, audience, expiresAt, refreshUntil });
        return token;
    }
    const userOf = (subject: string): User => {
        if (removed.has(subject)) throw new Error(`${subject} was deleted at the provider and cannot sign in`);
        const known = users.get(subject);
        if (known !== undefined) return known;
        const created: User = { enabled: true, sessions: new Map() };
        users.set(subject, created);
        return created;
    };

    return {
        verifier,
        terminator: configured.terminator,
        userState: configured.userState,
        port: (variant) => build(variant),
        signIn: (redirectUri, variant = 'configured') => built(() => createProviderSignIn(configurationOf(variant), endpointsOf(variant, redirectUri))),
        authorize(location, subject) {
            const asked = new URL(location);
            const query = asked.searchParams;
            const redirectUri = query.get('redirect_uri') ?? '';
            const back = new URL(redirectUri);
            const state = query.get('state');
            if (state !== null) back.searchParams.set('state', state);
            const user = userOf(subject);
            if (`${asked.origin}${asked.pathname}` !== AUTHORIZATION_URI || !CLIENTS.has(query.get('client_id') ?? '') || query.get('response_type') !== 'code'
                || query.get('code_challenge_method') !== 'S256' || !(query.get('scope') ?? '').split(' ').includes('openid') || !user.enabled) {
                back.searchParams.set('error', 'access_denied');
                return back.toString();
            }
            const session = randomBytes(12).toString('base64url');
            user.sessions.set(session, { started: second(), renewed: second() });
            const code = randomBytes(24).toString('base64url');
            codes.set(code, { subject, session, clientId: query.get('client_id') ?? '', redirectUri, challenge: query.get('code_challenge') ?? '', nonce: query.get('nonce') ?? '' });
            back.searchParams.set('code', code);
            back.searchParams.set('iss', ISSUER);
            return back.toString();
        },
        codeExchanges: () => codeExchanges,
        userStates: () => userStates,
        verifyCalls: () => calls,
        keySetFetches: () => fetches,
        introspections: () => introspections,
        terminations: () => terminations,
        async token(subject, signIn = {}) {
            if (signIn.offline === true) throw new Error('invalid_scope: this provider gives no offline access');
            const user = userOf(subject);
            if (!user.enabled) throw new Error('invalid_grant: the account is disabled');
            const session = randomBytes(12).toString('base64url');
            user.sessions.set(session, { started: second(), renewed: second() });
            return sign(subject, session, signIn.audience ?? AUDIENCE, signIn.seconds ?? lifetimes.tokenSeconds, { ...options.claims, ...signIn.claims });
        },
        async refresh(token) {
            const held = issued.get(token);
            const user = held === undefined ? undefined : users.get(held.subject);
            const session = user?.sessions.get(held?.session ?? '');
            if (held === undefined || user === undefined || !user.enabled || !lives(session) || second() > held.refreshUntil) return null;
            session.renewed = second();
            // No claim of the sign-in's: a refreshed token carries no `nonce`, as the live provider signs it.
            return sign(held.subject, held.session, held.audience, lifetimes.tokenSeconds, {});
        },
        async silent(token, signIn = {}) {
            const held = issued.get(token);
            const user = held === undefined ? undefined : users.get(held.subject);
            const session = user?.sessions.get(held?.session ?? '');
            if (held === undefined || user === undefined || !user.enabled || !lives(session)) return null;
            session.renewed = second();
            return sign(held.subject, held.session, held.audience, lifetimes.tokenSeconds, { ...signIn.claims });
        },
        create(subject) { userOf(subject); },
        disable(subject) { userOf(subject).enabled = false; },
        enable(subject) { userOf(subject).enabled = true; },
        remove(subject) { users.delete(subject); removed.add(subject); },
        answered,
    };
}
