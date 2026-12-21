// A manifest that is there and cannot be read is not reported missing by `codemap check`: the comparison could not run, which regenerating
// would not repair; the comparison itself throws its error: driftUnreadableDrift.test.ts. A manifest gone, which is missing and which
// regenerating repairs: tools/indexer/driftMissing.test.ts. Built in a sandbox copy of the tree (tools/indexer/testing/driftSandbox.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { codemap, ID, sandboxCopy, unreadable } from './testing/driftSandbox.ts';

test('a manifest that is there and cannot be read is not reported missing', (t) => {
    // @lesson -- red with the comparison reading each manifest through a catch that turns every error into "missing from the committed
    // index" (drift.ts): a committed manifest at mode 000 on a current index is refused as stale, exit 3 and "Run ./tools/codemap-generate",
    // and the generator then fails with EACCES writing that same file.
    const dir = sandboxCopy();
    const index = join(dir, 'index');
    const manifest = join(index, 'symbol.jsonl');
    try {
        if (!unreadable(t, manifest)) return;
        const r = codemap(dir, 'check', ID);
        assert.equal(r.status, 4, `neither current nor stale is known\n${r.stderr}`);
        assert.equal(r.stdout, '', 'no verdict row either way');
        assert.match(r.stderr, /EACCES/, 'the cause is named');
        assert.doesNotMatch(r.stderr, /missing|codemap-generate|refused/,
            'regenerating writes that same file, so it is not advised');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
