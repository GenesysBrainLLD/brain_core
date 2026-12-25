// GATE 18: the packages install and run with no clone. Built again from this tree (build.ts), each is installed in an empty folder, off
// the machine's network -- what they depend on from this checkout's own installed copies -- and used there as a program uses it: `gb` says its
// version and its help; each SDK calls an operation of a core on the loopback; a program's types read the SDK's declarations. What each
// holds is its compiled entry's, its notices and its description, no more; what its bill of materials says it brings in is what stands
// installed beside it. Python runs on the interpreter GENESYSBRAIN_PYTHON names.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { CLI_VERSION } from '../../apps/cli/src/main.ts';
import { PYTHON } from '../clients/testing/python.ts';
import { purl } from './sbom.ts';
import { NOTICES, NPM_PACKAGES, PYTHON_MODULES, REPO, WHEEL_VERSION, buildPackages, filesUnder } from './build.ts';

const run = promisify(execFile);
const python = PYTHON;
if (python === '') {
    console.error("check-packages: GENESYSBRAIN_PYTHON names no interpreter: the anchor's environment (docs/architecture/building-and-checking.md)");
    process.exit(2);
}

const SERVICE = 'https://accounts.example.test';
const PROGRAM = `import { GenesysBrain, type AccountTypes } from '@genesysbrain/sdk';
export const named = (project: AccountTypes.Project): string => project.name;
console.log(await new GenesysBrain({ endpoint: 'https://api.example.test', connect: process.argv[2]! }).account.address());
`;
const PYTHON_PROGRAM = `import sys, genesysbrain
assert genesysbrain.__file__.startswith(sys.argv[2]), genesysbrain.__file__
print(genesysbrain.GenesysBrain("https://api.example.test", connect=sys.argv[1]).account.address())
`;

/** What a bill of materials says its package brings in; refused where it names another file than the one beside it, or a part nothing leads to. */
function broughtIn({ file, sbom }: { readonly file: string; readonly sbom: string }): readonly string[] {
    const bom = JSON.parse(readFileSync(sbom, 'utf8')) as {
        readonly metadata: { readonly component: { readonly 'bom-ref': string; readonly hashes: readonly { readonly content: string }[] } };
        readonly components: readonly { readonly 'bom-ref': string }[]; readonly dependencies: readonly { readonly ref: string; readonly dependsOn: readonly string[] }[];
    };
    const { component } = bom.metadata;
    assert.equal(component.hashes[0]?.content, createHash('sha256').update(readFileSync(file)).digest('hex'), `${sbom} is of the file beside it`);
    const reached = new Set([component['bom-ref']]);
    // A set grows while it is walked: what a part brings in is walked after it.
    for (const ref of reached) bom.dependencies.find((one) => one.ref === ref)!.dependsOn.forEach((next) => reached.add(next));
    const parts = bom.components.map((part) => part['bom-ref']);
    assert.deepEqual([component['bom-ref'], ...parts].sort(), [...reached].sort(), `every part of ${sbom} is one its package leads to`);
    return parts;
}

