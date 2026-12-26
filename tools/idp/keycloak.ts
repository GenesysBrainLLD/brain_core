// The identity provider's configuration as code, Keycloak's: the deployment's side, the application's identity port naming no provider,
// so the product's name and its admin interface live here alone, called on Keycloak's admin REST with fetch, no library.
// The realm, minimal and hand-written, since an export carries secrets: tokens of ten minutes and sessions of an hour (lifetimes.ts); no
// offline access -- the role and the scope out of every default and every client that issues a token --, since an offline session outlives
// a logout everywhere (offlineAccessHeld reads both back); `genesysbrain-core`, the core's confidential client: the audience its port pins,
// its introspection's (RFC 7662), its own sign-in's, sent back to the core's callback alone, and a service account of one role, its tokens
// taken by the admin interface (ADMIN_SCOPE); `genesysbrain-app`, the public client a user signs in at with PKCE, its ID tokens naming the
// core in their audience; in a TEST realm, the oracle's clients (tools/idp/oracle.ts), and beside it a time realm of seconds (timeRealmOf).
// Applying it again changes nothing: every part is read first and created or updated to the description, so a second run is the proof the
// description is the realm. And a client that makes the realm's people and removes them, for whoever asks for one (applyPeopleClient).

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { REALM_LIFETIMES, type ProviderLifetimes } from './lifetimes.ts';

/** A realm's lifetimes as Keycloak's realm representation names them, from their one copy (lifetimes.ts), which names no product. */
export function keycloakLifetimes(lifetimes: ProviderLifetimes) {
    return {
        accessTokenLifespan: lifetimes.tokenSeconds,
        ssoSessionIdleTimeout: lifetimes.sessionIdleSeconds,
        ssoSessionMaxLifespan: lifetimes.sessionMaxSeconds,
    } as const;
}

/**
 * The realm's refresh tokens: none rotated, Keycloak's default, written here so that a realm changed by hand is changed
 * back and read back: a refresh token stays usable after a refresh, to its own end, as the session suites' double holds it.
 */
export const REFRESH_POLICY = { revokeRefreshToken: false, refreshTokenMaxReuse: 0 } as const;

/** The time realm of a TEST realm: where the oracle runs the time scenarios, on lifetimes of seconds. */
export function timeRealmOf(realm: string): string {
    return `${realm}-time`;
}

export const CORE_CLIENT = 'genesysbrain-core';
export const APP_CLIENT = 'genesysbrain-app';
export const TEST_CLIENT_THIS_SERVICE = 'genesysbrain-test-oracle';
export const TEST_CLIENT_ANOTHER_SERVICE = 'genesysbrain-test-other-service';
export const TEST_CLIENT_WITHOUT_PERMISSION = 'genesysbrain-test-without-permission';
/**
 * The client scope without which Keycloak's admin interface takes no client's token, whatever its account's roles, since 26.8.2: that version
 * makes it in every realm, at its start in those that it finds too, and gives it to its own clients alone. An older one has none, and asks for none.
 */
const ADMIN_SCOPE = 'kc-admin-api';
/** Where the app's client is sent back: the one address the realm lets its authorization code go to. */
export const APP_REDIRECT_URI = 'http://127.0.0.1/callback';
/** Where the core's client is sent back, by the core's public origin: the path its surface declares, which keycloak.test.ts holds this to. */
export const coreCallbackOf = (origin: string): string => `${origin}/oauth/callback`;

/** Where an instance is, and how this code signs in to its administrative interface. */
export type Instance = {
    /** The instance's base URL, https, e.g. https://127.0.0.1:18443. */
    readonly url: string;
    readonly realm: string;
    readonly adminUsername: string;
    readonly adminPassword: string;
};

type Answer = { readonly status: number; readonly body: unknown; readonly location: string | null };

