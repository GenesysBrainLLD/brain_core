// A person's requests through the whole binding over a live Postgres (personRequestRoutes.ts): a member asks with her session and an end user
// through her app's key, each reads her own request and no other's; the refusals, each by its code -- a non-member, a key of another project,
// an end user no row holds, an identity the project does not hold or of another form --; the administrator lists, closes each with its
// audit line, done or refused; nothing erased, linked or split by any of it; and what each costs on the socket. Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import { waitsOf } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { apiKeyWorld, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { CREDENTIAL_LIMITS } from './credentialLimits.ts';
import { rows, startHarness, type Harness, type Reply } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const WAITS = { timeout: 60_000 };
const [A, B, C] = ['0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b', '0c0c0c0c0c0c0c0c'];
const ELSEWHERE = '0f0f0f0f0f0f0f0f';
const OTHER = projectIdOf('rq-other');
const SPACE = spaceIdOf('s1');

before(async () => {
    h = await startHarness({ relay: {} });
    keys = apiKeyWorld(h.scratch);
    await rows(h).project(OTHER, 'owner-requests-other');
    await rows(h).space(OTHER, SPACE);
    await identities(OTHER, [ELSEWHERE]);
});
after(async () => { await h?.close(); });

async function identities(projectId: string, ids: readonly string[]): Promise<void> {
    for (const id of ids) {
        await h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    }
}

let worlds = 0;

/** A project of its own: its owner, an administrator, a member of its Space, a stranger, three identities, an app with a key and two end users. */
async function requestsWorld() {
    const n = ++worlds;
    const w = { projectId: projectIdOf(`rq-${n}`), owner: `owner-r${n}`, admin: `admin-r${n}`, member: `member-r${n}`, stranger: `stranger-r${n}` };
    await rows(h).project(w.projectId, w.owner);
    await rows(h).space(w.projectId, SPACE);
    await keys.admin(w.projectId, w.admin, w.owner);
    await rows(h).member(w.projectId, SPACE, w.member);
    await rows(h).user(w.stranger);
    await identities(w.projectId, [A, B, C]);
    const app = await keys.app(w.projectId);
    const key = await keys.key({ projectId: w.projectId, appId: app, heldBy: w.owner, spaceIds: [SPACE], createdAt: new Date(h.clock.now() - 1_000) });
    const [endUser, another] = [await keys.endUser(w.projectId, app), await keys.endUser(w.projectId, app)];
    return { ...w, app, key, endUser, another };
}
type World = Awaited<ReturnType<typeof requestsWorld>>;

/** Who asks: a session's bearer, or a key with the end user it names. */
type Asker = { readonly bearer: string } | { readonly key: WrittenKey; readonly endUser?: string };

const headersOf = (asker: Asker): Record<string, string> => ('bearer' in asker
    ? { authorization: `Bearer ${asker.bearer}` }
    : { authorization: `Bearer ${asker.key.bearer}`, ...(asker.endUser === undefined ? {} : { 'gb-end-user': asker.endUser }) });
const proofOf = (asker: Asker) => ('key' in asker ? { proof: { key: asker.key.client.privateJwk } } : {});

function ask(projectId: string, asker: Asker, body: Record<string, unknown>): Promise<Reply> {
    const path = 'other' in body ? 'veto-requests' : 'erasure-requests';
    return h.request('POST', `/v1/projects/${projectId}/${path}`, { headers: headersOf(asker), body, ...proofOf(asker) });
}
const read = (projectId: string, asker: Asker, requestId: string) => h.request('GET', `/v1/projects/${projectId}/person-requests/${requestId}`, { headers: headersOf(asker), ...proofOf(asker) });
const list = (projectId: string, bearer: string, query = '') => h.request('GET', `/v1/projects/${projectId}/person-requests${query}`, { headers: { authorization: `Bearer ${bearer}` } });
const close = (projectId: string, bearer: string, requestId: string, outcome: 'done' | 'refused') => h.request('POST', `/v1/projects/${projectId}/person-request-closures`, {
    headers: { authorization: `Bearer ${bearer}` }, body: { requestId, outcome },
});

