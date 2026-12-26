// TEST MATERIAL ONLY. An identity provider in memory: as much of Keycloak's admin interface as tools/idp/keycloak.ts asks of it, and as a client
// asks of it by a token of its own, the core's among them. It answers as two versions were measured to, live: 26.8.1; and 26.8.4, whose admin
// interface takes no client's token without the client scope `kc-admin-api`, which it makes in every realm and gives to its own clients
// alone. It keeps what a wrong description would trip on: a client made with no web origin said takes its redirect's; a change that does not
// name an attribute leaves it, and one that empties it takes it away; a service account is made with the realm's default role; a scope that
// is among a client's optional ones stays there when it is put among the default ones, with the answer of one that moved; a list comes back
// in another order at each reading. What it does not know it refuses, by an error.

import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import type { Instance } from '../keycloak.ts';

/** The versions it answers as. */
export const TEST_VERSIONS = ['26.8.1', '26.8.4'] as const;
export type TestVersion = (typeof TEST_VERSIONS)[number];

type Fields = Record<string, unknown>;
type Role = { readonly id: string; readonly name: string };
export type TestClient = {
    readonly id: string;
    fields: Fields;
    secret: string | null;
    /** Its client scopes, by their names. */
    readonly scopes: { readonly default: string[]; readonly optional: string[] };
    readonly mappers: Fields[];
    /** The client's own roles, which an account may be given. */
    readonly roles: readonly Role[];
    /** The roles its tokens may carry with its full scope off, the realm's under 'realm' and each client's under its id. */
    readonly roleScope: Map<string, Role[]>;
    /** Its service account's roles, kept the same way, and its groups. */
    readonly account: { readonly id: string; readonly roles: Map<string, Role[]>; readonly groups: Role[] } | null;
};

export type TestInstance = {
    readonly at: Instance;
    /** The realm's clients by their names, the provider's own among them, as a hand at its console would find them: for a lesson to change. */
    readonly clients: Map<string, TestClient>;
    /** The realm's people by their subjects, how many sessions each has: for a lesson to make. */
    readonly people: Map<string, { enabled: boolean; sessions: number }>;
    /** A client made as the provider makes one: `fields` with what it adds. */
    make(fields: Fields): TestClient;
    /** The later version started on the store of the earlier one. */
    raise(): void;
    /** `asking` with the platform's fetch answered here: what it gave, and every request of it that asked for a change. */
    asked<T>(asking: () => Promise<T>): Promise<{ readonly gave: T; readonly writes: readonly string[] }>;
};

/** What a client's own token carries, from when it was issued: the client's default scopes, and its account's roles of realm-management. */
type Granted = { readonly scopes: readonly string[]; readonly roles: readonly string[] };

const named = (...names: string[]): Role[] => names.map((name) => ({ id: randomUUID(), name }));

