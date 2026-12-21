// POST /v1/projects/{projectId}/changes through the whole binding over a live Postgres (feedRoute.ts): a follower's poll and its cursor, sealed,
// read on, narrowed, truncated or read again; a poll at the head before its pause answered from its cursor alone; the feed's own limit taken
// before any statement, never the search's; the caps refused in memory; what a key reads in its two cones; a Space lost and a project deleted,
// refused by the read gate. The change rows are written as their writers write them, in a transaction whose commit stamps them
// (core.change_ticketed). Every value is invented. Needs a server, as the repositories' suites.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { ChangePage, FEED_CHANGES } from '../../../../packages/surface/src/schemas/changes.ts';
import { mintApiKeyBearer } from '../keys/apiKeys.ts';
import { CHANGES_PAGE } from '../repositories/documentChanges.ts';
import { DOCUMENT_CHANGES } from '../schema/index.ts';
import { DELETION_KEPT_MS, purgeProjectStep } from '../repositories/deletions.ts';
import { apiKeyWorld, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { TEST_CHANGE_OWNERS } from '../repositories/testing/changeOwners.ts';
import type { Namespace } from '../../../../packages/kernel-authorization/src/index.ts';
import { CREDENTIAL_LIMITS, createCredentialLimiter, limitedAs } from './credentialLimits.ts';
import { CURSOR_KEPT_MS, FEED_HEAD_PAUSE_MS } from './feedRoute.ts';
import { rows, startHarness, type Harness } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
let app = '';
const WAITS = { timeout: 60_000 };
const [PRJ, OTHER] = [projectIdOf('feed'), projectIdOf('feed-other')];
const [ALPHA, BETA, GAMMA] = ['alpha', 'beta', 'gamma'].map(spaceIdOf) as [string, string, string];
let limiterNow = 0;
const limiter = createCredentialLimiter({ now: () => limiterNow });

before(async () => {
    h = await startHarness({ relay: {}, limiter });
    limiterNow = h.clock.now();
    const w = rows(h);
    await w.project(PRJ, 'owner');
    for (const space of [ALPHA, BETA, GAMMA]) await w.space(PRJ, space);
    for (const space of [ALPHA, BETA]) await w.member(PRJ, space, 'member');
    await w.project(OTHER, 'owner');
    await w.space(OTHER, ALPHA);
    keys = apiKeyWorld(h.scratch);
    await keys.admin(PRJ, 'admin', 'owner');
    app = await keys.app(PRJ);
});
after(async () => { await h?.close(); });

const hex = (bytes: number) => randomBytes(bytes).toString('hex');

/** `n` changes in `space`, of `owner`'s rows by the owner the core derives, published to their Space where asked, in one transaction: their tickets follow their order. */
async function changed(projectId: string, space: string, n: number, owner: { readonly kind?: string; readonly id: string }, published = false): Promise<string[]> {
    const ids = Array.from({ length: n }, () => `doc_${hex(16)}`);
    const ownerId = TEST_CHANGE_OWNERS({ kind: owner.kind ?? 'subject', id: owner.id } as Namespace);
    await h.scratch.sql.begin(async (q) => {
        for (const id of ids) {
            const publication = published ? q.json({ version: 1, audience: 'space', projectId, clusterId: space, ownerId, memoryId: id, sourceDigest: 'a'.repeat(64) }) : null;
            await q`INSERT INTO core.document_changes (project_id, cluster_id, document_id, owner_kind, owner_id, space_publication, version, stage, change, changes, source,
                speaker, version_at) VALUES (${projectId}, ${space}, ${id}, ${owner.kind ?? 'subject'}, ${ownerId}, ${publication}, 1, 3, 'stage', 3, 'document', 'person', now())`;
        }
    });
    return ids;
}

type Caller = { readonly bearer: string; readonly signer?: WrittenKey; readonly endUser?: string };
type Page = { readonly items: Array<Record<string, unknown>>; readonly cursor: string; readonly nextPollMs: number; readonly truncated: boolean; readonly narrowed: boolean;
    readonly reread: boolean; readonly fromStart: boolean };

/** A poll as a client makes it, its answer, and the statements the server logged for it. */
async function polled(projectId: string, caller: Caller, body: Record<string, unknown>) {
    h.log.clear();
    const reply = await h.request('POST', `/v1/projects/${projectId}/changes`, {
        headers: { authorization: `Bearer ${caller.bearer}`, ...(caller.endUser === undefined ? {} : { 'gb-end-user': caller.endUser }) }, body,
        ...(caller.signer === undefined ? {} : { proof: { key: caller.signer.client.privateJwk } }),
    });
    const statements = h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length;
    return { status: reply.status, body: reply.body as Page & { code?: string; issues?: Array<{ path: string; code: string }> }, statements, headers: reply.headers };
}

/** A key of the project's app, held by its administrator, in the cones given, with the operations given. */
function key(spec: Partial<Parameters<typeof keys.key>[0]> = {}): Promise<WrittenKey> {
    return keys.key({ projectId: PRJ, appId: app, heldBy: 'admin', spaceIds: [ALPHA], operations: ['search'], createdAt: new Date(h.clock.now() - 1_000), ...spec });
}

// @lesson -- red with a poll at the head answered by a statement, or one past its pause answered from the cursor (feedRoute.ts, the head's
// pause), or with the page's cursor sealed where its read was not (`head`): a follower polling at its pause pays two statements and four round
// trips, and none before it.
test('a poll: the changes past the cursor, its page reaching the head with its pause; asked again before it, its cursor alone and no statement; after it, two statements and four round trips', WAITS, async () => {
    const owner = { bearer: await h.bearerFor('owner') };
    const ids = await changed(PRJ, GAMMA, 3, { id: 'owner' });
    const first = await polled(PRJ, owner, { spaces: [GAMMA] });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.ok(ChangePage.safeParse(first.body).success, 'the declared ChangePage');
    assert.deepEqual(first.body.items.map((item) => item.documentId), ids);
    assert.deepEqual([first.body.nextPollMs, first.body.fromStart, first.body.truncated, first.body.narrowed, first.body.reread], [FEED_HEAD_PAUSE_MS, true, false, false, false]);
    assert.ok((first.body.items[0]!.written as string).length > 10, 'the instant on the reader\'s own row');
    assert.deepEqual(Object.keys(first.body.items[0]!).sort(), ['change', 'changes', 'documentId', 'replaces', 'source', 'spaceId', 'stage', 'typeIds', 'version', 'writer', 'written']);
    const early = await polled(PRJ, owner, { spaces: [GAMMA], cursor: first.body.cursor });
    assert.deepEqual([early.status, early.statements, early.body.items, early.body.cursor], [200, 0, [], first.body.cursor], 'before its pause: its cursor, no statement');
    assert.ok(early.body.nextPollMs > 0 && early.body.nextPollMs <= FEED_HEAD_PAUSE_MS);
    h.clock.advance(FEED_HEAD_PAUSE_MS);
    const relay = h.relay!;
    const trips = relay.counts().roundTrips;
    const quiet = await polled(PRJ, owner, { spaces: [GAMMA], cursor: first.body.cursor });
    assert.deepEqual([quiet.status, quiet.statements, relay.counts().roundTrips - trips, quiet.body.items, quiet.body.fromStart], [200, 2, 4, [], false], 'after it: two statements, four round trips');
    const [late] = await changed(PRJ, GAMMA, 1, { id: 'owner' });
    h.clock.advance(FEED_HEAD_PAUSE_MS);
    const next = await polled(PRJ, owner, { spaces: [GAMMA], cursor: quiet.body.cursor });
    assert.deepEqual(next.body.items.map((item) => item.documentId), [late], 'the change committed since, once');
});

// @lesson -- red with a poll at the head answered from a cursor another poll sealed (feedRoute.ts, the poll's digest): another credential,
// another project's path, another Space or another filter told nothing past it within the pause, a refusal or a read from the start withheld.
test('a poll at the head before its pause is answered from its cursor for the very poll that sealed it alone: another credential, project, Space or filter is read whole', WAITS, async () => {
    const owner = { bearer: await h.bearerFor('owner') };
    await changed(PRJ, GAMMA, 1, { id: 'owner' });
    const cursor = (await polled(PRJ, owner, { spaces: [GAMMA] })).body.cursor;
    const same = await polled(PRJ, owner, { spaces: [GAMMA], cursor });
    assert.deepEqual([same.status, same.statements], [200, 0], 'the control: the same poll, its cursor alone');
    const k = await key({ spaceIds: [GAMMA] });
    const unknown = await polled(PRJ, { bearer: mintApiKeyBearer(), signer: k }, { spaces: [GAMMA], cursor });
    assert.deepEqual([unknown.status, unknown.statements > 0], [401, true], 'a key none holds');
    const member = await polled(PRJ, { bearer: await h.bearerFor('member') }, { spaces: [GAMMA], cursor });
    assert.deepEqual([member.status, member.body.code], [403, 'not_a_member'], 'another person, of no right in that Space');
    const elsewhere = await polled(OTHER, owner, { spaces: [GAMMA], cursor });
    assert.deepEqual([elsewhere.status, elsewhere.body.code], [404, 'space_not_found'], 'another project\'s path');
    const wider = await polled(PRJ, owner, { spaces: [GAMMA, ALPHA], cursor });
    assert.deepEqual([wider.status, wider.body.truncated, wider.statements > 0], [200, true, true], 'another Space');
    const typed = await polled(PRJ, owner, { spaces: [GAMMA], typeIds: [`typ_${'2'.repeat(24)}`], cursor });
    assert.deepEqual([typed.status, typed.body.truncated, typed.statements > 0], [200, true, true], 'another filter');
    for (const filter of [{ writers: ['mine'] }, { source: 'document' }]) {
        const other = await polled(PRJ, owner, { spaces: [GAMMA], ...filter, cursor });
        assert.deepEqual([other.status, other.body.truncated, other.statements > 0], [200, true, true], JSON.stringify(filter));
    }
    // A key's own cursor: asked again by its end user, or with another proof's key, refused as a whole poll refuses them.
    const own = (await polled(PRJ, { bearer: k.bearer, signer: k }, { spaces: [GAMMA] })).body.cursor;
    assert.equal((await polled(PRJ, { bearer: k.bearer, signer: k }, { spaces: [GAMMA], cursor: own })).statements, 0, 'the control: the key\'s same poll');
    const endUser = await polled(PRJ, { bearer: k.bearer, signer: k, endUser: `eu_${'7'.repeat(24)}` }, { spaces: [GAMMA], cursor: own });
    assert.deepEqual([endUser.status, endUser.body.code], [404, 'end_user_not_found'], 'an end user of its app none holds');
    const proof = await polled(PRJ, { bearer: k.bearer, signer: await key({ spaceIds: [GAMMA] }) }, { spaces: [GAMMA], cursor: own });
    assert.deepEqual([proof.status, proof.statements > 0], [401, true], 'a proof by a key it is not bound to');
});

// @lesson -- red with a cursor opened under no check of its seal (feedCursor.ts, openCursor), with its digest or its Spaces' tags not compared
// (feedRoute.ts, compared), with a narrower request read from the start, or with its age not held to the tombstones' keep (CURSOR_KEPT_MS).
test('a cursor: altered, refused before any statement; of another project or a Space added, the page read from the start; a narrower request read on; the classes moved, read again; past the tombstones\' keep, from the start', WAITS, async () => {
    const owner = { bearer: await h.bearerFor('owner') };
    await changed(PRJ, ALPHA, 2, { id: 'owner' });
    await changed(PRJ, BETA, 2, { id: 'owner' });
    const both = await polled(PRJ, owner, { spaces: [ALPHA, BETA] });
    const cursor = both.body.cursor;
    h.clock.advance(FEED_HEAD_PAUSE_MS);
    const altered = `${cursor.slice(0, -2)}${cursor.at(-2) === 'A' ? 'B' : 'A'}${cursor.at(-1)}`;
    const refused = await polled(PRJ, owner, { spaces: [ALPHA, BETA], cursor: altered });
    assert.deepEqual([refused.status, refused.statements, refused.body.issues?.[0]?.code], [400, 0, 'invalid_cursor'], 'altered: refused before any statement');
    const narrower = await polled(PRJ, owner, { spaces: [ALPHA], cursor });
    assert.deepEqual([narrower.body.narrowed, narrower.body.truncated, narrower.body.fromStart, narrower.body.items], [true, false, false, []], 'narrower: read on');
    const wider = await polled(PRJ, owner, { spaces: [ALPHA, BETA, GAMMA], cursor });
    assert.deepEqual([wider.body.truncated, wider.body.fromStart], [true, true], 'a Space added: from the start');
    assert.ok(wider.body.items.length >= 4, 'every change of the three, from the start');
    const elsewhere = await polled(OTHER, owner, { spaces: [ALPHA], cursor });
    assert.deepEqual([elsewhere.body.truncated, elsewhere.body.fromStart], [true, true], 'another project\'s cursor: from the start');
    const typed = await polled(PRJ, owner, { spaces: [ALPHA, BETA], typeIds: [`typ_${'1'.repeat(24)}`], cursor });
    assert.deepEqual([typed.body.truncated, typed.body.items], [true, []], 'another filter: another digest, from the start');
    await h.scratch.sql`INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark) VALUES (${PRJ}, 1, now(), 0)`;
    const reread = await polled(PRJ, owner, { spaces: [ALPHA, BETA], cursor });
    assert.deepEqual([reread.body.reread, reread.body.truncated, reread.body.fromStart], [true, false, false], 'the classes moved: read again, on');
    h.clock.advance(CURSOR_KEPT_MS + 1);
    const old = await polled(PRJ, { bearer: await h.bearerFor('owner') }, { spaces: [ALPHA, BETA], cursor: reread.body.cursor });
    assert.deepEqual([old.status, old.body.truncated, old.body.fromStart], [200, true, true], 'past the tombstones\' keep: from the start');
});

// @lesson -- red with the cursor's instant moved at each page (feedRoute.ts, the next cursor's `at`): a follower paging through a backlog for
// longer than the tombstones' keep is never read from the start, though deletions it had not reached were swept meanwhile.
test('a cursor keeps when its reader last missed nothing while it pages through a backlog: past the tombstones\' keep since then, from the start', WAITS, async () => {
    const backlog = spaceIdOf('backlog');
    await rows(h).space(PRJ, backlog);
    await changed(PRJ, backlog, CHANGES_PAGE * 2 + 50, { id: 'owner' });
    const poll = async (cursor?: string) => polled(PRJ, { bearer: await h.bearerFor('owner') }, { spaces: [backlog], ...(cursor === undefined ? {} : { cursor }) });
    const first = await poll();
    assert.deepEqual([first.body.items.length, first.body.nextPollMs], [CHANGES_PAGE, 0], 'a page of a backlog');
    h.clock.advance(CURSOR_KEPT_MS / 2 + 1);
    const second = await poll(first.body.cursor);
    assert.deepEqual([second.body.items.length, second.body.nextPollMs, second.body.truncated], [CHANGES_PAGE, 0, false], 'its next page, within the keep');
    h.clock.advance(CURSOR_KEPT_MS / 2 + 1);
    const third = await poll(second.body.cursor);
    assert.deepEqual([third.body.truncated, third.body.fromStart], [true, true], 'its reader last missed nothing past the keep: from the start');
});

// @lesson -- red with the head's mark left out of the early answer (feedRoute.ts, the head's pause, `cursor.head`): a follower paging through a
// backlog is answered with its cursor alone, and no page, until the pause has passed.
test('a follower asks for the next page of its backlog at once and is read it; at the head, before its pause, its cursor alone', WAITS, async () => {
    const backlog = spaceIdOf('at-once');
    await rows(h).space(PRJ, backlog);
    const ids = await changed(PRJ, backlog, CHANGES_PAGE + 10, { id: 'owner' });
    const owner = { bearer: await h.bearerFor('owner') };
    const poll = async (cursor?: string) => polled(PRJ, owner, { spaces: [backlog], ...(cursor === undefined ? {} : { cursor }) });
    const first = await poll();
    assert.deepEqual([first.body.items.length, first.body.nextPollMs], [CHANGES_PAGE, 0], 'a page of a backlog');
    const second = await poll(first.body.cursor);
    assert.deepEqual([second.status, second.statements, second.body.items.map((item) => item.documentId), second.body.nextPollMs],
        [200, 2, ids.slice(CHANGES_PAGE), FEED_HEAD_PAUSE_MS], 'its next page at once, read: the rest, at the head');
    const early = await poll(second.body.cursor);
    assert.deepEqual([early.statements, early.body.items, early.body.cursor], [0, [], second.body.cursor], 'at the head before its pause: its cursor alone');
});

// @lesson -- red with the read rule's own arm read in a key's read cone or its published arm in its write cone alone (readRule.ts, through
// documentChanges.ts, readChanges): the key learns of another's unpublished document, or of none of those published in its read cone.
test('a key follows its own documents in its write cone and the published ones in its read cone, and no other; without search, none; a cursor of it read by a key of its app reading a Space wider, from the start, narrower, on', WAITS, async () => {
    const appOwner = { kind: 'app', id: app };
    const own = await changed(PRJ, ALPHA, 1, appOwner);
    const another = await changed(PRJ, ALPHA, 1, { id: 'member' });
    const published = await changed(PRJ, BETA, 1, { id: 'member' }, true);
    const unpublished = await changed(PRJ, BETA, 1, { id: 'member' });
    const k = await key({ spaceIds: [ALPHA], readSpaceIds: [BETA] });
    const read = await polled(PRJ, { bearer: k.bearer, signer: k }, { spaces: [ALPHA, BETA] });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const seen = new Set(read.body.items.map((item) => item.documentId as string));
    assert.deepEqual([...own, ...published].map((id) => seen.has(id)), [true, true], 'its own, and the published in its read cone');
    assert.deepEqual([...another, ...unpublished].map((id) => seen.has(id)), [false, false], 'none of another\'s unpublished');
    assert.equal(read.body.items.find((item) => item.documentId === own[0])!.writer, app, 'its app by its id');
    const none = await key({ spaceIds: [ALPHA], operations: ['ingest'] });
    const refused = await polled(PRJ, { bearer: none.bearer, signer: none }, { spaces: [ALPHA] });
    assert.deepEqual([refused.status, refused.body.code], [403, 'operation_not_permitted']);
    const wider = await key({ spaceIds: [ALPHA], readSpaceIds: [ALPHA, BETA] });
    h.clock.advance(FEED_HEAD_PAUSE_MS);
    const widened = await polled(PRJ, { bearer: wider.bearer, signer: wider }, { spaces: [ALPHA, BETA], cursor: read.body.cursor });
    assert.deepEqual([widened.body.truncated, widened.body.fromStart], [true, true], 'its Space read wider: from the start');
    // Its read cone narrowed past the Space it writes in, as a key adopted with narrower cones has it: that Space read narrower, read on.
    await h.scratch.sql`UPDATE core.api_keys SET read_space_ids = ${[BETA]} WHERE key_id = ${wider.keyId}`;
    h.clock.advance(FEED_HEAD_PAUSE_MS);
    const narrowed = await polled(PRJ, { bearer: wider.bearer, signer: wider }, { spaces: [ALPHA, BETA], cursor: widened.body.cursor });
    assert.deepEqual([narrowed.body.narrowed, narrowed.body.truncated, narrowed.body.fromStart], [true, false, false], 'its Space read narrower: read on');
});

// @lesson -- red with a cap taken out of the body's schema or a repeated item let through (feedRoute.ts; the surface's ChangesAsked): a body past
// one, or a malformed id, reached the statements.
test('the caps and the ids refused in memory, before any statement: 51 Spaces, 21 types, 21 writers, a malformed type id, a Space twice; the largest valid body within its bound', WAITS, async () => {
    const owner = { bearer: await h.bearerFor('owner') };
    const many = (n: number, of: (i: number) => string) => Array.from({ length: n }, (_, i) => of(i));
    const bodies = {
        spaces: { spaces: many(51, (i) => spaceIdOf(`s${i}`)) },
        typeIds: { spaces: [ALPHA], typeIds: many(21, (i) => `typ_${String(i).padStart(24, '0')}`) },
        writers: { spaces: [ALPHA], writers: many(21, (i) => `app_${String(i).padStart(24, '0')}`) },
        malformed: { spaces: [ALPHA], typeIds: ['typ_TEST'] },
        twice: { spaces: [ALPHA, ALPHA] },
    };
    for (const [name, body] of Object.entries(bodies)) {
        const reply = await polled(PRJ, owner, body);
        assert.deepEqual([reply.status, reply.statements], [400, 0], name);
    }
    // The largest valid body reaches the route within its bound (FEED_BODY_LIMIT_BYTES): refused by its cursor, which no key sealed, not by its size.
    const largest = { spaces: many(50, (i) => spaceIdOf(`s${i}`)), typeIds: many(20, (i) => `typ_${String(i).padStart(24, '0')}`),
        writers: many(20, (i) => `app_${String(i).padStart(24, '0')}`), source: 'document', cursor: `gbfc1.${'A'.repeat(506)}` };
    const reached = await polled(PRJ, owner, largest);
    assert.deepEqual([reached.status, reached.body.issues?.[0]?.code, reached.statements], [400, 'invalid_cursor', 0], `${JSON.stringify(largest).length} bytes`);
});

// @lesson -- red with the feed's class taken after the statement or folded into the search's (feedRoute.ts; credentialLimits.ts, `feed`): a
// poll past its burst cost a statement, or spent the bucket the records and read tools need.
test('the feed\'s own limit, before any statement: past its burst a 429 with Retry-After and no statement; the search\'s bucket untouched', WAITS, async () => {
    const { bearer, key: held } = await h.signIn('member');
    const caller = { bearer };
    limiterNow = h.clock.now();
    for (let i = 0; i < CREDENTIAL_LIMITS.feed.burst; i += 1) assert.equal((await polled(PRJ, caller, { spaces: [ALPHA] })).status, 200, `poll ${i}`);
    const past = await polled(PRJ, caller, { spaces: [ALPHA] });
    assert.deepEqual([past.status, past.body.code, past.statements], [429, 'rate_limited', 0]);
    assert.ok(Number(past.headers.get('retry-after')) >= 1);
    assert.equal(limiter.take(limitedAs(bearer, held.thumbprint), 'search').ok, true, 'the search\'s bucket full still');
});

// @lesson -- red with an item that names its writer, its Space or what its document says, or a cursor or a line of the feed that holds a value
// or a name (feedRoute.ts, itemOf; feedCursor.ts; log/events.ts, the poll's outcome): a follower learns no person and no value, in any script.
test('no value and no name: an item, the cursor and the feed\'s line name no writer, no Space and no text, a writer\'s id and a Space\'s name in four scripts', WAITS, async () => {
    const names = ['Zorabel Nuvvik', 'Зорабель Нуввик', '佐拉贝尔', 'زورابيل'];
    const writer = `writer-${names[2]}-${names[3]}`;
    const space = spaceIdOf('scripts');
    const w = rows(h);
    await w.space(PRJ, space);
    await h.scratch.sql`UPDATE core.clusters SET cluster_name = ${names.join(' ')} WHERE project_id = ${PRJ} AND cluster_id = ${space}`;
    await w.member(PRJ, space, writer);
    await w.member(PRJ, space, 'member');
    await changed(PRJ, space, 2, { id: writer }, true);
    const lines = h.lines.length;
    const reader = { bearer: await h.bearerFor('member') };
    const read = await polled(PRJ, reader, { spaces: [space] });
    assert.equal(read.body.items.length, 2, 'the control: the writer\'s published documents read');
    const told = [JSON.stringify(read.body), Buffer.from(read.body.cursor.slice(6), 'base64url').toString('latin1'), JSON.stringify(h.lines.slice(lines))].join('\n');
    for (const needle of [...names, writer, 'writer-']) assert.ok(!told.includes(needle), needle);
    assert.deepEqual([...new Set(read.body.items.map((item) => item.writer))], ['person'], 'its writer by its class alone');
});

// @lesson -- red with a deleted Space read by its follower (readGate.ts, through feedRoute.ts): a Space's deletion leaves no row, and its
// follower naming it is refused by the gate.
test('a follower naming a deleted Space is refused by the read gate, space_not_found', WAITS, async () => {
    const owner = { bearer: await h.bearerFor('owner') };
    const gone = spaceIdOf('gone');
    await rows(h).space(PRJ, gone);
    await changed(PRJ, gone, 1, { id: 'owner' });
    await h.scratch.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${PRJ} AND cluster_id = ${gone}`;
    const reply = await polled(PRJ, owner, { spaces: [gone] });
    assert.deepEqual([reply.status, reply.body.code], [404, 'space_not_found']);
});

// @lesson -- red with a Space its follower lost read on as one it holds (readGate.ts, through feedRoute.ts; feedRoute.ts, compared): a person removed
// from a Space learns of its changes past her removal, naming it or through her cursor of it.
test('a Space its follower lost: named, refused by the read gate, not_a_member; her cursor of it and another, asked for the other alone, read on narrowed, the lost one\'s change untold', WAITS, async () => {
    const [kept, lost] = [spaceIdOf('kept'), spaceIdOf('lost')];
    const w = rows(h);
    for (const space of [kept, lost]) {
        await w.space(PRJ, space);
        await w.member(PRJ, space, 'leaver');
    }
    await changed(PRJ, kept, 1, { id: 'owner' }, true);
    await changed(PRJ, lost, 1, { id: 'owner' }, true);
    const leaver = { bearer: await h.bearerFor('leaver') };
    const both = await polled(PRJ, leaver, { spaces: [kept, lost] });
    assert.equal(both.body.items.length, 2, 'the control: the published change of each');
    await h.scratch.sql`UPDATE core.cluster_members SET deleted_at = now(), deleted_by = 'owner' WHERE project_id = ${PRJ} AND cluster_id = ${lost} AND subject = 'leaver'`;
    const [untold] = await changed(PRJ, lost, 1, { id: 'owner' }, true);
    const [told] = await changed(PRJ, kept, 1, { id: 'owner' }, true);
    h.clock.advance(FEED_HEAD_PAUSE_MS);
    const named = await polled(PRJ, leaver, { spaces: [kept, lost], cursor: both.body.cursor });
    assert.deepEqual([named.status, named.body.code], [403, 'not_a_member'], 'the Space she lost, named');
    const other = await polled(PRJ, leaver, { spaces: [kept], cursor: both.body.cursor });
    assert.deepEqual([other.status, other.body.narrowed, other.body.truncated, other.body.items.map((item) => item.documentId)], [200, true, false, [told]], 'the other alone, read on');
    assert.ok(!JSON.stringify(other.body).includes(untold!), 'the lost Space\'s change untold');
});

// @lesson -- red with a deleted project's follower read on (spaceReadFacts.ts, through feedRoute.ts), or with its purge leaving a change row
// (deletions.ts, purgeProjectStep, its Spaces' steps): a project's deletion leaves no row, and its follower is refused. Its purge writes no
// tombstone: documentChanges.test.ts, on a staged document.
test('a project\'s deletion: its follower refused, project_not_found; its purge leaves no change row of it', WAITS, async () => {
    const gone = projectIdOf('feed-gone');
    const w = rows(h);
    await w.project(gone, 'owner');
    await w.space(gone, ALPHA);
    const [id] = await changed(gone, ALPHA, 1, { id: 'owner' });
    const owner = { bearer: await h.bearerFor('owner') };
    const read = await polled(gone, owner, { spaces: [ALPHA] });
    assert.deepEqual(read.body.items.map((item) => item.documentId), [id], 'the control: its follower reads it');
    await h.scratch.sql`UPDATE core.projects SET deleted_at = now() - make_interval(secs => ${DELETION_KEPT_MS / 1_000 + 1}) WHERE project_id = ${gone}`;
    h.clock.advance(FEED_HEAD_PAUSE_MS);
    const refused = await polled(gone, owner, { spaces: [ALPHA], cursor: read.body.cursor });
    assert.deepEqual([refused.status, refused.body.code], [404, 'project_not_found']);
    const steps: string[] = [];
    for (let step = await purgeProjectStep(h.scratch.db, Date.now(), 100); step !== null; step = await purgeProjectStep(h.scratch.db, Date.now(), 100)) steps.push(step.deleted);
    assert.ok(steps.includes('document_changes') && steps.at(-1) === 'projects', JSON.stringify(steps));
    const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.document_changes WHERE project_id = ${gone}`;
    assert.equal(n, 0, 'no change row of it left');
});

// The schema imports nothing out of its directory: the feed's words, the surface's, held to the change row's here.
test('the feed tells a change in the words the change row holds', () => {
    assert.deepEqual([...FEED_CHANGES], [...DOCUMENT_CHANGES]);
});