const codeOf = (reply: Reply) => (reply.body as { code?: string } | null)?.code ?? null;
const answerOf = (reply: Reply) => [reply.status, codeOf(reply)];
const idOf = (reply: Reply) => (reply.body as { requestId: string }).requestId;

/** What a request could have changed besides itself: the identities, their inputs and classes, the erasures. */
async function untouched(projectId: string) {
    const [row] = await h.scratch.sql`SELECT
        (SELECT count(*)::int FROM core.entity_identity WHERE project_id = ${projectId}) AS identities,
        (SELECT count(*)::int FROM core.identity_vetoes WHERE project_id = ${projectId}) AS vetoes,
        (SELECT count(*)::int FROM core.identity_links WHERE project_id = ${projectId}) AS links,
        (SELECT count(*)::int FROM core.identity_generations WHERE project_id = ${projectId}) AS generations,
        (SELECT count(*)::int FROM core.person_erasures WHERE project_id = ${projectId}) AS erasures`;
    return row;
}

test('@lesson a member asks her erasure and a veto with her session, an end user through her app\'s key; the same request asked again is the same; each reads her own and no other\'s; nothing is erased, linked or split', WAITS, async () => {
    const w = await requestsWorld();
    const before = await untouched(w.projectId);
    const member = { bearer: (await h.signIn(w.member)).bearer };
    const asked = await ask(w.projectId, member, { identity: A });
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    assert.deepEqual({ ...asked.body as object, requestId: undefined, askedAt: undefined },
        { requestId: undefined, kind: 'erasure', identity: A, other: null, state: 'open', askedAt: undefined, closedAt: null });
    const again = await ask(w.projectId, member, { identity: A });
    assert.deepEqual([again.status, idOf(again)], [201, idOf(asked)], 'the same request asked again: the same');
    const veto = await ask(w.projectId, member, { identity: C, other: B });
    assert.deepEqual([veto.status, (veto.body as { identity: string }).identity, (veto.body as { other: string }).other], [201, B, C], 'a pair, the smaller first');
    const endUser = { key: w.key, endUser: w.endUser };
    const byEndUser = await ask(w.projectId, endUser, { identity: A });
    assert.equal(byEndUser.status, 201, JSON.stringify(byEndUser.body));
    assert.notEqual(idOf(byEndUser), idOf(asked), 'another person\'s request, though it names the same identity');
    assert.deepEqual([(await ask(w.projectId, endUser, { identity: A })).status, idOf(await ask(w.projectId, endUser, { identity: A }))], [201, idOf(byEndUser)]);
    // Each reads her own, and no other's.
    assert.deepEqual(answerOf(await read(w.projectId, member, idOf(asked))), [200, null]);
    assert.deepEqual(answerOf(await read(w.projectId, endUser, idOf(byEndUser))), [200, null]);
    assert.deepEqual(answerOf(await read(w.projectId, member, idOf(byEndUser))), [404, 'person_request_not_found']);
    assert.deepEqual(answerOf(await read(w.projectId, endUser, idOf(asked))), [404, 'person_request_not_found']);
    assert.deepEqual(answerOf(await read(w.projectId, { key: w.key, endUser: w.another }, idOf(byEndUser))), [404, 'person_request_not_found'], 'another end user of the app');
    assert.deepEqual(answerOf(await read(w.projectId, { bearer: (await h.signIn(w.admin, { use: 'admin' })).bearer }, idOf(asked))), [404, 'person_request_not_found'], 'an administrator reads the list, not her request as hers');
    assert.deepEqual(await untouched(w.projectId), before, 'nothing erased, linked or split');
});

