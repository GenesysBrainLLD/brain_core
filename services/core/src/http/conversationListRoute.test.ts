// GET /v1/projects/{projectId}/conversations through the whole binding over a live Postgres: a person's own by her session, an app's by any of
// its keys with history, an end user's by a key naming her, never another's; a page by their ids and what it shows; a conversation of a Space
// its author reads no longer left out, its page's cursor still going on; who is refused; and what a page costs, read by the author's index.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { ConversationPage } from '../../../../packages/surface/src/schemas/content.ts';
import { apiKeyWorld, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { rows, startHarness, type Harness } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
let app = '';
const WAITS = { timeout: 60_000 };
const PRJ = projectIdOf('prj');
const [ALPHA, BETA] = ['alpha', 'beta'].map(spaceIdOf) as [string, string];

before(async () => {
    h = await startHarness({ relay: {} });
    const w = rows(h);
    await w.project(PRJ, 'owner');
    for (const space of [ALPHA, BETA]) {
        await w.space(PRJ, space);
        for (const who of ['member', 'another']) await w.member(PRJ, space, who);
    }
    keys = apiKeyWorld(h.scratch);
    await keys.admin(PRJ, 'admin', 'owner');
    app = await keys.app(PRJ);
});
after(async () => { await h?.close(); });

const key = (spec: Partial<Parameters<typeof keys.key>[0]> = {}): Promise<WrittenKey> => keys.key({
    projectId: PRJ, appId: app, heldBy: 'admin', spaceIds: [ALPHA], operations: ['chat', 'history'], createdAt: new Date(h.clock.now() - 1_000), ...spec,
});

type Caller = { readonly bearer: string; readonly signer?: WrittenKey; readonly endUser?: string };
type Listed = { readonly conversationId: string; readonly spaceId: string };
const asked = (caller: Caller, method: 'GET' | 'POST', target: string, body?: Record<string, unknown>) => h.request(method, target, {
    headers: { authorization: `Bearer ${caller.bearer}`, ...(method === 'POST' ? { 'idempotency-key': randomUUID() } : {}), ...(caller.endUser === undefined ? {} : { 'gb-end-user': caller.endUser }) },
    ...(body === undefined ? {} : { body }), ...(caller.signer === undefined ? {} : { proof: { key: caller.signer.client.privateJwk } }),
});
async function created(caller: Caller, body: Record<string, unknown> = {}, space = ALPHA): Promise<Record<string, unknown>> {
    const reply = await asked(caller, 'POST', `/v1/projects/${PRJ}/spaces/${space}/conversations`, body);
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    return reply.body as Record<string, unknown>;
}
const listed = (caller: Caller, query = '') => asked(caller, 'GET', `/v1/projects/${PRJ}/conversations${query}`);
async function page(caller: Caller, query = ''): Promise<{ readonly data: readonly Listed[]; readonly nextCursor: string | null }> {
    const reply = await listed(caller, query);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.ok(ConversationPage.safeParse(reply.body).success, 'the declared ConversationPage');
    return reply.body as Awaited<ReturnType<typeof page>>;
}
const ids = (of: readonly Record<string, unknown>[]) => of.map((c) => String(c.conversationId)).sort();
const shown = async (caller: Caller) => (await page(caller)).data.map((c) => c.conversationId);

// @lesson -- red with the owner left out of what the page reads (repositories/conversations.ts, listColumns): another's are listed.
test('@lesson each caller lists its own conversations alone, each as its creation answered it: a person, an app by another of its keys, an end user by a key naming her', WAITS, async () => {
    const [member, another] = [{ bearer: await h.bearerFor('member') }, { bearer: await h.bearerFor('another') }];
    const [k, sibling] = [await key(), await key()];
    const mine = [await created(member, { private: true }), await created(member, { offRecord: true }, BETA)];
    const others = [await created(another)];
    const apps = [await created({ bearer: k.bearer, signer: k })];
    const endUser = await keys.endUser(PRJ, app);
    const hers = [await created({ bearer: k.bearer, signer: k, endUser })];
    const { data, nextCursor } = await page(member);
    assert.deepEqual([data, nextCursor], [mine.map((c) => ({ ...c, lastPosition: 0 })).sort((a, b) => (String((a as Record<string, unknown>).conversationId) < String((b as Record<string, unknown>).conversationId) ? -1 : 1)), null]);
    assert.deepEqual(await shown(another), ids(others));
    assert.deepEqual(await shown({ bearer: sibling.bearer, signer: sibling }), ids(apps));
    assert.deepEqual(await shown({ bearer: sibling.bearer, signer: sibling, endUser }), ids(hers));
    assert.deepEqual(await shown({ bearer: await h.bearerFor('owner') }), [], 'the project\'s owner, who wrote none, lists none of theirs');
});

// @lesson -- red with the page kept to the Spaces before its cursor is read, or not at all (http/conversationListRoute.ts, listAnswer).
test('@lesson pages by the ids to their end; a conversation of a Space its author reads no longer is left out, and the page after it still reached', WAITS, async () => {
    await rows(h).member(PRJ, ALPHA, 'pager');
    await rows(h).member(PRJ, BETA, 'pager');
    const pager = { bearer: await h.bearerFor('pager') };
    const all: Record<string, unknown>[] = [];
    for (let i = 0; i < 5; i += 1) all.push(await created(pager, {}, i % 2 === 0 ? ALPHA : BETA));
    const walk = async () => {
        const read: Listed[] = [];
        let [cursor, pages] = [null as string | null, 0];
        do {
            const got = await page(pager, `?limit=1${cursor === null ? '' : `&cursor=${cursor}`}`);
            [cursor, pages] = [got.nextCursor, pages + 1];
            read.push(...got.data);
        } while (cursor !== null);
        return { pages, ids: read.map((c) => c.conversationId) };
    };
    assert.deepEqual(await walk(), { pages: 5, ids: ids(all) });
    await h.scratch.sql`UPDATE core.cluster_members SET deleted_at = now(), deleted_by = 'owner' WHERE project_id = ${PRJ} AND cluster_id = ${BETA} AND subject = 'pager'`;
    assert.deepEqual(await walk(), { pages: 5, ids: ids(all.filter((c) => c.spaceId === ALPHA)) });
});

test('refused: a cursor no page wrote, a key without history, an end user of no row, a stranger, an administrator\'s session, a project absent', WAITS, async () => {
    const [k, chatOnly] = [await key(), await key({ operations: ['chat'] })];
    const refusals: ReadonlyArray<readonly [Caller, string, number, string]> = [
        [{ bearer: await h.bearerFor('member') }, '?cursor=conv_1', 400, 'invalid_request'],
        [{ bearer: chatOnly.bearer, signer: chatOnly }, '', 403, 'operation_not_permitted'],
        [{ bearer: k.bearer, signer: k, endUser: `eu_${'0'.repeat(24)}` }, '', 404, 'end_user_not_found'],
        [{ bearer: await h.bearerFor('stranger') }, '', 403, 'not_a_member'],
        [{ bearer: (await h.signIn('owner', { use: 'admin' })).bearer }, '', 403, 'data_session_required'],
    ];
    for (const [caller, query, status, code] of refusals) {
        const reply = await listed(caller, query);
        assert.deepEqual([reply.status, (reply.body as { code?: string }).code], [status, code]);
    }
    const absent = await asked({ bearer: await h.bearerFor('member') }, 'GET', `/v1/projects/${projectIdOf('none')}/conversations`);
    assert.deepEqual([absent.status, (absent.body as { code?: string }).code], [404, 'project_not_found']);
});

test('a page costs 1 statement and 2 round trips, and its author\'s index gives it in order, no sort', WAITS, async () => {
    const member = { bearer: await h.bearerFor('member') };
    await page(member);
    const before = h.relay!.counts().roundTrips;
    h.log.clear();
    await page(member);
    assert.deepEqual([h.log.statements().filter((text) => !text.includes('pg_catalog.pg_type')).length, h.relay!.counts().roundTrips - before], [1, 2]);
    const plan = await h.scratch.sql.begin(async (tx) => {
        await tx`SET LOCAL enable_seqscan = off`;
        return tx<Array<{ 'QUERY PLAN': string }>>`EXPLAIN SELECT conversation_id FROM core.conversations WHERE project_id = ${PRJ} AND owner_kind = 'subject' AND owner_id = 'member' ORDER BY conversation_id LIMIT 26`;
    });
    const text = plan.map((line) => line['QUERY PLAN']).join('\n');
    assert.ok(text.includes('conversations_owner_idx') && !text.includes('Sort'), text);
});
