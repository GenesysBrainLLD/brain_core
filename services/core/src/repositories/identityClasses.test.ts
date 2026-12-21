// The writer of a project's identity classes (identityClasses.ts), on two connections of the real database: the first operation publishing
// the first generation; two operations of one project at once, each whole, the second computed from the first's result; one refused,
// nothing written nor published; a link then an unmerge leaving the classes as they were, the vetoes kept; a link across a veto, past a
// class's bound or across two types without one of them named, each refused by its problem; a veto refusing the links it meets, said;
// an operation under the project's erasure mark, waiting for an erasure that holds it with no lock of its own, its generation naming
// the mark; an operation asked again with its key, its outcome kept for its bound; one naming a generation that is not the current one,
// refused; the removal of an unmerge's cut, the vetoes it wrote that stand lifted. Every id is invented; needs a server.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaitsReach } from './testing/waits.ts';
import assert from 'node:assert/strict';
import type { SessionUse } from '../session/ports.ts';
import { ClassesRefused, writeClasses, type ClassesOperation } from './identityClasses.ts';
import { OPERATION_KEPT_MS } from './identityInputs.ts';
import { askedOnce, classesWorld, sessionProof, type ClassesWorld } from './testing/classesWorld.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { classesDouble } from '../masker/testing/classesDouble.ts';

/** The masker's computation of the classes, as its double computes it on no state. */
const CLASSES = classesDouble();

let s: ScratchDatabase;
const AT = Date.UTC(2026, 10, 26, 12, 0, 0);
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const [A, B, C, D, E] = ['0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b', '0c0c0c0c0c0c0c0c', '0d0d0d0d0d0d0d0d', '0e0e0e0e0e0e0e0e'];
const world = () => classesWorld(s, 'classes', [[A, 'PERSON'], [B, 'PERSON'], [C, 'PERSON'], [D, 'PERSON'], [E, 'ORGANIZATION']]);
const [F, G] = ['0f1f1f1f1f1f1f1f', '0f2f2f2f2f2f2f2f'];
const proofOf = (subject: string, use: SessionUse = 'admin') => sessionProof(s, subject, use, AT);
const link = (a: string, b: string, type: string | null = null): ClassesOperation => ({ kind: 'link', pair: [a, b], type });
const veto = (a: string, b: string): ClassesOperation => ({ kind: 'veto', pair: [a, b] });
const unmerge = (...members: string[]): ClassesOperation => ({ kind: 'unmerge', members });
const removal = (generation: number): ClassesOperation => ({ kind: 'removal', unmerge: generation });

/** Organizations of the world's project beside E, as the registry holds one. */
async function organizations(w: ClassesWorld, ...ids: string[]): Promise<void> {
    for (const id of ids) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', 'ORGANIZATION', ${id.repeat(4)})`;
    }
}

/** The operation as the world's administrator. */
async function asAdmin(w: ClassesWorld, operation: ClassesOperation) {
    return writeClasses(s.db, CLASSES, await proofOf(w.admin), w.projectId, operation, askedOnce(), AT + 2_000);
}

/** The project's published generations, and the current one's links. */
async function published(projectId: string) {
    const generations = (await s.sql`SELECT generation::pg_catalog.int4 AS g FROM core.identity_generations WHERE project_id = ${projectId} ORDER BY generation`).map((r) => r.g as number);
    const links = (await s.sql`SELECT entity_id, root_id FROM core.identity_roots WHERE project_id = ${projectId} AND generation = ${generations.at(-1) ?? 0} ORDER BY entity_id`)
        .map((r) => [r.entity_id, r.root_id]);
    return { generations, links };
}

/** The project's vetoes with their version and whether an unmerge's, and its audit lines of a removal. */
const cuts = async (projectId: string) => ({
    vetoes: (await s.sql`SELECT entity_id, other_id, input_version::pg_catalog.int4 AS v, unmerge FROM core.identity_vetoes WHERE project_id = ${projectId} ORDER BY 1, 2`)
        .map((r) => [r.entity_id, r.other_id, r.v, r.unmerge]),
    removed: (await s.sql`SELECT actor_id, target_doc_path FROM core.audit_logs WHERE project_id = ${projectId} AND action = 'identities_unmerge_removed' ORDER BY target_doc_path`)
        .map((r) => [r.actor_id, r.target_doc_path]),
});

