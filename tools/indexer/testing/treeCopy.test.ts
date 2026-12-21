// What the index's suites copy of the tree (treeCopy.ts): tsconfig.json, the modules the indexer's walk lists, the files at the root a
// module imports, made empty, and the directories its rule prefixes name, nothing else, and no file it does not read ever opened -- on a
// tree of its own, a data file, a document, a module under a segment the walk never enters, and a file that cannot be read, as a closed
// file is where its reading is denied.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { RULE_TABLES } from '../config.ts';
import { copyWhatTheIndexerReads, prefixDirectories, readByTheIndexer, rootTargets } from './treeCopy.ts';

/** Every file under `dir`, by its path from it. */
function filesUnder(dir: string): string[] {
    return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
        .map((entry) => relative(dir, join(entry.parentPath, entry.name))).sort();
}

// @lesson -- red with a copy of the scan roots whole (treeCopy.ts): the copy opens every file under them, a data file a module reads at
// run time, a document and a declaration file the indexer never reads among them, and fails where a closed file's reading is denied.
test('the copy holds tsconfig.json and the modules the walk lists, and opens no other file, one it cannot read among them', () => {
    const root = mkdtempSync(join(tmpdir(), 'tree-copy-'));
    const [from, into] = [join(root, 'from'), join(root, 'into')];
    try {
        const files: Record<string, string> = {
            'tsconfig.json': '{}\n', 'services/core/src/a.ts': 'export const a = 1;\n', 'packages/p/src/b.mjs': 'export const b = 2;\n',
            'apps/web/c.tsx': 'export const c = 3;\n', 'tools/d.cjs': 'module.exports = 4;\n',
            'services/core/src/data.json': '[]\n', 'tools/notes.md': '# TEST\n', 'tools/script.py': 'x = 1\n',
            'services/core/node_modules/pkg/index.ts': 'export const e = 5;\n', 'services/core/build/out.js': 'export const f = 6;\n',
            'README.md': '# TEST\n', 'services/masker/src/closed.json': '[]\n', 'tools/types.d.ts': 'declare const y: number;\n',
        };
        for (const [path, text] of Object.entries(files)) {
            mkdirSync(dirname(join(from, path)), { recursive: true });
            writeFileSync(join(from, path), text);
        }
        chmodSync(join(from, 'services/masker/src/closed.json'), 0o000);
        const kept = ['apps/web/c.tsx', 'packages/p/src/b.mjs', 'services/core/src/a.ts', 'tools/d.cjs', 'tsconfig.json'];
        assert.deepEqual([...readByTheIndexer(from)].sort(), kept);
        mkdirSync(into);
        copyWhatTheIndexerReads(from, into);
        assert.deepEqual(filesUnder(into), kept);
        for (const path of kept) assert.equal(readFileSync(join(into, path), 'utf8'), files[path], path);
        assert.equal(statSync(join(from, 'services/masker/src/closed.json')).mode & 0o777, 0, 'the control: the closed file is unreadable');
    } finally {
        chmodSync(join(from, 'services/masker/src/closed.json'), 0o644);
        rmSync(root, { recursive: true, force: true });
    }
});