export function testInstance(
    at: Instance = { url: 'https://provider.example.test', realm: 'TEST', adminUsername: 'TEST-admin', adminPassword: 'TEST-password' }, version: TestVersion = '26.8.4',
): TestInstance {
    const scopes = named('offline_access', 'web-origins', 'roles', 'email', 'phone');
    const defaultRole = { id: randomUUID(), name: 'default-roles-test' };
    const composites = named('offline_access', 'uma_authorization');
    const realmScopes = { default: ['web-origins', 'roles', 'email'], optional: ['offline_access', 'phone'] };
    const clients = new Map<string, TestClient>();
    const people: TestInstance['people'] = new Map();
    const granted = new Map<string, Granted>();
    let realm: Fields | null = null;
    let running = version;
    let readings = 0;

    function make(given: Fields, roles: readonly Role[] = []): TestClient {
        const { secret, ...fields } = given;
        const redirects = (fields.redirectUris ?? []) as readonly string[];
        const client: TestClient = {
            id: randomUUID(), secret: typeof secret === 'string' ? secret : null, roles, mappers: [], roleScope: new Map(),
            fields: {
                fullScopeAllowed: true, redirectUris: [], webOrigins: [...new Set(redirects.filter((uri) => uri.startsWith('http')).map((uri) => new URL(uri).origin))],
                ...fields, attributes: { realm_client: 'false', ...(fields.attributes as Fields | undefined) },
            },
            scopes: { default: [...realmScopes.default], optional: [...realmScopes.optional] },
            account: fields.serviceAccountsEnabled === true ? { id: randomUUID(), roles: new Map([['realm', [defaultRole]]]), groups: [] } : null,
        };
        clients.set(String(fields.clientId), client);
        return client;
    }
    function makeRealm(fields: Fields): void {
        realm = { ...fields, defaultRole };
        make({ clientId: 'realm-management', bearerOnly: true }, named('manage-users', 'view-users', 'realm-admin'));
        make({ clientId: 'broker', bearerOnly: true }, named('read-token'));
        make({ clientId: 'admin-cli', publicClient: true, directAccessGrantsEnabled: true });
        if (running === '26.8.4') makeAdminScope();
    }
    /** What the later version makes in a realm, in a new one and, at its start, in one that the earlier made. */
    function makeAdminScope(): void {
        scopes.push(...named('kc-admin-api'));
        clients.get('admin-cli')?.scopes.default.push('kc-admin-api');
    }

    /** A token of a client's own, by its id and its secret, in the header or in the form. */
    function grant(authorization: string | null, form: URLSearchParams): Response {
        const [id, secret] = authorization === null ? [form.get('client_id'), form.get('client_secret')]
            : Buffer.from(authorization.replace(/^Basic /, ''), 'base64').toString('utf8').split(':').map((part) => new URLSearchParams(`v=${part}`).get('v'));
        const client = clients.get(String(id));
        if (form.get('grant_type') !== 'client_credentials' || client === undefined || client.account === null || client.secret !== secret) return new Response(null, { status: 401 });
        const management = String(clients.get('realm-management')?.id);
        const [held, inScope] = [client.account.roles, client.roleScope].map((roles) => (roles.get(management) ?? []).map(({ name }) => name)) as [string[], string[]];
        const token = `TEST-granted-${granted.size}`;
        granted.set(token, { scopes: [...client.scopes.default], roles: held.filter((name) => client.fields.fullScopeAllowed === true || inScope.includes(name)) });
        return Response.json({ access_token: token, token_type: 'Bearer', expires_in: 60 });
    }

    /** What the admin interface answers a client of a person: its token is held to the scope, where this version asks for it, then to the role; then she is looked for. */
    function answerClient(token: Granted | undefined, method: string, path: string): readonly [status: number, body?: unknown] {
        if (token === undefined || (running === '26.8.4' && !token.scopes.includes('kc-admin-api'))) return [401, { error: 'HTTP 401 Unauthorized' }];
        if (!token.roles.includes('manage-users')) return [403, { error: 'HTTP 403 Forbidden' }];
        const [, users, subject = '', ...what] = path.split('/').map(decodeURIComponent);
        const route = [method, users, '{subject}', ...what].join(' ');
        if (!['GET users {subject}', 'POST users {subject} logout'].includes(route)) throw new Error(`the instance in memory does not know ${route}`);
        const person = people.get(subject);
        if (person === undefined) return [404, { error: 'User not found' }];
        if (method === 'GET') return [200, { id: subject, enabled: person.enabled }];
        person.sessions = 0;
        return [204];
    }

    /** What it answers of the roles mapped in `roles`, an account's or a client's scope: every one read, or some of `key`'s given or taken. */
    function mappings(roles: Map<string, Role[]>, method: string, key: string, sent: unknown): readonly [status: number, body?: unknown] {
        if (method === 'GET') {
            const mapped = [...clients].flatMap(([name, { id }]) => (roles.get(id)?.length ? [[name, { id, client: name, mappings: roles.get(id) }]] : []));
            const ofRealm = roles.get('realm') ?? [];
            return [200, { ...(ofRealm.length === 0 ? {} : { realmMappings: ofRealm }), ...(mapped.length === 0 ? {} : { clientMappings: Object.fromEntries(mapped) }) }];
        }
        const held = (roles.get(key) ?? []).filter((role) => !(sent as Role[]).some(({ id: asked }) => asked === role.id));
        roles.set(key, method === 'POST' ? [...held, ...sent as Role[]] : held);
        return [204];
    }

    /** What the instance answers a request of the realm's administrator: a status, and a body. */
    function answer(method: string, path: string, query: URLSearchParams, sent: unknown): readonly [status: number, body?: unknown, id?: string] {
        const route = `${method} ${path}`;
        const ids = path.split('/');
        const client = [...clients.values()].find(({ id }) => id === ids[2]);
        const account = [...clients.values()].find((held) => held.account?.id === ids[2])?.account;
        const shown = (of: TestClient): Fields => ({ ...of.fields, id: of.id });
        const scope = scopes.find(({ id }) => id === ids.at(-1))?.name;
        const listOf = (held: readonly string[]): readonly [number, unknown] => [200, scopes.filter(({ name }) => held.includes(name))];
        const without = (held: string[]): readonly [number] => { held.splice(0, held.length, ...held.filter((name) => name !== scope)); return [204]; };
        if (route === 'GET ') return realm === null ? [404, { error: 'Realm not found.' }] : [200, realm];
        if (route === 'PUT ') { realm = { ...realm, ...sent as Fields }; return [204]; }
        if (route === 'GET /clients') return [200, [...clients].filter(([name]) => !query.has('clientId') || query.get('clientId') === name).map(([, held]) => shown(held))];
        if (route === 'POST /clients') return [201, undefined, make(sent as Fields).id];
        if (route === 'GET /client-scopes') return [200, scopes];
        const realms = /^(GET|DELETE) \/default-(default|optional)-client-scopes/.exec(route);
        if (realms !== null) { const held = realmScopes[realms[2] as 'default' | 'optional']; return realms[1] === 'GET' ? listOf(held) : without(held); }
        if (path === `/roles-by-id/${defaultRole.id}/composites`) {
            if (method === 'GET') return [200, composites];
            for (const { id } of sent as Role[]) composites.splice(composites.findIndex((role) => role.id === id), 1);
            return [204];
        }
        if (client !== undefined) {
            const [, , , what, which] = ids;
            if (method === 'PUT' && what === undefined) {
                const { secret, id: _, ...fields } = sent as Fields;
                const attributes = Object.entries({ ...client.fields.attributes as Fields, ...fields.attributes as Fields | undefined }).filter(([, value]) => value !== '');
                client.fields = { ...client.fields, ...fields, attributes: Object.fromEntries(attributes) };
                if (typeof secret === 'string') client.secret = secret;
                return [204];
            }
            if (route.startsWith('GET') && what === 'client-secret') return [200, { type: 'secret', value: client.secret }];
            if (route.startsWith('GET') && what === 'service-account-user') return client.account === null ? [400] : [200, { id: client.account.id }];
            if (route.startsWith('GET') && what === 'roles') { const role = client.roles.find(({ name }) => name === which); return role === undefined ? [404] : [200, role]; }
            if (what === 'protocol-mappers') {
                if (method === 'GET') return [200, client.mappers];
                if (method === 'POST') { client.mappers.push({ ...sent as Fields, id: randomUUID() }); return [201]; }
                Object.assign(client.mappers.find(({ id }) => id === ids[5]) as Fields, sent);
                return [204];
            }
            if (what === 'scope-mappings') return mappings(client.roleScope, method, ids[5] ?? String(which), sent);
            const list = /^(default|optional)-client-scopes$/.exec(what ?? '')?.[1] as 'default' | 'optional' | undefined;
            if (list !== undefined && method === 'GET') return listOf(client.scopes[list]);
            if (list !== undefined && scope === undefined) return [404];
            // Out of the list that holds it, whichever of the two is asked.
            if (list !== undefined && method === 'DELETE') { Object.values(client.scopes).forEach(without); return [204]; }
            if (list !== undefined && method === 'PUT') {
                if (!Object.values(client.scopes).some((held) => held.includes(scope as string))) client.scopes[list].push(scope as string);
                return [204];
            }
        }
        if (account !== undefined && account !== null) {
            const [, , , what, of, id] = ids;
            if (what === 'role-mappings') return mappings(account.roles, method, id ?? String(of), sent);
            if (what === 'groups' && method === 'GET') return [200, account.groups];
            if (what === 'groups' && method === 'DELETE') { account.groups.splice(account.groups.findIndex((group) => group.id === of), 1); return [204]; }
        }
        throw new Error(`the instance in memory does not know ${route}`);
    }

    return {
        at, clients, people, make,
        raise() {
            running = '26.8.4';
            if (realm !== null) makeAdminScope();
        },
        async asked(asking) {
            const writes: string[] = [];
            const platform = globalThis.fetch;
            globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
                const { origin, pathname, searchParams } = new URL(String(input));
                const method = init?.method ?? 'GET';
                if (origin !== at.url) throw new Error(`asked of ${origin}`);
                if (pathname === '/realms/master/protocol/openid-connect/token') {
                    const form = new URLSearchParams(String(init?.body));
                    if (form.get('username') === at.adminUsername && form.get('password') === at.adminPassword) return Response.json({ access_token: 'TEST-administrator' });
                    return Response.json({ error: 'invalid_grant', error_description: 'Invalid user credentials' }, { status: 400 });
                }
                const authorization = new Headers(init?.headers).get('authorization');
                if (pathname === `/realms/${at.realm}/protocol/openid-connect/token`) return grant(authorization, new URLSearchParams(String(init?.body)));
                if (authorization !== 'Bearer TEST-administrator') {
                    const [status, body] = answerClient(granted.get((authorization ?? '').replace(/^Bearer /, '')), method, pathname.slice(`/admin/realms/${at.realm}`.length));
                    return new Response(body === undefined ? null : JSON.stringify(body), { status });
                }
                if (method !== 'GET') writes.push(`${method} ${pathname}`);
                const sent = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined;
                if (pathname === '/admin/realms') { makeRealm(sent as Fields); return new Response(null, { status: 201 }); }
                const [status, body, id] = answer(method, pathname.slice(`/admin/realms/${at.realm}`.length), searchParams, sent);
                const turned = readings++ % 2 === 1 ? (_: string, value: unknown) => (Array.isArray(value) ? value.toReversed() : value) : undefined;
                return new Response(body === undefined ? null : JSON.stringify(body, turned), { status, headers: id === undefined ? {} : { location: `${at.url}${pathname}/${id}` } });
            }) as typeof fetch;
            try {
                return { gave: await asking(), writes };
            } finally {
                globalThis.fetch = platform;
            }
        },
    };
}