const inputs = async (projectId: string) => ({
    vetoes: (await s.sql`SELECT entity_id, other_id, input_version::pg_catalog.int4 AS v FROM core.identity_vetoes WHERE project_id = ${projectId} ORDER BY 1, 2`).map((r) => [r.entity_id, r.other_id, r.v]),
    links: (await s.sql`SELECT entity_id, other_id, input_version::pg_catalog.int4 AS v FROM core.identity_links WHERE project_id = ${projectId} ORDER BY 1, 2`).map((r) => [r.entity_id, r.other_id, r.v]),
});

const refusedBy = (code: ClassesRefused['code']) => (e: unknown) => e instanceof ClassesRefused && e.code === code;

test('the first operation publishes the project\'s first generation: its input at the version it publishes, the classes it leaves its answer', async () => {
    const w = await world();
    assert.deepEqual(await asAdmin(w, link(B, A)), { generation: 1, classes: [{ root: A, type: 'PERSON', members: [A, B] }], refused: [] });
    assert.deepEqual(await published(w.projectId), { generations: [1], links: [[B, A]] });
    assert.deepEqual((await inputs(w.projectId)).links, [[A, B, 1]]);
    // The step asked in the input's statement, which computes the classes again with the judge.
    assert.deepEqual((await s.sql`SELECT requested::pg_catalog.int4 AS n FROM core.identity_steps WHERE project_id = ${w.projectId}`).map((r) => r.n), [1]);
    await asAdmin(w, veto(A, C));
    assert.deepEqual((await s.sql`SELECT requested::pg_catalog.int4 AS n FROM core.identity_steps WHERE project_id = ${w.projectId}`).map((r) => r.n), [2], 'one more an operation');
});

/** Resolves once `n` backends of this suite's database wait on a lock. */
const waiting = (t: TestContext, n: number) => heldWaitsReach(t, s.sql, s.name, n, 'an operation');

test('two operations of one project at once are each whole, on their own connections: the second, after the first\'s commit, computed from its result', { timeout: 30_000 }, async (t) => {
    const w = await world();
    const proof = await proofOf(w.admin);
    let both!: Promise<Array<Awaited<ReturnType<typeof writeClasses>>>>;
    // The project's lock of identities held by a third connection until both operations wait on it, before either reads.
    await s.sql.begin(async (held) => {
        await held`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(pg_catalog.json_build_array('identity', ${w.projectId}::pg_catalog.text)::pg_catalog.text, 0))`;
        both = Promise.all([writeClasses(s.db, CLASSES, proof, w.projectId, link(A, B), askedOnce(), AT + 2_000), writeClasses(s.db, CLASSES, proof, w.projectId, link(B, C), askedOnce(), AT + 2_000)]);
        both.catch(() => {});
        await waiting(t, 2);
    });
    const answers = await both;
    const [first, second] = [...answers].sort((x, y) => x.generation - y.generation);
    assert.deepEqual([first!.generation, second!.generation], [1, 2]);
    assert.equal(first!.classes.length, 1);
    assert.equal(first!.classes[0]!.members.length, 2, 'the first: its own link alone');
    assert.deepEqual(second!.classes, [{ root: A, type: 'PERSON', members: [A, B, C] }], 'the second: its link and the first\'s');
    assert.deepEqual((await published(w.projectId)).links, [[B, A], [C, A]]);
});

/** Whether the project's lock of identities is free: taken at once by another connection, and let go. */
const lockFree = async (projectId: string) => (await s.sql.begin((other) => other<{ taken: boolean }[]>`SELECT pg_catalog.pg_try_advisory_xact_lock(
    pg_catalog.hashtextextended(pg_catalog.json_build_array('identity', ${projectId}::pg_catalog.text)::pg_catalog.text, 0)) AS taken`))[0]!.taken;

