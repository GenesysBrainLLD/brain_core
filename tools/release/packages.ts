// The two SDKs and the CLI as the packages a release holds among its files, and no registry (docs/architecture/releases.md): the TypeScript
// SDK and `gb` npm archives, the Python SDK a wheel, made of this tree by the lock's compiler, npm and uv, with no network.
//
//   tools/release-packages <folder>     a new folder, or an empty one
//
// EACH HOLDS WHAT ITS ENTRY REACHES, read from the imports and never from a list: the TypeScript modules as JavaScript with their types,
// since Node runs no TypeScript below node_modules, the Python ones as they are; with the licence, the notices, a README and a manifest. A
// module out of the folders the licence names as the client software stops the command, and so does one that wants a package the SDK does
// not name. THE CLI BRINGS THE PACKAGES IT IMPORTS INSIDE ITS ARCHIVE, as the lock installed them here: it is installed with no registry, runs
// on what its lessons ran on, and what signs the archive signs them too. EACH IS PROVEN BEFORE IT IS LEFT, since a file of a release cannot be replaced: installed in an empty folder, file for file
// what it was made of, loaded, its release read, and the clients' common vectors run on what was installed. NOTHING IS BUILT IN THE TREE,
// whose gates read what git does not track too. The same tree gives the same contents on any machine, and the command prints their digest;
// the archives are the same where the programs that compress them are.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import ts from 'typescript';
import { clientSoftware } from '../clients/clientSoftware.ts';
import { pep440 } from '../clients/generate.ts';
import { NotComparable, namedVersion, treeRead, writtenOf } from '../compare/release.ts';
import { invokedAsScript } from '../script.ts';
import { childEnvironment } from '../tests/confinement.ts';
import { PYTHON_GUARD } from '../tests/pythonGuard.ts';
import { LICENCE, NotMade, allOrNone, newOrEmpty, output, pinnedUv, publishedAt } from './made.ts';

const REPO = join(import.meta.dirname, '..', '..');
const COMMAND = 'release-packages';

/** Where each SDK begins: the module that gives a program all it uses. */
const TYPESCRIPT_ENTRY = 'packages/sdk/src/package.ts';
const PYTHON_PROJECT = 'packages/anchor/python';
const PYTHON_ENTRY = 'genesysbrain';

/** The CLI's: the module of its process, the name npm knows its package by, and the command it installs. */
const CLI_ENTRY = 'apps/cli/src/gb.ts';
const CLI_PACKAGE = '@genesysbrain/cli';
const CLI_COMMAND = 'gb';

/** What goes with the modules, whoever they are handed on to. */
const LICENCES = ['LICENSE.md', 'NOTICE'];

/** Files by their paths in a folder, with what each holds. */
export type Contents = ReadonlyMap<string, Buffer>;

/** What package.json says of the product that the manifests of npm's packages say too. */
const product = (repo: string): { readonly name: string; readonly license: string; readonly type: string; readonly engines: object; readonly dependencies?: Readonly<Record<string, string>> } => JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as ReturnType<typeof product>;

const releaseOf = (repo: string): string => writtenOf(namedVersion(repo));

/** What a README says of an SDK, and of the CLI: who calls with it, what its guide says, and the guide. */
const OF_AN_SDK = ['a program calls an installation of GenesysBrain with it', 'what each call takes and answers', 'docs/guide/sdks.md'] as const;
const OF_THE_CLI = ['a person, or a program, calls an installation of GenesysBrain with it', 'what each command does', 'docs/guide/cli.md'] as const;

const readme = (repo: string, name: string, what: string, [called, told, guide]: typeof OF_AN_SDK | typeof OF_THE_CLI = OF_AN_SDK): Buffer => Buffer.from(`# ${name}

${what}, release ${releaseOf(repo)}: ${called}.

How to install it, ${told}, and how to go to a later release are in the guide of this release:
${publishedAt(namedVersion(repo), guide)}

It is under the ${LICENCE}, in the file LICENSE.md; the file NOTICE says what in it is of others.
`);

