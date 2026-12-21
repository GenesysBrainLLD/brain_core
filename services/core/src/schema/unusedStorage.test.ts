// The schema against storage that no module of the product writes and no read reads: a table no product module names in code is refused,
// and the tables and the columns of core.memories named below are refused by name, so that a merge that brings one back is red here,
// before a read is written against it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { repoFiles } from '../../../../tools/files.ts';
import { SCAN_EXT } from '../../../../tools/indexer/config.ts';
import { sqlTexts, tablesIn } from '../testing/sqlText.test.ts';
import * as schema from './index.ts';
import { memories, passageLexicon, passages, recordVectors } from './core-hierarchy.ts';

const REPO = join(import.meta.dirname, '..', '..', '..', '..');
const SCHEMA = 'services/core/src/schema/';

/** A module that reaches a table through its symbol, as the index holds it (tools/indexer/tables.ts). */
type Access = { readonly table: string; readonly mode: string; readonly file: string };

/** A module of the product: no suite, nothing of a suite's own, no part of the schema. */
const isProduct = (file: string): boolean => /^(services|packages|apps)\//.test(file) && SCAN_EXT.some((ending) => file.endsWith(ending))
    && !/\.test\.[a-z]+$/.test(file) && !file.includes('/testing/') && !file.startsWith(SCHEMA);

/**
 * The tables of `tables` that no module of the product names in code, in order: none reads or writes it through its symbol, as the index
 * resolves each name, nor in SQL text. An import nothing uses, a type and a re-export are no access there, and gate 4 holds the index.
 */
function unnamed(tables: readonly string[], access: readonly Access[], texts: readonly string[]): string[] {
    const named = new Set([...access.filter((row) => ['read', 'write'].includes(row.mode) && isProduct(row.file)).map((row) => row.table), ...texts.flatMap(tablesIn)]);
    return tables.filter((table) => !named.has(table)).sort();
}

// @lesson -- a schema whose every install makes tables that no module writes and no read reads, each documented, checked and tested, is
// read by whoever opens it as what the product does.
test('@lesson every table of the schema is named in code by a module of the product', () => {
    const tables = Object.values(schema as Record<string, unknown>).flatMap((value) => (is(value, PgTable) ? [getTableConfig(value).name] : []));
    const product = repoFiles(REPO).filter(isProduct);
    const texts = product.flatMap((file) => sqlTexts({ file, text: readFileSync(join(REPO, file), 'utf8') }));
    const access = readFileSync(join(REPO, 'index/table_access.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Access);
    assert.ok(tables.length > 30 && product.length > 200 && texts.length > 200 && access.length > 200,
        `the positive control: ${tables.length} tables, ${product.length} product modules, ${texts.length} SQL texts and ${access.length} rows of the index are read`);
    assert.deepEqual(unnamed(tables, access, texts), [], 'a table no module of the product names in code, the index generated again, leaves the schema');
    // Seen red in the same run: a table nobody names; and named, by a read and by a write of a module of the product alone.
    const planted = [...tables, 'planted'];
    assert.deepEqual(unnamed(planted, access, texts), ['planted']);
    const row = { table: 'planted', mode: 'read', file: 'services/core/src/planted.ts' };
    for (const named of [row, { ...row, mode: 'write' }, { ...row, file: 'apps/cli/src/planted.ts' }]) assert.deepEqual(unnamed(planted, [...access, named], texts), []);
    for (const none of [{ ...row, mode: 'define' }, { ...row, mode: 'unknown' }, { ...row, file: 'services/core/src/planted.test.ts' },
        { ...row, file: 'services/core/src/testing/planted.ts' }, { ...row, file: `${SCHEMA}planted.ts` }, { ...row, file: 'tools/db/planted.ts' }]) {
        assert.deepEqual(unnamed(planted, [...access, none], texts), ['planted']);
    }
    assert.deepEqual(unnamed(planted, access, [...texts, 'SELECT 1 FROM core.planted']), []);
});

test('a module of the product is no suite, nothing of a suite\'s own and no part of the schema', () => {
    const others = ['services/core/src/schema/index.ts', 'services/core/src/repositories/probe.test.ts', 'services/core/src/testing/probe.ts', 'services/core/db/ddl.sql', 'tools/db/check.ts'];
    const product = ['apps/cli/src/main.ts', 'packages/db/src/index.ts', 'services/core/src/repositories/probe.ts'];
    assert.deepEqual([...others, ...product].filter(isProduct), product);
});

/** Tables of nodes, of their configuration in a Space and of their centroids: no writer fills them, no read reads them. */
const UNUSED_TABLES = ['centroids', 'node_cluster_config', 'nodes'];

/** Columns of core.memories that no stage writes and no read reads. */
const UNUSED_COLUMNS = [
    'about_user', 'confidence_score', 'context_ref_id', 'expansion_embedding', 'fact_attribution', 'fact_attribution_index', 'happened_at',
    'human_edited', 'insight_text', 'keywords', 'masked_expansion', 'mention_lookup_keys_v1', 'mention_lookup_v1', 'modality', 'narrative',
    'parent_memory_id', 'payload_encryption', 'photo_url', 'schema_memberships_v1', 'schema_memory_types_v1', 'source_node', 'storage_path', 'summary',
    'temporal_index', 'typed_entities', 'user_context',
];

// @lesson -- storage no writer fills is a read that answers nothing: a read of a node's configuration, of a centroid or of a
// record's column no stage writes finds every row empty, and says nothing of it.
test('@lesson the schema holds no table of nodes or of their centroids, and core.memories no column that no stage writes and no read reads', () => {
    const tables = Object.values(schema as Record<string, unknown>).filter((v): v is PgTable => is(v, PgTable)).map((t) => getTableConfig(t).name);
    assert.ok(tables.includes('memories') && tables.includes('record_types'), 'the positive control: the schema\'s tables are read');
    assert.deepEqual(UNUSED_TABLES.filter((t) => tables.includes(t)), []);
    const columns = getTableConfig(memories).columns.map((c) => c.name);
    assert.ok(columns.includes('extracted_fields') && columns.includes('content'), 'the positive control: the record\'s columns are read');
    assert.deepEqual(UNUSED_COLUMNS.filter((c) => columns.includes(c)), []);
});

// @lesson -- a vector is held in its Space's partition, whose HNSW index holds that Space's vectors alone: one index for every Space of
// every project would decide what a Space's scan finds by every Space's vectors.
test('@lesson a vector is held once, in its Space\'s partition beside its index: core.passages and core.memories hold none', () => {
    const named = (table: Parameters<typeof getTableConfig>[0]) => getTableConfig(table).columns.map((c) => c.name);
    assert.deepEqual([named(passages), named(memories)].map((columns) => columns.filter((c) => c === 'embedding' || c === 'embedding_model')), [[], []]);
    for (const table of [passageLexicon, recordVectors]) {
        assert.ok(named(table).includes('embedding') && named(table).includes('embedding_model'), getTableConfig(table).name);
        assert.ok(getTableConfig(table).indexes.some((i) => i.config.method === 'hnsw'), `${getTableConfig(table).name}: its partitions' HNSW index`);
    }
});
