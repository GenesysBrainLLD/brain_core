// The documents and their passages -- the documents' own rows, the passages, those naming a person, her names' two steps -- read for
// every reader in every scope and held to the kernel's decideMemoryRead row by row, as storeReadRule.test.ts says, on the rows of
// storeReadRuleRows.test.ts: a suite of its own for how long the readers and the scopes take. Needs a server.
// @lesson -- each document held one passage, and rows compared by their document: a read that returned one row of each, or another
// order, passed.

import { test } from 'node:test';
import { crossEveryReader, DOCUMENTS_AND_PASSAGES } from './storeReadRuleRows.test.ts';

test('the documents and their passages read the rows decideMemoryRead allows, each once and in its order, for every reader in every scope', () =>
    crossEveryReader(DOCUMENTS_AND_PASSAGES));