const licences = (repo: string): readonly (readonly [string, Buffer])[] => LICENCES.map((file) => [file, readFileSync(join(repo, file))]);

/** Refuses what a package's entry reaches out of the folders the licence names, which whoever takes the package has no right to, and a package its own does not bring. */
function heldToTheClients(repo: string, entry: string, files: readonly string[], packages: readonly (readonly [name: string, file: string])[], whose = 'the SDK\'s own does not bring'): void {
    const folders = clientSoftware(repo);
    const out = files.filter((file) => !folders.some((folder) => file.startsWith(`${folder}/`)));
    if (out.length > 0) throw new NotMade(`${entry} reaches ${out.join(', ')}, in no folder that LICENSE.md names as the client software (${folders.join(', ')})`);
    if (packages.length > 0) throw new NotMade(`${packages.map(([name, file]) => `${file} imports ${name}`).join('; ')}: a package that ${whose}`);
}

/** The modules an entry reaches, by their paths in the repository, as the lock's compiler writes them, with their types where asked; those paths; and what else they import, each by the file that does. */
function compiled(repo: string, entry: string, declaration: boolean): { readonly contents: Map<string, Buffer>; readonly reached: readonly string[]; readonly packages: readonly (readonly [name: string, file: string])[] } {
    const config = ts.getParsedCommandLineOfConfigFile(join(repo, 'tsconfig.json'), { allowImportingTsExtensions: false, declaration, noEmit: false, rewriteRelativeImportExtensions: true, rootDir: repo },
        { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} }) as ts.ParsedCommandLine;
    const program = ts.createProgram([join(repo, entry)], config.options);
    const contents = new Map<string, Buffer>();
    const { diagnostics } = program.emit(undefined, (path, text) => { contents.set(relative(repo, path), Buffer.from(text)); });
    const wrong = [...ts.getPreEmitDiagnostics(program), ...diagnostics];
    if (wrong.length > 0) throw new NotMade(`${entry} does not compile:\n${ts.formatDiagnostics(wrong, { getCanonicalFileName: (name) => name, getCurrentDirectory: () => repo, getNewLine: () => '\n' })}`);
    const reached = program.getSourceFiles().map(({ fileName }) => relative(repo, fileName)).filter((path) => !path.startsWith('..') && !path.split('/').includes('node_modules'));
    const imported = [...contents].flatMap(([path, held]) => ts.preProcessFile(held.toString()).importedFiles.map(({ fileName }) => [fileName, path] as const));
    return { contents, reached, packages: imported.filter(([name]) => !/^(\.{1,2}\/|node:)/u.test(name)) };
}

/** The TypeScript SDK's package, file by file: each module its entry reaches, by its path in the repository, as JavaScript and its types. */
export function typescriptContents(repo: string): Contents {
    const { contents, reached, packages } = compiled(repo, TYPESCRIPT_ENTRY, true);
    heldToTheClients(repo, TYPESCRIPT_ENTRY, reached, packages);
    const { name, license, type, engines } = product(repo);
    const entry = TYPESCRIPT_ENTRY.replace(/\.ts$/u, '');
    // Its types name some of Node's, which from TypeScript 6 on a program has only where something asks for them: the entry's do.
    contents.set(`${entry}.d.ts`, Buffer.from(`/// <reference types="node" />\n${contents.get(`${entry}.d.ts`)}`));
    const manifest = {
        name, version: releaseOf(repo), description: 'The TypeScript SDK of GenesysBrain', license, type, engines,
        exports: { '.': { types: `./${entry}.d.ts`, default: `./${entry}.js` }, './package.json': './package.json' },
        // Optional and at any version: a program with no TypeScript needs none, and one's own never stops the installation.
        peerDependencies: { '@types/node': '*' }, peerDependenciesMeta: { '@types/node': { optional: true } },
    };
    return new Map([...contents, ['package.json', Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)], ['README.md', readme(repo, name, manifest.description)], ...licences(repo)]);
}