test('an operation waits for an erasure that holds the project\'s mark, holding no lock of identities, and reads its inputs after its commit', { timeout: 30_000 }, async (t) => {
    const w = await world();
    const proof = await proofOf(w.admin);
    let pending!: Promise<unknown>;
    // The erasure moves the mark, as each does first, and takes an identity of the pair; the operation begins while it holds both.
    await s.sql.begin(async (erasure) => {
        await erasure`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${w.projectId}`;
        await erasure`DELETE FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${B}`;
        pending = writeClasses(s.db, CLASSES, proof, w.projectId, link(A, B), askedOnce(), AT + 2_000);
        pending.catch(() => {});
        await waiting(t, 1);
        assert.equal(await lockFree(w.projectId), true, 'while it waits on the mark, the operation holds no lock an erasure would wait for');
    });
    await assert.rejects(pending, refusedBy('identity_not_found'), 'its inputs read after the erasure, which took the identity');
    assert.deepEqual([await published(w.projectId), await inputs(w.projectId)], [{ generations: [], links: [] }, { vetoes: [], links: [] }]);
});

// @lesson -- red with an operation that writes a veto holding the mark FOR SHARE, as a link's does: a write's hold of the mark, and a stage's,
// would pass it while it computes, and read none of the veto it publishes (sealedIngestFacts.ts, erasureMarkHeld).
test('@lesson an operation that writes a veto holds the project\'s mark alone to its commit, a veto\'s and an unmerge\'s; a link\'s and a removal\'s share it with the writers', { timeout: 30_000 }, async () => {
    const w = await world();
    const probes: string[] = [];
    // The mark as a writer holds it, FOR SHARE NOWAIT, on another connection, while the operation is at its masker's call.
    const probing = { identityClasses: async (...args: Parameters<typeof CLASSES.identityClasses>) => {
        try {
            await s.sql.begin(async (tx) => tx`SELECT mark FROM core.erasure_marks WHERE project_id = ${w.projectId} FOR SHARE NOWAIT`);
            probes.push('shared');
        } catch (error) {
            if ((error as { code?: string }).code !== '55P03') throw error;
            probes.push('alone');
        }
        return CLASSES.identityClasses(...args);
    }, identityStage: CLASSES.identityStage };
    const as = async (operation: ClassesOperation) => writeClasses(s.db, probing, await proofOf(w.admin), w.projectId, operation, askedOnce(), AT + 2_000);
    await as(link(D, B));
    await as(veto(A, C));
    const cut = (await as(unmerge(D))).generation;
    await as(removal(cut));
    assert.deepEqual(probes, ['shared', 'alone', 'alone', 'shared']);
});

