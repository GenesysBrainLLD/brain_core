// The tests stay on the machine (tools/tests/confinement.ts) in every process a run starts: tools/model-calls/cli.test.ts run by the runner
// from a proxy's environment sends nothing to the sentinel, while a bare node --test does (the positive control); a process a test starts,
// every way child_process starts one, through a shell and as a worker, is refused with the guard's code and given no proxy
// (testing/confinedStarts.ts), each probe floored by a target the confinement admits (testing/offTheMachineProbe.ts); tools/ci and
// tools/run-tests evaluate the lines confinement.ts prints before anything they run; and every Python process the CI or the runner
// starts runs its script through the Python twin (tools/tests/confinement.py): each Python step of the workflow, the Python suites
// of the gates' part (tools/python-suites), and each suite that starts one. A lesson starts a process outside this one's
// confinement by env(1), as a developer's shell does: the confinement scrubs the environment it is given, not a command line's.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, closeSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { OFF_THE_MACHINE, PRELOAD_ARGUMENT, PRELOAD_OPTION, PROXY_VARIABLE } from './confinement.ts';
import { PYTHON_GUARD, suitesOf } from './pythonGuard.ts';
import type { Report } from './run.ts';
import type { ProbeReport } from './testing/offTheMachineProbe.ts';

const REPO = join(import.meta.dirname, '../..');
const RUN_URL = pathToFileURL(join(import.meta.dirname, 'run.ts')).href;
const PROBE = join(import.meta.dirname, 'testing', 'offTheMachineProbe.ts');
const STARTS = join(import.meta.dirname, 'testing', 'confinedStarts.ts');
const SCRATCH = mkdtempSync(join(realpathSync(tmpdir()), 'confinement-run-'));
after(() => {
    leftBehind(SCRATCH);
    rmSync(SCRATCH, { recursive: true, force: true });
});

/** A proxy's environment toward `proxy`: every variable a developer's shell may set to bring one in. */
function proxyEnvironment(proxy: string): Record<string, string> {
    return {
        HTTP_PROXY: proxy, HTTPS_PROXY: proxy, ALL_PROXY: proxy, http_proxy: proxy, https_proxy: proxy, all_proxy: proxy,
        NO_PROXY: '', no_proxy: '', NODE_USE_ENV_PROXY: '1', NODE_OPTIONS: '--use-env-proxy',
    };
}

/** The processes whose command line holds `text`, each killed as it is seen: what a run left behind. */
function leftBehind(text: string): string[] {
    const ps = spawnSync('ps', ['-A', '-ww', '-o', 'pid=,args='], { encoding: 'utf8' });
    const left = (ps.stdout ?? '').split('\n').filter((line) => line.includes(text)).map((line) => line.trim());
    for (const line of left) {
        try {
            process.kill(Number.parseInt(line, 10), 'SIGKILL');
        } catch {
            // it has ended since
        }
    }
    return left;
}

/**
 * `command` started by env(1), outside this process's confinement as a shell would start it: `unset` removed and `set` added by
 * env(1) itself, what this process hands it otherwise. Its output in files, not pipes, which a process it left would hold.
 */
async function outside(set: Record<string, string>, unset: readonly string[], command: readonly string[], cwd = REPO): Promise<{ code: number | null; out: string; err: string }> {
    const name = `outside-${readdirSync(SCRATCH).length}`;
    const out = openSync(join(SCRATCH, `${name}.out`), 'w');
    const err = openSync(join(SCRATCH, `${name}.err`), 'w');
    const args = [...unset.flatMap((variable) => ['-u', variable]), ...Object.entries(set).map(([k, v]) => `${k}=${v}`), ...command];
    const child = spawn('/usr/bin/env', args, { cwd, stdio: ['ignore', out, err] });
    const code = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', (exit) => resolve(exit));
    });
    closeSync(out);
    closeSync(err);
    return { code, out: readFileSync(join(SCRATCH, `${name}.out`), 'utf8'), err: readFileSync(join(SCRATCH, `${name}.err`), 'utf8') };
}

