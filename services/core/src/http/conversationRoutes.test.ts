// POST /v1/projects/{projectId}/spaces/{spaceId}/conversations through the whole binding over a live Postgres: a conversation created by a
// member, an app's key and a key in its end user's name, each in its author's namespace, its two choices kept; asked again with its key,
// the same conversation, and with another body 422; the gate on the Space the chat's (a key without chat refused), the data plane's session
// alone; its body's bytes bounded; and what it costs on the socket, the first time and again.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { MINTED_CONVERSATION_ID } from '../../../../packages/seal/src/formats.ts';
import { Conversation, ConversationAsked } from '../../../../packages/surface/src/schemas/content.ts';
import { apiKeyWorld, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { CONVERSATION_BODY_LIMIT_BYTES } from './conversationRoutes.ts';
import { rows, startHarness, type Harness } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
let app = '';
const WAITS = { timeout: 60_000 };
const PRJ = projectIdOf('prj');
const [ALPHA, BETA, GONE] = ['alpha', 'beta', 'gone'].map(spaceIdOf);

before(async () => {
    h = await startHarness({ relay: {} });
    const w = rows(h);
    await w.project(PRJ, 'owner');
    for (const space of [ALPHA, BETA, GONE]) await w.space(PRJ, space);
    await w.member(PRJ, ALPHA, 'member');
    await h.scratch.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${PRJ} AND cluster_id = ${GONE}`;
    keys = apiKeyWorld(h.scratch);
    await keys.admin(PRJ, 'admin', 'owner');
    app = await keys.app(PRJ);
});
after(async () => { await h?.close(); });

function key(spec: Partial<Parameters<typeof keys.key>[0]> = {}): Promise<WrittenKey> {
    return keys.key({ projectId: PRJ, appId: app, heldBy: 'admin', spaceIds: [ALPHA], operations: ['chat'], createdAt: new Date(h.clock.now() - 1_000), ...spec });
}

type Caller = { readonly bearer: string; readonly signer?: WrittenKey; readonly endUser?: string };

/** A creation as a client sends it, under its key: its status, its body, and the conversation's row where one is answered. */
async function created(caller: Caller, body: Record<string, unknown>, options: { readonly space?: string; readonly key?: string } = {}) {
    const reply = await h.request('POST', `/v1/projects/${PRJ}/spaces/${options.space ?? ALPHA}/conversations`, {
        headers: { authorization: `Bearer ${caller.bearer}`, 'idempotency-key': options.key ?? randomUUID(), ...(caller.endUser === undefined ? {} : { 'gb-end-user': caller.endUser }) },
        body, ...(caller.signer === undefined ? {} : { proof: { key: caller.signer.client.privateJwk } }),
    });
    const id = (reply.body as { conversationId?: string }).conversationId;
    const [row] = id === undefined ? [] : await h.scratch.sql<Array<Record<string, unknown>>>`SELECT cluster_id, actor_kind, owner_kind, owner_id, private, off_record
        FROM core.conversations WHERE project_id = ${PRJ} AND conversation_id = ${id}`;
    return { status: reply.status, body: reply.body as Record<string, unknown>, row };
}

const codeOf = (body: Record<string, unknown>) => body.code;

test('a member creates a conversation in her own namespace, its choices kept; asked again with its key, the same one; with another body, 422', WAITS, async () => {
    const member = { bearer: await h.bearerFor('member') };
    const key = randomUUID();
    const first = await created(member, { private: true }, { key });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.ok(Conversation.safeParse(first.body).success, 'the declared Conversation');
    assert.match(String(first.body.conversationId), MINTED_CONVERSATION_ID);
    assert.deepEqual([first.body.spaceId, first.body.private, first.body.offRecord], [ALPHA, true, false]);
    assert.deepEqual(first.row, { cluster_id: ALPHA, actor_kind: 'subject', owner_kind: 'subject', owner_id: 'member', private: true, off_record: false });
    const again = await created(member, { private: true }, { key });
    assert.deepEqual([again.status, again.body.conversationId, again.body.createdAt], [201, first.body.conversationId, first.body.createdAt], 'the same conversation');
    const other = await created(member, { private: false }, { key });
    assert.deepEqual([other.status, codeOf(other.body)], [422, 'idempotency_key_reused']);
    const offRecord = await created(member, { offRecord: true });
    assert.deepEqual([offRecord.status, offRecord.body.private, offRecord.body.offRecord, offRecord.row?.private, offRecord.row?.off_record], [201, false, true, false, true],
        'off the record, its one memory option, in its row');
    const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.conversations WHERE owner_id = 'member'`;
    assert.equal(n, 2, 'one row an operation');
});

test('a key with chat creates one in its app\'s namespace, or in its end user\'s; a key without chat, a stranger, a deleted Space and an admin\'s session are refused, nothing written', WAITS, async () => {
    const k = await key();
    const own = await created({ bearer: k.bearer, signer: k }, {});
    assert.equal(own.status, 201, JSON.stringify(own.body));
    assert.deepEqual([own.row?.actor_kind, own.row?.owner_kind, own.row?.owner_id], ['api_key', 'app', app]);
    const [{ end_user_id: endUser }] = await h.scratch.sql<Array<{ end_user_id: string }>>`INSERT INTO core.end_users (end_user_id, project_id, app_id, idempotency_key_digest)
        VALUES (${`eu_${'e'.repeat(24)}`}, ${PRJ}, ${app}, ${'f'.repeat(64)}) RETURNING end_user_id`;
    const hers = await created({ bearer: k.bearer, signer: k, endUser }, {});
    assert.deepEqual([hers.status, hers.row?.owner_kind, hers.row?.owner_id], [201, 'app_end_user', `${app}/${endUser}`]);
    const before = (await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.conversations`)[0]!.n;
    const nobody = await created({ bearer: k.bearer, signer: k, endUser: `eu_${'0'.repeat(24)}` }, {});
    assert.deepEqual([nobody.status, codeOf(nobody.body)], [404, 'end_user_not_found']);
    const searchOnly = await key({ operations: ['search', 'ingest'] });
    const refused = await created({ bearer: searchOnly.bearer, signer: searchOnly }, {});
    assert.deepEqual([refused.status, codeOf(refused.body)], [403, 'operation_not_permitted'], 'a key that may not chat');
    const outside = await created({ bearer: k.bearer, signer: k }, {}, { space: BETA });
    assert.deepEqual([outside.status, codeOf(outside.body)], [403, 'not_a_member'], 'a Space outside its cones');
    const stranger = await created({ bearer: await h.bearerFor('stranger') }, {});
    assert.deepEqual([stranger.status, codeOf(stranger.body)], [403, 'not_a_member']);
    const deleted = await created({ bearer: await h.bearerFor('owner') }, {}, { space: GONE });
    assert.deepEqual([deleted.status, codeOf(deleted.body)], [404, 'space_not_found']);
    const admin = await h.signIn('owner', { use: 'admin' });
    const adminSession = await created({ bearer: admin.bearer }, {});
    assert.deepEqual([adminSession.status, codeOf(adminSession.body)], [403, 'data_session_required']);
    const after_ = (await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.conversations`)[0]!.n;
    assert.equal(after_, before, 'no refusal wrote a row');
});

// @lesson -- red with the creation's facts read in two statements, or its write reading what the first statement read again beside the
// credential (conversationRoutes.ts, repositories/spaceReadFacts.ts, readConversationUnderSession; repositories/conversations.ts).
test('what a creation costs on the socket: 2 statements and 4 round trips the first time, 1 and 2 asked again with its key, warm', WAITS, async () => {
    const member = { bearer: await h.bearerFor('member') };
    await created(member, {});
    const key = randomUUID();
    const counted = async () => {
        const before = h.relay!.counts();
        h.log.clear();
        const reply = await created(member, {}, { key });
        const statements = h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
        const after_ = h.relay!.counts();
        return { status: reply.status, statements, roundTrips: after_.roundTrips - before.roundTrips, connections: after_.connections - before.connections };
    };
    const first = await counted();
    assert.deepEqual([first.status, first.statements.length, first.roundTrips, first.connections], [201, 2, 4, 0], first.statements.join('\n---\n'));
    assert.match(first.statements[0]!, /core\.conversations c WHERE c\.actor_kind/, 'the first reads the operation\'s row');
    assert.match(first.statements[1]!, /INSERT INTO core\.conversations/, 'the second writes it');
    const again = await counted();
    assert.deepEqual([again.status, again.statements.length, again.roundTrips, again.connections], [201, 1, 2, 0], again.statements.join('\n---\n'));
});

// @lesson -- red with the creation's write taking a Space marked deleted since its first statement, or not holding it (conversations.ts,
// writeConversation, space): a conversation would be written into a Space its deletion already took.
test('a Space deleted between the creation\'s two statements takes no conversation: the write finds it gone, and the operation read again answers 404', WAITS, async (t) => {
    // A harness of its own, whose relay holds the write's statement before the server reads it, while the Space is marked deleted.
    const held = await startHarness({ relay: { holdingText: 'INSERT INTO core.conversations' } });
    t.after(() => held.close());
    const space = spaceIdOf('doomed');
    await rows(held).project(PRJ, 'owner');
    await rows(held).space(PRJ, space);
    const bearer = await held.bearerFor('owner');
    held.relay!.hold(true);
    const asked = held.request('POST', `/v1/projects/${PRJ}/spaces/${space}/conversations`, { headers: { authorization: `Bearer ${bearer}`, 'idempotency-key': randomUUID() }, body: {} });
    await held.relay!.nextHeld();
    await held.scratch.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${PRJ} AND cluster_id = ${space}`;
    held.relay!.hold(false);
    held.relay!.release();
    const refused = await asked;
    assert.deepEqual([refused.status, codeOf(refused.body as Record<string, unknown>)], [404, 'space_not_found']);
    const [{ n }] = await held.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.conversations WHERE cluster_id = ${space}`;
    assert.equal(n, 0, 'nothing written');
});

// @lesson -- red with a key's end user read through its read cone, or the operation's row found by its key's digest alone
// (conversationRoutes.ts, readRefusal; conversations.ts, madeConversation): her conversation would open in a Space of others' rows, and one
// actor's key would answer another's conversation.
test('a key\'s read cone opens a conversation of its app\'s, never one in its end user\'s name; one key of two actors, two conversations', WAITS, async () => {
    const k = await key({ spaceIds: [ALPHA], readSpaceIds: [BETA] });
    const app_ = await created({ bearer: k.bearer, signer: k }, {}, { space: BETA });
    assert.deepEqual([app_.status, app_.row?.owner_kind], [201, 'app'], 'its app\'s, in its read cone');
    const [{ end_user_id: endUser }] = await h.scratch.sql<Array<{ end_user_id: string }>>`INSERT INTO core.end_users (end_user_id, project_id, app_id, idempotency_key_digest)
        VALUES (${`eu_${'c'.repeat(24)}`}, ${PRJ}, ${app}, ${'c'.repeat(64)}) RETURNING end_user_id`;
    const hers = await created({ bearer: k.bearer, signer: k, endUser }, {}, { space: BETA });
    assert.deepEqual([hers.status, codeOf(hers.body)], [403, 'not_a_member'], 'in her name, its write cone alone');
    const shared = randomUUID();
    const member = await created({ bearer: await h.bearerFor('member') }, {}, { key: shared });
    const owner = await created({ bearer: await h.bearerFor('owner') }, {}, { key: shared });
    assert.deepEqual([member.status, owner.status], [201, 201]);
    assert.notEqual(member.body.conversationId, owner.body.conversationId, 'each actor\'s own');
    assert.deepEqual([member.row?.owner_id, owner.row?.owner_id], ['member', 'owner']);
});

// @lesson -- red with the creation's bound on its bytes other than twice its largest valid body's, each character of its names written as
// six, or another bound the route's (conversationRoutes.ts, CONVERSATION_BODY_LIMIT_BYTES): a member added to the body and the bound not
// derived again, a body a client may write refused, or one past the bound read.
test('@lesson a creation\'s body is read up to twice its largest valid one\'s bytes, each character of its names written as six, and refused 413 past them', WAITS, async () => {
    const names = Object.keys(ConversationAsked.shape);
    const largest = JSON.stringify(Object.fromEntries(names.map((name) => [name, false])));
    // Each character of a name written as \uXXXX: five bytes more than its own.
    assert.equal(CONVERSATION_BODY_LIMIT_BYTES, 2 * (Buffer.byteLength(largest) + 5 * names.join('').length));
    const bearer = await h.bearerFor('member');
    const sent = (bytes: number) => h.request('POST', `/v1/projects/${PRJ}/spaces/${ALPHA}/conversations`, {
        headers: { authorization: `Bearer ${bearer}`, 'idempotency-key': randomUUID(), 'content-type': 'application/json' }, rawBody: largest.padEnd(bytes, ' '),
    });
    const within = await sent(CONVERSATION_BODY_LIMIT_BYTES);
    const made = within.body as Record<string, unknown>;
    assert.deepEqual([within.status, made.private, made.offRecord], [201, false, false], JSON.stringify(made));
    const past = await sent(CONVERSATION_BODY_LIMIT_BYTES + 1);
    assert.deepEqual([past.status, codeOf(past.body as Record<string, unknown>)], [413, 'body_too_large']);
});