async function call(method: string, url: string, init: { headers?: Record<string, string>; json?: unknown; form?: Record<string, string> } = {}): Promise<Answer> {
    const headers: Record<string, string> = { accept: 'application/json', ...init.headers };
    let body: string | undefined;
    if (init.json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(init.json); }
    if (init.form !== undefined) { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(init.form).toString(); }
    const response = await fetch(url, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    const text = await response.text();
    let parsed: unknown = text;
    try { parsed = text === '' ? null : JSON.parse(text); } catch { /* the provider's prose stays text */ }
    return { status: response.status, body: parsed, location: response.headers.get('location') };
}

function expect(answer: Answer, statuses: readonly number[], what: string): Answer {
    if (!statuses.includes(answer.status)) throw new Error(`${what}: the instance answered ${answer.status}`);
    return answer;
}

/** The administrative interface, signed in as the instance's administrator: one realm's, and the instance's root. */
export type Admin = {
    request(method: string, path: string, json?: unknown): Promise<Answer>;
    root(method: string, path: string, json?: unknown): Promise<Answer>;
};

export async function signInAsAdministrator(instance: Instance): Promise<Admin> {
    const login = expect(await call('POST', `${instance.url}/realms/master/protocol/openid-connect/token`, {
        form: { grant_type: 'password', client_id: 'admin-cli', username: instance.adminUsername, password: instance.adminPassword },
    }), [200], 'the administrator signing in');
    const token = (login.body as { access_token?: unknown }).access_token;
    if (typeof token !== 'string') throw new Error('the administrator signing in: no token');
    const headers = { authorization: `Bearer ${token}` };
    const adminUrl = `${instance.url}/admin/realms`;
    return {
        request: (method, path, json) => call(method, `${adminUrl}/${encodeURIComponent(instance.realm)}${path}`, { headers, json }),
        root: (method, path, json) => call(method, `${adminUrl}${path}`, { headers, json }),
    };
}

/** Every setting of the core's that names its identity provider, its port's and its own sign-in's (services/core/src/process/names.ts), but the secret. */
export function deploymentEnvironment(instance: Pick<Instance, 'url' | 'realm'>): Record<string, string> {
    const issuer = `${instance.url}/realms/${encodeURIComponent(instance.realm)}`;
    const protocol = `${issuer}/protocol/openid-connect`;
    const user = `${instance.url}/admin/realms/${encodeURIComponent(instance.realm)}/users/{subject}`;
    return {
        GENESYSBRAIN_OIDC_ISSUER: issuer,
        GENESYSBRAIN_OIDC_AUDIENCE: CORE_CLIENT,
        GENESYSBRAIN_OIDC_JWKS_URI: `${protocol}/certs`,
        GENESYSBRAIN_OIDC_ALGORITHMS: 'RS256',
        GENESYSBRAIN_OIDC_INTROSPECTION_URI: `${protocol}/token/introspect`,
        GENESYSBRAIN_OIDC_TOKEN_URI: `${protocol}/token`,
        GENESYSBRAIN_OIDC_END_SESSIONS_URI_TEMPLATE: `${user}/logout`,
        GENESYSBRAIN_OIDC_CLIENT_ID: CORE_CLIENT,
        GENESYSBRAIN_OIDC_AUTHORIZATION_URI: `${protocol}/auth`,
        GENESYSBRAIN_OIDC_USER_STATE_URI_TEMPLATE: user,
    };
}

/** The ID token's audience names the core, so the core may introspect it, and the core alone besides the client. */
const coreAudienceMapper = {
    name: 'audience: genesysbrain-core',
    protocol: 'openid-connect',
    protocolMapper: 'oidc-audience-mapper',
    config: { 'included.client.audience': CORE_CLIENT, 'id.token.claim': 'true', 'access.token.claim': 'true', 'introspection.token.claim': 'true' },
};

/** A client as the code has it: `asksAdmin`, whether it asks the admin interface by a token of its own. */
type ClientDescription = {
    readonly clientId: string; readonly representation: Record<string, unknown>; readonly mappers: readonly (typeof coreAudienceMapper)[]; readonly asksAdmin: boolean;
};

/** What a realm is applied with: the core's client's secret and the core's public origin, and the TEST clients' secret in a TEST realm alone. */
export type RealmOptions = {
    readonly coreSecret: string; readonly coreOrigin: string; readonly testSecret: string | null; readonly lifetimes?: ProviderLifetimes;
};

/** A client that keeps a secret and signs no one in: its service account is its one way to a token. */
const confidentialClient = (clientId: string, name: string, secret: string) => ({
    clientId, name, enabled: true, publicClient: false, protocol: 'openid-connect',
    clientAuthenticatorType: 'client-secret', secret, serviceAccountsEnabled: true,
    standardFlowEnabled: false, directAccessGrantsEnabled: false, implicitFlowEnabled: false,
});

function clients({ coreSecret, coreOrigin, testSecret }: RealmOptions): ClientDescription[] {
    const publicClient = (clientId: string, name: string, directGrants: boolean) => ({
        clientId, name, enabled: true, publicClient: true, protocol: 'openid-connect',
        standardFlowEnabled: !directGrants, directAccessGrantsEnabled: directGrants, implicitFlowEnabled: false,
        serviceAccountsEnabled: false, redirectUris: directGrants ? [] : [APP_REDIRECT_URI],
        attributes: { 'pkce.code.challenge.method': 'S256' },
    });
    // The core signs a person in with the code and PKCE. Every other grant this version of the provider has a switch for is said off, since
    // it keeps an attribute it is not told of and one turned on by hand would stay. So is a web origin, which it makes of the callback where
    // none is said; and so is the full scope, which puts every role of whoever signs in in the token the core is given: the roles its tokens
    // may carry are said one by one, and are one (applyCoreRole).
    const core = {
        ...confidentialClient(CORE_CLIENT, 'GenesysBrain core', coreSecret),
        standardFlowEnabled: true, redirectUris: [coreCallbackOf(coreOrigin)], webOrigins: [], fullScopeAllowed: false,
        attributes: {
            'pkce.code.challenge.method': 'S256',
            'oauth2.device.authorization.grant.enabled': 'false', 'oauth2.jwt.authorization.grant.enabled': 'false',
            'oidc.ciba.grant.enabled': 'false', 'standard.token.exchange.enabled': 'false',
        },
    };
    const described: ClientDescription[] = [
        { clientId: CORE_CLIENT, representation: core, mappers: [], asksAdmin: true },
        { clientId: APP_CLIENT, representation: publicClient(APP_CLIENT, 'GenesysBrain app', false), mappers: [coreAudienceMapper], asksAdmin: false },
    ];
    if (testSecret !== null) {
        described.push(
            { clientId: TEST_CLIENT_THIS_SERVICE, representation: publicClient(TEST_CLIENT_THIS_SERVICE, 'TEST oracle', true), mappers: [coreAudienceMapper], asksAdmin: false },
            { clientId: TEST_CLIENT_ANOTHER_SERVICE, representation: publicClient(TEST_CLIENT_ANOTHER_SERVICE, 'TEST another service', true), mappers: [], asksAdmin: false },
            // It asks as the core does, and is refused for the role that it lacks and for nothing else.
            {
                clientId: TEST_CLIENT_WITHOUT_PERMISSION, representation: confidentialClient(TEST_CLIENT_WITHOUT_PERMISSION, 'TEST without permission', testSecret),
                mappers: [], asksAdmin: true,
            },
        );
    }
    return described;
}

/** One line per part: what the run found and did. A second run says `kept` for every one. */
export type Applied = { readonly part: string; readonly action: 'created' | 'updated' | 'kept' };

function differs(current: Record<string, unknown>, wanted: Record<string, unknown>): boolean {
    return Object.entries(wanted).some(([key, value]) => {
        if (key === 'secret') return false;
        const now = current[key];
        if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
            return differs((now ?? {}) as Record<string, unknown>, value as Record<string, unknown>);
        }
        return JSON.stringify(now) !== JSON.stringify(value);
    });
}

