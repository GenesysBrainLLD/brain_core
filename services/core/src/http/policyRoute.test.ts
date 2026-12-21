// The routes of a project's policy (policyRoute.ts), its switches, through the real boundary on the composition's public listener
// (testing/harness.ts), with the harness's request proofs and refusals' check, on Postgres:
//   - the read, by whoever administers the project with either session: every family on request and every name's release forbidden until set;
//   - a change by the administrator's session: the levels it names set, each level changed one audit line, the same change asked again
//     writing nothing, two changes at once each writing its own, one whose row another made first run again, one racing its project's
//     deletion or its mark answered 404, a mark waiting for a change that holds the project; a release a name's family's alone;
//   - the caller's refusals in their order, each writing nothing -- an API key's bearer and no bearer before any statement and any body, the data
//     plane's session by the change's statement, a member, an outsider, no project, a body off its schema --; another key's proof;
//   - what each costs: one statement and two round trips, the read, a change and a change refused; a change's caller decided once, its
//     plan's sessions and grants the read's. Every value is invented.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaitsReach } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { generateClientKey } from '../../../../packages/client/src/index.ts';
import { EXIT_FAMILIES, RELEASE_FAMILIES } from '../../../../packages/masker-wire/src/index.ts';
import { projectIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { changePolicy } from '../repositories/policy.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { heldAt } from '../repositories/testing/held.ts';
import { lockWaits } from '../repositories/testing/stageWorld.ts';
import { countStructure, twice } from './bodyStructure.ts';
import { POLICY_BODY_LIMIT_BYTES, POLICY_BODY_STRUCTURE } from './policyRoute.ts';
import { refusal, rows, startHarness, type Harness, type ProofChoice, type Reply } from './testing/harness.ts';

let h: Harness;
const PRJ = projectIdOf('policy');
const OWNER = 'owner-policy';
const ADMIN = 'admin-policy';
const MEMBER = 'member-policy';
const OUTSIDER = 'outsider-policy';

before(async () => {
    h = await startHarness({ relay: {} });
    const world = rows(h);
    await world.project(PRJ, OWNER);
    await world.space(PRJ, 's1');
    await world.member(PRJ, 's1', MEMBER);
    await world.user(OUTSIDER);
    await apiKeyWorld(h.scratch).admin(PRJ, ADMIN, OWNER);
});
after(async () => { await h?.close(); });

const headers = (bearer: string) => ({ authorization: `Bearer ${bearer}` });

/** Every family's exit, the families `forbidden` names forbidden. */
const policyOf = (...forbidden: string[]) => Object.fromEntries(EXIT_FAMILIES.map((family) => [family, forbidden.includes(family) ? 'forbidden' : 'on_request']));

/** Each name's release, the names `released` names on request. */
const releaseOf = (...released: string[]) => Object.fromEntries(RELEASE_FAMILIES.map((family) => [family, released.includes(family) ? 'on_request' : 'forbidden']));

const get = (bearer: string, project = PRJ) => h.request('GET', `/v1/projects/${project}/policy`, { headers: headers(bearer) });

/** A change asked of `project` with the session `bearer`, its request proven by the session's key unless `proof` says otherwise. */
const put = (bearer: string, body: unknown, options: { readonly project?: string; readonly proof?: ProofChoice } = {}) =>
    h.request('PUT', `/v1/projects/${options.project ?? PRJ}/policy`, { headers: headers(bearer), body, ...(options.proof === undefined ? {} : { proof: options.proof }) });

/** The database's clock, which stamps a change's line as it is written. */
const databaseNow = async () => (await h.scratch.sql<Array<{ now: Date }>>`SELECT pg_catalog.clock_timestamp() AS now`)[0]!.now.getTime();

/** The project's switches as their rows hold them, exits and releases, and its audit lines of a change of a switch, by family. */
async function held(project = PRJ): Promise<{ readonly rows: Record<string, string>; readonly releases: Record<string, string>; readonly lines: readonly string[] }> {
    const switches = await h.scratch.sql<Array<{ family: string; clear_policy: string; release_policy: string }>>`SELECT family, clear_policy, release_policy
        FROM core.exit_switches WHERE project_id = ${project} ORDER BY family`;
    const lines = await h.scratch.sql<Array<{ target_doc_path: string }>>`SELECT target_doc_path FROM core.audit_logs
        WHERE project_id = ${project} AND action IN ('exit_switch_changed', 'release_switch_changed') ORDER BY occurred_at, target_doc_path`;
    return { rows: Object.fromEntries(switches.map((row) => [row.family, row.clear_policy])), releases: Object.fromEntries(switches.map((row) => [row.family, row.release_policy])),
        lines: lines.map((line) => line.target_doc_path) };
}

/** The project's lines of a change of a switch, oldest first: who, what, its states, and whether it lives as long as the project. */
const register = async (project: string) => [...await h.scratch.sql<Array<{ who: string; action: string; what: string; before: string; after: string; kept: boolean }>>`SELECT
        actor_kind || ' ' || actor_id AS who, action, target_doc_path AS what, before_state AS before, after_state AS after, expires_at = 'infinity'::pg_catalog.timestamptz AS kept
    FROM core.audit_logs WHERE project_id = ${project} AND target_collection = 'exit_switches' ORDER BY occurred_at, target_doc_path`];

/** A request's statements, as the server logged them, and its round trips on the relay, its connection warm. */
async function counted(t: TestContext, what: string, send: () => Promise<Reply>): Promise<{ readonly reply: Reply; readonly cost: string }> {
    h.log.clear();
    const before = h.relay!.counts().roundTrips;
    const reply = await send();
    const roundTrips = h.relay!.counts().roundTrips - before;
    const statements = h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
    t.diagnostic(`${what}: ${statements.length} statements, ${roundTrips} round trips`);
    return { reply, cost: `${statements.length} and ${roundTrips}` };
}

test('a change\'s budget is twice its largest valid body\'s: every family and its level, every name and its release, within its bytes', () => {
    const largest = Buffer.from(JSON.stringify({ families: policyOf(...EXIT_FAMILIES), release: releaseOf(...RELEASE_FAMILIES) }));
    assert.deepEqual(countStructure(largest).count, { depth: 2, values: 17, keys: 16 });
    assert.deepEqual(POLICY_BODY_STRUCTURE, twice({ depth: 2, values: 17, keys: 16 }));
    assert.ok(largest.length < POLICY_BODY_LIMIT_BYTES, `${largest.length} bytes`);
});

// @lesson -- red with the policy read without its release (repositories/policy.ts, switchesOf): the answer no name's release.
test('@lesson the read: whoever administers the project, with either session, is answered every family on request and every name\'s release forbidden until one is set', async () => {
    for (const use of ['admin', 'data'] as const) {
        for (const subject of [OWNER, ADMIN]) {
            const reply = await get((await h.signIn(subject, { use })).bearer);
            assert.deepEqual([reply.status, reply.body], [200, { projectId: PRJ, families: policyOf(), release: releaseOf() }], `${subject}, the ${use} session`);
        }
    }
});

test('a change: the families it names set, one row and one audit line each, the others kept; asked again it writes nothing; set back, a line more', async () => {
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const before = await held();
    const setFrom = await databaseNow();
    const set = await put(owner.bearer, { families: { EMAIL: 'forbidden', PHONE: 'forbidden', PERSON: 'on_request' } });
    const setTo = await databaseNow();
    assert.deepEqual([set.status, set.body], [200, { projectId: PRJ, families: policyOf('EMAIL', 'PHONE'), release: releaseOf() }]);
    assert.deepEqual(await held(), {
        rows: { ...before.rows, EMAIL: 'forbidden', PHONE: 'forbidden', PERSON: 'on_request' }, releases: { ...before.releases, EMAIL: 'forbidden', PHONE: 'forbidden', PERSON: 'forbidden' },
        lines: [...before.lines, 'exit_switches:EMAIL', 'exit_switches:PHONE'],
    }, 'a family asked as it is, on request with no row, writes its row at the defaults and no line');
    const read = await get((await h.signIn(ADMIN)).bearer);
    assert.deepEqual(read.body, { projectId: PRJ, families: policyOf('EMAIL', 'PHONE'), release: releaseOf() }, 'the read finds them');
    const again = await put(owner.bearer, { families: { EMAIL: 'forbidden' } });
    assert.deepEqual([again.status, again.body], [200, { projectId: PRJ, families: policyOf('EMAIL', 'PHONE'), release: releaseOf() }]);
    assert.equal(h.answered.at(-1)?.outcome?.rows, 0, 'asked again, no row written');
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const backFrom = await databaseNow();
    const back = await put(admin.bearer, { families: { EMAIL: 'on_request', PHONE: 'on_request' } });
    const backTo = await databaseNow();
    assert.deepEqual([back.status, back.body], [200, { projectId: PRJ, families: policyOf(), release: releaseOf() }]);
    const after = await held();
    assert.deepEqual(after.rows, { ...before.rows, EMAIL: 'on_request', PHONE: 'on_request', PERSON: 'on_request' }, 'set back, the rows kept on request');
    assert.equal(after.lines.length, before.lines.length + 4);
    const register = await h.scratch.sql<Array<{ who: string; what: string; before: string; after: string; at: Date; kept: boolean }>>`SELECT
            actor_kind || ' ' || actor_id AS who, target_doc_path AS what, before_state AS before, after_state AS after, occurred_at AS at,
            expires_at = 'infinity'::pg_catalog.timestamptz AS kept
        FROM core.audit_logs WHERE project_id = ${PRJ} AND action = 'exit_switch_changed' ORDER BY occurred_at, target_doc_path`;
    const when = (at: Date) => (at.getTime() >= setFrom && at.getTime() <= setTo ? 'the change' : at.getTime() >= backFrom && at.getTime() <= backTo ? 'set back' : 'elsewhen');
    assert.deepEqual(register.slice(-4).map(({ at, ...line }) => ({ ...line, at: when(at) })), [
        { who: `subject ${OWNER}`, what: 'exit_switches:EMAIL', before: 'on_request', after: 'forbidden', at: 'the change', kept: true },
        { who: `subject ${OWNER}`, what: 'exit_switches:PHONE', before: 'on_request', after: 'forbidden', at: 'the change', kept: true },
        { who: `subject ${ADMIN}`, what: 'exit_switches:EMAIL', before: 'forbidden', after: 'on_request', at: 'set back', kept: true },
        { who: `subject ${ADMIN}`, what: 'exit_switches:PHONE', before: 'forbidden', after: 'on_request', at: 'set back', kept: true },
    ], 'who, when -- the database\'s clock as each line is written, within its request --, before and after, each kept as long as the project');
});

// @lesson -- red with a release's level written without its line (repositories/policy.ts, `lines`), or with its state before taken as the
// level other than the one it holds where the row it locked held it (`updated`): its exit and its release named together, each a line. And
// red with the families a change required (packages/surface/src/schemas/keys.ts, PolicyUpdate): a release alone refused, 400.
test('@lesson a release: each name\'s set alone or beside its exit by the one statement, a line for each level that changes -- release_switch_changed on release_switches:<FAMILY>, before and after, kept as long as the project --, none for one that does not; asked again, nothing; the read finds it', async (t) => {
    const project = projectIdOf('releases');
    await rows(h).project(project, OWNER);
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const answer = (forbidden: readonly string[], released: readonly string[]) => ({ projectId: project, families: policyOf(...forbidden), release: releaseOf(...released) });
    const { reply: set, cost } = await counted(t, 'every name released', () => put(owner.bearer, { release: { PERSON: 'on_request', ORGANIZATION: 'on_request', LOCATION: 'on_request' } }, { project }));
    assert.deepEqual([set.status, set.body, cost], [200, answer([], RELEASE_FAMILIES), '1 and 2']);
    assert.deepEqual(await held(project), {
        rows: { LOCATION: 'on_request', ORGANIZATION: 'on_request', PERSON: 'on_request' }, releases: { LOCATION: 'on_request', ORGANIZATION: 'on_request', PERSON: 'on_request' },
        lines: ['release_switches:LOCATION', 'release_switches:ORGANIZATION', 'release_switches:PERSON'],
    }, 'each name\'s row, its exit at its default, and its release\'s line');
    const exitAlone = await put(owner.bearer, { families: { PERSON: 'forbidden' }, release: { PERSON: 'on_request' } }, { project });
    assert.deepEqual([exitAlone.status, exitAlone.body], [200, answer(['PERSON'], RELEASE_FAMILIES)], 'its exit changed, its release named as it is');
    const both = await put(owner.bearer, { families: { PERSON: 'on_request' }, release: { PERSON: 'forbidden' } }, { project });
    assert.deepEqual([both.status, both.body], [200, answer([], ['ORGANIZATION', 'LOCATION'])], 'both changed');
    const again = await put(owner.bearer, { families: { PERSON: 'on_request' }, release: { PERSON: 'forbidden', ORGANIZATION: 'on_request' } }, { project });
    assert.deepEqual([again.status, again.body, h.answered.at(-1)?.outcome?.rows], [200, answer([], ['ORGANIZATION', 'LOCATION']), 0], 'asked again, nothing written');
    const read = await get((await h.signIn(OWNER)).bearer, project);
    assert.deepEqual(read.body, answer([], ['ORGANIZATION', 'LOCATION']), 'the read finds them, with the data plane\'s session');
    const back = await put(owner.bearer, { release: { ORGANIZATION: 'forbidden', LOCATION: 'forbidden' } }, { project });
    assert.deepEqual([back.status, back.body], [200, answer([], [])]);
    const line = (action: string, what: string, before: string, after: string) => ({ who: `subject ${OWNER}`, action, what, before, after, kept: true });
    assert.deepEqual(await register(project), [
        line('release_switch_changed', 'release_switches:LOCATION', 'forbidden', 'on_request'),
        line('release_switch_changed', 'release_switches:ORGANIZATION', 'forbidden', 'on_request'),
        line('release_switch_changed', 'release_switches:PERSON', 'forbidden', 'on_request'),
        line('exit_switch_changed', 'exit_switches:PERSON', 'on_request', 'forbidden'),
        line('exit_switch_changed', 'exit_switches:PERSON', 'forbidden', 'on_request'),
        line('release_switch_changed', 'release_switches:PERSON', 'on_request', 'forbidden'),
        line('release_switch_changed', 'release_switches:LOCATION', 'on_request', 'forbidden'),
        line('release_switch_changed', 'release_switches:ORGANIZATION', 'on_request', 'forbidden'),
    ], 'who, the act, before and after, in the order written, each kept as long as the project');
});

// @lesson -- red with an app's removal held to a year's end (identity-access.ts, audit_logs_life_chk): its line, which keeps the level
// its removal widened its host's from, would end where the approvals it widens live as long as the project. And red with a release's
// change none of the policy's acts (identity-access.ts, POLICY_AUDIT_ACTIONS): its line refused, or kept a year.
test('@lesson the register\'s lines are held by the schema: a change of the policy, an exit\'s or a release\'s, keeps two states of its levels, two apart; an app\'s removal keeps its state before alone; both never expire, and no other act keeps a state, nor lives for ever', async () => {
    const line = { project_id: PRJ, actor_kind: 'subject', actor_id: OWNER, action: 'exit_switch_changed', target_collection: 'exit_switches',
        target_doc_path: 'exit_switches:PERSON', before_state: 'on_request', after_state: 'forbidden', expires_at: 'infinity' };
    const RELEASED = { action: 'release_switch_changed', target_doc_path: 'release_switches:PERSON', before_state: 'forbidden', after_state: 'on_request' };
    /** The constraint that refuses the line with `over`, or 'admitted', its insert undone either way. */
    const refused = async (over: Record<string, unknown>): Promise<string> => {
        const undone = new Error('undone');
        try {
            await h.scratch.sql.begin(async (tx) => {
                const r = { ...line, ...over } as Record<string, string | null>;
                await tx`INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path, before_state, after_state, expires_at)
                    VALUES (${r.project_id!}, ${r.actor_kind!}, ${r.actor_id!}, ${r.action!}, ${r.target_collection!}, ${r.target_doc_path!}, ${r.before_state ?? null},
                        ${r.after_state ?? null}, ${r.expires_at!}::pg_catalog.text::pg_catalog.timestamptz)`;
                throw undone;
            });
        } catch (error) {
            if (error === undone) return 'admitted';
            const constraint = (error as { constraint_name?: string }).constraint_name;
            if (constraint === undefined) throw error;
            return constraint;
        }
        return 'never';
    };
    for (const [over, constraint] of [
        [{ expires_at: '2030-01-01T00:00:00Z' }, 'audit_logs_life_chk'],
        [{ action: 'project_updated', before_state: null, after_state: null }, 'audit_logs_life_chk'],
        [{ before_state: null, after_state: null }, 'audit_logs_change_chk'],
        [{ after_state: null }, 'audit_logs_change_chk'],
        [{ after_state: 'on_request' }, 'audit_logs_change_chk'],
        [{ before_state: 'masked' }, 'audit_logs_states_chk'],
        [{ action: 'project_updated', expires_at: '2030-01-01T00:00:00Z' }, 'audit_logs_change_chk'],
        [{ action: 'project_updated', before_state: 'forbidden', after_state: null, expires_at: '2030-01-01T00:00:00Z' }, 'audit_logs_change_chk'],
        [{ action: 'app_deleted', before_state: null, after_state: null }, 'audit_logs_change_chk'],
        [{ action: 'app_deleted', before_state: 'forbidden unverified', after_state: 'forbidden' }, 'audit_logs_change_chk'],
        [{ action: 'app_deleted', before_state: 'unverified', after_state: null }, 'audit_logs_states_chk'],
        [{ action: 'app_deleted', before_state: 'forbidden unverified', after_state: null, expires_at: '2030-01-01T00:00:00Z' }, 'audit_logs_life_chk'],
        [{ ...RELEASED, expires_at: '2030-01-01T00:00:00Z' }, 'audit_logs_life_chk'],
        [{ ...RELEASED, before_state: 'approved' }, 'audit_logs_states_chk'],
        [{ ...RELEASED, after_state: null }, 'audit_logs_change_chk'],
        [{ ...RELEASED, after_state: 'forbidden' }, 'audit_logs_change_chk'],
    ] as const) {
        assert.equal(await refused(over), constraint, JSON.stringify(over));
    }
    assert.equal(await refused({}), 'admitted', 'the control');
    assert.equal(await refused(RELEASED), 'admitted', 'a release\'s change');
    assert.equal(await refused({ action: 'project_updated', before_state: null, after_state: null, expires_at: '2030-01-01T00:00:00Z' }), 'admitted', 'another act, an end of its writer\'s');
    for (const state of ['on_request', 'forbidden', 'on_request approved', 'forbidden unverified']) {
        assert.equal(await refused({ action: 'app_deleted', before_state: state, after_state: null }), 'admitted', `an app's removal: ${state}`);
    }
});

test('an act that is neither a change of the policy nor an app\'s removal lives a year by its column\'s default: a line written with no instant and no end ends 365 days after its act', async () => {
    const [line] = await h.scratch.sql<Array<{ year: boolean }>>`INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
        VALUES (${PRJ}, 'subject', ${OWNER}, 'project_updated', 'projects', ${`projects:${PRJ}`}) RETURNING expires_at = occurred_at + interval '365 days' AS year`;
    assert.equal(line?.year, true);
});

test('the caller\'s refusals, in their order, each writing nothing: an API key\'s bearer and no bearer before any statement, the data plane\'s session, a member, an outsider, no project; a body off its schema; a change naming nothing, answered the policy as it stands, nothing written', async (t) => {
    const before = await held();
    const change = { families: { DOB: 'forbidden' } };
    const ask = async (bearer: string, project?: string) => {
        const reply = await put(bearer, change, project === undefined ? {} : { project });
        return [reply.status, reply.body];
    };
    h.log.clear();
    const keyed = await h.request('PUT', `/v1/projects/${PRJ}/policy`, { headers: headers(`gbk_${'k'.repeat(43)}`), body: change, proof: false });
    assert.deepEqual([keyed.status, keyed.body, h.answered.at(-1)?.outcome?.reason], [401, refusal('unauthorized'), 'malformed_bearer'], 'an API key');
    const keyedRead = await h.request('GET', `/v1/projects/${PRJ}/policy`, { headers: headers(`gbk_${'k'.repeat(43)}`), proof: false });
    assert.deepEqual([keyedRead.status, keyedRead.body], [401, refusal('unauthorized')], 'an API key, the read');
    // Refused before its body is read: a key's bearer with a body past the change's limit is the same 401, never 413 body_too_large.
    const bulky = { families: { DOB: 'x'.repeat(POLICY_BODY_LIMIT_BYTES) } };
    const keyedBulky = await h.request('PUT', `/v1/projects/${PRJ}/policy`, { headers: headers(`gbk_${'k'.repeat(43)}`), body: bulky, proof: false });
    assert.deepEqual([keyedBulky.status, keyedBulky.body], [401, refusal('unauthorized')], 'an API key, its body never read');
    const anonymous = await h.request('PUT', `/v1/projects/${PRJ}/policy`, { body: change, proof: false });
    assert.equal(anonymous.status, 401, 'no bearer');
    assert.deepEqual(h.log.statements(), [], 'no statement before them');
    assert.deepEqual(await ask((await h.signIn(OWNER)).bearer), [403, refusal('admin_session_required')], 'the data plane\'s session');
    assert.deepEqual(await ask((await h.signIn(MEMBER, { use: 'admin' })).bearer), [403, refusal('operation_not_permitted')], 'a member');
    const memberRead = await get((await h.signIn(MEMBER)).bearer);
    assert.deepEqual([memberRead.status, memberRead.body], [403, refusal('operation_not_permitted')], 'a member\'s read');
    const outsider = await h.signIn(OUTSIDER, { use: 'admin' });
    assert.deepEqual(await ask(outsider.bearer), [403, refusal('not_a_member')], 'an outsider');
    assert.deepEqual([(await get(outsider.bearer)).status], [403], 'an outsider\'s read');
    const owner = await h.signIn(OWNER, { use: 'admin' });
    assert.deepEqual(await ask(owner.bearer, projectIdOf('never')), [404, refusal('project_not_found')], 'no project');
    for (const body of [{ families: { NAME: 'forbidden' } }, { families: { DOB: 'masked' } }, { families: { DOB: null } }, { families: { DOB: 'forbidden' }, more: true }, { families: [] }]) {
        const reply = await put(owner.bearer, body);
        assert.deepEqual([reply.status, (reply.body as { code?: unknown }).code], [400, 'invalid_request'], JSON.stringify(body));
    }
    assert.deepEqual(await held(), before, 'nothing written');
    // A change naming nothing, neither a family nor a release: the policy as it stands, by the change's one statement, nothing written.
    const standing = (await get((await h.signIn(OWNER)).bearer)).body;
    const { reply: empty, cost } = await counted(t, 'a change naming nothing', () => put(owner.bearer, {}));
    assert.deepEqual([empty.status, empty.body, cost, h.answered.at(-1)?.outcome], [200, standing, '1 and 2', { rows: 0 }], 'a change naming nothing');
    assert.deepEqual(await held(), before, 'nothing written');
    // The control: the administrator's session writes, and sets it back.
    assert.deepEqual((await put(owner.bearer, change)).body, { projectId: PRJ, families: policyOf('DOB'), release: releaseOf() });
    assert.equal((await put(owner.bearer, { families: { DOB: 'on_request' } })).status, 200);
});

// @lesson -- red with a release taken for any family (packages/surface, PolicyUpdate; schema/policy.ts, exit_switches_release_family_chk):
// another family released by a change, or by a row written beside the route; and with none taken at all, the name's control refused.
test('@lesson a release is a name\'s family\'s alone: another family named under release refused before any statement, 400 invalid_request, nothing written; a row of another family released refused by the schema; a name\'s the control, both ways', async () => {
    const project = projectIdOf('policy-names');
    await rows(h).project(project, OWNER);
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const before = await held(project);
    for (const release of [{ EMAIL: 'on_request' }, { CARD: 'forbidden' }, { AMOUNT: 'on_request', PERSON: 'on_request' }, { PERSON: 'masked' }, { PERSON: null }, ['PERSON'], 'PERSON']) {
        h.log.clear();
        const reply = await put(owner.bearer, { release }, { project });
        assert.deepEqual([reply.status, (reply.body as { code?: unknown }).code, h.log.statements()], [400, 'invalid_request', []], JSON.stringify(release));
    }
    assert.deepEqual(await held(project), before, 'nothing written');
    /** The constraint that refuses a row of the project's switches, or 'admitted', its insert undone either way. */
    const refused = async (family: string, release: string): Promise<string> => {
        const undone = new Error('undone');
        try {
            await h.scratch.sql.begin(async (tx) => {
                await tx`INSERT INTO core.exit_switches (project_id, family, clear_policy, release_policy) VALUES (${project}, ${family}, 'on_request', ${release})`;
                throw undone;
            });
        } catch (error) {
            if (error === undone) return 'admitted';
            const constraint = (error as { constraint_name?: string }).constraint_name;
            if (constraint === undefined) throw error;
            return constraint;
        }
        return 'never';
    };
    assert.deepEqual([await refused('EMAIL', 'on_request'), await refused('CARD', 'on_request'), await refused('PERSON', 'masked')],
        ['exit_switches_release_family_chk', 'exit_switches_release_family_chk', 'exit_switches_release_policy_chk']);
    assert.deepEqual([await refused('EMAIL', 'forbidden'), await refused('LOCATION', 'on_request')], ['admitted', 'admitted'], 'another family not released, a name released');
    const control = await put(owner.bearer, { release: { LOCATION: 'on_request' } }, { project });
    assert.deepEqual([control.status, (control.body as { release?: unknown }).release], [200, releaseOf('LOCATION')]);
    assert.equal((await put(owner.bearer, { release: { LOCATION: 'forbidden' } }, { project })).status, 200);
});

test('two changes at once, each waiting on the project behind a transaction of the suite\'s: each writes its own and is answered the levels it asked, the loser of a conflict as the winner; the same change twice writes one row and one line, each way; opposite ones, read in their order, end at the row', { timeout: 60_000 }, async (t) => {
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const before = await held();
    type Change = Readonly<Record<string, string>>;
    /** The owner's change and the administrator's, both held behind the suite's lock on the project, then let go together. */
    const atOnce = async (what: string, first: Change, second: Change) => {
        let release!: () => void;
        const released = new Promise<void>((resolve) => { release = resolve; });
        let taken!: () => void;
        const holding = new Promise<void>((resolve) => { taken = resolve; });
        const holder = h.scratch.sql.begin(async (tx) => {
            await tx`SELECT 1 FROM core.projects WHERE project_id = ${PRJ} FOR UPDATE`;
            taken();
            await released;
        });
        await holding;
        const replies = Promise.all([put(owner.bearer, { families: first }), put(admin.bearer, { families: second })]);
        await heldWaitsReach(t, h.scratch.sql, h.scratch.name, 2, 'the changes', replies);
        release();
        await holder;
        const answered = await replies;
        assert.deepEqual(answered.map((reply) => reply.status), [200, 200], what);
        for (const [reply, asked] of [[answered[0]!, first], [answered[1]!, second]] as const) {
            const { families } = reply.body as { families: Record<string, string> };
            for (const [family, level] of Object.entries(asked)) assert.equal(families[family], level, `${what}: ${family} answered as asked, as its row holds it`);
        }
    };
    const cases: ReadonlyArray<readonly [string, Change, Change, readonly string[]]> = [
        ['two families', { ADDRESS: 'forbidden' }, { AMOUNT: 'forbidden' }, ['exit_switches:ADDRESS', 'exit_switches:AMOUNT']],
        ['one family twice', { CARD: 'forbidden' }, { CARD: 'forbidden' }, ['exit_switches:CARD']],
        ['one family back twice', { CARD: 'on_request' }, { CARD: 'on_request' }, ['exit_switches:CARD']],
    ];
    for (const [what, first, second, lines] of cases) {
        const lineCount = (await held()).lines.length;
        await atOnce(what, first, second);
        assert.deepEqual((await held()).lines.slice(lineCount).sort(), [...lines], `${what}: its lines`);
    }
    // Opposite ones: whichever took the row first, the family's lines read in their order -- the database's clock as each was written,
    // the second written once the first committed -- run from its state before to the state its row holds.
    const lineCount = (await held()).lines.length;
    await atOnce('one family both ways', { CARD: 'forbidden' }, { CARD: 'on_request' });
    const after = await held();
    const register = await h.scratch.sql<Array<{ before: string; after: string }>>`SELECT before_state AS before, after_state AS after FROM core.audit_logs
        WHERE project_id = ${PRJ} AND target_doc_path = 'exit_switches:CARD' ORDER BY occurred_at`;
    const fresh = register.slice(register.length - (after.lines.length - lineCount));
    assert.ok(fresh.length >= 1 && fresh.length <= 2, `one line or two: ${JSON.stringify(fresh)}`);
    assert.equal(fresh[0]!.before, 'on_request', 'from the state before');
    for (let at = 1; at < fresh.length; at += 1) assert.equal(fresh[at]!.before, fresh[at - 1]!.after, 'each line from the one before');
    assert.equal(fresh.at(-1)!.after, after.rows.CARD, 'the last line\'s state, the row\'s');
    assert.deepEqual({ ...after.rows, CARD: undefined }, { ...before.rows, ADDRESS: 'forbidden', AMOUNT: 'forbidden', CARD: undefined });
    // Crossing ones, each of two families the other's opposite and neither with a row: whichever took its rows first, the switches end as
    // one of the two asked, never half of each.
    const owners = { LOCATION: 'forbidden', ORGANIZATION: 'on_request' };
    const admins = { LOCATION: 'on_request', ORGANIZATION: 'forbidden' };
    await atOnce('crossing families', owners, admins);
    const { rows } = await held();
    const ended = { LOCATION: rows.LOCATION, ORGANIZATION: rows.ORGANIZATION };
    assert.ok(JSON.stringify(ended) === JSON.stringify(owners) || JSON.stringify(ended) === JSON.stringify(admins), `whole, one of the two: ${JSON.stringify(ended)}`);
    assert.equal((await put(owner.bearer, { families: { ADDRESS: 'on_request', AMOUNT: 'on_request', CARD: 'on_request', LOCATION: 'on_request', ORGANIZATION: 'on_request' } })).status, 200);
});

// @lesson -- red with a change's line stamped before it is written, at its statement's or its transaction's start: a change that waits on
// the row behind another's open transaction, which changes the row again before it commits, would sort between that transaction's lines.
test('a change\'s line is stamped on the database\'s clock as it is written: a change waiting on the row behind a transaction that changes it twice reads after both, its line from the state they left', { timeout: 60_000 }, async (t) => {
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const proof = { tokenHash: bearerSecretHash(owner.bearer), at: h.clock.now(), thumbprint: null };
    const lineCount = (await held()).lines.length;
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let first!: () => void;
    const changedOnce = new Promise<void>((resolve) => { first = resolve; });
    const holder = h.database.db.transaction(async (tx) => {
        assert.deepEqual((await changePolicy(tx, proof, PRJ, { families: { IDENTIFIER: 'forbidden' } })).changed, ['IDENTIFIER']);
        first();
        await released;
        assert.deepEqual((await changePolicy(tx, proof, PRJ, { families: { IDENTIFIER: 'on_request' } })).changed, ['IDENTIFIER']);
    });
    await changedOnce;
    const waiting = put(admin.bearer, { families: { IDENTIFIER: 'forbidden' } });
    await heldWaitsReach(t, h.scratch.sql, h.scratch.name, 1, 'the change', waiting);
    await new Promise((resolve) => setTimeout(resolve, 5));
    release();
    await holder;
    assert.equal((await waiting).status, 200);
    const lines = await h.scratch.sql<Array<{ before: string; after: string; at: string }>>`SELECT before_state AS before, after_state AS after,
            (extract(epoch FROM occurred_at) * 1000000)::pg_catalog.int8::pg_catalog.text AS at
        FROM core.audit_logs WHERE project_id = ${PRJ} AND target_doc_path = 'exit_switches:IDENTIFIER' ORDER BY occurred_at`;
    assert.equal((await held()).lines.length, lineCount + 3);
    const last = lines.slice(-3);
    assert.deepEqual(last.map((line) => [line.before, line.after]), [['on_request', 'forbidden'], ['forbidden', 'on_request'], ['on_request', 'forbidden']],
        'in their order, each from the state the one before left');
    const micros = last.map((line) => BigInt(line.at));
    assert.ok(micros[0]! < micros[1]! && micros[1]! < micros[2]!, `each stamped after the one before, the two of one transaction too: ${micros.join(', ')}`);
    assert.equal((await held()).rows.IDENTIFIER, 'forbidden', 'the last line\'s state, the row\'s');
    assert.equal((await put(owner.bearer, { families: { IDENTIFIER: 'on_request' } })).status, 200);
});

// @lesson -- red with a family whose row another change inserted after the statement's snapshot left unwritten (repositories/policy.ts, `raced`,
// the statement run again): the change answered levels its row does not hold; and red with that row written from the levels the change asked
// alone: a line for its exit, which it named as the row held it.
test('@lesson a change whose family\'s row another change inserts after its statement\'s snapshot waits on it, then runs again: its levels written over the row the other made, a line for each level it changes from the state the other left, none for one it named as it was', { timeout: 60_000 }, async (t) => {
    const project = projectIdOf('policy-race');
    await rows(h).project(project, OWNER);
    const first = await h.signIn(OWNER, { use: 'admin' });
    const second = await h.signIn(OWNER, { use: 'admin' });
    const proof = { tokenHash: bearerSecretHash(first.bearer), at: h.clock.now(), thumbprint: null };
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let made!: () => void;
    const inserted = new Promise<void>((resolve) => { made = resolve; });
    const holder = h.database.db.transaction(async (tx) => {
        assert.deepEqual((await changePolicy(tx, proof, project, { families: { ORGANIZATION: 'forbidden' } })).changed, ['ORGANIZATION']);
        made();
        await released;
    });
    await inserted;
    h.log.clear();
    const waiting = put(second.bearer, { families: { ORGANIZATION: 'forbidden' }, release: { ORGANIZATION: 'on_request' } }, { project });
    await heldWaitsReach(t, h.scratch.sql, h.scratch.name, 1, 'the change', waiting);
    release();
    await holder;
    const reply = await waiting;
    assert.deepEqual([reply.status, reply.body], [200, { projectId: project, families: policyOf('ORGANIZATION'), release: releaseOf('ORGANIZATION') }]);
    assert.deepEqual(await held(project), { rows: { ORGANIZATION: 'forbidden' }, releases: { ORGANIZATION: 'on_request' }, lines: ['exit_switches:ORGANIZATION', 'release_switches:ORGANIZATION'] },
        'the row as the change answered it');
    assert.deepEqual((await register(project)).map((line) => [line.what, line.before, line.after]), [['exit_switches:ORGANIZATION', 'on_request', 'forbidden'],
        ['release_switches:ORGANIZATION', 'forbidden', 'on_request']], 'the other\'s line, then the release\'s alone, from the state the other left');
    assert.equal(h.log.statements().filter((text) => /INSERT INTO core\.exit_switches/.test(text)).length, 2, 'the change\'s statement, run again');
});

// @lesson -- red with the project read without its lock in the change's statement (policy.ts, FOR KEY SHARE out of `live`): a change
// racing its project's deletion wrote its row on the project its snapshot saw, and the row's foreign key refused it at the deletion's
// commit, 500. The suite deletes the project, the race the lock is for: a lock on its row alone, each row's foreign key waits on as well.
test('@lesson a change racing its project\'s deletion waits on the project behind the deletion and, the project gone, writes nothing: 404 project_not_found, never its rows\' foreign key refusing them', { timeout: 60_000 }, async (t) => {
    const gone = projectIdOf('policy-gone');
    await rows(h).project(gone, OWNER);
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let deleted!: () => void;
    const deleting = new Promise<void>((resolve) => { deleted = resolve; });
    const holder = h.scratch.sql.begin(async (tx) => {
        await tx`DELETE FROM core.projects WHERE project_id = ${gone}`;
        deleted();
        await released;
    });
    await deleting;
    const change = put(bearer, { families: { EMAIL: 'forbidden' } }, { project: gone });
    await heldWaitsReach(t, h.scratch.sql, h.scratch.name, 1, 'the change', change);
    release();
    await holder;
    const reply = await change;
    assert.deepEqual([reply.status, reply.body], [404, refusal('project_not_found')], JSON.stringify(h.answered.at(-1)?.outcome));
});

// @lesson -- red with the project's mark taking no lock before it marks (deletions.ts, deleteProject, FOR UPDATE out of `locked`): the
// mark's update, FOR NO KEY UPDATE, waited for no change holding the project FOR KEY SHARE, and the change committed its row after it.
test('a project\'s deletion meeting a change of its policy that holds the project waits for the change, and marks the project once the change has committed', { timeout: 60_000 }, async (t) => {
    const gone = projectIdOf('policy-mark1');
    await rows(h).project(gone, OWNER);
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const letGo = await heldAt(t, h.scratch.sql, 'exit_switches', 'INSERT');
    const change = put(bearer, { families: { EMAIL: 'forbidden' } }, { project: gone });
    await lockWaits(t, h.scratch, 1, 'the change, held at its row\'s insert', change);
    const deleting = h.request('DELETE', `/v1/projects/${gone}`, { headers: headers(bearer) });
    await lockWaits(t, h.scratch, 2, 'the project\'s mark, on the change\'s hold of the project', deleting);
    await letGo();
    const [changed, deleted] = [await change, await deleting];
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    assert.deepEqual((await held(gone)).rows, { EMAIL: 'forbidden' }, 'the change\'s row, committed before the mark');
});

// @lesson -- red with the project's mark taking no lock before it marks (deletions.ts, deleteProject, FOR UPDATE out of `locked`): a change
// asked while the mark held the project waited for nothing, read it live on its snapshot and wrote its row on a project deleted, 200.
test('a change of a project\'s policy asked while the project\'s deletion holds it waits for the deletion and, the project marked, writes nothing: 404 project_not_found', { timeout: 60_000 }, async (t) => {
    const gone = projectIdOf('policy-mark2');
    await rows(h).project(gone, OWNER);
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const letGo = await heldAt(t, h.scratch.sql, 'projects', 'UPDATE OF deleted_at');
    const deleting = h.request('DELETE', `/v1/projects/${gone}`, { headers: headers(bearer) });
    await lockWaits(t, h.scratch, 1, 'the project\'s mark, held at its update', deleting);
    const change = put(bearer, { families: { EMAIL: 'forbidden' } }, { project: gone });
    await lockWaits(t, h.scratch, 2, 'the change, on the mark\'s lock of the project', change);
    await letGo();
    const [deleted, changed] = [await deleting, await change];
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    assert.deepEqual([changed.status, changed.body], [404, refusal('project_not_found')], JSON.stringify(h.answered.at(-1)?.outcome));
    assert.deepEqual(await held(gone), { rows: {}, releases: {}, lines: [] }, 'no row and no line written');
});

test('with another key\'s proof a change writes nothing, and no audit line; the control, the same statement with the key left out of it, writes', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const thief = await generateClientKey();
    const before = await held();
    const stolen = await put(bearer, { families: { DOMAIN: 'forbidden' } }, { proof: { key: thief } });
    assert.deepEqual([stolen.status, stolen.body], [401, refusal('unauthorized')]);
    assert.equal(h.answered.at(-1)?.outcome?.reason, 'client_proof_invalid', 'the reason, the outcome\'s');
    assert.deepEqual(await held(), before, 'no switch, no audit line');
    const control = await changePolicy(h.database.db, { tokenHash: bearerSecretHash(bearer), at: h.clock.now(), thumbprint: null }, PRJ, { families: { DOMAIN: 'forbidden' } });
    assert.deepEqual(control.changed, ['DOMAIN'], 'without the key in the statement, a stolen bearer writes');
    assert.equal((await put(bearer, { families: { DOMAIN: 'on_request' } })).status, 200);
});

