// The masker's own wraps on Postgres: core.enclave_wraps for gbwrap/1's purposes 1, 2 and 4, and the
// repository that writes and reads it (enclaveWraps.ts), on a database made from the delivered DDL: a root and an epoch key minted and
// read back byte for byte, and the rows at each bound the constraints admit; each constraint refusing by its own name, the row it refuses
// admitted with that one constraint dropped; the minting refusing a counter minted already, under its kid or another, and two mintings of
// one counter at once taking turns on the parent's lock, at the level the product's client names whatever the database's default; a
// project's delete taking its wraps, a Space's its epoch keys; and the rotation of K_wrap, a kid's wraps read a page at a time in the key's
// order, written again under the new kid and over themselves, moving no row back, the old rows deleted once their re-wrap is written.
//
// Needs a server, as the suites of this directory (testing/scratchDatabase.ts).

import { after, before, test, type TestContext } from 'node:test';
import { heldWaitsReach } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { connectDatabase, type Database } from '../../../../packages/db/src/index.ts';
import { ENCLAVE_WRAP_BYTES as SCHEMA_WRAP_BYTES, ENCLAVE_WRAP_COUNTER_MAX } from '../schema/identity-access.ts';
import {
    EnclaveWrapStoreFailure, ROTATION_PAGE_MAX, WrapAlreadyMinted, deleteWrapsRewrapped, insertEpochWrap, insertRootWrap,
    readRewrap, readWrapsSealedUnder, writeRewrappedWraps, type EnclaveWrap, type WrapCursor,
} from './enclaveWraps.ts';
import { postgresError } from './postgresError.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
const OWNER = 'owner-wraps';
/** The workspaces and Spaces of the fixture: a and b each with Spaces of their own, c with none. */
const A = 'prj-wraps-a';
const B = 'prj-wraps-b';
const C = 'prj-wraps-c';
const A1 = 'space-a1';
const A2 = 'space-a2';
const B1 = 'space-b1';
/** Kids of K_wrap: 43 base64url characters each. */
const kid = (c: string) => `${c.repeat(42)}A`;
const K1 = kid('a');
const K2 = kid('b');
const K3 = kid('c');

/**
 * gbwrap/1 for purposes 1, 2 and 4: the nonce (12), the key (32) and the tag (16), the format's number, held here on its
 * own rather than read off the schema, which would carry a test that read it along with any change.
 */
const ENCLAVE_WRAP_BYTES = 60;

/** A wrap's bytes, distinct in every position and by `seed`, so that a byte read back out of place is seen. */
function blob(seed: number, length = ENCLAVE_WRAP_BYTES): Uint8Array {
    return Uint8Array.from({ length }, (_, i) => (seed * 31 + i * 7) & 0xff);
}

