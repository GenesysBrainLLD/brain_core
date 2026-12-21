// An augmentation in the copy the usage suites' sandbox reads (tools/indexer/testing/usageSandbox.ts), in a module from its first reading,
// indexed whole, as generate() indexes it; one in a file that comes where an import reached nothing: usageSandboxAugmentationImported.test.ts.
// The sandbox's other conditions: usageSandbox.test.ts; an augmentation written into a module already read: usageSandboxAugmentationWritten.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { generate } from '../generate.ts';
import { SANDBOX_TABLES, checked, released, sandboxCopy } from './usageSandbox.ts';

// @lesson -- red with a copy that holds an augmentation indexed in part, or its rows kept once it is gone (usageSandbox.ts): a
// declaration exported by a specifier, which another module augments, is exported or not by the order the checker is asked in, so
// its row read alone is not generate()'s, which asks every module in its order.
test('a copy that holds a module augmentation is indexed whole, as generate() indexes it, and its rows are taken again once it is gone', () => {
    const dir = sandboxCopy();
    const fresh = join(dir, 'services/core/src/fresh');
    try {
        mkdirSync(fresh);
        writeFileSync(join(fresh, 'sideFn.ts'), 'function sideFn() {\n    return 1;\n}\nexport { sideFn };\n');
        writeFileSync(join(fresh, 'sideFnAugment.ts'), "export {};\ndeclare module './sideFn.ts' {\n    interface sideFn { readonly tag: 1 }\n}\n");
        checked(dir);
        assert.ok(existsSync(join(dir, 'index', 'table_access.jsonl')), 'indexed whole, every table');
        rmSync(join(fresh, 'sideFnAugment.ts'));
        checked(dir);
        released(dir);
        const generated = join(dir, 'generated');
        generate(dir, generated);
        for (const table of SANDBOX_TABLES) {
            assert.equal(readFileSync(join(dir, 'index', `${table}.jsonl`), 'utf8'), readFileSync(join(generated, `${table}.jsonl`), 'utf8'),
                `${table}.jsonl once the augmentation is gone, the sandbox's against generate()'s`);
        }
        assert.match(readFileSync(join(generated, 'symbol.jsonl'), 'utf8'), /\{"name":"sideFn","kind":"function","module":"services\/core\/src\/fresh\/sideFn\.ts","file":"[^"]+","line":1,"exported":true\}/,
            'the control: the declaration a specifier exports');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
