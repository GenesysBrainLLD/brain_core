// The route of a project's settings (projectSettingsRoute.ts), its records' switch and its masking profile, through the real boundary on the
// composition's public listener (testing/harness.ts), with the harness's request proofs and refusals' check, on Postgres:
//   - the owner's and a grant holder's administrator's session set them: 200, the settings, the row's, one audit line each, and each new
//     version of the profile one more that keeps it before and after for the project's life;
//   - the caller's refusals in their order -- the data plane's session, a member, an outsider, no project, a body of no switch or of
//     another member --, each writing nothing; and another key's proof writes nothing, the control the key left out of the statement;
//   - a project's next third stage reads it: off, its version's sections unread and no model asked; on again, the next version extracted,
//     on the stages' world (repositories/testing/stageWorld.ts) through the routes' own client;
//   - a change that masks a category again withholds the versions masked so of its own project alone. Every value is invented.

import { after, before, test } from 'node:test';
import { heldWaits } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { generateClientKey } from '../../../../packages/client/src/index.ts';
import { projectIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { ProjectSettingsFailure, updateProjectSettings } from '../repositories/projects.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { WAITS, laterDoubles, laterPorts, receive, stageWorld, throughStages } from '../repositories/testing/stageWorld.ts';
import { countStructure, twice } from './bodyStructure.ts';
import { PROJECT_SETTINGS_BODY_STRUCTURE } from './projectSettingsRoute.ts';
import { SWITCHABLE_CATEGORIES, UNSET_PROFILE } from '../../../../packages/masker-wire/src/index.ts';
import { refusal, rows, startHarness, type Harness, type ProofChoice } from './testing/harness.ts';

let h: Harness;
const PRJ = projectIdOf('settings');
const OWNER = 'owner-settings';
const ADMIN = 'admin-settings';
const MEMBER = 'member-settings';
const OUTSIDER = 'outsider-settings';

before(async () => {
    h = await startHarness();
    const world = rows(h);
    await world.project(PRJ, OWNER);
    await world.space(PRJ, 's1');
    await world.member(PRJ, 's1', MEMBER);
    await world.user(OUTSIDER);
    await apiKeyWorld(h.scratch).admin(PRJ, ADMIN, OWNER);
});
after(async () => { await h?.close(); });

const headers = (bearer: string) => ({ authorization: `Bearer ${bearer}` });

/** The switch asked of `project` with the session `bearer`, its request proven by the session's key unless `proof` says otherwise. */
const patch = (bearer: string, body: unknown, options: { readonly project?: string; readonly proof?: ProofChoice } = {}) =>
    h.request('PATCH', `/v1/projects/${options.project ?? PRJ}`, { headers: headers(bearer), body, ...(options.proof === undefined ? {} : { proof: options.proof }) });

/** The project's switch as its row holds it, and its audit lines of a change of its settings. */
async function held(project = PRJ): Promise<{ readonly extraction: boolean; readonly lines: number }> {
    const [row] = await h.scratch.sql<Array<{ extraction: boolean; lines: number }>>`SELECT
        (SELECT record_extraction FROM core.projects WHERE project_id = ${project}) AS extraction,
        (SELECT count(*)::int FROM core.audit_logs WHERE project_id = ${project} AND action = 'project_updated') AS lines`;
    return { extraction: row!.extraction, lines: row!.lines };
}

test('the settings\' budget is twice its largest valid body\'s: the switch and every category a profile may leave in clear', () => {
    const largest = countStructure(Buffer.from(JSON.stringify({ recordExtraction: false, masking: { off: SWITCHABLE_CATEGORIES } }))).count;
    assert.deepEqual(PROJECT_SETTINGS_BODY_STRUCTURE, twice(largest));
});

test('the owner\'s administrator\'s session and a grant holder\'s set the records\' switch: 200, the project\'s settings, its row\'s switch, one audit line each', async () => {
    assert.deepEqual(await held(), { extraction: true, lines: 0 }, 'on by default');
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const off = await patch(owner.bearer, { recordExtraction: false });
    assert.deepEqual([off.status, off.body], [200, { projectId: PRJ, recordExtraction: false, masking: UNSET_PROFILE, withheld: 0 }]);
    assert.deepEqual(await held(), { extraction: false, lines: 1 });
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const on = await patch(admin.bearer, { recordExtraction: true });
    assert.deepEqual([on.status, on.body], [200, { projectId: PRJ, recordExtraction: true, masking: UNSET_PROFILE, withheld: 0 }]);
    assert.deepEqual(await held(), { extraction: true, lines: 2 });
    const lines = await h.scratch.sql`SELECT actor_kind, actor_id, target_collection, target_doc_path FROM core.audit_logs
        WHERE project_id = ${PRJ} AND action = 'project_updated' ORDER BY actor_id`;
    assert.deepEqual(lines.map((line) => ({ ...line })), [ADMIN, OWNER].map((actor) => ({ actor_kind: 'subject', actor_id: actor, target_collection: 'projects', target_doc_path: `projects:${PRJ}` })));
});

test('the caller\'s refusals, in their order, each writing nothing: the data plane\'s session, a member, an outsider, no project; a body of no switch, of a switch of another type, of another member', async () => {
    const before = await held();
    const ask = async (bearer: string, project?: string) => {
        const reply = await patch(bearer, { recordExtraction: !before.extraction }, project === undefined ? {} : { project });
        return [reply.status, reply.body];
    };
    assert.deepEqual(await ask((await h.signIn(OWNER)).bearer), [403, refusal('admin_session_required')], 'the data plane\'s session');
    assert.deepEqual(await ask((await h.signIn(MEMBER, { use: 'admin' })).bearer), [403, refusal('operation_not_permitted')], 'a member');
    assert.deepEqual(await ask((await h.signIn(MEMBER)).bearer), [403, refusal('operation_not_permitted')], 'a member\'s data session: who administers comes first');
    const outsider = await h.signIn(OUTSIDER, { use: 'admin' });
    assert.deepEqual(await ask(outsider.bearer), [403, refusal('not_a_member')], 'an outsider');
    assert.deepEqual(await ask(outsider.bearer, projectIdOf('never')), [404, refusal('project_not_found')], 'no project: before who asks');
    const owner = await h.signIn(OWNER, { use: 'admin' });
    assert.deepEqual(await ask(owner.bearer, projectIdOf('never')), [404, refusal('project_not_found')], 'no project');
    for (const body of [{}, { recordExtraction: 'false' }, { recordExtraction: null }, { recordExtraction: false, name: 'TEST' }, { masking: {} }, { masking: { off: 'city' } },
        { masking: { off: ['card'] } }, { masking: { off: ['city', 'city'] } }, { masking: { off: ['town'] } }, { masking: { off: [], version: 3 } }, { masking: null }]) {
        const reply = await patch(owner.bearer, body);
        assert.deepEqual([reply.status, (reply.body as { code?: unknown }).code], [400, 'invalid_request'], JSON.stringify(body));
    }
    const anonymous = await h.request('PATCH', `/v1/projects/${PRJ}`, { body: { recordExtraction: false }, proof: false });
    assert.equal(anonymous.status, 401, 'no bearer');
    assert.deepEqual(await held(), before, 'nothing written');
    // The control: the administrator's session writes.
    assert.equal((await patch(owner.bearer, { recordExtraction: before.extraction })).status, 200);
});

// @lesson -- no request shows a value to a model: a project's settings hold no list of values its chat model may read, so a body that
// names one is refused whole, alone or beside the records' switch, before anything is written.
test('@lesson the settings take no release of values to a model: a body naming one, alone or beside the switch, is 400 invalid_request and writes nothing', async () => {
    const before = await held();
    const owner = await h.signIn(OWNER, { use: 'admin' });
    for (const body of [{ releaseToChatModel: ['AMOUNT'] }, { recordExtraction: !before.extraction, releaseToChatModel: ['PERSON'] }]) {
        const reply = await patch(owner.bearer, body);
        assert.deepEqual([reply.status, (reply.body as { code?: unknown }).code], [400, 'invalid_request'], JSON.stringify(body));
    }
    assert.deepEqual(await held(), before, 'nothing written');
});

test('with another key\'s proof the switch writes nothing, and no audit line; the control, the same statement with the key left out of it, writes', async () => {
    const { bearer, key } = await h.signIn(OWNER, { use: 'admin' });
    const thief = await generateClientKey();
    const before = await held();
    const stolen = await patch(bearer, { recordExtraction: !before.extraction }, { proof: { key: thief } });
    assert.deepEqual([stolen.status, stolen.body], [401, refusal('unauthorized')]);
    assert.equal(h.answered.at(-1)?.outcome?.reason, 'client_proof_invalid', 'the reason, the outcome\'s');
    assert.deepEqual(await held(), before, 'no switch, no audit line');
    // The control: the proof's key left out of the session's predicate -- the proof verified after the statement --, and the stolen
    // bearer writes.
    const control = await updateProjectSettings(h.database.db, { tokenHash: bearerSecretHash(bearer), at: h.clock.now(), thumbprint: null }, PRJ, { recordExtraction: !before.extraction });
    assert.deepEqual(control.settings, { projectId: PRJ, recordExtraction: !before.extraction, masking: UNSET_PROFILE, withheld: 0 }, 'without the key in the statement, a stolen bearer writes');
    assert.deepEqual(await held(), { extraction: !before.extraction, lines: before.lines + 1 });
    assert.ok(key.thumbprint !== thief.thumbprint);
});

// @lesson -- red with no route that sets the switch: a project's administrator could turn its records' extraction neither off, losing
// what the third stage writes, nor on again.
test('a project\'s next third stage reads the switch its administrator set: off, its version\'s sections unread and no model asked; on again, the next version\'s records extracted', WAITS, async () => {
    // The stages' world on the harness's database, through the routes' own client: what the route writes is what the stage reads.
    const s = { ...h.scratch, db: h.database.db };
    const w = await stageWorld(s);
    const { bearer } = await h.signIn(w.owner, { use: 'admin' });
    const set = async (recordExtraction: boolean) => {
        const reply = await h.request('PATCH', `/v1/projects/${w.projectId}`, { headers: headers(bearer), body: { recordExtraction } });
        assert.deepEqual([reply.status, reply.body], [200, { projectId: w.projectId, recordExtraction, masking: UNSET_PROFILE, withheld: 0 }], `set ${recordExtraction}`);
    };
    const residueOf = async (documentId: string) => {
        const [row] = await h.scratch.sql<Array<{ residue: { sections: number; unread: number } }>>`SELECT records_residue AS residue FROM core.documents WHERE document_id = ${documentId}`;
        return row!.residue;
    };
    await set(false);
    const first = await receive(s, w, { content: 'TEST The committee met on Monday and approved the plan.' });
    const off = laterDoubles([]);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, off), await throughStages(s, w, first, 3, off)), { kind: 'committed', written: 0, unread: { sections: 1, unread: 1, inPart: 0, failure: null } });
    assert.deepEqual([off.model.callsOf(SCHEMA_CALLER), off.model.callsOf(RECORDS_CALLER)], [0, 0], 'no schema step, no records asked');
    const unread = await residueOf(first.documentId);
    assert.ok(unread.sections > 0 && unread.unread === unread.sections, `every section unread: ${JSON.stringify(unread)}`);
    await set(true);
    const next = await receive(s, w, { content: 'TEST The committee met again on Friday.', memoryId: first.memoryId });
    assert.deepEqual([next.documentId, next.version], [first.documentId, first.version + 1], 'the document\'s next version');
    const on = laterDoubles([]);
    const outcome = await runStageThree(laterPorts(w, s.db, on), await throughStages(s, w, next, 3, on));
    assert.ok(outcome.kind === 'committed' && outcome.written > 0, `its records written: ${JSON.stringify(outcome)}`);
    assert.ok(on.model.callsOf(RECORDS_CALLER) > 0, 'its records asked');
    assert.equal((await residueOf(next.documentId)).unread, 0, 'no section unread');
});

