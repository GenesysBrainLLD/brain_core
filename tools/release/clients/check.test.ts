// The command on repositories made here, as small as a product with two releases can be: a CLI over an SDK, two services that listen, and
// the older release's lessons, a suite for each thing the two may say of one another. The ways run as they run for a release, in processes
// of their own; the cluster alone is not asked, for no lesson here has a database, and its program is the whole command's to run.

import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as after } from 'node:timers/promises';
import { released, swept, type Cluster } from './check.ts';
import { SEEN_FILE, STAYS, seenIn, type Seen } from './witness.ts';

const server = (answer: string): string => `import { once } from 'node:events'; import { createServer } from 'node:http';
export const start = async () => { const server = createServer((request, response) => { ${answer} }).listen(0, '127.0.0.1'); await once(server, 'listening'); return server; };`;
/** A package npm installs, by which a service may listen; and one of the server's own, which waits for something first. */
const LIBRARY = 'export const listen = (server) => server.listen(0, \'127.0.0.1\');';
const LISTEN = 'import type { Server } from \'node:http\'; export const listen = async (server: Server) => { await new Promise(setImmediate); return server.listen(0, \'127.0.0.1\'); };';
const world = `import { start as core } from '../../services/core/src/server.ts'; import { start as masker } from '../../services/masker/src/server.ts';
export const on = async (t: any) => { const servers = await Promise.all([core(), masker()]); t.after(() => { for (const server of servers) server.close(); }); return 'http://127.0.0.1:' + (servers[0].address() as any).port; };`;
const suite = (...lessons: readonly string[]): string => ['import assert from \'node:assert/strict\';', 'import { test } from \'node:test\';', 'import { RELEASE, ask } from \'../../apps/cli/src/main.ts\';', 'import { on } from \'./world.ts\';', ...lessons].join('\n');

/** How long a suite's process is to stay here, where none has a database: as good as nothing. */
const STAYS_MS = 3;
/** The files of its way's temporary folder that hold the numbers of what a suite starts, which says itself nowhere: one in its group, and two on terminals of their own. */
const CHILDREN = ['in-its-group', 'of-its-environment', 'of-its-home'] as const;
const lives = (pid: number): boolean => { try { return process.kill(pid, 0); } catch { return false; } };

/** The older release. */
const OLDER: Readonly<Record<string, string>> = {
    '.gitignore': 'node_modules\n',
    'package.json': '{ "name": "a-product", "version": "1.0.0", "type": "module" }',
    'package-lock.json': '{ "name": "a-product", "version": "1.0.0", "lockfileVersion": 3, "packages": { "": { "name": "a-product", "version": "1.0.0" }, "node_modules/a-library": { "version": "2.3.4" } } }',
    'CHANGELOG.md': '# Changelog\n\n## [1.0.0]\n\n- One thing.\n',
    'tools/release/clients/accepted.json': '[]',
    'apps/cli/src/main.ts': 'export { ask } from \'../../../packages/sdk/src/index.ts\'; export const RELEASE = \'1.0.0\';',
    // A client that refuses a member it does not know, and any answer but 200.
    'packages/sdk/src/index.ts': 'export const ask = async (url: string) => { const answer = await fetch(url); const body = await answer.json(); if (!answer.ok || Object.keys(body).join() !== \'state\') throw new Error(\'response_invalid\'); return body.state; };',
    'packages/python/pyproject.toml': '[project]\n',
    'services/core/src/server.ts': server('response.statusCode = request.url === \'/job\' ? 200 : 404; response.end(JSON.stringify({ state: \'done\' }));'),
    'services/masker/src/server.ts': server('response.end();').replace('import {', 'import * as library from \'a-library\'; import {').replace(/createServer\((.*)\)\.listen\(0, '127\.0\.0\.1'\)/, 'library.listen(createServer($1))'),
    'tools/clients/world.ts': world,
    'tools/clients/job.test.ts': suite('test(\'a job\', async (t) => { const url = await on(t); await t.test(\'is read whole\', async () => { assert.equal(await ask(url + \'/job\'), \'done\'); }); });'),
    'tools/clients/version.test.ts': suite('test(\'the client says its release\', async (t) => { await on(t); assert.deepEqual({ name: \'cli\', of: [RELEASE] }, { name: \'cli\', of: [\'1.0.0\'] }); });',
        'test(\'its line\', async (t) => { await on(t); assert.equal(`cli ${RELEASE}`, \'cli 1.0.0\'); });', 'test(\'its form\', async (t) => { await on(t); assert.match(`cli ${RELEASE}`, /^cli 1\\.0\\.0$/); });', 'test(\'a word\', () => {});'),
};
/** What the newer one has of its own where a lesson does not say more: its number. */
const NEWER: Readonly<Record<string, string>> = {
    'package.json': OLDER['package.json']!.replace('1.0.0', '1.0.1-dev'), 'package-lock.json': OLDER['package-lock.json']!.replaceAll('1.0.0', '1.0.1-dev'),
    'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n\n- A job says one thing more.\n\n## [1.0.0]\n\n- One thing.\n', 'apps/cli/src/main.ts': OLDER['apps/cli/src/main.ts']!.replace('1.0.0', '1.0.1-dev'),
};

