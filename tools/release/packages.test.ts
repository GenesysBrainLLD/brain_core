// The TypeScript SDK's package as a program takes it, the CLI's as a person does, and what stops the packages' command: what the entry reaches out of what the licence
// lets anyone take, an archive that is not what it was made of, one that does not pass the common vectors. The Python SDK's, and the
// command run whole, are packagesPython.test.ts's, where there is a Python; a guide's program on either, laterRelease.test.ts's and
// pythonSdk.test.ts's in tools/clients.

import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, normalize } from 'node:path';
import { test, type TestContext } from 'node:test';
import { promisify } from 'node:util';
import ts from 'typescript';
import * as clone from '../../packages/sdk/src/index.ts';
import { clientSoftware } from '../clients/clientSoftware.ts';
import { BILLS } from './bills.ts';
import { NotMade } from './made.ts';
import {
    cliContents, cliLessons, cliPackage, cliProven, contentsOf, digestOf, installedAsCommand, installedByNpm, typescriptContents, typescriptPackage, typescriptProven, typescriptVectors, writePackages,
} from './packages.ts';
import { PYTHON_PROJECT, pythonsNamed } from './testing/pythons.ts';

const REPO = join(import.meta.dirname, '..', '..');
/** What a path of this machine begins with; the temporary folder with its slash, since a comment may name `/tmp` itself. */
const HERE = [REPO, homedir(), join(tmpdir(), '/')];
const ENTRY = 'packages/sdk/src/package.ts';

const folderOf = (t: TestContext): string => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'packages-')));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    return folder;
};
const refused = (words: RegExp) => (error: unknown): boolean => error instanceof NotMade && words.test(error.message);

/** The modules an entry's imports lead to, each read as text: what the compiler says it reached is held to it. */
function reachedFrom(entry: string): ReadonlySet<string> {
    const reached = new Set<string>();
    const left = [entry];
    for (let file = left.pop(); file !== undefined; file = left.pop()) {
        if (reached.has(file)) continue;
        reached.add(file);
        for (const [, path] of readFileSync(join(REPO, file), 'utf8').matchAll(/^(?:import|export)\b[^;]*?\bfrom '(\.[^']+)';$/gmu)) left.push(normalize(join(dirname(file), path as string)));
    }
    return reached;
}

/** A program in a folder of its own that has this tree's TypeScript SDK installed, and what it was made of. */
function program(t: TestContext) {
    const folder = folderOf(t);
    const made = typescriptPackage(REPO, folder);
    return { folder, made, installed: installedByNpm(REPO, made.archive, join(folder, 'program')) };
}

test('the TypeScript SDK\'s package holds the modules its entry reaches, as JavaScript with its types, the licence, the notices, a README and a manifest, and nothing else, no path of this machine among them', () => {
    const contents = typescriptContents(REPO);
    const reached = reachedFrom(ENTRY);
    assert.ok(reached.size > 40 && reached.has('packages/seal/src/frame.ts'), 'the control: the imports are followed');
    assert.deepEqual([...contents.keys()].sort(), [...[...reached].flatMap((file) => [file.replace(/\.ts$/u, '.js'), file.replace(/\.ts$/u, '.d.ts')]), 'LICENSE.md', 'NOTICE', 'README.md', 'package.json'].sort());
    assert.deepEqual([...contents.keys()].filter((path) => /\.test\.|\btesting\/|vectors/u.test(path)), []);
    for (const file of ['LICENSE.md', 'NOTICE']) assert.ok(contents.get(file)?.equals(readFileSync(join(REPO, file))), file);
    for (const [path, held] of contents) for (const here of HERE) assert.ok(!held.includes(here), `${path} names ${here}`);
    const { name, version, engines, license } = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as Readonly<Record<string, unknown>>;
    assert.deepEqual(JSON.parse(String(contents.get('package.json'))), {
        name, version, description: 'The TypeScript SDK of GenesysBrain', license, type: 'module', engines,
        exports: { '.': { types: './packages/sdk/src/package.d.ts', default: './packages/sdk/src/package.js' }, './package.json': './package.json' },
        peerDependencies: { '@types/node': '*' }, peerDependenciesMeta: { '@types/node': { optional: true } },
    });
    const readme = String(contents.get('README.md'));
    assert.ok(readme.includes(`https://github.com/GenesysBrainLLD/brain_core/blob/${String(version).endsWith('-dev') ? 'main' : `v${String(version)}`}/docs/guide/sdks.md\n`), readme);
    assert.ok(readme.includes(`under the ${readFileSync(join(REPO, 'LICENSE.md'), 'utf8').split('\n')[0]?.replace(/^# /u, '')}, in the file LICENSE.md`), readme);
});