/** The project's masking profile as its row holds it, and its lines of a change of the profile: each its states before and after, and whether it lives for ever. */
async function profileHeld(project = PRJ): Promise<{ readonly version: number; readonly off: readonly string[]; readonly lines: ReadonlyArray<readonly [string, string, boolean]> }> {
    const [row] = await h.scratch.sql<Array<{ version: number; off: string[] }>>`SELECT masking_version AS version, masking_off AS off FROM core.projects WHERE project_id = ${project}`;
    const lines = await h.scratch.sql<Array<{ before_state: string; after_state: string; lifelong: boolean }>>`SELECT before_state, after_state, expires_at = 'infinity' AS lifelong
        FROM core.audit_logs WHERE project_id = ${project} AND action = 'masking_profile_changed' ORDER BY occurred_at, after_state`;
    return { version: row!.version, off: row!.off, lines: lines.map((l) => [l.before_state, l.after_state, l.lifelong] as const) };
}

// @lesson -- red with no setting of the profile: a project masked every category whatever its administrators chose, and no masking said
// under which profile it ran.
test('@lesson an administrator sets the masking profile: each other list a new version, kept in the categories\' order, the same list again in any order no version and no profile\'s line, and each version\'s line keeping the profile before and after for the project\'s life', async () => {
    const start = await profileHeld();
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const first = await patch(owner.bearer, { masking: { off: ['site', 'person', 'city'] } });
    const v1 = { version: start.version + 1, off: ['person', 'city', 'site'] };
    assert.deepEqual([first.status, (first.body as { masking?: unknown }).masking], [200, v1]);
    assert.deepEqual(await profileHeld(), { ...v1, lines: [...start.lines, [`${start.version}${start.off.map((c) => ` ${c}`).join('')}`, `${v1.version} person city site`, true]] });
    // The same list again, in another order: the version as it was, no profile's line.
    const again = await patch(owner.bearer, { masking: { off: ['city', 'site', 'person'] } });
    assert.deepEqual([again.status, (again.body as { masking?: unknown }).masking], [200, v1]);
    assert.equal((await profileHeld()).lines.length, start.lines.length + 1);
    // A grant holder's administrator's session: the next version, every category masked again.
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const back = await patch(admin.bearer, { masking: { off: [] }, recordExtraction: true });
    assert.deepEqual([back.status, back.body], [200, { projectId: PRJ, recordExtraction: true, masking: { version: v1.version + 1, off: [] }, withheld: 0 }]);
    assert.deepEqual((await profileHeld()).lines.at(-1), [`${v1.version} person city site`, `${v1.version + 1}`, true]);
    // The records' switch alone leaves the profile as it is.
    const switchOnly = await patch(owner.bearer, { recordExtraction: true });
    assert.deepEqual((switchOnly.body as { masking?: unknown }).masking, { version: v1.version + 1, off: [] });
});

