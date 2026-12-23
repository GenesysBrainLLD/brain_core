// Whose each folder of a release is, and which suites put a client before the server, on small trees written here, a file for each thing
// that decides it; and, on this tree, that every package of it is somebody's: the push that adds one nobody loads learns it here, and not
// whoever makes the next release.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { NotRunnable, listeners, sidesOf, suitesOf } from './sides.ts';

const REPO = join(import.meta.dirname, '..', '..', '..');

/** A product as small as one can be: a CLI over an SDK, a Python project, two services with a listener each, and a package of both sides. */
const PRODUCT: Readonly<Record<string, string>> = {
    'package-lock.json': JSON.stringify({ packages: { '': {}, 'node_modules/a-library': {}, 'node_modules/@a/library': {}, 'node_modules/a-library/node_modules/inner': {}, 'node_modules/@a/words': { resolved: 'packages/words', link: true }, 'packages/words': {} } }),
    'apps/cli/src/main.ts': 'import { ask } from \'../../../packages/sdk/src/index.ts\'; export const run = ask;',
    'packages/sdk/src/index.ts': 'import { NAMES } from \'../../words/src/index.ts\'; export const ask = () => NAMES;',
    'packages/words/src/index.ts': 'export const NAMES = [];',
    'packages/rows/src/index.ts': 'export const ROWS = [];',
    'packages/python/pyproject.toml': '[project]',
    'services/core/src/server.ts': 'import { createServer } from \'node:http\'; import { NAMES } from \'../../../packages/words/src/index.ts\'; import { ROWS } from \'../../../packages/rows/src/index.ts\'; export const start = () => createServer(() => [NAMES, ROWS]).listen(0);',
    'services/masker/src/server.ts': 'import { createServer } from \'node:net\'; export const start = () => { const server = createServer(); server.listen(0); };',
    'tools/clients/crossing.test.ts': 'import \'./testing/world.ts\'; import \'../../apps/cli/src/main.ts\';',
    'tools/clients/testing/world.ts': 'import \'../../../services/core/src/server.ts\'; import \'../../../services/masker/src/server.ts\';',
};

