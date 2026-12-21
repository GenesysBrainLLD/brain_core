// An augmentation in a file that comes where an import of the copy the usage suites' sandbox reads (tools/indexer/testing/usageSandbox.ts)
// reached nothing, seen as it comes: the copy indexed whole. One in a module from its first reading: usageSandboxAugmentation.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { checked, sandboxCopy } from './usageSandbox.ts';

// @lesson -- red with a program made again that reuses the resolutions it made (usageSandbox.ts): a file that comes where an import
// reached nothing is not in it, and an augmentation written there unseen; and with a module's parse found by its path alone, not its
// text: read first without its import, it is the parse without it, and the file that came is not loaded.
test('an augmentation in a file the walk does not list, which a module imports, is seen when it comes: the copy is indexed whole', () => {
    const dir = sandboxCopy();
    const fresh = join(dir, 'services/core/src/fresh');
    try {
        mkdirSync(fresh);
        writeFileSync(join(fresh, 'augUser.ts'), 'const local = 1;\nexport const used = local;\n');
        checked(dir);
        writeFileSync(join(fresh, 'augUser.ts'), "import { nothing } from './augLink.ts';\nconst local = nothing;\nexport const used = local;\n");
        checked(dir);
        assert.ok(!existsSync(join(dir, 'index', 'table_access.jsonl')), 'the control: its import reaches nothing, indexed in part');
        // augLink.ts, a link, and its target, which no ending of a module names: neither is listed, and no module is read again.
        writeFileSync(join(fresh, 'augTarget.txt'), "export {};\ndeclare module '../log/fields.ts' {\n    interface Augmented { readonly tag: 1 }\n}\n");
        symlinkSync('augTarget.txt', join(fresh, 'augLink.ts'));
        checked(dir);
        assert.ok(existsSync(join(dir, 'index', 'table_access.jsonl')), 'the augmentation seen as it comes: indexed whole');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