const root = realpathSync(mkdtempSync(join(tmpdir(), 'gb-packages-')));
/** A core that answers its description, with the account service's address in it: a call with no credential, whole. */
const core = createServer((_, answer) => { answer.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ 'x-gb-accounts': { url: SERVICE } })); });
try {
    const out = join(root, 'out');
    const { npm, wheel } = buildPackages(out);
    const held = join(root, 'held');
    mkdirSync(held);
    const wanted = new Set<string>();
    for (const { name } of NPM_PACKAGES) {
        const { dependencies = {} } = JSON.parse(readFileSync(join(out, 'stage', name, 'package.json'), 'utf8')) as { readonly dependencies?: Readonly<Record<string, string>> };
        Object.keys(dependencies).forEach((dependency) => wanted.add(dependency));
    }
    // A set grows while it is walked: what a dependency depends on is packed after it.
    for (const name of wanted) {
        const at = join(REPO, 'node_modules', name);
        Object.keys((JSON.parse(readFileSync(join(at, 'package.json'), 'utf8')) as { readonly dependencies?: object }).dependencies ?? {}).forEach((more) => wanted.add(more));
        execFileSync('npm', ['pack', '--silent', '--ignore-scripts', at], { cwd: held, stdio: ['ignore', 'ignore', 'inherit'] });
    }

    const empty = join(root, 'empty');
    mkdirSync(empty);
    writeFileSync(join(empty, 'package.json'), '{"private":true,"type":"module"}\n');
    execFileSync('npm', ['install', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', ...Object.values(npm).map(({ file }) => file), ...filesUnder(held).map((file) => join(held, file))], { cwd: empty, stdio: ['ignore', 'ignore', 'inherit'] });
    for (const { name, bin } of NPM_PACKAGES) {
        const files = filesUnder(join(empty, 'node_modules', name));
        const kinds = bin === undefined ? /^dist\/.+\.(?:js|d\.ts)$/u : /^dist\/.+\.js$/u;
        assert.deepEqual(files.filter((file) => !kinds.test(file)), [...NOTICES, 'README.md', ...(bin === undefined ? [] : [`bin/${bin}.js`]), 'package.json'].sort(), `what ${name} holds beside its compiled entry`);
        assert.deepEqual(files.filter((file) => /test|fixture/iu.test(file)), [], `${name} holds no test`);
    }
    const installed = (JSON.parse(execFileSync('npm', ['query', '*', '--offline'], { cwd: empty, encoding: 'utf8', maxBuffer: 1 << 26 })) as readonly { readonly name?: string; readonly version?: string; readonly location: string }[])
        .filter(({ name, location }) => location !== '' && !NPM_PACKAGES.some((npmPackage) => npmPackage.name === name)).map(({ name, version }) => purl('npm', name!, version!));
    assert.deepEqual([...new Set(Object.values(npm).flatMap(broughtIn))].sort(), installed.sort(), 'the bills of materials name what npm installed');
    const gb = (...argv: readonly string[]): unknown => JSON.parse(execFileSync(process.execPath, [join(empty, 'node_modules', '@genesysbrain', 'cli', 'bin', 'gb.js'), ...argv], { cwd: empty, encoding: 'utf8', maxBuffer: 1 << 26 }));
    assert.deepEqual(gb('--version'), { name: 'gb', version: CLI_VERSION });
    assert.ok((gb('--help') as { readonly commands: readonly unknown[] }).commands.length > 0, 'gb --help lists its commands');

    await new Promise<void>((listening) => { core.listen(0, '127.0.0.1', listening); });
    const loopback = `http://127.0.0.1:${(core.address() as AddressInfo).port}`;
    writeFileSync(join(empty, 'program.ts'), PROGRAM);
    writeFileSync(join(empty, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'nodenext', target: 'ES2023', strict: true, noEmit: true, types: ['node'] }, files: ['program.ts'] }));
    mkdirSync(join(empty, 'node_modules', '@types'));
    symlinkSync(join(REPO, 'node_modules', '@types', 'node'), join(empty, 'node_modules', '@types', 'node'));
    execFileSync(process.execPath, [join(REPO, 'node_modules', 'typescript', 'lib', 'tsc.js'), '-p', empty], { stdio: 'inherit' });
    assert.equal((await run(process.execPath, [join(empty, 'program.ts'), loopback], { cwd: empty })).stdout.trim(), SERVICE, 'the TypeScript SDK, installed, calls');

    const site = join(root, 'site');
    execFileSync('uv', ['pip', 'install', '--quiet', '--offline', '--no-config', '--no-deps', '--python', python, '--target', site, wheel.file], { stdio: 'inherit' });
    const strays = filesUnder(site).filter((file) => !PYTHON_MODULES.some((module) => file.startsWith(`${module}/`) && file.endsWith('.py')) && !file.startsWith(`genesysbrain-${WHEEL_VERSION}.dist-info/`) && file !== '.lock');
    assert.deepEqual(strays, [], 'what the wheel holds beside its modules');
    // The interpreter's environment is the lock's alone: what stands in it is what the wheel's one dependency brings in.
    const standing = JSON.parse(execFileSync(python, ['-I', '-c', 'import importlib.metadata as m, json; print(json.dumps([[d.name, d.version] for d in m.distributions()]))'], { encoding: 'utf8' })) as readonly (readonly [string, string])[];
    assert.deepEqual([...broughtIn(wheel)].sort(), standing.map(([name, version]) => purl('pypi', name, version)).sort(), 'the wheel\'s bill of materials names what the locked environment holds');
    writeFileSync(join(root, 'program.py'), PYTHON_PROGRAM);
    const env = { ...process.env, PYTHONPATH: site, PYTHONDONTWRITEBYTECODE: '1' };
    assert.equal((await run(python, [join(root, 'program.py'), loopback, site], { cwd: root, env })).stdout.trim(), SERVICE, 'the Python SDK, installed, calls');
    console.log(`check-packages: clean. ${Object.keys(npm).join(', ')} and the wheel, ${CLI_VERSION}, built, installed in an empty folder and run there, each beside its bill of materials.`);
} finally {
    core.close();
    rmSync(root, { recursive: true, force: true });
}
