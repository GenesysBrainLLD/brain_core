// The versions of Python that the Python SDK's project says it runs on: what the suites of the packages hold the pages, the environments
// and the runs on each Python to.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The Python SDK's project, whose classifiers name them. */
export const PYTHON_PROJECT = join(import.meta.dirname, '..', '..', '..', 'packages', 'anchor', 'python', 'pyproject.toml');

/** Each version the project's classifiers name, in their order. */
export const pythonsNamed = (): readonly string[] =>
    [...readFileSync(PYTHON_PROJECT, 'utf8').matchAll(/^\s*"Programming Language :: Python :: (.+)",?$/gmu)].map(([, version]) => version as string);
