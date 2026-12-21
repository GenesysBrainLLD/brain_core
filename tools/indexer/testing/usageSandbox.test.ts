// The sandbox the usage suites judge their checks in (tools/indexer/testing/usageSandbox.ts) reads a copy of the tree once and indexes it
// again in part before each verdict. What that must not cost: an index that is not generate()'s for the tables it holds, whatever a check
// changed -- a module changed, added, removed or renamed, a re-export, a module whose imports resolve once their targets are there --, built
// here; a verdict on a table it does not hold, on a tree generate() refuses, after a reading that failed, or on a parse ts-morph kept:
// usageSandboxRefusals.test.ts; an augmentation, from a module's first reading: usageSandboxAugmentation.test.ts, or in a file that comes
// where an import reached nothing: usageSandboxAugmentationImported.test.ts; one written into a module already read:
// usageSandboxAugmentationWritten.test.ts; an import that spells a module in another case: usageSandboxCase.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { generate } from '../generate.ts';
import { SANDBOX_TABLES, checked, released, sandboxCopy } from './usageSandbox.ts';

/** A module new to the tree whose imports reach nothing when it is first read: a module beside it, and a file at the root. */
const EARLY = 'services/core/src/fresh/early.ts';

/** The rows of an index's `table` that `from` makes. */
function rowsFrom(index: string, table: string, from: string): string[] {
    return readFileSync(join(index, `${table}.jsonl`), 'utf8').split('\n').filter((line) => line.includes(`"from_module":"${from}"`));
}

test("the sandbox's index is generate()'s for the tables it holds, after a module changed, added, removed and renamed, a re-export, and a module whose imports resolve once their targets are there", () => {
    const dir = sandboxCopy();
    try {
        mkdirSync(join(dir, 'services/core/src/fresh'));
        writeFileSync(join(dir, EARLY), "import { later } from './later.ts';\nimport atTheRoot from '../../../../atTheRoot.cjs';\nexport const early = [later, atTheRoot];\n");
        checked(dir);
        assert.deepEqual(rowsFrom(join(dir, 'index'), 'edge', EARLY), [], 'the control: its imports reach nothing yet');

        // Its targets written, the module itself as it was.
        writeFileSync(join(dir, 'services/core/src/fresh/later.ts'), 'export const later = 1;\n');
        writeFileSync(join(dir, 'atTheRoot.cjs'), 'module.exports = 2;\n');
        // A module changed: an import of its own, and a function exported by a specifier rather than a keyword.
        appendFileSync(join(dir, 'services/core/src/http/surfaceRoute.ts'),
            "import { enqueueMaskedIngest } from '../repositories/maskedIngest.ts';\nfunction sideDoor() { return enqueueMaskedIngest; }\nexport { sideDoor };\n");
        // A module added, which re-exports.
        writeFileSync(join(dir, 'services/core/src/ingest/reviewEnqueueBridge.ts'), "export { enqueueMaskedIngest } from '../repositories/maskedIngest.ts';\n");
        // A module removed and one renamed, each imported by modules that are not read again.
        rmSync(join(dir, 'services/core/src/repositories/statementFailures.ts'));
        renameSync(join(dir, 'services/core/src/log/events.ts'), join(dir, 'services/core/src/log/eventsRenamed.ts'));
        checked(dir);

        // The last verdict asked: the sandbox let go before generate()'s program is made beside it.
        released(dir);
        const generated = join(dir, 'generated');
        generate(dir, generated);
        for (const table of SANDBOX_TABLES) {
            assert.equal(readFileSync(join(dir, 'index', `${table}.jsonl`), 'utf8'), readFileSync(join(generated, `${table}.jsonl`), 'utf8'),
                `${table}.jsonl, the sandbox's against generate()'s`);
        }
        // The controls: each change is in generate()'s index, so that the two agreeing is not their both missing it.
        const modules = readFileSync(join(generated, 'module.jsonl'), 'utf8');
        const edges = readFileSync(join(generated, 'edge.jsonl'), 'utf8');
        assert.deepEqual(rowsFrom(generated, 'edge', EARLY).map((line) => (JSON.parse(line) as { to_module: string }).to_module),
            ['atTheRoot.cjs', 'services/core/src/fresh/later.ts'], 'the module not read again reaches its targets');
        assert.ok(edges.includes('{"from_module":"services/core/src/http/surfaceRoute.ts","to_module":"services/core/src/repositories/maskedIngest.ts","kind":"import"}'), 'the change');
        assert.ok(edges.includes('{"from_module":"services/core/src/ingest/reviewEnqueueBridge.ts","to_module":"services/core/src/repositories/maskedIngest.ts","kind":"re-export"}'), 'the re-export');
        assert.match(readFileSync(join(generated, 'symbol.jsonl'), 'utf8'),
            /\{"name":"sideDoor","kind":"function","module":"services\/core\/src\/http\/surfaceRoute\.ts","file":"[^"]+","line":\d+,"exported":true\}/,
            'the function the change exports');
        assert.doesNotMatch(modules + edges, /"services\/core\/src\/repositories\/statementFailures\.ts"/, 'the module removed, and every edge to it');
        assert.doesNotMatch(modules + edges, /"services\/core\/src\/log\/events\.ts"/, 'the module renamed, under its old name');
        assert.match(modules, /"path":"services\/core\/src\/log\/eventsRenamed\.ts"/, 'the module renamed, under its new name');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