before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) VALUES (${OWNER})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name)
                VALUES (${A}, ${OWNER}, 'Wraps a'), (${B}, ${OWNER}, 'Wraps b'), (${C}, ${OWNER}, 'Wraps c')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${A}, ${A1}, 'Space a1'), (${A}, ${A2}, 'Space a2'), (${B}, ${B1}, 'Space b1')`;
});
after(async () => { await s?.drop(); });

class RolledBack extends Error {}

/** Runs `body` in a transaction that is always rolled back, and hands back what it returned. */
async function rolledBack<T>(body: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    let out: T | undefined;
    await s.sql.begin(async (tx) => {
        out = await body(tx);
        throw new RolledBack();
    }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
    return out as T;
}

/** The SQLSTATE and the constraint a refused write names, or null for a write admitted. */
async function refusal(write: PromiseLike<unknown>): Promise<{ code: string; constraint: string | null } | null> {
    try {
        await write;
    } catch (error) {
        return postgresError(error) ?? { code: 'not Postgres\'s', constraint: String(error) };
    }
    return null;
}

/** A row as a writer by hand gives it, every column of the key given: a root in service of a, generation 0, under K1. */
const ROOT = { project_id: A, purpose: 1, cluster_id: null, scope: '', counter: 0, key_id: K1 } as const;
/** An epoch key in service of a's first Space, epoch 0, under K1. */
const EPOCH = { project_id: A, purpose: 2, cluster_id: A1, scope: A1, counter: 0, key_id: K1 } as const;

/** Writes one row by hand, with its bytes: what the schema itself admits or refuses, whoever the writer. */
function write(q: postgres.Sql | postgres.TransactionSql, row: Record<string, unknown>, bytes: Uint8Array = blob(1)) {
    return q`INSERT INTO core.enclave_wraps ${q({ ...row, ciphertext: Buffer.from(bytes) })}`;
}

/** The rows of the table, in its key's order, as plain values: the bytes as hex. */
async function rows(q: postgres.Sql = s.sql, where = q`true`) {
    return [...await q<{ project_id: string; purpose: number; cluster_id: string | null; scope: string; counter: number; key_id: string; bytes: string }[]>`
        SELECT project_id, purpose, cluster_id, scope, counter, key_id, encode(ciphertext, 'hex') AS bytes FROM core.enclave_wraps
        WHERE ${where} ORDER BY project_id COLLATE "C", scope COLLATE "C", counter, key_id COLLATE "C"`];
}

/** The wraps the repository hands back, as plain values. */
const plain = (w: EnclaveWrap | null) => (w === null ? null : { ...w, ciphertext: Buffer.from(w.ciphertext).toString('hex') });

/** The wrap `keyId` seals for the workspace `projectId` and the Space `clusterId`, null for its root, as the rotation's read hands it back. */
async function sealedOf(keyId: string, projectId: string, clusterId: string | null): Promise<EnclaveWrap | null> {
    const page = await readWrapsSealedUnder(s.db, keyId, { after: null, limit: ROTATION_PAGE_MAX });
    assert.ok(page.length < ROTATION_PAGE_MAX, 'one page holds every wrap of the kid');
    return page.find((w) => w.projectId === projectId && w.clusterId === clusterId) ?? null;
}

// ------------------------------------------------------------------------------------------------ the positive control

test('the positive control: a root and an epoch key written by the minting\'s inserts, read back column for column and byte for byte', async () => {
    const root = blob(2);
    const epoch = blob(3);
    try {
        await insertRootWrap(s.db, { projectId: C, generation: 0, keyId: K1, ciphertext: root });
        await insertEpochWrap(s.db, { projectId: B, clusterId: B1, epoch: 0, keyId: K1, ciphertext: epoch });
        const readRoot = await sealedOf(K1, C, null);
        const readEpoch = await sealedOf(K1, B, B1);
        assert.deepEqual(plain(readRoot), { projectId: C, purpose: 1, clusterId: null, counter: 0, keyId: K1, ciphertext: Buffer.from(root).toString('hex') });
        assert.deepEqual(plain(readEpoch), { projectId: B, purpose: 2, clusterId: B1, counter: 0, keyId: K1, ciphertext: Buffer.from(epoch).toString('hex') });
        // The bytes, handed back in a Uint8Array of their own: exactly the wrap, no pool around it.
        for (const w of [readRoot, readEpoch]) {
            assert.ok(w !== null && Object.getPrototypeOf(w.ciphertext) === Uint8Array.prototype, 'a Uint8Array, not a Buffer');
            assert.equal(w?.ciphertext.byteLength, ENCLAVE_WRAP_BYTES);
            assert.equal(w?.ciphertext.buffer.byteLength, ENCLAVE_WRAP_BYTES);
        }
        // As stored: the root's Space NULL and its scope '', the epoch key's both its Space.
        assert.deepEqual((await rows(s.sql, s.sql`project_id IN (${B}, ${C})`)).map(({ bytes, ...r }) => ({ ...r, len: bytes.length / 2 })), [
            { project_id: B, purpose: 2, cluster_id: B1, scope: B1, counter: 0, key_id: K1, len: ENCLAVE_WRAP_BYTES },
            { project_id: C, purpose: 1, cluster_id: null, scope: '', counter: 0, key_id: K1, len: ENCLAVE_WRAP_BYTES },
        ]);
    } finally {
        await s.sql`DELETE FROM core.enclave_wraps WHERE project_id IN (${B}, ${C})`;
    }
});

test('the rows at each bound the constraints admit: purposes 1, 2 and 4, a retired root and a retired epoch key, the counter at 0 and at 2^31 - 1, a kid of every character', async () => {
    const admitted = await rolledBack(async (tx) => {
        // Every character in the first 42 places; the last one of the sixteen whose unused bits are zero (ENCLAVE_WRAP_KID).
        const kids = ['-_'.repeat(21) + 'Y', 'AZaz09-_'.repeat(5) + 'abc'];
        const out: Array<{ code: string; constraint: string | null } | null> = [];
        for (const row of [
            ROOT,
            EPOCH,
            { ...ROOT, purpose: 4, counter: 1 },
            { ...EPOCH, purpose: 4, counter: 1 },
            { ...ROOT, counter: ENCLAVE_WRAP_COUNTER_MAX, key_id: K2 },
            { ...EPOCH, counter: ENCLAVE_WRAP_COUNTER_MAX, key_id: K2 },
            { ...ROOT, key_id: kids[0] },
            { ...EPOCH, cluster_id: A2, scope: A2, key_id: kids[1] },
        ]) out.push(await refusal(tx.savepoint((sp) => write(sp, row))));
        return out;
    });
    assert.deepEqual(admitted, new Array(8).fill(null));
    assert.equal(ENCLAVE_WRAP_COUNTER_MAX, 2147483647);
    assert.equal(SCHEMA_WRAP_BYTES, ENCLAVE_WRAP_BYTES, 'the schema\'s constant, the format\'s number');
});

// ------------------------------------------------------------------------------------------------ each constraint by name

/** A write the schema refuses, the constraint that refuses it, and what must be in the table first. */
type Refused = { what: string; row: Record<string, unknown>; bytes?: Uint8Array; by: string; code: string; first?: Record<string, unknown>[] };

const REFUSED: Refused[] = [
    { what: 'a wrap of 59 bytes', row: ROOT, bytes: blob(4, 59), by: 'enclave_wraps_ciphertext_len_chk', code: '23514' },
    { what: 'a wrap of 61 bytes', row: EPOCH, bytes: blob(4, 61), by: 'enclave_wraps_ciphertext_len_chk', code: '23514' },
    { what: 'a root of 92 bytes', row: ROOT, bytes: blob(4, 92), by: 'enclave_wraps_ciphertext_len_chk', code: '23514' },
    { what: 'purpose 0', row: { ...ROOT, purpose: 0 }, by: 'enclave_wraps_purpose_chk', code: '23514' },
    { what: 'purpose 3, none of gbwrap/1\'s', row: { ...EPOCH, purpose: 3 }, by: 'enclave_wraps_purpose_chk', code: '23514' },
    { what: 'purpose 5', row: { ...ROOT, purpose: 5 }, by: 'enclave_wraps_purpose_chk', code: '23514' },
    { what: 'a root with a Space', row: { ...ROOT, cluster_id: A1, scope: A1 }, by: 'enclave_wraps_kind_chk', code: '23514' },
    { what: 'an epoch key without one', row: { ...EPOCH, cluster_id: null, scope: '' }, by: 'enclave_wraps_kind_chk', code: '23514' },
    { what: 'a negative generation', row: { ...ROOT, counter: -1 }, by: 'enclave_wraps_counter_chk', code: '23514' },
    { what: 'a negative epoch', row: { ...EPOCH, counter: -1 }, by: 'enclave_wraps_counter_chk', code: '23514' },
    { what: 'a kid of 42 characters', row: { ...ROOT, key_id: K1.slice(1) }, by: 'enclave_wraps_key_id_format_chk', code: '23514' },
    { what: 'a kid of 44 characters', row: { ...ROOT, key_id: `${K1}a` }, by: 'enclave_wraps_key_id_format_chk', code: '23514' },
    { what: 'a kid with a =', row: { ...EPOCH, key_id: `${K1.slice(1)}=` }, by: 'enclave_wraps_key_id_format_chk', code: '23514' },
    // @lesson -- red with a kid held to its length and its alphabet alone (enclave_wraps_key_id_format_chk): 43 characters whose last has unused
    // bits set are no base64url of 32 bytes.
    { what: 'a kid whose last character has unused bits set', row: { ...ROOT, key_id: `${K1.slice(0, 42)}B` }, by: 'enclave_wraps_key_id_format_chk', code: '23514' },
    { what: 'a scope that is another Space', row: { ...EPOCH, scope: A2 }, by: 'enclave_wraps_scope_chk', code: '23514' },
    { what: 'an epoch key whose scope is a root\'s', row: { ...EPOCH, purpose: 4, scope: '' }, by: 'enclave_wraps_scope_chk', code: '23514' },
    { what: 'a retired root whose scope names a Space', row: { ...ROOT, purpose: 4, scope: A1 }, by: 'enclave_wraps_scope_chk', code: '23514' },
    { what: 'a second root in service for the workspace and kid', row: { ...ROOT, counter: 1 }, first: [ROOT], by: 'enclave_wraps_root_in_service_uq', code: '23505' },
    { what: 'a second epoch in service for the Space and kid', row: { ...EPOCH, counter: 1 }, first: [EPOCH], by: 'enclave_wraps_epoch_in_service_uq', code: '23505' },
    { what: 'a key taken, a retired root beside the one in service', row: { ...ROOT, purpose: 4 }, first: [ROOT], by: 'enclave_wraps_pk', code: '23505' },
    { what: 'a key taken, a retired epoch key beside the one in service', row: { ...EPOCH, purpose: 4 }, first: [EPOCH], by: 'enclave_wraps_pk', code: '23505' },
    { what: 'a Space of another workspace', row: { ...EPOCH, cluster_id: B1, scope: B1 }, by: 'enclave_wraps_cluster_fk', code: '23503' },
    { what: 'a workspace no row holds', row: { ...ROOT, project_id: 'prj-wraps-none' }, by: 'enclave_wraps_project_fk', code: '23503' },
];

/** What drops a constraint or an index of the table, by its name. */
const dropOf = (name: string) => (name.endsWith('_uq') ? `DROP INDEX core.${name}` : `ALTER TABLE core.enclave_wraps DROP CONSTRAINT ${name}`);

test('each constraint refuses by its own name, and the row it refuses is admitted with that one constraint dropped', async () => {
    const seen: string[] = [];
    for (const r of REFUSED) {
        const alone = await rolledBack(async (tx) => {
            for (const row of r.first ?? []) await write(tx, row, blob(9));
            // Judged before the drop, so that a constraint gone from the schema is red here, by the row it admits.
            assert.deepEqual(await refusal(tx.savepoint((sp) => write(sp, r.row, r.bytes))), { code: r.code, constraint: r.by }, `${r.what}: refused by its own name`);
            await tx.unsafe(dropOf(r.by));
            return refusal(tx.savepoint((sp) => write(sp, r.row, r.bytes)));
        });
        assert.equal(alone, null, `${r.what}: admitted with ${r.by} dropped`);
        seen.push(r.by);
    }
    // Every constraint and unique index the catalog holds for the table is refused here by its name, and none is missed.
    const declared = await s.sql<{ name: string }[]>`
        SELECT conname AS name FROM pg_constraint WHERE conrelid = 'core.enclave_wraps'::regclass
        UNION SELECT c.relname FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE i.indrelid = 'core.enclave_wraps'::regclass AND i.indisunique`;
    assert.deepEqual([...new Set(seen)].sort(), declared.map((d) => d.name).sort());
    assert.equal(declared.length, 11, 'the key, two foreign keys, six CHECKs and two unique indexes');
});

test('the minting refuses a counter minted, under its kid or another, and a duplicate by its constraint, never overwriting, with no parameter in the failure', async () => {
    const root = { projectId: C, generation: 0, keyId: K3, ciphertext: blob(5) };
    const epoch = { projectId: A, clusterId: A2, epoch: 0, keyId: K3, ciphertext: blob(6) };
    try {
        await insertRootWrap(s.db, root);
        await insertEpochWrap(s.db, epoch);
        const failures: unknown[] = [];
        for (const write of [
            () => insertRootWrap(s.db, { ...root, ciphertext: blob(7) }),
            // @lesson -- red with the minting's read held to its own kid (enclaveWraps.ts, mintOnce): under a rotation's new kid the same
            // generation lands beside the first, and the rotation keeps it and deletes the first key's only wraps.
            () => insertRootWrap(s.db, { ...root, keyId: K1, ciphertext: blob(7) }),
            () => insertRootWrap(s.db, { ...root, generation: 1, ciphertext: blob(7) }),
            () => insertEpochWrap(s.db, { ...epoch, ciphertext: blob(7) }),
            () => insertEpochWrap(s.db, { ...epoch, keyId: K2, ciphertext: blob(7) }),
            () => insertEpochWrap(s.db, { ...epoch, epoch: 1, ciphertext: blob(7) }),
            () => insertEpochWrap(s.db, { ...epoch, clusterId: B1 }),
        ]) failures.push(await write().then(() => 'written', (e: unknown) => e));
        const reduced = (f: unknown) => (f instanceof EnclaveWrapStoreFailure ? [f.code, f.constraint] : f instanceof WrapAlreadyMinted ? ['minted', f.kind] : f);
        assert.deepEqual(failures.map(reduced), [
            ['minted', 'root'],
            ['minted', 'root'],
            ['23505', 'enclave_wraps_root_in_service_uq'],
            ['minted', 'epoch'],
            ['minted', 'epoch'],
            ['23505', 'enclave_wraps_epoch_in_service_uq'],
            ['23503', 'enclave_wraps_cluster_fk'],
        ]);
        // The failure carries no parameter: no workspace, Space or kid, and none of the bytes.
        for (const f of failures as Error[]) {
            const text = `${f.message} ${JSON.stringify(f)} ${String(f.stack)}`;
            for (const parameter of [C, A, A2, B1, K3, Buffer.from(blob(7)).toString('hex').slice(0, 16), Buffer.from(blob(7)).toString('base64').slice(0, 16)]) {
                assert.ok(!text.includes(parameter), `the failure names ${parameter}`);
            }
            assert.equal(f.cause, undefined, 'the driver\'s error is left behind');
        }
        // Never overwritten: the first bytes stand.
        assert.equal(plain(await sealedOf(K3, C, null))?.ciphertext, Buffer.from(blob(5)).toString('hex'));
        assert.equal(plain(await sealedOf(K3, A, A2))?.ciphertext, Buffer.from(blob(6)).toString('hex'));
    } finally {
        await s.sql`DELETE FROM core.enclave_wraps WHERE key_id = ${K3}`;
    }
});

// ------------------------------------------------------------------------------------------------ the erasure

/** A workspace of its own for the erasure, with two Spaces, a root in service, a retired root and an epoch key in each Space. */
async function erasable(q: postgres.Sql | postgres.TransactionSql, project: string): Promise<void> {
    await q`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${project}, ${OWNER}, 'Erasable')`;
    await q`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${project}, 'space-e1', 'Space e1'), (${project}, 'space-e2', 'Space e2')`;
    await write(q, { ...ROOT, project_id: project, counter: 1 });
    await write(q, { ...ROOT, project_id: project, purpose: 4 });
    await write(q, { ...EPOCH, project_id: project, cluster_id: 'space-e1', scope: 'space-e1' });
    await write(q, { ...EPOCH, project_id: project, cluster_id: 'space-e2', scope: 'space-e2' });
}

/** The wraps of a workspace, by kind: its roots and its epoch keys, each Space's. */
async function kinds(q: postgres.Sql | postgres.TransactionSql, project: string): Promise<string[]> {
    const found = await q<{ k: string }[]>`SELECT coalesce(cluster_id, 'root') || '/' || purpose AS k FROM core.enclave_wraps
        WHERE project_id = ${project}`;
    return found.map((f) => f.k).sort();
}

test('the erasure: a project\'s delete takes its roots and its epoch keys, and leaves the other workspaces\' wraps; seen red with its key dropped', async () => {
    const others = await rolledBack(async (tx) => {
        await write(tx, ROOT);
        await write(tx, { ...EPOCH, project_id: B, cluster_id: B1, scope: B1 });
        await erasable(tx, 'prj-wraps-erased');
        const before = await kinds(tx, 'prj-wraps-erased');
        await tx`DELETE FROM core.projects WHERE project_id = 'prj-wraps-erased'`;
        return { before, after: await kinds(tx, 'prj-wraps-erased'), a: await kinds(tx, A), b: await kinds(tx, B) };
    });
    assert.deepEqual(others, { before: ['root/1', 'root/4', 'space-e1/2', 'space-e2/2'], after: [], a: ['root/1'], b: [`${B1}/2`] });
    // Red with the project's key dropped: the roots outlive their workspace; the epoch keys still go, with their Spaces.
    const cut = await rolledBack(async (tx) => {
        await tx`ALTER TABLE core.enclave_wraps DROP CONSTRAINT enclave_wraps_project_fk`;
        await erasable(tx, 'prj-wraps-erased');
        await tx`DELETE FROM core.projects WHERE project_id = 'prj-wraps-erased'`;
        return kinds(tx, 'prj-wraps-erased');
    });
    assert.deepEqual(cut, ['root/1', 'root/4']);
});

test('the erasure of a Space takes its epoch keys and spares the root and the other Spaces\'; seen red with its key dropped', async () => {
    const erased = await rolledBack(async (tx) => {
        await erasable(tx, 'prj-wraps-erased');
        await write(tx, { ...EPOCH, project_id: 'prj-wraps-erased', cluster_id: 'space-e1', scope: 'space-e1', purpose: 4, counter: 1 });
        await tx`DELETE FROM core.clusters WHERE project_id = 'prj-wraps-erased' AND cluster_id = 'space-e1'`;
        return kinds(tx, 'prj-wraps-erased');
    });
    assert.deepEqual(erased, ['root/1', 'root/4', 'space-e2/2']);
    const cut = await rolledBack(async (tx) => {
        await tx`ALTER TABLE core.enclave_wraps DROP CONSTRAINT enclave_wraps_cluster_fk`;
        await erasable(tx, 'prj-wraps-erased');
        await tx`DELETE FROM core.clusters WHERE project_id = 'prj-wraps-erased' AND cluster_id = 'space-e1'`;
        return kinds(tx, 'prj-wraps-erased');
    });
    assert.deepEqual(cut, ['root/1', 'root/4', 'space-e1/2', 'space-e2/2'], 'with the Space\'s key dropped, its epoch key outlives it');
});

// ------------------------------------------------------------------------------------------------ the rotation of K_wrap

/** The masker's stand-in: the same wrap re-sealed under `to`, its bytes another 60. The repository reads none of them. */
const rewrapped = (w: EnclaveWrap, to: string): EnclaveWrap => ({ ...w, keyId: to, ciphertext: w.ciphertext.map((b) => b ^ 0xff) });

/** Every page of a kid's wraps, `size` at a time, each page's cursor its last row. */
async function pages(keyId: string, size: number): Promise<EnclaveWrap[][]> {
    const out: EnclaveWrap[][] = [];
    let cursor: WrapCursor | null = null;
    for (;;) {
        const page = await readWrapsSealedUnder(s.db, keyId, { after: cursor, limit: size });
        if (page.length === 0) return out;
        out.push(page);
        cursor = page[page.length - 1];
    }
}

test('the rotation of K_wrap: the old kid\'s wraps read a page at a time in the key\'s order, re-written under the new kid, idempotent, then deleted, nothing of another workspace or kid touched', async () => {
    try {
        // a: two roots, the first retired, and its Spaces' epochs; b: a root and an epoch key; c: a root under another kid.
        await write(s.sql, { ...ROOT, purpose: 4 }, blob(20));
        await write(s.sql, { ...ROOT, counter: 1 }, blob(21));
        await write(s.sql, { ...EPOCH, purpose: 4 }, blob(22));
        await write(s.sql, { ...EPOCH, counter: 1 }, blob(23));
        await write(s.sql, { ...EPOCH, cluster_id: A2, scope: A2 }, blob(24));
        await write(s.sql, { ...ROOT, project_id: B }, blob(25));
        await write(s.sql, { ...EPOCH, project_id: B, cluster_id: B1, scope: B1 }, blob(26));
        await write(s.sql, { ...ROOT, project_id: C, key_id: K3 }, blob(27));
        const before = await rows();

        // Read: every K1 wrap once, in the key's order, two a page; none of K3's.
        const read = await pages(K1, 2);
        assert.deepEqual(read.map((p) => p.length), [2, 2, 2, 1]);
        const all = read.flat();
        assert.deepEqual(all.map((w) => [w.projectId, w.clusterId, w.counter, w.purpose]), [
            [A, null, 0, 4], [A, null, 1, 1], [A, A1, 0, 4], [A, A1, 1, 2], [A, A2, 0, 2], [B, null, 0, 1], [B, B1, 0, 2],
        ]);
        assert.deepEqual(all.map((w) => Buffer.from(w.ciphertext).toString('hex')), before.filter((r) => r.key_id === K1).map((r) => r.bytes), 'byte for byte');
        assert.deepEqual((await pages(K1, ROTATION_PAGE_MAX)).map((p) => p.length), [7], 'one page, at the bound');

        // Write a's re-wraps under K2, then again: the second writes nothing, and a late write of other bytes moves nothing.
        const aOnly = all.filter((w) => w.projectId === A).map((w) => rewrapped(w, K2));
        const untouched = (await rows()).filter((r) => r.project_id !== A);
        assert.equal(await writeRewrappedWraps(s.db, aOnly), 5);
        assert.equal(await writeRewrappedWraps(s.db, aOnly), 0, 'idempotent on the key');
        // A late write over the same keys, every wrap in service and other bytes: nothing written, so the retired root and
        // the retired epoch stay retired, and the first bytes stand.
        const late = aOnly.map((w) => ({ ...w, purpose: w.clusterId === null ? 1 : 2, ciphertext: blob(99) }) as EnclaveWrap);
        assert.equal(await writeRewrappedWraps(s.db, late), 0, 'a late write moves no row back');
        assert.deepEqual((await rows(s.sql, s.sql`key_id = ${K2}`)).map((r) => [r.project_id, r.cluster_id, r.counter, r.purpose, r.bytes]),
            aOnly.map((w) => [w.projectId, w.clusterId, w.counter, w.purpose, Buffer.from(w.ciphertext).toString('hex')]), 'the first re-wraps stand, bytes and purposes');
        // A re-wrap of a key not taken that would be a second root in service for the kid is refused by its constraint.
        const second = await writeRewrappedWraps(s.db, [{ ...aOnly[1], counter: 2 }]).then(() => null, (e: unknown) => e);
        assert.ok(second instanceof EnclaveWrapStoreFailure && second.code === '23505' && second.constraint === 'enclave_wraps_root_in_service_uq', String(second));

        // Delete: a's K1 rows go, each beside its re-wrap; b's, with none, stay; c's, under K3, are not read.
        assert.equal(await deleteWrapsRewrapped(s.db, K1, K2), 5);
        assert.deepEqual((await rows(s.sql, s.sql`project_id <> ${A}`)), untouched, 'nothing of another workspace touched');
        assert.deepEqual((await rows(s.sql, s.sql`project_id = ${A}`)).map((r) => r.key_id), new Array(5).fill(K2));
        assert.equal(await deleteWrapsRewrapped(s.db, K1, K2), 0, 'again, nothing');

        // b's turn: its re-wraps, then its delete; K1 seals nothing after, K3's wrap as it was.
        const bOnly = (await pages(K1, 3)).flat().map((w) => rewrapped(w, K2));
        assert.deepEqual(bOnly.map((w) => w.projectId), [B, B]);
        assert.equal(await writeRewrappedWraps(s.db, bOnly), 2);
        assert.equal(await deleteWrapsRewrapped(s.db, K1, K2), 2);
        assert.deepEqual(await pages(K1, 2), []);
        assert.deepEqual(await rows(s.sql, s.sql`key_id = ${K3}`), before.filter((r) => r.key_id === K3));
        // Each key's bytes are the re-wrap of the bytes it replaced.
        assert.deepEqual((await rows(s.sql, s.sql`key_id = ${K2}`)).map((r) => r.bytes),
            before.filter((r) => r.key_id === K1).map((r) => Buffer.from(Buffer.from(r.bytes, 'hex').map((b) => b ^ 0xff)).toString('hex')));
    } finally {
        await s.sql`DELETE FROM core.enclave_wraps`;
    }
});

test('the rotation\'s delete takes a wrap only beside its re-wrap under the new kid: a twin under a third kid leaves it', async () => {
    try {
        // a's root under K1, and the same wrap under K3, a kid of another rotation: neither is its re-wrap under K2.
        await write(s.sql, ROOT, blob(40));
        await write(s.sql, { ...ROOT, purpose: 4, key_id: K3 }, blob(41));
        assert.equal(await deleteWrapsRewrapped(s.db, K1, K2), 0);
        assert.deepEqual((await rows()).map((r) => r.key_id), [K1, K3], 'the root under K1 stays, its twin under K3 no re-wrap of it under K2');
        // The control, in the same run: its re-wrap under K2 written, the root under K1 goes, and K3's stays.
        assert.equal(await writeRewrappedWraps(s.db, [rewrapped((await pages(K1, 1))[0][0], K2)]), 1);
        assert.equal(await deleteWrapsRewrapped(s.db, K1, K2), 1);
        assert.deepEqual((await rows()).map((r) => r.key_id), [K2, K3]);
    } finally {
        await s.sql`DELETE FROM core.enclave_wraps`;
    }
});

test('@lesson a row\'s re-wrap is the row of its whole identity under the new kid: read by workspace, purpose, Space and counter, and the delete leaves an old row beside a row of another purpose at its key', async () => {
    const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
    try {
        // a's root retired at generation 0 under K1, and at its key under K2 a root in service at generation 0: no re-wrap of it.
        await write(s.sql, { ...ROOT, purpose: 4 }, blob(50));
        await write(s.sql, { ...ROOT, key_id: K2 }, blob(51));
        const retired = { projectId: A, purpose: 4 as const, clusterId: null, counter: 0 };
        assert.equal(await readRewrap(s.db, retired, K2), null, 'a row of another purpose at its key is no re-wrap of it');
        assert.equal(plain(await readRewrap(s.db, { ...retired, purpose: 1 }, K2))?.ciphertext, hex(blob(51)), 'the control: that row, by its own identity');
        assert.equal(await deleteWrapsRewrapped(s.db, K1, K2), 0);
        assert.deepEqual((await rows()).map((r) => [r.purpose, r.key_id]), [[4, K1], [1, K2]], 'the retired root under K1 stays');
        // Its re-wrap of its whole identity written in that row's place: found, and the old row goes beside it.
        await s.sql`DELETE FROM core.enclave_wraps WHERE key_id = ${K2}`;
        await write(s.sql, { ...ROOT, purpose: 4, key_id: K2 }, blob(52));
        assert.equal(plain(await readRewrap(s.db, retired, K2))?.ciphertext, hex(blob(52)));
        // An epoch key, by its Space and its epoch: not another Space's, not another epoch's, not another kid's.
        await write(s.sql, { ...EPOCH, counter: 3 }, blob(53));
        await write(s.sql, { ...EPOCH, counter: 3, key_id: K2 }, blob(54));
        await write(s.sql, { ...EPOCH, cluster_id: A2, scope: A2, counter: 3, key_id: K2 }, blob(55));
        const epoch = { projectId: A, purpose: 2 as const, clusterId: A1, counter: 3 };
        assert.equal(plain(await readRewrap(s.db, epoch, K2))?.ciphertext, hex(blob(54)));
        assert.deepEqual([await readRewrap(s.db, { ...epoch, counter: 4 }, K2), await readRewrap(s.db, { ...epoch, clusterId: B1 }, K2), await readRewrap(s.db, epoch, K3)], [null, null, null]);
        assert.equal(await deleteWrapsRewrapped(s.db, K1, K2), 2);
        assert.deepEqual((await rows()).map((r) => [r.purpose, r.scope, r.counter, r.key_id]), [[4, '', 0, K2], [2, A1, 3, K2], [2, A2, 3, K2]]);
        // Not another workspace's, the one part of the identity no case above holds: b's retired root asked under K2, where a's stands at the
        // same purpose, Space and counter, and none of b's; then b's own, written, found.
        assert.equal(await readRewrap(s.db, { ...retired, projectId: B }, K2), null, 'another workspace\'s row at its key is no re-wrap of it');
        await write(s.sql, { ...ROOT, project_id: B, purpose: 4, key_id: K2 }, blob(56));
        assert.equal(plain(await readRewrap(s.db, { ...retired, projectId: B }, K2))?.ciphertext, hex(blob(56)));
    } finally {
        await s.sql`DELETE FROM core.enclave_wraps`;
    }
});

test('@lesson the rotation\'s delete takes an old row only beside a re-wrap of its whole identity: a near twin of another workspace, Space, counter or purpose leaves it, each beside a pair the same delete takes', async () => {
    // Red with any one part of the identity out of the delete (enclaveWraps.ts, deleteWrapsRewrapped): it takes the only wrap of a key beside a
    // near twin that differs in that part alone.
    const cases: [Record<string, unknown>, Record<string, unknown>, string][] = [
        [{ ...ROOT, project_id: B }, { ...ROOT, key_id: K2 }, 'another workspace'],
        [{ ...EPOCH, cluster_id: A2, scope: A2 }, { ...EPOCH, key_id: K2 }, 'another Space'],
        [{ ...EPOCH, purpose: 4, counter: 1 }, { ...EPOCH, purpose: 4, key_id: K2 }, 'another counter'],
        [{ ...ROOT, purpose: 4, counter: 3 }, { ...ROOT, counter: 3, key_id: K2 }, 'another purpose'],
    ];
    for (const [lone, near, what] of cases) {
        try {
            await write(s.sql, lone, blob(60));
            await write(s.sql, near, blob(61));
            // The pair, in the same run: a retired epoch key of a1 and its re-wrap of the whole identity, which the delete takes.
            await write(s.sql, { ...EPOCH, purpose: 4, counter: 9 }, blob(62));
            await write(s.sql, { ...EPOCH, purpose: 4, counter: 9, key_id: K2 }, blob(63));
            assert.equal(await deleteWrapsRewrapped(s.db, K1, K2), 1, `${what}: the pair alone`);
            assert.deepEqual((await rows(s.sql, s.sql`key_id = ${K1}`)).map((r) => [r.project_id, r.purpose, r.scope, r.counter]),
                [[lone.project_id, lone.purpose, lone.scope, lone.counter]], `${what}: the old row beside its near twin stays`);
        } finally {
            await s.sql`DELETE FROM core.enclave_wraps`;
        }
    }
});

test('@lesson a near twin on the other side -- after the row in a part of its identity, of a purpose above it, or of its own purpose under a third kid -- is no re-wrap either: readRewrap finds none, the delete leaves the row', async () => {
    // The near twins above sit on one side, before the old row or of a lower purpose; these on the other. Red with a part of the identity
    // compared with >= in readRewrap, a twin under any other kid counted, or an in-service row taken beside a retired twin.
    const asked = (r: Record<string, unknown>) => ({ projectId: r.project_id as string, purpose: r.purpose as 1 | 2 | 4, clusterId: r.cluster_id as string | null, counter: r.counter as number });
    const cases: [Record<string, unknown>, Record<string, unknown>, string][] = [
        [{ ...ROOT, purpose: 4 }, { ...ROOT, project_id: B, purpose: 4, key_id: K2 }, 'another workspace, after'],
        [{ ...EPOCH }, { ...EPOCH, cluster_id: A2, scope: A2, key_id: K2 }, 'another Space, after'],
        [{ ...EPOCH, purpose: 4 }, { ...EPOCH, purpose: 4, counter: 5, key_id: K2 }, 'another counter, above'],
        [{ ...ROOT }, { ...ROOT, purpose: 4, key_id: K2 }, 'a root in service beside a retired twin under the new kid'],
        [{ ...EPOCH }, { ...EPOCH, purpose: 4, key_id: K2 }, 'an epoch key in service beside a retired twin under the new kid'],
        [{ ...ROOT }, { ...ROOT, key_id: K3 }, 'a twin of its own purpose under a third kid'],
    ];
    for (const [old, near, what] of cases) {
        try {
            await write(s.sql, old, blob(70));
            await write(s.sql, near, blob(71));
            assert.equal(await readRewrap(s.db, asked(old), K2), null, `${what}: no re-wrap read`);
            assert.equal(await deleteWrapsRewrapped(s.db, K1, K2), 0, `${what}: the old row stays`);
            // The control, in the same run: the near twin gone, the row's own twin under the new kid read, and the old row
            // taken beside it.
            await s.sql`DELETE FROM core.enclave_wraps WHERE key_id <> ${K1}`;
            await write(s.sql, { ...old, key_id: K2 }, blob(72));
            assert.equal(plain(await readRewrap(s.db, asked(old), K2))?.ciphertext, Buffer.from(blob(72)).toString('hex'), `${what}: its own twin read`);
            assert.equal(await deleteWrapsRewrapped(s.db, K1, K2), 1, `${what}: and the old row taken beside it`);
        } finally {
            await s.sql`DELETE FROM core.enclave_wraps`;
        }
    }
});

test('the rotation refuses one kid for both, and a page of no row or past its bound, before any statement; and writes nothing for no wrap', async () => {
    try {
        await write(s.sql, ROOT, blob(30));
        await assert.rejects(deleteWrapsRewrapped(s.db, K1, K1), RangeError);
        assert.equal((await rows()).length, 1, 'the wrap stands: one kid for both would read each row as its own re-wrap');
        for (const limit of [0, -1, 1.5, ROTATION_PAGE_MAX + 1, Number.NaN]) {
            await assert.rejects(readWrapsSealedUnder(s.db, K1, { after: null, limit }), RangeError, String(limit));
        }
        assert.equal((await readWrapsSealedUnder(s.db, K1, { after: null, limit: 1 })).length, 1, 'the control: a page of one');
        await assert.rejects(writeRewrappedWraps(s.db, new Array<EnclaveWrap>(ROTATION_PAGE_MAX + 1).fill(rewrapped((await pages(K1, 1))[0][0], K2))), RangeError);
        assert.equal(await writeRewrappedWraps(s.db, []), 0);
        assert.deepEqual((await rows()).map((r) => r.key_id), [K1]);
    } finally {
        await s.sql`DELETE FROM core.enclave_wraps`;
    }
});

test('two mintings of one counter at once take turns on the parent\'s lock: the second reads the first\'s row, and is refused', async (t) => {
    // @lesson -- the check is a statement after the lock's, so that it reads what the minting that held the lock committed: red with the parent's
    // row not locked (enclaveWraps.ts, mintOnce), the second minting ending without a wait. A minting that holds the project's row here stands
    // for the first; the second waits.
    const root = { projectId: C, generation: 2, keyId: K2, ciphertext: blob(8) };
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    let locked: () => void = () => {};
    const lockTaken = new Promise<void>((r) => { locked = r; });
    const first = s.sql.begin(async (tx) => {
        await tx`SELECT project_id FROM core.projects WHERE project_id = ${C} FOR NO KEY UPDATE`;
        locked();
        await held;
        await tx`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext)
                 VALUES (${C}, 1, NULL, '', 2, ${K1}, ${Buffer.from(blob(9))})`;
    });
    try {
        // The second minting starts once the first holds the project's row: started at once, it may take the row first, and end without waiting.
        await Promise.race([lockTaken, first]);
        const second = insertRootWrap(s.db, root).then(() => 'written', (e: unknown) => (e instanceof WrapAlreadyMinted ? `minted ${e.kind}` : e));
        await heldWaitsReach(t, s.sql, s.name, 1, 'the second minting, on the parent\'s lock', second);
        release();
        await first;
        assert.equal(await second, 'minted root');
        const rows = await s.sql<{ key: string }[]>`SELECT key_id AS key FROM core.enclave_wraps WHERE project_id = ${C} AND counter = 2`;
        assert.deepEqual(rows.map((r) => r.key), [K1], 'the first minting\'s row alone');
    } finally {
        release();
        await first.catch(() => {});
        await s.sql`DELETE FROM core.enclave_wraps WHERE project_id = ${C} AND counter = 2`;
    }
});

/**
 * Two mintings of the root of C at `generation`, at once: the first holds the project's row while the second, through `db`, waits on it, then
 * writes its wrap under K1; what the second answered, and the kids of the wraps the generation ends with, which are then deleted.
 */
async function race(db: Database, generation: number, t: TestContext): Promise<{ readonly second: unknown; readonly kids: readonly string[] }> {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    let locked: () => void = () => {};
    const lockTaken = new Promise<void>((r) => { locked = r; });
    const first = s.sql.begin(async (tx) => {
        await tx`SELECT project_id FROM core.projects WHERE project_id = ${C} FOR NO KEY UPDATE`;
        locked();
        await held;
        await tx`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext)
                 VALUES (${C}, 1, NULL, '', ${generation}, ${K1}, ${Buffer.from(blob(12))})`;
    });
    try {
        await Promise.race([lockTaken, first]);
        const second = insertRootWrap(db, { projectId: C, generation, keyId: K2, ciphertext: blob(13) })
            .then(() => 'written', (e: unknown) => (e instanceof WrapAlreadyMinted ? `minted ${e.kind}` : e));
        await heldWaitsReach(t, s.sql, s.name, 1, 'the second minting, on the parent\'s lock', second);
        release();
        await first;
        const answered = await second;
        const kids = await s.sql<{ kid: string }[]>`SELECT key_id AS kid FROM core.enclave_wraps WHERE project_id = ${C} AND counter = ${generation} ORDER BY key_id COLLATE "C"`;
        return { second: answered, kids: kids.map((r) => r.kid) };
    } finally {
        release();
        await first.catch(() => {});
        await s.sql`DELETE FROM core.enclave_wraps WHERE project_id = ${C} AND counter = ${generation}`;
    }
}

// @lesson -- the level is the client's, named in its BEGIN and at its session's start (packages/db/src/index.ts): red with neither naming it.
// At REPEATABLE READ the read after the parent's lock keeps the snapshot of the lock's statement, taken before the wait, and a second minting
// of one counter under another kid lands beside the first; a rotation of K_wrap would then delete the first root's only wrap. No minting reads
// its level.
test('@lesson a minting runs at READ COMMITTED, the level its client names, on a database whose default is REPEATABLE READ: the second of two mintings of one counter waits on the parent\'s lock, then finds the first and writes nothing; through a client that names no level both land', async (t) => {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    await s.sql.unsafe(`ALTER DATABASE "${s.name}" SET default_transaction_isolation = 'repeatable read'`);
    const product = connectDatabase(u.toString(), { max: 1 });
    const plain = postgres(u.toString(), { max: 1, onnotice: () => {} });
    try {
        assert.deepEqual(await race(product.db, 6, t), { second: 'minted root', kids: [K1] }, 'the product\'s client: the first minting\'s wrap alone');
        assert.deepEqual(await race(drizzle(plain), 7, t), { second: 'written', kids: [K1, K2] }, 'a client that names no level: two wraps of one counter');
    } finally {
        await plain.end({ timeout: 5 });
        await product.close();
        await s.sql.unsafe(`ALTER DATABASE "${s.name}" RESET default_transaction_isolation`);
    }
});
