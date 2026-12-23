// What the bills' command takes for a lock, for a package of one and for a bill that holds them, and that it writes all the bills or none:
// npm's made by npm, the Python projects' by a program that stands for uv, which a shard of the tests has not. What uv itself makes of
// each lock is read by bills_test.py, where the gates run.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { repoFiles } from '../files.ts';
import { BILLS, NoBill, disagreements, locksIn, packagesIn, writeBills, type Bill } from './bills.ts';

const REPO = join(import.meta.dirname, '..', '..');
const refuses = (body: () => unknown, words: RegExp): void => assert.throws(body, (error: unknown) => error instanceof NoBill && words.test(error.message));

test('every lock of the tree has its bill\'s name, and a lock of any kind that has none is refused by its own', () => {
    assert.deepEqual(new Map(locksIn(repoFiles(REPO))), new Map(Object.entries(BILLS)));
    const locks = Object.keys(BILLS);
    for (const lock of ['packages/sdk/package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'apps/cli/bun.lock', 'bun.lockb', 'tools/uv.lock', 'poetry.lock', 'pylock.toml', 'pylock.dev.toml', 'Cargo.lock', 'go.sum', 'Pipfile.lock', '.terraform.lock.hcl', 'gradle.lockfile', 'tools/requirements.txt', 'requirements-dev.txt', 'Package.resolved']) refuses(() => locksIn([...locks, lock]), new RegExp(`^${lock.replaceAll('.', '\\.')}: a lock with no bill`));
    assert.equal(locksIn([...locks, 'docs/assets/lockup.svg', 'tools/work/blocks.ts', 'services/masker/src/ner/runtimeLocks.test.ts', 'packages/db/src/lock.ts', 'packages/db/src/row-lock.ts', 'packages/db/src/clock.json', 'docs/requirements.md']).length, locks.length);
    for (const lock of locks) refuses(() => locksIn(locks.filter((one) => one !== lock)), new RegExp(`^${lock}: BILLS .* names its bill, and the lock is not there`));
});

test('a lock\'s packages are all it names but the project, each at its version', () => {
    assert.deepEqual(packagesIn('package-lock.json', JSON.stringify({ packages: {
        '': { name: 'a-tree', version: '1.0.0' }, 'node_modules/a': { version: '1.0.0', dev: true }, 'node_modules/@b/c': { version: '2.0.0' }, 'node_modules/a/node_modules/@b/c': { version: '3.0.0' }, 'node_modules/other': { name: 'd', version: '4.0.0' },
        'node_modules/e': { resolved: 'packages/e', link: true }, 'packages/e': { version: '5.0.0' }, 'packages/f': { name: '@b/f', version: '6.0.0' }, 'packages/e/node_modules/a': { version: '7.0.0' },
    } })), ['a@1.0.0', '@b/c@2.0.0', '@b/c@3.0.0', 'd@4.0.0', 'e@5.0.0', '@b/f@6.0.0', 'a@7.0.0']);
    const python = (name: string, source: string, version = 'version = "1.0"\n'): string => `[[package]]\nname = "${name}"\n${version}source = { ${source} }\ndependencies = [\n    { name = "z", version = "9" },\n]\n`;
    const lock = `version = 1\n\n${python('a', 'registry = "https://pypi.org/simple"')}\n${python('project', 'virtual = "."')}\n${python('b', 'url = "https://example.invalid/b.whl"')}\n${python('b', 'registry = "x"', 'version = "2.0"\n')}`;
    assert.deepEqual(packagesIn('uv.lock', lock), ['a@1.0', 'b@1.0', 'b@2.0']);
    assert.deepEqual(packagesIn('uv.lock', lock.replace('virtual', 'editable')), ['a@1.0', 'b@1.0', 'b@2.0']);
    for (const kind of ['virtual', 'editable', 'directory']) assert.deepEqual(packagesIn('uv.lock', `${lock}\n${python('member', `${kind} = "packages/member"`)}`), ['a@1.0', 'b@1.0', 'b@2.0', 'member@1.0'], kind);
    refuses(() => packagesIn('uv.lock', `${lock}\n${python('c', 'registry = "x"', '')}`), /^uv\.lock: a package of it says no name, version and source/);
    refuses(() => packagesIn('uv.lock', ''), /^uv\.lock: a package of it says no name, version and source/);
});

test('a bill holds its lock\'s packages, each once and at its version, and nothing else', () => {
    const bill = (...packages: readonly (readonly [string, string])[]): Bill => ({ metadata: { component: { name: 'a-tree' }, tools: [] }, components: packages.map(([name, version]) => ({ name, version })) });
    const packages = ['a@1.0', 'b@1.0', 'b@2.0'];
    assert.deepEqual(disagreements('x.lock', packages, bill(['b', '2.0'], ['a', '1.0'], ['b', '1.0'])), []);
    assert.deepEqual(disagreements('x.lock', packages, bill(['a', '1.0'], ['b', '1.0'])), ['x.lock: b@2.0 is left out of its bill']);
    assert.deepEqual(disagreements('x.lock', packages, bill(['a', '1.1'], ['b', '1.0'], ['b', '2.0'])), ['x.lock: a@1.0 is left out of its bill', 'x.lock: its bill holds a@1.1, which the lock does not name']);
    assert.deepEqual(disagreements('x.lock', packages, bill(['a', '1.0'], ['b', '1.0'], ['b', '1.0'], ['b', '2.0'])), ['x.lock: its bill holds b@1.0 more than once']);
    assert.deepEqual(disagreements('x.lock', ['a@1.0'], { metadata: { component: { name: 'a-tree' }, tools: [] } }), ['x.lock: a@1.0 is left out of its bill']);
});

/** The command on this tree, its uv a program that stands for it: at `version`, writing of each lock what `writes` makes of its packages. */
function written(version: string, writes: string, body: (folder: string, write: () => readonly string[]) => void): void {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'bills-')));
    const path = process.env.PATH;
    try {
        writeFileSync(join(dir, 'uv'), `#!${process.execPath}\nconst { readFileSync } = require('node:fs');
if (process.argv[2] === '--version') { console.log('uv ${version} (a build)'); process.exit(); }
const project = process.argv[process.argv.indexOf('--project') + 1];
const packages = [...readFileSync(project + '/uv.lock', 'utf8').matchAll(/^name = "(.+)"\\nversion = "(.+)"\\nsource = \\{ registry/gm)].map(([, name, version]) => ({ name, version }));
console.log(JSON.stringify({ metadata: { tools: [{ vendor: 'A', name: 'uv', version: '${version}' }], component: { name: 'a-project', version: '1' } }, components: ${writes} }));\n`, { mode: 0o755 });
        process.env.PATH = `${dir}${delimiter}${path}`;
        body(join(dir, 'out', 'bills'), () => writeBills(REPO, join(dir, 'out', 'bills')));
    } finally {
        process.env.PATH = path;
        rmSync(dir, { recursive: true, force: true });
    }
}

