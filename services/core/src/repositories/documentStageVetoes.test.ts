// A page masked before an administrator's veto that names one of its identities' classes, as a document's stages meet it (documentStages.ts,
// vetoedSince; stageOne.ts, compose): its first stage refuses it, masked_before_a_veto, the client's to send again, its masking then
// honouring the veto; a page masked after the veto, or whose identities no veto since names, is taken. A veto committed between the
// stage's read and its transaction is read in the transaction, and the stage reads again; a later stage, which masks, reads again past a
// veto published since its read, and masks with it. Every id is invented; needs a server, as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { DerivedMaskRequest } from '../../../../packages/masker-wire/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { WAITS, claimed, embedder, firstPorts, laterDoubles, laterPorts, receive, stageJob, stageWorld, throughStages, type StageWorld } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const HER = `[PERSON_${'a1'.repeat(8)}]`;
const HIM = `[PERSON_${'b2'.repeat(8)}]`;
/** An identity of the project no page names, which a veto names beside hers. */
const OTHER = 'c3'.repeat(8);
const idOf = (tag: string) => tag.slice(tag.indexOf('_') + 1, -1);

async function identity(w: StageWorld, id: string): Promise<void> {
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})
        ON CONFLICT DO NOTHING`;
}

/** A veto of `a` and `b` published at the project's next generation, in one transaction, as an operation writes it: that generation. */
async function vetoed(w: StageWorld, a: string, b: string): Promise<number> {
    const [x, y] = a < b ? [a, b] : [b, a];
    return s.sql.begin(async (tx) => {
        const [row] = await tx<Array<{ g: number }>>`SELECT (COALESCE(pg_catalog.max(generation), 0) + 1)::pg_catalog.int4 AS g FROM core.identity_generations WHERE project_id = ${w.projectId}`;
        const g = row!.g;
        await tx`INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark) VALUES (${w.projectId}, ${g}, now(), 0)`;
        await tx`INSERT INTO core.identity_vetoes (project_id, entity_id, other_id, vetoed_by, vetoed_at, input_version) VALUES (${w.projectId}, ${x}, ${y}, 'TEST-admin', now(), ${g})`;
        return g;
    });
}

/** A generation published at `generation` whose classes hold `members` under `root`, as a publication writes its classes. */
async function linked(w: StageWorld, generation: number, root: string, members: readonly string[]): Promise<void> {
    await s.sql`INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark) VALUES (${w.projectId}, ${generation}, now(), 0)
        ON CONFLICT DO NOTHING`;
    for (const id of members) await s.sql`INSERT INTO core.identity_roots (project_id, generation, entity_id, root_id) VALUES (${w.projectId}, ${generation}, ${id}, ${root})`;
}

async function jobOf(jobId: string) {
    const [row] = await s.sql<Array<{ state: string; outcome: unknown }>>`SELECT state, outcome FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return { state: row!.state, outcome: row!.outcome };
}

const REFUSED = { reason: 'masked_before_a_veto' };

// @lesson -- red with the stage taking a held page whatever veto was published since its masking (stageOne.ts, compose, the vetoed page).
test('@lesson stage 1: a page masked before a veto that names one of its identities is refused, masked_before_a_veto; one masked after it, or that names neither identity, is taken', WAITS, async () => {
    const w = await stageWorld(s);
    const masked = await receive(s, w, { content: `TEST The minutes, which ${HER} chaired.` });
    await identity(w, OTHER);
    assert.equal(await vetoed(w, idOf(HER), OTHER), 1, 'a veto of hers published after the page was masked under generation 0');
    const [job] = await claimed(s, [stageJob(masked, 1)]);
    // The stage's end as a value: a stage that takes the page, reading it vetoed again in its transaction, keeps moving and throws.
    const ended = await runStageOne(firstPorts(w, s.db, embedder()), job!).catch((error: Error) => ({ thrown: error.name }));
    assert.deepEqual(ended, { kind: 'refused', outcome: REFUSED });
    assert.deepEqual(await jobOf(masked.jobId), { state: 'refused', outcome: REFUSED });
    // The same page masked once the veto was read, its generation the veto's: taken.
    const again = await receive(s, w, { content: `TEST The minutes, which ${HER} chaired.`, generation: 1 });
    const [second] = await claimed(s, [stageJob(again, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), second!)).kind, 'committed');
    // A page masked before the veto that names neither of its identities: taken, the second's next stage claimed beside it and left.
    const his = await receive(s, w, { content: `TEST The record, which ${HIM} kept.` });
    const [third] = await claimed(s, [stageJob(his, 1), stageJob(again, 2)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), third!)).kind, 'committed');
});

