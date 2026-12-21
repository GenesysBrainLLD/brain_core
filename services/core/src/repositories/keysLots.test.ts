// The keys of a project's texts and its administrators' texts read in lots and handed in parts (erasureMaterial.ts, keptOf): a check of the names a
// project keeps, on a table past one lot -- each of its rows holding a name's key and a piece's of its own --, reads it by its key KEY_LOT_ROWS rows
// a statement and hands its keys to the masker in parts of STEP_PART_BYTES at the most, filled across lots, every part whatever an earlier one held;
// the name whose key only its second lot holds is kept, one no key holds goes; and a keeping sends the same calls and makes the same statements
// whether an administrator's text, the first lot, the last lot or nothing holds a name, the masker answering once. The masker is a double that
// keeps a name where a key or a text its parts carried is that name's (untold.ts, keptBy). Every value is invented. Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { MASKER_CALL_MAX_BYTES, STEP_PART_BYTES, type ErasureKeepAnswer } from '../../../../packages/masker-wire/src/index.ts';
import { DESCRIPTION_MAX } from '../../../../packages/surface/src/schemas/projects.ts';
import { keptBy, keptRow, type KeepAsked } from '../masker/testing/untold.ts';
import { INGEST_QUEUE_BATCH } from '../worker/ingestWorker.ts';
import { DELETION_KEPT_MS, purgeSpaceStep } from './deletions.ts';
import { KEY_LOT_ROWS, checkKept, takeSpaceValues, type KeepNames } from './erasureMaterial.ts';
import { inTransaction } from './postgresError.ts';
import { blobUnder } from './testing/maskedJob.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { stageWorld, type StageWorld } from './testing/stageWorld.ts';
import { statementLog } from './testing/statementLog.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const WAITS = { timeout: 300_000 };
/** A key of row `n`, a name's or a piece's: its kind and 64 hex digits of its number. */
const keyOf = (kind: 'ek1' | 'ec1', n: number): string => `${kind}_${n.toString(16).padStart(64, '0')}`;
// H, whose key only a row of the table's second lot holds; G, whose key no row holds.
const [H, G] = ['0c0c0c0c0c0c0c0c', '0d0d0d0d0d0d0d0d'];

