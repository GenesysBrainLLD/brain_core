// A project's inputs of its identities' classes (identityInputs.ts), on the real database: a veto and a manual link on one pair never
// standing together, the newer replacing the older, each row with who said it, when and its version; an unmerge's vetoes marked so, a
// veto said of the pair clearing it, the vetoes a removal lifts deleted; the read of every input with the types its identities were saved
// under; a deleted identity taking the rows that name it, as either of the pair; a write conditioned on its administrator, a line of audit
// a row it wrote and none for a write that wrote nothing. Every id is invented; needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { SessionProof, SessionUse } from '../session/ports.ts';
import { INGEST_JOBS_RETENTION_MS } from '../worker/ingestWorker.ts';
import { OPERATION_KEPT_MS, readIdentityInputs, writeIdentityInputs, type InputsWrite } from './identityInputs.ts';
import { askedOnce, classesWorld, sessionProof } from './testing/classesWorld.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
const AT = Date.UTC(2026, 10, 26, 12, 0, 0);
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const [A, B, C] = ['0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b', '0c0c0c0c0c0c0c0c'];
const inputsWorld = () => classesWorld(s, 'inputs', [[A, 'PERSON'], [B, 'PERSON'], [C, 'ORGANIZATION']]);
const session = (subject: string, use: SessionUse = 'admin') => sessionProof(s, subject, use, AT);

const write = (proof: SessionProof, projectId: string, w: InputsWrite, version: number) =>
    s.db.transaction((tx) => writeIdentityInputs(tx, proof, projectId, w, AT + 2_000, version, { ...askedOnce(), outcome: { generation: version } }));
const veto = (a: string, b: string): InputsWrite => ({ action: 'identities_vetoed', vetoes: [[a, b]], link: null, lifted: [] });
const link = (a: string, b: string, type: string | null = null): InputsWrite => ({ action: 'identities_linked', vetoes: [], link: { pair: [a, b], type }, lifted: [] });

/** Every row of the two tables for a project, and its audit lines of identities, in order. */
async function rows(projectId: string) {
    const vetoes = await s.sql`SELECT entity_id, other_id, vetoed_by, vetoed_at, input_version::pg_catalog.int4 AS v FROM core.identity_vetoes WHERE project_id = ${projectId} ORDER BY 1, 2`;
    const links = await s.sql`SELECT entity_id, other_id, class_type, linked_by, linked_at, input_version::pg_catalog.int4 AS v FROM core.identity_links WHERE project_id = ${projectId} ORDER BY 1, 2`;
    const audit = await s.sql`SELECT action, actor_id, target_collection, target_doc_path FROM core.audit_logs WHERE project_id = ${projectId} AND action LIKE 'identities_%' ORDER BY occurred_at, target_doc_path`;
    return { vetoes: [...vetoes], links: [...links], audit: audit.map((r) => [r.action, r.actor_id, r.target_doc_path]) };
}

test('a veto and a manual link on one pair never stand together: the newer replaces the older, each with who said it, when and its version', async () => {
    const w = await inputsWorld();
    const proof = await session(w.admin);
    assert.equal((await write(proof, w.projectId, link(A, B), 1)).written, 1);
    assert.deepEqual((await rows(w.projectId)).links, [{ entity_id: A, other_id: B, class_type: null, linked_by: w.admin, linked_at: new Date(AT + 2_000), v: 1 }]);
    await write(proof, w.projectId, veto(A, B), 2);
    const vetoed = await rows(w.projectId);
    assert.deepEqual([vetoed.links, vetoed.vetoes], [[], [{ entity_id: A, other_id: B, vetoed_by: w.admin, vetoed_at: new Date(AT + 2_000), v: 2 }]], 'the veto, newer, replaced the link');
    await write(proof, w.projectId, link(A, C, 'PERSON'), 3);
    await write(proof, w.projectId, link(A, B), 4);
    const relinked = await rows(w.projectId);
    assert.deepEqual([relinked.vetoes, relinked.links.map((r) => [r.other_id, r.class_type, r.v])], [[], [[B, null, 4], [C, 'PERSON', 3]]], 'the link, newer, replaced the veto');
    assert.deepEqual(relinked.audit.map(([action]) => action), ['identities_linked', 'identities_vetoed', 'identities_linked', 'identities_linked']);
});

