// What the bills' command takes for a lock, for a package of one and for a bill that holds them, and that it writes all the bills or none:
// npm's made by npm, the Python projects' by a program that stands for uv, which a shard of the tests has not. What uv itself makes of
// each lock is read by bills_test.py, where the gates run.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs, { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { treeRead } from '../compare/release.ts';
import { repoFiles } from '../files.ts';
import { BILLS, disagreements, locksIn, packagesIn, writeBills, type Bill } from './bills.ts';
import { NotMade } from './made.ts';

const REPO = join(import.meta.dirname, '..', '..');
const refuses = (body: () => unknown, words: RegExp): void => assert.throws(body, (error: unknown) => error instanceof NotMade && words.test(error.message));

test('every lock of the tree has its bill\'s name, and a lock of any kind that has none is refused by its own', () => {
    assert.deepEqual(new Map(locksIn(repoFiles(REPO))), new Map(Object.entries(BILLS)));
    const locks = Object.keys(BILLS);
    const OTHERS = [
        'packages/sdk/package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'apps/cli/bun.lock', 'bun.lockb', 'packages.lock.json', 'gems.locked', 'tools/uv.lock', 'poetry.lock', 'pylock.toml', 'pylock.dev.toml', 'Pipfile.lock', 'tools/conda-lock.yml', 'environment.yml',
        'tools/requirements.txt', 'requirements-dev.txt', 'dev-requirements.txt', 'tools/requirements/linux.txt', 'constraints.txt', 'pip-freeze.txt', 'tools/locks/linux.txt', 'Cargo.lock', 'go.sum', 'go.work.sum', 'vendor/modules.txt', 'Manifest.toml', '.terraform.lock.hcl',
        'environment-gpu.yaml', 'pip-requirements', 'tools/requirements/linux', 'tools/requirements/gpu/linux.txt', 'tools/locks/cuda13/linux.txt', 'tools/lockfiles/one.toml', 'constraints/gpu.json', 'pom.xml', 'gradle/libs.versions.toml',
        'gradle.lockfile', 'gradle/verification-metadata.xml', 'maven_install.json', 'packages.config', 'cpanfile.snapshot', 'Package.resolved', 'Cartfile.resolved',
    ];
    for (const lock of OTHERS) refuses(() => locksIn([...locks, lock]), new RegExp(`^${lock.replaceAll('.', '\\.')}: by its name a lock, with no bill, `));
    const NONE = ['docs/assets/lockup.svg', 'tools/work/blocks.ts', 'services/masker/src/ner/runtimeLocks.test.ts', 'packages/db/src/lock.ts', 'packages/db/src/row-lock.ts', 'packages/db/src/lock/rows.ts', 'packages/db/src/clock.json', 'docs/requirements.md', 'tools/classes/digit-sum.json', 'docs/unlocked.txt', 'tools/blocks/one.json', 'tools/locksmith.json', 'tools/requirements/gpu/linux.in', 'docs/environment.json', 'versions.toml'];
    assert.equal(locksIn([...locks, ...NONE]).length, locks.length);
    for (const lock of locks) refuses(() => locksIn(locks.filter((one) => one !== lock)), new RegExp(`^${lock}: BILLS .* names its bill, and the lock is not there`));
});