/** A document of `w`'s whose `rows` passages each hold a name's key and a piece's of their row's number. */
async function passagesOf(w: StageWorld, rows: number): Promise<void> {
    const documentId = `doc_${'c4'.repeat(16)}`;
    await s.db.transaction(async (tx) => {
        await tx.execute(sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage, version_at,
            version_ticket, speaker, source, source_fingerprint, erasure_mark)
            VALUES (${w.projectId}, ${w.clusterId}, ${documentId}, 'subject', ${w.writer}, ${`pdf_${'c4'.repeat(8)}`}, 1, 1, 1, now(), 1, 'person', 'document', ${'5e'.repeat(32)}, '{1,1,0}')`);
        await tx.execute(sql`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, space_key, erasure_keys, piece_keys)
            SELECT ${w.projectId}, ${documentId}, 1, n, 1, 'TEST A name in clear.', false, pg_catalog.md5(${w.projectId} || '/' || ${w.clusterId}),
                ARRAY['ek1_' || pg_catalog.lpad(pg_catalog.to_hex(n), 64, '0')], ARRAY['ec1_' || pg_catalog.lpad(pg_catalog.to_hex(n), 64, '0')]
            FROM pg_catalog.generate_series(1, ${rows}::pg_catalog.int4) AS n`);
        await tx.execute(sql`UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id) WHERE project_id = ${w.projectId} AND document_id = ${documentId}`);
    });
}

// @lesson -- red with a table's keys read in one lot, past their key's order or from its last row again (storeErasure.ts, KEY_SOURCES), its keys handed
// in one part past a part's bound (keptOf, partsOf), or a name whose key only a later lot holds let go (keptOf).
test('@lesson a check of the names kept reads a table past one lot in lots by its key, hands its keys in parts of STEP_PART_BYTES at the most filled across lots, keeps the name whose key only its second lot holds, and lets go of the name no key holds', WAITS, async () => {
    const w = await stageWorld(s);
    const rows = 2 * KEY_LOT_ROWS + KEY_LOT_ROWS / 2;
    await passagesOf(w, rows);
    for (const id of [H, G]) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
        await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${id}, ${Buffer.from(keptRow(id), 'base64url')}, 1)`;
    }
    await s.sql`INSERT INTO core.identity_steps (project_id, available_at, deletions, kept_checked) VALUES (${w.projectId}, now(), 2, 1)
        ON CONFLICT (project_id) DO UPDATE SET deletions = 2, kept_checked = 1`;
    const keyOfName: Readonly<Record<string, string>> = { [H]: keyOf('ek1', KEY_LOT_ROWS + KEY_LOT_ROWS / 2), [G]: keyOf('ek1', rows + 1) };
    const keep = keptBy(({ identities, keys }) => {
        const handed = new Set(keys);
        return { identities: identities.flatMap((i) => (handed.has(keyOfName[i.id]!) && 'kept' in i ? [{ id: i.id, sealed: i.kept }] : [])) };
    });
    assert.deepEqual(await checkKept(s.db, keep, { projectId: w.projectId, deletions: '2', attempts: 0 }), { checked: 2, gone: 1 });
    const sealed = await s.sql<Array<{ entity_id: string; kept: boolean }>>`SELECT entity_id, sealed IS NOT NULL AS kept FROM core.entity_canonicals
        WHERE project_id = ${w.projectId} ORDER BY entity_id`;
    assert.deepEqual(sealed.map((r) => [r.entity_id, r.kept]), [[H, true], [G, false]], 'the name its second lot holds kept, the other gone');
    const parts = keep.parts.filter(({ part }) => part > 0);
    assert.ok(parts.every((part) => Buffer.byteLength(JSON.stringify(part.keys), 'utf8') <= STEP_PART_BYTES + 2), 'each part within its bound');
    const passageKeys = parts.flatMap((part) => part.keys.filter((key) => key.startsWith('e')));
    assert.deepEqual([new Set(passageKeys).size, passageKeys.length], [2 * rows, 4 * rows],
        'every key of the table handed once a reading: the first, under no hold, and the second, under the mark, of the name the first found held by nothing');
    assert.deepEqual(keep.parts.filter(({ part }) => part === 0).map((part) => part.identities.map((i) => i.id)), [[H, G], [G]],
        'its names registered once a reading, before its parts: both, then the one the first found held by nothing');
    const holding = parts.findIndex((part) => part.keys.includes(keyOfName[H]!));
    assert.ok(holding > 0 && parts[holding + 1]?.operation === parts[holding]!.operation, 'the control: its key in a later part, and a part of its reading after it');
    assert.equal(parts.length, 8, 'its 50,000 keys, 71 bytes each, in parts filled across its lots, each STEP_PART_BYTES beside the rest of its call, once a reading');
});

/** A name a Space's description holds in clear, as an administrator wrote it, which the masker reads there as her erasure's rewrite would. */
const NAME = 'Zelvian Corvaux';
/** The bytes of a value as a call carries it, in UTF-8. */
const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), 'utf8');

/** A client of `s`'s through the server's statement log: what a keeping sends, by its text. */
async function logged(t: TestContext) {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const database = connectDatabase(log.url, { max: 1 });
    t.after(() => database.close());
    return { log, db: database.db };
}

