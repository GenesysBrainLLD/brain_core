// The page of a conversation's history as its statement reads it (conversationTurns.ts, historyColumns), on a thread planted as its turns' writes leave one.
// Every value is invented. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { historyColumns, historyOf } from './conversationTurns.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { stageWorld, threadOf } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });

// @lesson -- red with the page's messages gathered by jsonb_agg (conversationTurns.ts, historyColumns), which pays a list inside one by its square: a conversation whose answer in clear counted
// the lines of some hundreds of thousands of documents, a version of each among its sources, is given to its reader no more.
test('@lesson a history\'s page that holds an answer of a hundred and fifty thousand versions is read whole and in its order in a time in proportion to them, not to their square', async () => {
    const w = await stageWorld(s);
    const { conversationId } = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'How many?', answer: 'So many.' }, { text: 'And now?', answer: 'As many.' }]);
    const VERSIONS = 150_000;
    await s.sql`UPDATE core.conversation_messages SET source_versions = ARRAY(SELECT 'doc_' || pg_catalog.md5('d' || g) || ':1' FROM pg_catalog.generate_series(1, ${VERSIONS}::int) AS g)
        WHERE conversation_id = ${conversationId} AND position = 2`;
    const page = (over: { readonly limit?: number; readonly after?: number; readonly reader?: string } = {}) => s.db.transaction(async (tx) => {
        // By the square of so many it takes seconds; in proportion, some hundredths of one.
        await tx.execute(sql`SET LOCAL statement_timeout = '3s'`);
        const limit = over.limit ?? 20;
        const [row] = await tx.select(historyColumns(sql`${w.projectId}::pg_catalog.text`, { spaceId: w.clusterId, conversationId, owner: { kind: 'subject', id: sql`${over.reader ?? w.writer}` },
            after: over.after ?? 0, limit, clear: true })).from(sql`(SELECT 1) AS one`);
        return historyOf(row!, limit);
    });
    const { mine, more, messages } = await page();
    assert.deepEqual([mine, more, messages.map((m) => [m.position, m.role, m.text])],
        [true, false, [[1, 'turn', 'How many?'], [2, 'answer', 'So many.'], [3, 'turn', 'And now?'], [4, 'answer', 'As many.']]]);
    assert.deepEqual([messages[1]!.versions!.length, new Set(messages[1]!.versions).size, messages[3]!.versions, messages[1]!.turnMessage], [VERSIONS, VERSIONS, [], messages[0]!.familyId]);
    const cut = await page({ limit: 2, after: 1 });
    assert.deepEqual([cut.more, cut.messages.map((m) => m.position)], [true, [2, 3]], 'a page cut to its size');
    assert.deepEqual(await page({ after: 4 }), { mine: true, messages: [], more: false }, 'past the last');
    assert.deepEqual(await page({ reader: 'another' }), { mine: false, messages: [], more: false }, 'none of another\'s');
});
