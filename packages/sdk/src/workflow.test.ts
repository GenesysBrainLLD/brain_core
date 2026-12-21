// The Python SDK is held to the clients' common vectors in CI: the test shards run no Python, so the gates' part is where
// packages/anchor/python/sdk_test.py runs at all, with -I through the tests' guard in Python (tools/python-suites), on the anchor's
// environment, right after the client's vectors and whatever the gates did. A command without the suite, or with it before the
// client's, is red here (the negative controls). The job's steps and the command's run line are packages/anchor/src/workflow.test.ts's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { suitesOf } from '../../../tools/tests/pythonGuard.ts';

const COMMAND = readFileSync(join(import.meta.dirname, '..', '..', '..', 'tools', 'python-suites'), 'utf8');
const CLIENT = 'packages/anchor/python/client_vectors_test.py';
const SDK = 'packages/anchor/python/sdk_test.py';

/** What is wrong with the SDK's suite in the gates' command: nothing, on the tree's. */
function sdkSuiteFindings(command: string): string[] {
    const { suites } = suitesOf(command);
    const [client, sdk] = [suites.indexOf(CLIENT), suites.indexOf(SDK)];
    if (sdk < 0) return ['the SDK\'s suite is not run'];
    return client >= 0 && sdk === client + 1 ? [] : ['the SDK\'s suite does not follow the client\'s'];
}

test('the gates\' part runs the SDK\'s vectors with the Python SDK, right after the client\'s, whatever the gates did', () => {
    assert.deepEqual(sdkSuiteFindings(COMMAND), []);
    // The negative controls: the suite gone, and before the client's.
    assert.deepEqual(sdkSuiteFindings(COMMAND.replace(` ${SDK}`, '')), ['the SDK\'s suite is not run']);
    assert.deepEqual(sdkSuiteFindings(COMMAND.replace(`${CLIENT} ${SDK}`, `${SDK} ${CLIENT}`)), ['the SDK\'s suite does not follow the client\'s']);
});