/** Holds the roles mapped at `path`, an account's or a client's scope, to `manage-users` of realm-management alone: whether it was missing, and what it took away. */
async function holdToManageUsers(admin: Admin, path: string): Promise<{ readonly missing: boolean; readonly taken: readonly string[] }> {
    type Role = { readonly name: string };
    const mapped = expect(await admin.request('GET', path), [200], `reading ${path}`).body as {
        readonly realmMappings?: readonly Role[]; readonly clientMappings?: Readonly<Record<string, { readonly id: string; readonly mappings: readonly Role[] }>>;
    };
    const held = [
        ...(mapped.realmMappings ?? []).map((role) => ({ of: 'realm', name: `the realm's ${role.name}`, role })),
        ...Object.entries(mapped.clientMappings ?? {}).flatMap(([client, { id, mappings }]) => mappings.map((role) => ({ of: `clients/${id}`, name: `${client}/${role.name}`, role }))),
    ];
    const others = held.filter(({ name }) => name !== 'realm-management/manage-users');
    const missing = others.length === held.length;
    if (missing) {
        const management = ((await admin.request('GET', '/clients?clientId=realm-management')).body as Record<string, unknown>[])[0];
        const role = expect(await admin.request('GET', `/clients/${String(management?.id)}/roles/manage-users`), [200], 'reading manage-users').body;
        expect(await admin.request('POST', `${path}/clients/${String(management?.id)}`, [role]), [204], `adding manage-users to ${path}`);
    }
    for (const { of, name, role } of others) expect(await admin.request('DELETE', `${path}/${of}`, [role]), [204], `taking ${name} from ${path}`);
    return { missing, taken: others.map(({ name }) => name) };
}