// @lesson -- red with takePages not reading the vetoes again (documentStages.ts, vetoedSince in the taken pages): the page written, the
// veto it crosses committed before the stage's transaction began.
test('@lesson stage 1: a veto committed between the stage\'s read and its transaction is read in the transaction, and the stage reads again: the page refused', WAITS, async () => {
    const w = await stageWorld(s);
    const masked = await receive(s, w, { content: `TEST The minutes, which ${HER} chaired.` });
    await identity(w, OTHER);
    const [job] = await claimed(s, [stageJob(masked, 1)]);
    const embed = embedder();
    let published = 0;
    // The veto published while the stage embeds the page its read took: after its read, before its transaction.
    const ports = {
        ...firstPorts(w, s.db, embed),
        embed: async (texts: readonly string[]) => {
            if (published === 0) published = await vetoed(w, idOf(HER), OTHER);
            return embed.port(texts);
        },
    };
    assert.deepEqual(await runStageOne(ports, job!), { kind: 'refused', outcome: REFUSED });
    assert.equal(published, 1, 'the control: the veto published during the stage');
    assert.deepEqual(await jobOf(masked.jobId), { state: 'refused', outcome: REFUSED });
});

// @lesson -- red with a later stage's transition reading no veto (documentStages.ts, transitionToLater): its brief masked under the
// generation before the veto, the veto never handed to its masking.
test('@lesson stage 2: a veto published past the generation its masking read is read again with it: the stage masks again under the veto, then commits', WAITS, async (t) => {
    const w = await stageWorld(s);
    const doubles = laterDoubles([HER, HIM], t);
    const written = await receive(s, w, { content: `TEST The minutes, which ${HER} chaired.\n\nTEST ${HIM} kept the record.` });
    await identity(w, OTHER);
    const job = await throughStages(s, w, written, 2, doubles);
    let published = 0;
    const masker = {
        ...doubles.masker,
        derivedMask: async (request: DerivedMaskRequest) => {
            const answer = await doubles.masker.derivedMask(request);
            if (published === 0) published = await vetoed(w, idOf(HER), OTHER);
            return answer;
        },
    };
    assert.equal((await runStageTwo(laterPorts(w, s.db, { ...doubles, masker }), job)).kind, 'committed');
    const calls = doubles.masker.generations;
    assert.deepEqual([calls[0]?.generation, calls[0]?.vetoes.pairs.length], [0, 0], 'the first masking, before the veto');
    assert.deepEqual([calls.at(-1)?.generation, calls.at(-1)?.vetoes.pairs.map(([a, b]) => [a, b].sort().join(':'))], [1, [[idOf(HER), OTHER].sort().join(':')]],
        'masked again under the veto\'s generation, the veto handed');
});

// @lesson -- red with the stage reading a veto's own pair alone (documentStages.ts, vetoedSince): the page taken, its identity linked by
// an administrator to the one a veto since keeps apart from another.
test('@lesson stage 1: a veto published since a page\'s masking against the class of one of its identities refuses the page, masked_before_a_veto', WAITS, async () => {
    const w = await stageWorld(s);
    const ROOT = 'd4'.repeat(8);
    // The page masked under generation 1, hers linked under ROOT there; a veto of ROOT and OTHER at generation 2, the class kept there.
    const masked = await receive(s, w, { content: `TEST The minutes, which ${HER} chaired.`, generation: 1 });
    for (const id of [ROOT, OTHER]) await identity(w, id);
    await linked(w, 1, ROOT, [idOf(HER)]);
    await s.sql`INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark) VALUES (${w.projectId}, 2, now(), 0)`;
    await s.sql`INSERT INTO core.identity_roots (project_id, generation, entity_id, root_id) VALUES (${w.projectId}, 2, ${idOf(HER)}, ${ROOT})`;
    await s.sql`INSERT INTO core.identity_vetoes (project_id, entity_id, other_id, vetoed_by, vetoed_at, input_version) VALUES (${w.projectId}, ${[ROOT, OTHER].sort()[0]},
        ${[ROOT, OTHER].sort()[1]}, 'TEST-admin', now(), 2)`;
    const [job] = await claimed(s, [stageJob(masked, 1)]);
    const ended = await runStageOne(firstPorts(w, s.db, embedder()), job!).catch((error: Error) => ({ thrown: error.name }));
    assert.deepEqual(ended, { kind: 'refused', outcome: REFUSED });
});