// @lesson -- red with the profile read without its row's lock (projects.ts, updateProjectSettings): two changes at once both read version 0
// and write version 1, the second's line keeping a profile the row never held; red with the lists compared or answered in the row's order:
// a row holding its categories otherwise answers a change of the switch alone 500 and makes a version of the same set.
test('@lesson two changes of the profile at once make two versions, each line keeping the one before it; a row holding its categories in another order is read in theirs, the same set again no version', async () => {
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const race = projectIdOf('set-race');
    await rows(h).project(race, OWNER);
    let asked: Array<ReturnType<typeof patch>> = [];
    // Both asked while a transaction holds the row: each waits on it, and reads the row the one before it wrote.
    await h.scratch.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.projects WHERE project_id = ${race} FOR UPDATE`;
        asked = [patch(owner.bearer, { masking: { off: ['person'] } }, { project: race }), patch(owner.bearer, { masking: { off: ['city'] } }, { project: race })];
        for (let waiting = 0, polls = 0; waiting < 2; polls++) {
            assert.ok(polls < 5_000, 'both changes wait on the row');
            waiting = await heldWaits(h.scratch.sql, h.scratch.name);
        }
    });
    const answers = (await Promise.all(asked)).map((reply) => [reply.status, (reply.body as { readonly masking: { readonly version: number; readonly off: readonly string[] } }).masking] as const);
    const [first, second] = [...answers].sort((a, b) => a[1].version - b[1].version).map(([status, masking]) => (assert.equal(status, 200), masking));
    assert.deepEqual([first!.version, second!.version], [1, 2]);
    assert.deepEqual(await profileHeld(race), { version: 2, off: second!.off, lines: [['0', `1 ${first!.off[0]}`, true], [`1 ${first!.off[0]}`, `2 ${second!.off[0]}`, true]] });
    // A row holding its categories in another order than theirs, as no change writes it.
    const unordered = projectIdOf('set-order');
    await rows(h).project(unordered, OWNER);
    await h.scratch.sql`UPDATE core.projects SET masking_off = ARRAY['city', 'person']::text[], masking_version = 2 WHERE project_id = ${unordered}`;
    const alone = await patch(owner.bearer, { recordExtraction: false }, { project: unordered });
    assert.deepEqual([alone.status, (alone.body as { readonly masking: unknown }).masking], [200, { version: 2, off: ['person', 'city'] }], 'the switch alone');
    const same = await patch(owner.bearer, { masking: { off: ['person', 'city'] } }, { project: unordered });
    assert.deepEqual([same.status, (same.body as { readonly masking: unknown }).masking, (await profileHeld(unordered)).lines], [200, { version: 2, off: ['person', 'city'] }, []], 'the same set');
    const other = await patch(owner.bearer, { masking: { off: ['person'] } }, { project: unordered });
    assert.deepEqual([other.status, (await profileHeld(unordered)).lines], [200, [['2 person city', '3 person', true]]], 'its line in the categories\' order');
});

// @lesson -- red with the profile's change not conditioned on the administrator's session: a member, the data plane's session or an
// outsider would choose what a project masks.
test('@lesson a profile is set by an administrator\'s session alone: the data plane\'s, a member\'s and an outsider\'s change refused in their order, and nothing written', async () => {
    const before = await profileHeld();
    const ask = async (bearer: string) => {
        const reply = await patch(bearer, { masking: { off: ['person'] } });
        return [reply.status, reply.body];
    };
    assert.deepEqual(await ask((await h.signIn(OWNER)).bearer), [403, refusal('admin_session_required')], 'the data plane\'s session');
    assert.deepEqual(await ask((await h.signIn(MEMBER, { use: 'admin' })).bearer), [403, refusal('operation_not_permitted')], 'a member');
    assert.deepEqual(await ask((await h.signIn(OUTSIDER, { use: 'admin' })).bearer), [403, refusal('not_a_member')], 'an outsider');
    assert.deepEqual(await profileHeld(), before, 'nothing written');
});

// @lesson -- red with a change of one project's profile withholding another project's versions (documentStages.ts, withholdingParts, its
// project): an administrator taking from another project's readers what that project's own profile lets them read.
test('@lesson a change of the masking profile withholds its own project\'s versions alone: another project\'s, masked so too, read as before', WAITS, async () => {
    const s = { ...h.scratch, db: h.database.db };
    const worlds = [await stageWorld(s), await stageWorld(s)] as const;
    const documents: string[] = [];
    for (const w of worlds) {
        const written = await receive(s, w, { content: 'TEST The committee met on Monday and approved the plan.' });
        await throughStages(s, w, written, 2, laterDoubles([]));
        documents.push(written.documentId);
    }
    // Both versions as a masking under a profile that left the persons in clear commits them.
    await h.scratch.sql`UPDATE core.documents SET masked_off = ARRAY['person']::text[] WHERE document_id IN ${h.scratch.sql(documents)}`;
    const { bearer } = await h.signIn(worlds[0].owner, { use: 'admin' });
    const set = async (off: readonly string[]) => {
        const reply = await h.request('PATCH', `/v1/projects/${worlds[0].projectId}`, { headers: headers(bearer), body: { masking: { off } } });
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        return (reply.body as { readonly withheld: number }).withheld;
    };
    assert.deepEqual([await set(['person']), await set([])], [0, 1], 'the persons masked again: its own version withheld');
    const withheld = await h.scratch.sql<Array<{ document_id: string; withheld: boolean }>>`SELECT document_id, withheld_at IS NOT NULL AS withheld
        FROM core.documents WHERE document_id IN ${h.scratch.sql(documents)}`;
    assert.deepEqual(Object.fromEntries(withheld.map((row) => [row.document_id, row.withheld])), { [documents[0]!]: true, [documents[1]!]: false });
});

// @lesson -- red with a profile's change given up at its first deadlock (projects.ts, updateProjectSettings, TRIED_AGAIN): the change and a
// stage's commit that waited on each other, the change answered as failed where Postgres asks for its transaction tried again.
test('@lesson a profile\'s change is tried again whole where Postgres ends its transaction for a deadlock or a serialization failure, and given up at once on another code', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const proof = { tokenHash: bearerSecretHash(bearer), at: h.clock.now(), thumbprint: null };
    // The project's database, its next transactions ended with `code` before they run, `times` of them.
    const ending = (code: string, times: number) => {
        let left = times;
        let calls = 0;
        const db = new Proxy(h.database.db, {
            get: (target, key, receiver) => (key === 'transaction'
                ? (work: Parameters<typeof target.transaction>[0]) => (calls++, left-- > 0 ? Promise.reject(Object.assign(new Error(code), { code })) : target.transaction(work))
                : Reflect.get(target, key, receiver)),
        });
        return { db, calls: () => calls };
    };
    for (const code of ['40P01', '40001']) {
        const ended = ending(code, 1);
        const off = code === '40P01' ? ['city'] : ['site'];
        const outcome = await updateProjectSettings(ended.db, proof, PRJ, { maskingOff: off }).then((written) => written.settings?.masking.off, (error: Error) => error.name);
        assert.deepEqual([outcome, ended.calls()], [off, 2], code);
    }
    const refused = ending('23505', 1);
    await assert.rejects(updateProjectSettings(refused.db, proof, PRJ, { maskingOff: ['person'] }), (e: unknown) => e instanceof ProjectSettingsFailure && e.code === '23505');
    assert.equal(refused.calls(), 1, 'the control: another code, given up at once');
});
