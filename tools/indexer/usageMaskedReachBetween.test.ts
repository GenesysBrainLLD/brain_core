// What `masked-enqueue-called-through-the-door-only` (tools/indexer/usage.ts) counts beyond the statement's own importers, through the
// modules between: a module of tools/ that calls the statement, gate 13's module alone excepted, and a module that ships and reaches the
// statement through any module between -- a module of tools/, gate 13's own, a suite's fixture, a module named like a suite. Each built in
// a sandbox of the tree (tools/indexer/testing/usageSandbox.ts) and seen red; the tree as it is green, the door's importers, gate 13's
// module and the suites' fixtures among the modules that reach the statement. Through the door itself: usageMaskedReachReexport.test.ts.
//
// @lesson -- red with the check exempting every module of tools/ and counting the statement's direct importers alone: an operator's
// helper placed in tools/ that writes an ingest's job with the statement itself, and a module of the core that ships and calls the
// helper, pass it, got 0 -- the two placements written below.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { checked, gotOf, sandboxCopy } from './testing/usageSandbox.ts';

const ID = 'masked-enqueue-called-through-the-door-only';

/** The helper: an operator's module under tools/ that writes an ingest's job with the statement, not through the door. */
const HELPER = ['tools/operator/reingest.ts', "import type { Executor } from '../../packages/db/src/index.ts';\n"
    + "import { enqueueMaskedIngest, type MaskedEnqueue } from '../../services/core/src/repositories/maskedIngest.ts';\n"
    + 'export async function reingest(db: Executor, input: MaskedEnqueue) {\n    return enqueueMaskedIngest(db, input);\n}\n'] as const;
/** The route: a module of the core that ships and writes the job through the helper, importing the statement's types alone. */
const SIDE_ROUTE = ['services/core/src/http/sideRoute.ts', "import type { Executor } from '../../../../packages/db/src/index.ts';\n"
    + "import type { MaskedEnqueue } from '../repositories/maskedIngest.ts';\n"
    + "import { reingest } from '../../../../tools/operator/reingest.ts';\n"
    + 'export function sideRoute(db: Executor, input: MaskedEnqueue) {\n    return reingest(db, input);\n}\n'] as const;
/** A module that ships and takes gate 13's run of the service's statements, which calls the statement. */
const THROUGH_GATE_13 = ['services/core/src/throughGate13.ts', "export { serviceRole } from '../../../tools/db/service-role.ts';\n"] as const;
/** A module that ships and takes a suite's fixture, which calls the statement. */
const THROUGH_FIXTURE = ['services/core/src/http/throughFixture.ts', "export { enqueueIngestJob } from '../repositories/testing/maskedJob.ts';\n"] as const;
/** A module named like a suite, which the check does not count itself, that hands the statement on; and a module that ships and takes it. */
const SUITE_NAMED = ['services/core/src/http/handedOn.test.ts', "export { enqueueMaskedIngest } from '../repositories/maskedIngest.ts';\n"] as const;
const THROUGH_SUITE = ['services/core/src/http/throughSuite.ts', "export { enqueueMaskedIngest } from './handedOn.test.ts';\n"] as const;

test("a second caller in tools/, and a module that ships reaching the statement through it, are counted; gate 13's module alone is not, and a module that ships reaching the statement through it, a fixture or a suite is", () => {
    const dir = sandboxCopy();
    const place = ([path, text]: readonly [string, string]) => {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), text);
    };
    try {
        const asItIs = checked(dir, ID);
        assert.equal(asItIs.status, 0, `as it is -- the door's importers, gate 13's module and the suites' fixtures reaching the statement: ${asItIs.out}`);

        place(HELPER);
        const helper = checked(dir, ID);
        assert.equal(helper.status, 1, `a second caller in tools/: ${helper.out}`);
        assert.equal(gotOf(helper.out, ID), 1, `a second caller in tools/: ${helper.out}`);
        place(SIDE_ROUTE);
        const throughHelper = checked(dir, ID);
        assert.equal(throughHelper.status, 1, `a module that ships, through it: ${throughHelper.out}`);
        assert.equal(gotOf(throughHelper.out, ID), 2, `the helper, and the module that ships behind it counted too: ${throughHelper.out}`);
        rmSync(join(dir, SIDE_ROUTE[0]));
        rmSync(join(dir, HELPER[0]));

        place(THROUGH_GATE_13);
        place(THROUGH_FIXTURE);
        place(SUITE_NAMED);
        place(THROUGH_SUITE);
        const between = checked(dir, ID);
        assert.equal(between.status, 1, `modules that ship, through gate 13's module, a fixture and a suite: ${between.out}`);
        assert.equal(gotOf(between.out, ID), 3, `each of the three counted, none of the modules they reach it through: ${between.out}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
