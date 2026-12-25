// The interpreter the Python SDK's suites run on, as GENESYSBRAIN_PYTHON names it: the one reader of that name among the tests, so
// that tools/tests/shards.test.ts holds the python part's suites to every test file that imports this module, at any depth, and no
// other file of the tree names the variable. Empty where it is unset: the test shards, which have no Python, and skip such a suite
// with that reason.

/** The interpreter GENESYSBRAIN_PYTHON names, or '' where it names none. */
export const PYTHON = process.env.GENESYSBRAIN_PYTHON ?? '';

/** Why a suite of the Python SDK is skipped where no interpreter is named. */
export const PYTHON_MISSING = 'GENESYSBRAIN_PYTHON is unset: the test shards have no Python';

/**
 * The environments of the Python SDK's lock on each Python its package runs on, in the folder GENESYSBRAIN_PYTHONS names, each in a folder
 * of its version's name (docs/architecture/building-and-checking.md); or '' where it names none.
 */
export const PYTHONS = process.env.GENESYSBRAIN_PYTHONS ?? '';

/** Why the suites on each of those Pythons are skipped where no folder is named. */
export const PYTHONS_MISSING = 'GENESYSBRAIN_PYTHONS is unset: this run has no other Python than one';