test('a lock\'s packages are all it names but the project, each at its version and once for each source', () => {
    assert.deepEqual(packagesIn('package-lock.json', JSON.stringify({ packages: {
        '': { name: 'a-tree', version: '1.0.0' }, 'node_modules/a': { version: '1.0.0', dev: true }, 'node_modules/@b/c': { version: '2.0.0' }, 'node_modules/a/node_modules/@b/c': { version: '3.0.0' }, 'node_modules/other': { name: 'd', version: '4.0.0' },
        'node_modules/e': { resolved: 'packages/e', link: true }, 'packages/e': { version: '5.0.0' }, 'packages/f': { name: '@b/f', version: '6.0.0' }, 'packages/e/node_modules/a': { version: '7.0.0' },
    } })), ['a@1.0.0', '@b/c@2.0.0', '@b/c@3.0.0', 'd@4.0.0', 'e@5.0.0', '@b/f@6.0.0', 'a@7.0.0']);
    // One package below two others is one, by its digest or, with none, by its place; a fork that kept its number is another.
    const twice = (one: object, other: object): readonly string[] => packagesIn('package-lock.json', JSON.stringify({ packages: { '': {}, 'node_modules/a': { version: '1.0.0', ...one }, 'node_modules/b/node_modules/a': { version: '1.0.0', ...other } } }));
    assert.deepEqual([twice({ integrity: 'x', resolved: 'y' }, { integrity: 'x' }), twice({ resolved: 'y' }, { resolved: 'y' }), twice({}, {})], [['a@1.0.0'], ['a@1.0.0'], ['a@1.0.0']]);
    assert.deepEqual([twice({ integrity: 'x' }, { integrity: 'z' }), twice({ resolved: 'y' }, { resolved: 'z' })], [['a@1.0.0', 'a@1.0.0'], ['a@1.0.0', 'a@1.0.0']]);
    const python = (name: string, source: string, version = 'version = "1.0"\n'): string => `[[package]]\nname = "${name}"\n${version}source = { ${source} }\ndependencies = [\n    { name = "z", version = "9" },\n]\n`;
    const lock = `version = 1\n\n${python('a', 'registry = "https://pypi.org/simple"')}\n${python('project', 'virtual = "."')}\n${python('b', 'url = "https://example.invalid/b.whl"')}\n${python('b', 'registry = "x"', 'version = "2.0"\n')}`;
    assert.deepEqual(packagesIn('uv.lock', lock), ['a@1.0', 'b@1.0', 'b@2.0']);
    assert.deepEqual(packagesIn('uv.lock', lock.replace('virtual', 'editable')), ['a@1.0', 'b@1.0', 'b@2.0']);
    assert.deepEqual(packagesIn('uv.lock', `${lock}\n${python('a', 'url = "https://example.invalid/a.whl", subdirectory = "a"')}\n${python('a', 'registry = "https://pypi.org/simple"')}`), ['a@1.0', 'b@1.0', 'b@2.0', 'a@1.0']);
    for (const kind of ['virtual', 'editable', 'directory']) assert.deepEqual(packagesIn('uv.lock', `${lock}\n${python('member', `${kind} = "packages/member"`)}`), ['a@1.0', 'b@1.0', 'b@2.0', 'member@1.0'], kind);
    refuses(() => packagesIn('uv.lock', `${lock}\n${python('c', 'registry = "x"', '')}`), /^uv\.lock: a package of it says no name, version and source/);
    refuses(() => packagesIn('uv.lock', ''), /^uv\.lock: a package of it says no name, version and source/);
    // One of another program's is read by none of the two.
    for (const other of ['tools/requirements.txt', 'npm-shrinkwrap.json', 'tools/my-package-lock.json', 'poetry.lock']) refuses(() => packagesIn(other, '{}'), new RegExp(`^${other.replaceAll('.', '\\.')}: neither npm's lock nor uv's: packagesIn and billOf `));
});

test('a bill holds its lock\'s packages, each at its version and once for each source, and nothing else', () => {
    const bill = (...packages: readonly (readonly [string, string, string?])[]): Bill => ({ metadata: { component: { name: 'a-tree' }, tools: [] }, components: packages.map(([name, version, purl]) => ({ name, version, ...(purl === undefined ? {} : { purl }) })) });
    const packages = ['a@1.0', 'b@1.0', 'b@2.0'];
    assert.deepEqual(disagreements('x.lock', packages, bill(['b', '2.0'], ['a', '1.0'], ['b', '1.0'])), []);
    assert.deepEqual(disagreements('x.lock', packages, bill(['a', '1.0'], ['b', '1.0'])), ['x.lock: b@2.0 is left out of its bill']);
    assert.deepEqual(disagreements('x.lock', packages, bill(['a', '1.1'], ['b', '1.0'], ['b', '2.0'])), ['x.lock: a@1.0 is left out of its bill', 'x.lock: its bill holds a@1.1, which the lock does not name']);
    assert.deepEqual(disagreements('x.lock', packages, bill(['a', '1.0'], ['b', '1.0'], ['b', '1.0'], ['b', '2.0'])), ['x.lock: its bill holds b@1.0 2 times, and the lock takes it from one source']);
    assert.deepEqual(disagreements('x.lock', ['a@1.0'], { metadata: { component: { name: 'a-tree' }, tools: [] } }), ['x.lock: a@1.0 is left out of its bill']);
    // Two sources of one number: a bill that says them both, and one that says one.
    assert.deepEqual(disagreements('x.lock', ['a@1.0', 'a@1.0'], bill(['a', '1.0'], ['a', '1.0'])), []);
    assert.deepEqual(disagreements('x.lock', ['a@1.0', 'a@1.0'], bill(['a', '1.0'])), ['x.lock: its bill holds a@1.0 once, and the lock takes it from 2 sources']);
    // A package goes by its address: a workspace's, whose bill's name is its folder's; one taken under another name; a build's.
    assert.deepEqual(disagreements('x.lock', ['@a/sdk@1.0.0', 'd@4.0.0', 'torch@2.0+cpu', 'c@1.0', 'm@0.2'], bill(['sdk', '1.0.0', 'pkg:npm/%40a/sdk@1.0.0'], ['other', '4.0.0', 'pkg:npm/d@4.0.0'], ['torch', '2.0+cpu', 'pkg:pypi/torch@2.0%2Bcpu'], ['c', '1.0', 'pkg:pypi/c@1.0?download_url=https://example.invalid/c.whl#c'], ['m', '0.2'])), []);
    assert.deepEqual(disagreements('x.lock', ['a@1.0'], bill(['a', '1.0', 'pkg:npm/b@1.0'])), ['x.lock: a@1.0 is left out of its bill', 'x.lock: its bill holds b@1.0, which the lock does not name']);
});

