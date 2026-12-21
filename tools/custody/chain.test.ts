// The custody's chain, end to end: the masker mints, the core stores, the masker opens. It is the one place the two
// halves of the custody meet, since gate 2 keeps each service's suites out of the other (masker-reaches-no-core,
// core-reaches-no-masker); what crosses here is what the channel between them carries, the bytes of a wrap and its
// row's columns, and nothing else. A root and an epoch key open after the core's round trip, on another replica too,
// and under no other workspace or Space. In K_wrap's rotation through the core's rows, a second minting in its window
// is refused, an interrupted run completes when run again, a row under the new kid that holds another key stops it,
// and what a replica without the new key mints behind its cursor stays under the old kid. After the erasure the core
// carries nothing, and the masker's cache lets the keys go at its TTL.
//
// Needs a server, as the core's repository suites (services/core/src/repositories/testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { openRegistryValue, sealRegistryValue, systemRandom } from '../../services/masker/src/codec/gbc1.ts';
import type { Custody } from '../../services/masker/src/custody/custody.ts';
import { WRAP_KID_LABEL, WrapRefused, sealSelfWrap } from '../../services/masker/src/custody/gbwrap.ts';
import { freshSymmetricKey, type SymmetricKey } from '../../services/masker/src/custody/keyring.ts';
import { startCustody } from '../../services/masker/src/custody/start.ts';
import { manualScheduler, storeOf, testCustody } from '../../services/masker/src/custody/testing/material.ts';
import type { MintedWrap, SelfWrap } from '../../services/masker/src/custody/types.ts';
import {
    ROTATION_PAGE_MAX, WrapAlreadyMinted, deleteWrapsRewrapped, insertEpochWrap, insertRootWrap, readRewrap, readWrapsSealedUnder, writeRewrappedWraps,
    type EnclaveWrap, type WrapCursor,
} from '../../services/core/src/repositories/enclaveWraps.ts';
import { createScratchDatabase, type ScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';

let s: ScratchDatabase;
const OWNER = 'owner-chain';
const A = 'prj-chain-a';
const B = 'prj-chain-b';
const A1 = 'space-a1';
const A2 = 'space-a2';
const B1 = 'space-b1';
const ENTITY = '0123456789abcdef';

before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) VALUES (${OWNER})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${A}, ${OWNER}, 'Chain a'), (${B}, ${OWNER}, 'Chain b')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name)
                VALUES (${A}, ${A1}, 'Space a1'), (${A}, ${A2}, 'Space a2'), (${B}, ${B1}, 'Space b1')`;
});
after(async () => { await s?.drop(); });

/** What the core stores of a root the masker minted: the masker's columns under the core's names. */
function rootRow(m: MintedWrap) {
    assert.equal(m.purpose, 1);
    assert.equal(m.space, null);
    return { projectId: m.workspace, generation: m.counter, keyId: m.kid, ciphertext: m.blob };
}

/** What the core stores of an epoch key the masker minted. */
function epochRow(m: MintedWrap) {
    assert.equal(m.purpose, 2);
    assert.ok(m.space !== null);
    return { projectId: m.workspace, clusterId: m.space, epoch: m.counter, keyId: m.kid, ciphertext: m.blob };
}

/** What the core carries back with a request: the row as the masker reads it, the workspace left out (the request's). */
function carried(row: EnclaveWrap | null): SelfWrap {
    assert.ok(row !== null, 'the core holds the row');
    return { purpose: row.purpose, space: row.clusterId, counter: row.counter, kid: row.keyId, blob: row.ciphertext };
}

/** A whole row, workspace included, as the rotation hands it to the masker and back. */
const asMinted = (row: EnclaveWrap): MintedWrap => ({ ...carried(row), workspace: row.projectId });
const asRow = (m: MintedWrap): EnclaveWrap => ({ projectId: m.workspace, purpose: m.purpose, clusterId: m.space, counter: m.counter, keyId: m.kid, ciphertext: m.blob });

function code(f: () => unknown): string {
    try {
        f();
        return 'opened';
    } catch (error) {
        if (error instanceof WrapRefused) return error.code;
        throw error;
    }
}

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

/** Every wrap `kid` seals, as the core reads them for the rotation, a page at a time. */
async function sealedUnder(kid: string): Promise<EnclaveWrap[]> {
    const out: EnclaveWrap[] = [];
    for (let cursor: WrapCursor | null = null; ;) {
        const page = await readWrapsSealedUnder(s.db, kid, { after: cursor, limit: ROTATION_PAGE_MAX });
        out.push(...page);
        if (page.length < ROTATION_PAGE_MAX) return out;
        const last = page[page.length - 1];
        cursor = { projectId: last.projectId, clusterId: last.clusterId, counter: last.counter };
    }
}

/** The root in service of `workspace` that `kid` seals, among the kid's wraps the core reads; null where it holds none. */
const rootOf = async (workspace: string, kid: string) => (await sealedUnder(kid)).find((w) => w.projectId === workspace && w.purpose === 1) ?? null;

/** The epoch key of `space` at `epoch` that `kid` seals, in service or retired; null where the core holds none. */
const epochKeyOf = async (workspace: string, space: string, epoch: number, kid: string) =>
    (await sealedUnder(kid)).find((w) => w.projectId === workspace && w.clusterId === space && w.counter === epoch) ?? null;

/**
 * K_wrap's rotation: the old kid's rows a page at a time, re-wrapped by a masker that holds both keys, written under the
 * new kid. Where a page's write is short, each row's twin is read by its whole identity and the masker says whether it holds
 * the very key of the old row, or the rotation stops and the old rows stay: the core cannot tell a re-wrap from another key.
 */
async function rotate(masker: Custody, oldKid: string, newKid: string, pageSize: number,
    afterPage: (pages: number) => Promise<void> = async () => {}): Promise<{ readonly written: number; readonly deleted: number }> {
    let cursor: WrapCursor | null = null;
    let written = 0;
    let pages = 0;
    for (;;) {
        const page = await readWrapsSealedUnder(s.db, oldKid, { after: cursor, limit: pageSize });
        if (page.length === 0) break;
        const rewrapped = masker.rewrap(page.map(asMinted));
        assert.ok(rewrapped.every((m) => m.kid === newKid));
        const wrote = await writeRewrappedWraps(s.db, rewrapped.map(asRow));
        if (wrote < page.length) {
            for (const row of page) {
                const twin = await readRewrap(s.db, row, newKid);
                assert.ok(twin !== null && masker.holdsSameKey(asMinted(row), asMinted(twin)), 'a row under the new kid that is another key: the rotation stops, and the old rows stay');
            }
        }
        written += wrote;
        const last = page[page.length - 1];
        cursor = { projectId: last.projectId, clusterId: last.clusterId, counter: last.counter };
        await afterPage(++pages);
    }
    return { written, deleted: await deleteWrapsRewrapped(s.db, oldKid, newKid) };
}

test('the masker mints, the core stores and carries back, the masker opens: on the masker that minted and on another replica', async () => {
    const { custody, material, clock } = await testCustody();
    const root = custody.mintWorkspaceRoot(A);
    const epoch = custody.mintSpaceEpochKey(A, A1);
    await insertRootWrap(s.db, rootRow(root));
    await insertEpochWrap(s.db, epochRow(epoch));

    const storedRoot = await rootOf(A, custody.wrapKid());
    const storedEpoch = await epochKeyOf(A, A1, 0, custody.wrapKid());
    assert.equal(hex(carried(storedRoot).blob), hex(root.blob), 'the core hands back the bytes it was given');
    const keys = custody.openRoot(A, carried(storedRoot));
    const k = custody.openEpochKey(A, A1, carried(storedEpoch), 'encrypt');
    assert.equal(code(() => custody.openEpochKey(A, A2, carried(storedEpoch), 'encrypt')), 'wrap_unopenable', 'a1\'s epoch key as a2\'s');
    const context = { workspace: A, space: A1, entity: ENTITY };
    const sealed = sealRegistryValue(k, 0, context, 'alice walker', systemRandom);

    // Another replica: the same secrets, K_wrap equal across replicas, its own cache.
    const replica = await startCustody({ store: storeOf(material.text), anchor: material.anchor.spec, clock });
    const later = await epochKeyOf(A, A1, 0, replica.wrapKid());
    assert.equal(openRegistryValue(replica.openEpochKey(A, A1, carried(later), 'decrypt'), context, sealed), 'alice walker');
    assert.equal(hex(replica.openRoot(A, carried(await rootOf(A, replica.wrapKid()))).tag), hex(keys.tag));
    assert.deepEqual(replica.counts(), { opened: 2, cached: 0 });
});

test('a row the core carries for another workspace or Space does not open', async () => {
    const { custody } = await testCustody();
    await insertRootWrap(s.db, rootRow(custody.mintWorkspaceRoot(B)));
    await insertEpochWrap(s.db, epochRow(custody.mintSpaceEpochKey(B, B1)));
    const b = await rootOf(B, custody.wrapKid());
    const b1 = await epochKeyOf(B, B1, 0, custody.wrapKid());
    // The control: B's rows open under B.
    assert.equal(code(() => custody.openRoot(B, carried(b))), 'opened');
    assert.equal(code(() => custody.openEpochKey(B, B1, carried(b1), 'encrypt')), 'opened');
    // B's root under A, B's Space's key as A's: the associated data is the request's.
    assert.equal(code(() => custody.openRoot(A, carried(b))), 'wrap_unopenable');
    assert.equal(code(() => custody.openEpochKey(A, B1, carried(b1), 'encrypt')), 'wrap_unopenable');
    assert.equal(code(() => custody.openEpochKey(B, A2, { ...carried(b1), space: A2 }, 'encrypt')), 'wrap_unopenable');
});

test('K_wrap\'s rotation through the core\'s rows', async () => {
    const old: SymmetricKey = freshSymmetricKey(WRAP_KID_LABEL, systemRandom);
    const fresh: SymmetricKey = freshSymmetricKey(WRAP_KID_LABEL, systemRandom);
    const W = 'prj-chain-w';
    const W1 = 'space-w1';
    const W2 = 'space-w2';
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${W}, ${OWNER}, 'Chain w')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${W}, ${W1}, 'Space w1'), (${W}, ${W2}, 'Space w2')`;

    const first = (await testCustody({ wrapKeys: [old] })).custody;
    await insertRootWrap(s.db, rootRow(first.mintWorkspaceRoot(W)));
    await insertEpochWrap(s.db, epochRow(first.mintSpaceEpochKey(W, W1)));
    await insertEpochWrap(s.db, epochRow(first.mintSpaceEpochKey(W, W2)));
    const keysBefore = {
        tag: hex(first.openRoot(W, carried(await rootOf(W, old.kid))).tag),
        w1: hex(first.openEpochKey(W, W1, carried(await epochKeyOf(W, W1, 0, old.kid)), 'decrypt')),
        w2: hex(first.openEpochKey(W, W2, carried(await epochKeyOf(W, W2, 0, old.kid)), 'decrypt')),
    };

    // The masker that holds both keys, the new one current. The control: it opens the old rows before any re-wrap.
    const both = (await testCustody({ wrapKeys: [fresh, old] })).custody;
    assert.equal(both.wrapKid(), fresh.kid);
    assert.equal(hex(both.openRoot(W, carried(await rootOf(W, old.kid))).tag), keysBefore.tag);
    // @lesson -- a core in error mints again in the rotation's window, under the new kid: refused.
    await assert.rejects(insertRootWrap(s.db, rootRow(both.mintWorkspaceRoot(W))), WrapAlreadyMinted);
    await assert.rejects(insertEpochWrap(s.db, epochRow(both.mintSpaceEpochKey(W, W1))), WrapAlreadyMinted);

    // The rotation: the old kid's rows a page at a time, re-wrapped by the masker, written under the new kid.
    assert.deepEqual(await rotate(both, old.kid, fresh.kid, ROTATION_PAGE_MAX), { written: 3, deleted: 3 });
    assert.equal(await rootOf(W, old.kid), null, 'the old kid\'s rows are gone');
    assert.equal(await epochKeyOf(W, W1, 0, old.kid), null);

    // A masker that holds the new key alone opens every wrap, to the very keys of before; the old masker opens none.
    const after2 = (await testCustody({ wrapKeys: [fresh] })).custody;
    const root = carried(await rootOf(W, fresh.kid));
    const w1 = carried(await epochKeyOf(W, W1, 0, fresh.kid));
    const w2 = carried(await epochKeyOf(W, W2, 0, fresh.kid));
    assert.equal(hex(after2.openRoot(W, root).tag), keysBefore.tag, 'the root is the same: no tag changes');
    assert.equal(hex(after2.openEpochKey(W, W1, w1, 'decrypt')), keysBefore.w1);
    assert.equal(hex(after2.openEpochKey(W, W2, w2, 'decrypt')), keysBefore.w2);
    assert.equal(code(() => first.openRoot(W, root)), 'wrap_key_unknown');
});

