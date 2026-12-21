// The type check's programs (tools/check-types, gate 12): this directory's configurations, checked one after the other. Their roots
// partition tsconfig.json's -- each file of the tree a root of one program and of one only, whatever root tsconfig.json gains -- and each
// checks with tsconfig.json's own options, so that the gate checks every file of the tree by the tree's rules while no compiler holds the
// whole tree at once.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const REPO = join(import.meta.dirname, '..', '..');
const HERE = join(REPO, 'tools', 'types');
/** The type check's programs: this directory's configurations, as the gate's loop names them. */
const PROGRAMS = readdirSync(HERE).filter((f) => /^tsconfig\..+\.json$/.test(f)).sort();

/** A configuration as the compiler reads it: its root files, relative to the repository, and its options but its own path. */
function read(path: string): { roots: string[]; options: Record<string, unknown> } {
    const fail = (d: ts.Diagnostic): never => { throw new Error(`${path}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`); };
    const parsed = ts.getParsedCommandLineOfConfigFile(path, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: fail });
    if (parsed === undefined) throw new Error(`${path}: no configuration read`);
    for (const error of parsed.errors) fail(error);
    const { configFilePath: _ignored, ...options } = parsed.options;
    return { roots: parsed.fileNames.map((f) => f.slice(REPO.length + 1)).sort(), options };
}

// @lesson -- red with a root of tsconfig.json in no program or in two (tools/types/tsconfig.*.json), or a program checking with options of
// its own: a file of the tree would go unchecked, or be checked by rules other than the tree's.
test('@lesson the type check\'s programs: their roots partition tsconfig.json\'s, each checked with its options', () => {
    const whole = read(join(REPO, 'tsconfig.json'));
    const programs = PROGRAMS.map((name) => ({ name, ...read(join(HERE, name)) }));
    assert.ok(programs.length >= 2 && whole.roots.length > 1_000, `${programs.length} programs of ${whole.roots.length} roots`);
    const owners = new Map<string, string[]>();
    for (const p of programs) for (const root of p.roots) owners.set(root, [...(owners.get(root) ?? []), p.name]);
    assert.deepEqual(whole.roots.filter((root) => owners.get(root)?.length !== 1).map((root) => [root, owners.get(root) ?? []]), [],
        'each root of tsconfig.json in one program');
    assert.deepEqual([...owners.keys()].filter((root) => !whole.roots.includes(root)), [], 'no program\'s root outside tsconfig.json\'s');
    for (const p of programs) assert.deepEqual(p.options, whole.options, `${p.name} checks with tsconfig.json's options`);
});

// @lesson -- red with the gate checking fewer programs than this directory holds, or at another heap (tools/check-types): a program's
// files would go unchecked, or the level would move.
test('@lesson the gate checks each program of this directory, one after the other, at the tests\' 3 GB', () => {
    const gate = readFileSync(join(REPO, 'tools', 'check-types'), 'utf8');
    assert.match(gate, /^for config in "\$DIR"\/tools\/types\/tsconfig\.\*\.json; do\n {2}"\$DIR\/tools\/node" --max-old-space-size=3072 "\$DIR\/node_modules\/typescript\/lib\/tsc\.js" --noEmit -p "\$config"\ndone$/m);
});
