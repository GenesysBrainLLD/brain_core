// A release's line (releaseAudits.ts) on the real schema, its INSERT embedded as the statement before a release embeds it: kept exactly to
// the later of the audit's year and the destination's days with an access request's three months, an equality on its term read on the
// server's clock that stamped it; written as its writer named it, for the incarnation its project's row holds and no other, none for a
// project gone; left by its project's deletion; refused by its constraints' names where the release's grammar refuses. Every value is
// invented; needs a server, as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { releaseAudited, type ReleaseLine } from './releaseAudits.ts';
import { postgresError } from './postgresError.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

let projects = 0;

/** A project made under `id`, a new one's by default, with its owner: its id and the incarnation its creation minted. */
async function project(id = `prj_release${++projects}`): Promise<ReleaseLine['project']> {
    await s.sql`INSERT INTO core.users (subject) VALUES (${`owner-${id}`}) ON CONFLICT DO NOTHING`;
    const [made] = await s.sql<Array<{ incarnation: string }>>`INSERT INTO core.projects (project_id, owner_id, project_name)
        VALUES (${id}, ${`owner-${id}`}, 'TEST release') RETURNING incarnation_id::text AS incarnation`;
    return { id, incarnation: made!.incarnation };
}

/** A release to a session's subject of two names, a person's and a firm's, toward a destination of 30 days; `line` what a test changes. */
const release = (project: ReleaseLine['project'], line: Partial<ReleaseLine> = {}): ReleaseLine => ({
    project, actor: { kind: 'subject', id: 'subject-release' }, releasedTo: `session:${'5'.repeat(32)}:answer`,
    tags: ['[PERSON_0123456789abcdef]', '[ORGANIZATION_fedcba9876543210]'], destination: 'eu-model.v2', retentionDays: 30, ...line,
});

/** The line's id as the statement embedding its INSERT hands it back, none where nothing was written. */
async function written(line: ReleaseLine): Promise<string | undefined> {
    const [row] = await s.db.execute<{ id: string }>(sql`WITH line AS (${releaseAudited(line)}) SELECT id FROM line`);
    return row?.id;
}

// @lesson -- red with the term written otherwise than its rule, which a bound below it let pass: a fourth month for the access request's
// three, the audit's year taken out of the later of the two, or the destination's days taken for a constant.
test('@lesson a release\'s line is kept exactly to the later of the audit\'s year and the destination\'s days with three months: a year for a destination of 30 days, 400 days and three months for one of 400', async () => {
    const p = await project();
    const terms: Array<[number, boolean, boolean, string]> = [];
    for (const retentionDays of [30, 400]) {
        const id = await written(release(p, { retentionDays }));
        const [line] = await s.sql<Array<{ year: boolean; longer: boolean; kept: string }>>`SELECT expires_at = occurred_at + interval '365 days' AS year,
            expires_at = occurred_at + interval '400 days' + interval '3 months' AS longer, (expires_at - occurred_at)::text AS kept
            FROM core.release_audits WHERE id = ${id ?? null}`;
        terms.push([retentionDays, line?.year ?? false, line?.longer ?? false, line?.kept ?? 'no line']);
    }
    assert.deepEqual(terms.map(([days, year, longer]) => [days, year, longer]), [[30, true, false], [400, false, true]], JSON.stringify(terms));
});

test('a line is written as its writer named it for the incarnation its project\'s row holds: the project\'s deletion leaves it, and a project made anew under its id has none of it and writes none under it; none for a project gone', async () => {
    const first = await project();
    const key = `key_${'a'.repeat(24)}`;
    const id = await written(release(first, { actor: { kind: 'api_key', id: key }, releasedTo: `key:${key}:reason`, tags: ['[LOCATION_00112233aabbccdd]'] }));
    assert.equal(typeof id, 'string');
    await s.sql`DELETE FROM core.projects WHERE project_id = ${first.id}`;
    assert.equal(await written(release(first)), undefined, 'none for a project gone');
    const again = await project(first.id);
    assert.notEqual(again.incarnation, first.incarnation);
    assert.equal(await written(release(first)), undefined, 'none under the incarnation that went');
    const anew = await written(release(again, { destination: 'z' }));
    const lines = await s.sql<Array<Record<string, unknown>>>`SELECT id::text, project_incarnation_id::text AS incarnation, actor_kind, actor_id, released_to, tags, destination
        FROM core.release_audits WHERE project_ref = ${first.id} ORDER BY occurred_at, destination`;
    assert.deepEqual([...lines], [
        { id, incarnation: first.incarnation, actor_kind: 'api_key', actor_id: key, released_to: `key:${key}:reason`, tags: ['[LOCATION_00112233aabbccdd]'], destination: 'eu-model.v2' },
        { id: anew, incarnation: again.incarnation, actor_kind: 'subject', actor_id: 'subject-release', released_to: `session:${'5'.repeat(32)}:answer`,
            tags: ['[PERSON_0123456789abcdef]', '[ORGANIZATION_fedcba9876543210]'], destination: 'z' },
    ]);
});

test('a line the release\'s grammar refuses is refused by its constraint\'s name: a destination of another form, no tag or one past the most, a tag twice or of another type, a key\'s actor by no key\'s id; the placeholder of an erasure once is admitted', async () => {
    const p = await project();
    const tag = (n: number) => `[PERSON_${n.toString(16).padStart(16, '0')}]`;
    const refused = async (line: Partial<ReleaseLine>): Promise<string> => {
        try {
            await written(release(p, line));
            return 'admitted';
        } catch (error) {
            const e = postgresError(error);
            return `${e?.code} ${e?.constraint}`;
        }
    };
    const cases: Array<[Partial<ReleaseLine>, string]> = [
        [{ destination: 'EU-model' }, '23514 release_audits_destination_chk'],
        [{ destination: '9model' }, '23514 release_audits_destination_chk'],
        [{ destination: `m${'x'.repeat(64)}` }, '23514 release_audits_destination_chk'],
        [{ tags: [] }, '23514 release_audits_tags_chk'],
        [{ tags: Array.from({ length: 25 }, (_, n) => tag(n)) }, '23514 release_audits_tags_chk'],
        [{ tags: [tag(1), tag(1)] }, '23514 release_audits_tags_chk'],
        [{ tags: ['[EMAIL_0123456789abcdef]'] }, '23514 release_audits_tags_chk'],
        [{ tags: ['[REDACTED]', '[REDACTED]'] }, '23514 release_audits_tags_chk'],
        [{ actor: { kind: 'api_key', id: 'subject-release' } }, '23514 release_audits_actor_id_chk'],
        [{ tags: Array.from({ length: 24 }, (_, n) => tag(n)) }, 'admitted'],
        [{ tags: [tag(1), '[REDACTED]'] }, 'admitted'],
        [{ destination: `m${'x'.repeat(63)}` }, 'admitted'],
    ];
    const got = [];
    for (const [line] of cases) got.push(await refused(line));
    assert.deepEqual(got, cases.map(([, verdict]) => verdict));
});
