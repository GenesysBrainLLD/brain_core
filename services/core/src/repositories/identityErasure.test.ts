// A person's identities erased (identityClasses.ts, eraseIdentities), on the real database: her identities, their values, her links and
// vetoes, her rows of the relations and of every generation kept go; in each generation kept, every class she joined is taken whole --
// two types left by her cascade among them --, the classes computed again of what the project's inputs hold without her and published,
// its generation naming the mark the step moved; the audit lines of her pairs keep their act, actor and instant, her ids [REDACTED], and the
// lines of the releases that showed her keep theirs, her tags [REDACTED] once; the outcomes of the operations that name her go; every other
// row as it was; nothing written while a row of the stores still holds her. Every id is invented; needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { eraseIdentities, StoresHoldHer, writeClasses, type ClassesOperation } from './identityClasses.ts';
import { releaseAudited } from './releaseAudits.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { askedOnce, classesWorld, sessionProof, type ClassesWorld } from './testing/classesWorld.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { claimed, embedder, firstPorts, receive, stageJob, stageWorld } from './testing/stageWorld.ts';
import { classesDouble } from '../masker/testing/classesDouble.ts';

/** The masker's computation of the classes, as its double computes it on no state. */
const CLASSES = classesDouble();
/** What an erasure of the stores rewrote, for the archives' rows: none, as no step wrote any. */
const NO_SOURCES = { passages: [], writes: [] };

let s: ScratchDatabase;
const AT = Date.UTC(2026, 10, 27, 12, 0, 0);
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

// H and H2 are hers; A and B are a person's of another class she bridges; X a firm she is linked to across types; Y, Z another person.
const [A, B, H, H2, X, Y, Z] = ['0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b', '0c0c0c0c0c0c0c0c', '0c1c1c1c1c1c1c1c', '0e0e0e0e0e0e0e0e', '0f0f0f0f0f0f0f0f', '1f1f1f1f1f1f1f1f'];
const world = () => classesWorld(s, 'erasure', [[A, 'PERSON'], [B, 'PERSON'], [H, 'PERSON'], [H2, 'PERSON'], [X, 'ORGANIZATION'], [Y, 'PERSON'], [Z, 'PERSON']]);
const link = (a: string, b: string, type: string | null = null): ClassesOperation => ({ kind: 'link', pair: [a, b], type });
const veto = (a: string, b: string): ClassesOperation => ({ kind: 'veto', pair: [a, b] });
const asAdmin = async (w: ClassesWorld, operation: ClassesOperation) => writeClasses(s.db, CLASSES, await sessionProof(s, w.admin, 'admin', AT), w.projectId, operation, askedOnce(), AT + 2_000);
const hers = (w: ClassesWorld) => ({ projectId: w.projectId, tags: [`[PERSON_${H}]`, `[PERSON_${H2}]`], erasureKeys: [], pieceKeys: [] });

/** Every row of the project's identity tables and of the relations, by table, each as its text. */
async function rowsOf(projectId: string): Promise<Record<string, string[]>> {
    const out: Record<string, string[]> = {};
    for (const table of ['entity_identity', 'entity_values', 'identity_links', 'identity_vetoes', 'identity_roots', 'url_writings', 'seen_together', 'audit_logs', 'identity_operations']) {
        out[table] = (await s.sql.unsafe<{ r: string }[]>(`SELECT to_jsonb(x) - 'id' - 'occurred_at' - 'expires_at' AS r FROM core.${table} x WHERE x.project_id = $1 ORDER BY 1`, [projectId]))
            .map((row) => JSON.stringify(row.r));
    }
    return out;
}