/** npm's packages as the lock installed them in a tree, each with those it depends on in its turn, by their paths there: file for file, their licences among them. */
function installedHere(repo: string, names: readonly string[]): Contents {
    const contents = new Map<string, Buffer>();
    // A set grows while it is walked: what a package depends on is taken after it, but what npm put inside the package's own folder.
    const wanted = new Set(names);
    for (const name of wanted) {
        const folder = `node_modules/${name}`;
        for (const [path, held] of contentsOf(join(repo, folder))) contents.set(`${folder}/${path}`, held);
        const { dependencies = {} } = JSON.parse(String(contents.get(`${folder}/package.json`))) as { readonly dependencies?: Readonly<Record<string, string>> };
        for (const next of Object.keys(dependencies)) if (!contents.has(`${folder}/node_modules/${next}/package.json`)) wanted.add(next);
    }
    return contents;
}

/** The CLI's package, file by file: each module its process reaches, as JavaScript, the entry the command npm installs, and the packages they import, inside it. */
export function cliContents(repo: string): Contents {
    const { contents: every, reached, packages: imported } = compiled(repo, CLI_ENTRY, false);
    const entry = CLI_ENTRY.replace(/\.ts$/u, '.js');
    // A module that others take types alone of is compiled with them and never loaded: a set grows while it is walked.
    const loaded = new Set([entry]);
    for (const path of loaded) for (const { fileName } of ts.preProcessFile(String(every.get(path))).importedFiles) if (fileName.startsWith('.')) loaded.add(join(dirname(path), fileName));
    const contents = new Map([...every].filter(([path]) => loaded.has(path)));
    const packages = imported.filter(([, file]) => loaded.has(file));
    const { license, type, engines, dependencies: pinned = {} } = product(repo);
    const named = packages.map(([name, file]) => [name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/'), file] as const);
    heldToTheClients(repo, CLI_ENTRY, reached, named.filter(([name]) => pinned[name] === undefined), 'package.json does not depend on');
    const brought = [...new Set(named.map(([name]) => name))].sort();
    contents.set(entry, Buffer.from(`#!/usr/bin/env node\n${contents.get(entry)}`));
    const manifest = {
        name: CLI_PACKAGE, version: releaseOf(repo), description: `${CLI_COMMAND}, the command line of GenesysBrain`, license, type, engines, bin: { [CLI_COMMAND]: entry },
        dependencies: Object.fromEntries(brought.map((name) => [name, pinned[name]])), bundleDependencies: brought,
    };
    return new Map([...contents, ...installedHere(repo, brought), ['package.json', Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)], ['README.md', readme(repo, CLI_PACKAGE, manifest.description, OF_THE_CLI)], ...licences(repo)]);
}

/** The Python SDK's project as its wheel is built of it, file by file: each module its entry reaches, and the project with what builds it, uv itself. */
export function pythonContents(repo: string, python: string): Contents {
    const folder = join(repo, PYTHON_PROJECT);
    const { files, outside, project } = JSON.parse(output(repo, python, ['-I', '-B', join(import.meta.dirname, 'reached.py'), folder, PYTHON_ENTRY])) as {
        readonly files: readonly string[]; readonly outside: Readonly<Record<string, readonly string[]>>; readonly project: { readonly name: string; readonly description: string };
    };
    const inTheTree = (file: string): string => `${PYTHON_PROJECT}/${file}`;
    heldToTheClients(repo, inTheTree(PYTHON_ENTRY), files.map(inTheTree), Object.entries(outside).flatMap(([name, by]) => by.map((file) => [name, inTheTree(file)] as const)));
    const builder = `
[build-system]
requires = ["uv_build==${pinnedUv(repo, 'the Python SDK\'s package is')}"]
build-backend = "uv_build"

[tool.uv.build-backend]
module-root = ""
module-name = ${JSON.stringify([...new Set(files.map((file) => file.split('/')[0]))])}
`;
    return new Map([...files.map((file) => [file, readFileSync(join(folder, file))] as const),
        ['pyproject.toml', Buffer.from(`${readFileSync(join(folder, 'pyproject.toml'), 'utf8')}${builder}`)], ['README.md', readme(repo, project.name, project.description)], ...licences(repo)]);
}

/** Contents written below a folder that is not there, readable by all and written by their owner whatever this machine's mask, which an archive keeps. */
function writtenInto(folder: string, contents: Contents): string {
    for (const [path, held] of contents) {
        mkdirSync(dirname(join(folder, path)), { recursive: true });
        writeFileSync(join(folder, path), held);
        chmodSync(join(folder, path), 0o644);
    }
    return folder;
}

const byPath = ([one]: readonly [string, unknown], [other]: readonly [string, unknown]): number => (one < other ? -1 : 1);

/** What a folder holds, and each folder in it, in the order of the paths. */
export function contentsOf(folder: string): Contents {
    const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory()).map((entry) => join(entry.parentPath, entry.name));
    return new Map(files.map((file) => [relative(folder, file), readFileSync(file)] as const).sort(byPath));
}

