// Columns the schema does not carry, held where a writer could still meet them: enclave_wraps is keyed by the wrap's own columns, NOT NULL
// all four, so that a write idempotent on the key is an ON CONFLICT on it (enclaveWraps.test.ts holds the rest of its shape); and a
// project's row holds no deletion window, for a project's deletion is final at once (services/core/src/schema/core-hierarchy.ts); a
// Space's row no token of its changes, which no statement read; and the audit log keeps no column no writer names
// (services/core/src/schema/identity-access.ts). What a deletion reaches is tools/db/deletes.sql's.
//
// Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });

test('enclave_wraps is keyed by its project, scope, counter and kid, the wrap\'s own columns, and holds no id derived from them', async () => {
    const [key] = await s.sql<{ name: string; columns: string[] }[]>`
        SELECT k.conname AS name, ARRAY(SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY AS u(n, i)
            JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = u.n ORDER BY u.i) AS columns
        FROM pg_constraint k WHERE k.conrelid = 'core.enclave_wraps'::regclass AND k.contype = 'p'`;
    assert.deepEqual(key, { name: 'enclave_wraps_pk', columns: ['project_id', 'scope', 'counter', 'key_id'] });
    const unique = await s.sql<{ name: string }[]>`
        SELECT c.relname AS name FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
        WHERE i.indrelid = 'core.enclave_wraps'::regclass AND i.indisunique ORDER BY c.relname COLLATE "C"`;
    assert.deepEqual(unique.map((u) => u.name), ['enclave_wraps_epoch_in_service_uq', 'enclave_wraps_pk', 'enclave_wraps_root_in_service_uq'],
        'the key\'s, and one in service for a root and for a Space\'s epoch');
    const columns = (await s.sql<{ name: string }[]>`
        SELECT a.attname AS name FROM pg_attribute a WHERE a.attrelid = 'core.enclave_wraps'::regclass AND a.attnum > 0 AND NOT a.attisdropped`).map((c) => c.name);
    // The key's own columns are those the read sees, so its silence on a derived id is not blindness.
    assert.deepEqual(['composite_id', 'counter', 'key_id', 'project_id', 'scope'].filter((name) => columns.includes(name)), ['counter', 'key_id', 'project_id', 'scope']);

    await s.sql`INSERT INTO core.users (subject) VALUES ('wrap-probe-owner')`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
        VALUES ('wrap_probe', 'wrap-probe-owner', 'Wrap probe')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES ('wrap_probe', 'space_probe', 'Wrap probe Space')`;
    const kid = (c: string) => `${c.repeat(42)}A`;
    /** A retired wrap, purpose 4, so that none here is refused by the one in service for its kid: a root, or the Space's epoch key. */
    const wrap = (space: string | null, counter: number, keyId: string, byte: number) => s.sql`
        INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext)
        VALUES ('wrap_probe', 4, ${space}, ${space ?? ''}, ${counter}, ${keyId}, ${Buffer.alloc(60, byte)})`;
    const refusal = (write: Promise<unknown>) => write.then(() => 'written', (e: { code?: string; constraint_name?: string }) => `${e.code} ${e.constraint_name}`);
    assert.equal(await refusal(wrap(null, 0, kid('a'), 1)), 'written');
    assert.equal(await refusal(wrap(null, 0, kid('a'), 2)), '23505 enclave_wraps_pk', 'the same key twice');
    assert.equal(await refusal(wrap(null, 1, kid('a'), 3)), 'written', 'another generation of the root');
    assert.equal(await refusal(wrap(null, 0, kid('b'), 4)), 'written', 'another kid');
    assert.equal(await refusal(wrap('space_probe', 0, kid('a'), 6)), 'written', 'the epoch key of a Space, at the counter of a root');
    // A write idempotent on the key keeps the row it finds.
    await s.sql`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext)
        VALUES ('wrap_probe', 1, NULL, '', 0, ${kid('a')}, ${Buffer.alloc(60, 5)})
        ON CONFLICT (project_id, scope, counter, key_id) DO NOTHING`;
    const rows = await s.sql<{ scope: string; counter: number; key: string; purpose: number; byte: number }[]>`
        SELECT scope, counter, key_id AS key, purpose, get_byte(ciphertext, 0) AS byte FROM core.enclave_wraps WHERE project_id = 'wrap_probe'
        ORDER BY scope COLLATE "C", counter, key_id COLLATE "C"`;
    assert.deepEqual([...rows], [
        { scope: '', counter: 0, key: kid('a'), purpose: 4, byte: 1 }, { scope: '', counter: 0, key: kid('b'), purpose: 4, byte: 4 },
        { scope: '', counter: 1, key: kid('a'), purpose: 4, byte: 3 }, { scope: 'space_probe', counter: 0, key: kid('a'), purpose: 4, byte: 6 },
    ]);
});

// @lesson -- red with a column of a deletion's window on core.projects -- its schedule, who scheduled it, a retention, the tombstone's
// actor -- or the retention's CHECK: a project's deletion is final at once, so that no product path but the creation's defaults would
// write them, and one gate alone, which no route calls, decide on them. The tombstone stays, and it and the CHECK kept beside them are
// each read's control.
test("a project's deletion leaves no window on its row: no scheduled deletion, no retention and no tombstone's actor", async () => {
    const columns = await s.sql<{ name: string }[]>`
        SELECT a.attname AS name FROM pg_attribute a
        WHERE a.attrelid = 'core.projects'::regclass AND a.attnum > 0 AND NOT a.attisdropped
          AND a.attname IN ('pending_deletion_at', 'deletion_scheduled_by', 'blob_retention_days', 'deleted_by', 'deleted_at')
        ORDER BY a.attname COLLATE "C"`;
    assert.deepEqual(columns.map((c) => c.name), ['deleted_at']);
    const checks = await s.sql<{ name: string }[]>`
        SELECT k.conname AS name FROM pg_constraint k
        WHERE k.conrelid = 'core.projects'::regclass AND k.conname IN ('projects_blob_retention_range', 'projects_state_enum')`;
    assert.deepEqual(checks.map((c) => c.name), ['projects_state_enum']);
});

// @lesson -- red with a Space's version or the time of its row's last change, which would say that every change of the row moves them
// where none reads them: an erasure's rewrite of its name or description moves both, its deletion and its purge's steps neither
// (services/core/src/repositories/deletions.ts). Its creation's time and its tombstone stay, and the CHECK of its epoch beside them,
// each read's control.
test("a Space's row holds no version and no time of its last change, which no statement read: its creation's time and its tombstone stay", async () => {
    const columns = await s.sql<{ name: string }[]>`
        SELECT a.attname AS name FROM pg_attribute a
        WHERE a.attrelid = 'core.clusters'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attname IN ('version', 'updated_at', 'created_at', 'deleted_at')
        ORDER BY a.attname COLLATE "C"`;
    assert.deepEqual(columns.map((c) => c.name), ['created_at', 'deleted_at']);
    const checks = await s.sql<{ name: string }[]>`
        SELECT k.conname AS name FROM pg_constraint k
        WHERE k.conrelid = 'core.clusters'::regclass AND k.conname IN ('clusters_version_nonneg', 'clusters_current_epoch_range')`;
    assert.deepEqual(checks.map((c) => c.name), ['clusters_current_epoch_range']);
});

// @lesson -- the audit log keeps no column no writer names: no holder of a key's act, which no key does, the administration and the
// policy being a session's; no hash of a state, the policy's lines keeping each whole, before and after; nothing of the request's address,
// agent or limit's count, which no rule reads. The time of the act and its retention are read, each read's control.
test('the audit log holds who acted, what, when and, for a change of the policy, before and after, and no column no writer names', async () => {
    const columns = await s.sql<{ name: string }[]>`
        SELECT a.attname AS name FROM pg_attribute a
        WHERE a.attrelid = 'core.audit_logs'::regclass AND a.attnum > 0 AND NOT a.attisdropped
          AND a.attname IN ('key_held_by', 'before_state_hash', 'request_ip', 'request_user_agent', 'request_rate_limit_window_count',
              'occurred_at', 'expires_at', 'before_state', 'after_state')
        ORDER BY a.attname COLLATE "C"`;
    assert.deepEqual(columns.map((c) => c.name), ['after_state', 'before_state', 'expires_at', 'occurred_at']);
    const checks = await s.sql<{ name: string }[]>`
        SELECT k.conname AS name FROM pg_constraint k
        WHERE k.conrelid = 'core.audit_logs'::regclass AND k.conname IN ('audit_logs_key_held_by_chk', 'audit_logs_before_state_hash_chk', 'audit_logs_expiry_chk')`;
    assert.deepEqual(checks.map((c) => c.name), ['audit_logs_expiry_chk']);
});