test('one tree gives one archive, byte for byte, wherever it is cloned and whatever the machine\'s mask', (t) => {
    const folder = folderOf(t);
    const copy = join(folder, 'elsewhere');
    for (const path of ['tsconfig.json', 'package.json', 'LICENSE.md', 'NOTICE', ...clientSoftware(REPO)]) cpSync(join(REPO, path), join(copy, path), { recursive: true });
    symlinkSync(join(REPO, 'node_modules'), join(copy, 'node_modules'));
    const made = [REPO, copy].map((repo, at) => {
        const mask = process.umask(at === 0 ? 0o022 : 0o077);
        try {
            const below = join(folder, String(at));
            mkdirSync(below);
            return readFileSync(typescriptPackage(repo, below).archive);
        } finally {
            process.umask(mask);
        }
    });
    assert.ok(made[0]?.equals(made[1] as Buffer));
});

/** A file read by the compiler with these options, strict, no library's types taken on trust and none named, which from TypeScript 6 on is what a program has. */
function compiled(file: string, options: object): ts.Program {
    const { options: read, errors } = ts.convertCompilerOptionsFromJson({ target: 'es2024', strict: true, skipLibCheck: false, noEmit: true, types: [], ...options }, dirname(file));
    assert.deepEqual(errors, []);
    return ts.createProgram([file], read);
}

/** The names a module gives, its types' among them. */
function namesOf(file: string): readonly string[] {
    const read = compiled(file, { module: 'nodenext', allowImportingTsExtensions: true });
    const checker = read.getTypeChecker();
    return checker.getExportsOfModule(checker.getSymbolAtLocation(read.getSourceFile(file) as ts.SourceFile) as ts.Symbol).map(({ name }) => name).sort();
}

test('npm adds the package beside a program\'s own and brings no other; a program meets by its name what the SDK gives, types too, without the tables of the CLI and of the MCP server, which a clone\'s entry gives', (t) => {
    const { folder, made, installed } = program(t);
    const beside = join(folder, 'beside');
    mkdirSync(join(folder, 'another'));
    writeFileSync(join(folder, 'another', 'package.json'), JSON.stringify({ name: 'another', version: '1.0.0' }));
    mkdirSync(beside);
    writeFileSync(join(beside, 'package.json'), JSON.stringify({ name: 'a-program', version: '1.0.0', dependencies: { another: 'file:../another' } }));
    installedByNpm(REPO, made.archive, beside);
    assert.deepEqual(readdirSync(join(beside, 'node_modules')).filter((name) => !name.startsWith('.')).sort(), ['another', 'genesysbrain']);
    assert.deepEqual(digestOf(contentsOf(join(beside, 'node_modules', 'genesysbrain'))), digestOf(made.contents));
    const TABLES = ['CLI_COMMANDS', 'CliCommandView', 'CliOutput', 'LOCAL_COMMANDS', 'LocalCommandView', 'MCP_KEEPS_SECONDS', 'MCP_PROTOCOL_VERSION', 'MCP_TOOLS', 'McpToolView'];
    const [every, its] = [namesOf(join(REPO, 'packages', 'sdk', 'src', 'index.ts')), namesOf(join(installed, 'packages', 'sdk', 'src', 'package.d.ts'))];
    assert.deepEqual([every.filter((name) => TABLES.includes(name)), every.filter((name) => !TABLES.includes(name))], [TABLES, its]);
    const given = createRequire(join(beside, 'program.js'))('genesysbrain') as object;
    assert.deepEqual(Object.keys(given).sort(), Object.keys(clone).filter((name) => !TABLES.includes(name)).sort());
});

