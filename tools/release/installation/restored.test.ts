// An installation put back from a copy, on the clients' world of the suites (testing/world.ts): read as the state of the copy's day, the
// follower's cursor refused once and not again, the MCP host signed in again where the copy does not hold its sign-in, and that state the
// newest from then on; the large Space of the check (large.ts) beside it all the while, which no reading and no writing meets.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openCursor, sealCursor } from '../../../services/core/src/http/feedCursor.ts';
import { ticketKeyOf } from '../../../services/core/src/http/admissionTicket.ts';
import { testTicketKey } from '../../../services/core/src/http/testing/admissionTicket.ts';
import { asJson } from '../../rehearsal/contracts.ts';
import { largeQuery } from './large.ts';
import { later } from './program.ts';
import { writtenWorld } from './testing/world.ts';

test('read as put back from a copy: the follower\'s cursor of before it must be refused, an MCP host whose sign-in the copy does not hold signs in again, and the state it was read as is the newest from then on', { timeout: 300_000 }, async (t) => {
    const w = await writtenWorld(t);
    // Beside what the program wrote, the large Space that the check's copy holds, made smaller by the setting it follows: no reading below says it.
    const operator = await w.world.h.scratch.sql.reserve();
    await operator.unsafe(`SET min_parallel_table_scan_size = '64kB'; ${largeQuery()} RESET min_parallel_table_scan_size`);
    operator.release();
    // The ticket key as it was: the cursor still opens, which a new key would refuse. Nothing is kept of an installation that is not as it was.
    const session = 'not asked: the session kept, made after the copy';
    assert.deepEqual(await w.readAgain({ restored: true }), [session, 'the feed of alpha, from where its follower stopped (readChanges): its cursor of before the copy was not refused invalid_cursor']);
    assert.deepEqual(w.kept.states, [1]);
    // The same cursor sealed under another ticket key, as one of before a copy is put back, and the host's token one the core never gave.
    const path = join(w.kept.folder, 'state-1.json');
    const [cursor] = w.state.readings.filter(({ operation, input }) => operation === 'readChanges' && input.cursor !== undefined).map(({ input }) => String(input.cursor));
    const other = sealCursor(ticketKeyOf(randomBytes(32)), openCursor([testTicketKey()], cursor!)!);
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll(cursor!, other), { mode: 0o600 });
    const refresh = String(asJson(w.kept.grant()).refresh);
    w.kept.keepGrant({ ...asJson(w.kept.grant()), refresh: `${refresh.slice(0, -8)}${refresh.endsWith('AAAAAAAA') ? 'BBBBBBBB' : 'AAAAAAAA'}` });
    // A feed that opens no cursor at all, the one it gives now among them: the follower is refused once as it must be, and ever after.
    const clients = w.askers.clients as { call: typeof w.askers.clients.call };
    const call = clients.call.bind(clients);
    clients.call = async (held, operation, input) => (operation === 'readChanges' && input.cursor !== undefined
        ? { value: null, refused: { code: 'invalid_request', status: 400, action: 'fix_request', retryable: false, issues: [{ code: 'invalid_cursor' }] } } : call(held, operation, input));
    assert.deepEqual(await w.readAgain({ restored: true }), ['signed in again: the MCP host, whose sign-in was renewed after the copy', session,
        'the feed of alpha, from where its follower stopped (readChanges): must be answered, and is refused, invalid_request']);
    assert.deepEqual(w.kept.states, [1]);
    clients.call = call;
    const lines = await w.readAgain({ restored: true });
    assert.deepEqual([lines.slice(0, 1), lines.length], [[session], 2]);
    assert.match(lines[1]!, /^kept as state 2: /);
    // From then on it is read, as each later command does first, and written in as any other: what was taken after the copy is taken again.
    assert.match((await w.readAgain({ state: 1 })).join('\n'), /invalid_cursor/, 'and without the word the cursor refused is a difference');
    assert.deepEqual(await later('take', w.askers, w.kept, w.mcpClient, w.say), { n: 3, wrong: 0 }, w.said.filter((line) => /^moved|still/.test(line)).join('\n'));
});
