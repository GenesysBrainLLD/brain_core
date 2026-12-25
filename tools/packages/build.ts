// The packages a program installs with no clone: @genesysbrain/sdk and @genesysbrain/cli for npm, genesysbrain for Python. Each is made
// from this checkout alone, into a folder outside it, and nothing is published here. The two for npm are the compiler's JavaScript of an
// entry and of what it imports, since Node strips no types under node_modules; the wheel is the three Python packages as they stand.
// WHAT A PACKAGE HOLDS IS READ OFF ITS ENTRY'S IMPORTS, never listed by hand, and what it depends on off the bare specifiers left in what
// was compiled, each at the version package.json pins: a new import is in the package, or refused here. Beside each stands its bill of
// materials (sbom.ts). tools/packages/check.ts installs them.

import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { join, resolve, sep } from 'node:path';
import ts from 'typescript';
import { CLI_VERSION } from '../../apps/cli/src/main.ts';
import { pep440 } from '../clients/generate.ts';
import { invokedAsScript } from '../script.ts';
import { writeSbom } from './sbom.ts';

export const REPO = resolve(import.meta.dirname, '..', '..');
const PYTHON = join(REPO, 'packages', 'anchor', 'python');
export const PYTHON_MODULES = ['genesysbrain', 'genesysbrain_client', 'genesysbrain_anchor'] as const;
/** The version as the wheel has it, in the form PEP 440 gives it. */
export const WHEEL_VERSION = pep440(CLI_VERSION);
/** The files each package gives whoever gets it, as LICENSE.md asks. */
export const NOTICES = ['LICENSE.md', 'NOTICE'] as const;

type NpmPackage = { readonly name: string; readonly entry: string; readonly description: string; readonly readme: string; readonly bin?: string };
export const NPM_PACKAGES: readonly NpmPackage[] = [
    { name: '@genesysbrain/sdk', entry: 'packages/sdk/src/index.ts', description: 'The TypeScript SDK of GenesysBrain', readme: 'packages/sdk/README.md' },
    { name: '@genesysbrain/cli', entry: 'apps/cli/src/gb.ts', description: 'gb, the command line of GenesysBrain', readme: 'apps/cli/README.md', bin: 'gb' },
];

/** A package built: its file, and its bill of materials beside it. */
type Made = { readonly file: string; readonly sbom: string };

const pinned = (JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { readonly dependencies: Readonly<Record<string, string>> }).dependencies;

/** The files under a folder, by their paths in it, in order. */
export const filesUnder = (dir: string): readonly string[] =>
    readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1).split(sep).join('/')).sort();

/** The JavaScript of an entry and of what it imports, in `out`, by their places in the repository; its declarations too, for a program that imports it. */
function compile(entry: string, out: string, declaration: boolean): void {
    const base = ts.getParsedCommandLineOfConfigFile(join(REPO, 'tsconfig.json'), {
        noEmit: false, allowJs: false, checkJs: false, rewriteRelativeImportExtensions: true, declaration, outDir: out, rootDir: REPO, typeRoots: [join(REPO, 'node_modules', '@types')],
    }, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (told) => { throw new Error(ts.flattenDiagnosticMessageText(told.messageText, '\n')); } })!;
    const program = ts.createProgram([join(REPO, entry)], base.options);
    const told = [...ts.getPreEmitDiagnostics(program), ...program.emit().diagnostics];
    if (told.length > 0) throw new Error(ts.formatDiagnostics(told, { getCanonicalFileName: (name) => name, getCurrentDirectory: () => REPO, getNewLine: () => '\n' }));
}

/** What the compiled files import by a bare specifier and Node has not, each at its version in package.json; refused where package.json has none. */
function dependenciesOf(dist: string): Record<string, string> {
    const found = new Set<string>();
    for (const file of filesUnder(dist)) {
        for (const { fileName } of ts.preProcessFile(readFileSync(join(dist, file), 'utf8')).importedFiles) {
            if (!fileName.startsWith('.') && !fileName.startsWith('node:') && !builtinModules.includes(fileName)) found.add(fileName.split('/').slice(0, fileName.startsWith('@') ? 2 : 1).join('/'));
        }
    }
    return Object.fromEntries([...found].sort().map((name) => {
        if (pinned[name] === undefined) throw new Error(`${name} is imported by a package and is no dependency of package.json`);
        return [name, pinned[name]];
    }));
}

