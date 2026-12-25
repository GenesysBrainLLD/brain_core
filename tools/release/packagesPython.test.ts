// The packages' command run whole, as whoever makes a release runs it; the guide's commands on both packages, as a program's owner types
// them; and the Python SDK's: what its wheel holds and asks for, what stops it, and the SDK's suites on it, on each Python it says it runs
// on. It runs where GENESYSBRAIN_PYTHON names the anchor's environment and uv is on the PATH, and is skipped, with that reason, where it
// does not: the workflow's python-sdk job (GENESYSBRAIN_CI_SHARD=python).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { pep440 } from '../clients/generate.ts';
import { PYTHON, PYTHONS, PYTHONS_MISSING, PYTHON_MISSING } from '../clients/testing/python.ts';
import { treeRead } from '../compare/release.ts';
import { NotMade, output } from './made.ts';
import {
    contentsOf, digestOf, installedAsCommand, installedByNpm, installedByUv, pythonContents, pythonPackage, pythonProven, pythonSuitesOn, pythonVectors, typescriptPackage, wheelIn, writePackages,
} from './packages.ts';
import { pythonsNamed } from './testing/pythons.ts';

const REPO = join(import.meta.dirname, '..', '..');
const PROJECT = 'packages/anchor/python';
const { version: RELEASE } = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { readonly version: string };
const GUIDE = readFileSync(join(REPO, 'docs', 'guide', 'sdks.md'), 'utf8');
const CLI_GUIDE = readFileSync(join(REPO, 'docs', 'guide', 'cli.md'), 'utf8');
const skip = PYTHON === '' ? PYTHON_MISSING : false;

const folderOf = (t: TestContext): string => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'packages-python-')));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    return folder;
};
const refused = (words: RegExp) => (error: unknown): boolean => error instanceof NotMade && words.test(error.message);

test('the packages\' command leaves in its folder the packages of the release the tree is, each run by its language\'s installer, and prints the digest of what each holds; the guide\'s commands take them by those names, each command held whole', { skip }, (t) => {
    const folder = join(folderOf(t), 'packages');
    const tree = treeRead(REPO);
    const command = (given: readonly string[], env = process.env) => spawnSync(join(REPO, 'tools', 'release-packages'), given, { encoding: 'utf8', env });
    const run = command([folder]);
    for (const line of run.stdout.trimEnd().split('\n')) t.diagnostic(line);
    assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
    const [archive, cli, wheel] = [`genesysbrain-${RELEASE}-typescript-sdk.tgz`, `genesysbrain-${RELEASE}-cli.tgz`, `genesysbrain-${pep440(RELEASE)}-py3-none-any.whl`];
    assert.deepEqual(readdirSync(folder).sort(), [archive, cli, wheel].sort());
    const [forNode, forPython] = [archive.replace(RELEASE, '$RELEASE'), wheel.replace(pep440(RELEASE), '$RELEASE')];
    const address = (file: string): string => `"https://github.com/GenesysBrainLLD/brain_core/releases/download/v$RELEASE/${file}"`;
    assert.deepEqual(GUIDE.split('\n').map((text) => text.trim()).filter((text) => text.includes('$RELEASE-')), [
        `npm install ${address(forNode)}`, `pip install ${address(forPython)}`,
        `curl -fLO ${address(forNode)}`, `pip download --dest sdk ${address(forPython)}`,
        `npm install --offline "./${forNode}"`, `pip install --no-index --find-links sdk "sdk/${forPython}"`,
        `gh release verify-asset "v$RELEASE" "${forNode}" --repo GenesysBrainLLD/brain_core`,
        `gh attestation verify "${forNode}" --repo GenesysBrainLLD/brain_core`,
        `.venv/bin/pip install ${address(forPython)}`,
    ], 'each command of the guide that takes a package, whole');
    assert.deepEqual(CLI_GUIDE.split('\n').map((text) => text.trim()).filter((text) => text.includes('$RELEASE-')), [`npm install --global ${address(cli.replace(RELEASE, '$RELEASE'))}`], 'and the one of the CLI\'s');
    const line = (file: string, contents: string, by: string): RegExp => new RegExp(`^  ${file.replaceAll('.', '\\.')}: \\d+ files, whose digest is ${contents}; installed by ${by}$`, 'u');
    const [typescript, gb, python, last] = run.stdout.trimEnd().split('\n') as [string, string, string, string];
    assert.match(typescript, line(archive, digestOf(contentsOf(installedByNpm(REPO, join(folder, archive), join(folder, '..', 'program')))), 'npm \\S+, and [1-9]\\d{2,} lessons of the common vectors passed on it, on Node 2\\d\\.\\S+'));
    assert.match(gb, line(cli, digestOf(contentsOf(installedAsCommand(join(folder, cli), join(folder, '..', 'system')).installed)), 'npm \\S+, and [1-9]\\d of the CLI\'s own lessons passed on it, on Node 2\\d\\.\\S+'));
    assert.match(python, line(wheel, digestOf(wheelIn(installedByUv(join(folder, wheel), join(folder, '..', 'environment'), PYTHON))), 'uv \\S+, and [1-9]\\d{3,} lessons of the common vectors passed on it, on Python 3\\.\\d+\\.\\S+'));
    assert.equal(last, `release-packages: 3 packages of ${tree}`);
    const unnamed = Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== PYTHON));
    for (const [stopped, words] of [[command([]), /^usage: tools\/release-packages <folder>\n$/u], [command([folder], unnamed), /^release-packages: \S+ names no interpreter: /u]] as const) {
        assert.deepEqual([stopped.status, stopped.stdout, words.test(stopped.stderr)], [2, '', true], stopped.stderr);
    }
});

