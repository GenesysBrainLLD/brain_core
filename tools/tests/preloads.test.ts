// A run watched from outside its suites: tools/tests/run.ts given modules to preload, run on files this suite writes, from a process of its
// own, as whoever watches one runs it (tools/release/clients/way.ts).

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ranToItsEnd } from '../indexer/testing/child.ts';
import { PRELOAD_ARGUMENT } from './confinement.ts';

/** This process's environment but what Node's runner tells its files by: run from inside a test file, node --test runs none. */
const ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NODE_TEST')));

/** A module that writes, as it is loaded, its process's program, whether that has run by then, and the modules the process was given. */
const watching = (name: string): string => `import { writeFileSync } from 'node:fs';
writeFileSync(new URL(\`./seen/\${process.pid}-${name}\`, import.meta.url), JSON.stringify([process.argv[1], globalThis.ran ?? false, process.execArgv.filter((argument) => /^--(require|import)/.test(argument))]));\n`;
const PASSES = 'import { test } from \'node:test\';\nglobalThis.ran = true;\ntest(\'passes\', () => {});\n';

test('each file\'s process preloads the modules a run is given, in their order, after the tests\' guard and before the file', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'preloads-')));
    try {
        const files = ['one.test.mjs', 'two.test.mjs'];
        const preloads = ['a.mjs', 'b.mjs'].map((name) => join(dir, name));
        mkdirSync(join(dir, 'seen'));
        for (const file of files) writeFileSync(join(dir, file), PASSES);
        for (const module of preloads) writeFileSync(module, watching(module.slice(-5)));
        const options = { cwd: dir, files, shard: 'fixtures', concurrency: null, boundS: 60, preloads };
        const code = `const { runFiles } = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, 'run.ts')).href)});\nprocess.exitCode = (await runFiles(${JSON.stringify(options)})).exit;`;
        const { status, stdout, stderr } = ranToItsEnd(['--input-type=module', '-e', code], { cwd: dir, env: ENV });
        assert.equal(status, 0, `${stdout}\n${stderr}`);
        const seen = readdirSync(join(dir, 'seen')).sort().map((name) => ({ module: name.replace(/^\d+-/, ''), said: JSON.parse(readFileSync(join(dir, 'seen', name), 'utf8')) as [string, boolean, string[]] }));
        for (const file of files) {
            const its = seen.filter(({ said: [program] }) => program === join(dir, file));
            assert.deepEqual(its.map(({ module }) => module), ['a.mjs', 'b.mjs'], file);
            for (const { said: [, ran, given] } of its) assert.deepEqual([ran, given[0], ...given.slice(-2)], [false, PRELOAD_ARGUMENT, ...preloads.map((module) => `--require=${module}`)], file);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