test('what each costs, its connection warm: the read, a change, a change asked again and the data plane\'s change refused, a release with an exit, one statement and two round trips each', async (t) => {
    const admin = await h.signIn(OWNER, { use: 'admin' });
    const data = await h.signIn(OWNER);
    await get(admin.bearer);
    for (const [what, send, status] of [
        ['the read', () => get(data.bearer), 200],
        ['a change', () => put(admin.bearer, { families: { LOCATION: 'forbidden' } }), 200],
        ['the change asked again', () => put(admin.bearer, { families: { LOCATION: 'forbidden' } }), 200],
        ['the data plane\'s change', () => put(data.bearer, { families: { LOCATION: 'on_request' } }), 403],
        ['a change set back', () => put(admin.bearer, { families: { LOCATION: 'on_request' } }), 200],
        ['a release and an exit', () => put(admin.bearer, { families: { LOCATION: 'forbidden' }, release: { LOCATION: 'on_request' } }), 200],
        ['both set back', () => put(admin.bearer, { families: { LOCATION: 'on_request' }, release: { LOCATION: 'forbidden' } }), 200],
    ] as const) {
        const { reply, cost } = await counted(t, what, send);
        assert.deepEqual([reply.status, cost], [status, '1 and 2'], what);
    }
});

type PlanNode = { 'Relation Name'?: string; 'Actual Loops': number; Plans?: PlanNode[] };