test('the wheel holds the modules of the SDK and no lesson, the licence and the notices; it runs on each Python from 3.11 on with no upper bound, beside a range of cryptography that has none either', { skip }, (t) => {
    const below = folderOf(t);
    const { archive } = pythonPackage(REPO, below, PYTHON);
    const contents = wheelIn(installedByUv(archive, join(below, 'environment'), PYTHON));
    const dist = `genesysbrain-${pep440(RELEASE)}.dist-info`;
    const modules = ['genesysbrain', 'genesysbrain_anchor', 'genesysbrain_client'].flatMap((name) => readdirSync(join(REPO, PROJECT, name)).filter((file) => file.endsWith('.py')).map((file) => `${name}/${file}`));
    assert.deepEqual([...contents.keys()].sort(), [...modules, ...['METADATA', 'WHEEL', 'licenses/LICENSE.md', 'licenses/NOTICE'].map((file) => `${dist}/${file}`)].sort());
    for (const file of modules) assert.ok(contents.get(file)?.equals(readFileSync(join(REPO, PROJECT, file))), file);
    const [head = '', readme = ''] = String(contents.get(`${dist}/METADATA`)).split('\n\n# genesysbrain\n');
    const fields = (name: string): readonly string[] => head.split('\n').filter((line) => line.startsWith(`${name}: `)).map((line) => line.slice(name.length + 2));
    assert.deepEqual(['Name', 'Version', 'License-Expression', 'License-File', 'Requires-Python', 'Requires-Dist'].map(fields),
        [['genesysbrain'], [pep440(RELEASE)], ['LicenseRef-brain-core-1.0'], ['LICENSE.md', 'NOTICE'], ['>=3.11'], ['cryptography>=45.0.1']]);
    assert.match(readme, new RegExp(`^\\nThe Python SDK of GenesysBrain, release ${RELEASE.replaceAll('.', '\\.')}: `, 'u'));
});

/** A tree of its own that holds both SDKs and a CLI, the Python one of these files, whose licence names these folders. */
function tree(t: TestContext, files: Readonly<Record<string, string>>, {
    name = 'a-product', version = '1.2.3', dependencies = ['cryptography>=45', 'Typing-Extensions>=4'], licence = `\`${PROJECT}/\`, \`packages/sdk/\` and \`apps/cli/\``,
} = {}): string {
    const repo = folderOf(t);
    const TREE = {
        'package.json': JSON.stringify({ name, version, type: 'module' }), 'LICENSE.md': `# A\n\n## Client Software\n\nIt is ${licence}, as published.\n`, NOTICE: 'None.\n',
        'tsconfig.json': JSON.stringify({ compilerOptions: { target: 'es2024', module: 'nodenext', strict: true, noEmit: true, types: [] } }), 'packages/sdk/src/package.ts': `export const RELEASE = '${version}';\n`,
        'apps/cli/src/gb.ts': `(globalThis as unknown as { console: { log(text: string): void } }).console.log('{"version":"${version}"}');\n`,
        [`${PROJECT}/pyproject.toml`]: `[project]\nname = "${name}"\nversion = "${version}"\ndescription = "An SDK"\nrequires-python = ">=3.11"\nreadme = "README.md"\nlicense-files = ["LICENSE.md", "NOTICE"]\ndependencies = ${JSON.stringify(dependencies)}\n`,
    };
    for (const [path, text] of [...Object.entries(TREE), ...Object.entries(files).map(([file, text]) => [`${PROJECT}/${file}`, text] as const)]) {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), text);
    }
    cpSync(join(REPO, '.github', 'workflows', 'ci.yml'), join(repo, '.github', 'workflows', 'ci.yml'));
    return repo;
}

