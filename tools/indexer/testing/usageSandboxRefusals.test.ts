// The sandbox the usage suites judge their checks in (tools/indexer/testing/usageSandbox.ts) refuses what it cannot judge: a verdict on a
// table it does not hold, read as an empty one; a verdict on a tree generate() refuses; a verdict after a reading that failed half way; a
// parse ts-morph kept of a file the walk did not list. Each built here; its index against generate()'s: usageSandbox.test.ts.
// Each lesson lets its sandbox go at its end (released): the programs of several, held at once, outgrow the heap a test file is given.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, chmodSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { generate } from '../generate.ts';
import { unreadable } from './driftSandbox.ts';
import { checked, gotOf, released, sandboxCopy } from './usageSandbox.ts';

test('a check that reads a table the sandbox does not index is refused, not judged on an empty one', () => {
    const dir = sandboxCopy();
    try {
        assert.equal(checked(dir).status, 0, 'the control: a check of the tables it holds, the tree as it is');
        // table_access alone, which an empty table would pass.
        assert.throws(() => checked(dir, 'masker-owns-no-table'), /no such table: table_access/);
    } finally {
        released(dir);
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a tree generate() refuses for a rule prefix that points nowhere is refused here too', () => {
    const dir = sandboxCopy();
    try {
        assert.equal(checked(dir).status, 0, 'as it is');
        rmSync(join(dir, 'services/masker'), { recursive: true });
        const refusal = /rule prefix matches neither a module nor a directory:\n {2}SERVICE_RULES {2}services\/masker\//;
        assert.throws(() => generate(dir, join(dir, 'generated')), refusal, 'the control: generate() refuses it');
        assert.throws(() => checked(dir), refusal);
    } finally {
        released(dir);
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a sandbox whose reading failed is read no more: a module it cannot read refuses that verdict and every one after', (t) => {
    const dir = sandboxCopy();
    const route = join(dir, 'services/core/src/http/surfaceRoute.ts');
    try {
        assert.equal(checked(dir).status, 0, 'as it is');
        appendFileSync(route, '\n');
        if (!unreadable(t, route)) return;
        assert.throws(() => checked(dir), { code: 'EACCES' });
        chmodSync(route, 0o644);
        assert.throws(() => checked(dir), /no sandbox of this process, or one whose reading failed/, 'read again, the module readable again');
    } finally {
        released(dir);
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- red with a file the walk does not list served from the parse ts-morph kept (usageSandbox.ts, reading a module again): a
// link a module imports is loaded by the checker's program and kept, unread, once the file is listed; a module that reaches the
// statement then passes, 0, where the CLI on a fresh index counts it.
test('a module the checker loaded through a symbolic link is read from its own file once it is one, never from the parse ts-morph kept', () => {
    const dir = sandboxCopy();
    const http = join(dir, 'services/core/src/http');
    try {
        writeFileSync(join(http, 'harmless.ts'), 'export const harmless = 1;\n');
        symlinkSync('harmless.ts', join(http, 'linked.ts'));
        // A declaration with no export keyword: its row asks the checker, whose program loads linked.ts through the link.
        writeFileSync(join(http, 'linkUser.ts'), "import { harmless } from './linked.ts';\nconst local = harmless;\nexport const used = local;\n");
        assert.equal(checked(dir).status, 0, 'linked.ts a link, which the walk does not list');
        rmSync(join(http, 'linked.ts'));
        writeFileSync(join(http, 'linked.ts'), "import { enqueueMaskedIngest } from '../repositories/maskedIngest.ts';\nexport const harmless = enqueueMaskedIngest;\n");
        const counted = checked(dir);
        assert.equal(counted.status, 1, `linked.ts a module of its own that reaches the masked enqueue: ${counted.out}`);
        assert.equal(gotOf(counted.out), 2, `it, and the module that imports it: ${counted.out}`);
    } finally {
        released(dir);
        rmSync(dir, { recursive: true, force: true });
    }
});
