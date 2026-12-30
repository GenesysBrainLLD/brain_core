// A reader of the CLI's stdout that goes away: `gb --admin` closes a session no keychain keeps with a logout
// when the process ends, on an error and at a signal, and a stdout that answers EPIPE -- the program that read it ended -- is that
// end too. The shell's next command writes to a stdout whose reader closed: the run ends, the logout made, the status the shell's for
// SIGPIPE; never an unhandled error that ends the process before the logout.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personMakesWorkspace } from './testing/person.ts';
import { PERSON, clientsWorld } from './testing/world.ts';

test('gb --admin whose stdout\'s reader went away ends with its session closed, status 141, no unhandled error', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const sessions = () => world.h.scratch.sql<Array<{ revoked_at: Date | null }>>`
        SELECT revoked_at FROM core.authentication_sessions WHERE subject = ${PERSON} AND session_use = 'admin' ORDER BY created_at`;
    const before = (await sessions()).length;
    const shell = world.start(['--admin', '--no-keep']);
    await shell.stderrMatching(/the administrator's session is open/);
    // The reader goes away; the next command's output meets EPIPE.
    shell.child.stdout!.destroy();
    shell.child.stdin!.end('auth status\nauth status\n');
    const ended = await shell.done;
    assert.equal(ended.status, 141, ended.stderr);
    assert.doesNotMatch(ended.stderr, /Unhandled|EPIPE/, 'no unhandled error on the stderr');
    const opened = (await sessions()).slice(before);
    assert.equal(opened.length, 1);
    assert.ok(opened[0]!.revoked_at !== null, 'the administrator\'s session closed by the run that opened it');
});
