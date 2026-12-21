// The pages read with their counts, in one statement -- of the passages naming a person, of the table lines -- read for every reader in
// every scope and held to the kernel's decideMemoryRead row by row, as storeReadRule.test.ts says, on the rows of
// storeReadRuleRows.test.ts: a suite of its own for how long the readers and the scopes take. Needs a server.
// @lesson -- each document held one passage and one line, and rows compared by their document: a read that returned one row of each, or
// another order, passed.

import { test } from 'node:test';
import { COUNTED_PAGES, crossEveryReader } from './storeReadRuleRows.test.ts';

test('the pages read with their counts hold the rows decideMemoryRead allows, each once and in its order, for every reader in every scope', () =>
    crossEveryReader(COUNTED_PAGES));