type Ran = { readonly exit: number; readonly said: string; readonly asked: readonly (readonly [string, number])[]; readonly processes: readonly number[] };

type Around = {
    /** When it is told to stop, by what it has seen; or, instead of told, which of its processes is killed. */
    readonly until?: (seen: readonly Seen[]) => boolean;
    readonly killed?: (seen: Seen) => boolean;
    /** What the cluster refuses, before the run and after. */
    readonly free?: string;
    /** Whether a terminal's signal comes as the cluster is asked, and ends the program that asks it. */
    readonly signalled?: boolean;
    readonly left?: string;
    /** A release between the two, 1.0.1. */
    readonly between?: Readonly<Record<string, string>>;
    /** Whether the tree's packages are installed. */
    readonly installed?: boolean;
};

/** The command's run on two releases, `older` and `newer` what each has beside the above. */
async function ran(older: Readonly<Record<string, string>>, newer: Readonly<Record<string, string>>, { until, killed, free, signalled = false, left, between, installed = true }: Around = {}): Promise<Ran> {
    // The ways' runs are none of this one's: one that finds itself in a test's process runs no file.
    delete process.env.NODE_TEST_CONTEXT;
    const root = realpathSync(mkdtempSync('/tmp/gb-small-'));
    // A clone is wherever a person put it: a module's address writes such a name otherwise than its path does.
    const [repo, folder] = [join(root, 'a répository, 100%'), join(root, 'run')];
    const git = (...given: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=A Person', '-c', 'user.email=person@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...given], { encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'] });
    const write = (files: Readonly<Record<string, string>>): void => {
        for (const [path, text] of Object.entries(files)) {
            mkdirSync(join(repo, dirname(path)), { recursive: true });
            if (text === '') rmSync(join(repo, path)); else writeFileSync(join(repo, path), text);
        }
        git('add', '-A');
        git('commit', '-q', '-m', 'make it');
    };
    try {
        for (const made of [repo, folder]) mkdirSync(made);
        if (installed) {
            mkdirSync(join(repo, 'node_modules', 'a-library'), { recursive: true });
            for (const [name, text] of [['package.json', '{ "name": "a-library", "type": "module", "exports": "./index.js" }'], ['index.js', LIBRARY]] as const) writeFileSync(join(repo, 'node_modules', 'a-library', name), text);
        }
        git('init', '-q', '-b', 'main');
        write({ ...OLDER, ...older });
        git('tag', 'v1.0.0');
        if (between !== undefined) {
            write(between);
            git('tag', 'v1.0.1');
        }
        write({ ...NEWER, ...newer });
        const [lines, asked, told, processes] = [[] as string[], [] as (readonly [string, number])[], new AbortController(), new Set<number>()];
        const ways = ['00', '01'].map((way) => join(folder, way));
        const seen = (): readonly Seen[] => ways.flatMap((way) => seenIn(join(way, 'seen')));
        const cluster: Cluster = (step, files) => {
            for (const { pid } of seen()) processes.add(pid);
            for (const file of ways.flatMap((way) => CHILDREN.map((child) => join(way, 'tmp', child)))) if (existsSync(file)) processes.add(Number(readFileSync(file, 'utf8')));
            asked.push([step, files.length]);
            if (signalled && step === 'free') {
                setImmediate(() => told.abort());
                throw new Error('the program that asks it was ended');
            }
            return { free, left }[step] ?? null;
        };
        const run = released(repo, folder, { told: told.signal, say: (line) => { lines.push(line); }, asked: cluster, staysMs: STAYS_MS });
        let ended = false;
        void run.then(() => { ended = true; });
        while (until !== undefined && !ended && !until(seen())) await after(20);
        if (killed !== undefined) for (const { pid } of seen().filter(killed).slice(0, 1)) process.kill(pid, 'SIGKILL');
        else if (until !== undefined) told.abort();
        const exit = await run;
        assert.equal(existsSync(folder), false, 'the run\'s folder is gone');
        return { exit, said: lines.join('\n'), asked, processes: [...processes] };
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

const [FORTH, BACK] = ['the clients of v1.0.0 on this tree\'s server', 'this tree\'s clients on the server of v1.0.0'];
const problems = ({ said }: Ran): readonly string[] => said.split('\n').filter((line) => /^[A-Z]/.test(line)).map((line) => line.replace(/\s+/g, ' '));

test('two releases that say the same are passed, the number each its own', async () => {
    const [core, masker] = ['core', 'masker'].map((name) => `import { start as ${name} } from '../../services/${name}/src/server.ts';`) as [string, string];
    const job = 'assert.equal(await ask(`http://127.0.0.1:${servers[0].address().port}/job`), \'done\');';
    const found = await ran({
        // Its servers started before any lesson; the core put before alone, which its suite loads alone; a suite that starts nothing, and one that reaches no client.
        'tools/clients/before.test.ts': suite('import { after, before } from \'node:test\';', core, masker, 'let servers: any[] = []; before(async () => { servers = [await core(), await masker()]; }); after(() => { for (const one of servers) one.close(); });', `test('a job, its servers there', async () => { ${job} });`),
        'tools/clients/core.test.ts': suite(core, `test('a job of the core alone', async (t) => { const servers: any[] = [await core()]; t.after(() => { servers[0].close(); }); ${job} assert.equal(process.env.${STAYS}, '${STAYS_MS}', 'how long it stays'); });`).replace('import { on } from \'./world.ts\';', ''),
        'tools/clients/alone.test.ts': 'import \'../../apps/cli/src/main.ts\'; throw new Error(\'it is not to run\');', 'tools/clients/byHand.test.ts': 'import \'./world.ts\'; throw new Error(\'it is not to run\');',
    }, {
        // This tree's core opens its listener by a package of the server's, once that has waited.
        'packages/listen/src/index.ts': LISTEN, 'services/core/src/server.ts': OLDER['services/core/src/server.ts']!.replace('import {', 'import { listen } from \'../../../packages/listen/src/index.ts\'; import {').replace(/createServer\((.*)\)\.listen\(0, '127\.0\.0\.1'\)/, 'await listen(createServer($1))'),
    });
    assert.deepEqual([problems(found), found.exit], [[], 0], found.said);
    assert.match(found.said, /^this tree is 1\.0\.1-dev, at [0-9a-f]{12}\nv1\.0\.0 and this tree, each one's clients on the other's server: 4 suites of v1\.0\.0 each way, \d+ at once\n {2}the clients apps\/cli, packages\/python, packages\/sdk; the server services\/core, services\/masker; each side's own none\n {2}not run: 1 more of v1\.0\.0's, which reach a client and are not seen to start a server: tools\/clients\/alone\.test\.ts\n {2}not run either: 1 that start a server and reach no client: they call it by hand\n/);
    assert.match(found.said, new RegExp(`${FORTH}: 8 lessons ran in 4 suites, 8 passed, 0 did not\\n  7 passed on its servers, by the module that started each: services/core/src/server\\.ts 7, services/masker/src/server\\.ts 6\\n  1 passed with no such server seen, and count for nothing: tools/clients/version\\.test\\.ts 1`));
    assert.match(found.said, new RegExp(`${BACK}: 8 lessons ran in 4 suites, 5 passed, 3 did not[\\s\\S]*  3 did not pass for the release's number alone[^\\n]*(\\n {6}tools/clients/version\\.test\\.ts:\\d+: (the client says its release|its line|its form)){3}\\n`));
    assert.deepEqual(found.asked, [['free', 0], ['left', 2]]);
});

test('each thing the two do not take of one another is refused by its lesson, both ways', async () => {
    const [core, sdk] = [OLDER['services/core/src/server.ts']!, OLDER['packages/sdk/src/index.ts']!];
    const found = await ran({
        'services/core/src/plain.ts': core, 'services/core/src/moved.ts': 'export const MOVED = 1;',
        'tools/clients/double.test.ts': suite('import { start } from \'../../services/core/src/plain.ts\'; import { start as masker } from \'../../services/masker/src/server.ts\';',
            'test(\'a job of a plain server\', async (t) => { const [one, other]: any[] = [await start(), await masker()]; t.after(() => { one.close(); other.close(); }); assert.equal(await ask(one.url ?? `http://127.0.0.1:${one.address().port}/job`), \'done\'); });'),
        'tools/clients/moved.test.ts': suite('import { MOVED } from \'../../services/core/src/moved.ts\';', 'test(\'what moved\', async (t) => { await on(t); assert.equal(MOVED, 1); });'),
        'tools/clients/said.test.ts': suite('import { SAID, late } from \'../../apps/cli/src/main.ts\';', 'test(\'what the client says late\', async (t) => { await on(t); late(); await new Promise((resolve) => { setTimeout(resolve, 50); }); });', 'test(\'what the client says beside its release\', async (t) => { await on(t); const failed = (code: number) => Object.assign(new Error(\'it failed\'), { code }); assert.deepEqual([SAID, RELEASE, failed(SAID)], [1, \'1.0.0\', failed(1)]); });',
            'test(\'what a program says\', async (t) => { await on(t); const { execFile } = await import(\'node:child_process\'); await (await import(\'node:util\')).promisify(execFile)(process.execPath, [\'-e\', `process.exit(${SAID - 1})`]); });',
            'test(\'what no two values say\', async (t) => { await on(t); if (SAID !== 1) throw new assert.AssertionError({ message: RELEASE, actual: SAID, expected: SAID, operator: \'strictEqual\' }); });'),
        'tools/clients/jobs.test.ts': suite('import * as cli from \'../../apps/cli/src/main.ts\';', 'test(\'the jobs of the client\', { skip: (cli as any).JOBS === undefined }, async (t) => { await on(t); });'),
        'apps/cli/src/main.ts': `${OLDER['apps/cli/src/main.ts']} export const SAID = 1; export const JOBS = 1; export const late = () => {};`,
    }, {
        // One member more in a job; a client that asks for what the older server has not, says another thing beside its number and has lost its jobs; a server that starts none; a module moved.
        'apps/cli/src/main.ts': `${NEWER['apps/cli/src/main.ts']} export const SAID = 2; export const late = () => { setTimeout(() => { throw new Error('too late'); }, 0); };`,
        'services/core/src/server.ts': core.replace('{ state: \'done\' }', '{ state: \'done\', more: 1 }'),
        'packages/sdk/src/index.ts': sdk.replace('fetch(url)', 'fetch(url.replace(\'/job\', \'/jobs\'))').replace('Object.keys(body).join() !== \'state\'', 'body.state === undefined'),
        'services/core/src/plain.ts': 'export const start = async () => ({ url: \'data:application/json,{"state":"done"}\', close: () => {} });', 'services/core/src/moved.ts': '',
    });
    assert.deepEqual([[...problems(found)].sort(), found.exit], [[
        `EMPTY ${FORTH}: tools/clients/double.test.ts: a job of a plain server`, `NOT RUN ${FORTH}: tools/clients/moved.test.ts, 1 lesson not run`, `NOT RUN ${BACK}: tools/clients/jobs.test.ts: the jobs of the client`, `REFUSED ${FORTH}: tools/clients/job.test.ts:5: a job > is read whole`,
        `REFUSED ${BACK}: tools/clients/double.test.ts:6: a job of a plain server`, `REFUSED ${BACK}: tools/clients/job.test.ts:5: a job > is read whole`, `REFUSED ${BACK}: tools/clients/said.test.ts: what a program says`, `REFUSED ${BACK}: tools/clients/said.test.ts: what the client says late`,
        `REFUSED ${BACK}: tools/clients/said.test.ts:7: what the client says beside its release`, `REFUSED ${BACK}: tools/clients/said.test.ts:9: what no two values say`,
    ], 1], found.said);
    assert.match(found.said, /NOT RUN [^\n]*\n {4}says {5}[^\n]*(\n[^\n]*){0,12}Cannot find module/);
    // Each says where: by its suite's line, where one is on the way there, or by the module that failed, by its path in this tree.
    assert.match(found.said, /: a job > is read whole\n {4}says {5}response_invalid\n {4}instead/);
    assert.match(found.said, /: what the client says late\n {4}says {5}too late\n {4}at {7}apps\/cli\/src\/main\.ts:1\n/);
    // Two values are told by what they differ in, the number none of it, and what a run does not send of them said so.
    assert.match(found.said, /: what the client says beside its release\n {4}says {5}Expected values to be strictly deep-equal:\n {13}\[0\]: 1 -> 2\n {13}\[2\]: \[Error: it failed\] -> \[Error: it failed\], and no run tells the members of an error\n {4}instead/);
    assert.match(found.said, /: what a program says\n {4}says {5}Command failed: [^\n]*\n {4}instead/, 'no line of the lesson\'s own');
    assert.match(found.said, /release-clients: 10 problem\(s\)$/);
});

test('the services a lesson is to start are the older release\'s: one that the newer has more is asked of none, one whose server is a double\'s there starts nothing', async () => {
    const more = await ran({}, { 'services/more/src/server.ts': OLDER['services/masker/src/server.ts']! });
    assert.deepEqual([problems(more), more.exit], [[], 0], more.said);
    const [masker, double] = ['services/masker/src/server.ts', 'services/masker/src/testing/double.ts'];
    const found = await ran({}, { [double]: OLDER[masker]!, [masker]: 'export { start } from \'./testing/double.ts\';' });
    assert.deepEqual([[...problems(found)].sort(), found.exit], [[`BROKEN ${FORTH}: no lesson passed on services/core and services/masker`,
        ...['job.test.ts: a job', 'job.test.ts: a job > is read whole', 'version.test.ts: its form', 'version.test.ts: its line', 'version.test.ts: the client says its release'].map((lesson) => `EMPTY ${FORTH}: tools/clients/${lesson}`)], 1], found.said);
});

test('what was changed on purpose is taken by the tree\'s own list, and the older release\'s packages are its lock\'s', async () => {
    const lock = (name: string, version: string): Readonly<Record<string, string>> => ({
        'package.json': `{ "name": "a-product", "version": "${version}", "type": "module", "dependencies": { "${name}": "file:tools/${name}" } }`,
        'package-lock.json': JSON.stringify({ name: 'a-product', version, lockfileVersion: 3, packages: { '': { name: 'a-product', version, dependencies: { [name]: `file:tools/${name}` } }, [`node_modules/${name}`]: { resolved: `tools/${name}`, link: true }, [`tools/${name}`]: { version: '1.0.0' } } }),
        [`tools/${name}/package.json`]: `{ "name": "${name}", "version": "1.0.0" }`, 'services/masker/src/server.ts': server('response.end();'),
    });
    const lesson = `${FORTH}: tools/clients/job.test.ts:5: a job > is read whole`;
    // Two comparisons of a word of the client's that is another now: one that the lesson has its own words for, which are one of the things it says.
    const words = (kind: string, line: number): string => `${BACK}: tools/clients/words.test.ts:${line}: a word, ${kind}`;
    const found = await ran({ ...lock('older', '1.0.0'), 'apps/cli/src/main.ts': `${OLDER['apps/cli/src/main.ts']} export const WORD = 1;`,
        'tools/clients/words.test.ts': suite('import { WORD } from \'../../apps/cli/src/main.ts\';', 'test(\'a word, said\', async (t) => { await on(t); assert.equal(WORD, 1, \'the word of a client\\n\'); });', 'test(\'a word, held\', async (t) => { await on(t); assert.equal(WORD, 1); });'),
        'tools/clients/packages.test.ts': suite('import { readdirSync } from \'node:fs\';', 'test(\'its packages\', async (t) => { await on(t); assert.ok(readdirSync(import.meta.dirname + \'/../../node_modules\').includes(\'older\')); });') }, {
        ...lock('newer', '1.0.1-dev'), 'services/core/src/server.ts': OLDER['services/core/src/server.ts']!.replace('{ state: \'done\' }', '{ state: \'done\', more: 1 }'), 'apps/cli/src/main.ts': `${NEWER['apps/cli/src/main.ts']} export const WORD = 2;`,
        'tools/release/clients/accepted.json': JSON.stringify([{ lesson, says: ['response_invalid'] }, { lesson: words('said', 6), says: ['the word of a client', '1 -> 2'] }, { lesson: words('held', 7), says: ['1 -> 2'] }].map((entry) => ({ ...entry, changelog: 'A job says one thing more.' }))),
    });
    assert.deepEqual([problems(found), found.exit], [[], 0], found.said);
    assert.match(found.said, /on the packages of its own lock, which npm installs/);
    assert.deepEqual([...found.said.matchAll(/(\d) did not pass as CHANGELOG\.md says/g)].map(([, n]) => n), ['1', '2']);
    // A lock that names another package than its package.json: npm installs nothing, and says so.
    const none = await ran({ ...lock('older', '1.0.0'), 'package.json': lock('other', '1.0.0')['package.json']! }, {});
    assert.equal(none.exit, 1);
    assert.match(none.said, new RegExp(`release-clients: (${FORTH}|${BACK}): its run ended with no account\\n[\\s\\S]*npm error`));
});

test('the release that began the major is asked beside the last one, each with what the changelog tells since', async () => {
    const [last, first] = ['v1.0.1', 'v1.0.0'].map((tag) => [`the clients of ${tag} on this tree's server`, `this tree's clients on the server of ${tag}`]) as [string[], string[]];
    const release = (number: string, changelog: string): Readonly<Record<string, string>> => ({ ...Object.fromEntries(['package.json', 'package-lock.json', 'apps/cli/src/main.ts', 'tools/clients/version.test.ts'].map((path) => [path, OLDER[path]!.replaceAll(/1(\\?)\.0(\\?)\.0/g, number.replaceAll('.', '$1.'))])), 'CHANGELOG.md': `# Changelog\n\n${changelog}## [1.0.0]\n\n- One thing.\n` });
    const more = { 'services/core/src/server.ts': OLDER['services/core/src/server.ts']!.replace('{ state: \'done\' }', '{ state: \'done\', more: 1 }'), 'packages/sdk/src/index.ts': OLDER['packages/sdk/src/index.ts']!.replace('Object.keys(body).join() !== \'state\'', 'body.state === undefined') };
    const accepted = [{ lesson: `${first[0]}: tools/clients/job.test.ts:5: a job > is read whole`, says: ['response_invalid'], changelog: 'A job says one thing more.' }];
    const found = await ran({}, { ...release('1.0.2-dev', '## [Unreleased]\n\n## [1.0.1]\n\n- A job says one thing more.\n\n'), 'tools/release/clients/accepted.json': JSON.stringify(accepted) }, { between: { ...release('1.0.1', '## [1.0.1]\n\n- A job says one thing more.\n\n'), ...more } });
    assert.deepEqual([problems(found), found.exit], [[], 0], found.said);
    assert.deepEqual(found.said.split('\n').filter((line) => / lessons ran in /.test(line)).map((line) => line.replace(/: \d.*/, '')), [...last, ...first]);
});

test('a run told to stop, or one of whose ways is killed, ends all it started at once, and says nothing of the two', async () => {
    // It ends as it is ended, and never by itself. No witness is in what it starts: one in its group, with an environment of its own; and two on
    // terminals of their own, as the CLI's lessons start gb, deaf to the end of theirs: one in its environment, one in another, its home there.
    const waits = {
        'tools/clients/deaf.ts': 'import { renameSync, writeFileSync } from \'node:fs\'; process.on(\'SIGHUP\', () => {}); setInterval(() => {}, 1_000); const to = String(process.argv[2]); writeFileSync(`${to}~`, String(process.pid)); renameSync(`${to}~`, to);',
        'tools/clients/waits.test.ts': suite('import { spawn } from \'node:child_process\';', 'import { existsSync, writeFileSync } from \'node:fs\';', 'import { tmpdir } from \'node:os\';', 'import { join } from \'node:path\';', `test('waits', async (t) => {
            const [group, environment, home] = ${JSON.stringify(CHILDREN)}.map((child) => join(tmpdir(), child));
            writeFileSync(group, String(spawn(process.execPath, ['-e', 'setInterval(() => {}, 1_000)'], { env: {} }).pid));
            for (const [file, env] of [[environment, process.env], [home, { HOME: tmpdir(), PATH: process.env.PATH }]]) {
                const deaf = [process.execPath, join(import.meta.dirname, 'deaf.ts'), file];
                spawn('script', process.platform === 'darwin' ? ['-q', '/dev/null', ...deaf] : ['-q', '-e', '-c', deaf.join(' '), '/dev/null'], { env, stdio: 'ignore' });
            }
            const waited = (until) => new Promise((resolve) => { const each = setInterval(() => { if (until()) { clearInterval(each); resolve(); } }, 10); });
            await waited(() => existsSync(environment) && existsSync(home)); await on(t); await waited(() => false);
        });`),
    };
    const until = (seen: readonly Seen[]): boolean => ['00', '01'].every((way) => seen.some(({ program, opened }) => opened !== undefined && program.endsWith(`/${way}/tree/tools/clients/waits.test.ts`)));
    for (const [around, said] of [
        [{ until }, /^release-clients: stopped before its end: nothing is said of the two$/m],
        [{ until, killed: ({ program }: Seen) => program.endsWith('/way.ts') }, new RegExp(`^release-clients: ${FORTH}: its run ended with no account$`, 'm')],
    ] as const) {
        const found = await ran(waits, {}, around);
        assert.match(found.said, said);
        assert.deepEqual([found.exit, found.asked], [1, [['free', 0], ['left', 2]]], found.said);
        const left = found.processes.filter(lives);
        for (const pid of left) process.kill(pid, 'SIGKILL');
        assert.deepEqual([found.processes.length > 10, left], [true, []]);
    }
    assert.equal((await ran({}, {}, { signalled: true })).said, 'release-clients: stopped before its end: nothing is said of the two');
});

test('a way killed as npm installs its packages leaves no npm', async () => {
    // What npm asks for its package: it takes the call, and answers nothing.
    let calls = 0;
    const registry = createServer(() => { calls += 1; }).listen(0, '127.0.0.1');
    await once(registry, 'listening');
    const [name, version] = ['a-package', '1.0.0'];
    const asked = { version, resolved: `http://127.0.0.1:${(registry.address() as AddressInfo).port}/a-package.tgz`, integrity: `sha512-${Buffer.alloc(64).toString('base64')}` };
    const root = { name: 'a-product', version, dependencies: { [name]: version } };
    const npms: number[] = [];
    try {
        const found = await ran({ 'package.json': JSON.stringify({ ...root, type: 'module' }), 'package-lock.json': JSON.stringify({ name: root.name, version, lockfileVersion: 3, packages: { '': root, [`node_modules/${name}`]: asked } }), 'services/masker/src/server.ts': server('response.end();') }, {}, {
            until: (seen) => {
                if (calls < 2) return false;
                const ways = new Set(seen.filter(({ program }) => program.endsWith('/way.ts')).map(({ pid }) => pid));
                for (const line of execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).split('\n')) {
                    const [pid, parent] = line.trim().split(/ +/).map(Number) as [number, number];
                    if (ways.has(parent)) npms.push(pid);
                }
                return true;
            },
            killed: ({ program }) => program.endsWith('/way.ts'),
        });
        assert.match(found.said, /its run ended with no account$/m);
        assert.deepEqual([npms.length, npms.filter(lives)], [2, []]);
    } finally {
        for (const pid of npms) if (lives(pid)) process.kill(pid, 'SIGKILL');
        registry.close();
    }
});

test('what a run leaves whose keeper is gone is taken away: a way has the time to end by itself, what said itself there is ended, what is another\'s stays, and what stays of its own is said', async (t) => {
    const root = realpathSync(mkdtempSync('/tmp/gb-small-'));
    const [folder, ended] = [join(root, 'run'), join(root, 'ended')];
    const all: ChildProcess[] = [];
    // Each in another run's environment, by which none of them is this one's.
    const env = { ...process.env, HOME: join(root, 'another', 'tmp'), TMPDIR: join(root, 'another', 'tmp') };
    const started = async (...given: readonly string[]) => {
        const one = spawn(process.execPath, given, { stdio: 'ignore', env });
        all.push(one);
        const exit = once(one, 'exit');
        await once(one, 'spawn');
        return { one, exit };
    };
    /** Said in a way's file, before a line that a process killed as it writes leaves in part; a program of no name as it is. */
    const said = (...lines: ReadonlyArray<readonly [ChildProcess, string]>): void => {
        mkdirSync(join(folder, '00'), { recursive: true });
        writeFileSync(join(folder, '00', 'seen'), `${lines.map(([{ pid }, program]) => `${JSON.stringify({ pid, program: program && join(root, program) })}\n`).join('')}{"pid":`);
    };
    /** How one ended, or that it did not, where nothing ends it. */
    const end = (exit: Promise<unknown>): Promise<unknown> => Promise.race([exit, after(10_000, 'it runs still', { ref: false })]);
    try {
        writeFileSync(join(root, 'way.ts'), 'import { writeFileSync } from \'node:fs\'; setTimeout(() => writeFileSync(String(process.argv[3]), \'\'), 700);');
        writeFileSync(join(root, 'stays.ts'), 'setInterval(() => {}, 1_000);');
        const stays = () => started(join(root, 'stays.ts'), join(folder, '00', 'seen'));
        // One that is the run's; one with the same file of its folder, of which the run says nothing; and two under numbers the run said, one of a
        // program that has ended, the other of none.
        const [way, its, reader, later, nameless] = [await started(join(root, 'way.ts'), join(folder, '00', 'order'), ended), await stays(), await stays(), await stays(), await stays()];
        said([its.one, 'stays.ts'], [later.one, 'ended.test.ts'], [nameless.one, '']);
        assert.deepEqual(await swept(folder, () => null), []);
        assert.deepEqual([existsSync(ended), existsSync(folder), await way.exit, await end(its.exit)], [true, false, [0, null], [null, 'SIGKILL']]);
        for (const { one, exit } of [reader, later, nameless]) {
            one.kill();
            assert.deepEqual(await exit, [null, 'SIGTERM'], 'it is there still, until the lesson ends it');
        }
        const { one } = await stays();
        said([one, 'stays.ts']);
        t.mock.method(process, 'kill', () => true);
        assert.deepEqual(await swept(folder, () => null, 300), [`its processes ${one.pid} have not ended`]);
    } finally {
        for (const one of all) one.kill('SIGKILL');
        rmSync(root, { recursive: true, force: true });
    }
});

test('a suite\'s process stays a while past its end, for whoever looks for it by its number, and that of no other program', () => {
    const root = realpathSync(mkdtempSync('/tmp/gb-small-'));
    /** How long after its last word a program of this name ended, told to stay so long. */
    const stayed = (name: string, staysMs?: number): number => {
        writeFileSync(join(root, name), 'process.stdout.write(String(Date.now()));');
        const env = { ...process.env, [SEEN_FILE]: join(root, 'seen'), [STAYS]: staysMs === undefined ? undefined : String(staysMs) };
        const last = execFileSync(process.execPath, [`--require=${join(import.meta.dirname, 'witness.ts')}`, join(root, name)], { env, encoding: 'utf8', timeout: 60_000 });
        return Date.now() - Number(last);
    };
    try {
        assert.ok(stayed('one.test.ts', 700) >= 700);
        for (const [name, staysMs] of [['one.test.ts', undefined], ['main.ts', 300_000]] as const) stayed(name, staysMs);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a cluster that is not free stops it before anything is taken out', async () => {
    const found = await ran({}, {}, { free: 'the cluster holds database another' });
    assert.deepEqual([found.said, found.exit, found.asked], ['release-clients: the cluster holds database another', 1, [['free', 0]]]);
});

test('a tree whose packages are not installed is refused, and so is a green run that leaves something behind it', async () => {
    const bare = await ran({}, {}, { installed: false });
    assert.deepEqual([bare.said, bare.exit], ['release-clients: this tree\'s packages are not installed: npm ci', 1]);
    const found = await ran({}, {}, { left: 'the cluster still holds database a' });
    assert.deepEqual([problems(found), found.exit, found.said.split('\n').slice(-2)], [[], 1, ['release-clients: 0 problem(s)', 'release-clients: left behind: the cluster still holds database a']]);
    assert.doesNotMatch(found.said, /not run/, 'every suite of that release puts a client before a server');
});
