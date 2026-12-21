// GET /v1/projects/{projectId}/spaces through the whole binding over a live Postgres: the Spaces a caller may read, each by its id, its
// name and its project's release of names -- for a member, an administrator, the owner and a key, over live Spaces, a deleted one and
// another project's -- and that set the very one the search's read gate admits for that caller, Space by Space, on the facts the search's
// own first statement reads (sealedRead.ts, readGate.ts). One statement, two round trips warm, for a session and for a key, whatever the
// project's Spaces.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { ReadableSpaceList } from '../../../../packages/surface/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { proveApiKey } from '../keys/apiKeys.ts';
import { readSearchFactsUnderApiKey, readSearchFactsUnderSession } from '../repositories/spaceReadFacts.ts';
import { apiKeyWorld, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { releaseNames } from '../repositories/testing/releaseSwitches.ts';
import { decideSpaces } from './readGate.ts';
import { rows, startHarness, type Harness } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
let app = '';
const WAITS = { timeout: 60_000 };
const [PRJ, OTHER, QUIET] = [projectIdOf('prj'), projectIdOf('other'), projectIdOf('quiet')];
const [ALPHA, BETA, GAMMA, GONE, DELTA, ABSENT] = ['alpha', 'beta', 'gamma', 'gone', 'delta', 'absent'].map(spaceIdOf);
/** Every id a list or a search might name: the project's live Spaces, its deleted one, another project's own and one of the same id, none. */
const NAMED = [ALPHA, BETA, GAMMA, GONE, DELTA, ABSENT] as const;

before(async () => {
    h = await startHarness({ relay: {} });
    const w = rows(h);
    await w.project(PRJ, 'owner');
    for (const space of [ALPHA, BETA, GAMMA, GONE]) await w.space(PRJ, space);
    await w.member(PRJ, ALPHA, 'member');
    await w.member(PRJ, GONE, 'member');
    await h.scratch.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${PRJ} AND cluster_id = ${GONE}`;
    await w.project(OTHER, 'stranger');
    await w.space(OTHER, ALPHA);
    await w.space(OTHER, DELTA);
    await w.member(OTHER, DELTA, 'member');
    await w.project(QUIET, 'owner', 'inactive');
    await w.space(QUIET, ALPHA);
    keys = apiKeyWorld(h.scratch);
    await keys.admin(PRJ, 'admin', 'owner');
    app = await keys.app(PRJ);
});
after(async () => { await h?.close(); });

/** A key of the project, held by its administrator, created a second before the harness's instant. */
function key(spec: Partial<Parameters<typeof keys.key>[0]> = {}): Promise<WrittenKey> {
    return keys.key({ projectId: PRJ, appId: app, heldBy: 'admin', spaceIds: [BETA, GONE, ALPHA], operations: ['search'], createdAt: new Date(h.clock.now() - 1_000), ...spec });
}

type Caller = { readonly bearer: string; readonly signer?: WrittenKey };

/** The list as a client reads it: its status, its body and its ids. */
async function listed(projectId: string, caller: Caller) {
    const reply = await h.request('GET', `/v1/projects/${projectId}/spaces`, {
        headers: { authorization: `Bearer ${caller.bearer}` }, ...(caller.signer === undefined ? {} : { proof: { key: caller.signer.client.privateJwk } }),
    });
    const ids = reply.status === 200 ? (reply.body as { data: Array<{ spaceId: string }> }).data.map((space) => space.spaceId) : null;
    return { status: reply.status, body: reply.body, ids };
}

/** What the search's gate admits the caller to, a Space named alone, on the facts the search's first statement reads now. */
async function searchAdmits(projectId: string, caller: Caller): Promise<string[]> {
    const db = h.database.forRequest(new AbortController().signal);
    const at = h.clock.now();
    if (caller.signer !== undefined) {
        const proof = proveApiKey(caller.bearer, caller.signer.client.thumbprint, at)!;
        const read = await readSearchFactsUnderApiKey(db, { projectId }, proof);
        assert.ok(read.key !== null, 'the key holds');
        const { key: k } = read;
        const caller_ = { kind: 'api_key', projectId: k.projectId, spaceIds: k.spaceIds, readSpaceIds: k.readSpaceIds, operations: k.operations } as const;
        return NAMED.filter((space) => decideSpaces({ facts: read.facts, candidates: read.carry.view, caller: caller_ }, [space]).admitted);
    }
    const read = await readSearchFactsUnderSession(db, { projectId }, { tokenHash: bearerSecretHash(caller.bearer), at, thumbprint: null });
    assert.ok(read.session !== null, 'the session holds');
    return NAMED.filter((space) => decideSpaces({ facts: read.facts, candidates: read.carry.view, caller: { kind: 'subject', subject: read.session.subject } }, [space]).admitted);
}

test('the list is the set the search admits, for a member, an administrator, the owner, a stranger and a key, over live, deleted and another project\'s Spaces', WAITS, async () => {
    const callers: ReadonlyArray<readonly [string, Caller, readonly string[]]> = [
        ['a member of alpha and of the deleted gone', { bearer: await h.bearerFor('member') }, [ALPHA]],
        ['an administrator', { bearer: await h.bearerFor('admin') }, [ALPHA, BETA, GAMMA]],
        ['the owner', { bearer: await h.bearerFor('owner') }, [ALPHA, BETA, GAMMA]],
        ['a stranger to the project', { bearer: await h.bearerFor('stranger') }, []],
        ['a key of beta, the deleted gone and alpha', await key().then((k) => ({ bearer: k.bearer, signer: k })), [ALPHA, BETA]],
        ['a key that may not search', await key({ operations: ['ingest'] }).then((k) => ({ bearer: k.bearer, signer: k })), []],
    ];
    for (const [who, caller, expected] of callers) {
        const list = await listed(PRJ, caller);
        assert.equal(list.status, 200, `${who}: ${JSON.stringify(list.body)}`);
        assert.ok(ReadableSpaceList.safeParse(list.body).success, `${who}: the declared ReadableSpaceList`);
        assert.deepEqual(list.ids, expected, who);
        assert.deepEqual(list.ids, await searchAdmits(PRJ, caller), `${who}: no more and no fewer than the search admits`);
        assert.ok((list.body as { data: Array<{ name: string }> }).data.every((space) => space.name === 'A Space'), `${who}: each by its name`);
    }
    // Another project: a member reads its own Space there and nothing of this one's of the same id; a key of this project reads none of it.
    const member = { bearer: await h.bearerFor('member') };
    assert.deepEqual((await listed(OTHER, member)).ids, [DELTA]);
    assert.deepEqual((await listed(OTHER, member)).ids, await searchAdmits(OTHER, member));
    const k = await key();
    assert.deepEqual((await listed(OTHER, { bearer: k.bearer, signer: k })).ids, []);
    // A project not active: none, as the search admits none; one absent: 404 project_not_found, as a search answers it.
    assert.deepEqual((await listed(QUIET, { bearer: await h.bearerFor('owner') })).ids, []);
    const absent = await listed(projectIdOf('absent'), { bearer: await h.bearerFor('owner') });
    assert.deepEqual([absent.status, (absent.body as { code?: string }).code], [404, 'project_not_found']);
});

test('the data plane\'s session alone, and a credential that does not hold is 401, as a search\'s', WAITS, async () => {
    const admin = await h.signIn('owner', { use: 'admin' });
    const refused = await listed(PRJ, { bearer: admin.bearer });
    assert.deepEqual([refused.status, (refused.body as { code?: string }).code], [403, 'data_session_required']);
    const gone = await key({ expiresAt: new Date(h.clock.now() - 500) });
    const unheld = await listed(PRJ, { bearer: gone.bearer, signer: gone });
    assert.deepEqual([unheld.status, (unheld.body as { code?: string }).code], [401, 'unauthorized']);
});

// @lesson -- red with the list's read of a key comparing no thumbprint (spaceReadFacts.ts, readSpacesUnderApiKey): a stolen bearer, under
// its thief's own proof, would list the key's Spaces. The stolen bearer's mark comes before the key's state, as at every reader of a key.
test('a key\'s bearer under another client\'s key\'s proof is 401, its reason client_proof_invalid, live or ended; under its own, the list, and ended, no_live_key', WAITS, async () => {
    const live = await key();
    const ended = await key({ expiresAt: new Date(h.clock.now() - 500) });
    const thief = await key();
    const reason = () => (h.answered.at(-1)?.outcome as { readonly reason?: string } | undefined)?.reason;
    for (const [who, victim] of [['live', live], ['ended', ended]] as const) {
        const stolen = await listed(PRJ, { bearer: victim.bearer, signer: thief });
        assert.deepEqual([stolen.status, (stolen.body as { code?: string }).code, reason()], [401, 'unauthorized', 'client_proof_invalid'], who);
    }
    assert.deepEqual((await listed(PRJ, { bearer: live.bearer, signer: live })).ids, [ALPHA, BETA], 'the control: its own proof');
    const own = await listed(PRJ, { bearer: ended.bearer, signer: ended });
    assert.deepEqual([own.status, reason()], [401, 'no_live_key'], 'ended, under its own proof');
});

// @lesson -- red with the list silent on the release, or saying it of the exit switches, or read for a session or a key alone
// (spacesRoute.ts, readableAnswer; repositories/spaceReadFacts.ts, the list's statements): an asker learns which marked name may pass
// only after it asked, from marksUnused.
test('@lesson beside each Space, its project\'s release of each name\'s family, as the key\'s view says it: forbidden by default, on_request once its switch is set, whatever the exit switches say; under a session and a key alike, another project\'s its own; one statement all the same', WAITS, async () => {
    const owner = { bearer: await h.bearerFor('owner') };
    const member = { bearer: await h.bearerFor('member') };
    const k = await key();
    const releases = async (projectId: string, caller: Caller) => {
        h.log.clear();
        const list = await listed(projectId, caller);
        assert.equal(list.status, 200, JSON.stringify(list.body));
        assert.ok(ReadableSpaceList.safeParse(list.body).success, 'the declared ReadableSpaceList');
        assert.equal(h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length, 1, 'one statement');
        return (list.body as { data: Array<{ release?: unknown }> }).data.map((space) => space.release);
    };
    const as = (released: readonly string[]) => Object.fromEntries(['PERSON', 'ORGANIZATION', 'LOCATION'].map((family) => [family, released.includes(family) ? 'on_request' : 'forbidden']));
    assert.deepEqual(await releases(PRJ, owner), [as([]), as([]), as([])], 'none released, the default');
    try {
        await releaseNames(h.scratch, PRJ, ['ORGANIZATION']);
        await h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PRJ}, 'PERSON', 'forbidden'), (${PRJ}, 'ORGANIZATION', 'forbidden')
            ON CONFLICT (project_id, family) DO UPDATE SET clear_policy = 'forbidden'`;
        const organization = as(['ORGANIZATION']);
        assert.deepEqual(await releases(PRJ, owner), [organization, organization, organization], 'a session: the release as set, two exits switched off');
        assert.deepEqual(await releases(PRJ, { bearer: k.bearer, signer: k }), [organization, organization], 'a key');
        const view = await h.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${k.bearer}` }, proof: { key: k.client.privateJwk } });
        assert.deepEqual((view.body as { release?: unknown }).release, organization, 'as the key\'s view says it');
        assert.deepEqual(await releases(OTHER, member), [as([])], 'another project\'s, its own');
        await releaseNames(h.scratch, PRJ);
        assert.deepEqual(await releases(PRJ, member), [as(['PERSON', 'ORGANIZATION', 'LOCATION'])], 'a member, every name\'s family released');
    } finally {
        await h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = ${PRJ}`;
    }
});

test('one statement, two round trips warm, for a session and for a key, whether the project holds four Spaces or forty', WAITS, async (t: TestContext) => {
    const relay = h.relay!;
    const measure = async (projectId: string, caller: Caller) => {
        await listed(projectId, caller);
        const before = relay.counts().roundTrips;
        h.log.clear();
        const list = await listed(projectId, caller);
        return { roundTrips: relay.counts().roundTrips - before, statements: h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length, listed: list.ids?.length };
    };
    const wide = projectIdOf('wide');
    await rows(h).project(wide, 'owner');
    for (let i = 0; i < 40; i++) await rows(h).space(wide, spaceIdOf(`s${String(i).padStart(2, '0')}`));
    const owner = { bearer: await h.bearerFor('owner') };
    const k = await key();
    const counted = { session: await measure(PRJ, owner), wide: await measure(wide, owner), key: await measure(PRJ, { bearer: k.bearer, signer: k }) };
    t.diagnostic(JSON.stringify(counted));
    assert.deepEqual(counted, {
        session: { roundTrips: 2, statements: 1, listed: 3 }, wide: { roundTrips: 2, statements: 1, listed: 40 }, key: { roundTrips: 2, statements: 1, listed: 2 },
    });
});
