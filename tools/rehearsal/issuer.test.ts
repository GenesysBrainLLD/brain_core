// The rehearsal's people at an issuer and their sign-in (issuer.ts, browser.ts), on a double of a Keycloak realm on the loopback and, beside
// it, another origin that must hear nothing: a person found by her name whatever became of the answer that made her; her sign-in through
// the form, then by its session; each place a secret could go astray, its start, its form, its return and its state, refused before
// anything is sent there, and said without it; and no address of the issuer's that has moved followed, nor one that is silent waited for.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { redact } from '../../packages/sdk/src/index.ts';
import { PERSON_FILE, browse } from './browser.ts';
import { issuerAt, signedIn, type Issuer, type PersonFile } from './issuer.ts';

type Heard = { readonly method: string; readonly path: string; readonly headers: IncomingMessage['headers']; readonly body: string };

async function serve(t: TestContext, handle: (request: IncomingMessage, body: string, response: ServerResponse, base: string) => void) {
    const heard: Heard[] = [];
    let base = '';
    const server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on('data', (c: Buffer) => chunks.push(c));
        request.on('end', () => {
            const body = Buffer.concat(chunks).toString('utf8');
            heard.push({ method: request.method ?? '', path: request.url ?? '', headers: request.headers, body });
            handle(request, body, response, base);
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    t.after(() => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }));
    return { heard, base };
}

const PASSWORD = 'TEST-sentinel-password';
const CODE = 'TEST-sentinel-code-0001';
const USERNAME = 'rehearsal-TEST-owner';
const ADMIN_TOKEN = 'TEST-sentinel-admin-token';
const ID_TOKEN = 'TEST-sentinel-id-token';

/**
 * What a lesson's realm does otherwise than a sound one: the form's address, its page, where it sends her back, the answer to a person's
 * making, what its token endpoint answers a program and a person; and, of a request, where it has moved to, or null where it never answers.
 */
type Astray = {
    readonly instead?: (asked: string) => string | null | undefined;
    readonly form?: (action: string) => string; readonly page?: string; readonly back?: (to: URL) => string; readonly sees?: 302 | 303; readonly making?: 'lost' | 'short' | 'refused'; readonly loops?: boolean;
    readonly discovery?: object; readonly toProgram?: object; readonly toPerson?: object; readonly session?: string; readonly code?: string;
};