const PINNED = /uv\/releases\/download\/([\d.]+)\//.exec(readFileSync(join(REPO, '.github', 'workflows', 'ci.yml'), 'utf8'))?.[1] as string;

test('the bills are written under the release\'s names, its number and its licence in each, npm\'s with the packages that build it marked', () => {
    written(PINNED, 'packages', (folder, write) => {
        const said = write();
        const { name, version } = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { readonly name: string; readonly version: string };
        assert.deepEqual(readdirSync(folder).sort(), Object.values(BILLS).map((one) => `genesysbrain-${version}-${one}.cdx.json`).sort());
        assert.equal(said.length, Object.keys(BILLS).length);
        for (const file of readdirSync(folder)) {
            const { metadata: { component } } = JSON.parse(readFileSync(join(folder, file), 'utf8')) as { readonly metadata: { readonly component: Readonly<Record<string, unknown>> } };
            assert.deepEqual([component.name, component.version, component.supplier], [file.endsWith('-node.cdx.json') ? name : 'a-project', version, { name: 'GenesysBrain, LLC', url: ['https://genesysbrain.com'] }]);
            assert.match(JSON.stringify(component.licenses), new RegExp(`"name":"brain_core License 1\\.0","url":"https://github\\.com/GenesysBrainLLD/brain_core/blob/${version.endsWith('-dev') ? 'main' : `v${version}`}/LICENSE\\.md"`));
        }
        const { components } = JSON.parse(readFileSync(join(folder, `genesysbrain-${version}-node.cdx.json`), 'utf8')) as { readonly components: readonly { readonly name: string; readonly properties?: readonly { readonly name: string }[] }[] };
        const locked = Object.entries((JSON.parse(readFileSync(join(REPO, 'package-lock.json'), 'utf8')) as { readonly packages: Readonly<Record<string, { readonly dev?: boolean }>> }).packages).filter(([, { dev }]) => dev === true);
        assert.equal(components.filter(({ properties = [] }) => properties.some((one) => one.name === 'cdx:npm:package:development')).length, locked.length);
        refuses(write, /is not empty: a bill of another release left in it would go out with these/);
    });
});

test('no bill is written where one of them leaves a package out, or where uv is not the CI\'s', () => {
    written(PINNED, 'project.endsWith(\'cuda13\') ? packages.slice(1) : packages', (folder, write) => {
        refuses(write, /^no bill is written:\n {2}services\/masker\/ner-runtime\/cuda13\/uv\.lock: \S+@\S+ is left out of its bill\nnpm and uv make them, /);
        assert.equal(existsSync(folder), false);
    });
    for (const [version, there] of [['0.0.1', 'the uv on the PATH is 0\\.0\\.1'], ['', 'no uv answers on the PATH']] as const) written(version, 'packages', (folder, write) => {
        refuses(write, new RegExp(`^${there}, and the bills are made with ${PINNED.replaceAll('.', '\\.')}, which \\.github/workflows/ci\\.yml pins: `));
        assert.equal(existsSync(folder), false);
    });
});