const sha256 = (held: string | Uint8Array): string => createHash('sha256').update(held).digest('hex');

/** One digest of contents, their paths and their bytes: of the lines sha256sum writes of the files, in the order of their paths. */
export const digestOf = (contents: Contents): string => sha256([...contents].sort(byPath).map(([path, held]) => `${sha256(held)}  ${path}\n`).join(''));

/** The one file a program wrote in a folder it was given empty. */
const writtenIn = (folder: string): string => join(folder, readdirSync(folder)[0] as string);

/** A package made: its archive, and the contents it was made of. */
type Made = { readonly archive: string; readonly contents: Contents };

/** An npm archive made of contents below a folder, by the name a release gives what it is. */
function packed(repo: string, below: string, what: string, contents: Contents): Made {
    const out = join(below, `npm-${what}`);
    mkdirSync(out);
    output(writtenInto(join(below, what), contents), 'npm', ['pack', '--offline', '--ignore-scripts', '--pack-destination', out]);
    const archive = join(below, `${product(repo).name}-${releaseOf(repo)}-${what}.tgz`);
    renameSync(writtenIn(out), archive);
    return { archive, contents };
}

/** The TypeScript SDK's archive, made below a folder. */
export const typescriptPackage = (repo: string, below: string): Made => packed(repo, below, 'typescript-sdk', typescriptContents(repo));

/** The CLI's archive, made below a folder. */
export const cliPackage = (repo: string, below: string): Made => packed(repo, below, 'cli', cliContents(repo));

/** The Python SDK's wheel, made below a folder, by the name its format gives it. */
export function pythonPackage(repo: string, below: string, python: string): Made {
    const contents = pythonContents(repo, python);
    const out = join(below, 'uv');
    mkdirSync(out);
    output(writtenInto(join(below, 'python-sdk'), contents), 'uv', ['build', '--wheel', '--offline', '--no-config', '--no-create-gitignore', '--python', python, '--out-dir', out]);
    return { archive: writtenIn(out), contents };
}

/** An npm archive added to the program in a folder, new or with packages of its own, with no network: where the package is then. */
export function installedByNpm(repo: string, archive: string, program: string): string {
    mkdirSync(program, { recursive: true });
    output(program, 'npm', ['install', '--prefix', program, '--offline', '--no-audit', '--no-fund', archive]);
    return join(program, 'node_modules', product(repo).name);
}

/** The CLI's archive installed as a command of the system's, in a folder that stands for npm's own, with no network: where the package is then, and its command. */
export function installedAsCommand(archive: string, prefix: string): { readonly installed: string; readonly command: string } {
    mkdirSync(prefix, { recursive: true });
    output(prefix, 'npm', ['install', '--global', '--prefix', prefix, '--offline', '--no-audit', '--no-fund', archive]);
    return { installed: join(prefix, 'lib', 'node_modules', CLI_PACKAGE), command: join(prefix, 'bin', CLI_COMMAND) };
}

/** A wheel's files put in a folder by uv, as in an environment's, with no network: what it depends on is the interpreter's own. */
export function installedByUv(wheel: string, folder: string, python: string): string {
    output(dirname(wheel), 'uv', ['pip', 'install', '--offline', '--no-config', '--no-deps', '--python', python, '--target', folder, wheel]);
    return folder;
}

