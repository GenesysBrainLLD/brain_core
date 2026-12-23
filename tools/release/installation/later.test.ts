// What the program writes later on, on the clients' world of the suites (testing/world.ts): a little written beside the rest, three things taken
// away, a document and a deletion left under way, each a state more and an earlier one read again.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asJson } from '../../rehearsal/contracts.ts';
import { END_USER_KEPT_MS } from '../../../services/core/src/worker/deletionRunner.ts';
import { later } from './program.ts';
import { tablesQuery } from './tables.ts';
import { writtenWorld } from './testing/world.ts';

test('later on: a little written beside the rest and read with it, three things taken away, a document and a deletion left under way, the document waited for and both ended; each a state more, and an earlier one read again says what came after it', { timeout: 300_000 }, async (t) => {
    const w = await writtenWorld(t);
    // Each reads the newest state first, and is null where anything differs from it: what one kept, the next holds.
    const command = async (name: 'add' | 'take' | 'ask') => later(name, w.askers, w.kept, w.mcpClient, w.say);
    assert.deepEqual(await command('add'), { n: 2, wrong: 0 }, w.said.slice(-6).join('\n'));
    const added = (await w.readAgain({ state: 1 })).join('\n');
    assert.match(added, /^the feed of alpha, from the start \(readChanges\), items\[\d+\]: was nothing, is \{/m);
    assert.deepEqual(await command('take'), { n: 3, wrong: 0 }, w.said.slice(-6).join('\n'));
    const taken = (await w.readAgain({ state: 2 })).join('\n');
    for (const line of [/^the Spanish document, page 1 \(toolRead\), /m, /^the key rotated \(getKey\), revokedAt: was null, is "/m, /^what the key rotated says of itself \(getCurrentCredential\), /m, /^the German document, page 1 \(toolRead\), .*\[REDACTED\]/m]) assert.match(taken, line);
    assert.deepEqual(await command('ask'), { n: 4, wrong: 0 }, w.said.slice(-6).join('\n'));
    assert.equal(w.kept.state(4).made.underWay.length, 1);
    const underWay = async () => (await w.world.h.scratch.sql.unsafe<Array<Array<{ name: string; rows: string }>>>(tablesQuery())).flat().filter(({ name }) => /^under way: (?:jobs|deletions)$/.test(name)).map(({ rows }) => Number(rows));
    assert.deepEqual((await underWay()).map((n) => n > 0), [true, true], 'a deletion and a job, left as a stop would leave them');
    // Read once the document has ended, done once; and nothing else is other than it was. The deletion's end is the operator's to read.
    assert.deepEqual(await w.readAgain(), ['ended, once: the document asked for before the stop']);
    await w.askers.clock.sleep(END_USER_KEPT_MS);
    assert.deepEqual(await underWay(), [0, 0]);
    // One done twice, as after a stop that lost what it had done, is said.
    const document = String(asJson(asJson(w.kept.state(4).made.underWay[0]).accepted).documentId);
    await w.world.h.scratch.sql`UPDATE core.document_changes SET changes = changes + 1 WHERE document_id = ${document}`;
    await assert.rejects(w.readAgain(), /was not done once/);
});