function tree(more: Readonly<Record<string, string>>, body: (dir: string) => void): void {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sides-')));
    try {
        for (const [path, text] of Object.entries({ ...PRODUCT, ...more })) {
            mkdirSync(join(dir, dirname(path)), { recursive: true });
            if (text !== '') writeFileSync(join(dir, path), text);
        }
        body(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const refuses = (more: Readonly<Record<string, string>>, words: RegExp, read: (dir: string) => unknown = sidesOf): void => tree(more, (dir) => {
    assert.throws(() => read(dir), (error: unknown) => error instanceof NotRunnable && words.test(error.message));
});

test('a folder is a client\'s, the server\'s or both\'s by what each loads', () => {
    tree({}, (dir) => {
        assert.deepEqual(sidesOf(dir), { clients: ['apps/cli', 'packages/python', 'packages/sdk'], server: ['packages/rows', 'services/core', 'services/masker'], shared: ['packages/words'] });
    });
    tree({
        // What loads nothing as it runs: an import and an export of types; what a suite and a testing/ folder load; a comment and a text.
        'packages/sdk/src/types.ts': 'import type { A } from \'../../rows/src/index.ts\'; export type { C } from \'../../rows/src/index.ts\'; export type * from \'../../rows/src/index.ts\'; export type E = [A];',
        'packages/sdk/src/index.test.ts': 'import \'../../rows/src/index.ts\';',
        'packages/sdk/src/testing/rows.ts': 'import \'../../../rows/src/index.ts\';',
        'packages/sdk/src/said.ts': '// import \'../../rows/src/index.ts\';\nexport const text = "import \'../../rows/src/index.ts\'";',
    }, (dir) => { assert.deepEqual(sidesOf(dir).shared, ['packages/words']); });
    // What loads it: each form that runs, through another package and through a link; in a module of JavaScript too.
    for (const loads of ['import { ROWS } from \'../../rows/src/index.ts\'; export const rows = ROWS;', 'import { ROWS, type R } from \'../../rows/src/index.ts\'; export const rows = ROWS as R;', 'import \'../../rows/src/index.ts\';', 'import { type R } from \'../../rows/src/index.ts\'; export type S = R;', 'export { type R } from \'../../rows/src/index.ts\';',
        'export { ROWS } from \'../../rows/src/index.ts\';', 'export * from \'../../rows/src/index.ts\';', 'export const rows = () => import(\'../../rows/src/index.ts\');']) {
        tree({ 'packages/sdk/src/more.ts': loads }, (dir) => { assert.deepEqual(sidesOf(dir).shared, ['packages/rows', 'packages/words'], loads); });
        tree({ 'packages/words/src/more.ts': loads, 'packages/words/src/index.ts': 'import \'./more.ts\'; export const NAMES = [];' }, (dir) => { assert.deepEqual(sidesOf(dir).shared, ['packages/rows', 'packages/words'], loads); });
    }
    tree({ 'packages/sdk/src/more.mjs': 'import \'../../rows/src/index.ts\';', 'packages/sdk/src/more.ts': 'import \'./more.mjs\'; import \'node:fs\'; import \'fs/promises\'; import \'a-library/part\'; import \'@a/library/part\'; import \'inner\'; import \'./none.ts\'; import \'./data.json\';', 'packages/sdk/src/data.json': '{}' }, (dir) => { assert.deepEqual(sidesOf(dir).shared, ['packages/rows', 'packages/words']); });
    // A project of a folder that modules are loaded from is the clients', where the server loads none of them.
    tree({ 'packages/sdk/pyproject.toml': '[project]' }, (dir) => { assert.deepEqual(sidesOf(dir).clients, ['apps/cli', 'packages/python', 'packages/sdk']); });
});

test('what cannot be told is refused by its name', () => {
    refuses({ 'packages/alone/src/index.ts': 'export {};' }, /^packages\/alone: neither a client nor the server loads it/);
    refuses({ 'packages/sdk/src/late.ts': 'export const late = (name: string) => import(name);' }, /^packages\/sdk\/src\/late\.ts loads import\(name\), whose module no reading of its imports tells/);
    tree({ 'packages/sdk/src/testing/late.ts': 'export const late = (name: string) => import(name);' }, (dir) => { assert.equal(sidesOf(dir).clients.length, 3); });
    // A name that says no file: a workspace's, whose folder is one of the tree's, a path of package.json's, a package the lock has not.
    for (const name of ['@a/words', '#words', 'another', '@a/another']) {
        refuses({ 'packages/sdk/src/more.ts': `import '${name}';` }, new RegExp(`^packages/sdk/src/more\\.ts loads ${name}, which is no path, no module of Node's and no package its lock installs`));
        refuses({ 'tools/clients/testing/more.ts': `import '${name}';`, 'tools/clients/crossing.test.ts': 'import \'./testing/more.ts\';' }, new RegExp(`^tools/clients/testing/more\\.ts loads ${name}, `), suitesOf);
    }
    refuses({ 'packages/words/pyproject.toml': '[project]' }, /^packages\/words: a Python project, a client's, whose folder holds modules the server loads/);
    // A side that a release keeps somewhere else would have none of its folders put before the other's.
    refuses({ 'packages/python/pyproject.toml': '' }, /holds no Python project among its packages, where the Python SDK is/);
    refuses({ 'services/core/src/server.ts': '', 'services/masker/src/server.ts': '', 'packages/sdk/src/more.ts': 'import \'../../rows/src/index.ts\';' }, /holds no module of the server, services\//);
    refuses({ 'apps/cli/src/main.ts': '', 'packages/sdk/src/index.ts': '', 'packages/words/src/index.ts': '', 'services/core/src/server.ts': 'import \'../../../packages/rows/src/index.ts\';' }, /holds no module of the clients, apps\/ and packages\/sdk\//);
});

test('a service\'s listeners are its product\'s modules that open a server, by themselves or by a package', () => {
    const listening = (more: string): string => `${more} export const start = (server: any) => server.listen(0);`;
    tree({ 'services/core/src/testing/double.ts': listening('import \'node:http\';'), 'services/core/src/server.test.ts': listening('import \'node:http\';'), 'services/core/src/health.ts': listening('import type { Server } from \'node:http\';'), 'services/core/src/worker.ts': listening('import \'node:fs\';'), 'services/core/src/asks.ts': 'import { request } from \'node:http\'; export const ask = request;' }, (dir) => {
        assert.deepEqual([...listeners(dir)], [['services/core', ['services/core/src/health.ts', 'services/core/src/server.ts']], ['services/masker', ['services/masker/src/server.ts']]], 'one that listens to a database, or that asks another server, is none');
    });
    const server = 'import { start as open } from \'../../../packages/rows/src/index.ts\'; import \'../../../packages/words/src/index.ts\'; export const start = open;';
    const rows: ReadonlyArray<Readonly<Record<string, string>>> = [{ 'packages/rows/src/index.ts': listening('import type { Server } from \'node:http\';') }, { 'packages/rows/src/index.ts': 'export { start } from \'./open.ts\';', 'packages/rows/src/open.ts': listening('import \'node:net\';') }];
    for (const package_ of rows) {
        tree({ ...package_, 'services/core/src/server.ts': server, 'services/core/src/main.ts': 'import { start } from \'./server.ts\'; start();' }, (dir) => { assert.deepEqual(listeners(dir).get('services/core'), ['services/core/src/server.ts']); });
    }
    refuses({ 'services/core/src/server.ts': 'import \'../../../packages/rows/src/index.ts\'; import \'../../../packages/words/src/index.ts\';', 'services/masker/src/server.ts': 'export {};' }, /holds no service that opens a listener/, suitesOf);
});

test('a suite puts a client before the server where it reaches one and starts a server of any service; the others that reach one are told', () => {
    const [client, core, masker, world] = ['../../apps/cli/src/main.ts', '../../services/core/src/server.ts', '../../services/masker/src/server.ts', './testing/world.ts'].map((path) => `import '${path}';`) as [string, string, string, string];
    tree({
        'tools/clients/sdk.test.ts': `import '../../packages/sdk/src/index.ts'; ${core} ${masker}`,
        'tools/clients/nested/world.test.ts': `import '../testing/world.ts'; import '../../../apps/cli/src/main.ts';`,
        'tools/clients/coreAlone.test.ts': `${client} ${core}`,
        'tools/clients/python.test.ts': `${world} import './testing/python.ts';`, 'tools/clients/testing/python.ts': 'import { join } from \'node:path\'; export const SDK = join(import.meta.dirname, \'..\', \'..\', \'..\', \'packages\', \'python\', \'sdk.py\');',
        'tools/clients/pythonPath.test.ts': `${masker} export const SDK = \`\${process.cwd()}/packages/python/sdk.py\`;`,
        // The product's own reason to load what opens a server is not the lesson's.
        'tools/clients/through.test.ts': `${client} import '../../services/core/src/answers.ts';`, 'services/core/src/answers.ts': 'import \'./server.ts\';',
        'tools/clients/noServer.test.ts': client, 'tools/clients/ownProcess.test.ts': `${client} export const CORE = '../../services/core/src/server.ts';`,
        'tools/clients/noClient.test.ts': world, 'tools/clients/byHand.test.ts': `import '../../packages/words/src/index.ts'; ${world}`,
        'tools/clients/types.test.ts': `import type { ask } from '../../apps/cli/src/main.ts'; ${world}`,
        'tools/clients/crossing.ts': `${client} ${world}`,
    }, (dir) => {
        // A folder a link leads to is another release's: what it holds is not read as this one's.
        symlinkSync(join(dir, 'tools', 'clients'), join(dir, 'tools', 'linked'));
        const { crossing, others } = suitesOf(dir);
        const both = ['services/core', 'services/masker'];
        assert.deepEqual([...crossing], [['coreAlone', ['services/core']], ['crossing', both], ['nested/world', both], ['python', both], ['pythonPath', ['services/masker']], ['sdk', both]].map(([name, services]) => [`tools/clients/${name}.test.ts`, services]));
        assert.deepEqual(others, ['noServer', 'ownProcess', 'through'].map((name) => `tools/clients/${name}.test.ts`));
    });
    refuses({ 'tools/clients/crossing.test.ts': client }, /holds no suite that loads both a client and what starts the server/, suitesOf);
});

test('every package of this tree is a client\'s or the server\'s, its clients, its services and its suites where they are', () => {
    const { clients, server, shared } = sidesOf(REPO);
    for (const folder of ['apps/cli', 'packages/sdk', 'packages/anchor/python']) assert.ok(clients.includes(folder), folder);
    assert.deepEqual([...listeners(REPO).keys()].filter((folder) => !server.includes(folder)), []);
    assert.ok(shared.includes('packages/surface'));
    // Every module a suite loads is one that can be followed, and those that put the clients before the whole server are found.
    assert.deepEqual(suitesOf(REPO).crossing.get('tools/clients/scenario.test.ts'), ['services/core', 'services/masker']);
});
