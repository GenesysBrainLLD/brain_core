// The sandbox the usage suites judge their checks in (tools/indexer/testing/usageSandbox.ts), under an augmentation written into a
// module it has read: the reading sent to generate(), the copy indexed whole, every manifest the bytes of generate()'s and the
// verdict the same; the augmentation gone, the rows taken again.
//
// A file of its own for its cost, the copy indexed whole by generate() twice and then read from nothing; the sandbox's other lessons
// are named in tools/indexer/testing/usageSandbox.test.ts. Alone in its process, no other lesson's parse can be found by its path;
// its modules keep the names that set them apart.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { generate } from '../generate.ts';
import { SANDBOX_TABLES, checked, gotOf, sandboxCopy } from './usageSandbox.ts';

/** The manifests an index holds, by name. */
function manifests(index: string): string[] {
    return readdirSync(index).sort();
}

/** An index emptied, so that what it holds after a verdict is what that verdict wrote. */
function emptied(index: string): void {
    for (const name of readdirSync(index)) rmSync(join(index, name));
}

// @lesson -- an augmentation written into a module the sandbox has read is seen twice: by the project's program, which parses that
// module again, and by the program made anew, which finds a module's parse by its path and its text -- found by its path alone, with
// the project's program not looked at as well, no other lesson goes red. The module it augments changes in the same write, so that
// rows taken then are asked of a checker that holds the augmentation, its declaration first: `exported: false` where generate() writes
// true. Its modules are named apart from the other lessons': a parse found by its path alone would be another lesson's.
test('an augmentation written into a module the sandbox has read sends the reading to generate(), and once it is gone the rows are taken again', () => {
    const dir = sandboxCopy();
    const fresh = join(dir, 'services/core/src/fresh');
    const index = join(dir, 'index');
    const three = SANDBOX_TABLES.map((table) => `${table}.jsonl`).sort();
    const tables = () => SANDBOX_TABLES.map((table) => readFileSync(join(index, `${table}.jsonl`), 'utf8'));
    const heldFn = 'function heldFn() {\n    return 1;\n}\nexport { heldFn };\n';
    // A module that reaches the masked enqueue, so that each verdict counts it.
    const reaches = "import { enqueueMaskedIngest } from '../repositories/maskedIngest.ts';\nexport const reach = enqueueMaskedIngest;\n";
    try {
        mkdirSync(fresh);
        writeFileSync(join(fresh, 'heldFn.ts'), heldFn);
        writeFileSync(join(fresh, 'heldFnAugment.ts'), reaches);
        const before = checked(dir);
        assert.deepEqual([before.status, gotOf(before.out)], [1, 1], `the control: the module that reaches the masked enqueue, counted: ${before.out}`);
        assert.deepEqual(manifests(index), three, 'the control: no augmentation, indexed in part');
        const inPart = tables();

        writeFileSync(join(fresh, 'heldFn.ts'), `${heldFn}// changed with the augmentation\n`);
        writeFileSync(join(fresh, 'heldFnAugment.ts'), `${reaches}declare module './heldFn.ts' {\n    interface heldFn { readonly tag: 1 }\n}\n`);
        emptied(index);
        const whole = checked(dir);
        const generated = join(dir, 'generated');
        generate(dir, generated);
        assert.deepEqual(manifests(index), manifests(generated), 'the augmentation seen: indexed whole, every manifest generate() writes');
        for (const name of manifests(generated)) {
            assert.equal(readFileSync(join(index, name), 'utf8'), readFileSync(join(generated, name), 'utf8'), `${name}, the sandbox's against generate()'s`);
        }
        assert.deepEqual(whole, before, "the verdict on generate()'s index: the same module counted");

        writeFileSync(join(fresh, 'heldFn.ts'), heldFn);
        writeFileSync(join(fresh, 'heldFnAugment.ts'), reaches);
        emptied(index);
        assert.deepEqual(checked(dir), before, 'the augmentation gone: the verdict as before it');
        assert.deepEqual(manifests(index), three, 'the augmentation gone: the rows taken again, indexed in part');
        assert.deepEqual(tables(), inPart, 'the three tables as the reading before the augmentation took them');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
