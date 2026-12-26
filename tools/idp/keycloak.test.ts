// The realm as code, held where no instance is needed, on an instance in memory that answers as the live one was measured to
// (testing/instance.ts): the core's client as it is made, kept by a second application, put back where a hand changed it, no other
// client touched; and the same of a client that makes the realm's people. What the code tells the core of its provider, read by the core's
// own reader: every setting it asks for, its callback the one the realm sends a code to, each template's subject a whole segment of its
// path (the ones the port refuses: packages/auth-server/src/configuration.test.ts). And a person's sign-in as a browser makes it, on a page
// and answers written here.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createSessionTerminator, createUserStateReader } from '../../packages/auth-server/src/index.ts';
import { readApiSettings, type ApiSettings } from '../../services/core/src/process/settings.ts';
import { testEnvironment } from '../../services/core/src/process/testing/environment.ts';
import {
    APP_CLIENT, APP_REDIRECT_URI, CORE_CLIENT, TEST_CLIENT_ANOTHER_SERVICE, TEST_CLIENT_THIS_SERVICE, TEST_CLIENT_WITHOUT_PERMISSION, applyPeopleClient, applyRealm, authenticateInBrowser,
    cookieHeader, cookiesAfter, coreCallbackOf, deploymentEnvironment, loginFormOf, type Applied,
} from './keycloak.ts';
import { testInstance, type TestClient, type TestInstance } from './testing/instance.ts';

process.env.TZ = 'UTC';

const INSTANCE = { url: 'https://127.0.0.1:18443', realm: 'genesysbrain-test' };
const CORE_ORIGIN = 'https://core.example.test';
const OPTIONS = { coreSecret: 'TEST-core-secret', coreOrigin: CORE_ORIGIN, testSecret: 'TEST-test-secret' };

const changed = (applied: readonly Applied[]): string[] => applied.filter(({ action }) => action !== 'kept').map(({ part, action }) => `${action} ${part}`);
const clientOf = (provider: TestInstance, name: string): TestClient => {
    const client = provider.clients.get(name);
    assert.ok(client !== undefined, name);
    return client;
};
/** The roles mapped in `roles`, an account's or a client's scope, each by whose it is. */
const rolesOf = (provider: TestInstance, roles: TestClient['roleScope']): string[] =>
    [...roles].flatMap(([key, held]) => held.map(({ name }) => `${[...provider.clients].find(([, { id }]) => id === key)?.[0] ?? key}/${name}`)).sort();
/** A client's service account's roles and groups. */
function accountOf(provider: TestInstance, name: string): string[] {
    const { account } = clientOf(provider, name);
    return account === null ? [] : [...rolesOf(provider, account.roles), ...account.groups.map((group) => `in ${group.name}`)].sort();
}
/** The roles a client's tokens may carry: with its full scope every one of whoever they are for, else its scope's. */
const carriedBy = (provider: TestInstance, name: string): string[] | 'every one' => {
    const { fields, roleScope } = clientOf(provider, name);
    return fields.fullScopeAllowed === true ? 'every one' : rolesOf(provider, roleScope);
};
/** A copy of every client but `name`, to be compared with a later one. */
const othersThan = (provider: TestInstance, name: string): Map<string, TestClient> => structuredClone(new Map([...provider.clients].filter(([held]) => held !== name)));