/** A page's write of the project holding `ids`, its relations as its first stage records them. */
async function writeOf(w: ClassesWorld, ns: string, seen: readonly string[], writings: ReadonlyArray<readonly [string, string]>): Promise<void> {
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${w.projectId}, ${ns}, 'family', 's1', ${'9'.repeat(32)}, '{}')`;
    for (const id of seen) await s.sql`INSERT INTO core.seen_together (project_id, ns, entity_id) VALUES (${w.projectId}, ${ns}, ${id})`;
    for (const [writing, standsFor] of writings) await s.sql`INSERT INTO core.url_writings (project_id, ns, writing_id, stands_for) VALUES (${w.projectId}, ${ns}, ${writing}, ${standsFor})`;
}

test('her erasure reads the step\'s archives a page of rows at a time and hands each to the masker a part at a time, each part\'s rows within their bound beside what every call carries of her, and erases every row a part names', async () => {
    const w = await world();
    for (let k = 1; k <= 12; k += 1) await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${w.projectId}, ${k.toString(16).padStart(64, '0')}, ${Buffer.alloc(93, k)})`;
    const sent: Array<{ rows: number; bytes: number }> = [];
    const masker: Parameters<typeof eraseIdentities>[1] = {
        ...CLASSES,
        identityArchives: async (request) => {
            const beside = Buffer.byteLength(JSON.stringify({ ...request, keys: [], judgments: [], proposals: [] }), 'utf8');
            sent.push({ rows: request.judgments.length, bytes: Buffer.byteLength(JSON.stringify(request), 'utf8') - beside });
            return { keys: [], judgments: request.judgments.map((r) => r.key), proposals: [] };
        },
    };
    await eraseIdentities(s.db, masker, hers(w), [H], NO_SOURCES, { keep: async () => {} }, undefined, 400, 5);
    assert.ok(sent.length >= 4 && sent.every((part) => part.rows >= 1 && part.bytes <= 400), `parts of ${JSON.stringify(sent)}`);
    assert.equal(sent.reduce((n, part) => n + part.rows, 0), 12, 'each row in one part');
    const [{ n }] = await s.sql<Array<{ n: number }>>`SELECT pg_catalog.count(*)::int AS n FROM core.identity_judgments WHERE project_id = ${w.projectId}`;
    assert.equal(n, 0, 'every row a part named erased');
    // What every call carries of her and a part's bound passing what one call carries: each call within it still.
    const again = await world();
    for (let k = 1; k <= 6; k += 1) await s.sql`INSERT INTO core.identity_judgments (project_id, key, sealed) VALUES (${again.projectId}, ${k.toString(16).padStart(64, '0')}, ${Buffer.alloc(93, k)})`;
    const calls: number[] = [];
    const carried: Parameters<typeof eraseIdentities>[1] = {
        ...CLASSES,
        identityArchives: async (request) => { calls.push(Buffer.byteLength(JSON.stringify(request), 'utf8')); return { keys: [], judgments: request.judgments.map((r) => r.key), proposals: [] }; },
    };
    await eraseIdentities(s.db, carried, hers(again), [H], NO_SOURCES, { keep: async () => {} }, undefined, 4_000, 5, 700);
    assert.ok(calls.length >= 3 && calls.every((bytes) => bytes <= 700), `calls of ${JSON.stringify(calls)}`);
});

test('her identities go with every row that names them, each class she joined in every generation kept with them, and the classes are published again without her', async () => {
    const w = await world();
    // Generation 1: {A, B, H} by her links; generation 2 adds {H, X} across types, naming PERSON, and her second identity; Y and Z linked apart.
    await asAdmin(w, link(A, H));
    await asAdmin(w, link(B, H));
    await asAdmin(w, link(H, X, 'PERSON'));
    await asAdmin(w, link(H, H2));
    await asAdmin(w, link(Y, Z));
    await asAdmin(w, veto(H, Y));
    await writeOf(w, 'a'.repeat(16), [H, Y], [[H2, H]]);
    await writeOf(w, 'b'.repeat(16), [Y, Z], []);
    const before = await rowsOf(w.projectId);
    const [{ mark }] = await s.sql<{ mark: string }[]>`SELECT mark FROM core.erasure_marks WHERE project_id = ${w.projectId}`;
    let held = false;
    const done = await eraseIdentities(s.db, CLASSES, hers(w), [H, H2], NO_SOURCES, { keep: async () => { held = true; } });
    assert.equal(held, true, 'its record\'s step written in its transaction');
    const after = await rowsOf(w.projectId);
    // No row of any of these tables names her ids, but the audit lines that keep her acts' actors and instants.
    for (const [table, rows] of Object.entries(after)) {
        for (const row of rows) assert.ok(!row.includes(H) && !row.includes(H2), `${table}: ${row}`);
    }
    // Every class she joined is gone from every generation kept: no row of A, B or X stands under a root in generations 1 to 6.
    const kept = await s.sql<{ g: number; e: string; r: string }[]>`SELECT generation::int4 AS g, entity_id AS e, root_id AS r FROM core.identity_roots
        WHERE project_id = ${w.projectId} ORDER BY 1, 2`;
    assert.deepEqual(kept.filter((k) => k.g <= 6 && [A, B, X].includes(k.e)), [], 'her classes taken whole from the generations kept');
    // The classes computed again: A, B and X stand apart, two types her cascade left no class of; Y and Z stay one class.
    assert.equal(done.generation, 7);
    assert.deepEqual(kept.filter((k) => k.g === 7).map((k) => [k.e, k.r]), [[Z, Y]]);
    const [{ named }] = await s.sql<{ named: string }[]>`SELECT erasure_mark::text AS named FROM core.identity_generations WHERE project_id = ${w.projectId} AND generation = 7`;
    assert.equal(Number(named), Number(mark) + 1, 'the generation names the mark the step moved');
    // Every other row as it was: the identities, the links and the relations of the others, byte for byte.
    for (const table of ['entity_identity', 'identity_links', 'seen_together', 'url_writings', 'identity_operations']) {
        assert.deepEqual(after[table], before[table]!.filter((row) => !row.includes(H) && !row.includes(H2)), table);
    }
    assert.deepEqual([done.identities, done.auditLines, done.outcomes], [2, 5, 5]);
});