function buildNpm({ name, entry, description, readme, bin }: NpmPackage, out: string): Made {
    const stage = join(out, 'stage', name);
    compile(entry, join(stage, 'dist'), bin === undefined);
    const compiled = `./dist/${entry.replace(/\.ts$/u, '')}`;
    const dependencies = dependenciesOf(join(stage, 'dist'));
    writeFileSync(join(stage, 'package.json'), `${JSON.stringify({
        name, version: CLI_VERSION, description, license: 'SEE LICENSE IN LICENSE.md', homepage: 'https://genesysbrain.com',
        repository: { type: 'git', url: 'git+https://github.com/GenesysBrainLLD/brain_core.git' }, type: 'module', engines: { node: '>=24' },
        ...(bin === undefined ? { exports: { '.': { types: `${compiled}.d.ts`, default: `${compiled}.js` } } } : { bin: { [bin]: `bin/${bin}.js` } }),
        files: ['dist', ...(bin === undefined ? [] : ['bin']), ...NOTICES], ...(Object.keys(dependencies).length === 0 ? {} : { dependencies }),
    }, null, 2)}\n`);
    for (const notice of NOTICES) cpSync(join(REPO, notice), join(stage, notice));
    cpSync(join(REPO, readme), join(stage, 'README.md'));
    if (bin !== undefined) {
        mkdirSync(join(stage, 'bin'));
        writeFileSync(join(stage, 'bin', `${bin}.js`), `#!/usr/bin/env node\nimport '../${compiled.slice(2)}.js';\n`);
        chmodSync(join(stage, 'bin', `${bin}.js`), 0o755);
    }
    const [packed] = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', out], { cwd: stage, encoding: 'utf8' })) as readonly { readonly filename: string }[];
    const file = join(out, packed!.filename);
    return { file, sbom: writeSbom({ ecosystem: 'npm', name, version: CLI_VERSION, description, program: bin !== undefined, dependencies: Object.keys(dependencies), file }, file.replace(/\.tgz$/u, '.cdx.json')) };
}

/** The dependency the Python packages are locked with, as the lowest version a program may hold: the lock itself is this repository's own. */
const pythonDependency = (): string => /"cryptography==([0-9.]+)"/u.exec(readFileSync(join(PYTHON, 'pyproject.toml'), 'utf8'))![1]!;

function buildPython(out: string): Made {
    const description = 'The Python SDK of GenesysBrain';
    const stage = join(out, 'stage', 'python');
    for (const module of PYTHON_MODULES) cpSync(join(PYTHON, module), join(stage, 'src', module), { recursive: true, filter: (path) => !path.endsWith('__pycache__') });
    for (const notice of NOTICES) cpSync(join(REPO, notice), join(stage, notice));
    cpSync(join(PYTHON, 'README.md'), join(stage, 'README.md'));
    writeFileSync(join(stage, 'pyproject.toml'), `[project]
name = "genesysbrain"
version = "${WHEEL_VERSION}"
description = "${description}"
readme = "README.md"
license = "LicenseRef-brain-core-1.0"
license-files = [${NOTICES.map((notice) => `"${notice}"`).join(', ')}]
requires-python = ">=3.11"
dependencies = ["cryptography>=${pythonDependency()}"]

[project.urls]
Homepage = "https://genesysbrain.com"
Repository = "https://github.com/GenesysBrainLLD/brain_core"

[build-system]
requires = ["uv_build>=0.13.5,<0.14"]
build-backend = "uv_build"

[tool.uv.build-backend]
module-name = [${PYTHON_MODULES.map((module) => `"${module}"`).join(', ')}]
`);
    // uv holds its own backend, so that a build of this range of versions fetches none.
    execFileSync('uv', ['build', '--wheel', '--offline', '--no-config', '--out-dir', out, stage], { stdio: ['ignore', 'ignore', 'inherit'] });
    const file = join(out, `genesysbrain-${WHEEL_VERSION}-py3-none-any.whl`);
    return { file, sbom: writeSbom({ ecosystem: 'pypi', name: 'genesysbrain', version: WHEEL_VERSION, description, program: false, dependencies: ['cryptography'], file }, join(out, `genesysbrain-${WHEEL_VERSION}.cdx.json`)) };
}

export type Built = { readonly npm: Readonly<Record<string, Made>>; readonly wheel: Made };

/** The three packages, made in `out`, a folder that is empty or not there. */
export function buildPackages(out: string): Built {
    mkdirSync(out, { recursive: true });
    if (readdirSync(out).length > 0) throw new Error(`${out} is not empty: the packages go to a folder of their own`);
    return { npm: Object.fromEntries(NPM_PACKAGES.map((npm) => [npm.name, buildNpm(npm, out)])), wheel: buildPython(out) };
}

if (invokedAsScript(import.meta.filename)) {
    const [out, ...extra] = process.argv.slice(2);
    if (out === undefined || extra.length > 0) {
        console.error('usage: ./tools/build-packages <an empty folder>');
        process.exit(2);
    }
    const { npm, wheel } = buildPackages(resolve(out));
    for (const { file, sbom } of [...Object.values(npm), wheel]) console.log(`${file}\n${sbom}`);
}
