// @lesson The client's `state` through the authorization server's routes (oauthRoutes.ts, oauth/stateCookie.ts), which anyone writes with
// no credential: held to OAuth's characters and its bound before any statement, sealed for the browser at the authorization request,
// given back byte for byte with the code or the denial, and in no row, no statement's parameter, no line and no answer of the core's
// besides the client's redirect. A cookie altered, of another flow or past its life is refused before the decision ends the flow.
// The code is drawn by the one generator, as every secret of the core.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { createAddressLimiter } from '../oauth/addressLimits.ts';
import { OAUTH_STATE_MAX } from '../../../../packages/surface/src/index.ts';
import { STATE_COOKIE } from '../oauth/stateCookie.ts';
import { CONSENT_COOKIE } from './oauthRoutes.ts';
import { authorizationQuery, authorizationWorld, locationOf, type AuthorizationWorld } from '../oauth/testing/authorizationWorld.ts';
import { OAUTH_AUTHORIZATION_LIFETIME_SECONDS } from '../schema/index.ts';

process.env.TZ = 'UTC';

let w: AuthorizationWorld;
before(async () => { w = await authorizationWorld({ limiter: createAddressLimiter({ now: () => 0, limit: { burst: 1_000_000, perSecond: 1 } }) }); });
after(async () => { await w?.close(); });

const oauthError = (reply: { status: number; body: unknown }) => [reply.status, (reply.body as { error?: string } | undefined)?.error];
const statements = () => w.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
const refusal = () => w.h.answered.at(-1)?.outcome?.refusal;
/** The consent page's cookie as a decision takes it out: a browser ignores a __Host- cookie's removal on another path than its own. */
const ENDED = `${CONSENT_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict`;

/** Every row of every table of the core's schema, as text: what a dump of the database would hold. */
async function everyRow(): Promise<string> {
    const tables = await w.h.scratch.sql<Array<{ name: string }>>`SELECT c.relname AS name FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'core' AND c.relkind IN ('r', 'p')`;
    const texts: string[] = [];
    for (const { name } of tables) {
        const [row] = await w.h.scratch.sql.unsafe(`SELECT coalesce(pg_catalog.string_agg(t::text, E'\\n'), '') AS rows FROM core."${name}" t`);
        texts.push(String(row?.rows ?? ''));
    }
    return texts.join('\n');
}

/** A flow of a new host with `state` (none: undefined) to its consent page: the host, the page's token and cookie, its state's cookie. */
async function toConsent(subject: string, state: string | undefined) {
    const host = w.host();
    const asked = await w.authorize(authorizationQuery(host, { state }));
    assert.equal(asked.status, 302, JSON.stringify(asked.body));
    const page = w.pageOf(await w.signedIn(locationOf(asked), subject));
    return { host, asked, page };
}

test('a whole flow with a state -- a name, an amount, a name padded to a thumbprint\'s 43 characters, a mix of them --: the state sealed in the browser\'s cookie, given back byte for byte, in no row, no statement\'s parameter, no line', async () => {
    for (const state of ['Tessa Coppervale', '12,500.00 EUR', 'TessaCoppervale'.padEnd(43, 'A'), 'TEST tessa_coppervale 12500 EUR "q";x=1&y=%20 ~']) await wholeFlow(state);
});

