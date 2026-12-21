// The registry's generation every derived masking of a version's later stages names (derivedWrite.ts): the published one its stage read
// on its source's snapshot (documentStages.ts, readStageLaterSource), sent with the brief, each type proposal and each records write, so
// that each stamp names the state its write was masked against. It moves at a publication (identityGenerations.ts), never at an identity
// the registry learns, which is data. Every value is invented; needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { ModelCall } from '../model/ports.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { publishGeneration } from './identityGenerations.ts';
import { commitmentOf } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { WAITS, claimed, laterDoubles, laterPorts, receive, stageJob, stageWorld, throughStages, type LaterDoubles, type StageWorld } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

/** An identity the registry learns in a transaction of its own, committed: no generation moves. Its tag. */
async function learned(w: StageWorld, type: 'PERSON' | 'ORGANIZATION'): Promise<string> {
    const id = randomBytes(8).toString('hex');
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
        VALUES (${w.projectId}, ${id}, 'name', ${type}, ${commitmentOf(id)})`;
    return `[${type}_${id}]`;
}

/** The project's published generation, the newest: 0 where it published none. */
async function generationOf(w: StageWorld): Promise<number> {
    const [row] = await s.sql<{ generation: string }[]>`SELECT COALESCE((SELECT max(generation) FROM core.identity_generations WHERE project_id = ${w.projectId}), 0)::text AS generation`;
    return Number(row!.generation);
}

const published = (w: StageWorld) => s.db.transaction((tx) => publishGeneration(tx, w.projectId, []));

/** The stages' model, its schema step proposing one new type: a third stage that asks derived.mask for a type proposal, then for its records. */
function proposing(model: LaterDoubles['model']['model']): LaterDoubles['model']['model'] {
    return {
        async completeJson(call: ModelCall): Promise<unknown> {
            if (!call.caller.startsWith(SCHEMA_CALLER)) return model.completeJson(call);
            return {
                use: ['event'], create: [{
                    name: 'site_visit', standard: null, description: 'TEST A visit to a site.', succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null,
                    fields: [{ name: 'site', type: 'string', description: 'TEST The site visited.' }, { name: 'outcome', type: 'string', description: 'TEST What the visit found.' }],
                }],
            };
        },
    };
}

test('@lesson every derived masking of a version\'s later stages names the registry\'s generation its stage read: the brief at the second stage\'s, a type proposal and a records write at the third\'s, one more after a publication between the two, and none more for a name the registry learned', WAITS, async () => {
    const w = await stageWorld(s);
    const she = await learned(w, 'PERSON');
    const firm = await learned(w, 'ORGANIZATION');
    assert.equal(await published(w), 1);
    const written = await receive(s, w, { content: `TEST ${she} visited the north site for ${firm}.` });
    const doubles = laterDoubles([she, firm]);
    const two = await throughStages(s, w, written, 2, doubles);
    assert.equal((await runStageTwo(laterPorts(w, s.db, doubles), two)).kind, 'committed', 'stage 2 committed');
    await learned(w, 'PERSON');
    assert.equal(await generationOf(w), 1, 'a name the registry learns publishes nothing');
    assert.equal(await published(w), 2);
    const [three] = await claimed(s, [stageJob(written, 3)]);
    assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles), model: proposing(doubles.model.model) }, three!)).kind, 'committed', 'stage 3 committed');
    assert.deepEqual(doubles.masker.generations.map(({ call, generation }) => [call.replace(written.documentId, ''), generation]),
        [[BRIEF_CALLER, 1], [SCHEMA_CALLER, 2], [RECORDS_CALLER, 2]]);
});