/** A realm as Keycloak answers it: its form on a first visit, a redirect with a code on one its session's cookie names; its users, administered by the rehearsal's client. */
async function realm(t: TestContext, astray: Astray = {}) {
    const users = new Map<string, { readonly username: string; password: string }>();
    const served = await serve(t, (request, body, response, base) => {
        const url = new URL(request.url ?? '/', base);
        const json = (status: number, value: unknown) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };
        const back = (to: URL) => { response.writeHead(astray.sees ?? 302, { location: astray.back?.(to) ?? to.href, 'set-cookie': `KEYCLOAK_IDENTITY=${astray.session ?? 'TEST-sentinel-session'}; Path=/realms/r/` }); response.end(); };
        const redirect = () => { const to = new URL(url.searchParams.get('redirect_uri') ?? base); to.search = new URLSearchParams({ state: url.searchParams.get('state') ?? '', iss: `${base}/sso/realms/r`, code: astray.code ?? CODE }).toString(); return to; };
        const posted = request.headers['content-type']?.startsWith('application/x-www-form-urlencoded') === true ? new URLSearchParams(body) : new URLSearchParams();
        const path = url.pathname.replace('/sso', '');
        const moved = astray.instead?.(`${request.method} ${path} ${posted.get('grant_type') ?? ''}`.trim());
        if (moved === null) return;
        if (moved !== undefined) { response.writeHead(307, { location: moved }).end(); return; }
        if (path === '/realms/r/.well-known/openid-configuration') { json(200, { issuer: `${base}/sso/realms/r`, authorization_endpoint: `${base}/sso/realms/r/auth`, token_endpoint: `${base}/sso/realms/r/token`, ...astray.discovery }); return; }
        if (path === '/realms/r/token') {
            if (posted.get('grant_type') === 'client_credentials') json(posted.get('client_secret') === 'TEST-sentinel-client-secret' ? 200 : 401, astray.toProgram ?? { access_token: ADMIN_TOKEN });
            else json(posted.get('code') === CODE && (posted.get('code_verifier') ?? '').length > 40 ? 200 : 400, astray.toPerson ?? { id_token: ID_TOKEN });
            return;
        }
        if (path === '/realms/r/auth') {
            if (astray.loops === true) { response.writeHead(302, { location: url.href }); response.end(); return; }
            if ((request.headers.cookie ?? '').includes(`KEYCLOAK_IDENTITY=${astray.session ?? 'TEST-sentinel-session'}`)) { back(redirect()); return; }
            const action = `${base}/sso/realms/r/login-actions/authenticate?${new URLSearchParams({ execution: 'e', redirect: redirect().href })}`;
            response.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'AUTH_SESSION_ID=TEST-sentinel-auth; Path=/realms/r/' });
            response.end(astray.page ?? `<html><form id="kc-form-login" onsubmit="x" action="${(astray.form?.(action) ?? action).replaceAll('&', '&amp;')}" method="post"></form></html>`);
            return;
        }
        if (path === '/realms/r/login-actions/authenticate' && request.method === 'POST') {
            const held = [...users.values()].find((u) => u.username === posted.get('username'));
            if (held?.password === posted.get('password') && (request.headers.cookie ?? '').includes('AUTH_SESSION_ID')) { back(new URL(url.searchParams.get('redirect') ?? '')); return; }
            response.writeHead(200, { 'content-type': 'text/html' });
            response.end('<form id="kc-form-login" action="again"></form>');
            return;
        }
        if (request.headers.authorization !== `Bearer ${ADMIN_TOKEN}`) { json(401, {}); return; }
        const id = path.split('/')[5] ?? '';
        if (path === '/admin/realms/r/users' && request.method === 'GET') {
            // A realm answers the names that contain the one asked where it is not told to match it whole.
            const asked = url.searchParams.get('username') ?? '';
            json(200, [...users].filter(([, u]) => (url.searchParams.get('exact') === 'true' ? u.username === asked : u.username.includes(asked))).map(([key, u]) => ({ id: key, username: u.username })));
        } else if (path === '/admin/realms/r/users' && request.method === 'POST') {
            const given = JSON.parse(body) as { username: string; credentials: Array<{ value: string }> };
            if (astray.making !== 'refused') users.set(`subject-${users.size + 1}`, { username: given.username, password: given.credentials[0]?.value ?? '' });
            if (astray.making === 'lost') request.socket.destroy();
            else json(astray.making === 'refused' ? 403 : 201, {});
        } else if (path.endsWith('/reset-password') && users.has(id)) {
            (users.get(id) as { password: string }).password = (JSON.parse(body) as { value: string }).value;
            response.writeHead(204); response.end();
        } else if (request.method === 'DELETE') {
            response.writeHead(users.delete(id) ? 204 : 404); response.end();
        } else json(404, {});
    });
    return { ...served, users, url: `${served.base}/sso/realms/r` };
}

function folder(t: TestContext): string {
    const made = mkdtempSync(join(tmpdir(), 'rehearsal-issuer-'));
    t.after(() => rmSync(made, { recursive: true, force: true }));
    writeFileSync(join(made, 'secret'), 'TEST-sentinel-client-secret\n', { mode: 0o600 });
    return made;
}

const quiet = (pattern: RegExp) => (e: unknown) => e instanceof Error && pattern.test(e.message) && !/sentinel/.test(`${e.message} ${e.stack ?? ''}`);

/** A person of the realm's, and her file. */
function person(dir: string, at: { readonly url: string; readonly users: Map<string, { readonly username: string; password: string }> }, password = PASSWORD): string {
    at.users.set('subject-0', { username: USERNAME, password: PASSWORD });
    const file = join(dir, 'owner.json');
    writeFileSync(file, JSON.stringify({ issuer: at.url, authorizationEndpoint: `${at.url}/auth`, username: USERNAME, password, jar: [] } satisfies PersonFile), { mode: 0o600 });
    return file;
}
const start = (at: { readonly url: string }, returnsTo: string, state = 'TEST-state') => `${at.url}/auth?${new URLSearchParams({ redirect_uri: returnsTo, ...(state === '' ? {} : { state }) })}`;