/** A logged statement's parameters as the server writes them beside it: each quoted, its quotes doubled, or NULL. */
const parametersOf = (detail: string): Array<string | null> => [...detail.matchAll(/\$\d+ = (NULL|'(?:''|[^'])*')/g)]
    .map(([, value]) => (value === 'NULL' ? null : value!.slice(1, -1).replaceAll("''", "'")));

/** The scans of the sessions and of the grants the statement `which` names ran, in the plan of `send`'s statement run again and undone. */
async function callerScans(send: () => Promise<Reply>, which: RegExp): Promise<{ readonly sessions: number; readonly grants: number }> {
    h.log.clear();
    assert.equal((await send()).status, 200);
    const logged = h.log.logged().find(({ statement }) => which.test(statement));
    assert.ok(logged !== undefined, `${which}: its statement logged`);
    const undone = new Error('undone');
    const scans = { sessions: 0, grants: 0 };
    await h.scratch.sql.begin(async (tx) => {
        const [{ 'QUERY PLAN': [root] }] = await tx.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${logged.statement}`, parametersOf(logged.detail) as never[]);
        const walk = (node: PlanNode) => {
            if (node['Actual Loops'] > 0 && node['Relation Name'] === 'authentication_sessions') scans.sessions += 1;
            if (node['Actual Loops'] > 0 && node['Relation Name'] === 'project_admins') scans.grants += 1;
            for (const child of node.Plans ?? []) walk(child);
        };
        walk(root.Plan as PlanNode);
        throw undone;
    }).catch((error: unknown) => { if (error !== undone) throw error; });
    return scans;
}

// @lesson -- red with the change's administrator read again beside its caller (policy.ts, administratorOf in place of ADMINISTERING_CALLER):
// the session and the grants read a second time.
test('@lesson a change decides its caller once: a delegated administrator\'s change reads the session and the grants as the read\'s statement does, the caller\'s own row the condition it writes on', async () => {
    const { bearer } = await h.signIn(ADMIN, { use: 'admin' });
    const read = await callerScans(() => get(bearer), /core\.exit_switches/);
    const change = await callerScans(() => put(bearer, { families: { DOB: 'forbidden' } }), /INSERT INTO core\.exit_switches/);
    assert.equal(read.grants, 1, 'the read: its grant once');
    assert.deepEqual(change, read, 'the change: the session and the grants as the read reads them, no second time');
    assert.equal((await held()).rows.DOB, 'forbidden', 'and the change wrote');
    assert.equal((await put(bearer, { families: { DOB: 'on_request' } })).status, 200);
});
