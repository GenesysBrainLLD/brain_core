// The rows a write's delete takes by its cascade, which a retirement that counts its deletion locks before its project's row (documentStages.ts,
// NAMESPACE_CASCADES), held to the catalog: every table whose key points at core.tier3_namespaces ON DELETE CASCADE. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { NAMESPACE_CASCADES } from './documentStages.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

// @lesson -- red with a table whose key cascades from core.tier3_namespaces left out of NAMESPACE_CASCADES: a counting retirement would take its project's
// row before that table's rows its delete takes, and hold it through another's lock on one of them.
test('a counting retirement locks every table whose key cascades from a write', async () => {
    const cascades = await s.sql<Array<{ table: string }>>`SELECT t.relname AS table FROM pg_catalog.pg_constraint f JOIN pg_catalog.pg_class t ON t.oid = f.conrelid
        WHERE f.contype = 'f' AND f.conparentid = 0 AND f.confrelid = 'core.tier3_namespaces'::pg_catalog.regclass AND f.confdeltype = 'c'
        ORDER BY t.relname COLLATE "C"`;
    assert.deepEqual(cascades.map(({ table }) => table), [...NAMESPACE_CASCADES].sort());
});
