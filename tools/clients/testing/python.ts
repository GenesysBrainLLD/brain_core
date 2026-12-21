// The interpreter the Python SDK's suites run on, as GENESYSBRAIN_PYTHON names it: the one reader of that name among the tests, so
// that tools/tests/shards.test.ts holds the python part's suites to every test file that imports this module, at any depth, and no
// other file of the tree names the variable. Empty where it is unset: the test shards, which have no Python, and skip such a suite
// with that reason.

/** The interpreter GENESYSBRAIN_PYTHON names, or '' where it names none. */
export const PYTHON = process.env.GENESYSBRAIN_PYTHON ?? '';

/** Why a suite of the Python SDK is skipped where no interpreter is named. */
export const PYTHON_MISSING = 'GENESYSBRAIN_PYTHON is unset: the test shards have no Python';