test('the core\'s client as the realm is made: the code with S256 to the core\'s one callback, no other way to a token of a person\'s and no web origin, its service account of one role and its tokens of no other; the app\'s client a person signs in at beside it', async () => {
    for (const testSecret of [null, OPTIONS.testSecret]) {
        const provider = testInstance();
        await provider.asked(() => applyRealm(provider.at, { ...OPTIONS, testSecret }));
        const { fields, secret } = clientOf(provider, CORE_CLIENT);
        assert.deepEqual([fields.enabled, fields.publicClient, fields.clientAuthenticatorType, secret], [true, false, 'client-secret', 'TEST-core-secret']);
        assert.deepEqual([fields.standardFlowEnabled, fields.redirectUris, fields.webOrigins], [true, ['https://core.example.test/oauth/callback'], []]);
        assert.deepEqual([fields.implicitFlowEnabled, fields.directAccessGrantsEnabled], [false, false]);
        assert.deepEqual(fields.attributes, {
            realm_client: 'false', 'pkce.code.challenge.method': 'S256', 'oauth2.device.authorization.grant.enabled': 'false',
            'oauth2.jwt.authorization.grant.enabled': 'false', 'oidc.ciba.grant.enabled': 'false', 'standard.token.exchange.enabled': 'false',
        });
        assert.deepEqual([fields.serviceAccountsEnabled, accountOf(provider, CORE_CLIENT), carriedBy(provider, CORE_CLIENT)], [true, ['realm-management/manage-users'], ['realm-management/manage-users']]);
        const app = clientOf(provider, APP_CLIENT);
        assert.deepEqual([app.fields.publicClient, app.fields.standardFlowEnabled, app.fields.redirectUris, app.account], [true, true, ['http://127.0.0.1/callback'], null]);
        assert.deepEqual(app.mappers.map(({ config }) => (config as Record<string, unknown>)['included.client.audience']), [CORE_CLIENT]);
        for (const name of [TEST_CLIENT_THIS_SERVICE, TEST_CLIENT_ANOTHER_SERVICE, TEST_CLIENT_WITHOUT_PERMISSION]) {
            assert.equal(provider.clients.has(name), testSecret !== null, `${name}: a TEST realm's alone`);
            if (testSecret === null) continue;
            const { fields: test } = clientOf(provider, name);
            assert.deepEqual([test.standardFlowEnabled, test.redirectUris, test.webOrigins], [false, [], []], `${name}: none of the core's sign-in`);
            assert.deepEqual([accountOf(provider, name), carriedBy(provider, name)], [name === TEST_CLIENT_WITHOUT_PERMISSION ? ['realm/default-roles-test'] : [], 'every one'], `${name}: none of the core's role`);
        }
    }
});

test('the realm applied again: every part kept, nothing asked to change; applied with another origin of the core\'s, its callback is that one\'s alone', async () => {
    const provider = testInstance();
    const first = await provider.asked(() => applyRealm(provider.at, OPTIONS));
    assert.ok(changed(first.gave).includes(`created client ${CORE_CLIENT}`) && first.writes.length > 0, 'the control: the first one writes');
    for (let again = 0; again < 2; again += 1) {
        const { gave, writes } = await provider.asked(() => applyRealm(provider.at, OPTIONS));
        assert.deepEqual([changed(gave), writes], [[], []]);
        assert.equal(gave.length, first.gave.length);
    }
    const moved = await provider.asked(() => applyRealm(provider.at, { ...OPTIONS, coreOrigin: 'https://moved.example.test' }));
    assert.deepEqual([changed(moved.gave), moved.writes.length], [[`updated client ${CORE_CLIENT}`], 1]);
    assert.deepEqual(clientOf(provider, CORE_CLIENT).fields.redirectUris, ['https://moved.example.test/oauth/callback']);
});