/** What uv leaves of its own beside a wheel's files where it installs them. */
const INSTALLERS = /^\.lock$|\.dist-info\/(INSTALLER|RECORD|REQUESTED|direct_url\.json|uv_cache\.json)$/u;

/** What a wheel put in a folder of its own. */
export const wheelIn = (folder: string): Contents => new Map([...contentsOf(folder)].filter(([path]) => !INSTALLERS.test(path)));

/** What a wheel holds of the project it was built of: the modules at their paths, and the licences where its format has them. */
const ofTheWheel = ({ archive, contents }: Made): Contents => new Map([...contents].flatMap(([path, held]) => {
    if (LICENCES.includes(path)) return [[`${basename(archive).split('-').slice(0, 2).join('-')}.dist-info/licenses/${path}`, held] as const];
    return path.endsWith('.py') ? [[path, held] as const] : [];
}));

/** What uv writes in a wheel of the project's own pyproject.toml and README. */
const METADATA = /\.dist-info\/(METADATA|WHEEL)$/u;

/** Refuses an installation that is not, file for file and byte for byte, what its package was made of. */
function heldToItsMaking(archive: string, installed: Contents, contents: Contents): void {
    const wrong = [
        ...[...contents].flatMap(([path, held]) => (installed.get(path)?.equals(held) === true ? [] : [`${path} is ${installed.has(path) ? 'another' : 'not there'}`])),
        ...[...installed.keys()].filter((path) => !contents.has(path) && !METADATA.test(path)).map((path) => `${path} is one more`),
    ];
    if (wrong.length > 0) throw new NotMade(`${basename(archive)}, installed, is not what it was made of: ${wrong.join('; ')}`);
}

/** Refuses a package that says another release than the tree's, in the name of its file or once it is loaded. */
function heldToTheRelease(archive: string, said: string, release: string): void {
    if (said !== release) throw new NotMade(`${basename(archive)} says that its release is ${said}, and package.json's is ${release}: ./tools/emit-clients writes it in each SDK`);
}

const VECTORS = 'the common vectors';
/** The suites that hold the clients to the common vectors, the anchor's, the client's and the SDK's, in each language. */
const TYPESCRIPT_LESSONS: Lessons = { what: VECTORS, suites: ['packages/anchor/src/vectors.test.ts', 'packages/client/src/vectors.test.ts', 'tools/clients/sdkVectors.test.ts'] };
const PYTHON_SUITES = ['vectors_test.py', 'client_vectors_test.py', 'sdk_test.py'].map((suite) => `${PYTHON_PROJECT}/${suite}`);
/** The CLI's own that want no server: its flags, its numbers, its commands of its own, the files it reads and the MCP server it runs. */
const CLI_LESSONS: Lessons = { what: 'the CLI\'s own lessons', suites: ['cliFlags', 'cliNumbers', 'credentialFiles', 'localCommands', 'mcpEras', 'mcpStart'].map((suite) => `tools/clients/${suite}.test.ts`) };
/** What the Python ones read of the repository, beside the modules they are next to. */
const READ_BY_PYTHON = [...['anchor', 'client', 'sdk'].map((name) => `packages/${name}/vectors.json`), 'packages/sdk/account-vectors.json', 'docs/architecture/formats/client.md', PYTHON_GUARD];

/** The number a program printed on a line of this form, none where it printed no such line. */
const counted = (said: string, line: RegExp): number => Number(line.exec(said)?.[1] ?? 0);

/** A program that runs a suite, in a folder and with these NODE_OPTIONS: how many lessons it says that it passed, and its line of one that fails. */
type Runner = { readonly program: string; readonly args: readonly string[]; readonly folder: string; readonly options: string; readonly passed: (said: string) => number; readonly failed: RegExp };

/** Suites, and what a line calls their lessons. */
type Lessons = { readonly what: string; readonly suites: readonly string[] };