/**
 * The core's one role: `manage-users` of realm-management reads a person's state and ends her sessions, and nothing less does both.
 * Its service account holds it and no other, whichever way another came -- the realm's default ones, one given by hand, a group's --;
 * and its tokens may carry it and no other, those of the people who sign in through it among them.
 */
async function applyCoreRole(admin: Admin): Promise<Applied[]> {
    const core = ((await admin.request('GET', `/clients?clientId=${CORE_CLIENT}`)).body as Record<string, unknown>[])[0];
    const client = `/clients/${String(core?.id)}`;
    const { id } = expect(await admin.request('GET', `${client}/service-account-user`), [200], 'reading the core\'s service account').body as { id?: unknown };
    const account = await holdToManageUsers(admin, `/users/${String(id)}/role-mappings`);
    const groups = expect(await admin.request('GET', `/users/${String(id)}/groups`), [200], 'reading the core\'s groups').body as readonly { readonly id: string; readonly name: string }[];
    for (const group of groups) expect(await admin.request('DELETE', `/users/${String(id)}/groups/${group.id}`), [204], `taking the core's service account out of ${group.name}`);
    const scope = await holdToManageUsers(admin, `${client}/scope-mappings`);
    const said = (what: string, missing: boolean, taken: readonly string[]): Applied[] => [
        { part: `${what} ${CORE_CLIENT}/manage-users`, action: missing ? 'created' : 'kept' },
        { part: `no other ${what}: ${CORE_CLIENT}${taken.length === 0 ? '' : ` (taken away: ${taken.join(', ')})`}`, action: taken.length === 0 ? 'kept' : 'updated' },
    ];
    return [...said('role', account.missing, [...account.taken, ...groups.map(({ name }) => `the group ${name}`)]), ...said('role in scope', scope.missing, scope.taken)];
}

/**
 * The admin interface's scope held among a client's default ones, which every token of the client's has: whoever asks for a token names no
 * scope, since a provider refuses a name that it does not know. In a realm that has none there is nothing to give, and nothing is refused.
 */
async function holdAdminScope(admin: Admin, id: string, clientId: string): Promise<Applied> {
    const part = `client scope ${clientId}/${ADMIN_SCOPE}`;
    const listed = async (path: string): Promise<string | undefined> => {
        const scopes = expect(await admin.request('GET', path), [200], `reading ${path}`).body as readonly { readonly id: string; readonly name: string }[];
        return scopes.find(({ name }) => name === ADMIN_SCOPE)?.id;
    };
    const scope = await listed('/client-scopes');
    if (scope === undefined) return { part: `${part} (none in this realm: apply this again once its Keycloak is raised past 26.8.1)`, action: 'kept' };
    if (await listed(`/clients/${id}/default-client-scopes`) === scope) return { part, action: 'kept' };
    // Put among the default ones while it is an optional one it stays where it is, and the answer does not say so: it is taken out first.
    const optional = await listed(`/clients/${id}/optional-client-scopes`) === scope;
    if (optional) expect(await admin.request('DELETE', `/clients/${id}/optional-client-scopes/${scope}`), [204], `taking ${ADMIN_SCOPE} out of ${clientId}'s optional scopes`);
    expect(await admin.request('PUT', `/clients/${id}/default-client-scopes/${scope}`), [204], `giving ${clientId} ${ADMIN_SCOPE}`);
    return { part, action: optional ? 'updated' : 'created' };
}