test('the erasure: a project\'s delete leaves the core nothing to carry, and the masker lets its keys go at the cache\'s TTL', async () => {
    const { custody, clock } = await testCustody();
    const E = 'prj-chain-e';
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${E}, ${OWNER}, 'Chain e')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${E}, 'space-e1', 'Space e1')`;
    await insertRootWrap(s.db, rootRow(custody.mintWorkspaceRoot(E)));
    await insertEpochWrap(s.db, epochRow(custody.mintSpaceEpochKey(E, 'space-e1')));
    custody.openRoot(E, carried(await rootOf(E, custody.wrapKid())));
    custody.openEpochKey(E, 'space-e1', carried(await epochKeyOf(E, 'space-e1', 0, custody.wrapKid())), 'encrypt');

    await s.sql`DELETE FROM core.projects WHERE project_id = ${E}`;
    assert.equal(await rootOf(E, custody.wrapKid()), null);
    assert.equal(await epochKeyOf(E, 'space-e1', 0, custody.wrapKid()), null);
    // What the masker opened stays in its cache until the TTL: no request reaches it, and the sweeper lets it go at five minutes.
    const scheduler = manualScheduler();
    const swept: number[] = [];
    const sweeper = custody.startSweeper(scheduler, undefined, (dropped) => swept.push(dropped));
    scheduler.run();
    clock.advance(5 * 60 * 1000);
    scheduler.run();
    sweeper.stop();
    assert.deepEqual(swept, [0, 2], 'before the TTL nothing goes; at the TTL the root and the epoch key go');
});

test('@lesson an interrupted rotation of K_wrap, run again, completes; a row under the new kid that is another key stops it, the old rows kept', async () => {
    const old: SymmetricKey = freshSymmetricKey(WRAP_KID_LABEL, systemRandom);
    const fresh: SymmetricKey = freshSymmetricKey(WRAP_KID_LABEL, systemRandom);
    const I = 'prj-chain-i';
    const F = 'prj-chain-f';
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${I}, ${OWNER}, 'Chain i'), (${F}, ${OWNER}, 'Chain f')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${I}, 'space-i1', 'Space i1'), (${I}, 'space-i2', 'Space i2')`;
    const first = (await testCustody({ wrapKeys: [old] })).custody;
    await insertRootWrap(s.db, rootRow(first.mintWorkspaceRoot(I)));
    await insertEpochWrap(s.db, epochRow(first.mintSpaceEpochKey(I, 'space-i1')));
    await insertEpochWrap(s.db, epochRow(first.mintSpaceEpochKey(I, 'space-i2')));
    const tagBefore = hex(first.openRoot(I, carried(await rootOf(I, old.kid))).tag);
    const both = (await testCustody({ wrapKeys: [fresh, old] })).custody;

    // Interrupted: one page of one row re-wrapped and written, and the runner stopped before any delete.
    const [one] = await readWrapsSealedUnder(s.db, old.kid, { after: null, limit: 1 });
    assert.equal(await writeRewrappedWraps(s.db, both.rewrap([asMinted(one)]).map(asRow)), 1);
    // Run again from the start: the first page's write is short, its row a re-wrap the masker tells, and it completes.
    assert.deepEqual(await rotate(both, old.kid, fresh.kid, 1), { written: 2, deleted: 3 });
    const newOnly = (await testCustody({ wrapKeys: [fresh] })).custody;
    assert.equal(hex(newOnly.openRoot(I, carried(await rootOf(I, fresh.kid))).tag), tagBefore, 'the root is the same');

    // Another key under the new kid at a row's counter -- written past the minting, as only a core that bypasses it can --
    // stops the rotation, and the old row stays.
    await insertRootWrap(s.db, rootRow(first.mintWorkspaceRoot(F)));
    const foreign = sealSelfWrap(fresh.key, { purpose: 1, workspace: F, space: null, recipient: fresh.kid, counter: 0 }, new Uint8Array(randomBytes(32)), systemRandom);
    await writeRewrappedWraps(s.db, [{ projectId: F, purpose: 1, clusterId: null, counter: 0, keyId: fresh.kid, ciphertext: foreign }]);
    await assert.rejects(rotate(both, old.kid, fresh.kid, ROTATION_PAGE_MAX), /another key: the rotation stops/);
    assert.notEqual(await rootOf(F, old.kid), null, 'the old row stays');
});