test('@lesson a member asks the erasure of what she wrote, her account the one her session says: asked again the same; the administrators\' list names her by it; an end user through a key has none, and no body names another\'s; nothing is erased', WAITS, async () => {
    const w = await requestsWorld();
    const before = await untouched(w.projectId);
    const member = { bearer: (await h.signIn(w.member)).bearer };
    const asked = await ask(w.projectId, member, { account: true });
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    assert.deepEqual({ ...asked.body as object, requestId: undefined, askedAt: undefined },
        { requestId: undefined, kind: 'account', identity: null, other: null, state: 'open', askedAt: undefined, closedAt: null });
    assert.equal(idOf(await ask(w.projectId, member, { account: true })), idOf(asked), 'the same request asked again: the same');
    assert.notEqual(idOf(await ask(w.projectId, member, { identity: A })), idOf(asked), 'her erasure by an identity is another');
    assert.deepEqual(answerOf(await read(w.projectId, member, idOf(asked))), [200, null]);
    const administrator = (await h.signIn(w.admin, { use: 'admin' })).bearer;
    const listed = (await list(w.projectId, administrator)).body as { data: Array<{ requestId: string; kind: string; askedBy: { kind: string; id: string | null } }> };
    assert.deepEqual(listed.data.filter((entry) => entry.kind === 'account').map((entry) => [entry.requestId, entry.askedBy]), [[idOf(asked), { kind: 'member', id: w.member }]],
        'who asked, the subject a confirmation takes');
    h.log.clear();
    const byKey = await ask(w.projectId, { key: w.key, endUser: w.endUser }, { account: true });
    assert.deepEqual([answerOf(byKey), h.log.statements()], [[400, 'invalid_request'], []], 'an end user has no account: refused before any statement');
    for (const body of [{ account: w.owner }, { account: false }, { account: true, identity: A }, {}]) assert.deepEqual(answerOf(await ask(w.projectId, member, body)), [400, 'invalid_request'], JSON.stringify(body));
    assert.deepEqual(await untouched(w.projectId), before, 'nothing erased, linked or split');
    // Once who asked is taken, the list shows the request and no one.
    await h.scratch.sql`UPDATE core.person_requests SET owner_id = NULL, asked_digest = NULL WHERE project_id = ${w.projectId}`;
    const gone = (await list(w.projectId, administrator)).body as { data: Array<{ askedBy: unknown }> };
    assert.deepEqual(gone.data.map((entry) => entry.askedBy), [{ kind: 'member', id: null }, { kind: 'member', id: null }]);
    assert.deepEqual(answerOf(await read(w.projectId, member, idOf(asked))), [404, 'person_request_not_found'], 'and it is hers to read no more');
});