/** How many lessons of the suites passed, each suite run by itself and to its end, kept to this machine as every test of the repository is: one that fails, and a suite that passes none, refuse the package. */
async function lessons(archive: string, { what, suites }: Lessons, { program, args, folder, options, passed, failed }: Runner): Promise<number> {
    // Where this names a runner, a suite of node:test writes in that runner's own form, and not the lines that are read here.
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const ended = await Promise.all(suites.map(async (suite) => {
        const asked = promisify(execFile)(program, [...args, suite], { cwd: folder, maxBuffer: 1 << 28, env: childEnvironment({ ...env, NODE_OPTIONS: options }) });
        const { stdout = '', stderr = '', message = '' } = await asked.catch((error: Error & { readonly stdout?: string; readonly stderr?: string }) => error) as { readonly stdout?: string; readonly stderr?: string; readonly message?: string };
        const said = `${stdout}${stderr}`.trim();
        const count = passed(said);
        if (message === '' && count > 0) return { count, wrong: [] };
        const lines = said.split('\n').filter((line) => failed.test(line));
        return { count, wrong: [`${suite}:`, ...(lines.length > 0 ? lines : (said || message || 'no lesson ran').split('\n')).slice(-20)] };
    }));
    const wrong = ended.flatMap((one) => one.wrong);
    if (wrong.length > 0) throw new NotMade(`${basename(archive)}, installed, does not pass ${what}:\n${wrong.join('\n')}`);
    return ended.reduce((sum, { count }) => sum + count, 0);
}