/** What the compiler says of a program's file with these options. */
const told = (file: string, options: object): readonly string[] =>
    ts.getPreEmitDiagnostics(compiled(file, options)).map((one) => `${one.file === undefined ? '' : one.file.fileName.slice(dirname(file).length + 1)} ${ts.flattenDiagnosticMessageText(one.messageText, ' ')}`);

test('the guide\'s TypeScript programs typecheck on the package, strict and with every library\'s types read, under nodenext and under a bundler\'s resolution, for Node alone and beside the browser\'s, with what tsc --init asks besides, whether or not the program names Node\'s; what an operation takes and answers has the types that the guide names, and an input of another is refused', (t) => {
    const { folder } = program(t);
    const guide = readFileSync(join(REPO, 'docs', 'guide', 'sdks.md'), 'utf8');
    const [first, ...others] = [...guide.matchAll(/^```ts\n([^]*?)^```$/gmu)].map(([, block]) => block as string);
    assert.ok(first?.includes(" from 'genesysbrain';\n") && others.length > 0, 'the guide\'s programs');
    const file = join(folder, 'program', 'first.mts');
    writeFileSync(file, [first, ...others].join('\n'));
    mkdirSync(join(folder, 'program', 'node_modules', '@types'), { recursive: true });
    symlinkSync(join(REPO, 'node_modules', '@types', 'node'), join(folder, 'program', 'node_modules', '@types', 'node'));
    const INIT = { noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, verbatimModuleSyntax: true, isolatedModules: true, noUncheckedSideEffectImports: true };
    const WAYS = [
        { module: 'nodenext', lib: ['es2024'] }, { module: 'nodenext', lib: ['es2024'], ...INIT }, { module: 'nodenext', lib: ['es2024', 'dom', 'dom.iterable'], types: ['node'] }, { module: 'esnext', moduleResolution: 'bundler', lib: ['es2024'] },
    ] as const;
    for (const way of WAYS) assert.deepEqual(told(file, way), [], JSON.stringify(way));
    assert.ok(["`Inputs['search']`", "`Outputs['search']`"].every((type) => guide.includes(type)), 'the types the guide names');
    writeFileSync(file, `${first}
import type { Inputs, Outputs } from 'genesysbrain';
{
    const asked: Inputs['search'] = { projectId, spaces: [spaceId], question: 'Which?' };
    const found: Outputs['search'] = await client.search(asked);
    await client.search({ ...asked, spaces: 'one' });
}
`);
    assert.deepEqual(told(file, WAYS[0]), ['first.mts Type \'string\' is not assignable to type \'readonly string[]\'.']);
});

/** A tree of its own, whose licence lets anyone take packages/sdk alone: the entry's text, and other files. */
function tree(t: TestContext, entry: string, files: Readonly<Record<string, string>> = {}): string {
    const repo = folderOf(t);
    const TREE = {
        'package.json': JSON.stringify({ name: 'a-product', version: '1.2.3', license: 'X', type: 'module', engines: { node: '>=24' } }), 'LICENSE.md': '# A\n\n## Client Software\n\nIt is `packages/sdk/`, as published.\n', NOTICE: 'None.\n',
        'tsconfig.json': JSON.stringify({ compilerOptions: { target: 'es2024', module: 'nodenext', strict: true, noEmit: true, allowImportingTsExtensions: true, types: [] } }), [ENTRY]: entry,
        'node_modules/a-package/package.json': '{"name":"a-package","version":"1.0.0","types":"index.d.ts"}', 'node_modules/a-package/index.d.ts': 'export type One = string;\nexport declare const one: One;\n',
    };
    for (const [path, text] of Object.entries({ ...TREE, ...files })) {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), text);
    }
    return repo;
}