// @lesson -- red with the outcomes found by their classes alone: one that names her as a side of a link it refused kept, her id in it.
test('the outcomes that name her go, in a class or in a link they refused, each with its request\'s fingerprint; another\'s kept', async () => {
    const w = await world();
    await asAdmin(w, link(Y, Z));
    await asAdmin(w, link(Z, H));
    await asAdmin(w, veto(Y, H));
    const refusing = await asAdmin(w, link(A, Y));
    assert.deepEqual([refusing.classes.map((c) => c.members), refusing.refused.map((r) => [r.a, r.b])], [[[A, Y, Z]], [[H, Z]]], 'her id in a link refused alone');
    await asAdmin(w, veto(B, X));
    const done = await eraseIdentities(s.db, CLASSES, hers(w), [H], NO_SOURCES, { keep: async () => {} });
    const kept = await s.sql<{ outcome: { classes: Array<{ members: string[] }> } }[]>`SELECT outcome FROM core.identity_operations WHERE project_id = ${w.projectId} ORDER BY recorded_at`;
    assert.deepEqual([done.outcomes, kept.map((k) => k.outcome.classes.map((c) => c.members))], [3, [[[Y, Z]], [[B], [X]]]]);
});

test('the audit lines of her links and vetoes keep the act, its actor and its instant, her ids written [REDACTED], another\'s id kept', async () => {
    const w = await world();
    await asAdmin(w, link(A, H));
    await asAdmin(w, veto(H, Y));
    await asAdmin(w, link(Y, Z));
    const lines = async () => (await s.sql<{ action: string; actor: string; path: string }[]>`SELECT action, actor_id AS actor, target_doc_path AS path FROM core.audit_logs
        WHERE project_id = ${w.projectId} ORDER BY occurred_at, target_doc_path`).map((l) => [l.action, l.actor, l.path]);
    await eraseIdentities(s.db, CLASSES, hers(w), [H], NO_SOURCES, { keep: async () => {} });
    assert.deepEqual(await lines(), [
        ['identities_linked', w.admin, `identity_links:${A}:[REDACTED]`], ['identities_vetoed', w.admin, `identity_vetoes:[REDACTED]:${Y}`],
        ['identities_linked', w.admin, `identity_links:${Y}:${Z}`],
    ]);
});

// @lesson -- red with the releases' lines left out of her erasure: her tags in them a handle to her for as long as each line is kept, a
// year at least; and with the placeholder written again beside the one a line holds, which the line's set of tags refuses.
test('the lines of the releases that showed her tags keep who, when and where, her tags written [REDACTED] once and another\'s kept; a second erasure writes it once still; another project\'s line untouched', async () => {
    const [w, elsewhere] = [await world(), await world()];
    const released = async (project: ClassesWorld, tags: readonly string[]) => {
        const [{ incarnation }] = await s.sql<Array<{ incarnation: string }>>`SELECT incarnation_id::text AS incarnation FROM core.projects WHERE project_id = ${project.projectId}`;
        const [line] = await s.db.execute<{ id: string }>(sql`WITH line AS (${releaseAudited({ project: { id: project.projectId, incarnation: incarnation! },
            actor: { kind: 'subject', id: project.member }, releasedTo: 'edge-rest:answer', tags, destination: 'eu-model', retentionDays: 30 })}) SELECT id FROM line`);
        return line!.id;
    };
    const tag = (id: string, type = 'PERSON') => `[${type}_${id}]`;
    const ids = [await released(w, [tag(H), tag(X, 'ORGANIZATION'), tag(H2)]), await released(w, [tag(H)]), await released(w, [tag(Y)]),
        await released(w, [tag(Y), tag(H)]), await released(elsewhere, [tag(H)])];
    const lines = async () => (await s.sql<Array<{ id: string; tags: string[]; rest: string }>>`SELECT id::text, tags, (to_jsonb(r) - 'tags')::text AS rest
        FROM core.release_audits r WHERE id = ANY(${ids}::uuid[])`).reduce((byId, l) => byId.set(l.id, l), new Map<string, { tags: string[]; rest: string }>());
    const before = await lines();
    const done = await eraseIdentities(s.db, CLASSES, hers(w), [H, H2], NO_SOURCES, { keep: async () => {} });
    const after = await lines();
    assert.equal(done.releaseLines, 3);
    assert.deepEqual(ids.map((id) => after.get(id)?.tags), [[tag(X, 'ORGANIZATION'), '[REDACTED]'], ['[REDACTED]'], [tag(Y)], [tag(Y), '[REDACTED]'], [tag(H)]]);
    assert.deepEqual(ids.map((id) => after.get(id)?.rest), ids.map((id) => before.get(id)?.rest), 'who, when and where, as they were');
    // Another person erased next: a line that holds the placeholder holds it once still.
    const again = await eraseIdentities(s.db, CLASSES, { projectId: w.projectId, tags: [tag(Y)], erasureKeys: [], pieceKeys: [] }, [Y], NO_SOURCES, { keep: async () => {} });
    assert.equal(again.releaseLines, 2);
    const last = await lines();
    assert.deepEqual(ids.map((id) => last.get(id)?.tags), [[tag(X, 'ORGANIZATION'), '[REDACTED]'], ['[REDACTED]'], ['[REDACTED]'], ['[REDACTED]'], [tag(H)]]);
});

