// An import that spells a module in another case, in the copy the usage suites' sandbox reads (tools/indexer/testing/usageSandbox.ts):
// judged as the CLI judges it, each time the module changes, and once renamed to that case. The sandbox's other conditions:
// usageSandbox.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { checked, gotOf, sandboxCopy } from './usageSandbox.ts';

// @lesson -- red with a parse ts-morph cannot forget (usageSandbox.ts): on a filesystem that folds case, an import that spells a module
// in another case has TypeScript name its parse as the import spells it, and a module renamed by its case alone is parsed under its
// first name; changed, it stays, and the next module added beside it throws. A filesystem that keeps case: the verdicts alone.
test('a module an import spells in another case is judged as the CLI judges it, each time it changes, and once renamed to that case', () => {
    const dir = sandboxCopy();
    const http = join(dir, 'services/core/src/http');
    try {
        writeFileSync(join(http, 'Shady.ts'), 'export const shady = 1;\n');
        writeFileSync(join(http, 'shadyUser.ts'), "import { shady } from './shady.ts';\nconst local = shady;\nexport const used = local;\n");
        assert.equal(checked(dir).status, 0, 'Shady.ts, which shadyUser.ts imports as ./shady.ts');
        // Changed, it comes after its importer in the program.
        appendFileSync(join(http, 'Shady.ts'), '// changed once\n');
        assert.equal(checked(dir).status, 0, 'Shady.ts changed once');
        writeFileSync(join(http, 'Shady.ts'), "import { enqueueMaskedIngest } from '../repositories/maskedIngest.ts';\nexport const shady = enqueueMaskedIngest;\n");
        const counted = checked(dir);
        assert.equal(counted.status, 1, `Shady.ts changed again, to reach the masked enqueue: ${counted.out}`);
        assert.equal(gotOf(counted.out), 1, `it alone, the import that spells it otherwise being no edge: ${counted.out}`);
        // Renamed to the case the import spells, then changed.
        renameSync(join(http, 'Shady.ts'), join(http, 'shady.ts'));
        const renamed = checked(dir);
        assert.equal(gotOf(renamed.out), 2, `renamed shady.ts: it, and the module whose import now reaches it: ${renamed.out}`);
        appendFileSync(join(http, 'shady.ts'), '// changed after the rename\n');
        const after = checked(dir);
        assert.equal(gotOf(after.out), 2, `shady.ts changed after the rename: ${after.out}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