test('a generation names the erasure mark its writer held, as a stage\'s transition names it', async () => {
    const w = await world();
    await s.sql`UPDATE core.erasure_marks SET mark = mark + 3 WHERE project_id = ${w.projectId}`;
    await asAdmin(w, link(A, B));
    await s.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${w.projectId}`;
    await asAdmin(w, link(B, C));
    assert.deepEqual((await s.sql`SELECT generation::pg_catalog.int4 AS g, erasure_mark::pg_catalog.int4 AS mark FROM core.identity_generations
        WHERE project_id = ${w.projectId} ORDER BY generation`).map((r) => [r.g, r.mark]), [[1, 3], [2, 4]]);
});

test('an operation refused publishes nothing and writes nothing: a link across a veto, by its problem', async () => {
    const w = await world();
    await asAdmin(w, veto(A, C));
    await asAdmin(w, link(A, B));
    const before = [await published(w.projectId), await inputs(w.projectId)];
    await assert.rejects(asAdmin(w, link(B, C)), refusedBy('link_across_veto'));
    assert.deepEqual([await published(w.projectId), await inputs(w.projectId)], before);
});

test('a link then an unmerge leave the classes as they were, the vetoes between every pair of the unmerge\'s two parts kept', async () => {
    const w = await world();
    await asAdmin(w, link(A, B));
    assert.deepEqual((await asAdmin(w, link(B, C))).classes, [{ root: A, type: 'PERSON', members: [A, B, C] }]);
    const parted = await asAdmin(w, unmerge(A));
    assert.deepEqual(parted.classes, [{ root: A, type: 'PERSON', members: [A] }, { root: B, type: 'PERSON', members: [B, C] }]);
    assert.deepEqual(await inputs(w.projectId), { vetoes: [[A, B, 3], [A, C, 3]], links: [[B, C, 2]] }, 'the link between the two parts taken out, a veto a pair');
    const last = await asAdmin(w, unmerge(C));
    assert.deepEqual([last.classes.map((c) => c.members), (await published(w.projectId)).links], [[[B], [C]], []], 'the classes as before the links');
    assert.deepEqual((await inputs(w.projectId)).vetoes, [[A, B, 3], [A, C, 3], [B, C, 4]], 'the vetoes kept, each at its version');
    await assert.rejects(asAdmin(w, unmerge(A)), refusedBy('not_one_class'), 'an identity of no class');
    await asAdmin(w, link(A, D));
    await assert.rejects(asAdmin(w, unmerge(A, D)), refusedBy('not_one_class'), 'a class whole is no part of it');
    await assert.rejects(asAdmin(w, unmerge(A, B)), refusedBy('not_one_class'), 'members of two classes');
});

test('a veto that meets the links of a class refuses the one of them that would hold it, said in its answer', async () => {
    const w = await world();
    await asAdmin(w, link(A, B));
    await asAdmin(w, link(B, C));
    const vetoed = await asAdmin(w, veto(A, C));
    assert.deepEqual(vetoed.classes, [{ root: A, type: 'PERSON', members: [A, B] }, { root: C, type: 'PERSON', members: [C] }]);
    assert.deepEqual(vetoed.refused, [{ a: B, b: C, version: 2, why: 'veto' }]);
    assert.deepEqual((await published(w.projectId)).links, [[B, A]]);
});

test('a link across two types names the class\'s type, one of the two; none, or a third, is refused by its problem', async () => {
    const w = await world();
    await assert.rejects(asAdmin(w, link(A, E)), refusedBy('link_type'));
    await assert.rejects(asAdmin(w, link(A, E, 'LOCATION')), refusedBy('link_type'));
    await assert.rejects(asAdmin(w, link(A, B, 'ORGANIZATION')), refusedBy('link_type'), 'one type: none named, or its own');
    assert.deepEqual((await asAdmin(w, link(A, E, 'ORGANIZATION'))).classes, [{ root: A, type: 'ORGANIZATION', members: [A, E] }]);
    await assert.rejects(asAdmin(w, link(B, A)), refusedBy('link_type'), 'a person beside a class of organizations: across two types');
});

test('a link past a class of 257 identities is refused by its problem, and one that makes it 257 is not', { timeout: 60_000 }, async () => {
    const w = await world();
    const many = Array.from({ length: 256 }, (_, i) => (0x1000 + i).toString(16).padStart(16, '0'));
    for (const id of many) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    }
    // A class of 256 linked by hand, written as the writer writes its rows, each at the generation it published.
    for (const [i, id] of many.slice(1).entries()) {
        await s.sql`INSERT INTO core.identity_links (project_id, entity_id, other_id, linked_by, linked_at, input_version) VALUES (${w.projectId}, ${many[0]!}, ${id}, ${w.admin}, now(), ${i + 1})`;
    }
    await s.sql`INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark) VALUES (${w.projectId}, ${many.length - 1}, now(), 0)`;
    assert.equal((await asAdmin(w, link(many[0]!, A))).classes[0]!.members.length, 257);
    await assert.rejects(asAdmin(w, link(many[0]!, B)), refusedBy('class_too_large'));
    assert.equal((await published(w.projectId)).links.length, 256);
});

test('an identity of another project or of none is refused by its problem, and a caller who administers nothing writes nothing', async () => {
    const w = await world();
    const other = await classesWorld(s, 'elsewhere', [['0f0f0f0f0f0f0f0f', 'PERSON']]);
    await assert.rejects(asAdmin(w, link(A, '0f0f0f0f0f0f0f0f')), refusedBy('identity_not_found'), 'another project\'s');
    await assert.rejects(asAdmin(w, veto(A, 'ffffffffffffffff')), refusedBy('identity_not_found'), 'none');
    await assert.rejects(writeClasses(s.db, CLASSES, await proofOf(w.member), w.projectId, link(A, B), askedOnce(), AT + 2_000),
        (e: unknown) => e instanceof ClassesRefused && e.code === 'caller' && e.caller?.session !== null && e.caller?.administers === false, 'a member');
    await assert.rejects(writeClasses(s.db, CLASSES, await proofOf(other.admin), w.projectId, link(A, B), askedOnce(), AT + 2_000), refusedBy('caller'), 'another project\'s administrator');
    assert.deepEqual([await published(w.projectId), await inputs(w.projectId)], [{ generations: [], links: [] }, { vetoes: [], links: [] }]);
});

// @lesson -- red without the key's read (identityClasses.ts, foundAgain): an operation asked again with its key written again, at a version
// of its own; red without its caller read again with it: a caller whose grant ended handed the outcome; red keyed by the project alone.
test('an operation asked again with its key: its first outcome, nothing written or published, the classes moved since; another request under it refused; the key another administrator\'s own; a caller who may no longer refused as such', async () => {
    const w = await world();
    const proof = await proofOf(w.admin);
    const asked = askedOnce();
    const first = await writeClasses(s.db, CLASSES, proof, w.projectId, link(A, B), asked, AT + 2_000);
    await asAdmin(w, link(B, C));
    const before = [await published(w.projectId), await inputs(w.projectId)];
    assert.deepEqual(await writeClasses(s.db, CLASSES, proof, w.projectId, link(A, B), asked, AT + 2_000), { ...first, repeated: true }, 'its first outcome');
    await assert.rejects(writeClasses(s.db, CLASSES, proof, w.projectId, veto(A, B), { ...asked, fingerprint: askedOnce().fingerprint }, AT + 2_000), refusedBy('idempotency_key_reused'));
    assert.deepEqual([await published(w.projectId), await inputs(w.projectId)], before, 'nothing written or published');
    const owners = await writeClasses(s.db, CLASSES, await proofOf(w.owner), w.projectId, veto(C, D), asked, AT + 2_000);
    assert.deepEqual([owners.generation, owners.repeated], [3, undefined], 'the owner\'s operation under the same key, the owner\'s own');
    await s.sql`UPDATE core.project_admins SET revoked_at = now(), revoked_by = ${w.owner} WHERE project_id = ${w.projectId} AND subject = ${w.admin}`;
    await assert.rejects(writeClasses(s.db, CLASSES, proof, w.projectId, link(A, B), asked, AT + 2_000),
        (e: unknown) => e instanceof ClassesRefused && e.code === 'caller' && e.caller?.session !== null && e.caller?.administers === false, 'its grant ended');
});

test('the generation an operation names is the project\'s current one, 0 while none is published: another refused before anything else of the request, nothing written', async () => {
    const w = await world();
    const proof = await proofOf(w.admin);
    await assert.rejects(writeClasses(s.db, CLASSES, proof, w.projectId, link(A, B), askedOnce(1), AT + 2_000), refusedBy('generation_moved'), 'none published');
    assert.equal((await writeClasses(s.db, CLASSES, proof, w.projectId, link(A, B), askedOnce(0), AT + 2_000)).generation, 1);
    await assert.rejects(writeClasses(s.db, CLASSES, proof, w.projectId, veto(A, 'ffffffffffffffff'), askedOnce(0), AT + 2_000), refusedBy('generation_moved'), 'before an identity of none');
    await assert.rejects(writeClasses(s.db, CLASSES, proof, w.projectId, unmerge(B), askedOnce(2), AT + 2_000), refusedBy('generation_moved'), 'a generation to come');
    assert.deepEqual([await published(w.projectId), await inputs(w.projectId)], [{ generations: [1], links: [[B, A]] }, { vetoes: [], links: [[A, B, 1]] }]);
});

// @lesson -- red with a removal lifting every veto of its version, a veto said of the pair since among them, or with a veto asked on an
// unmerge's pair writing nothing (identityClasses.ts, `vetoed`): the administrator's own veto lifted with the cut.
test('the removal of an unmerge\'s cut lifts the vetoes it wrote that still stand, an audit line each, and a link across the cut holds again; one said again as a veto stays; the classes computed again', async () => {
    const w = await world();
    await asAdmin(w, link(A, B));
    await asAdmin(w, link(B, C));
    assert.deepEqual((await asAdmin(w, unmerge(C))).classes.map((c) => c.members), [[A, B], [C]]);
    await assert.rejects(asAdmin(w, link(B, C)), refusedBy('link_across_veto'), 'the cut refuses a link across it');
    const lifted = await asAdmin(w, removal(3));
    assert.deepEqual([lifted.generation, lifted.classes.map((c) => c.members)], [4, [[A, B], [C]]], 'the classes of its vetoes\' identities: the links it took out stay out');
    assert.deepEqual(await cuts(w.projectId), { vetoes: [], removed: [[w.admin, `identity_vetoes:${A}:${C}`], [w.admin, `identity_vetoes:${B}:${C}`]] });
    assert.deepEqual((await asAdmin(w, link(B, C))).classes, [{ root: A, type: 'PERSON', members: [A, B, C] }], 'a link across the cut holds');
    const v = await world();
    await asAdmin(v, link(A, B));
    await asAdmin(v, link(B, C));
    await asAdmin(v, unmerge(C));
    assert.deepEqual((await asAdmin(v, veto(A, C))).generation, 4, 'a veto asked on the cut\'s pair, written');
    await asAdmin(v, removal(3));
    assert.deepEqual((await cuts(v.projectId)).vetoes, [[A, C, 4, false]], 'the veto said since stays, the administrator\'s own');
    await assert.rejects(asAdmin(v, link(B, C)), refusedBy('link_across_veto'));
});

// @lesson -- red with the removal of a cut none of whose vetoes stands publishing a generation, or with a veto's generation lifting its
// veto (the vetoes told by their version alone): a removal asked again, or of an operation that wrote no cut, answered as done.
test('a removal of an unmerge none of whose vetoes stands is refused unmerge_not_found, nothing written: its vetoes lifted, replaced by a link, or no unmerge\'s', async () => {
    const w = await world();
    await asAdmin(w, link(A, B));
    await asAdmin(w, unmerge(B));
    await asAdmin(w, link(A, B));
    await asAdmin(w, veto(C, D));
    const before = [await published(w.projectId), await inputs(w.projectId)];
    for (const [generation, what] of [[2, 'its veto replaced by a link'], [1, 'a link\'s generation'], [4, 'a veto\'s generation'], [9, 'a generation to come']] as const) {
        await assert.rejects(asAdmin(w, removal(generation)), refusedBy('unmerge_not_found'), what);
    }
    assert.deepEqual([await published(w.projectId), await inputs(w.projectId)], before);
    await asAdmin(w, unmerge(B));
    await asAdmin(w, removal(5));
    await assert.rejects(asAdmin(w, removal(5)), refusedBy('unmerge_not_found'), 'asked again under another key');
});

// @lesson -- red with the outcomes deleted at a read, by their project's age alone, or never: one past its bound found again after the next
// record, another project's taken with it, or the table growing.
test('an outcome is kept OPERATION_KEPT_MS from its record: deleted past it by the statement that records the project\'s next, found again until then', async () => {
    const w = await world();
    const other = await world();
    const proof = await proofOf(w.admin);
    const [old, recent] = [askedOnce(), askedOnce()];
    await writeClasses(s.db, CLASSES, proof, w.projectId, link(A, B), old, AT + 2_000);
    await writeClasses(s.db, CLASSES, proof, w.projectId, link(B, C), recent, AT + 2_000);
    await asAdmin(other, link(A, B));
    const aged = (digest: string | null, projectId: string, ms: number) => s.sql`UPDATE core.identity_operations SET recorded_at = now() - ${ms} * interval '1 millisecond'
        WHERE project_id = ${projectId} AND (${digest}::text IS NULL OR idempotency_key_digest = ${digest})`;
    await aged(old.keyDigest, w.projectId, OPERATION_KEPT_MS + 1_000);
    await aged(recent.keyDigest, w.projectId, OPERATION_KEPT_MS - 60_000);
    await aged(null, other.projectId, OPERATION_KEPT_MS + 1_000);
    const kept = async (projectId: string) => (await s.sql`SELECT idempotency_key_digest AS k FROM core.identity_operations WHERE project_id = ${projectId} ORDER BY recorded_at`).map((r) => r.k);
    assert.equal((await writeClasses(s.db, CLASSES, proof, w.projectId, link(A, B), old, AT + 2_000)).repeated, true, 'past its bound, found again until a record');
    const next = askedOnce();
    await writeClasses(s.db, CLASSES, proof, w.projectId, veto(C, D), next, AT + 2_000);
    assert.deepEqual(await kept(w.projectId), [recent.keyDigest, next.keyDigest], 'the next record deleted the one past its bound alone');
    assert.equal((await kept(other.projectId)).length, 1, 'another project\'s kept until its own next record');
});

// @lesson -- red with an input the state holds written again at a version of its own (identityClasses.ts, `vetoed` and `holds`), with
// the type checked before what stands, with none asked where a type stands written as none, or with a link the classes refuse where it
// stands kept there: a link moved to the end of the order, a link whose type rested on it refused, the type an unmerge needs lost.
test('an input asked again for what stands writes nothing and publishes the same classes: a link asked with its type or none, one a later link\'s type rests on, one in force beside a veto; a link the classes refuse where it stands is a new input, last', async () => {
    const w = await world();
    await asAdmin(w, link(A, E, 'PERSON'));
    const three = await asAdmin(w, link(E, B));
    assert.deepEqual(three.classes, [{ root: A, type: 'PERSON', members: [A, B, E] }], 'the organization linked as a person, then a person linked to it');
    const before = await inputs(w.projectId);
    const again = await asAdmin(w, link(A, E, 'PERSON'));
    assert.deepEqual([again.generation, again.classes, again.refused], [3, three.classes, []], 'asked again, the same classes, published');
    assert.deepEqual((await asAdmin(w, link(E, A))).classes, three.classes, 'and with none named, its type kept');
    assert.deepEqual(await inputs(w.projectId), before, 'nothing written: the link where it stands');
    // A person linked as such to an organization, their class then made one of organizations: asked again as it stands, and the type kept
    // is the one the unmerge of the second organization leaves them.
    const x = await world();
    await organizations(x, F);
    await asAdmin(x, link(A, E, 'PERSON'));
    const retyped = await asAdmin(x, link(A, F, 'ORGANIZATION'));
    assert.deepEqual(retyped.classes, [{ root: A, type: 'ORGANIZATION', members: [A, E, F] }]);
    const said = await inputs(x.projectId);
    assert.deepEqual((await asAdmin(x, link(E, A, 'PERSON'))).classes, retyped.classes, 'asked again as it stands, its sides now of one type');
    assert.deepEqual((await asAdmin(x, link(E, A))).classes, retyped.classes, 'and with none named');
    assert.deepEqual(await inputs(x.projectId), said, 'nothing written');
    assert.deepEqual((await asAdmin(x, unmerge(F))).classes, [{ root: A, type: 'PERSON', members: [A, E] }, { root: F, type: 'ORGANIZATION', members: [F] }]);
    const v = await world();
    await asAdmin(v, link(A, B));
    await asAdmin(v, link(B, C));
    await asAdmin(v, veto(A, C));
    const held = await inputs(v.projectId);
    const inForce = await asAdmin(v, link(A, B));
    assert.deepEqual([inForce.classes.map((c) => c.members), inForce.refused.map((r) => [r.a, r.b, r.why])], [[[A, B]], [[B, C, 'veto']]], 'a link in force, the one the veto refused said');
    await assert.rejects(asAdmin(v, link(B, C)), refusedBy('link_across_veto'), 'a link the classes refuse where it stands, refused again last');
    assert.deepEqual((await asAdmin(v, veto(A, C))).classes.map((c) => c.members), [[A, B], [C]], 'a veto asked again');
    assert.deepEqual(await inputs(v.projectId), held, 'nothing written by any of them');
    assert.deepEqual((await asAdmin(v, unmerge(B))).classes.map((c) => c.members), [[A], [B, C]], 'B parted from A, its link with C holding again');
    assert.deepEqual((await asAdmin(v, unmerge(B))).classes.map((c) => c.members), [[B], [C]], 'an unmerge asked again parts B from the class it is in by then');
    // A link of two organizations the classes refuse where it stands, the person of their class alone again: asked again, written last,
    // where it holds.
    const z = await world();
    await organizations(z, F, G);
    await asAdmin(z, link(A, E, 'ORGANIZATION'));
    await asAdmin(z, link(A, F));
    assert.deepEqual((await asAdmin(z, veto(A, E))).refused.map((r) => [r.a, r.b, r.why]), [[A, F, 'type']], 'the person alone again: across two types, none named');
    await asAdmin(z, link(A, G, 'ORGANIZATION'));
    assert.deepEqual((await asAdmin(z, link(A, F))).classes, [{ root: A, type: 'ORGANIZATION', members: [A, F, G] }], 'asked again: a new input, last, where it holds');
});

// @lesson -- red with a type named within one type written as none (identityClasses.ts, a new input's type), or with a link's sides read
// with its pair's own input: a person and an organization linked as persons while they were of one class come apart when its third
// member is unmerged, and a link asked with the other of its two types is refused.
test('a link is written with the type it names, so that it holds where its sides come to be of two types; asked with the other of its two, it is a new input, last, the class\'s type its', async () => {
    const w = await world();
    await organizations(w, F);
    await asAdmin(w, link(A, F, 'PERSON'));
    await asAdmin(w, link(F, E, 'PERSON'));
    assert.deepEqual((await asAdmin(w, link(A, E, 'PERSON'))).classes, [{ root: A, type: 'PERSON', members: [A, E, F] }], 'a link within one class, of one type');
    const parted = await asAdmin(w, unmerge(F));
    assert.deepEqual([parted.classes, parted.refused], [[{ root: A, type: 'PERSON', members: [A, E] }, { root: F, type: 'ORGANIZATION', members: [F] }], []],
        'its third member unmerged: the person and the organization linked as persons hold');
    const y = await world();
    await asAdmin(y, link(A, E, 'PERSON'));
    const other = await asAdmin(y, link(E, A, 'ORGANIZATION'));
    assert.deepEqual([other.classes, (await inputs(y.projectId)).links], [[{ root: A, type: 'ORGANIZATION', members: [A, E] }], [[A, E, 2]]]);
});

// @lesson -- red with a type a link named kept where its two sides agree (classes.ts, the manual links): two organizations linked as
// persons while a person was of their class come apart when the person leaves.
test('a link across two types names the class\'s type only while they are two: the person unmerged from two organizations linked as persons, their link holds, of their own type', async () => {
    const w = await world();
    await organizations(w, F);
    await asAdmin(w, link(A, E, 'PERSON'));
    await assert.rejects(asAdmin(w, link(E, F)), refusedBy('link_type'), 'the organization of a person\'s class and another: across two types');
    assert.deepEqual((await asAdmin(w, link(E, F, 'PERSON'))).classes, [{ root: A, type: 'PERSON', members: [A, E, F] }]);
    const parted = await asAdmin(w, unmerge(A));
    assert.deepEqual([parted.classes, parted.refused], [[{ root: A, type: 'PERSON', members: [A] }, { root: E, type: 'ORGANIZATION', members: [E, F] }], []]);
    assert.deepEqual((await asAdmin(w, link(E, F))).classes, [{ root: E, type: 'ORGANIZATION', members: [E, F] }], 'asked again of one type: none named, it stands');
});