/** A client, its mappers and its scope held to their description, each made where it is not there: the client's id, and a line for each part. */
async function applyClient(admin: Admin, client: ClientDescription): Promise<{ readonly id: string; readonly applied: readonly Applied[] }> {
    const applied: Applied[] = [];
    const found = expect(await admin.request('GET', `/clients?clientId=${encodeURIComponent(client.clientId)}`), [200], `reading ${client.clientId}`);
    const current = (found.body as Record<string, unknown>[])[0];
    let id: string;
    if (current === undefined) {
        const created = expect(await admin.request('POST', '/clients', client.representation), [201], `creating ${client.clientId}`);
        id = String(created.location).split('/').pop() as string;
        applied.push({ part: `client ${client.clientId}`, action: 'created' });
    } else {
        id = String(current.id);
        const secret = client.representation.secret === undefined ? null
            : (expect(await admin.request('GET', `/clients/${id}/client-secret`), [200], `reading ${client.clientId}'s secret`).body as { value?: unknown }).value;
        const secretKept = client.representation.secret === undefined || secret === client.representation.secret;
        if (differs(current, client.representation) || !secretKept) {
            expect(await admin.request('PUT', `/clients/${id}`, { ...current, ...client.representation }), [204], `updating ${client.clientId}`);
            applied.push({ part: `client ${client.clientId}`, action: 'updated' });
        } else {
            applied.push({ part: `client ${client.clientId}`, action: 'kept' });
        }
    }
    const mappers = expect(await admin.request('GET', `/clients/${id}/protocol-mappers/models`), [200], `reading ${client.clientId}'s mappers`).body as Record<string, unknown>[];
    for (const mapper of client.mappers) {
        const there = mappers.find((m) => m.name === mapper.name);
        if (there === undefined) {
            expect(await admin.request('POST', `/clients/${id}/protocol-mappers/models`, mapper), [201], `adding ${mapper.name}`);
            applied.push({ part: `mapper ${client.clientId}/${mapper.name}`, action: 'created' });
        } else if (differs(there, mapper)) {
            expect(await admin.request('PUT', `/clients/${id}/protocol-mappers/models/${String(there.id)}`, { ...there, ...mapper }), [204], `updating ${mapper.name}`);
            applied.push({ part: `mapper ${client.clientId}/${mapper.name}`, action: 'updated' });
        } else {
            applied.push({ part: `mapper ${client.clientId}/${mapper.name}`, action: 'kept' });
        }
    }
    if (client.asksAdmin) applied.push(await holdAdminScope(admin, id, client.clientId));
    return { id, applied };
}

/**
 * A client that makes the realm's people and removes them, and signs no one in, as the rehearsal asks for one (deploy/README.md, section 8):
 * it keeps a secret, its service account holds `manage-users` of realm-management and no other role, and the admin interface takes its
 * tokens. The realm is there already.
 */
export async function applyPeopleClient(instance: Instance, clientId: string, name: string, secret: string): Promise<Applied[]> {
    const admin = await signInAsAdministrator(instance);
    expect(await admin.request('GET', ''), [200], `reading the realm ${instance.realm}`);
    const { id, applied } = await applyClient(admin, { clientId, representation: confidentialClient(clientId, name, secret), mappers: [], asksAdmin: true });
    const account = expect(await admin.request('GET', `/clients/${id}/service-account-user`), [200], `reading ${clientId}'s service account`).body as { id?: unknown };
    const { missing, taken } = await holdToManageUsers(admin, `/users/${String(account.id)}/role-mappings`);
    return [
        ...applied, { part: `role ${clientId}/manage-users`, action: missing ? 'created' : 'kept' },
        { part: `no other role: ${clientId}${taken.length === 0 ? '' : ` (taken away: ${taken.join(', ')})`}`, action: taken.length === 0 ? 'kept' : 'updated' },
    ];
}

/**
 * Applies the description to `instance`: the realm, its lifetimes -- the realm's unless given, a time realm's --, its
 * clients and their mappers, the core's one role.
 */