/** The command on this tree, or another, its uv a program that stands for it: at `version`, writing of each lock what `writes` makes of its packages. */
function written(version: string, writes: string, body: (folder: string, write: (repo?: string, to?: string, bills?: Readonly<Record<string, string>>) => readonly string[]) => void): void {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'bills-')));
    const path = process.env.PATH;
    try {
        writeFileSync(join(dir, 'uv'), `#!${process.execPath}\nconst { readFileSync } = require('node:fs');
if (process.argv[2] === '--version') { console.log('uv ${version} (a build)'); process.exit(); }
const project = process.cwd();
const packages = [...readFileSync(project + '/uv.lock', 'utf8').matchAll(/^name = "(.+)"\\nversion = "(.+)"\\nsource = \\{ registry/gm)].map(([, name, version]) => ({ name, version }));
console.log(JSON.stringify({ metadata: { tools: [{ vendor: 'A', name: 'uv', version: '${version}' }], component: { name: 'a-project', version: '1' } }, components: ${writes} }));\n`, { mode: 0o755 });
        process.env.PATH = `${dir}${delimiter}${path}`;
        body(join(dir, 'out', 'bills'), (repo = REPO, to = join(dir, 'out', 'bills'), bills = BILLS) => writeBills(repo, to, bills));
    } finally {
        process.env.PATH = path;
        rmSync(dir, { recursive: true, force: true });
    }
}

const PINNED = /uv\/releases\/download\/([\d.]+)\//.exec(readFileSync(join(REPO, '.github', 'workflows', 'ci.yml'), 'utf8'))?.[1] as string;

test('the bills are written under the release\'s names, its number and its licence in each, npm\'s with the packages that build it marked and of the kind 1.0.0\'s was, whatever npm is set to say', (t) => {
    process.env.npm_config_sbom_type = 'application';
    t.after(() => { delete process.env.npm_config_sbom_type; });
    written(PINNED, 'packages', (folder, write) => {
        const tree = treeRead(REPO);
        const said = write();
        const { name, version } = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { readonly name: string; readonly version: string };
        assert.deepEqual(readdirSync(folder).sort(), Object.values(BILLS).map((one) => `genesysbrain-${version}-${one}.cdx.json`).sort());
        assert.deepEqual([said.length, said.at(-1)], [Object.keys(BILLS).length + 1, `release-bills: ${Object.keys(BILLS).length} bills of ${tree}`]);
        for (const file of readdirSync(folder)) {
            const { metadata: { component } } = JSON.parse(readFileSync(join(folder, file), 'utf8')) as { readonly metadata: { readonly component: Readonly<Record<string, unknown>> } };
            assert.deepEqual([component.name, component.version, component.supplier], [file.endsWith('-node.cdx.json') ? name : 'a-project', version, { name: 'GenesysBrain, LLC', url: ['https://genesysbrain.com'] }]);
            assert.match(JSON.stringify(component.licenses), new RegExp(`"name":"brain_core License 1\\.0","url":"https://github\\.com/GenesysBrainLLD/brain_core/blob/${version.endsWith('-dev') ? 'main' : `v${version}`}/LICENSE\\.md"`));
        }
        const { metadata, components } = JSON.parse(readFileSync(join(folder, `genesysbrain-${version}-node.cdx.json`), 'utf8')) as { readonly metadata: { readonly component: { readonly type: string } }; readonly components: readonly { readonly name: string; readonly properties?: readonly { readonly name: string }[] }[] };
        assert.equal(metadata.component.type, 'library');
        const locked = Object.entries((JSON.parse(readFileSync(join(REPO, 'package-lock.json'), 'utf8')) as { readonly packages: Readonly<Record<string, { readonly dev?: boolean }>> }).packages).filter(([, { dev }]) => dev === true);
        assert.equal(components.filter(({ properties = [] }) => properties.some((one) => one.name === 'cdx:npm:package:development')).length, locked.length);
        refuses(write, /is not empty: a file of another release left in it would go out with these/);
    });
});