// @lesson -- red with a copy of the modules alone (treeCopy.ts, prefixDirectories): a prefix whose directory holds no
// module yet, an address a file the walk does not list declares, is there in the tree and not in the copy, and the copy's generation refuses it as a dead
// prefix where the tree's does not.
test('the copy holds every directory a rule prefix names, one that holds no module yet among them, and none of its files the walk does not list', () => {
    const root = mkdtempSync(join(tmpdir(), 'tree-copy-'));
    const [from, into] = [join(root, 'from'), join(root, 'into')];
    try {
        const prefix = RULE_TABLES[0]![1].map(([p]) => p).find((p) => p.endsWith('/'))!;
        mkdirSync(join(from, prefix), { recursive: true });
        writeFileSync(join(from, prefix, 'README.md'), '# TEST an address declared before its first module\n');
        writeFileSync(join(from, 'tsconfig.json'), '{}\n');
        assert.ok(prefixDirectories(from).includes(prefix), `the control: ${prefix} a directory of the tree a prefix names`);
        mkdirSync(into);
        copyWhatTheIndexerReads(from, into);
        assert.ok(statSync(join(into, prefix)).isDirectory(), `${prefix}: there in the copy`);
        assert.deepEqual(filesUnder(into), ['tsconfig.json'], 'its README not copied');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

// @lesson -- red with the files at the root a module imports left out (treeCopy.ts, rootTargets): the indexer asks whether such a file is
// there and makes it a module's dependency, and the copy's index loses that edge and its lesson's cover; red with them read off the index
// the copy is there to check, which names no file a module has come to import since; and red with one opened, where it may not be read.
test('the copy holds the files at the root a module imports, read off the modules, each made there empty and never opened, and no other file at the root', () => {
    const root = mkdtempSync(join(tmpdir(), 'tree-copy-'));
    const [from, into] = [join(root, 'from'), join(root, 'into')];
    try {
        const files: Record<string, string> = {
            'tsconfig.json': '{}\n', 'tools/a.test.ts': "require('../.cruiser.cjs');\nrequire('../new.cjs');\nreadFileSync('../package.json');\n",
            'tools/b.ts': "import '../gone.cjs';\nimport './c.ts';\nimport '../imported.cjs';\nexport {};\nrequire();\nrequire(name);\nawait import('../dynamic.cjs');\nrequire('./../dotted.cjs');\n",
            'tools/c.ts': "export const c = require('../../closed.cjs');\nexport const linked = require('../linked.cjs');\n", '.cruiser.cjs': 'module.exports = {};\n',
            'new.cjs': 'module.exports = 2;\n', 'closed.cjs': 'module.exports = 3;\n', 'README.md': '# TEST\n', 'package.json': '{}\n',
            'imported.cjs': 'module.exports = 4;\n', 'dynamic.cjs': 'module.exports = 5;\n', 'dotted.cjs': 'module.exports = 6;\n',
            'index/edge.jsonl': `${JSON.stringify({ from_module: 'tools/a.test.ts', to_module: '.cruiser.cjs', kind: 'require' })}\n`,
        };
        for (const [path, text] of Object.entries(files)) {
            mkdirSync(dirname(join(from, path)), { recursive: true });
            writeFileSync(join(from, path), text);
        }
        symlinkSync('new.cjs', join(from, 'linked.cjs'));
        chmodSync(join(from, 'closed.cjs'), 0o000);
        const found = ['.cruiser.cjs', 'dotted.cjs', 'dynamic.cjs', 'imported.cjs', 'new.cjs'];
        assert.deepEqual(rootTargets(from), found, 'imported -- required, by a declaration, by import() -- and there, the index naming one of them; a target gone, a link, '
            + 'one above the root, a module of the walk and a file read by its path, not');
        mkdirSync(into);
        copyWhatTheIndexerReads(from, into);
        assert.deepEqual(filesUnder(into), [...found, 'tools/a.test.ts', 'tools/b.ts', 'tools/c.ts', 'tsconfig.json'].sort());
        assert.deepEqual(found.map((file) => readFileSync(join(into, file), 'utf8')), found.map(() => ''), 'made there empty, never opened');
        writeFileSync(join(from, 'tools/d.ts'), "export * from '../closed.cjs';\n");
        assert.deepEqual(rootTargets(from), [...found, 'closed.cjs'].sort(), 'one that cannot be read, found by its entry');
        rmSync(into, { recursive: true });
        mkdirSync(into);
        copyWhatTheIndexerReads(from, into);
        assert.equal(readFileSync(join(into, 'closed.cjs'), 'utf8'), '', 'made there, the file it stands for never opened');
        assert.equal(statSync(join(from, 'closed.cjs')).mode & 0o777, 0, 'the control: it cannot be read');
    } finally {
        chmodSync(join(from, 'closed.cjs'), 0o644);
        rmSync(root, { recursive: true, force: true });
    }
});