test('@lesson an asking is refused, each by its code: a stranger, a key of another project, a key that names no end user or one no row holds, an identity the project does not hold, one of another form, a pair of one identity, a veto with more than its pair', WAITS, async () => {
    const w = await requestsWorld();
    const stranger = { bearer: (await h.signIn(w.stranger)).bearer };
    assert.deepEqual(answerOf(await ask(w.projectId, stranger, { identity: A })), [403, 'not_a_member']);
    const otherApp = await keys.app(OTHER);
    const otherKey = await keys.key({ projectId: OTHER, appId: otherApp, heldBy: 'owner-requests-other', spaceIds: [SPACE], createdAt: new Date(h.clock.now() - 1_000) });
    const ofOther = await keys.endUser(OTHER, otherApp);
    assert.deepEqual(answerOf(await ask(w.projectId, { key: otherKey, endUser: ofOther }, { identity: A })), [403, 'not_a_member'], 'a key of another project');
    assert.deepEqual(answerOf(await ask(w.projectId, { key: w.key }, { identity: A })), [400, 'invalid_request'], 'a key\'s request names its end user');
    assert.deepEqual(answerOf(await ask(w.projectId, { key: w.key, endUser: `eu_${'0d'.repeat(12)}` }, { identity: A })), [404, 'end_user_not_found']);
    assert.deepEqual(answerOf(await ask(w.projectId, { key: w.key, endUser: ofOther }, { identity: A })), [404, 'end_user_not_found'], 'another app\'s end user');
    const member = { bearer: (await h.signIn(w.member)).bearer };
    for (const asker of [member, { key: w.key, endUser: w.endUser }] as const) {
        assert.deepEqual(answerOf(await ask(w.projectId, asker, { identity: ELSEWHERE })), [404, 'identity_not_found'], 'another project\'s identity');
        assert.deepEqual(answerOf(await ask(w.projectId, asker, { identity: A, other: ELSEWHERE })), [404, 'identity_not_found']);
        h.log.clear();
        assert.deepEqual(answerOf(await ask(w.projectId, asker, { identity: 'tessa.coppervale' })), [400, 'invalid_request'], 'another form');
        assert.deepEqual(answerOf(await ask(w.projectId, asker, { identity: A, other: A })), [400, 'invalid_request'], 'one identity twice');
        assert.deepEqual(answerOf(await ask(w.projectId, asker, { identity: A, other: B, generation: 1 })), [400, 'invalid_request'],
            'a veto asked is its two identities alone, never an administrator\'s precondition');
        assert.deepEqual(h.log.statements(), [], 'refused before any statement');
    }
    const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.person_requests WHERE project_id = ${w.projectId}`;
    assert.equal(n, 0, 'nothing written');
});

test('@lesson the administrator lists the open requests, oldest first, each with who asked, and closes each, done or refused, with an audit line that names the request and never her; the person reads its state; nothing erased, linked or split', WAITS, async () => {
    const w = await requestsWorld();
    const member = { bearer: (await h.signIn(w.member)).bearer };
    const endUser = { key: w.key, endUser: w.endUser };
    const first = await ask(w.projectId, member, { identity: A });
    h.clock.advance(1_000);
    const second = await ask(w.projectId, endUser, { identity: A, other: B });
    const before = await untouched(w.projectId);
    const admin = (await h.signIn(w.admin, { use: 'admin' })).bearer;
    const listed = await list(w.projectId, (await h.signIn(w.admin)).bearer);
    assert.equal(listed.status, 200, JSON.stringify(listed.body));
    const data = (listed.body as { data: Array<Record<string, unknown>> }).data;
    assert.deepEqual(data.map((r) => [r.requestId, r.askedBy]), [[idOf(first), { kind: 'member', id: w.member }], [idOf(second), { kind: 'end_user', id: w.endUser, appId: w.app }]]);
    const page = await list(w.projectId, admin, '?limit=1');
    assert.deepEqual([(page.body as { data: unknown[] }).data.length, (page.body as { nextCursor: string }).nextCursor], [1, idOf(first)]);
    const after = await list(w.projectId, admin, `?limit=1&cursor=${idOf(first)}`);
    assert.deepEqual((after.body as { data: Array<{ requestId: string }> }).data.map((r) => r.requestId), [idOf(second)]);
    assert.deepEqual(answerOf(await list(w.projectId, member.bearer)), [403, 'operation_not_permitted'], 'a member asks; she does not list');
    assert.deepEqual(answerOf(await close(w.projectId, (await h.signIn(w.member, { use: 'admin' })).bearer, idOf(first), 'done')), [403, 'operation_not_permitted']);
    const done = await close(w.projectId, admin, idOf(first), 'done');
    assert.deepEqual([done.status, (done.body as { state: string }).state], [200, 'done'], JSON.stringify(done.body));
    assert.deepEqual(answerOf(await close(w.projectId, admin, idOf(first), 'refused')), [409, 'person_request_closed']);
    assert.deepEqual(answerOf(await close(w.projectId, admin, `req_${'0'.repeat(24)}`, 'done')), [404, 'person_request_not_found']);
    assert.deepEqual(answerOf(await close(w.projectId, admin, idOf(second), 'refused')), [200, null]);
    assert.deepEqual([(await read(w.projectId, member, idOf(first))).body, (await read(w.projectId, endUser, idOf(second))).body].map((b) => (b as { state: string }).state), ['done', 'refused']);
    const audit = await h.scratch.sql<Array<{ action: string; actor_id: string; target_doc_path: string }>>`SELECT action, actor_id, target_doc_path FROM core.audit_logs
        WHERE project_id = ${w.projectId} AND action = 'person_request_closed' ORDER BY occurred_at, target_doc_path`;
    assert.deepEqual(audit.map((a) => [a.actor_id, a.target_doc_path]).sort(), [[w.admin, `person_requests:${idOf(first)}`], [w.admin, `person_requests:${idOf(second)}`]].sort());
    assert.ok(!JSON.stringify(audit).includes(A) && !JSON.stringify(audit).includes(w.endUser), 'the audit names the request, never her');
    assert.deepEqual((await list(w.projectId, admin)).body, { data: [], nextCursor: null }, 'none open');
    assert.deepEqual(await untouched(w.projectId), before, 'nothing erased, linked or split');
});

/** A request's statements on the server's log and its round trips on the relay. */
async function counted(t: TestContext, what: string, send: () => Promise<Reply>) {
    h.log.clear();
    const before = h.relay!.counts().roundTrips;
    const reply = await send();
    const counts = `${h.log.statements().length} and ${h.relay!.counts().roundTrips - before}`;
    t.diagnostic(`${what}: ${counts}`);
    return { reply, counts };
}

test('what each operation costs, warm: a member\'s asking 1 statement and 2 round trips, again the same; an end user\'s 2 and 4, again 1 and 2; a request\'s state, the list and a closure 1 and 2 each', WAITS, async (t) => {
    const w = await requestsWorld();
    const member = { bearer: (await h.signIn(w.member)).bearer };
    const endUser = { key: w.key, endUser: w.endUser };
    const admin = (await h.signIn(w.admin, { use: 'admin' })).bearer;
    await ask(w.projectId, member, { identity: C });
    await ask(w.projectId, endUser, { identity: C });
    const memberAsks = await counted(t, 'a member\'s asking', () => ask(w.projectId, member, { identity: A }));
    const memberAgain = await counted(t, 'asked again', () => ask(w.projectId, member, { identity: A }));
    const endUserAsks = await counted(t, 'an end user\'s asking', () => ask(w.projectId, endUser, { identity: A }));
    const endUserAgain = await counted(t, 'asked again', () => ask(w.projectId, endUser, { identity: A }));
    const state = await counted(t, 'its state', () => read(w.projectId, member, idOf(memberAsks.reply)));
    const keyState = await counted(t, 'its state by the key', () => read(w.projectId, endUser, idOf(endUserAsks.reply)));
    const listed = await counted(t, 'the list', () => list(w.projectId, admin));
    const closed = await counted(t, 'a closure', () => close(w.projectId, admin, idOf(memberAsks.reply), 'done'));
    assert.deepEqual([memberAsks, memberAgain, endUserAsks, endUserAgain, state, keyState, listed, closed].map((c) => [c.reply.status, c.counts]),
        [[201, '1 and 2'], [201, '1 and 2'], [201, '2 and 4'], [201, '1 and 2'], [200, '1 and 2'], [200, '1 and 2'], [200, '1 and 2'], [200, '1 and 2']]);
});

test('@lesson a request asked while a step of her erasure holds the project\'s erasure mark writes nothing: a member\'s statement and an end user\'s second are each refused at once, 503, waiting on nothing, and asked again after, her identity is gone', WAITS, async (t) => {
    const w = await requestsWorld();
    const member = { bearer: (await h.signIn(w.member)).bearer };
    const endUser = { key: w.key, endUser: w.endUser };
    await ask(w.projectId, member, { identity: C });
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    let holder!: number;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    // The erasure's step: the mark moved and held to its commit, her identity deleted before it.
    const erasure = h.scratch.sql.begin(async (tx) => {
        await tx`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${w.projectId}`;
        await tx`DELETE FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${A}`;
        holder = (await tx<Array<{ pid: number }>>`SELECT pg_catalog.pg_backend_pid() AS pid`)[0]!.pid;
        taken();
        await released;
    });
    await held;
    const pending: Promise<Reply>[] = [];
    const raced: Array<Reply | 'waited'> = [];
    try {
        for (const asker of [member, endUser]) {
            pending.push(ask(w.projectId, asker, { identity: A }));
            raced.push(await answeredOrWaited(t, pending[pending.length - 1]!, [holder]));
        }
    } finally {
        release();
        await erasure;
        await Promise.allSettled(pending);
    }
    assert.deepEqual(raced.map((reply) => (reply === 'waited' ? reply : answerOf(reply))), [[503, 'unavailable'], [503, 'unavailable']]);
    const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.person_requests WHERE project_id = ${w.projectId} AND identity = ${A}`;
    assert.equal(n, 0, 'no request names her');
    assert.deepEqual(answerOf(await ask(w.projectId, member, { identity: A })), [404, 'identity_not_found'], 'asked again, her identity gone');
});