test('the wheel holds each module that the import statements name, from the entry on, whatever their form; none is made that wants a package the project does not depend on, or of modules the licence lets nobody take', { skip }, (t) => {
    const modules = (repo: string): readonly string[] => [...pythonContents(repo, PYTHON).keys()].filter((path) => path.endsWith('.py'));
    const reached = tree(t, {
        'genesysbrain/__init__.py': 'import json\nfrom . import one\nfrom .two import value\nimport cryptography.hazmat, typing_extensions\n',
        'genesysbrain/one.py': 'def later():\n    from beside.deep import below\n    return below\n', 'genesysbrain/two.py': 'value = 1\n', 'genesysbrain/unused.py': '', 'genesysbrain/one_test.py': '',
        'beside/__init__.py': 'from .up import x\n', 'beside/up.py': 'x = 1\n', 'beside/deep/__init__.py': '', 'beside/deep/below.py': 'from ..level import y\n', 'beside/level.py': 'y = 1\n', 'other/__init__.py': '',
    });
    assert.deepEqual(modules(reached), ['beside/__init__.py', 'beside/deep/__init__.py', 'beside/deep/below.py', 'beside/level.py', 'beside/up.py', 'genesysbrain/__init__.py', 'genesysbrain/one.py', 'genesysbrain/two.py']);
    const lacks = tree(t, { 'genesysbrain/__init__.py': 'def later():\n    import requests.adapters\n' });
    assert.throws(() => modules(lacks), refused(/^packages\/anchor\/python\/genesysbrain\/__init__\.py imports requests: a package that the SDK's own does not bring$/u));
    const closed = tree(t, { 'genesysbrain/__init__.py': '' }, { licence: '`packages/sdk/`' });
    assert.throws(() => modules(closed), refused(/^packages\/anchor\/python\/genesysbrain reaches packages\/anchor\/python\/genesysbrain\/__init__\.py, in no folder that LICENSE\.md names as the client software \(packages\/sdk\)$/u));
});

test('a wheel is refused where, installed, it is not what it was made of, says another release than package.json\'s, in its name or in its module, or does not pass the common vectors', { skip }, async (t) => {
    const made = (files: Readonly<Record<string, string>>) => {
        const [repo, below] = [tree(t, files), folderOf(t)];
        return { repo, below, wheel: pythonPackage(repo, below, PYTHON) };
    };
    const one = made({ 'genesysbrain/__init__.py': 'RELEASE = "1.2.3"\n' });
    const contents = new Map([...one.wheel.contents].flatMap(([path, held]) => (path === 'NOTICE' ? [] : [[path === 'genesysbrain/__init__.py' ? 'genesysbrain/more.py' : path, held] as const])));
    await assert.rejects(pythonProven(one.repo, one.below, { ...one.wheel, contents }, PYTHON),
        refused(/^a_product-1\.2\.3-py3-none-any\.whl, installed, is not what it was made of: genesysbrain\/more\.py is not there; a_product-1\.2\.3\.dist-info\/licenses\/NOTICE is one more; genesysbrain\/__init__\.py is one more$/u));
    const older = made({ 'genesysbrain/__init__.py': 'RELEASE = "1.2.2"\n' });
    await assert.rejects(pythonProven(older.repo, older.below, older.wheel, PYTHON), refused(/^a_product-1\.2\.3-py3-none-any\.whl says that its release is 1\.2\.2, and package\.json's is 1\.2\.3: /u));
    const named = made({ 'genesysbrain/__init__.py': 'RELEASE = "1.2.4"\n' });
    writeFileSync(join(named.repo, 'package.json'), JSON.stringify({ name: 'a-product', version: '1.2.4' }));
    await assert.rejects(pythonProven(named.repo, named.below, named.wheel, PYTHON), refused(/^a_product-1\.2\.3-py3-none-any\.whl says that its release is 1\.2\.3, and package\.json's is 1\.2\.4: /u));
    // The suites run on what the wheel put there, and not on the tree: a line of it changed is seen. The longest is one lesson here.
    const PASSES = 'import unittest\n\n\nclass Passes(unittest.TestCase):\n    def test_one(self):\n        pass\n\n\nunittest.main()\n';
    const below = folderOf(t);
    const { archive } = pythonPackage(REPO, below, PYTHON);
    const suites = join(below, 'suites');
    const proofs = join(pythonSuitesOn(REPO, archive, suites, PYTHON), 'genesysbrain_client', 'proofs.py');
    writeFileSync(join(suites, PROJECT, 'sdk_test.py'), PASSES);
    const text = readFileSync(proofs, 'utf8');
    assert.ok(text.includes('hh'), 'the control: what the proofs name');
    writeFileSync(proofs, text.replaceAll('"hh"', '"hx"'));
    await assert.rejects(pythonVectors(archive, suites, PYTHON), refused(/^genesysbrain-\S+-py3-none-any\.whl, installed, does not pass the common vectors:\npackages\/anchor\/python\/client_vectors_test\.py:\n(FAIL|ERROR): /u));
    // A suite that ends well and ran nothing, or skipped all it holds, holds the package to nothing.
    writeFileSync(proofs, text);
    for (const [suite, said] of [['', 'no lesson ran'], [PASSES.replace('    def', '    @unittest.skip("TEST")\n    def'), '[^]*\\nOK \\(skipped=1\\)']] as const) {
        writeFileSync(join(suites, PROJECT, 'vectors_test.py'), suite);
        await assert.rejects(pythonVectors(archive, suites, PYTHON), refused(new RegExp(`^genesysbrain-\\S+-py3-none-any\\.whl, installed, does not pass the common vectors:\\npackages/anchor/python/vectors_test\\.py:\\n${said}$`, 'u')));
    }
});

test('no package is left before all are proven: where one or another fails what it is held to, the folder is not made', { skip }, async (t) => {
    const SUITES = ['packages/anchor/src/vectors.test.ts', 'packages/client/src/vectors.test.ts', 'tools/clients/sdkVectors.test.ts',
        ...['cliFlags', 'cliNumbers', 'credentialFiles', 'localCommands', 'mcpEras', 'mcpStart'].map((suite) => `tools/clients/${suite}.test.ts`)];
    for (const [typescript, python, words] of [['1.2.2', '1.2.3', /^a-product-1\.2\.3-typescript-sdk\.tgz says that its release is 1\.2\.2, /u], ['1.2.3', '1.2.2', /^a_product-1\.2\.3-py3-none-any\.whl says that its release is 1\.2\.2, /u]] as const) {
        const repo = tree(t, { 'genesysbrain/__init__.py': `RELEASE = "${python}"\n` });
        writeFileSync(join(repo, 'packages', 'sdk', 'src', 'package.ts'), `export const RELEASE = '${typescript}';\n`);
        for (const suite of SUITES) {
            mkdirSync(dirname(join(repo, suite)), { recursive: true });
            writeFileSync(join(repo, suite), "import { test } from 'node:test';\ntest('one', () => {});\n");
        }
        for (const args of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=a', '-c', 'user.email=a@example.test', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'one']]) output(repo, 'git', args);
        const folder = join(folderOf(t), 'packages');
        await assert.rejects(writePackages(repo, folder, PYTHON), refused(words));
        assert.equal(existsSync(folder), false);
    }
});

/** The one command of the guide that begins so, as it is written there. */
function guideCommand(begins: string): string {
    const found = GUIDE.split('\n').map((line) => line.trim()).filter((line) => line.startsWith(begins));
    assert.equal(found.length, 1, `the guide's command that begins with ${begins}`);
    return found[0] as string;
}

test('with no internet, in the environment that the guide\'s own lines make for a Python program, its commands install each package from the file carried there, and the later release\'s in the place of the one that is there; what pip freeze says of it names the file and its digest', { skip }, (t) => {
    const program = folderOf(t);
    // Without one npm goes up, and installs in the first folder above that has one, or a node_modules.
    writeFileSync(join(program, 'package.json'), '{}\n');
    for (const folder of ['sdk', 'uv']) mkdirSync(join(program, folder));
    symlinkSync(output(program, 'sh', ['-c', 'command -v uv']).trim(), join(program, 'uv', 'uv'));
    const env = { ...process.env, GB: program, UV_OFFLINE: '1', PIP_NO_INDEX: '1', PATH: [join(program, '.venv', 'bin'), dirname(PYTHON), process.env.PATH].join(delimiter) };
    const typed = (command: string, RELEASE = ''): string => output(program, 'sh', ['-c', command], { ...env, RELEASE }).trim();
    typed(guideCommand('"$GB/uv/uv" run '));
    assert.ok(existsSync(join(program, '.venv', 'bin', 'pip')), 'a pip of the environment\'s own');
    for (const [version, install] of [['1.2.3', guideCommand('.venv/bin/pip install ').replace(/https:.*\//u, 'sdk/')], ['1.2.4', guideCommand('pip install --no-index --find-links sdk ')]] as const) {
        const [repo, below] = [tree(t, { 'genesysbrain/__init__.py': `RELEASE = "${version}"\n` }, { name: 'genesysbrain', version, dependencies: [] }), folderOf(t)];
        const [{ archive }, { archive: wheel }] = [typescriptPackage(repo, below), pythonPackage(repo, below, PYTHON)];
        cpSync(archive, join(program, basename(archive)));
        cpSync(wheel, join(program, 'sdk', basename(wheel)));
        // Offline by its own word: npm asks its registry about the types of Node that a program has, and waits for it a minute.
        for (const command of [guideCommand('npm install --offline "./'), install]) typed(command, version);
        assert.deepEqual(['node -p \'require("genesysbrain").RELEASE', "python -c 'import genesysbrain; print("].map((begins) => typed(guideCommand(begins))), [version, version]);
        assert.equal(typed('pip freeze'), `genesysbrain @ ${pathToFileURL(join(program, 'sdk', basename(wheel))).href}#sha256=${createHash('sha256').update(readFileSync(wheel)).digest('hex')}`);
    }
});

test('whoever has either package alone reads in it, by the guide\'s command, what an operation takes and answers, the same in both: each schema named there is there too, and what a call returns where its answer comes encrypted', { skip }, (t) => {
    const below = folderOf(t);
    const program = join(below, 'program');
    installedByNpm(REPO, typescriptPackage(REPO, below).archive, program);
    const environment = installedByUv(pythonPackage(REPO, below, PYTHON).archive, join(below, 'environment'), PYTHON);
    const env = { ...process.env, PATH: `${dirname(PYTHON)}${delimiter}${process.env.PATH}`, PYTHONPATH: environment, PYTHONDONTWRITEBYTECODE: '1' };
    const [typescript, python] = ["node -p 'JSON.stringify(", "python -c 'import genesysbrain, json; "].map((begins) => JSON.parse(output(program, 'sh', ['-c', guideCommand(begins)], env)) as unknown);
    assert.deepEqual(python, typescript);
    type Table = Readonly<Record<string, { readonly responses: readonly { readonly reply?: { readonly plaintext: { readonly $ref: string } } }[] }>>;
    const { OPERATIONS, SCHEMAS } = createRequire(join(program, 'program.js'))('genesysbrain') as { readonly OPERATIONS: Table; readonly SCHEMAS: Readonly<Record<string, unknown>> };
    assert.deepEqual(typescript, JSON.parse(JSON.stringify(OPERATIONS.search)));
    const named = [...JSON.stringify([OPERATIONS, SCHEMAS]).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/gu)].map(([, name]) => name as string);
    assert.ok(named.length > 100, 'the control: the schemas that the table names');
    assert.deepEqual(named.filter((name) => !(name in SCHEMAS)), []);
    assert.ok(GUIDE.replaceAll('\n', ' ').includes('what the call returns is `reply.plaintext` beside it, `SearchResult` for a search'), 'the words of the guide');
    assert.equal(OPERATIONS.search?.responses[0]?.reply?.plaintext.$ref, '#/components/schemas/SearchResult');
});

test('the Python SDK\'s suites pass on the wheel on each Python its project says it runs on, as many lessons on each', { skip: PYTHONS === '' ? PYTHONS_MISSING : skip }, async (t) => {
    const versions = pythonsNamed();
    assert.deepEqual([versions[0], readdirSync(PYTHONS).sort()], ['3.11', [...versions].sort()], 'an environment for each version, and for no other');
    const below = folderOf(t);
    const { archive } = pythonPackage(REPO, below, PYTHON);
    const suites = join(below, 'suites');
    pythonSuitesOn(REPO, archive, suites, PYTHON);
    const results = await Promise.allSettled(versions.map(async (version) => {
        const python = join(PYTHONS, version, 'bin', 'python');
        const told = output(below, python, ['--version']).trim();
        assert.ok(told.startsWith(`Python ${version}.`), `${python}: ${told}`);
        return [told, await pythonVectors(archive, suites, python)] as const;
    }));
    const failed: string[] = [];
    const counts = new Set<number>();
    for (const [index, result] of results.entries()) {
        if (result.status === 'rejected') {
            failed.push(`Python ${versions[index]}: ${String(result.reason)}`);
        } else {
            const [told, count] = result.value;
            counts.add(count);
            t.diagnostic(`${told}: ${count} lessons`);
        }
    }
    if (failed.length > 0) assert.fail(failed.join('\n'));
    assert.equal(counts.size, 1);
});
