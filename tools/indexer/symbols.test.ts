// The rows of `symbol` that symbolRows (tools/indexer/modules.ts) writes in one walk of a module's tree, held to those a
// getDescendantsOfKind walk for each kind writes of a corpus of small trees (tools/indexer/testing/symbolCorpus.ts): each case on a
// project of its own, and the corpus in a copy of the tree at each of symbolRows' two callers, generate() and the usage sandbox's
// reading (tools/indexer/testing/usageSandbox.ts). Gate 4 holds the shapes the tree holds; the corpus holds the ones it does not.
//
// @lesson -- under a module augmentation the checker's answer for `exported` turns on the order it is asked in, so the one walk
// asks what the walks for each kind ask, in their order, and the cases named `order` hold which question reaches the checker
// first. The tree holds no augmentation, so on it every order writes the same bytes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { generate, listFiles, moduleProject } from './generate.ts';
import { symbolRows } from './modules.ts';
import { SYMBOL_CORPUS, type CaseRow, type SymbolCase } from './testing/symbolCorpus.ts';
import { SANDBOX_TABLES, checked, released, sandboxCopy } from './testing/usageSandbox.ts';

/**
 * Where the corpus goes in a copy of the tree: ahead of every module, so that its first case asks the generation's first question. A
 * digit sorts before every letter, an app's directory's among them (apps/cli, the first app, sorts before apps/symbols).
 */
const CORPUS = 'apps/0-symbols';

/** A case's files, written under `dir` in its own directory. */
function written(dir: string, c: SymbolCase): void {
    for (const [file, text] of Object.entries(c.files)) {
        mkdirSync(dirname(join(dir, c.id, file)), { recursive: true });
        writeFileSync(join(dir, c.id, file), text);
    }
}

/** Rows as writeTable writes them: each once, sorted. */
const once = (rows: readonly CaseRow[]): string[] => [...new Set(rows.map((row) => JSON.stringify(row)))].sort();

/** The corpus's rows of an index's `symbol`, by case, each as its case holds it. */
function corpusRows(index: string): Map<string, CaseRow[]> {
    const byCase = new Map<string, CaseRow[]>();
    for (const line of readFileSync(join(index, 'symbol.jsonl'), 'utf8').split('\n')) {
        if (!line.includes(`"module":"${CORPUS}/`)) continue;
        const row = JSON.parse(line) as { name: string; kind: string; module: string; file: string; line: number; exported: boolean };
        assert.equal(row.file, row.module, line);
        const [id = '', ...file] = row.module.slice(CORPUS.length + 1).split('/');
        byCase.set(id, [...(byCase.get(id) ?? []), [file.join('/'), row.name, row.kind, row.line, row.exported]]);
    }
    return byCase;
}

for (const c of SYMBOL_CORPUS) {
    test(`the case ${c.id}, on a project of its own, has the corpus's rows of it, each as many times`, () => {
        const dir = mkdtempSync(join(tmpdir(), 'symbols-'));
        try {
            written(dir, c);
            const files = Object.keys(c.files).sort();
            const project = moduleProject();
            for (const file of files) project.addSourceFileAtPath(join(dir, c.id, file));
            const rows = files.flatMap((file) => symbolRows(file, project.getSourceFileOrThrow(join(dir, c.id, file))).map((row) => {
                assert.equal(row.file, row.module, `${c.id}: ${JSON.stringify(row)}`);
                return JSON.stringify([row.module, row.name, row.kind, row.line, row.exported]);
            }));
            assert.deepEqual(rows.sort(), c.rows.map((row) => JSON.stringify(row)).sort(), `${c.id}: ${c.reads}`);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
}

// @lesson -- a walk that recurses through ts.forEachChild, four frames a level, runs out of stack on a left-nested chain of `+`
// some 2,400 deep; symbolRows' walk keeps a stack of its own and reads a chain at any depth: this module's rows twenty thousand deep
// are the ones it writes a hundred deep. Past some 2,900 here the getDescendantsOfKind walks run out of stack themselves, so only the
// shallow half is held to the rows they write.
test('symbolRows reads a module whose expression is twenty thousand levels deep, its rows the ones it writes a hundred deep', () => {
    const rowsAt = (depth: number): string[] => {
        const dir = mkdtempSync(join(tmpdir(), 'symbols-'));
        try {
            const chain = Array.from({ length: depth }, () => "'a'").join(' + ');
            writeFileSync(join(dir, 'deep.ts'), `export const deep = ${chain};\nexport class AfterDeep {\n    method() {}\n}\n`);
            const project = moduleProject();
            project.addSourceFileAtPath(join(dir, 'deep.ts'));
            return symbolRows('deep.ts', project.getSourceFileOrThrow(join(dir, 'deep.ts')))
                .map((row) => JSON.stringify([row.module, row.name, row.kind, row.line, row.exported])).sort();
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    };
    const shallow = rowsAt(100);
    assert.deepEqual(shallow, [
        '["deep.ts","AfterDeep","class",2,true]',
        '["deep.ts","AfterDeep.method","method",3,true]',
        '["deep.ts","deep","const",1,true]',
    ], 'a hundred deep, the rows each kind\'s walk writes');
    assert.deepEqual(rowsAt(20_000), shallow, 'twenty thousand deep, the same rows');
});

test("the corpus in a copy of the tree: generate() writes each case's rows as the corpus holds them, its first case asking the generation's first question", () => {
    const dir = sandboxCopy();
    // The copy alone is this lesson's: the sandbox's reading let go before generate()'s program is made, so that the two programs are
    // not held at once -- held so, the file runs out of the heap of a runner of 2 GB.
    released(dir);
    try {
        for (const c of SYMBOL_CORPUS) written(join(dir, CORPUS), c);
        assert.equal(listFiles(dir)[0], `${CORPUS}/${SYMBOL_CORPUS[0]!.id}/a.ts`, "the control: the corpus's first module is the tree's first");
        const generated = join(dir, 'generated');
        generate(dir, generated);
        const byCase = corpusRows(generated);
        for (const c of SYMBOL_CORPUS) assert.deepEqual(once(byCase.get(c.id) ?? []), once(c.inTree ?? c.rows), `${c.id}: ${c.reads}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("the corpus in the usage sandbox: its reading takes each case's rows as the corpus holds them, every case that augments left to generate()", () => {
    const dir = sandboxCopy();
    try {
        const read = SYMBOL_CORPUS.filter((c) => c.augments === undefined);
        for (const c of read) written(join(dir, CORPUS), c);
        checked(dir);
        const index = join(dir, 'index');
        assert.deepEqual(readdirSync(index).sort(), SANDBOX_TABLES.map((table) => `${table}.jsonl`).sort(), 'the control: rows taken, indexed in part');
        const byCase = corpusRows(index);
        for (const c of read) assert.deepEqual(once(byCase.get(c.id) ?? []), once(c.rows), `${c.id}: ${c.reads}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
