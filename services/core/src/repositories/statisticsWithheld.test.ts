// What ANALYZE may keep of core, on a database made from the delivered DDL: a column whose values a person, a client or a model wrote, or
// that stands for one, an app's end user's own id among them, is sampled by no ANALYZE -- an operator's of the whole database included -- on its table, on a partitioned parent
// and on each leaf a Space's creation makes, and so is an index's key that reads one (services/core/src/schema/columns.ts, SAMPLED_KINDS;
// emit.ts; services/core/db/space_lexicon.sql): no statistic ever holds one of its values, so none is left behind by a deletion, an emptied
// table's included. The product's ids, sets, digests, keys, counts and instants keep theirs, for the planner.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { lexicalText, lexiconOfSpace, recordVectorsOfSpace, spaceKeyOf } from '../search/lexical.ts';
import { heldWereItSampled, statisticsHolding } from './testing/residue.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { laterDoubles, laterPorts, receive, stageWorld, throughStages, WAITS } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const HER = `[PERSON_${'c7'.repeat(8)}]`;

// @lesson -- red with a leaf made with the server's targets (services/core/db/space_lexicon.sql, space_lexicon_made): a Space's partition
// sampled the words and the vectors its parent samples none of; and red with an index's key that reads such a column left sampled
// (emit.ts, unsampledOf): ANALYZE kept a digest of a record's unit key.
test('each index key that reads a column sampled by none is sampled by none, and each Space\'s leaf, table and index, takes its parent\'s targets', WAITS, async () => {
    const w = await stageWorld(s);
    // The install holds the schema's kinds, column by column (gate 13's oracle compares them): some columns sampled, some not.
    const [{ none, server }] = await s.sql<Array<{ none: number; server: number }>>`SELECT count(*) FILTER (WHERE a.attstattarget = 0)::int AS none,
            count(*) FILTER (WHERE a.attstattarget IS NULL)::int AS server
        FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
        WHERE c.relnamespace = 'core'::pg_catalog.regnamespace AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped`;
    assert.ok(none > 0 && server > 0, 'the control: some columns of core sampled by none, and some by the server');
    // A key that reads a column of target 0, by the key's own text in the catalog: target 0 too, on a table's index and a partitioned one.
    const keys = await s.sql<Array<{ at: string; reads: boolean; target: number | null }>>`SELECT i.relname || '.' || (k.at + 1) AS at, a.attstattarget AS target,
            EXISTS (SELECT 1 FROM pg_catalog.pg_attribute t WHERE t.attrelid = x.indrelid AND t.attnum > 0 AND NOT t.attisdropped AND t.attstattarget = 0
                AND pg_catalog.pg_get_indexdef(x.indexrelid, k.at + 1, true) ~ ('\\m' || t.attname || '\\M')) AS reads
        FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
        CROSS JOIN LATERAL pg_catalog.generate_subscripts(x.indkey, 1) AS k(at)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = x.indexrelid AND a.attnum = k.at + 1
        WHERE i.relnamespace = 'core'::pg_catalog.regnamespace AND x.indkey[k.at] = 0 ORDER BY 1`;
    assert.ok(keys.some((k) => k.reads), 'the control: an expression key reads a column sampled by none');
    assert.deepEqual(keys.filter((k) => k.target !== (k.reads ? 0 : null)).map((k) => `${k.at}: ${k.target}`), [], 'each expression key\'s target follows its columns\'');
    // The Space's leaves, made at its creation's commit, tables and indexes: each column and each key with its parent's target.
    const inherited = await s.sql<Array<{ child: string; kind: string; at: number; own: number | null; theirs: number | null }>>`SELECT child.relname AS child,
            child.relkind::text AS kind, a.attnum AS at, a.attstattarget AS own, p.attstattarget AS theirs
        FROM pg_catalog.pg_inherits h JOIN pg_catalog.pg_class child ON child.oid = h.inhrelid JOIN pg_catalog.pg_class parent ON parent.oid = h.inhparent
        JOIN pg_catalog.pg_attribute a ON a.attrelid = child.oid AND a.attnum > 0 AND NOT a.attisdropped
        JOIN pg_catalog.pg_attribute p ON p.attrelid = parent.oid AND p.attnum > 0 AND NOT p.attisdropped
            AND CASE WHEN child.relkind = 'i' THEN p.attnum = a.attnum ELSE p.attname = a.attname END
        WHERE parent.relnamespace = 'core'::pg_catalog.regnamespace ORDER BY 1, 2`;
    const key = spaceKeyOf(w.projectId, w.clusterId);
    for (const leaf of [lexiconOfSpace(key).partition, recordVectorsOfSpace(key).partition]) {
        assert.ok(inherited.some((r) => r.child === leaf), `the control: the Space's leaf ${leaf} made`);
    }
    for (const kind of ['r', 'i']) assert.ok(inherited.some((r) => r.kind === kind && r.theirs === 0), `the control: a parent of kind ${kind} samples none of some column`);
    assert.deepEqual(inherited.filter((r) => r.own !== r.theirs).map((r) => `${r.child}.${r.at}: ${r.own} for ${r.theirs}`), [], 'each leaf with its parent\'s targets');
});