test('no package is made of a module that the licence lets nobody take, of one that wants a package the SDK does not bring, in its code or in its types, or of a text that does not compile', (t) => {
    const made = (entry: string, files: Readonly<Record<string, string>> = {}) => () => typescriptContents(tree(t, entry, files));
    const beside = { 'packages/sdk/src/beside.ts': 'export const two: number = 2;\n', 'packages/sdk-tools/src/x.ts': 'export type X = 1;\n', 'services/core/src/x.ts': 'export const x = 1;\n' };
    assert.deepEqual([...made("export { two } from './beside.ts';\nexport const one: number = 1;\n", beside)().keys()].sort(), [
        'LICENSE.md', 'NOTICE', 'README.md', 'package.json', ...['beside', 'package'].flatMap((name) => [`packages/sdk/src/${name}.d.ts`, `packages/sdk/src/${name}.js`]),
    ], 'the control: a tree whose entry reaches what may be taken');
    assert.throws(made("export { x } from '../../../services/core/src/x.ts';\n", beside), refused(/^packages\/sdk\/src\/package\.ts reaches services\/core\/src\/x\.ts, in no folder that LICENSE\.md names as the client software \(packages\/sdk\)$/u));
    assert.throws(made("export type { X } from '../../sdk-tools/src/x.ts';\n", beside), refused(/ reaches packages\/sdk-tools\/src\/x\.ts, in no folder /u), 'a type alone, of a folder whose name only begins as one of the licence\'s');
    assert.throws(made("import { one } from 'a-package';\nexport const two = `${one}`;\n"), refused(/^packages\/sdk\/src\/package\.js imports a-package: a package that the SDK's own does not bring$/u));
    assert.throws(made("import type { One } from 'a-package';\nexport const one: One = '1';\n"), refused(/^packages\/sdk\/src\/package\.d\.ts imports a-package: /u));
    assert.doesNotThrow(made("import type { One } from 'a-package';\nconst one: One = '1';\nexport const length: number = one.length;\n"), 'a type that no file of the package names');
    assert.throws(made("export const one: number = '1';\n"), refused(/^packages\/sdk\/src\/package\.ts does not compile:\npackages\/sdk\/src\/package\.ts\(1,14\): error TS2322: /u));
});

test('an archive is refused where, installed, it is not file for file what it was made of, is loaded by an import alone, or says another release than package.json\'s', async (t) => {
    const of = (files: Readonly<Record<string, string>>) => new Map(Object.entries(files).map(([path, text]) => [path, Buffer.from(text)] as const));
    const repo = tree(t, "export const RELEASE = '1.2.3';\n");
    const make = (from = repo) => {
        const below = folderOf(t);
        return { below, made: typescriptPackage(from, below) };
    };
    const { below, made } = make();
    const kept = [...made.contents].filter(([path]) => path !== 'NOTICE');
    await assert.rejects(typescriptProven(repo, below, { ...made, contents: new Map([...kept, ...of({ 'README.md': 'Another.', 'more.js': '' })]) }),
        refused(/^a-product-1\.2\.3-typescript-sdk\.tgz, installed, is not what it was made of: README\.md is another; more\.js is not there; NOTICE is one more$/u));
    const awaited = tree(t, "export const RELEASE = await Promise.resolve('1.2.3');\n");
    const one = make(awaited);
    await assert.rejects(typescriptProven(awaited, one.below, one.made), refused(/ERR_REQUIRE_ASYNC_MODULE/u));
    const older = tree(t, "export const RELEASE = '1.2.2';\n");
    const other = make(older);
    await assert.rejects(typescriptProven(older, other.below, other.made), refused(/^a-product-1\.2\.3-typescript-sdk\.tgz says that its release is 1\.2\.2, and package\.json's is 1\.2\.3: \.\/tools\/emit-clients writes it in each SDK$/u));
});

test('the common vectors, the anchor\'s, the client\'s and the SDK\'s, are run on what is installed, and not on the tree: where a module of it is broken, each suite refuses the package; so does one that skips all it holds, or holds nothing', async (t) => {
    const SUITES = ['packages/anchor/src/vectors.test.ts', 'packages/client/src/vectors.test.ts', 'tools/clients/sdkVectors.test.ts'];
    const { made, installed } = program(t);
    const file = join(installed, 'packages', 'anchor', 'src', 'verify.js');
    writeFileSync(file, `throw new Error('TEST a module broken');\n${readFileSync(file, 'utf8')}`);
    await assert.rejects(typescriptVectors(REPO, made.archive, installed),
        refused(new RegExp(`^${basename(made.archive)}, installed, does not pass the common vectors:${SUITES.map((suite) => `\n${suite}:\n[^]*\nError: TEST a module broken\n[^]*`).join('')}$`, 'u')));
    const suite = (options: string): string => `import { test } from 'node:test';\ntest('one', ${options}, () => {});\n`;
    const repo = tree(t, '', Object.fromEntries(SUITES.map((path) => [path, suite('{}')])));
    assert.equal(await typescriptVectors(repo, 'a.tgz', repo), 3, 'the control: suites that pass one lesson each');
    writeFileSync(join(repo, SUITES[1] as string), suite('{ skip: true }'));
    await assert.rejects(typescriptVectors(repo, 'a.tgz', repo), refused(/^a\.tgz, installed, does not pass the common vectors:\npackages\/client\/src\/vectors\.test\.ts:\n[^]*\n# pass 0\n/u));
    writeFileSync(join(repo, SUITES[1] as string), '');
    await assert.rejects(typescriptVectors(repo, 'a.tgz', repo), refused(/^a\.tgz, installed, does not pass the common vectors:\npackages\/client\/src\/vectors\.test\.ts:\nno lesson ran$/u));
});

const CLI = 'apps/cli/src/gb.ts';
/** The one package of npm's that the CLI's process loads, and the one it brings of its own. */
const BROUGHT = ['oidc-client-ts', 'jwt-decode'];

test('the CLI\'s package holds the modules its process loads, as JavaScript, the packages of npm\'s they import as the lock installed them, each with its licence, and the licence, the notices, a README and a manifest, and nothing else, no path of this machine among them', () => {
    const contents = cliContents(REPO);
    const own = [...contents.keys()].filter((path) => !path.startsWith('node_modules/'));
    const reached = reachedFrom(CLI);
    const modules = own.filter((path) => /\.js$/u.test(path));
    assert.ok(modules.length > 40 && ['apps/cli/src/main.js', 'apps/cli/src/mcp/server.js', 'packages/sdk/src/client.js'].every((path) => modules.includes(path)), 'the control: the imports are followed');
    assert.deepEqual(modules.filter((path) => !reached.has(path.replace(/\.js$/u, '.ts'))), [], 'a module that the process does not reach');
    assert.deepEqual(own.filter((path) => !modules.includes(path)).sort(), ['LICENSE.md', 'NOTICE', 'README.md', 'package.json']);
    assert.deepEqual(own.filter((path) => /\.test\.|\btesting\/|vectors/u.test(path)), []);
    const theirs = BROUGHT.flatMap((name) => [...contentsOf(join(REPO, 'node_modules', name)).keys()].map((path) => `node_modules/${name}/${path}`));
    assert.deepEqual([...contents.keys()].filter((path) => path.startsWith('node_modules/')).sort(), theirs.sort());
    for (const name of BROUGHT) assert.ok(contents.has(`node_modules/${name}/LICENSE`), name);
    for (const file of ['LICENSE.md', 'NOTICE']) assert.ok(contents.get(file)?.equals(readFileSync(join(REPO, file))), file);
    for (const path of own) for (const here of HERE) assert.ok(!contents.get(path)?.includes(here), `${path} names ${here}`);
    const { version, engines, license, dependencies } = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { readonly dependencies: Readonly<Record<string, string>>; readonly [member: string]: unknown };
    assert.deepEqual(JSON.parse(String(contents.get('package.json'))), {
        name: '@genesysbrain/cli', version, description: 'gb, the command line of GenesysBrain', license, type: 'module', engines, bin: { gb: 'apps/cli/src/gb.js' },
        dependencies: { 'oidc-client-ts': dependencies['oidc-client-ts'] }, bundleDependencies: ['oidc-client-ts'],
    });
    assert.ok(String(contents.get('README.md')).includes('/docs/guide/cli.md\n'), 'its guide');
});

/** The CLI's archive of this tree installed as npm installs a command, in a folder of its own: its command, where its package is, and the run of it. */
function system(t: TestContext) {
    const folder = folderOf(t);
    const made = cliPackage(REPO, folder);
    return { folder, made, ...installedAsCommand(made.archive, join(folder, 'system')) };
}

test('npm installs `gb` with no registry and nothing beside it; from an empty folder it says its version and its commands, calls an installation, and its MCP server lists its tools', async (t) => {
    const { folder, installed, command } = system(t);
    assert.deepEqual(readdirSync(join(installed, '..', '..')).filter((name) => !name.startsWith('.')), ['@genesysbrain']);
    const asked: (readonly [string | undefined, string | undefined])[] = [];
    const core = createServer((request, response) => {
        asked.push([request.url, request.headers['user-agent']]);
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ openapi: '3.1.0', info: { title: 'TEST', version: '1.2.3' } }));
    });
    await new Promise<void>((listening) => { core.listen(0, '127.0.0.1', listening); });
    t.after(() => new Promise<void>((closed) => { core.closeAllConnections(); core.close(() => closed()); }));
    const home = join(folder, 'home');
    mkdirSync(join(home, 'config', 'genesysbrain'), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, 'config', 'genesysbrain', 'config.json'), JSON.stringify({ format: 'gb-config/1', default: 'TEST', profiles: {
        TEST: { endpoint: 'https://test.example', environment: 'dev', issuer: 'https://idp.test.example', clientId: 'TEST', anchor: join(home, 'unused.json'), connect: `http://127.0.0.1:${(core.address() as AddressInfo).port}` },
    } }), { mode: 0o600 });
    writeFileSync(join(home, 'none.env'), '', { mode: 0o600 });
    const env = { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_STATE_HOME: join(home, 'state'), GB_CREDENTIALS: join(home, 'none.env'), PATH: `${dirname(process.execPath)}${delimiter}/usr/bin:/bin`, TZ: 'UTC' };
    const gb = async (args: readonly string[], input = ''): Promise<unknown> => {
        const run = promisify(execFile)(command, args, { cwd: home, env, maxBuffer: 1 << 26 });
        run.child.stdin?.end(input);
        return JSON.parse((await run).stdout);
    };
    assert.deepEqual(await gb(['--version']), { name: 'gb', version: clone.RELEASE });
    assert.deepEqual((await gb(['--help']) as { readonly commands: readonly { readonly command: string }[] }).commands.length, clone.CLI_COMMANDS.length);
    assert.equal((await gb(['describe']) as { readonly info: { readonly version: string } }).info.version, '1.2.3');
    assert.deepEqual(asked, [['/v1/openapi.json', `gb/${clone.RELEASE}`]]);
    const _meta = { 'io.modelcontextprotocol/protocolVersion': clone.MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const { result } = await gb(['mcp', 'serve'], `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta } })}\n`) as { readonly result: { readonly tools: readonly { readonly name: string }[] } };
    assert.deepEqual(result.tools.map(({ name }) => name), clone.MCP_TOOLS.map(({ name }) => name));
});

test('no package of the CLI is made that wants a package this tree does not depend on, or of modules the licence lets nobody take; one that says another release than package.json\'s, and one a module of which is broken, are refused', async (t) => {
    const licence = { 'LICENSE.md': '# A\n\n## Client Software\n\nIt is `apps/cli/` and `packages/sdk/`, as published.\n' };
    const made = (text: string, files: Readonly<Record<string, string>> = {}) => tree(t, '', { ...licence, ...files, [CLI]: text });
    assert.throws(() => cliContents(made("import { one } from 'a-package';\nconsole.log(one);\n")), refused(/^apps\/cli\/src\/gb\.js imports a-package: a package that package\.json does not depend on$/u));
    assert.throws(() => cliContents(made("import '../../../services/core/src/x.ts';\n", { 'services/core/src/x.ts': 'export const x = 1;\n' })), refused(/^apps\/cli\/src\/gb\.ts reaches services\/core\/src\/x\.ts, in no folder /u));
    const older = made("console.log(JSON.stringify({ version: '1.2.2' }));\n".replace('console', '(globalThis as unknown as { console: { log(text: string): void } }).console'));
    const below = folderOf(t);
    await assert.rejects(cliProven(older, below, cliPackage(older, below)), refused(/^a-product-1\.2\.3-cli\.tgz says that its release is 1\.2\.2, and package\.json's is 1\.2\.3: /u));
    const { made: whole, installed } = system(t);
    const file = join(installed, 'apps', 'cli', 'src', 'main.js');
    writeFileSync(file, `throw new Error('TEST a module broken');\n${readFileSync(file, 'utf8')}`);
    await assert.rejects(cliLessons(REPO, whole.archive, installed), refused(/-cli\.tgz, installed, does not pass the CLI's own lessons:\n/u));
});

test('where one package is not made, neither is left, nor anything beside them', async (t) => {
    const folder = folderOf(t);
    const { TMPDIR } = process.env;
    process.env.TMPDIR = join(folder, 'temporary');
    mkdirSync(process.env.TMPDIR);
    t.after(() => { if (TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = TMPDIR; });
    await assert.rejects(writePackages(REPO, join(folder, 'out'), join(folder, 'no-python')), refused(/no-python/u));
    assert.deepEqual([existsSync(join(folder, 'out')), readdirSync(process.env.TMPDIR).filter((name) => name.startsWith('release-packages'))], [false, []]);
    writeFileSync(join(folder, 'temporary', 'of-another-release.tgz'), '');
    await assert.rejects(writePackages(REPO, join(folder, 'temporary'), join(folder, 'no-python')), refused(/ is not empty: a file of another release left in it would go out with these: give a new folder$/u));
});

test('the guide and the notes of a release name each Python that the Python SDK\'s project says it runs on, and the guide the oldest cryptography it takes', () => {
    const versions = pythonsNamed();
    const [guide, notes] = ['docs/guide/sdks.md', 'docs/architecture/releases.md'].map((path) => readFileSync(join(REPO, path), 'utf8')) as [string, string];
    const between = `on CPython ${versions[0]} to ${versions.at(-1)}`;
    assert.ok(guide.includes(`**Python**, ${between},`) && notes.includes(`\n- Python, ${between}: \`pip install `), between);
    assert.ok(guide.includes(`\`cryptography\` alone, from ${/"cryptography>=([\d.]+)"/u.exec(readFileSync(PYTHON_PROJECT, 'utf8'))?.[1]} on:`), 'the range');
});

test('the block that makes a release makes its folder and stops at one that is there, goes on by the notes as the page ends them and stops at ones that lack a bill\'s name or a package\'s address, go on past it or give another release\'s, and at packages that the run named does not have or that are not signed for on the commit, and hands on the files it took and nothing beside them', (t) => {
    const page = readFileSync(join(REPO, 'docs', 'architecture', 'releases.md'), 'utf8');
    const [, tag = '', lines = '', given = ''] = /^```sh\nTAG=(v[\d.]+); [^]*? && npm ci &&\s+([^]*?) &&\n {2}git status [^]*?^ {2}gh ([^]*?)\n```$/mu.exec(page) ?? [];
    const [, notes = ''] = /^```markdown\n(## The SDKs and the CLI\n[^]*?)^```$/mu.exec(page) ?? [];
    const FILES_OF = {
        bills: Object.values(BILLS).map((name) => `genesysbrain-${tag.slice(1)}-${name}.cdx.json`),
        packages: ['typescript-sdk.tgz', 'cli.tgz', 'py3-none-any.whl'].map((name) => `genesysbrain-${tag.slice(1)}-${name}`),
    };
    const clone = folderOf(t);
    const NOTES = join(clone, 'notes.md');
    mkdirSync(join(clone, 'tools'));
    const written = (path: string, text: string): void => { writeFileSync(join(clone, path), `#!/bin/sh\n${text}`, { mode: 0o755 }); };
    written('tools/release-bills', `mkdir -p "$1" && cd "$1" && touch ${FILES_OF.bills.join(' ')}\n`);
    // A double of gh for the two commands that take the packages, each with its last word: the folder, and the commit. It refuses any other.
    written('gh', `for last; do :; done\ncase "$1 $2" in\n'run download') [ "$3" = 1 ] && mkdir -p "$last" && cd "$last" && touch ${FILES_OF.packages.join(' ')} ;;\n`
        + `'attestation verify') [ -f "$3" ] && [ "$(basename "$3")" != "$UNSIGNED" ] && [ "$last" = a-commit ] ;;\n*) exit 1 ;;\nesac\n`);
    const run = (typed: string, FILES: string, given: Readonly<Record<string, string>> = {}) =>
        spawnSync('sh', ['-c', typed], { cwd: clone, encoding: 'utf8', env: { ...process.env, PATH: `${clone}${delimiter}${process.env.PATH}`, TAG: tag, COMMIT: 'a-commit', RUN: '1', UNSIGNED: '', FILES, NOTES, ...given } });
    let tries = 0;
    /** The folder it made, where it goes on by these notes; none where it stops. */
    const goesOn = (text: string, before: (folder: string) => unknown = () => {}, given: Readonly<Record<string, string>> = {}): string | undefined => {
        const folder = join(clone, `files-${++tries}`);
        before(folder);
        writeFileSync(NOTES, text);
        return run(lines, folder, given).status === 0 ? folder : undefined;
    };
    const made = goesOn(notes);
    assert.ok(made !== undefined, `the page's own notes, by ${lines}`);
    const something = (folder: string): void => {
        mkdirSync(join(folder, 'another'), { recursive: true });
        for (const file of ['a-file', 'another/a-file']) writeFileSync(join(folder, file), '');
    };
    assert.deepEqual([goesOn(notes, mkdirSync), goesOn(notes, something)], [undefined, undefined], 'a folder that is there, empty and not');
    something(made);
    // Its last command is never run here, not even with a double of gh: its words alone are read.
    assert.deepEqual(run(`printf '%s\\n' ${given}`, made).stdout.split('\n').filter((word) => word.startsWith(`${made}/`)).sort(),
        Object.entries(FILES_OF).flatMap(([folder, files]) => files.map((file) => join(made, folder, file))).sort());
    for (const file of Object.values(FILES_OF).flat()) for (const other of ['', `${file}.bak`]) assert.equal(goesOn(notes.replace(`${file}\``, `${other}\``)), undefined, `'${other}' for ${file}`);
    for (const file of FILES_OF.packages) assert.equal(goesOn(notes.replace(`/${tag}/${file}`, `/v0.0.1/${file}`)), undefined, `${file} at another release's address`);
    assert.equal(goesOn(notes.replaceAll(tag.slice(1), '0.0.1')), undefined, 'another release\'s notes');
    for (const [wrong, given] of [['a run with no packages', { RUN: '2' }], ['made from another commit', { COMMIT: 'another' }], ...FILES_OF.packages.map((file) => [`${file} not signed`, { UNSIGNED: file }] as const)] as const) assert.equal(goesOn(notes, undefined, given), undefined, wrong);
});

test('the Python SDK\'s environments are made from its lock, one for each Python the project says it runs on and for no other', (t) => {
    const folder = folderOf(t);
    writeFileSync(join(folder, 'uv'), '#!/bin/sh\necho "$UV_PROJECT_ENVIRONMENT $*"\n', { mode: 0o755 });
    const run = (...given: readonly string[]) => spawnSync(join(REPO, 'tools', 'sdk-pythons'), given, { cwd: folder, encoding: 'utf8', env: { ...process.env, PATH: `${folder}:${process.env.PATH}` } });
    const project = dirname(PYTHON_PROJECT);
    const versions = pythonsNamed();
    assert.ok(versions.length > 1 && versions.every((version) => /^3\.\d+$/u.test(version)), versions.join(' '));
    assert.equal(run('each').stdout, versions.map((version) => `${join(folder, 'each', version)} sync --frozen --managed-python --python ${version} --project ${project}\n`).join(''));
    assert.deepEqual([run().status, run().stderr], [2, 'usage: tools/sdk-pythons <folder>\n']);
});