// @lesson -- red with the administrators' texts handed whole with a keeping's first part (erasureMaterial.ts, keptOf): a project whose Spaces' descriptions pass
// one call's bytes is refused at each attempt, its purge put off for good and its check alike; red with them read in one page past KEY_LOT_ROWS (KEPT_SOURCES),
// or a part cut with the rest of its call left uncounted (partsOf, besidePart): a part past STEP_PART_BYTES beside the rest of it.
for (const keeping of ['a purge', 'a check'] as const) {
    test(`${keeping} of the names kept in a project whose Spaces' descriptions pass one call's bytes reads them a page of KEY_LOT_ROWS at a time and hands them in parts, each within STEP_PART_BYTES beside the rest of its call: the name the last of them holds in clear kept, the others not`, { timeout: 300_000 }, async (t) => {
        const w = await stageWorld(s);
        // Spaces whose descriptions, each of DESCRIPTION_MAX characters of its own, pass one call's bytes together; her name in the last of them alone. Their
        // rows alone, no trigger making their partitions or counters, which no keeping reads.
        const spaces = Math.ceil(MASKER_CALL_MAX_BYTES / (DESCRIPTION_MAX + 3)) + 1;
        await s.sql.begin(async (q) => {
            await q`SET LOCAL session_replication_role = replica`;
            await q`INSERT INTO core.clusters (project_id, cluster_id, cluster_name, description)
                SELECT ${w.projectId}, 'yard_' || pg_catalog.lpad(n::text, 6, '0'), 'TEST Yard ' || n,
                    pg_catalog.rpad('TEST The yard ' || n || CASE WHEN n = ${spaces}::int4 THEN ${` kept by ${NAME}`}::text ELSE '' END || ' and', ${DESCRIPTION_MAX}::int4, ' its gate')
                FROM pg_catalog.generate_series(1, ${spaces}::int4) AS n`;
        });
        // Fifty names, so that what a call carries beside its texts weighs: the first held in clear by the last description.
        const ids = Array.from({ length: 50 }, (_, i) => (i + 1).toString(16).padStart(16, 'a'));
        const her = ids[0]!;
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
            SELECT ${w.projectId}, i.id, 'name', 'PERSON', pg_catalog.repeat(i.id, 4) FROM pg_catalog.unnest(${ids}::text[]) AS i(id)`;
        let run: (db: Parameters<typeof checkKept>[0], keep: KeepNames) => Promise<unknown>;
        if (keeping === 'a check') {
            for (const id of ids) await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${id}, ${Buffer.from(keptRow(id), 'base64url')}, 1)`;
            await s.sql`INSERT INTO core.identity_steps (project_id, available_at, deletions, kept_checked) VALUES (${w.projectId}, now(), 2, 1)
                ON CONFLICT (project_id) DO UPDATE SET deletions = 2, kept_checked = 1`;
            run = (db, keep) => checkKept(db, keep, { projectId: w.projectId, deletions: '2', attempts: 0 });
        } else {
            await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name, deleted_at) VALUES (${w.projectId}, 'gone', 'TEST Gone', now())`;
            await s.sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext) SELECT ${w.projectId}, 'gone', i.id, ${Buffer.from(blobUnder(0))}
                FROM pg_catalog.unnest(${ids}::text[]) AS i(id)`;
            run = (db, keep) => purgeSpaceStep(db, Date.now() + DELETION_KEPT_MS + 1_000, INGEST_QUEUE_BATCH, keep);
        }
        const keep = keptBy(({ identities, texts }) => {
            const holds = texts.some((text) => text.includes(NAME));
            return { identities: identities.flatMap((i) => (i.id === her && holds ? [{ id: i.id, sealed: 'kept' in i ? i.kept : keptRow(i.id) }] : [])) };
        });
        const { log, db } = await logged(t);
        await run(db, keep);
        const asked = keep.parts.filter(({ part }) => part > 0);
        const beside = asked.map((request) => bytesOf({ ...request, keys: [], texts: [] }));
        assert.deepEqual(asked.flatMap((request, i) => (bytesOf(request) > Math.min(STEP_PART_BYTES + beside[i]!, MASKER_CALL_MAX_BYTES) ? [bytesOf(request)] : [])), [],
            'each part within STEP_PART_BYTES beside the rest of it');
        const names = keep.parts.filter(({ part }) => part === 0);
        assert.ok(asked.length > 1 && names.every((request) => request.identities.length >= 49 && bytesOf(request) > 50_000 && request.texts.length === 0),
            `the control: ${asked.length} parts, the names registered beside none of them`);
        const [{ texts }] = await s.sql<Array<{ texts: number }>>`SELECT count(DISTINCT t)::int AS texts FROM core.clusters c, LATERAL (VALUES (c.cluster_name), (c.description)) AS v(t)
            WHERE c.project_id = ${w.projectId} AND v.t IS NOT NULL`;
        // A check reads them twice: under no hold, then under the mark for the names that reading found held by nothing; a purge once, under the mark.
        const readings = keeping === 'a check' ? 2 : 1;
        const handed = asked.flatMap((request) => request.texts);
        assert.equal(handed.filter((text) => text.startsWith('TEST The yard ')).length, readings * spaces, 'every description handed, each once a reading');
        assert.ok(new Set(handed).size >= texts, `every text of the Spaces handed: ${new Set(handed).size} of ${texts}`);
        const pages = log.logged().filter(({ statement }) => /FROM core\."clusters" x/u.test(statement)).map(({ detail }) => /'(\d+)'$/u.exec(detail)?.[1]);
        assert.deepEqual(pages, Array.from({ length: readings * Math.ceil((spaces + 2) / KEY_LOT_ROWS) }, () => String(KEY_LOT_ROWS)), 'the Spaces read a page of KEY_LOT_ROWS at a time');
        const sealed = await s.sql<Array<{ entity_id: string }>>`SELECT entity_id FROM core.entity_canonicals WHERE project_id = ${w.projectId} AND sealed IS NOT NULL`;
        assert.deepEqual(sealed.map((row) => row.entity_id), [her], 'her name kept by the last description, the others not');
    });
}