export async function applyRealm(instance: Instance, options: RealmOptions): Promise<Applied[]> {
    const applied: Applied[] = [];
    const admin = await signInAsAdministrator(instance);
    const realmRepresentation = {
        realm: instance.realm, enabled: true, displayName: options.testSecret !== null ? 'GenesysBrain TEST' : 'GenesysBrain',
        ...keycloakLifetimes(options.lifetimes ?? REALM_LIFETIMES), ...REFRESH_POLICY,
    };
    const realm = await admin.request('GET', '');
    if (realm.status === 404) {
        expect(await admin.root('POST', '', realmRepresentation), [201], 'creating the realm');
        applied.push({ part: `realm ${instance.realm}`, action: 'created' });
    } else {
        expect(realm, [200], 'reading the realm');
        if (differs(realm.body as Record<string, unknown>, realmRepresentation)) {
            expect(await admin.request('PUT', '', realmRepresentation), [204], 'updating the realm');
            applied.push({ part: `realm ${instance.realm}`, action: 'updated' });
        } else {
            applied.push({ part: `realm ${instance.realm}`, action: 'kept' });
        }
    }

    for (const client of clients(options)) applied.push(...(await applyClient(admin, client)).applied);
    applied.push(...await applyCoreRole(admin));
    // No offline access, anywhere a sign-in could be given it: the realm's default roles, its default scopes, each client's.
    const realmNow = expect(await admin.request('GET', ''), [200], 'reading the realm').body as { defaultRole?: { id?: string } };
    const defaultRole = String(realmNow.defaultRole?.id);
    const composites = expect(await admin.request('GET', `/roles-by-id/${defaultRole}/composites`), [200], 'reading the default roles').body as Record<string, unknown>[];
    const offlineRole = composites.find((role) => role.name === 'offline_access');
    if (offlineRole === undefined) {
        applied.push({ part: 'no offline access: default roles', action: 'kept' });
    } else {
        expect(await admin.request('DELETE', `/roles-by-id/${defaultRole}/composites`, [offlineRole]), [204], 'removing offline_access from the default roles');
        applied.push({ part: 'no offline access: default roles', action: 'updated' });
    }
    const scopes = expect(await admin.request('GET', '/client-scopes'), [200], 'reading the client scopes').body as Record<string, unknown>[];
    const offlineScope = scopes.find((scope) => scope.name === 'offline_access');
    if (offlineScope !== undefined) {
        const scopeId = String(offlineScope.id);
        for (const list of ['default-default-client-scopes', 'default-optional-client-scopes']) {
            const held = expect(await admin.request('GET', `/${list}`), [200], `reading ${list}`).body as Record<string, unknown>[];
            if (held.some((scope) => scope.id === scopeId)) {
                expect(await admin.request('DELETE', `/${list}/${scopeId}`), [204], `removing offline_access from ${list}`);
                applied.push({ part: `no offline access: realm ${list}`, action: 'updated' });
            } else {
                applied.push({ part: `no offline access: realm ${list}`, action: 'kept' });
            }
        }
        // Every client of the realm, the built-in ones included: a public one among them (admin-cli) takes any user's
        // password, and a client this description does not name is a client nobody would check. A bearer-only client
        // issues no token, so its scopes give nothing; the instance refuses a change to realm-management's (403).
        const everyClient = expect(await admin.request('GET', '/clients'), [200], 'reading the clients').body as Record<string, unknown>[];
        for (const client of everyClient) {
            if (client.bearerOnly === true) {
                applied.push({ part: `no offline access: ${String(client.clientId)} (bearer-only, issues no token)`, action: 'kept' });
                continue;
            }
            for (const list of ['default-client-scopes', 'optional-client-scopes']) {
                const held = expect(await admin.request('GET', `/clients/${String(client.id)}/${list}`), [200], `reading ${String(client.clientId)}'s ${list}`).body as Record<string, unknown>[];
                if (held.some((scope) => scope.id === scopeId)) {
                    expect(await admin.request('DELETE', `/clients/${String(client.id)}/${list}/${scopeId}`), [204], `removing offline_access from ${String(client.clientId)}`);
                    applied.push({ part: `no offline access: ${String(client.clientId)} ${list}`, action: 'updated' });
                } else {
                    applied.push({ part: `no offline access: ${String(client.clientId)} ${list}`, action: 'kept' });
                }
            }
        }
    }
    return applied;
}

/**
 * Where the realm still gives offline access, read back rather than inferred from a refusal: whether the default roles hold the role,
 * which clients that can issue a token hold the scope, by name, and how many users hold the role of their own. All empty, none can be
 * had; each part is read alone, so a regression of one is seen even while the other still refuses.
 */
export async function offlineAccessHeld(instance: Instance): Promise<{ readonly defaultRoles: boolean; readonly clients: readonly string[]; readonly users: number }> {
    const admin = await signInAsAdministrator(instance);
    const realm = expect(await admin.request('GET', ''), [200], 'reading the realm').body as { defaultRole?: { id?: string } };
    const composites = expect(await admin.request('GET', `/roles-by-id/${String(realm.defaultRole?.id)}/composites`), [200], 'reading the default roles').body as Record<string, unknown>[];
    const scopes = expect(await admin.request('GET', '/client-scopes'), [200], 'reading the client scopes').body as Record<string, unknown>[];
    const scopeId = scopes.find((scope) => scope.name === 'offline_access')?.id;
    const holding: string[] = [];
    if (scopeId !== undefined) {
        for (const list of ['default-default-client-scopes', 'default-optional-client-scopes']) {
            const held = expect(await admin.request('GET', `/${list}`), [200], `reading ${list}`).body as Record<string, unknown>[];
            if (held.some((scope) => scope.id === scopeId)) holding.push(`(realm ${list})`);
        }
        for (const client of expect(await admin.request('GET', '/clients'), [200], 'reading the clients').body as Record<string, unknown>[]) {
            if (client.bearerOnly === true) continue; // issues no token: its scopes give nothing
            for (const list of ['default-client-scopes', 'optional-client-scopes']) {
                const held = expect(await admin.request('GET', `/clients/${String(client.id)}/${list}`), [200], 'reading a client\'s scopes').body as Record<string, unknown>[];
                if (held.some((scope) => scope.id === scopeId)) holding.push(String(client.clientId));
            }
        }
    }
    const users = expect(await admin.request('GET', '/roles/offline_access/users'), [200, 404], 'reading the role\'s users');
    return {
        defaultRoles: composites.some((role) => role.name === 'offline_access'),
        clients: [...new Set(holding)].sort(),
        users: users.status === 404 ? 0 : (users.body as unknown[]).length,
    };
}