test('@lesson an asking past its credential\'s limit is 429 before any statement, a member\'s session and an app\'s key each their own, nothing written; a token comes back on the clock', WAITS, async () => {
    const w = await requestsWorld();
    const member = { bearer: (await h.signIn(w.member)).bearer };
    const endUser = { key: w.key, endUser: w.endUser };
    const { burst, perSecond } = CREDENTIAL_LIMITS.person_request;
    for (const asker of [member, endUser]) {
        for (let n = 0; n < burst; n++) assert.equal((await ask(w.projectId, asker, { identity: A })).status, 201, `asking ${n + 1} of the burst`);
        h.log.clear();
        const past = await ask(w.projectId, asker, { identity: B });
        assert.deepEqual([...answerOf(past), past.headers.get('retry-after'), h.log.statements().length], [429, 'rate_limited', String(Math.ceil(1 / perSecond)), 0]);
    }
    const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.person_requests WHERE project_id = ${w.projectId}`;
    assert.equal(n, 2, 'one request each, asked again; none past the limit');
    const wait = Math.ceil(1000 / perSecond);
    h.clock.advance(wait);
    try {
        assert.deepEqual(answerOf(await ask(w.projectId, member, { identity: B })), [201, null], 'a token back');
    } finally {
        h.clock.advance(-wait);
    }
});

/** A request sent while `holders` hold a lock: its answer, or `waited` once a backend waits on one of them, or one of them waits, whatever the names. */
async function answeredOrWaited(t: TestContext, pending: Promise<Reply>, holders: readonly number[]): Promise<Reply | 'waited'> {
    const settled: { reply: Reply | null } = { reply: null };
    void pending.then((reply) => { settled.reply = reply; }, () => {});
    for (;;) {
        if (settled.reply !== null) return settled.reply;
        if ((await waitsOf(h.scratch.sql, holders)).length > 0) return 'waited';
        if (t.signal.aborted) throw new Error('the test ran out of time waiting for an answer or a wait');
    }
}

test('@lesson an asking refused -- a stranger\'s, of an identity the project does not hold, through a key naming an end user no row holds -- answers its own refusal while an erasure holds the project\'s mark, never the erasure\'s 503: only one that may be written takes the mark', WAITS, async (t) => {
    const w = await requestsWorld();
    const stranger = { bearer: (await h.signIn(w.stranger)).bearer };
    const member = { bearer: (await h.signIn(w.member)).bearer };
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    let holder!: number;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const erasure = h.scratch.sql.begin(async (tx) => {
        await tx`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${w.projectId}`;
        holder = (await tx<Array<{ pid: number }>>`SELECT pg_catalog.pg_backend_pid() AS pid`)[0]!.pid;
        taken();
        await released;
    });
    await held;
    const pending: Promise<Reply>[] = [];
    const seen: Array<Reply | 'waited'> = [];
    const unminted: Asker = { key: w.key, endUser: `eu_${'0d'.repeat(12)}` };
    try {
        for (const [asker, identity] of [[stranger, A], [member, ELSEWHERE], [unminted, A]] as const) {
            pending.push(ask(w.projectId, asker, { identity }));
            seen.push(await answeredOrWaited(t, pending[pending.length - 1]!, [holder]));
        }
    } finally {
        release();
        await erasure;
        await Promise.allSettled(pending);
    }
    assert.deepEqual(seen.map((reply) => (reply === 'waited' ? reply : answerOf(reply))), [[403, 'not_a_member'], [404, 'identity_not_found'], [404, 'end_user_not_found']]);
});

test('@lesson asked again while a step of an erasure holds the project\'s mark, a request already there answers 201 with its id, a member\'s as an end user\'s, in the one statement each makes and waiting on nothing; a new one, of either, is refused at once, 503, waiting on nothing too', WAITS, async (t) => {
    const w = await requestsWorld();
    const member = { bearer: (await h.signIn(w.member)).bearer };
    const endUser = { key: w.key, endUser: w.endUser };
    const first = [await ask(w.projectId, endUser, { identity: A }), await ask(w.projectId, member, { identity: A })];
    assert.deepEqual(first.map((reply) => reply.status), [201, 201]);
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    let holder!: number;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    // Another person's erasure, its step holding the mark to its commit: the identities asked stay the project's.
    const erasure = h.scratch.sql.begin(async (tx) => {
        await tx`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${w.projectId}`;
        holder = (await tx<Array<{ pid: number }>>`SELECT pg_catalog.pg_backend_pid() AS pid`)[0]!.pid;
        taken();
        await released;
    });
    await held;
    const pending: Promise<Reply>[] = [];
    const again: Array<{ reply: Reply | 'waited'; statements: number }> = [];
    const fresh: Array<Reply | 'waited'> = [];
    try {
        // The end user's asked first: a member's left waiting on the mark would read, in pg_stat_activity, as the end user's wait too.
        for (const asker of [endUser, member]) {
            h.log.clear();
            pending.push(ask(w.projectId, asker, { identity: A }));
            again.push({ reply: await answeredOrWaited(t, pending[pending.length - 1]!, [holder]), statements: h.log.statements().length });
        }
        for (const asker of [endUser, member]) {
            pending.push(ask(w.projectId, asker, { identity: B }));
            fresh.push(await answeredOrWaited(t, pending[pending.length - 1]!, [holder]));
        }
    } finally {
        release();
        await erasure;
        await Promise.allSettled(pending);
    }
    assert.deepEqual(again.map(({ reply, statements }) => (reply === 'waited' ? reply : [reply.status, idOf(reply), statements])),
        [[201, idOf(first[0]!), 1], [201, idOf(first[1]!), 1]], 'asked again: its request, at once, in one statement');
    assert.deepEqual(fresh.map((reply) => (reply === 'waited' ? reply : answerOf(reply))), [[503, 'unavailable'], [503, 'unavailable']], 'a new one: refused at once');
    const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.person_requests WHERE project_id = ${w.projectId}`;
    assert.equal(n, 2, 'nothing more written');
});