test('what a hand changed on the core\'s client is put back, whatever it was, by one application that says so, the next one writing nothing; and no other client gains or loses anything, one the code does not know among them', async () => {
    const CLIENT = `updated client ${CORE_CLIENT}`;
    const taken = (what: string, from = 'role'): string => `updated no other ${from}: ${CORE_CLIENT} (taken away: ${what})`;
    const attributes = (core: TestClient, change: Record<string, string>): void => { core.fields.attributes = { ...core.fields.attributes as object, ...change }; };
    const given = (provider: TestInstance, of: string, name: string, to = clientOf(provider, CORE_CLIENT).account?.roles): void => {
        const client = provider.clients.get(of);
        const role = client?.roles.find((held) => held.name === name) ?? { id: `TEST-${name}`, name };
        const key = client?.id ?? of;
        to?.set(key, [...to.get(key) ?? [], role]);
    };
    const byHand: ReadonlyArray<readonly [what: string, hand: (core: TestClient, provider: TestInstance) => void, says: readonly string[]]> = [
        ['a callback more', (core) => { core.fields.redirectUris = [...core.fields.redirectUris as string[], 'https://other.example.test/oauth/callback']; }, [CLIENT]],
        ['a wildcard in the callback\'s place', (core) => { core.fields.redirectUris = ['https://core.example.test/*']; }, [CLIENT]],
        ['a web origin', (core) => { core.fields.webOrigins = ['*']; }, [CLIENT]],
        ['the code\'s flow off', (core) => { core.fields.standardFlowEnabled = false; }, [CLIENT]],
        ['PKCE asked no more', (core) => { delete (core.fields.attributes as Record<string, string>)['pkce.code.challenge.method']; }, [CLIENT]],
        ['PKCE plain', (core) => attributes(core, { 'pkce.code.challenge.method': 'plain' }), [CLIENT]],
        ['the implicit flow on', (core) => { core.fields.implicitFlowEnabled = true; }, [CLIENT]],
        ['the password grant on', (core) => { core.fields.directAccessGrantsEnabled = true; }, [CLIENT]],
        ['the device grant on', (core) => attributes(core, { 'oauth2.device.authorization.grant.enabled': 'true' }), [CLIENT]],
        ['the JWT grant on', (core) => attributes(core, { 'oauth2.jwt.authorization.grant.enabled': 'true' }), [CLIENT]],
        ['the backchannel grant on', (core) => attributes(core, { 'oidc.ciba.grant.enabled': 'true' }), [CLIENT]],
        ['the token exchange on', (core) => attributes(core, { 'standard.token.exchange.enabled': 'true' }), [CLIENT]],
        ['the full scope on, every role of whoever signs in reaching the core', (core) => { core.fields.fullScopeAllowed = true; }, [CLIENT]],
        ['another secret', (core) => { core.secret = 'TEST-by-hand'; }, [CLIENT]],
        ['the client disabled', (core) => { core.fields.enabled = false; }, [CLIENT]],
        ['the client public', (core) => { core.fields.publicClient = true; }, [CLIENT]],
        ['a role more of the same client\'s', (_, provider) => given(provider, 'realm-management', 'realm-admin'), [taken('realm-management/realm-admin')]],
        ['a role of another client\'s', (_, provider) => given(provider, 'broker', 'read-token'), [taken('broker/read-token')]],
        ['a role of another client\'s by its own role\'s name', (_, provider) => given(provider, 'broker', 'manage-users'), [taken('broker/manage-users')]],
        ['a role of the realm\'s', (_, provider) => given(provider, 'realm', 'by-hand'), [taken('the realm\'s by-hand')]],
        ['a group, whose roles reach its token', (core) => { core.account?.groups.push({ id: 'TEST-group', name: 'administrators' }); }, [taken('the group administrators')]],
        ['its role taken', (core) => { core.account?.roles.clear(); }, [`created role ${CORE_CLIENT}/manage-users`]],
        ['its role changed for a lesser one', (core, provider) => { core.account?.roles.clear(); given(provider, 'realm-management', 'view-users'); },
            [`created role ${CORE_CLIENT}/manage-users`, taken('realm-management/view-users')]],
        ['a role more in its tokens\' scope', (core, provider) => given(provider, 'realm-management', 'realm-admin', core.roleScope), [taken('realm-management/realm-admin', 'role in scope')]],
        ['a role of the realm\'s in their scope', (core, provider) => given(provider, 'realm', 'by-hand', core.roleScope), [taken('the realm\'s by-hand', 'role in scope')]],
        ['its role out of their scope, reaching none', (core) => { core.roleScope.clear(); }, [`created role in scope ${CORE_CLIENT}/manage-users`]],
    ];
    const provider = testInstance();
    await provider.asked(() => applyRealm(provider.at, OPTIONS));
    // An installation's own client, every part of it what the code takes from the core's.
    const own = provider.make({
        clientId: 'installation-own', publicClient: false, secret: 'TEST-own', serviceAccountsEnabled: true, standardFlowEnabled: true, directAccessGrantsEnabled: true,
        redirectUris: ['https://own.example.test/*'], attributes: { 'oauth2.device.authorization.grant.enabled': 'true' },
    });
    own.account?.roles.set(clientOf(provider, 'realm-management').id, [...clientOf(provider, 'realm-management').roles]);
    own.account?.groups.push({ id: 'TEST-own-group', name: 'own' });
    await provider.asked(() => applyRealm(provider.at, OPTIONS));
    const core = structuredClone(clientOf(provider, CORE_CLIENT));
    const others = othersThan(provider, CORE_CLIENT);
    assert.deepEqual(accountOf(provider, 'installation-own'), ['in own', 'realm-management/manage-users', 'realm-management/realm-admin', 'realm-management/view-users', 'realm/default-roles-test']);
    for (const [what, hand, says] of byHand) {
        hand(clientOf(provider, CORE_CLIENT), provider);
        assert.notDeepEqual([clientOf(provider, CORE_CLIENT), accountOf(provider, CORE_CLIENT)], [core, ['realm-management/manage-users']], `${what}: the control, the change is there`);
        const { gave, writes } = await provider.asked(() => applyRealm(provider.at, OPTIONS));
        assert.deepEqual([changed(gave), writes.length], [says, says.length], what);
        const { fields, secret } = clientOf(provider, CORE_CLIENT);
        assert.deepEqual([fields, secret, accountOf(provider, CORE_CLIENT), carriedBy(provider, CORE_CLIENT)], [core.fields, core.secret, ['realm-management/manage-users'], ['realm-management/manage-users']], what);
        assert.deepEqual((await provider.asked(() => applyRealm(provider.at, OPTIONS))).writes, [], `${what}: the next one`);
        assert.deepEqual(othersThan(provider, CORE_CLIENT), others, `${what}: another client`);
    }
});

