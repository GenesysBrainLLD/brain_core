// What `masked-enqueue-called-through-the-door-only` (tools/indexer/usage.ts) counts beyond the statement's own importers, through the
// door itself: a door that re-exports the statement's module hands it on, and every module that takes the statement from the door is
// counted, built in a sandbox of the tree (tools/indexer/testing/usageSandbox.ts) and seen red; the door's import alone is no reach.
// Through the modules between: usageMaskedReachBetween.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { checked, gotOf, sandboxCopy } from './testing/usageSandbox.ts';

const ID = 'masked-enqueue-called-through-the-door-only';
const DOOR = 'services/core/src/http/ingestWrite.ts';

// @lesson -- red with the walk stopping at the door along every edge, its re-export too: a door that re-exports the statement's module,
// and a module that ships taking the statement from the door, pass, got 0 -- the placement written below.
/** A module that ships and takes the statement from the door, which re-exports its module. */
const STAR_SIDE = ['services/core/src/http/starSide.ts', "import type { Executor } from '../../../../packages/db/src/index.ts';\n"
    + "import { enqueueMaskedIngest, type MaskedEnqueue } from './ingestWrite.ts';\n"
    + 'export function starSide(db: Executor, input: MaskedEnqueue) {\n    return enqueueMaskedIngest(db, input);\n}\n'] as const;

test("a door that re-exports the statement's module hands it on: every module that takes it from the door is counted, the module that ships among them; by name, the same; the door's import alone is no reach", () => {
    for (const [what, reexport] of [['export *', "export * from '../repositories/maskedIngest.ts';\n"],
        ['the statement by name', "export { enqueueMaskedIngest } from '../repositories/maskedIngest.ts';\n"]] as const) {
        const dir = sandboxCopy();
        try {
            const asItIs = checked(dir, ID);
            assert.equal(asItIs.status, 0, `${what}, the control -- the door importing the statement, no module beyond it counted: ${asItIs.out}`);
            appendFileSync(join(dir, DOOR), reexport);
            const handedOn = checked(dir, ID);
            assert.equal(handedOn.status, 1, `${what}: the door's importers now reach the statement: ${handedOn.out}`);
            const counted = gotOf(handedOn.out, ID);
            assert.ok(counted !== null && counted >= 1, `${what}: the door's importers counted: ${handedOn.out}`);
            mkdirSync(dirname(join(dir, STAR_SIDE[0])), { recursive: true });
            writeFileSync(join(dir, STAR_SIDE[0]), STAR_SIDE[1]);
            const withSide = checked(dir, ID);
            assert.equal(gotOf(withSide.out, ID), (counted ?? 0) + 1, `${what}: the module that ships, one more: ${withSide.out}`);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }
});