// @lesson -- red with her recipients read after the lines are written [REDACTED], of a line that showed another alone, of another project's, or not
// handed to the record (identityClasses.ts, eraseIdentities' `recipients`).
test('@lesson her erasure reads the destinations the releases that showed her went to, each day\'s once with how many, before it writes her tags [REDACTED] in their lines, and hands them to its record; a release that showed another alone, or another project\'s, counted not', async () => {
    const [w, elsewhere] = [await world(), await world()];
    const tag = (id: string) => `[PERSON_${id}]`;
    const released = async (project: ClassesWorld, tags: readonly string[], destination: string, daysAgo: number) => {
        const [{ incarnation }] = await s.sql<Array<{ incarnation: string }>>`SELECT incarnation_id::text AS incarnation FROM core.projects WHERE project_id = ${project.projectId}`;
        const [line] = await s.db.execute<{ id: string }>(sql`WITH line AS (${releaseAudited({ project: { id: project.projectId, incarnation: incarnation! },
            actor: { kind: 'subject', id: project.member }, releasedTo: 'edge-rest:answer', tags, destination, retentionDays: 30 })}) SELECT id FROM line`);
        const [{ day }] = await s.sql<Array<{ day: string }>>`UPDATE core.release_audits SET occurred_at = occurred_at - make_interval(days => ${daysAgo}) WHERE id = ${line!.id}::uuid
            RETURNING to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day`;
        return day!;
    };
    const earlier = await released(w, [tag(H)], 'eu-model', 2);
    await released(w, [tag(Y), tag(H)], 'eu-model', 2);
    const today = await released(w, [tag(H2)], 'us-model', 0);
    await released(w, [tag(Y)], 'eu-model', 0);
    await released(elsewhere, [tag(H)], 'eu-model', 0);
    let kept: unknown = null;
    const done = await eraseIdentities(s.db, CLASSES, hers(w), [H, H2], NO_SOURCES, { keep: async (_tx, _generation, recipients) => { kept = recipients; } });
    assert.deepEqual(done.recipients, [{ destination: 'eu-model', day: earlier, releases: 2 }, { destination: 'us-model', day: today, releases: 1 }]);
    assert.deepEqual(kept, done.recipients, 'handed to its record in its transaction');
    assert.equal(done.releaseLines, 3, 'the control: those lines written [REDACTED] in the same statement');
});

test('while a row of the stores still holds her, the step is refused and writes nothing, the mark left as it was', async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST [PERSON_${H}] signed.` });
    const [one] = await claimed(s, [stageJob(written, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed');
    const state = async () => [await rowsOf(w.projectId), (await s.sql`SELECT mark FROM core.erasure_marks WHERE project_id = ${w.projectId}`)[0]!.mark];
    const before = await state();
    let held = false;
    await assert.rejects(eraseIdentities(s.db, CLASSES, { projectId: w.projectId, tags: [`[PERSON_${H}]`], erasureKeys: [], pieceKeys: [] }, [H], NO_SOURCES, { keep: async () => { held = true; } }),
        (e: unknown) => e instanceof StoresHoldHer);
    assert.deepEqual([await state(), held], [before, false]);
});