/** A realm's refresh policy, read back from the instance. */
export async function realmRefreshPolicy(instance: Instance): Promise<{ readonly revokeRefreshToken: boolean; readonly refreshTokenMaxReuse: number }> {
    const admin = await signInAsAdministrator(instance);
    const realm = expect(await admin.request('GET', ''), [200], 'reading the realm').body as Record<string, unknown>;
    return { revokeRefreshToken: realm.revokeRefreshToken === true, refreshTokenMaxReuse: Number(realm.refreshTokenMaxReuse ?? 0) };
}

/** A realm's lifetimes, read back from the instance rather than from the description that applied them. */
export async function realmLifetimes(instance: Instance): Promise<ProviderLifetimes> {
    const admin = await signInAsAdministrator(instance);
    const realm = expect(await admin.request('GET', ''), [200], 'reading the realm').body as Record<string, unknown>;
    return { tokenSeconds: Number(realm.accessTokenLifespan), sessionIdleSeconds: Number(realm.ssoSessionIdleTimeout), sessionMaxSeconds: Number(realm.ssoSessionMaxLifespan) };
}

/**
 * What the admin interface answers a client that asks it, by a token of its own, after a person who is nobody: 404 where the client may ask
 * after people, 403 where its account has not the role for it, 401 where its token has not the interface's scope.
 */
export async function answeredToClient(instance: Pick<Instance, 'url' | 'realm'>, clientId: string, secret: string): Promise<number> {
    const realm = encodeURIComponent(instance.realm);
    const granted = expect(await call('POST', `${instance.url}/realms/${realm}/protocol/openid-connect/token`, {
        form: { grant_type: 'client_credentials', client_id: clientId, client_secret: secret },
    }), [200], `${clientId} asking for its token`).body as { access_token?: unknown };
    return (await call('GET', `${instance.url}/admin/realms/${realm}/users/${randomUUID()}`, { headers: { authorization: `Bearer ${String(granted.access_token)}` } })).status;
}

/** What a TEST sign-in or a refresh holds: the ID token the oracle exchanges, and the refresh token that renews it. */
export type TestTokens = { readonly idToken: string; readonly refreshToken: string };

function tokensOf(answer: Answer, what: string): TestTokens {
    const { id_token: idToken, refresh_token: refreshToken } = answer.body as { id_token?: unknown; refresh_token?: unknown };
    if (typeof idToken !== 'string' || typeof refreshToken !== 'string') throw new Error(`${what}: no ID token or no refresh token`);
    return { idToken, refreshToken };
}

/**
 * A TEST user's sign-in at a TEST client with the password grant, asking offline access if `offline` says so: the tokens,
 * or null when the provider refuses the sign-in (a 400, as an `invalid_scope` is).
 */
export async function signInAsTestUser(instance: Pick<Instance, 'url' | 'realm'>, client: string, username: string, password: string, offline = false): Promise<TestTokens | null> {
    const answer = expect(await call('POST', `${instance.url}/realms/${encodeURIComponent(instance.realm)}/protocol/openid-connect/token`, {
        form: { grant_type: 'password', client_id: client, username, password, scope: offline ? 'openid email offline_access' : 'openid email' },
    }), [200, 400], `${username} signing in`);
    return answer.status === 400 ? null : tokensOf(answer, `${username} signing in`);
}

/** A TEST client's refresh of a sign-in: new tokens, or null when the provider refuses it. */
export async function refreshAsTestUser(instance: Pick<Instance, 'url' | 'realm'>, client: string, refreshToken: string): Promise<TestTokens | null> {
    const answer = await call('POST', `${instance.url}/realms/${encodeURIComponent(instance.realm)}/protocol/openid-connect/token`, {
        form: { grant_type: 'refresh_token', client_id: client, refresh_token: refreshToken },
    });
    if (answer.status !== 200) return null;
    return tokensOf(answer, 'a refresh');
}

/**
 * What an authentication at the app's client holds beside its tokens: the provider's session, as a browser keeps it, its cookies
 * by the header they go back in. A TEST value of the run's, written nowhere.
 */