test('a person signs in through the form, her cookies kept in her file for the issuer alone; then by its session, with no form', async (t) => {
    const at = await realm(t);
    const callback = await serve(t, (_request, _body, response) => { response.writeHead(200); response.end('signed in'); });
    const file = person(folder(t), at);
    const back = await signedIn(file, start(at, `${callback.base}/callback`), `${callback.base}/callback`);
    assert.equal(back.searchParams.get('code'), CODE);
    assert.equal(callback.heard.length, 0, "the callback is the caller's to open");
    assert.deepEqual((JSON.parse(readFileSync(file, 'utf8')) as PersonFile).jar.map(([name]) => name).sort(), ['AUTH_SESSION_ID', 'KEYCLOAK_IDENTITY']);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    await signedIn(file, start(at, `${callback.base}/callback`), `${callback.base}/callback`);
    assert.equal(at.heard.filter((h) => h.method === 'POST').length, 1, 'no form the second time');
    assert.equal(at.heard[0]?.headers.cookie, undefined, 'a browser with no cookie yet sends none');
    const wrong = person(folder(t), at, 'TEST-sentinel-another');
    await assert.rejects(signedIn(wrong, start(at, `${callback.base}/callback`), `${callback.base}/callback`), quiet(/signing in: the issuer answered 200/));
});

test('her password and her cookies go to the issuer alone: a request started elsewhere, or to come back elsewhere, and a form of another origin are refused with nothing sent', async (t) => {
    const elsewhere = await serve(t, (_request, _body, response) => { response.writeHead(200); response.end(); });
    const at = await realm(t, { form: (action) => action.replace(/^http:\/\/[^/]+/, elsewhere.base) });
    const file = person(folder(t), at);
    const returnsTo = 'http://127.0.0.1/callback';
    await assert.rejects(signedIn(file, start(at, returnsTo), returnsTo), quiet(/the login form posts to http:\/\/127\.0\.0\.1:\d+, not to the issuer/));
    for (const [from, why] of [[start({ url: `${elsewhere.base}/sso/realms/r` }, returnsTo), /not at the issuer's authorization endpoint/], [start({ url: `${at.url}/other` }, returnsTo), /not at the issuer's authorization endpoint/],
        [start(at, 'http://example.invalid/callback'), /not the one expected/], [start(at, returnsTo, ''), /carries no state/]] as const) {
        const before = at.heard.length;
        await assert.rejects(signedIn(file, from, returnsTo), quiet(why));
        assert.equal(at.heard.length, before, 'nothing is asked of anyone');
    }
    assert.equal(elsewhere.heard.length, 0);
    assert.equal(at.heard.filter((h) => h.method === 'POST').length, 0);
});