/** An authentic wrap of the masker's under a K_wrap of the suite's, as the masker seals one: a fresh key of 32 bytes. */
function sealedRow(under: SymmetricKey, workspace: string, space: string | null, purpose: 1 | 2 | 4, counter: number): EnclaveWrap {
    return {
        projectId: workspace, purpose, clusterId: space, counter, keyId: under.kid,
        ciphertext: sealSelfWrap(under.key, { purpose, workspace, space, recipient: under.kid, counter }, new Uint8Array(randomBytes(32)), systemRandom),
    };
}

test('@lesson an interrupted rotation of K_wrap runs again over a retired root beside its successor, and over a Space\'s retired epoch key beside the next: each twin read by its whole identity, the masker saying it holds the old key', async () => {
    const old: SymmetricKey = freshSymmetricKey(WRAP_KID_LABEL, systemRandom);
    const fresh: SymmetricKey = freshSymmetricKey(WRAP_KID_LABEL, systemRandom);
    const both = (await testCustody({ wrapKeys: [fresh, old] })).custody;
    const U = 'prj-chain-uninterrupted';
    const R = 'prj-chain-roots';
    const E = 'prj-chain-epochs';
    const E1 = 'space-chain-e1';
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${U}, ${OWNER}, 'Chain u'), (${R}, ${OWNER}, 'Chain r'), (${E}, ${OWNER}, 'Chain e')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${E}, ${E1}, 'Space of the chain')`;
    // Two roots of a workspace, written past the minting as a rotation's writer writes: one retired at generation 0 and
    // its successor in service at generation 1, under the old kid.
    const roots = (w: string) => [sealedRow(old, w, null, 4, 0), sealedRow(old, w, null, 1, 1)];
    // The control: run once, uninterrupted, the rotation writes both and deletes both.
    await writeRewrappedWraps(s.db, roots(U));
    assert.deepEqual(await rotate(both, old.kid, fresh.kid, 1), { written: 2, deleted: 2 });
    // The two roots of another workspace, and the same over epoch keys: a Space's epoch key retired at epoch 0 and the next
    // in service at 1. Every re-wrap written, the run stopped before the delete, then run again a row a page.
    const rows = [...roots(R), sealedRow(old, E, E1, 4, 0), sealedRow(old, E, E1, 2, 1)];
    await writeRewrappedWraps(s.db, rows);
    const keysBefore = {
        successor: hex(both.openRoot(R, carried(rows[1])).tag),
        retiredEpoch: hex(both.openEpochKey(E, E1, carried(rows[2]), 'decrypt')),
        epoch: hex(both.openEpochKey(E, E1, carried(rows[3]), 'decrypt')),
    };
    const page = await readWrapsSealedUnder(s.db, old.kid, { after: null, limit: 10 });
    assert.deepEqual(page.map((w) => [w.projectId, w.purpose, w.clusterId, w.counter]), [[E, 4, E1, 0], [E, 2, E1, 1], [R, 4, null, 0], [R, 1, null, 1]]);
    assert.equal(await writeRewrappedWraps(s.db, both.rewrap(page.map(asMinted)).map(asRow)), 4);
    assert.deepEqual(await rotate(both, old.kid, fresh.kid, 1), { written: 0, deleted: 4 });
    assert.deepEqual(await readWrapsSealedUnder(s.db, old.kid, { after: null, limit: 10 }), [], 'the old kid\'s rows are gone');
    // A masker that holds the new key alone: each re-wrap holds the key of before, and a retired one is still refused for use.
    const newOnly = (await testCustody({ wrapKeys: [fresh] })).custody;
    const [retiredRoot, successor, retiredEpoch, epoch] = await Promise.all(rows.map(async (row) => carried(await readRewrap(s.db, row, fresh.kid))));
    assert.equal(hex(newOnly.openRoot(R, successor).tag), keysBefore.successor, 'the successor is the same root');
    assert.equal(code(() => newOnly.openRoot(R, retiredRoot)), 'epoch_retired', 'the retired root, re-wrapped, still masks nothing');
    assert.equal(hex(newOnly.openEpochKey(E, E1, retiredEpoch, 'decrypt')), keysBefore.retiredEpoch);
    assert.equal(code(() => newOnly.openEpochKey(E, E1, retiredEpoch, 'encrypt')), 'epoch_retired', 'the retired epoch key, re-wrapped, still encrypts nothing');
    assert.equal(hex(newOnly.openEpochKey(E, E1, epoch, 'encrypt')), keysBefore.epoch);
});

test('@lesson a row under the new kid at an old row\'s whole identity that holds another key stops a rotation run again, and so does one of another purpose at its key; the old rows stay', async () => {
    const old: SymmetricKey = freshSymmetricKey(WRAP_KID_LABEL, systemRandom);
    const fresh: SymmetricKey = freshSymmetricKey(WRAP_KID_LABEL, systemRandom);
    const both = (await testCustody({ wrapKeys: [fresh, old] })).custody;
    const P = 'prj-chain-another-key';
    const Q = 'prj-chain-another-purpose';
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${P}, ${OWNER}, 'Chain p'), (${Q}, ${OWNER}, 'Chain q')`;
    // The retired root's identity under the new kid holding another key -- written past the minting, as only a core that
    // bypasses it can --: the masker says no, and the rotation stops before any delete.
    await writeRewrappedWraps(s.db, [sealedRow(old, P, null, 4, 0), sealedRow(fresh, P, null, 4, 0)]);
    await assert.rejects(rotate(both, old.kid, fresh.kid, ROTATION_PAGE_MAX), /another key: the rotation stops/);
    assert.equal((await readWrapsSealedUnder(s.db, old.kid, { after: null, limit: 10 })).filter((w) => w.projectId === P).length, 1, 'the old row stays');
    await s.sql`DELETE FROM core.enclave_wraps WHERE project_id = ${P}`;
    // A root in service at generation 0 under the new kid where the old row is the root retired at 0: no re-wrap of it,
    // its twin none, and the rotation stops.
    await writeRewrappedWraps(s.db, [sealedRow(old, Q, null, 4, 0), sealedRow(fresh, Q, null, 1, 0)]);
    await assert.rejects(rotate(both, old.kid, fresh.kid, ROTATION_PAGE_MAX), /another key: the rotation stops/);
    assert.equal((await readWrapsSealedUnder(s.db, old.kid, { after: null, limit: 10 })).filter((w) => w.projectId === Q).length, 1, 'the old row stays');
    await s.sql`DELETE FROM core.enclave_wraps WHERE project_id = ${Q}`;
    // The control: the same identity holding the same key, the masker's re-wrap, and the rotation completes.
    const row = sealedRow(old, P, null, 4, 0);
    await writeRewrappedWraps(s.db, [row, ...both.rewrap([asMinted(row)]).map(asRow)]);
    assert.deepEqual(await rotate(both, old.kid, fresh.kid, ROTATION_PAGE_MAX), { written: 0, deleted: 1 });
});