export type BrowserTokens = TestTokens & { readonly browser: string };

/** An authentication request of the app's client: the authorization code with PKCE, the `nonce` it commits to given or not. */
function authenticationRequest(instance: Pick<Instance, 'url' | 'realm'>, nonce: string | null, silent: boolean): { readonly address: string; readonly verifier: string } {
    const verifier = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({
        client_id: APP_CLIENT, redirect_uri: APP_REDIRECT_URI, response_type: 'code', scope: 'openid email', state: randomBytes(8).toString('hex'),
        code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
        ...(nonce === null ? {} : { nonce }), ...(silent ? { prompt: 'none' } : {}),
    });
    return { address: `${instance.url}/realms/${encodeURIComponent(instance.realm)}/protocol/openid-connect/auth?${query}`, verifier };
}

/** Where the login form of a page the provider served posts to, as a browser reads it; undefined on a page without one. */
export function loginFormOf(page: string): string | undefined {
    return /<form[^>]*id="kc-form-login"[^>]*action="([^"]+)"/s.exec(page)?.[1]?.replaceAll('&amp;', '&');
}

/** The cookies an answer sets, on those a browser held, in a map of its own: one it empties is gone. */
export function cookiesAfter(held: ReadonlyMap<string, string>, response: Response): Map<string, string> {
    const cookies = new Map(held);
    for (const cookie of response.headers.getSetCookie()) {
        const [pair = ''] = cookie.split(';');
        const at = pair.indexOf('=');
        if (pair.slice(at + 1) === '') cookies.delete(pair.slice(0, at));
        else cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return cookies;
}

/** The cookies a browser holds, by the header it sends them back in. */
export const cookieHeader = (cookies: ReadonlyMap<string, string>): string => [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');

/** The code the provider sent the browser back with, and its tokens: or null when it sent back none, an error (`login_required`) in its place. */
async function tokensOfRedirect(instance: Pick<Instance, 'url' | 'realm'>, answer: Response, verifier: string, cookies: ReadonlyMap<string, string>): Promise<BrowserTokens | null> {
    const location = answer.headers.get('location');
    const code = location === null ? null : new URL(location).searchParams.get('code');
    if (code === null) return null;
    const tokens = expect(await call('POST', `${instance.url}/realms/${encodeURIComponent(instance.realm)}/protocol/openid-connect/token`, {
        form: { grant_type: 'authorization_code', client_id: APP_CLIENT, redirect_uri: APP_REDIRECT_URI, code, code_verifier: verifier },
    }), [200], 'a code at the token endpoint');
    return { ...tokensOf(tokens, 'a code at the token endpoint'), browser: cookieHeader(cookies) };
}

/**
 * A TEST user's authentication at the app's client, as a browser makes it: the authentication request, with the `nonce` given
 * or none, the login form the provider serves, its credentials, and the code at the token endpoint. The tokens and the
 * provider's session, or null when the provider signs nobody in: a disabled user's form answers with the form.
 */
export async function authenticateInBrowser(instance: Pick<Instance, 'url' | 'realm'>, username: string, password: string, nonce: string | null): Promise<BrowserTokens | null> {
    const { address, verifier } = authenticationRequest(instance, nonce, false);
    const page = await fetch(address, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    const action = loginFormOf(await page.text());
    if (page.status !== 200 || action === undefined) throw new Error(`${username} signing in: the provider answered ${page.status} and no login form`);
    const seen = cookiesAfter(new Map(), page);
    const posted = await fetch(action, {
        method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: cookieHeader(seen) },
        body: new URLSearchParams({ username, password, credentialId: '' }).toString(), signal: AbortSignal.timeout(10_000),
    });
    await posted.arrayBuffer();
    return tokensOfRedirect(instance, posted, verifier, cookiesAfter(seen, posted));
}

/**
 * An authentication with no prompt, in the provider's session `browser` holds, with the new request's `nonce`: how a console
 * renews. The tokens, or null when the provider answers with no code: `login_required`, the session ended.
 */
export async function silentAuthentication(instance: Pick<Instance, 'url' | 'realm'>, browser: string, nonce: string): Promise<BrowserTokens | null> {
    const { address, verifier } = authenticationRequest(instance, nonce, true);
    const answer = await fetch(address, { redirect: 'manual', headers: { cookie: browser }, signal: AbortSignal.timeout(10_000) });
    await answer.arrayBuffer();
    const held = new Map(browser.split('; ').map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)] as const));
    return tokensOfRedirect(instance, answer, verifier, cookiesAfter(held, answer));
}