test('a lock of a project of its own has its own bill, and the bills\' folder in the clone is no change of the tree they are of', () => {
    written(PINNED, 'packages', (folder, write) => {
        const repo = join(folder, '..', '..', 'clone');
        cpSync(join(REPO, '.github', 'workflows', 'ci.yml'), join(repo, '.github', 'workflows', 'ci.yml'));
        const project = (path: string, name: string, one: string): void => {
            mkdirSync(join(repo, path), { recursive: true });
            writeFileSync(join(repo, path, 'package.json'), JSON.stringify({ name, version: '1.0.0', dependencies: { [one]: '1.2.3' } }));
            writeFileSync(join(repo, path, 'package-lock.json'), JSON.stringify({ name, version: '1.0.0', lockfileVersion: 3, packages: { '': { name, version: '1.0.0', dependencies: { [one]: '1.2.3' } }, [`node_modules/${one}`]: { version: '1.2.3', resolved: `https://example.invalid/${one}.tgz`, integrity: 'sha512-AA==' } } }));
        };
        project('.', 'a-product', 'one');
        project('apps/desk', 'a-desk', 'other');
        const git = (...given: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=A Person', '-c', 'user.email=person@example.invalid', '-c', 'commit.gpgsign=false', ...given], { stdio: 'ignore', timeout: 60_000 });
        git('init', '-q');
        git('add', '.');
        git('commit', '-q', '-m', 'make it');
        const bills = { 'package-lock.json': 'node', 'apps/desk/package-lock.json': 'desk' };
        assert.match(write(repo, join(repo, 'bills'), bills).at(-1) as string, /^release-bills: 2 bills of 1\.0\.0, at [0-9a-f]{12}$/);
        const read = (name: string) => JSON.parse(readFileSync(join(repo, 'bills', `genesysbrain-1.0.0-${name}.cdx.json`), 'utf8')) as Bill;
        assert.deepEqual(['node', 'desk'].map((name) => [read(name).metadata.component.name, read(name).components?.map((one) => one.name)]), [['a-product', ['one']], ['a-desk', ['other']]]);
        assert.match(write(repo, join(repo, 'others'), bills).at(-1) as string, / with changes that are in no commit: /);
    });
});

test('a write that fails half way leaves no bill in the folder, nor anything beside it; the folder takes them all once there is room', (t) => {
    written(PINNED, 'packages', (folder, write) => {
        const { writeFileSync: real } = fs;
        let writes = 0;
        t.mock.method(fs, 'writeFileSync', (...given: Parameters<typeof real>) => {
            if (String(given[0]).endsWith('.cdx.json') && (writes += 1) === 3) throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
            real(...given);
        });
        syncBuiltinESMExports();
        try {
            assert.throws(() => write(), { code: 'ENOSPC' });
        } finally {
            t.mock.restoreAll();
            syncBuiltinESMExports();
        }
        assert.deepEqual([writes, readdirSync(dirname(folder))], [3, []]);
        // One that is there, empty, is filled as a new one is.
        mkdirSync(folder);
        write();
        assert.deepEqual([readdirSync(folder).length, readdirSync(dirname(folder))], [Object.keys(BILLS).length, [basename(folder)]]);
    });
});

test('no bill is written where one of them leaves a package out, or where uv is not the CI\'s', () => {
    written(PINNED, 'project.endsWith(\'cuda13\') ? packages.slice(1) : packages', (folder, write) => {
        refuses(write, /^no bill is written:\n {2}services\/masker\/ner-runtime\/cuda13\/uv\.lock: \S+@\S+ is left out of its bill\nnpm and uv make the bills, /);
        assert.equal(existsSync(folder), false);
    });
    for (const [version, there] of [['0.0.1', 'the uv on the PATH is 0\\.0\\.1'], ['', 'no uv answers on the PATH']] as const) written(version, 'packages', (folder, write) => {
        refuses(write, new RegExp(`^${there}, and the bills are made with ${PINNED.replaceAll('.', '\\.')}, which \\.github/workflows/ci\\.yml pins: `));
        assert.equal(existsSync(folder), false);
    });
});