test('@lesson a replica not yet given the new K_wrap mints behind the rotation\'s cursor: the delete keeps that root and that epoch key, the only wraps of their keys, under the old kid', async () => {
    // A wrap the old kid seals that is written after the rotation read its page stays under that kid: a delete without the
    // workspace or the Space in the twin's identity would take each beside another row's re-wrap.
    const old: SymmetricKey = freshSymmetricKey(WRAP_KID_LABEL, systemRandom);
    const fresh: SymmetricKey = freshSymmetricKey(WRAP_KID_LABEL, systemRandom);
    const lagging = (await testCustody({ wrapKeys: [old] })).custody;
    const both = (await testCustody({ wrapKeys: [fresh, old] })).custody;
    const L = 'prj-chain-lag-a';
    const Z = 'prj-chain-lag-z';
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${L}, ${OWNER}, 'Chain lag a'), (${Z}, ${OWNER}, 'Chain lag z')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name)
                VALUES (${Z}, 'space-z0', 'Space z0'), (${Z}, 'space-z1', 'Space z1'), (${Z}, 'space-z9', 'Space z9')`;
    // Before the rotation, under the old kid: z's root and the epoch keys of z1 and z9.
    await insertRootWrap(s.db, rootRow(lagging.mintWorkspaceRoot(Z)));
    for (const space of ['space-z1', 'space-z9']) await insertEpochWrap(s.db, epochRow(lagging.mintSpaceEpochKey(Z, space)));
    // A row a page. Once z's three rows are re-wrapped, the cursor at z9's epoch key, the lagging replica mints l's root,
    // whose workspace sorts before z, and z0's epoch key, whose Space sorts before z9: both behind the cursor.
    let minted = 0;
    const done = await rotate(both, old.kid, fresh.kid, 1, async (pages) => {
        if (pages !== 3) return;
        await insertRootWrap(s.db, rootRow(lagging.mintWorkspaceRoot(L)));
        await insertEpochWrap(s.db, epochRow(lagging.mintSpaceEpochKey(Z, 'space-z0')));
        minted += 2;
    });
    assert.equal(minted, 2, 'the replica minted behind the cursor');
    assert.deepEqual(done, { written: 3, deleted: 3 });
    const left = await readWrapsSealedUnder(s.db, old.kid, { after: null, limit: 10 });
    assert.deepEqual(left.map((w) => [w.projectId, w.clusterId, w.counter, w.purpose]), [[L, null, 0, 1], [Z, 'space-z0', 0, 2]], 'both stay under the old kid');
    // Each still opens under it, on the replica that minted it: the next rotation's to carry.
    assert.equal(lagging.openRoot(L, carried(await rootOf(L, old.kid))).tag.length, 32);
    assert.equal(lagging.openEpochKey(Z, 'space-z0', carried(await epochKeyOf(Z, 'space-z0', 0, old.kid)), 'encrypt').length, 32);
});