/** A whole flow with `state`, approved and redeemed: the state given back byte for byte, and kept nowhere. */
async function wholeFlow(state: string): Promise<void> {
    w.h.log.clear();
    const lines = w.h.lines.length;
    const { host, asked, page } = await toConsent(`state-whole-${state.length}-TEST`, state);
    const set = asked.headers.getSetCookie().find((c) => c.startsWith(`${STATE_COOKIE}=`));
    assert.match(set ?? '', new RegExp(`^${STATE_COOKIE}=gbst1\\.[^;]+; Max-Age=${OAUTH_AUTHORIZATION_LIFETIME_SECONDS}; Path=/; HttpOnly; Secure; SameSite=Strict$`));
    assert.ok(!(set ?? '').includes('coppervale'), 'sealed, not written');
    const approved = await w.consent({ consent_token: page.token, decision: 'approve' }, page.cookie);
    assert.equal(approved.status, 302, JSON.stringify(approved.body));
    assert.deepEqual(approved.headers.getSetCookie(), [ENDED], 'the page\'s cookie taken out with the decision, on the path a __Host- cookie holds');
    const back = locationOf(approved);
    assert.equal(back.searchParams.get('state'), state, 'byte for byte');
    assert.equal(`${back.origin}${back.pathname}`, host.redirectUri);
    const sent = [...w.h.log.logged().map(({ statement, detail }) => `${statement}\n${detail}`), JSON.stringify(w.h.lines.slice(lines)), JSON.stringify(w.h.answered)].join('\n');
    assert.ok(sent.includes(host.clientId), 'the control: the log holds the parameters, and the lines the requests');
    for (const part of ['coppervale', 'Coppervale', state]) {
        assert.ok(!sent.includes(part), `${part}: in no statement, parameter or line`);
        assert.ok(!(await everyRow()).includes(part), `${part}: in no row`);
    }
    const redeemed = await w.redeemed(host, back.searchParams.get('code') as string);
    assert.equal(redeemed.status, 200, 'the code redeems');
}

test('a whole flow with no state: no state given back; a denial gives the state back with access_denied', async () => {
    const none = await toConsent('state-none-TEST', undefined);
    const approved = locationOf(await w.consent({ consent_token: none.page.token, decision: 'approve' }, none.page.cookie));
    assert.deepEqual([approved.searchParams.has('state'), approved.searchParams.get('code') !== null], [false, true]);
    const denied = await toConsent('state-denied-TEST', 'TEST-denied-state');
    const denial = await w.consent({ consent_token: denied.page.token, decision: 'deny' }, denied.page.cookie);
    assert.deepEqual(denial.headers.getSetCookie(), [ENDED], 'the page\'s cookie taken out with a denial too');
    const back = locationOf(denial);
    assert.deepEqual([back.searchParams.get('error'), back.searchParams.get('state'), back.searchParams.get('code')], ['access_denied', 'TEST-denied-state', null]);
    const empty = await toConsent('state-empty-TEST', '');
    const given = locationOf(await w.consent({ consent_token: empty.page.token, decision: 'approve' }, empty.page.cookie));
    assert.deepEqual([given.searchParams.has('state'), given.searchParams.get('state')], [true, ''], 'an empty state, given back empty');
});

test('a state outside OAuth\'s characters or past its bound is 400 at the boundary, to the user agent, before any statement and any cookie; at its bound it is taken', async () => {
    for (const state of ['a\nb', 'tab\there', 'caf\u00e9', '\u007f', 'x'.repeat(OAUTH_STATE_MAX + 1)]) {
        w.h.log.clear();
        const asked = await w.authorize(authorizationQuery(w.host(), { state }));
        assert.deepEqual([...oauthError(asked), asked.headers.get('location'), asked.headers.getSetCookie(), refusal()], [400, 'invalid_request', null, [], 'malformed_parameter'],
            JSON.stringify(state.slice(0, 20)));
        assert.deepEqual(statements(), [], 'no statement');
    }
    // At its bound, in characters a query writes as they are: a query bounds its own length besides (query_too_long).
    const longest = 'x'.repeat(OAUTH_STATE_MAX);
    const { page } = await toConsent('state-longest-TEST', longest);
    assert.equal(locationOf(await w.consent({ consent_token: page.token, decision: 'approve' }, page.cookie)).searchParams.get('state'), longest, 'the longest given back whole');
});