test('a client that makes the realm\'s people: a secret, no way to sign anyone in, one role for its service account; kept by a second application, put back where a hand changed it; no other client touched; and no realm, no client', async () => {
    const provider = testInstance();
    const apply = () => provider.asked(() => applyPeopleClient(provider.at, 'of-a-rehearsal', 'Of a rehearsal', 'TEST-people'));
    await assert.rejects(apply(), /reading the realm TEST/);
    assert.equal(provider.clients.size, 0, 'nothing is made in a realm that is not there');

    await provider.asked(() => applyRealm(provider.at, OPTIONS));
    const others = othersThan(provider, 'of-a-rehearsal');
    assert.deepEqual(changed((await apply()).gave), ['created client of-a-rehearsal', 'created role of-a-rehearsal/manage-users', 'updated no other role: of-a-rehearsal (taken away: the realm\'s default-roles-test)']);
    const { fields, secret } = clientOf(provider, 'of-a-rehearsal');
    assert.deepEqual([fields.enabled, fields.publicClient, secret, fields.serviceAccountsEnabled], [true, false, 'TEST-people', true]);
    assert.deepEqual([fields.standardFlowEnabled, fields.directAccessGrantsEnabled, fields.implicitFlowEnabled, fields.redirectUris], [false, false, false, []]);
    assert.deepEqual(accountOf(provider, 'of-a-rehearsal'), ['realm-management/manage-users']);
    const again = await apply();
    assert.deepEqual([changed(again.gave), again.writes, again.gave.length], [[], [], 3]);

    const made = structuredClone(clientOf(provider, 'of-a-rehearsal'));
    const management = clientOf(provider, 'realm-management');
    const byHand: ReadonlyArray<readonly [what: string, hand: (client: TestClient) => void, says: readonly string[]]> = [
        ['another secret', (client) => { client.secret = 'TEST-by-hand'; }, ['updated client of-a-rehearsal']],
        ['a way to sign a person in', (client) => { client.fields.standardFlowEnabled = true; }, ['updated client of-a-rehearsal']],
        ['its role taken', (client) => { client.account?.roles.clear(); }, ['created role of-a-rehearsal/manage-users']],
        ['a role more', (client) => { client.account?.roles.set(management.id, [...management.roles.filter(({ name }) => name !== 'view-users')]); },
            ['updated no other role: of-a-rehearsal (taken away: realm-management/realm-admin)']],
    ];
    for (const [what, hand, says] of byHand) {
        hand(clientOf(provider, 'of-a-rehearsal'));
        const { gave } = await apply();
        assert.deepEqual([changed(gave), clientOf(provider, 'of-a-rehearsal').secret, clientOf(provider, 'of-a-rehearsal').fields, accountOf(provider, 'of-a-rehearsal')],
            [says, 'TEST-people', made.fields, ['realm-management/manage-users']], what);
    }
    assert.deepEqual(othersThan(provider, 'of-a-rehearsal'), others);
});

