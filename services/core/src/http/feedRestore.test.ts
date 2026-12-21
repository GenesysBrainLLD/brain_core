// The feed after a restore: the core's ticket key made anew with no predecessor, a cursor sealed before is
// refused `invalid_cursor`, and its follower, asking again with none, reads the project's changes from the start -- the tickets a restore
// set back can name other changes than the ones it saw. The control: the old key kept as the new one's predecessor, the same cursor is
// read. The owner key comes back byte for byte, so that a change written before is still its owner's after.
//
// @lesson -- red where a cursor sealed before the restore is read after it, so that its follower skips what the restore numbered below it,
// where the follower's read from the start misses a change the restore kept, where a change written before is another's after it, or
// where the harness a restore runs on closes the suite's database, leaves its own behind or mints its tickets or names its owners with
// another key than the one it was given.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import type { Namespace } from '../../../../packages/kernel-authorization/src/index.ts';
import { TEST_CHANGE_OWNERS, TEST_OWNER_KEY } from '../repositories/testing/changeOwners.ts';
import { SCRATCH_PREFIX, createScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { TEST_ADMISSION_TICKET_KEY, rows, startHarness, type Harness } from './testing/harness.ts';

const PRJ = projectIdOf('restored');
const SPACE = spaceIdOf('kept');

type Page = { readonly items: Array<Record<string, unknown>>; readonly cursor: string; readonly fromStart: boolean; readonly issues?: Array<{ path: string; code: string }>; readonly code?: string };
async function polled(h: Harness, body: Record<string, unknown>): Promise<{ status: number; body: Page }> {
    const reply = await h.request('POST', `/v1/projects/${PRJ}/changes`, { headers: { authorization: `Bearer ${await h.bearerFor('owner')}` }, body });
    return { status: reply.status, body: reply.body as Page };
}
/** The project, its Space, and three changes of the owner's, private to them, their owner named under the lessons' owner key. */
async function written(h: Harness): Promise<void> {
    const w = rows(h);
    await w.project(PRJ, 'owner');
    await w.space(PRJ, SPACE);
    const ownerId = TEST_CHANGE_OWNERS({ kind: 'subject', id: 'owner' } as Namespace);
    for (let n = 0; n < 3; n += 1) {
        await h.scratch.sql`INSERT INTO core.document_changes (project_id, cluster_id, document_id, owner_kind, owner_id, space_publication, version, stage, change,
            changes, source, speaker, version_at) VALUES (${PRJ}, ${SPACE}, ${`doc_${randomBytes(16).toString('hex')}`}, 'subject', ${ownerId}, NULL, 1, 3, 'stage', 3,
            'document', 'person', now())`;
    }
}

test('a cursor sealed before the restore is refused after it, and its follower reads the changes again from the start', { timeout: 120_000 }, async () => {
    const scratch = await createScratchDatabase();
    try {
        let cursor = '';
        const before = await startHarness({ scratch });
        try {
            await written(before);
            const first = await polled(before, { spaces: [SPACE] });
            assert.equal(first.status, 200, JSON.stringify(first.body));
            assert.equal(first.body.fromStart, true);
            assert.equal(first.body.items.length, 3);
            cursor = first.body.cursor;
        } finally {
            await before.close();
        }
        // The restore: the same rows, the core's ticket key made anew with no predecessor.
        const after = await startHarness({ scratch, ticketKeys: { key: randomBytes(32), previous: null } });
        try {
            const old = await polled(after, { spaces: [SPACE], cursor });
            assert.deepEqual([old.status, old.body.code, old.body.issues], [400, 'invalid_request', [{ path: '/cursor', code: 'invalid_cursor' }]]);
            const again = await polled(after, { spaces: [SPACE] });
            assert.equal(again.status, 200);
            assert.equal(again.body.fromStart, true);
            assert.equal(again.body.items.length, 3, 'every change the restore kept, read again');
        } finally {
            await after.close();
        }
        const kept = await startHarness({ scratch, ticketKeys: { key: randomBytes(32), previous: TEST_ADMISSION_TICKET_KEY } });
        try {
            assert.equal((await polled(kept, { spaces: [SPACE], cursor })).status, 200, 'the control: with the old key as its predecessor, the cursor is read');
        } finally {
            await kept.close();
        }
    } finally {
        await scratch.drop();
    }
});

test('the harness a restore runs on: the database the suite gives left to it, the harness\'s own dropped at a refused start and at its close, its tickets minted with the key it is given', { timeout: 120_000 }, async () => {
    const scratch = await createScratchDatabase({ install: false });
    try {
        const short = { key: new Uint8Array(4), previous: null };
        // A start the composition refuses: a database the harness left behind is dropped here by its name, so that no later run meets it.
        await assert.rejects(startHarness({ ticketKeys: short }), /32 bytes at least/);
        const left = (await scratch.sql<Array<{ datname: string }>>`SELECT datname FROM pg_catalog.pg_database
            WHERE starts_with(datname, ${`${SCRATCH_PREFIX}${process.pid}_`}) AND datname <> ${scratch.name}`).map((r) => r.datname);
        for (const name of left) await scratch.sql.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
        assert.deepEqual(left, [], 'the harness\'s own database dropped with the start refused');
        await assert.rejects(startHarness({ scratch, ticketKeys: short }), /32 bytes at least/);
        assert.equal((await scratch.sql`SELECT 1 AS one`)[0]?.['one'], 1, 'the suite\'s database left open to it');
        const key = randomBytes(32);
        const own = await startHarness({ ticketKeys: { key, previous: null } });
        try {
            assert.deepEqual(own.ticketKey.export(), key, 'its tickets minted with the key the composition was given');
        } finally {
            await own.close();
        }
        const kept = (await scratch.sql`SELECT 1 FROM pg_catalog.pg_database WHERE datname = ${own.scratch.name}`).length;
        if (kept > 0) await own.scratch.drop();
        assert.equal(kept, 0, 'the harness\'s own database dropped at its close');
    } finally {
        await scratch.drop();
    }
});

test('@lesson a change written before the restore is still its owner\'s after it, under the owner key the restore brought back byte for byte; under another key, another\'s', { timeout: 120_000 }, async () => {
    const scratch = await createScratchDatabase();
    try {
        const before = await startHarness({ scratch });
        try {
            await written(before);
        } finally {
            await before.close();
        }
        // The owner key as the restore brings it back: the same bytes, read anew; the ticket key made anew.
        const restored = await startHarness({ scratch, ticketKeys: { key: randomBytes(32), previous: null }, ownerKey: Uint8Array.from(TEST_OWNER_KEY) });
        try {
            const read = await polled(restored, { spaces: [SPACE] });
            assert.equal(read.status, 200, JSON.stringify(read.body));
            assert.equal(read.body.items.length, 3);
            assert.ok(read.body.items.every((i) => /^\d{4}-\d{2}-\d{2}T/.test(String(i['written']))), 'each its reader\'s own, its instant whole');
        } finally {
            await restored.close();
        }
        const another = await startHarness({ scratch, ticketKeys: { key: randomBytes(32), previous: null }, ownerKey: randomBytes(32) });
        try {
            const read = await polled(another, { spaces: [SPACE] });
            assert.deepEqual([read.status, read.body.items.length], [200, 0], 'under another key, its owner named otherwise: another\'s, private to them');
        } finally {
            await another.close();
        }
    } finally {
        await scratch.drop();
    }
});