// @lesson -- red with a column a person writes sampled (columns.ts, sampledColumn; emit.ts, unsampledOf): an operator's ANALYZE of the
// whole database kept her tag and her words on a table, on a partitioned parent and on its Space's leaf, which no deletion of her rows
// takes out: an ANALYZE that samples no row of an emptied table, or of a parent no upkeep analyzes, keeps what it sampled before.
test('an operator\'s ANALYZE of the whole database samples no tag of a person and none of her words, on a table, a partitioned parent or a leaf; each of those columns given back the server\'s target would hold them', WAITS, async () => {
    const w = await stageWorld(s);
    // Two documents, so that each column holds two values at least, which a sample keeps the bounds of.
    for (const content of [`TEST ${HER} signed the lease of the quarry, which ${HER} had read twice.`, `TEST ${HER} paid the quarry's rent in May.`]) {
        const doubles = laterDoubles([HER]);
        const written = await receive(s, w, { content });
        const three = await throughStages(s, w, written, 3, doubles);
        assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three)).kind, 'committed', 'the control: its third stage committed');
    }
    await s.sql.unsafe('ANALYZE');
    const traces = [HER, lexicalText(HER).trim()];
    assert.deepEqual(await statisticsHolding(s, traces), [], 'no statistic of core holds her tag or her words');
    const leaf = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId)).partition;
    for (const [relation, column] of [['passages', 'text'], ['passages', 'tags'], ['passage_lexicon', 'lexicon'], [leaf, 'lexicon']] as const) {
        assert.ok((await heldWereItSampled(s, relation, column, traces)).includes(`${relation}.${column}`), `the reading's control: ${relation}.${column} sampled would hold her`);
    }
    const sampled = await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM pg_catalog.pg_stats
        WHERE schemaname = 'core' AND tablename IN ('passages', ${leaf}) AND attname = 'document_id'`;
    assert.equal(sampled[0]!.n, 2, 'a document\'s id, the product\'s, sampled on the table and on the leaf');
});

// @lesson -- red with an app's end user's own id sampled (columns.ts, UNSAMPLED_KINDS): no later ANALYZE samples a table left with no row, and it kept the ids of those a deletion took.
test('an operator\'s ANALYZE of the whole database samples no id of an app\'s end user, which the statistics of a table that their deletions emptied would keep', WAITS, async () => {
    await s.sql.begin(async (q) => {
        await q`SET LOCAL session_replication_role = replica`;
        await q`INSERT INTO core.end_users (end_user_id, project_id, app_id, idempotency_key_digest)
            SELECT 'eu_beef' || pg_catalog.lpad(g::text, 20, '0'), 'prj_TEST', 'app_TEST', pg_catalog.encode(pg_catalog.sha256(g::text::bytea), 'hex') FROM pg_catalog.generate_series(1, 20) AS g`;
    });
    await s.sql.unsafe('ANALYZE');
    assert.deepEqual(await statisticsHolding(s, ['eu_beef']), []);
    assert.deepEqual(await heldWereItSampled(s, 'end_users', 'end_user_id', ['eu_beef']), ['end_users.end_user_id'], 'the reading\'s control: sampled, they would be held');
});