test('@lesson a closure whose clock runs behind its asking\'s closes the request at the asking\'s instant, never before it: two replicas\' clocks', WAITS, async () => {
    const w = await requestsWorld();
    const member = { bearer: (await h.signIn(w.member)).bearer };
    const asked = await ask(w.projectId, member, { identity: A });
    h.clock.advance(-5_000);
    try {
        const closed = await close(w.projectId, (await h.signIn(w.admin, { use: 'admin' })).bearer, idOf(asked), 'done');
        assert.equal(closed.status, 200, JSON.stringify(closed.body));
        assert.deepEqual([(closed.body as { closedAt: string }).closedAt, (closed.body as { state: string }).state], [(asked.body as { askedAt: string }).askedAt, 'done']);
    } finally {
        h.clock.advance(5_000);
    }
});

test('@lesson a closure that follows its asking keeps its own instant, never the asking\'s', WAITS, async () => {
    const w = await requestsWorld();
    const member = { bearer: (await h.signIn(w.member)).bearer };
    const admin = (await h.signIn(w.admin, { use: 'admin' })).bearer;
    const asked = await ask(w.projectId, member, { identity: A });
    assert.equal(asked.status, 201);
    h.clock.advance(5_000);
    try {
        const closed = await close(w.projectId, admin, idOf(asked), 'done');
        assert.equal(closed.status, 200, JSON.stringify(closed.body));
        assert.equal((closed.body as { closedAt: string }).closedAt, new Date(h.clock.now()).toISOString());
    } finally {
        h.clock.advance(-5_000);
    }
});

test('@lesson a project with no row of its erasure mark, a broken database, answers an asking that may be written 500 and writes nothing, a member\'s and an end user\'s: never a 503 a client would wait out', WAITS, async () => {
    const w = await requestsWorld();
    const member = { bearer: (await h.signIn(w.member)).bearer };
    const stranger = { bearer: (await h.signIn(w.stranger)).bearer };
    await h.scratch.sql`DELETE FROM core.erasure_marks WHERE project_id = ${w.projectId}`;
    const answers = [await ask(w.projectId, member, { identity: A }), await ask(w.projectId, { key: w.key, endUser: w.endUser }, { identity: A }), await ask(w.projectId, stranger, { identity: A })];
    assert.deepEqual(answers.map(answerOf), [[500, 'internal'], [500, 'internal'], [403, 'not_a_member']], 'the refusal first, as ever');
    const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.person_requests WHERE project_id = ${w.projectId}`;
    assert.equal(n, 0, 'nothing written');
});