test('where she is sent back is held before anyone follows it: another address, another state, another issuer, or no code', async (t) => {
    const returnsTo = 'http://127.0.0.1/callback';
    const other = (change: (to: URL) => void) => (to: URL) => { change(to); return to.href; };
    for (const [back, why] of [
        [other((to) => { to.pathname = '/elsewhere'; }), /sent her to http:\/\/127\.0\.0\.1\/elsewhere, not to/], [other((to) => { to.host = 'example.invalid'; }), /sent her to http:\/\/example\.invalid\/callback/],
        [other((to) => { to.searchParams.set('state', 'TEST-sentinel-state'); }), /another request's state/], [other((to) => { to.searchParams.set('iss', 'https://id.example.invalid'); }), /another issuer's name/],
        [other((to) => { to.searchParams.delete('code'); }), /no code/],
    ] as const) {
        const at = await realm(t, { back });
        await assert.rejects(signedIn(person(folder(t), at), start(at, returnsTo), returnsTo), quiet(why));
    }
    const round = await realm(t, { loops: true });
    await assert.rejects(signedIn(person(folder(t), round), start(round, returnsTo), returnsTo), quiet(/more than 6 redirects/));
    assert.equal(round.heard.length, 6);
    const blank = await realm(t, { page: '<html>a page of another kind</html>' });
    await assert.rejects(signedIn(person(folder(t), blank), start(blank, returnsTo), returnsTo), quiet(/the issuer's page holds no login form/));
    const unnamed = await realm(t, { back: other((to) => { to.searchParams.delete('iss'); }), sees: 303 });
    assert.equal((await signedIn(person(folder(t), unnamed), start(unnamed, returnsTo), returnsTo)).searchParams.get('code'), CODE, 'an issuer that names itself nowhere, and a redirect that says to look elsewhere');
});

test('every secret a sign-in meets is known to the process from then on, and said nowhere: her password, her cookies, the request\'s state, her code', async (t) => {
    const [session, code, password, state] = ['session', 'code', 'password', 'state'].map((what) => `TEST-sentinel-met-once-${what}`) as [string, string, string, string];
    const at = await realm(t, { session, code });
    const file = person(folder(t), at, password);
    (at.users.get('subject-0') as { password: string }).password = password;
    const met = [session, code, password, state];
    assert.deepEqual(met.map(redact), met);
    await signedIn(file, start(at, 'http://127.0.0.1/callback', state), 'http://127.0.0.1/callback');
    assert.deepEqual(met.map(redact), met.map(() => '[redacted]'));
});

test("the CLI's browser, as the process the CLI starts: signed in at its address, its callback opened; or why not, and no secret in it", async (t) => {
    const at = await realm(t);
    let status = 200;
    const cli = await serve(t, (_request, _body, response) => { response.writeHead(status); response.end('TEST'); });
    const file = person(folder(t), at);
    const ran = async (env: Readonly<Record<string, string>>, ...args: readonly string[]) => {
        const child = spawn(process.execPath, [join(import.meta.dirname, 'browser.ts'), ...args], { env: { PATH: process.env.PATH, TZ: 'UTC', ...env }, stdio: ['ignore', 'ignore', 'pipe'] });
        const [said, [code]] = await Promise.all([text(child.stderr), once(child, 'exit')]);
        assert.doesNotMatch(said, /sentinel/);
        return [code, said];
    };
    const address = start(at, `${cli.base}/callback`);
    assert.deepEqual(await ran({ [PERSON_FILE]: file }, address), [0, '']);
    assert.equal(cli.heard.length, 1);
    status = 400;
    assert.deepEqual(await ran({ [PERSON_FILE]: file }, address), [1, "the rehearsal's browser: the CLI's callback answered 400\n"]);
    const usage = `usage: ${PERSON_FILE}=<file> browser.ts <address>\n`;
    assert.deepEqual([await ran({}, address), await ran({ [PERSON_FILE]: file })], [[2, usage], [2, usage]]);
});

test("the CLI's browser opens its loopback's callback alone, and sends it none of the issuer's cookies", async (t) => {
    const at = await realm(t);
    const cli = await serve(t, (_request, _body, response) => { response.writeHead(200); response.end('this page may be closed'); });
    const file = person(folder(t), at);
    await browse(file, start(at, `${cli.base}/callback`));
    assert.deepEqual(cli.heard.map((h) => [new URL(h.path, cli.base).pathname, h.headers.cookie]), [['/callback', undefined]]);
    const before = at.heard.length;
    for (const returnsTo of ['http://example.invalid/callback', 'http://127.0.0.1/callback', `${cli.base}/other`, 'https://127.0.0.1:1/callback']) await assert.rejects(browse(file, start(at, returnsTo)), quiet(/no loopback of the CLI's/));
    assert.equal(at.heard.length, before);
    await assert.rejects(browse(file, `${at.url}/auth?state=TEST-state`), quiet(/no loopback of the CLI's/), 'a request that names none');
    await assert.rejects(browse(file, start(at, 'http://127.0.0.1:9/callback')), quiet(/^the CLI's callback answered nothing$/));
});

test("the rehearsal's client makes a person, finds her by her name, renews her password and removes her, on a realm below a prefix", async (t) => {
    const dir = folder(t);
    const at = await realm(t);
    const issuer = await issuerAt({ issuer: at.url, client: 'TEST-client', secretFile: join(dir, 'secret'), appClient: 'TEST-app' });
    assert.equal(await issuer.found('rehearsal-TEST-member'), null);
    at.users.set('subject-9', { username: 'rehearsal-TEST-member-of-another', password: '' });
    const made = await issuer.make('member', 'rehearsal-TEST-member', join(dir, 'member.json'));
    assert.deepEqual(made, { label: 'member', username: 'rehearsal-TEST-member', subject: 'subject-2', file: join(dir, 'member.json') });
    const bodyOf = (path: RegExp) => JSON.parse(at.heard.find((h) => h.method !== 'GET' && path.test(h.path))?.body ?? '{}') as Record<string, unknown>;
    const held = JSON.parse(readFileSync(made.file, 'utf8')) as PersonFile;
    assert.deepEqual(held, { issuer: at.url, authorizationEndpoint: `${at.url}/auth`, username: 'rehearsal-TEST-member', password: held.password, jar: [] });
    assert.deepEqual(bodyOf(/\/users$/), {
        username: 'rehearsal-TEST-member', enabled: true, email: 'rehearsal-TEST-member@example.invalid', emailVerified: true, firstName: 'Rehearsal', lastName: 'member',
        credentials: [{ type: 'password', value: held.password, temporary: false }], requiredActions: [],
    }, 'a person her first sign-in asks nothing more of');
    assert.deepEqual([statSync(made.file).mode & 0o777, redact(held.password)], [0o600, '[redacted]']);
    assert.deepEqual([await issuer.idToken(made, 'TEST-nonce'), redact(ID_TOKEN)], [ID_TOKEN, '[redacted]']);
    rmSync(made.file);
    const renewed = await issuer.renewed('member', 'rehearsal-TEST-member', join(dir, 'again.json'));
    assert.deepEqual(bodyOf(/\/reset-password$/), { type: 'password', value: (JSON.parse(readFileSync(renewed.file, 'utf8')) as PersonFile).password, temporary: false });
    assert.equal(await issuer.idToken(renewed, 'TEST-nonce'), ID_TOKEN, 'the new password signs her in');
    await issuer.remove('rehearsal-TEST-member');
    await issuer.remove('rehearsal-TEST-member');
    assert.equal(at.heard.filter((h) => h.method === 'DELETE').length, 1, 'one not there is not asked for');
    assert.deepEqual([...at.users.values()].map((u) => u.username), ['rehearsal-TEST-member-of-another'], 'she alone, by her whole name, and once');
    await assert.rejects(issuer.renewed('member', 'rehearsal-TEST-member', join(dir, 'again.json')), quiet(/no such person/));
    const secrets = at.heard.filter((h) => /sentinel-client-secret|password/.test(h.path));
    assert.deepEqual(secrets.map((h) => h.path.replace(/subject-\d/, '')), ['/sso/admin/realms/r/users//reset-password'], 'no secret is in an address');
});

const signsIn = (issuer: Issuer, dir: string) => issuer.idToken({ label: 'owner', username: USERNAME, subject: 'subject-0', file: join(dir, 'owner.json') }, 'TEST-nonce');
/** Each request the issuer is sent, by its method, its address and its grant; the call that sends it; and what that says where it comes to nothing. */
const SENT: ReadonlyArray<readonly [string, (issuer: Issuer, dir: string) => Promise<unknown>, string]> = [
    ['GET /realms/r/.well-known/openid-configuration', async () => {}, 'the discovery document'],
    ['POST /realms/r/token client_credentials', (issuer) => issuer.found(USERNAME), "the rehearsal's client signing in"],
    ['GET /admin/realms/r/users', (issuer) => issuer.found(USERNAME), `${USERNAME}, looked for`],
    ['POST /admin/realms/r/users', (issuer, dir) => issuer.make('member', 'rehearsal-TEST-member', join(dir, 'member.json')), 'rehearsal-TEST-member: the issuer has no such person'],
    ['PUT /admin/realms/r/users/subject-0/reset-password', (issuer, dir) => issuer.renewed('owner', USERNAME, join(dir, 'owner.json')), `${USERNAME}'s new password`],
    ['DELETE /admin/realms/r/users/subject-0', (issuer) => issuer.remove(USERNAME), `removing ${USERNAME}`],
    ['GET /realms/r/auth', signsIn, `${USERNAME} signing in`], ['POST /realms/r/login-actions/authenticate', signsIn, `${USERNAME} signing in`],
    ['POST /realms/r/token authorization_code', signsIn, `${USERNAME}'s tokens`],
];

for (const [which, instead] of [['that has moved to another origin is not followed there', (elsewhere: string) => elsewhere], ['that does not answer is waited for no longer than any', () => null]] as const) {
    test(`an address of the issuer's ${which}, whatever it is asked: what was asked is said, and no secret leaves`, { timeout: 60_000 }, async (t) => {
        const elsewhere = await serve(t, (_request, _body, response) => { response.writeHead(200, { 'content-type': 'application/json' }); response.end('{"access_token":"TEST-sentinel-of-another","id_token":"TEST-sentinel-of-another"}'); });
        const [{ timeout }, waits] = [AbortSignal, new Set<number>()];
        t.mock.method(AbortSignal, 'timeout', (ms: number) => { waits.add(ms); return timeout.call(AbortSignal, 1_000); });
        await Promise.all(SENT.map(async ([asked, call, says]) => {
            const dir = folder(t);
            const at = await realm(t, { instead: (request) => (request === asked ? instead(`${elsewhere.base}/taken`) : undefined) });
            person(dir, at);
            const called = issuerAt({ issuer: at.url, client: 'TEST-client', secretFile: join(dir, 'secret'), appClient: 'TEST-app' }).then((issuer) => call(issuer, dir));
            await assert.rejects(called, quiet(new RegExp(`^${says}(: the issuer (did not answer|answered 307))?$`)), asked);
        }));
        assert.deepEqual([elsewhere.heard, [...waits]], [[], [20_000]]);
    });
}

test('a person whose making was answered by nothing, or short, is found by her name; one refused is not there', async (t) => {
    for (const making of ['lost', 'short'] as const) {
        const dir = folder(t);
        const at = await realm(t, { making });
        const issuer = await issuerAt({ issuer: at.url, client: 'TEST-client', secretFile: join(dir, 'secret'), appClient: 'TEST-app' });
        assert.equal((await issuer.make('owner', USERNAME, join(dir, 'owner.json'))).subject, 'subject-1', making);
    }
    const dir = folder(t);
    const at = await realm(t, { making: 'refused' });
    const issuer = await issuerAt({ issuer: at.url, client: 'TEST-client', secretFile: join(dir, 'secret'), appClient: 'TEST-app' });
    await assert.rejects(issuer.make('owner', USERNAME, join(dir, 'owner.json')), quiet(/the issuer has no such person/));
});

test("the client's secret goes to the issuer's own origin alone: a discovery that names another issuer, or an endpoint elsewhere, is refused", async (t) => {
    const dir = folder(t);
    const options = (issuer: string) => ({ issuer, client: 'TEST-client', secretFile: join(dir, 'secret'), appClient: 'TEST-app' });
    for (const [discovery, why] of [[{ issuer: 'https://id.example.invalid/realms/r' }, /names another issuer/], [{ token_endpoint: 'https://id.example.invalid/token' }, /token_endpoint is not at the issuer's origin/],
        [{ authorization_endpoint: 'https://id.example.invalid/auth' }, /authorization_endpoint is not at the issuer's origin/], [{ token_endpoint: undefined }, /token_endpoint is not at/],
        [{ token_endpoint: '/sso/realms/r/token' }, /token_endpoint is not at/]] as const) {
        const at = await realm(t, { discovery });
        await assert.rejects(issuerAt(options(at.url)), quiet(why));
        assert.equal(at.heard.filter((h) => h.method === 'POST').length, 0);
    }
    const bare = await realm(t, { toProgram: {} });
    await assert.rejects((await issuerAt(options(bare.url))).found(USERNAME), quiet(/client signing in: the issuer answered no token/));
    const unsigned = await realm(t, { toPerson: { access_token: 'TEST-sentinel-of-another-kind' } });
    const issuer = await issuerAt(options(unsigned.url));
    await assert.rejects(issuer.idToken(await issuer.make('owner', USERNAME, join(dir, 'owner.json')), 'TEST-nonce'), quiet(/rehearsal-TEST-owner's tokens: the issuer answered no ID token/));
    const verifiers = unsigned.heard.map((h) => new URLSearchParams(h.body).get('code_verifier')).filter((v) => v !== null);
    assert.deepEqual([verifiers.length, ...[...verifiers, 'TEST-sentinel-client-secret', ADMIN_TOKEN].map(redact)], [1, '[redacted]', '[redacted]', '[redacted]']);
    const gone = await realm(t);
    await assert.rejects(issuerAt(options(`${gone.base}/sso/realms/other`)), quiet(/the issuer answered 4\d\d/));
    await assert.rejects(issuerAt(options('http://127.0.0.1:9/realms/r')), quiet(/the issuer did not answer/));
});