test('a state\'s cookie altered, missing, of another flow or past its life is 400 before the decision: the flow undecided, no code; its own cookie then decides', async () => {
    const decided = async (clientId: string) => (await w.h.scratch.sql<Array<{ n: number }>>`SELECT pg_catalog.count(*)::int AS n FROM core.oauth_authorizations WHERE client_id = ${clientId} AND decided_at IS NOT NULL`)[0]?.n;
    const a = await toConsent('state-cookie-a-TEST', 'TEST-state-a');
    const b = await toConsent('state-cookie-b-TEST', 'TEST-state-b');
    const own = a.page.state as string;
    const [form, ...segments] = own.split('.');
    const flipped = (at: number) => [form, ...segments.map((part, i) => (i === at ? (part[3] === 'A' ? 'B' : 'A') + part.slice(1, 3) + part.slice(4) : part))].join('.');
    const cases: Array<readonly [string, string | null, string]> = [
        ['its IV altered', flipped(0), 'state_cookie_invalid'], ['its ciphertext altered', flipped(1), 'state_cookie_invalid'], ['its tag altered', flipped(2), 'state_cookie_invalid'],
        ['none', null, 'state_cookie_invalid'], ['another flow\'s', b.page.state, 'consent_unknown'],
    ];
    for (const [why, state, reason] of cases) {
        w.h.log.clear();
        const answer = await w.consent({ consent_token: a.page.token, decision: 'approve' }, a.page.cookie, state);
        assert.deepEqual([...oauthError(answer), answer.headers.get('location'), refusal()], [400, 'invalid_request', null, reason], why);
        if (reason !== 'consent_unknown') assert.deepEqual(statements(), [], `${why}: no statement`);
        assert.deepEqual([await decided(a.host.clientId), await decided(b.host.clientId)], [0, 0], `${why}: neither flow decided`);
    }
    const approved = locationOf(await w.consent({ consent_token: a.page.token, decision: 'approve' }, a.page.cookie, own));
    assert.deepEqual([approved.searchParams.get('state'), approved.searchParams.get('code') !== null], ['TEST-state-a', true], 'the control: its own cookie');
    // Past its flow's life: refused in memory, before the statement that would find the flow ended too.
    const late = await toConsent('state-cookie-late-TEST', 'TEST-state-late');
    w.h.clock.advance(OAUTH_AUTHORIZATION_LIFETIME_SECONDS * 1000);
    w.h.log.clear();
    const expired = await w.consent({ consent_token: late.page.token, decision: 'approve' }, late.page.cookie);
    assert.deepEqual([...oauthError(expired), refusal(), statements()], [400, 'invalid_request', 'state_cookie_expired', []]);
});

// @lesson -- red with a decision that reads a flow's own cookies where a browser holds one of each name, the last set: two flows at once in
// one browser decide as this lesson says, as Chrome decides them, and as no lesson that posts each flow's own cookies can show.
test('@lesson two flows in one browser, its one cookie of each name the last set: a flow decides where both are its own -- the later, unless the earlier\'s page loads between the later\'s page and its approval, where neither does --, and a new flow then does', async () => {
    const jar: { state: string | null; consent: string | null } = { state: null, consent: null };
    const authorized = async (state: string) => {
        const asked = await w.authorize(authorizationQuery(w.host(), { state }));
        jar.state = (asked.headers.getSetCookie().find((c) => c.startsWith(`${STATE_COOKIE}=`)) ?? '').split(';')[0]!.slice(STATE_COOKIE.length + 1);
        return asked;
    };
    const paged = async (asked: Awaited<ReturnType<AuthorizationWorld['authorize']>>, subject: string) => {
        const page = w.pageOf(await w.signedIn(locationOf(asked), subject));
        jar.consent = page.cookie;
        return page;
    };
    const approve = (page: { readonly token: string }) => w.consent({ consent_token: page.token, decision: 'approve' }, jar.consent, jar.state);
    const a = await paged(await authorized('TEST-two-a'), 'two-a-TEST');
    const b = await paged(await authorized('TEST-two-b'), 'two-b-TEST');
    assert.deepEqual(oauthError(await approve(a)), [400, 'invalid_request'], 'the earlier, both cookies the later\'s');
    assert.equal(locationOf(await approve(b)).searchParams.get('state'), 'TEST-two-b', 'the later decides');
    const earlier = await authorized('TEST-two-c');
    const d = await paged(await authorized('TEST-two-d'), 'two-d-TEST');
    const c = await paged(earlier, 'two-c-TEST');
    assert.deepEqual(oauthError(await approve(c)), [400, 'invalid_request'], 'the earlier, its page loaded last: the state\'s cookie the later\'s');
    assert.deepEqual(oauthError(await approve(d)), [400, 'invalid_request'], 'the later, its page\'s cookie the earlier\'s');
    assert.equal(locationOf(await approve(await paged(await authorized('TEST-two-e'), 'two-e-TEST'))).searchParams.get('state'), 'TEST-two-e', 'a new flow decides');
});