/** The core's settings on `environment` beside what a deployment sets of its own, its public origin `origin`: read by the core's own reader. */
function coreSettings(environment: Readonly<Record<string, string>>, origin: string): ApiSettings {
    const folder = mkdtempSync(join(tmpdir(), 'gb-idp-'));
    try {
        const own = Object.entries(testEnvironment(folder).environment).filter(([name]) => !name.startsWith('GENESYSBRAIN_OIDC_') || name === 'GENESYSBRAIN_OIDC_CLIENT_SECRET_FILE');
        return readApiSettings({ ...Object.fromEntries(own), ...environment, GENESYSBRAIN_CORE_PUBLIC_ORIGINS: origin, GENESYSBRAIN_CORE_AUTHORIZATION_ISSUER: origin });
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
}

test('what the code tells the core of its provider is all the core asks of one but the secret: its own reader takes it, and refuses it with any of it missing', () => {
    const environment = deploymentEnvironment(INSTANCE);
    const { provider, signIn } = coreSettings(environment, CORE_ORIGIN).identity;
    const realm = 'https://127.0.0.1:18443/realms/genesysbrain-test';
    assert.deepEqual([provider.issuer, provider.audience, provider.client.id, provider.tokenUri], [realm, CORE_CLIENT, CORE_CLIENT, `${realm}/protocol/openid-connect/token`]);
    assert.deepEqual({ ...signIn }, {
        authorizationUri: `${realm}/protocol/openid-connect/auth`, redirectUri: 'https://core.example.test/oauth/callback',
        userStateUriTemplate: 'https://127.0.0.1:18443/admin/realms/genesysbrain-test/users/{subject}',
    });
    for (const name of Object.keys(environment)) {
        const { [name]: _, ...without } = environment;
        assert.throws(() => coreSettings(without, CORE_ORIGIN), (error: unknown) => String((error as { setting?: unknown }).setting) === name, name);
    }
});

test('the one callback the realm sends a code to is the one the core asks for, at any origin of the core\'s', async () => {
    for (const coreOrigin of ['https://core.example.test', 'https://127.0.0.1:8443']) {
        const provider = testInstance();
        await provider.asked(() => applyRealm(provider.at, { ...OPTIONS, coreOrigin }));
        const { redirectUri } = coreSettings(deploymentEnvironment(provider.at), coreOrigin).identity.signIn;
        assert.deepEqual([clientOf(provider, CORE_CLIENT).fields.redirectUris, coreCallbackOf(coreOrigin)], [[redirectUri], redirectUri]);
    }
});

test('the addresses the core\'s port asks by the templates the code gives are the admin interface\'s: a person\'s state and the end of her sessions, her subject a segment of its own', async () => {
    const { provider, signIn } = coreSettings(deploymentEnvironment(INSTANCE), CORE_ORIGIN).identity;
    // The port takes the platform's fetch when it is built: this one answers the grant and records every other address.
    const asked: string[] = [];
    const platform = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
        const address = input instanceof URL ? input.href : String(input);
        if (address === provider.tokenUri) return Response.json({ access_token: 'TEST-granted', token_type: 'Bearer', expires_in: 60 });
        const method = init?.method ?? 'GET';
        asked.push(`${method} ${address}`);
        return method === 'GET' ? Response.json({ enabled: true }) : new Response(null, { status: 204 });
    }) as typeof fetch;
    let terminator;
    let reader;
    try {
        terminator = createSessionTerminator(provider);
        reader = createUserStateReader(provider, signIn);
    } finally {
        globalThis.fetch = platform;
    }
    // A user's id as the realm mints them, and a subject with characters a segment encodes.
    for (const subject of ['9f8e6c1a-2b3d-4e5f-8a7b-0c1d2e3f4a5b', 'TEST user/../admin?x#y']) {
        assert.deepEqual([await reader.stateOf(subject), await terminator.endSessions(subject)], ['active', 'ended']);
    }
    const users = 'https://127.0.0.1:18443/admin/realms/genesysbrain-test/users';
    assert.deepEqual(asked, [
        `GET ${users}/9f8e6c1a-2b3d-4e5f-8a7b-0c1d2e3f4a5b`, `POST ${users}/9f8e6c1a-2b3d-4e5f-8a7b-0c1d2e3f4a5b/logout`,
        `GET ${users}/TEST%20user%2F..%2Fadmin%3Fx%23y`, `POST ${users}/TEST%20user%2F..%2Fadmin%3Fx%23y/logout`,
    ]);
    for (const address of asked.map((line) => line.slice(line.indexOf(' ') + 1))) assert.equal(new URL(address).href, address, 'the address a reader sees');
});

/** A login page as the provider serves it: another form before its own, its address escaped as an attribute is. */
const loginPage = (action: string): string => `<!DOCTYPE html>
<html><body>
<form id="kc-locale-form" action="https://127.0.0.1:18443/locale" method="post"></form>
<form id="kc-form-login" class="form"
      onsubmit="login.disabled = true; return true;" action="${action.replaceAll('&', '&amp;')}" method="post" novalidate="novalidate">
  <input id="username" name="username"><input id="password" name="password" type="password">
</form>
</body></html>`;

/** An answer that sets `cookies`, each a whole Set-Cookie line. */
const settingCookies = (...cookies: string[]): Response => new Response(null, { status: 200, headers: cookies.map((cookie) => ['set-cookie', cookie] as [string, string]) });

