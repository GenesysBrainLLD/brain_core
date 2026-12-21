// A tool that is both a command and a module runs its main block when it is the script, through a
// symbolic link to it as through its real path, and runs nothing when another module imports it.
//
// @lesson -- red where a tool compares process.argv[1] with import.meta.filename as given: through a
// link argv[1] is the link and the filename the real path, so the main block never runs and the tool
// exits 0 with nothing printed, a gate green over a check that never runs.
// Each decides through tools/script.ts, which compares real paths on both sides. On a path that holds
// no link the two comparisons agree, so each tool runs here through its real path and through a link in
// a directory taken by its real path, and the two runs must be one, whatever the tree's verdict.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { repoFiles } from './files.ts';
import { ranToItsEnd, type Ran } from './indexer/testing/child.ts';
import { invokedAsScript } from './script.ts';

const REPO = realpathSync(join(import.meta.dirname, '..'));

/** The tool whose main block writes the index: given a directory of its own, never the committed one. */
const GENERATE = 'tools/indexer/generate.ts';

/** The seven, each with the line its main block prints, clean or red. */
const TOOLS: Array<[module: string, line: RegExp]> = [
    ['tools/additive/check.ts', /^check-additive: (?:clean\.|\d+ )/m],
    ['tools/agents/check.ts', /^check-agents: (?:clean\.|\d+ )/m],
    ['tools/bytes/check.ts', /^check-bytes: (?:clean\.|\d+ )/m],
    ['tools/english/check.ts', /^check-english: (?:clean\.|\d+ )/m],
    ['tools/grants/check.ts', /^check-grants: (?:clean\.|\d+ )/m],
    ['tools/pointers/check.ts', /^check-pointers: (?:clean\.|\d+ )/m],
    [GENERATE, /^wrote \d+ manifests to /m],
];

/** The modules that decide in a copy of their own, each comparing real paths on both sides. */
const COPIES = ['tools/ddl/check.ts', 'tools/ddl/emit.ts'];

/** A directory for the link, by its real path, so the link is the one link on the way. */
const scratch = (): string => realpathSync(mkdtempSync(join(tmpdir(), 'script-')));

function run(entry: string, env: NodeJS.ProcessEnv, ...options: string[]): Ran {
    return ranToItsEnd([...options, entry], { cwd: REPO, env });
}

const envFor = (module: string, dir: string): NodeJS.ProcessEnv =>
    (module === GENERATE ? { ...process.env, CODEMAP_INDEX: join(dir, 'index') } : process.env);

for (const [module, line] of TOOLS) {
    test(`${module} runs through a symbolic link to it as through its real path`, () => {
        const dir = scratch();
        try {
            const env = envFor(module, dir);
            const direct = run(join(REPO, module), env);
            assert.match(`${direct.stdout}${direct.stderr}`, line, `through its real path: ${JSON.stringify(direct)}`);
            const link = join(dir, module.replaceAll('/', '-'));
            symlinkSync(join(REPO, module), link);
            assert.deepEqual(run(link, env), direct, `through ${link}`);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
}

test('under --preserve-symlinks-main a tool runs through a link too; imported, none runs, whatever argv[1] names', () => {
    const dir = scratch();
    try {
        // The module's own filename is the link here: the comparison resolves both sides.
        symlinkSync(REPO, join(dir, 'repo'));
        const preserved = run(join(dir, 'repo', 'tools/agents/check.ts'), process.env, '--preserve-symlinks-main');
        assert.match(`${preserved.stdout}${preserved.stderr}`, /^check-agents: (?:clean\.|\d+ )/m, JSON.stringify(preserved));
        // Imported by a process whose argv[1] is another tool's check.ts -- the name every gate's entry shares --
        // and, for one of them, by one whose argv[1] names no file or is absent.
        const importer = (module: string, ...argv: string[]) => ranToItsEnd(
            ['-e', `import(${JSON.stringify(pathToFileURL(join(REPO, module)).href)}).then(() => console.log('imported'))`, ...argv],
            { cwd: REPO, env: envFor(module, dir) });
        const cases: Array<[module: string, argv: string[]]> = [
            ...TOOLS.map(([module]): [string, string[]] => [module, [join(REPO, module === 'tools/bytes/check.ts' ? 'tools/agents/check.ts' : 'tools/bytes/check.ts')]]),
            ['tools/agents/check.ts', [join(dir, 'no-such-file')]],
            ['tools/agents/check.ts', []],
        ];
        for (const [module, argv] of cases) {
            const imported = importer(module, ...argv);
            assert.equal(imported.status, 0, `${module}, argv[1] ${argv[0] ?? 'absent'}: ${imported.stderr}`);
            assert.equal(imported.stdout, 'imported\n', `${module} ran when imported, argv[1] ${argv[0] ?? 'absent'}`);
        }
        assert.ok(!existsSync(join(dir, 'index')), 'the index was written by an import');
        // And in this process, which runs this suite and no tool, the helper says so of each.
        for (const [module] of TOOLS) assert.equal(invokedAsScript(join(REPO, module)), false, module);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('no module decides it is the script but through tools/script.ts, save two that compare real paths in a copy of their own', () => {
    const modules = repoFiles(REPO).filter((f) => /\.[cm]?[jt]s$/.test(f) && !f.endsWith('.test.ts') && existsSync(join(REPO, f)));
    const deciding = modules.filter((f) => /\bprocess\.argv\[1\]|\bimport\.meta\.main\b|\brequire\.main\b/.test(readFileSync(join(REPO, f), 'utf8')));
    assert.deepEqual(deciding, [...COPIES, 'tools/script.ts'].sort(), 'a module that decides by its own comparison: decide through tools/script.ts');
    for (const f of [...COPIES, 'tools/script.ts']) {
        assert.match(readFileSync(join(REPO, f), 'utf8'), /existsSync\(invoked\) && realpathSync\(invoked\) === realpathSync\((?:import\.meta\.)?filename\)/, f);
    }
});