test('the read gives every input of the project in the state\'s order, the type each identity was saved under and the next version', async () => {
    const w = await inputsWorld();
    const proof = await session(w.admin);
    await s.sql`INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark) VALUES (${w.projectId}, 6, now(), 0)`;
    await write(proof, w.projectId, { action: 'identities_unmerged', vetoes: [[A, C], [B, C]], link: null, lifted: [] }, 5);
    await write(proof, w.projectId, link(A, B), 6);
    const read = await s.db.transaction((tx) => readIdentityInputs(tx, w.projectId, [C, 'ffffffffffffffff']));
    assert.deepEqual(read.vetoes, [{ a: A, b: C, version: 5, unmerge: true }, { a: B, b: C, version: 5, unmerge: true }]);
    assert.deepEqual(read.links, [{ a: A, b: B, version: 6, type: null }]);
    assert.deepEqual(Object.fromEntries(read.types), { [A]: 'PERSON', [B]: 'PERSON', [C]: 'ORGANIZATION' }, 'an id the project holds no identity under has no type');
    assert.equal(read.version, 7, 'the generation the next operation publishes');
});

// @lesson -- red with an unmerge's vetoes unmarked, a veto said of their pair keeping the mark, or a removal deleting another pair: the cut
// told from an administrator's veto by nothing, a veto asked again lifted with the unmerge, or a removal taking more than it names.
test('an unmerge\'s vetoes are marked so and a veto said of the pair clears the mark; a removal deletes the vetoes it lifts, an audit line each, by its remover', async () => {
    const w = await inputsWorld();
    const proof = await session(w.admin);
    await write(proof, w.projectId, { action: 'identities_unmerged', vetoes: [[A, B], [A, C]], link: null, lifted: [] }, 1);
    await write(proof, w.projectId, veto(A, C), 2);
    const marked = async () => (await s.sql`SELECT entity_id, other_id, input_version::pg_catalog.int4 AS v, unmerge FROM core.identity_vetoes
        WHERE project_id = ${w.projectId} ORDER BY 1, 2`).map((r) => [r.entity_id, r.other_id, r.v, r.unmerge]);
    assert.deepEqual(await marked(), [[A, B, 1, true], [A, C, 2, false]], 'the veto said of A and C, the administrator\'s own');
    const owner = await session(w.owner);
    assert.equal((await write(owner, w.projectId, { action: 'identities_unmerge_removed', vetoes: [], link: null, lifted: [[A, B]] }, 3)).written, 1);
    assert.deepEqual(await marked(), [[A, C, 2, false]]);
    assert.deepEqual((await rows(w.projectId)).audit, [
        ['identities_unmerged', w.admin, `identity_vetoes:${A}:${B}`], ['identities_unmerged', w.admin, `identity_vetoes:${A}:${C}`],
        ['identities_vetoed', w.admin, `identity_vetoes:${A}:${C}`], ['identities_unmerge_removed', w.owner, `identity_vetoes:${A}:${B}`],
    ]);
});

test('a deleted identity takes the inputs that name it, as the smaller of the pair or as the other', async () => {
    const w = await inputsWorld();
    const proof = await session(w.admin);
    await write(proof, w.projectId, veto(A, C), 1);
    await write(proof, w.projectId, link(B, C, 'PERSON'), 2);
    await write(proof, w.projectId, link(A, B), 3);
    await s.sql`DELETE FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${C}`;
    const left = await rows(w.projectId);
    assert.deepEqual([left.vetoes.length, left.links.map((r) => [r.entity_id, r.other_id])], [0, [[A, B]]]);
});

test('an operation\'s outcome is kept as long as a finished job answers its key', () => {
    assert.equal(OPERATION_KEPT_MS, INGEST_JOBS_RETENTION_MS);
});

test('a write is its administrator\'s: a member, a data plane\'s session or another project\'s administrator writes nothing and audits nothing', async () => {
    const w = await inputsWorld();
    const other = await inputsWorld();
    for (const [who, proof] of [['a member', await session(w.member)], ['a data session', await session(w.admin, 'data')], ['another project\'s', await session(other.admin)]] as const) {
        const done = await write(proof, w.projectId, link(A, B), 1);
        assert.equal(done.written, 0, who);
        assert.ok(done.caller.session === null || !done.caller.administers || done.caller.session.use !== 'admin', who);
    }
    assert.deepEqual(await rows(w.projectId), { vetoes: [], links: [], audit: [] });
    const [{ outcomes }] = await s.sql<Array<{ outcomes: number }>>`SELECT count(*)::int AS outcomes FROM core.identity_operations WHERE project_id = ${w.projectId}`;
    assert.equal(outcomes, 0, 'and records no outcome');
});