test('the login form of a page: its address as a browser reads it, whichever form stands before it; none on a page without it', () => {
    const action = 'https://127.0.0.1:18443/realms/TEST/login-actions/authenticate?session_code=a-b&execution=c&client_id=d&tab_id=e';
    assert.equal(loginFormOf(loginPage(action)), action);
    for (const page of ['', '<form id="kc-other" action="https://127.0.0.1:18443/other">', '<p id="kc-form-login" action="https://127.0.0.1:18443/no-form">', '<form id="kc-form-login">']) {
        assert.equal(loginFormOf(page), undefined, page);
    }
});

test('the cookies an answer sets: added to those held, one set again replaced, one emptied gone, a value whole up to its attributes; the map held stays as it was', () => {
    const held = new Map([['KEPT', 'a'], ['AGAIN', 'old'], ['ENDED', 'b']]);
    const after = cookiesAfter(held, settingCookies('AGAIN=new; Path=/; Secure', 'ENDED=; Max-Age=0; Path=/', 'SIGNED=c2ln=.e==; HttpOnly; SameSite=None'));
    assert.deepEqual([...after], [['KEPT', 'a'], ['AGAIN', 'new'], ['SIGNED', 'c2ln=.e==']]);
    assert.deepEqual([...held], [['KEPT', 'a'], ['AGAIN', 'old'], ['ENDED', 'b']]);
    assert.equal(cookieHeader(after), 'KEPT=a; AGAIN=new; SIGNED=c2ln=.e==');
    assert.deepEqual([...cookiesAfter(held, settingCookies())], [...held], 'an answer that sets none changes none');
    assert.equal(cookieHeader(new Map()), '');
});

test('a person\'s sign-in as a browser makes it: the form posted where the page says with the page\'s cookies, the code asked for and exchanged at the app\'s one redirect', async () => {
    const realm = `${INSTANCE.url}/realms/${INSTANCE.realm}`;
    const action = `${realm}/login-actions/authenticate?session_code=s&tab_id=t`;
    const asked: Array<{ readonly method: string; readonly address: string; readonly cookie: string | null; readonly form: Readonly<Record<string, string>> }> = [];
    const answers = [
        new Response(loginPage(action), { status: 200, headers: [['set-cookie', 'AUTH=one; Path=/'], ['set-cookie', 'RESTART=two; Path=/']] }),
        new Response(null, { status: 302, headers: [['location', `${APP_REDIRECT_URI}?state=x&code=TEST-code`], ['set-cookie', 'RESTART=; Max-Age=0'], ['set-cookie', 'IDENTITY=three; Path=/']] }),
        Response.json({ id_token: 'TEST-id', refresh_token: 'TEST-refresh' }),
    ];
    const platform = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
        asked.push({
            method: init?.method ?? 'GET', address: String(input), cookie: new Headers(init?.headers).get('cookie'),
            form: Object.fromEntries(new URLSearchParams(typeof init?.body === 'string' ? init.body : '')),
        });
        return answers[asked.length - 1] as Response;
    }) as typeof fetch;
    try {
        assert.deepEqual(await authenticateInBrowser(INSTANCE, 'TEST-person', 'TEST-password', 'TEST-nonce'),
            { idToken: 'TEST-id', refreshToken: 'TEST-refresh', browser: 'AUTH=one; IDENTITY=three' });
    } finally {
        globalThis.fetch = platform;
    }
    const [request, posted, exchanged] = asked as [typeof asked[0], typeof asked[0], typeof asked[0]];
    const query = new URL(request.address).searchParams;
    assert.equal(request.address.split('?')[0], `${realm}/protocol/openid-connect/auth`);
    assert.deepEqual([query.get('client_id'), query.get('redirect_uri'), query.get('response_type'), query.get('code_challenge_method'), query.get('nonce')],
        [APP_CLIENT, APP_REDIRECT_URI, 'code', 'S256', 'TEST-nonce']);
    assert.deepEqual([posted.method, posted.address, posted.cookie, posted.form.username, posted.form.password], ['POST', action, 'AUTH=one; RESTART=two', 'TEST-person', 'TEST-password']);
    assert.deepEqual([exchanged.method, exchanged.address, exchanged.cookie, exchanged.form.redirect_uri, exchanged.form.code],
        ['POST', `${realm}/protocol/openid-connect/token`, null, APP_REDIRECT_URI, 'TEST-code']);
});