/** Where a lesson's name is held: an administrator's text, the first lot of the project's keys, their last lot, or nothing. */
const PLACES = ['an administrator\'s text', 'the first lot', 'the last lot', 'nothing'] as const;
type Place = typeof PLACES[number];
/** The name each world keeps or checks, the same id in each, and the Space a keeping takes its value from. */
const [PLACED, GONE] = ['0e0e0e0e0e0e0e0e', 'gone'];

/**
 * A world whose name `place` holds: the same passages past one lot in each, their keys numbered, and a Space whose description holds the name in clear, or a filler
 * of its bytes; for a check, its canonical kept and owed; for a keeping, its value in a Space marked deleted. The name's key, as the masker derives it: a key of the
 * first row, of the last, or of none.
 */
async function placed(place: Place, keeping: 'a keeping' | 'a check'): Promise<{ readonly w: StageWorld; readonly key: string }> {
    const w = await stageWorld(s);
    const rows = KEY_LOT_ROWS + KEY_LOT_ROWS / 2;
    await passagesOf(w, rows);
    const said = place === 'an administrator\'s text' ? NAME : 'X'.repeat(NAME.length);
    await s.sql`UPDATE core.clusters SET description = ${`TEST The yard kept by ${said} and its gate.`} WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${PLACED}, 'name', 'PERSON', ${PLACED.repeat(4)})`;
    if (keeping === 'a check') {
        await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${PLACED}, ${Buffer.from(keptRow(PLACED), 'base64url')}, 1)`;
        await s.sql`INSERT INTO core.identity_steps (project_id, available_at, deletions, kept_checked) VALUES (${w.projectId}, now(), 2, 1)
            ON CONFLICT (project_id) DO UPDATE SET deletions = 2, kept_checked = 1`;
    } else {
        await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name, deleted_at) VALUES (${w.projectId}, ${GONE}, 'TEST Gone', now())`;
        await s.sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext) VALUES (${w.projectId}, ${GONE}, ${PLACED}, ${Buffer.from(blobUnder(0))})`;
    }
    return { w, key: keyOf('ek1', place === 'the first lot' ? 1 : place === 'the last lot' ? rows : rows + 1) };
}

// @lesson -- red with the masker's answer read at each part and a part left unhanded once every name it was asked is held (keptOf): the core sends fewer
// parts where the first lot holds the name than where the last does; red with a lot or a table left unread (KEPT_SOURCES): the last lot's name let go.
for (const keeping of ['a keeping', 'a check'] as const) {
    test(`@lesson ${keeping} of a name sends the masker the same calls and makes the same statements whether an administrator's text, the first lot of the project's keys, their last lot, or nothing holds it: the masker answers once, at its last call`, WAITS, async (t) => {
        const seen = new Map<Place, { readonly calls: readonly string[]; readonly statements: readonly string[]; readonly kept: boolean }>();
        for (const place of PLACES) {
            const { w, key } = await placed(place, keeping);
            const { log, db } = await logged(t);
            const ofLog = () => log.statements().filter((text) => !/pg_catalog\.pg_type/u.test(text));
            const decide = ({ identities, keys, texts }: KeepAsked): ErasureKeepAnswer => ({
                identities: keys.includes(key) || texts.some((text) => text.includes(NAME)) ? identities.map((i) => ({ id: i.id, sealed: 'kept' in i ? i.kept : keptRow(i.id) })) : [],
            });
            const inner = keptBy(decide);
            // Each call as the masker reads it, its ids aside: its place, what it carries and its bytes, and the masker's answer to a part; a last call, and the statements before it.
            const calls: string[] = [];
            const keep: KeepNames = {
                part: async (request) => {
                    const answer = await inner.part(request);
                    calls.push(`part ${request.part}: ${request.identities.length} names, ${request.roots.length} roots, ${request.keys.length} keys, ${request.texts.length} texts, `
                        + `${bytesOf({ ...request, workspace: '', operation: '' })} bytes: ${JSON.stringify(answer)}`);
                    return answer;
                },
                kept: async (request) => {
                    calls.push(`the last of ${request.parts} parts, after ${ofLog().length} statements`);
                    return inner.kept(request);
                },
            };
            if (keeping === 'a check') await checkKept(db, keep, { projectId: w.projectId, deletions: '2', attempts: 0 });
            else await inTransaction(db, (tx) => takeSpaceValues(tx, keep, w.projectId, GONE, INGEST_QUEUE_BATCH));
            const [row] = await s.sql<Array<{ kept: boolean }>>`SELECT sealed IS NOT NULL AS kept FROM core.entity_canonicals WHERE project_id = ${w.projectId} AND entity_id = ${PLACED}`;
            seen.set(place, { calls, statements: ofLog(), kept: row?.kept === true });
        }
        assert.deepEqual(PLACES.map((place) => seen.get(place)!.kept), [true, true, true, false], 'the control: the name kept where a text or a key holds it, not where none does');
        const first = seen.get('the first lot')!;
        assert.ok(first.calls.filter((call) => /^part [1-9]/u.test(call)).length >= 3, `the control: its texts and keys in three parts at least, ${first.calls.length} calls`);
        for (const place of ['an administrator\'s text', 'the last lot'] as const) {
            assert.deepEqual(seen.get(place)!.calls, first.calls, `the same calls where ${place} holds it as where the first lot does`);
            assert.deepEqual(seen.get(place)!.statements, first.statements, `the same statements where ${place} holds it as where the first lot does`);
        }
        // Where nothing holds it, a check reads its keys again under the mark (checkKept): the same up to the masker's answer, what the core learns.
        const none = seen.get('nothing')!;
        const answered = first.calls.findIndex((call) => call.startsWith('the last'));
        const before = Number(/after (\d+) statements/u.exec(first.calls[answered]!)![1]);
        assert.deepEqual(none.calls.slice(0, answered + 1), first.calls.slice(0, answered + 1), 'the same calls up to the answer where nothing holds it');
        assert.deepEqual(none.statements.slice(0, before), first.statements.slice(0, before), 'the same statements up to the answer where nothing holds it');
        if (keeping === 'a keeping') assert.deepEqual([none.calls, none.statements], [first.calls, first.statements], 'a keeping\'s the same after it too');
    });
}