// @lesson -- red with a flow's cookies named without `__Host-`: a browser takes a cookie of such a name from a sibling origin of the core's,
// under its domain, and sends it before the flow's own, so the approval reads the sibling's and the person's flow is refused.
test('@lesson a flow\'s two cookies are __Host-, on the whole origin, Secure and of no domain, so that no other host sets one a browser sends here; a sibling\'s of the names without it, sent first, are not read', async () => {
    const host = w.host();
    const asked = await w.authorize(authorizationQuery(host, { state: 'TEST-state-planted' }));
    const reply = await w.signedIn(locationOf(asked), 'state-planted-TEST');
    const page = w.pageOf(reply);
    for (const [name, answer] of [[STATE_COOKIE, asked], [CONSENT_COOKIE, reply]] as const) {
        const set = answer.headers.getSetCookie().find((c) => c.startsWith(`${name}=`)) ?? '';
        assert.ok(name.startsWith('__Host-'), name);
        assert.match(set, /; Path=\/; HttpOnly; Secure; SameSite=Strict$/, name);
        assert.doesNotMatch(set, /domain=/i, name);
    }
    const planted = `gb_state=gbst1.${'A'.repeat(16)}.AAAA.${'A'.repeat(22)}; gb_consent=planted-TEST; ${STATE_COOKIE}=${page.state}; ${CONSENT_COOKIE}=${page.cookie}`;
    const approved = await w.h.request('POST', '/oauth/consent', {
        redirect: 'manual', rawBody: new URLSearchParams({ consent_token: page.token, decision: 'approve' }).toString(),
        headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: planted },
    });
    assert.equal(approved.status, 302, JSON.stringify(approved.body));
    assert.deepEqual([locationOf(approved).searchParams.get('state'), `${locationOf(approved).origin}${locationOf(approved).pathname}`], ['TEST-state-planted', host.redirectUri]);
});

// @lesson -- red with a cookie's name trimmed of more than a space or a tab: a sibling sets `\xA0__Host-gb_state` with its parent domain,
// which a browser takes, since the name does not start with __Host-, and sends first; trimmed, it reads as the flow's own.
test('@lesson a cookie whose name is the flow\'s behind a byte A0, which a browser takes from a sibling origin and sends first, is another cookie: the flow\'s own decide', async () => {
    for (const planted of [STATE_COOKIE, CONSENT_COOKIE]) {
        const host = w.host();
        const page = w.pageOf(await w.signedIn(locationOf(await w.authorize(authorizationQuery(host, { state: 'TEST-state-nbsp' }))), `state-nbsp-${planted.length}-TEST`));
        const cookie = `\u00a0${planted}=planted-TEST; ${STATE_COOKIE}=${page.state}; ${CONSENT_COOKIE}=${page.cookie}`;
        // The byte A0 as a browser sends it, one byte: with a body of bytes Node writes the head in latin1, where fetch writes its UTF-8, two.
        const status = await new Promise<number>((resolve, reject) => {
            const posted = httpRequest(new URL('/oauth/consent', w.h.server.url), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie } }, (answer) => {
                answer.resume();
                resolve(answer.statusCode ?? 0);
            });
            posted.on('error', reject);
            posted.end(Buffer.from(new URLSearchParams({ consent_token: page.token, decision: 'approve' }).toString(), 'latin1'));
        });
        assert.equal(status, 302, planted);
    }
});

test('the code and every secret of the authorization server\'s routes are drawn by the one generator (bearer/bearerSecret.ts): the routes draw no bytes of their own', () => {
    const source = readFileSync(new URL('./oauthRoutes.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /randomBytes|randomUUID|getRandomValues/);
    assert.match(source, /const code = approve \? mintBearerSecret\(\) : null;/);
});