type Sentinel = { readonly url: string; readonly seen: { connections: number; tunnels: number; requests: number; testAuthorization: boolean }; close(): Promise<void> };

/**
 * A sentinel proxy on the loopback that counts, never keeps content: connections, tunnels it forwards to 127.0.0.1 alone, requests
 * (answered 403, as a tunnel elsewhere is, so that fetch does not ask again), and whether a tunnel carried a TEST key's authorization.
 */
async function sentinel(): Promise<Sentinel> {
    const seen = { connections: 0, tunnels: 0, requests: 0, testAuthorization: false };
    const sockets = new Set<net.Socket>();
    const keep = (socket: net.Socket): void => {
        sockets.add(socket);
        socket.once('close', () => sockets.delete(socket));
    };
    const server = http.createServer((_, res) => {
        seen.requests += 1;
        res.writeHead(403, { connection: 'close' });
        res.end();
    });
    server.on('connection', (socket: net.Socket) => {
        seen.connections += 1;
        keep(socket);
    });
    server.on('connect', (req: http.IncomingMessage, socket: net.Socket, head: Buffer) => {
        const target = new URL(`http://${req.url}`);
        if (target.hostname !== '127.0.0.1') {
            socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
            return;
        }
        seen.tunnels += 1;
        const upstream = net.connect(Number(target.port), '127.0.0.1');
        keep(upstream);
        let read = '';
        socket.on('data', (chunk: Buffer) => {
            read = (read + chunk.toString('latin1')).slice(-4096);
            seen.testAuthorization ||= /authorization: Bearer sk-TEST-/i.test(read);
        });
        upstream.once('error', () => socket.destroy());
        socket.once('error', () => upstream.destroy());
        upstream.once('connect', () => {
            socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
            if (head.length > 0) upstream.write(head);
            socket.pipe(upstream);
            upstream.pipe(socket);
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as net.AddressInfo;
    return {
        url: `http://127.0.0.1:${port}`, seen,
        close: async () => {
            for (const socket of sockets) socket.destroy();
            await new Promise<void>((resolve) => server.close(() => resolve()));
        },
    };
}

/** A double on the loopback that answers 200 and counts what it served. */
async function double(): Promise<{ port: number; served: number; close(): Promise<void> }> {
    const state = { served: 0 };
    const server = http.createServer((_, res) => {
        state.served += 1;
        res.writeHead(200, { connection: 'close' });
        res.end('TEST');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return {
        port: (server.address() as net.AddressInfo).port,
        get served() {
            return state.served;
        },
        close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    };
}

/** What a probe confined finds: each refusal the guard's, each floor met, no proxy. */
function assertConfined(found: ProbeReport, where: string): void {
    assert.deepEqual({ address: found.address, name: found.name, lookups: found.lookups, proxies: found.proxies },
        { address: OFF_THE_MACHINE, name: OFF_THE_MACHINE, lookups: [], proxies: [] }, `${where}: refused by the guard, before any lookup, and given no proxy`);
    assert.deepEqual({ addressFloor: found.addressFloor, nameFloor: found.nameFloor, floorLookups: found.floorLookups },
        { addressFloor: 'EADDRNOTAVAIL', nameFloor: 'TEST_PROBE_LOOKUP', floorLookups: ['localhost'] }, `${where}: the floors met by what the guard admits`);
    assert.deepEqual([found.ownAddress, found.ownFloor], [OFF_THE_MACHINE, 'EADDRNOTAVAIL'], `${where}: a name of its own, its lookup's answer off the machine refused, on it let through to the floor`);
}

// node --test refuses to run within a test file's process, by the variable it gives that process (tools/tests/run.test.ts).
const NOT_A_TEST_FILE = ['NODE_TEST_CONTEXT'];

test('through the runner: with a proxy\'s environment toward a sentinel, tools/model-calls/cli.test.ts is green and the sentinel sees no connection, a file beside it confined; the same test by a bare node --test is green while the sentinel reads its tunnels', async (t) => {
    const proxy = await sentinel();
    t.after(() => proxy.close());
    const environment = proxyEnvironment(proxy.url);
    // A file beside the CLI's suite in the run: what it finds of the confinement, written where this lesson reads it.
    const found = join(SCRATCH, 'file-found.json');
    const fixture = join(SCRATCH, 'confined.test.mjs');
    writeFileSync(fixture, [
        'import { test } from \'node:test\';',
        'import { writeFileSync } from \'node:fs\';',
        `import { probe } from ${JSON.stringify(pathToFileURL(PROBE).href)};`,
        'test(\'a file the runner runs finds itself confined\', async () => {',
        `    writeFileSync(${JSON.stringify(found)}, JSON.stringify(await probe(null)));`,
        '});',
        '',
    ].join('\n'));
    const reportPath = join(SCRATCH, 'run-report.json');
    const files = ['tools/model-calls/cli.test.ts', relative(REPO, fixture)];
    const driver = [
        'import { writeFileSync } from \'node:fs\';',
        `const { runFiles } = await import(${JSON.stringify(RUN_URL)});`,
        `const report = await runFiles({ cwd: ${JSON.stringify(REPO)}, files: ${JSON.stringify(files)}, shard: 'confinement', concurrency: 1, boundS: 120 });`,
        `writeFileSync(${JSON.stringify(reportPath)}, JSON.stringify(report));`,
    ].join('\n');
    const runner = await outside(environment, NOT_A_TEST_FILE, [process.execPath, '--input-type=module', '-e', driver]);
    assert.equal(runner.code, 0, runner.err);
    const report = JSON.parse(readFileSync(reportPath, 'utf8')) as Report;
    assert.deepEqual([report.exit, report.problems, report.ended.map((e) => [e.file, e.passed]).sort()],
        [0, [], files.map((file) => [file, true]).sort()], runner.out + runner.err);
    assert.deepEqual({ ...proxy.seen }, { connections: 0, tunnels: 0, requests: 0, testAuthorization: false }, 'the sentinel saw nothing of the run');
    const file = JSON.parse(readFileSync(found, 'utf8')) as ProbeReport;
    assertConfined(file, 'a file of the run');
    assert.deepEqual([file.nodeOptions, file.execArgv], [true, true], 'a file of the run: the preload in NODE_OPTIONS and on its command line');
    // The positive control: the same test, outside the runner, with the same environment.
    const bare = await outside(environment, NOT_A_TEST_FILE, [process.execPath, '--test', '--test-name-pattern=^first-call:', 'tools/model-calls/cli.test.ts']);
    assert.equal(bare.code, 0, bare.out + bare.err);
    assert.ok(proxy.seen.tunnels >= 1 && proxy.seen.testAuthorization, `the sentinel read a bare run's tunnels: ${JSON.stringify(proxy.seen)}`);
});

test('a process a test starts, every way and from an environment written from nothing, or given a proxy by the test, and a worker, every way, are confined: from a process confined through NODE_OPTIONS alone and from one confined through its command line alone; and env(1), which the confinement does not read, reaches the sentinel', async (t) => {
    const proxy = await sentinel();
    const served = await double();
    t.after(async () => {
        await proxy.close();
        await served.close();
    });
    const runs = {
        'NODE_OPTIONS alone': await outside({ NODE_OPTIONS: PRELOAD_OPTION }, NOT_A_TEST_FILE, [process.execPath, STARTS, proxy.url, String(served.port)]),
        'its command line alone': await outside({}, [...NOT_A_TEST_FILE, 'NODE_OPTIONS'], [process.execPath, PRELOAD_ARGUMENT, STARTS, proxy.url, String(served.port)]),
    };
    const shells = new Set(['exec', 'execSync', 'shell']);
    const workers = new Set(['workerFile', 'workerCommonJs', 'workerModule', 'workerOwnExecArgv', 'workerProxied']);
    for (const [confinedBy, ran] of Object.entries(runs)) {
        assert.equal(ran.code, 0, `${confinedBy}: ${ran.err}`);
        const reports = JSON.parse(ran.out) as Record<string, ProbeReport>;
        assert.deepEqual(Object.keys(reports).sort(), ['exec', 'execFile', 'execFileSync', 'execSync', 'fork', 'proxied', 'shell', 'spawn', 'spawnSync',
            'workerCommonJs', 'workerFile', 'workerModule', 'workerOwnExecArgv', 'workerProxied'], `${confinedBy}: every way reported`);
        for (const [way, found] of Object.entries(reports)) {
            const where = `${confinedBy}, ${way}`;
            assertConfined(found, where);
            if (workers.has(way)) {
                // The route each worker is confined by: NODE_OPTIONS, which --require reaches every worker through, the
                // CommonJS string's among them; or its command line, inherited, or given by the confinement to one with its own.
                if (confinedBy === 'NODE_OPTIONS alone') assert.equal(found.nodeOptions, true, `${where}: NODE_OPTIONS`);
                else assert.equal(found.execArgv, true, `${where}: the preload on its command line`);
            } else {
                assert.equal(found.nodeOptions, true, `${where}: the preload in NODE_OPTIONS`);
                assert.equal(found.execArgv, !shells.has(way), `${where}: the preload on its command line where this runtime is started`);
            }
        }
        assert.deepEqual(reports.proxied?.proxied, { http: OFF_THE_MACHINE, lookups: [], fetch: 'status 200' }, `${confinedBy}: a proxy given by the test is not taken`);
        assert.deepEqual(reports.workerProxied?.proxied, { http: OFF_THE_MACHINE, lookups: [], fetch: 'status 200' }, `${confinedBy}: a proxy given a worker is not taken`);
    }
    assert.deepEqual({ ...proxy.seen }, { connections: 0, tunnels: 0, requests: 0, testAuthorization: false }, 'the sentinel saw nothing of the confined');
    assert.equal(served.served, 4, 'the double served each run\'s two fetches, direct');
    // The positive control: a proxy given by env(1), which the confinement does not read, reaches the sentinel; the probe's
    // floors hold all the same, so that nothing left the machine.
    const unconfined = await outside(proxyEnvironment(proxy.url), NOT_A_TEST_FILE, [process.execPath, PROBE, String(served.port)]);
    assert.equal(unconfined.code, 0, unconfined.err);
    const found = JSON.parse(unconfined.out) as ProbeReport;
    assert.deepEqual([found.address, found.name, found.lookups, found.ownAddress, found.proxied?.http], ['EADDRNOTAVAIL', 'TEST_PROBE_LOOKUP', ['example.invalid'], 'EADDRNOTAVAIL', 'status 403'],
        'unconfined: the floors met, and the request asked of the sentinel');
    assert.ok(proxy.seen.requests >= 1 && proxy.seen.tunnels >= 1, `the sentinel saw the unconfined probe's request and tunnel: ${JSON.stringify(proxy.seen)}`);
});

/** The two lines tools/ci and tools/run-tests evaluate: the guard's, printed by a process given no NODE_OPTIONS. */
const PRINTED = 'confinement=$(unset NODE_OPTIONS; "$DIR/tools/node" "$DIR/tools/tests/confinement.ts" sh)';
const EVALUATED = 'eval "$confinement"';

test('tools/ci, before its first gate, and tools/run-tests, before the runner, evaluate the lines tools/tests/confinement.ts prints, printed by a process given no NODE_OPTIONS: a shell holding a proxy\'s environment and a developer\'s preload is left with no proxy and NODE_OPTIONS the preload alone, and the preload never runs', async () => {
    for (const [script, first] of [['ci', /^\s*run "/], ['run-tests', /^exec /]] as const) {
        const lines = readFileSync(join(REPO, 'tools', script), 'utf8').split('\n');
        const [printed, evaluated, firstRun] = [lines.indexOf(PRINTED), lines.indexOf(EVALUATED), lines.findIndex((line) => first.test(line))];
        assert.ok(printed > 0 && evaluated === printed + 1 && evaluated < firstRun, `tools/${script}: the two lines, before what it runs (${printed}, ${evaluated}, ${firstRun})`);
    }
    // A developer's preload, which leaves a mark where it runs.
    const mark = join(SCRATCH, 'developer-preload.mark');
    const preload = join(SCRATCH, 'developer-preload.cjs');
    writeFileSync(preload, `require('node:fs').appendFileSync(${JSON.stringify(mark)}, 'ran\\n');\n`);
    const developer = { ...proxyEnvironment('http://127.0.0.1:9'), NODE_OPTIONS: `--require=${preload}` };
    const environmentAfter = async (script: string): Promise<Record<string, string>> => {
        const ran = await outside(developer, NOT_A_TEST_FILE, ['/bin/sh', '-c', script]);
        assert.equal(ran.code, 0, ran.err);
        return Object.fromEntries(ran.out.split('\n').filter((line) => line.includes('=')).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    };
    const shell = (printing: string): string => `set -e\nDIR='${REPO.replaceAll('\'', '\'\\\'\'')}'\n${printing}\n${EVALUATED}\nenv`;
    const confined = await environmentAfter(shell(PRINTED));
    assert.deepEqual([Object.keys(confined).filter((name) => PROXY_VARIABLE.test(name)), confined.NODE_OPTIONS], [[], PRELOAD_OPTION]);
    assert.equal(existsSync(mark), false, 'the developer\'s preload ran in no process');
    // The positive controls: the process that prints the lines, handed the developer's NODE_OPTIONS, runs the preload; and the
    // same shell, without the lines, holds every variable.
    await environmentAfter(shell(PRINTED.replace('unset NODE_OPTIONS; ', '')));
    assert.equal(readFileSync(mark, 'utf8'), 'ran\n', 'the developer\'s preload ran in the process that printed the lines');
    const held = await environmentAfter('env');
    for (const [name, value] of Object.entries(developer)) assert.equal(held[name], value, `${name}, held`);
});

/** The Python steps of a workflow, by their run line, that do not run their script through the twin. */
function unguardedPythonSteps(workflow: string): string[] {
    return workflow.split('\n').filter((line) => /^\s+run: .*\/bin\/python" /.test(line))
        .filter((line) => !new RegExp(`/bin/python" -I ${PYTHON_GUARD.replaceAll('.', '\\.')} \\S+\\.py'$`).test(line));
}

/**
 * Whether a suite's text starts a Python process: a call of child_process's -- spawn, spawnSync, execFile, execFileSync, exec,
 * execSync, fork -- whose first argument, on the call's own line, names Python in any case: a name that holds it, a member of
 * one (process.env's), or a string that does. A name that says nothing of Python is not found.
 */
const STARTS_PYTHON = /(^|[^\w$])(spawn|spawnSync|execFile|execFileSync|exec|execSync|fork)\(\s*([\w$.]*python[\w$]*|['"`][^'"`\n]*python)/im;

/** The suites that start a Python process, by their path, and whether each names the twin: this one aside, whose controls write the calls. */
function pythonSuites(): [string, boolean][] {
    const files = spawnSync('git', ['-C', REPO, 'ls-files', '--', '*.test.ts'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean)
        .filter((file) => file !== relative(REPO, import.meta.filename));
    return files.map((file) => [file, readFileSync(join(REPO, file), 'utf8')] as const).filter(([, text]) => STARTS_PYTHON.test(text))
        .map(([file, text]) => [file, text.includes('PYTHON_GUARD')]);
}

test('every Python process the CI or the runner starts runs its script through the Python twin: each Python step of the workflow, the suites of the gates\' part, the twin\'s own lessons among them, and each suite that starts one', () => {
    const workflow = readFileSync(join(REPO, '.github', 'workflows', 'ci.yml'), 'utf8');
    const steps = workflow.split('\n').filter((line) => /^\s+run: .*\/bin\/python" /.test(line));
    assert.deepEqual(unguardedPythonSteps(workflow).map((line) => line.trim()), [], 'each Python step through the twin');
    assert.ok(steps.length >= 3, `the workflow's Python steps: ${steps.length}`);
    const { suites, run } = suitesOf(readFileSync(join(REPO, 'tools', 'python-suites'), 'utf8'));
    assert.equal(run, `"$GENESYSBRAIN_PYTHON" -I ${PYTHON_GUARD} "$suite"`, 'the gates\' part runs each suite through the twin');
    assert.ok(suites.includes('tools/tests/confinement_test.py'), 'the twin\'s lessons, on the anchor\'s environment');
    // The positive control: a step without it is found.
    const without = workflow.replace(`-I ${PYTHON_GUARD} tools/gold/real_model_test.py`, '-I tools/gold/real_model_test.py');
    assert.deepEqual(unguardedPythonSteps(without).map((line) => line.trim()), ['run: \'"$RUNNER_TEMP/ner-venv/bin/python" -I tools/gold/real_model_test.py\'']);
    assert.deepEqual(pythonSuites(), [['services/masker/src/custody/gbwrap.test.ts', true], ['tools/clients/pythonSdk.test.ts', true]]);
    // The positive control: each way a suite may start one is found, and a start of another program is not.
    for (const call of ['spawnSync(PYTHON, [])', 'spawn(PYTHON_BIN, [])', 'execFileSync(\'python3\', [])', 'execFile("/usr/bin/python3", [])',
        'exec(`python3 -c 1`)', 'execSync(\'python -V\')', 'fork(\'python.mjs\')', 'childProcess.spawn(\'python3\', [])', 'spawnSync(python, [])',
        'spawnSync(process.env.TEST_PYTHON ?? \'python3\', [])', 'execFile(pythonOfTheVenv, [])', 'spawn(Python, [])']) {
        assert.ok(STARTS_PYTHON.test(`const a = 1;\n    ${call};\n`), call);
    }
    for (const call of ['spawnSync(\'git\', [])', 'regex.exec(text)', 'respawn(PYTHON)', 'spawnSync(NODE, [\'python\'])']) {
        assert.equal(STARTS_PYTHON.test(call), false, call);
    }
    assert.ok(statSync(join(REPO, PYTHON_GUARD)).isFile(), 'the twin is there');
});

test('the Python suites of the gates\' part run each through the twin with -I, in order, whatever the others did; red when one is; refused, red, with no interpreter named', async () => {
    const log = join(SCRATCH, 'python-suites.log');
    const stand = join(SCRATCH, 'python-suites-interpreter.sh');
    // A stand-in for the anchor's interpreter: it writes its arguments, and fails the SDK's suite alone.
    writeFileSync(stand, `#!/bin/sh\necho "$*" >> '${log}'\ncase "$3" in *sdk_test.py) exit 1 ;; esac\nexit 0\n`);
    chmodSync(stand, 0o755);
    const { suites } = suitesOf(readFileSync(join(REPO, 'tools', 'python-suites'), 'utf8'));
    assert.deepEqual(suites, ['packages/anchor/python/vectors_test.py', 'packages/anchor/python/client_vectors_test.py', 'packages/anchor/python/sdk_test.py',
        'tools/tests/confinement_test.py', 'tools/release/bills_test.py']);
    const red = await outside({ GENESYSBRAIN_PYTHON: stand }, [], ['/bin/sh', join(REPO, 'tools', 'python-suites')]);
    assert.equal(red.code, 1, red.err);
    assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), suites.map((suite) => `-I ${PYTHON_GUARD} ${suite}`), 'each suite, in order, the one after the red too');
    assert.deepEqual(red.out.trim().split('\n').map((line) => line.trim()), suites.map((suite) => `${suite.endsWith('sdk_test.py') ? 'FAIL' : 'PASS'}  ${suite}`));
    rmSync(log);
    const none = await outside({}, ['GENESYSBRAIN_PYTHON'], ['/bin/sh', join(REPO, 'tools', 'python-suites')]);
    assert.equal(none.code, 2);
    assert.match(none.err, /GENESYSBRAIN_PYTHON names no interpreter/);
    assert.equal(existsSync(log), false, 'no suite ran');
    // The positive control: every suite green, the command green.
    writeFileSync(stand, `#!/bin/sh\necho "$*" >> '${log}'\nexit 0\n`);
    const green = await outside({ GENESYSBRAIN_PYTHON: stand }, [], ['/bin/sh', join(REPO, 'tools', 'python-suites')]);
    assert.equal(green.code, 0, green.err);
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, suites.length);
});
