// GATE 17: the packages install and run with no clone. Built again from this tree (build.ts), each is installed in an empty folder, off
// the machine's network -- what they depend on from this checkout's own installed copies -- and used there as a program uses it: `gb` says its
// version and its help; each SDK calls an operation of a core on the loopback; a program's types read the SDK's declarations. What each
// holds is its compiled entry's, its notices and its description, no more. Python runs on the interpreter GENESYSBRAIN_PYTHON names.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { CLI_VERSION } from '../../apps/cli/src/main.ts';
import { PYTHON } from '../clients/testing/python.ts';
import { NOTICES, NPM_PACKAGES, PYTHON_MODULES, REPO, buildPackages, filesUnder } from './build.ts';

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
    execFileSync('npm', ['install', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', ...Object.values(npm), ...filesUnder(held).map((file) => join(held, file))], { cwd: empty, stdio: ['ignore', 'ignore', 'inherit'] });
    for (const { name, bin } of NPM_PACKAGES) {
        const files = filesUnder(join(empty, 'node_modules', name));
        const kinds = bin === undefined ? /^dist\/.+\.(?:js|d\.ts)$/u : /^dist\/.+\.js$/u;
        assert.deepEqual(files.filter((file) => !kinds.test(file)), [...NOTICES, 'README.md', ...(bin === undefined ? [] : [`bin/${bin}.js`]), 'package.json'].sort(), `what ${name} holds beside its compiled entry`);
        assert.deepEqual(files.filter((file) => /test|fixture/iu.test(file)), [], `${name} holds no test`);
    }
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
    execFileSync('uv', ['pip', 'install', '--quiet', '--offline', '--no-config', '--no-deps', '--python', python, '--target', site, wheel], { stdio: 'inherit' });
    const strays = filesUnder(site).filter((file) => !PYTHON_MODULES.some((module) => file.startsWith(`${module}/`) && file.endsWith('.py')) && !file.startsWith(`genesysbrain-${CLI_VERSION}.dist-info/`) && file !== '.lock');
    assert.deepEqual(strays, [], 'what the wheel holds beside its modules');
    writeFileSync(join(root, 'program.py'), PYTHON_PROGRAM);
    const env = { ...process.env, PYTHONPATH: site, PYTHONDONTWRITEBYTECODE: '1' };
    assert.equal((await run(python, [join(root, 'program.py'), loopback, site], { cwd: root, env })).stdout.trim(), SERVICE, 'the Python SDK, installed, calls');
    console.log(`check-packages: clean. ${Object.keys(npm).join(', ')} and the wheel, ${CLI_VERSION}, built, installed in an empty folder and run there.`);
} finally {
    core.close();
    rmSync(root, { recursive: true, force: true });
}