/** The repository's own suites on an npm package where it is installed: how many lessons passed. */
function onInstalled(repo: string, archive: string, installed: string, asked: Lessons): Promise<number> {
    const hook = pathToFileURL(join(import.meta.dirname, 'onInstalled.ts'));
    hook.searchParams.set('installed', installed);
    return lessons(archive, asked, {
        // Each suite by itself, and not by node --test, which counts one that holds nothing as a lesson passed.
        program: process.execPath, args: ['--test-reporter=tap'], folder: repo, options: `--import=${hook.href}`,
        passed: (said) => counted(said, /^# pass (\d+)$/mu), failed: /^\s*not ok /u,
    });
}

/** The common vectors on the TypeScript SDK where it is installed: how many lessons passed. */
export const typescriptVectors = (repo: string, archive: string, installed: string): Promise<number> => onInstalled(repo, archive, installed, TYPESCRIPT_LESSONS);

/** The CLI's lessons that want no server, on the CLI where it is installed: how many passed. */
export const cliLessons = (repo: string, archive: string, installed: string): Promise<number> => onInstalled(repo, archive, installed, CLI_LESSONS);

/** A folder where the repository's Python suites find, at the modules' place beside them, what a wheel installs. */
export function pythonSuitesOn(repo: string, wheel: string, folder: string, python: string): string {
    const installed = installedByUv(wheel, join(folder, PYTHON_PROJECT), python);
    for (const file of [...PYTHON_SUITES, ...READ_BY_PYTHON]) cpSync(join(repo, file), join(folder, file));
    return installed;
}

/** The common vectors on the Python SDK in such a folder, on an interpreter: how many lessons passed, which unittest counts with those it skipped. */
export function pythonVectors(wheel: string, folder: string, python: string): Promise<number> {
    return lessons(wheel, { what: VECTORS, suites: PYTHON_SUITES }, {
        program: python, args: ['-I', '-B', PYTHON_GUARD], folder, options: '',
        passed: (said) => counted(said, /^Ran (\d+) tests? /mu) - counted(said, /^OK \(.*\bskipped=(\d+)/mu), failed: /^(FAIL|ERROR): /u,
    });
}

const told = (archive: string, contents: Contents, installer: string, language: string, count: number, what = VECTORS): string =>
    `  ${basename(archive)}: ${contents.size} files, whose digest is ${digestOf(contents)}; installed by ${installer}, and ${count} ${what === VECTORS ? `lessons of ${what}` : `of ${what}`} passed on it, on ${language}`;

/** The TypeScript SDK's archive proven below a folder: a line that says what it is. */
export async function typescriptProven(repo: string, below: string, { archive, contents }: Made): Promise<string> {
    const program = join(below, 'a-program');
    const installed = installedByNpm(repo, archive, program);
    heldToItsMaking(archive, contentsOf(installed), contents);
    const { name } = product(repo);
    for (const [type, load] of [['module', `import { RELEASE } from '${name}'; console.log(RELEASE);`], ['commonjs', `console.log(require('${name}').RELEASE);`]] as const) {
        heldToTheRelease(archive, output(program, process.execPath, [`--input-type=${type}`, '--eval', load]).trim(), releaseOf(repo));
    }
    return told(archive, contentsOf(installed), `npm ${output(program, 'npm', ['--version']).trim()}`, `Node ${process.versions.node}`, await typescriptVectors(repo, archive, installed));
}

/** The CLI's archive proven below a folder, by the command it installs: a line that says what it is. */
export async function cliProven(repo: string, below: string, { archive, contents }: Made): Promise<string> {
    const { installed, command } = installedAsCommand(archive, join(below, 'a-system'));
    heldToItsMaking(archive, contentsOf(installed), contents);
    // The Node of this process first on the PATH: the command runs the one it finds there.
    const env = { ...process.env, PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH}` };
    heldToTheRelease(archive, (JSON.parse(output(below, command, ['--version'], env)) as { readonly version: string }).version, releaseOf(repo));
    return told(archive, contentsOf(installed), `npm ${output(below, 'npm', ['--version']).trim()}`, `Node ${process.versions.node}`, await cliLessons(repo, archive, installed), CLI_LESSONS.what);
}

/** The Python SDK's wheel proven below a folder, on an interpreter: a line that says what it is. */
export async function pythonProven(repo: string, below: string, made: Made, python: string): Promise<string> {
    const { archive } = made;
    const installed = installedByUv(archive, join(below, 'an-environment'), python);
    heldToItsMaking(archive, wheelIn(installed), ofTheWheel(made));
    heldToTheRelease(archive, basename(archive).split('-')[1] as string, pep440(releaseOf(repo)));
    heldToTheRelease(archive, output(below, python, ['-I', '-B', '-c', `import sys; sys.path.insert(0, sys.argv[1]); import ${PYTHON_ENTRY}; print(${PYTHON_ENTRY}.RELEASE)`, installed]).trim(), releaseOf(repo));
    const folder = join(below, 'python-suites');
    pythonSuitesOn(repo, archive, folder, python);
    return told(archive, wheelIn(installed), `uv ${pinnedUv(repo, 'the Python SDK\'s package is')}`, output(below, python, ['--version']).trim(), await pythonVectors(archive, folder, python));
}

/** The packages of a tree written into a folder, all or none, each proven before; a line of each, and one of the tree. */
export async function writePackages(repo: string, folder: string, python: string): Promise<readonly string[]> {
    newOrEmpty(folder);
    // Read before anything is written: the packages' own folder, where it is in the clone, is no change of what they are of.
    const tree = treeRead(repo);
    const below = realpathSync(mkdtempSync(join(tmpdir(), `${COMMAND}-`)));
    try {
        const [typescript, cli, wheel] = [typescriptPackage(repo, below), cliPackage(repo, below), pythonPackage(repo, below, python)];
        const said = [await typescriptProven(repo, below, typescript), await cliProven(repo, below, cli), await pythonProven(repo, below, wheel, python)];
        allOrNone(folder, [typescript, cli, wheel].map(({ archive }) => [basename(archive), readFileSync(archive)]));
        return [...said, `${COMMAND}: ${said.length} packages of ${tree}`];
    } finally {
        rmSync(below, { recursive: true, force: true });
    }
}

if (invokedAsScript(import.meta.filename)) {
    const [folder, python] = process.argv.slice(2);
    try {
        process.stdout.write(`${(await writePackages(REPO, resolve(folder as string), python as string)).join('\n')}\n`);
    } catch (error) {
        if (!(error instanceof NotMade || error instanceof NotComparable)) throw error;
        process.stdout.write(`${COMMAND}: ${error.message}\n`);
        process.exitCode = 1;
    }
}
