// The Python client is held to the vectors in CI: the gates' part runs its suite with -I through the tests' guard in Python
// (tools/python-suites), on the anchor's environment, right after the anchor's suite and whatever the gates did. A command without
// the suite, or with it before the anchor's, is red here (the negative controls). The job's steps and the command's run line are
// packages/anchor/src/workflow.test.ts's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { suitesOf } from '../../../tools/tests/pythonGuard.ts';

const COMMAND = readFileSync(join(import.meta.dirname, '..', '..', '..', 'tools', 'python-suites'), 'utf8');
const ANCHOR = 'packages/anchor/python/vectors_test.py';
const CLIENT = 'packages/anchor/python/client_vectors_test.py';

/** What is wrong with the client's suite in the gates' command: nothing, on the tree's. */
function clientSuiteFindings(command: string): string[] {
    const { suites } = suitesOf(command);
    const [anchor, client] = [suites.indexOf(ANCHOR), suites.indexOf(CLIENT)];
    if (client < 0) return ['the client\'s suite is not run'];
    return anchor >= 0 && client === anchor + 1 ? [] : ['the client\'s suite does not follow the anchor\'s'];
}

test('the gates\' part runs every vector of the client with its Python twin, right after the anchor\'s, whatever the gates did', () => {
    assert.deepEqual(clientSuiteFindings(COMMAND), []);
    // The negative controls: the suite gone, and before the anchor's.
    assert.deepEqual(clientSuiteFindings(COMMAND.replace(`${CLIENT} `, '')), ['the client\'s suite is not run']);
    assert.deepEqual(clientSuiteFindings(COMMAND.replace(`${ANCHOR} ${CLIENT}`, `${CLIENT} ${ANCHOR}`)), ['the client\'s suite does not follow the anchor\'s']);
});
