// What the CI, the images' builds and their scripts fetch by curl, each file held to its sha256: a connection refused, cut or reset, and a
// server that takes one and says nothing, are tried again for some two minutes, so that a server's bad moment neither turns a run red nor holds
// it; and an answer that will not change, a page that says the file is not there or another file under its name, is refused at once, its status
// said.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer, type ServerResponse } from 'node:http';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import { within } from '../tests/testing/within.ts';
import { treeOf } from './places.ts';

const REPO = join(import.meta.dirname, '../..');

/** The one form of a download. A server that says nothing for thirty seconds is given up: in the handshake by the first option, after it by the
 * two others, which leave alone a line that is slow and still brings something. */
const GIVEN_UP = '--connect-timeout 30 --speed-limit 1 --speed-time 30';
/** Then it is tried again: 1, 2, 4 ... 64 seconds between its eight tries, 127 in all; past two minutes no wait for another one begins. */
const TRIED = '--retry 7 --retry-all-errors --retry-max-time 120';
const READ = /^\.github\/workflows\/|(?:^|\/|\.)Dockerfile$|\.sh$/;

interface Download { readonly path: string; readonly what: string; readonly to: string }

/** The files fetched by curl, each command whole: what it writes, and what is wrong with how it fetches it. */
function downloadsOf(tree: ReadonlyMap<string, string>): { found: Download[]; findings: string[] } {
    const found: Download[] = [];
    const findings: string[] = [];
    for (const [path, text] of tree) {
        if (!READ.test(path)) continue;
        const commands = text.replace(/\\\n\s*/g, ' ').replace(/^\s*#.*$/gm, '');
        for (const m of commands.matchAll(/(?<![\w/-])curl (?:"[^"]*"|'[^']*'|[^"'|&;)\n])*/g)) {
            const [command] = m;
            const to = /\s(?:-o|--output)\s+(\S+)/.exec(command)?.[1];
            if (to === undefined || to === '/dev/null') continue;
            found.push({ path, what: command, to });
            if (!command.includes(` ${GIVEN_UP} `)) findings.push(`${path}: held by a server that says nothing: ${command}`);
            if (!command.includes(` ${TRIED} `)) findings.push(`${path}: not tried again for two minutes: ${command}`);
            // With it, a page that says the file is not there is a failure like a cut connection, and waited for as long.
            if (/\s(?:-[a-zA-Z]*f[a-zA-Z]*|--fail\S*)(?=\s)/.test(command)) findings.push(`${path}: a page that says the file is not there is waited for as a cut connection is: ${command}`);
            // Without it, that page is what was fetched: nothing may read the file before its digest is taken.
            const next = commands.slice(m.index + command.length).split('\n').slice(0, 2).join('\n');
            const file = to.replaceAll('"', '');
            const checked = (/^\s*(?:&&)?\s*echo "([0-9a-f]{64}) {2}([^"]+)" \| sha256sum -c -/.exec(next)?.[2] ?? /^.*\n\s*actual=\$\(digest "(\$\d)"\)$/.exec(next)?.[1]) === file;
            if (!checked) findings.push(`${path}: what it fetched is not held to its sha256 at once: ${command}`);
        }
    }
    return { found, findings };
}

test('each download by curl of the CI, the images and their scripts gives up a server that says nothing, is tried again for two minutes, is told from a page that says the file is not there, and is held to its sha256 at once', () => {
    const tree = treeOf(REPO);
    const { found, findings } = downloadsOf(tree);
    assert.deepEqual(findings, []);
    assert.deepEqual(found.map(({ path, to }) => [path, to]), [['.github/workflows/ci.yml', '"$RUNNER_TEMP/uv.tar.gz"'], ['.github/workflows/release.yml', '"$RUNNER_TEMP/uv.tar.gz"'], ['deploy/images/pooler/Dockerfile', 'pgbouncer.tar.gz'], ['tools/db/textsearch.sh', '"$2"']]);
    const [ci, , pooler, script] = found.map(({ path }) => path) as [string, string, string, string];
    for (const [path, was, put, said] of [
        [ci, '--connect-timeout 30 ', '', 'held by a server that says nothing'], [pooler, ' --speed-limit 1 --speed-time 30', '', 'held by a server that says nothing'],
        [script, '--speed-time 30', '--speed-time 300', 'held by a server that says nothing'],
        [ci, `${TRIED} `, '', 'not tried again for two minutes'], [pooler, '--retry 7', '--retry 3', 'not tried again for two minutes'], [script, ' --retry-all-errors', '', 'not tried again for two minutes'],
        [script, '--retry-max-time 120', '--retry-max-time 5', 'not tried again for two minutes'],
        [ci, 'curl -sSL', 'curl -sSfL', 'a page that says the file is not there is waited for as a cut connection is'], [pooler, 'curl -sSL', 'curl -sSL --fail', 'a page that says the file is not there is waited for as a cut connection is'],
        [ci, 'linux-gnu.tar.gz\n          echo "', 'linux-gnu.tar.gz\n          tar -xzf "$RUNNER_TEMP/uv.tar.gz"\n          echo "', 'what it fetched is not held to its sha256 at once'],
        [pooler, '  pgbouncer.tar.gz" | sha256sum', '  another.tar.gz" | sha256sum', 'what it fetched is not held to its sha256 at once'],
        [script, '  actual=$(digest "$2")\n', '', 'what it fetched is not held to its sha256 at once'],
    ] as const) {
        assert.ok(tree.get(path)!.includes(was), `the control: ${was}`);
        const changed = downloadsOf(new Map([[path, tree.get(path)!.replace(was, () => put)]])).findings;
        assert.deepEqual([changed.length, changed[0]?.startsWith(`${path}: ${said}: curl `)], [1, true], `${put}: ${changed.join('\n')}`);
    }
    // A new file is read the day it is written.
    assert.equal(downloadsOf(new Map([['tools/new.sh', 'curl -sSfL -o new.tar.gz https://a.test/new.tar.gz\n']])).findings.length, 4);
});

/** What a server of these lessons answers, by the words of the address: its first request the first word, each one after it the next, or the last again. */
const ANSWERS: Readonly<Record<string, (response: ServerResponse, archive: Buffer) => void>> = {
    whole: (response, archive) => { response.writeHead(200, { 'Content-Length': archive.length }).end(archive); },
    absent: (response) => { response.writeHead(404).end('not here'); },
    another: (response) => { response.writeHead(200).end('another file'); },
    busy: (response) => { response.writeHead(503).end('busy'); },
    reset: (response) => { response.socket!.resetAndDestroy(); },
    cut: (response, archive) => { response.writeHead(200, { 'Content-Length': archive.length }).write(archive.subarray(0, 50), () => setTimeout(() => response.socket!.destroy(), 20)); },
    silent: () => {},
    stopped: (response, archive) => { response.writeHead(200, { 'Content-Length': archive.length }).write(archive.subarray(0, 50)); },
    slow: (response, archive) => {
        const some = Math.ceil(archive.length / 35);
        const bring = (from: number): void => {
            if (from >= archive.length) { response.end(); return; }
            response.write(archive.subarray(from, from + some));
            setTimeout(bring, 200, from + some);
        };
        response.writeHead(200, { 'Content-Length': archive.length });
        bring(0);
    },
};

const listen = (server: Server, port = 0) => new Promise<number>((resolve) => { server.listen(port, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)); });

/** The script itself, its archive invented and the program that builds it a stand-in, beside a server that answers by ANSWERS. */
function beside(t: TestContext) {
    const dir = mkdtempSync(join(tmpdir(), 'downloads-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, 'pg_textsearch-1'));
    writeFileSync(join(dir, 'pg_textsearch-1/Makefile'), 'invented\n'.repeat(10_000));
    assert.equal(spawnSync('tar', ['-czf', 'archive.tar.gz', 'pg_textsearch-1'], { cwd: dir }).status, 0);
    const archive = readFileSync(join(dir, 'archive.tar.gz'));
    mkdirSync(join(dir, 'bin'));
    writeFileSync(join(dir, 'bin/make'), '#!/bin/sh\necho "$*" >> "$CASE/made"\n', { mode: 0o755 });
    writeFileSync(join(dir, 'pg_config'), '#!/bin/sh\necho invented\n', { mode: 0o755 });
    const script = readFileSync(join(REPO, 'tools/db/textsearch.sh'), 'utf8').replace(/^SHA256=.*$/m, `SHA256=${createHash('sha256').update(archive).digest('hex')}`);

    const asked = new Map<string, number>();
    const server = createHttpServer((request, response) => {
        const words = request.url!.split('/').slice(1);
        const before = asked.get(request.url!) ?? 0;
        asked.set(request.url!, before + 1);
        ANSWERS[words[Math.min(before, words.length - 1)]!]!(response, archive);
    });
    t.after(() => { server.close(); server.closeAllConnections(); });

    /** The script as `text` has it, told to fetch from `url`: how it ended, and whether it built. `hears` is given what it says as it says it. */
    const fetches = (url: string, text: (script: string) => string = (as) => as, hears: (stderr: string) => void = () => {}) =>
        new Promise<{ code: number | null; stderr: string; made: boolean }>((resolve) => {
            const own = mkdtempSync(join(dir, 'case-'));
            writeFileSync(join(own, 'textsearch.sh'), text(script).replace(/^URL=.*$/m, `URL=${url}`));
            const child = spawn('/bin/sh', ['textsearch.sh', 'prefix', join(dir, 'pg_config')], { cwd: own, env: { PATH: `${join(dir, 'bin')}:${process.env['PATH']}`, CASE: own, TMPDIR: own }, stdio: ['ignore', 'ignore', 'pipe'] });
            t.after(() => child.kill('SIGKILL'));
            let stderr = '';
            child.stderr.setEncoding('utf8').on('data', (said: string) => { stderr += said; hears(stderr); });
            child.on('close', (code) => resolve({ code, stderr, made: existsSync(join(own, 'made')) }));
        });
    return { server, fetches, asked: (url: string) => asked.get(new URL(url).pathname) ?? 0 };
}

// @lesson -- red with curl's --retry alone, which answers a server that says it is busy and no connection cut: one cut connection of an
// archive's download was a red run of the whole CI.
test('a download cut once, reset once, refused at first or answered busy is made again; a page that says the file is not there, and another file, are refused at once, the status said', async (t) => {
    const { server, fetches, asked } = beside(t);
    const address = `http://127.0.0.1:${await listen(server)}`;
    await Promise.all(['whole', 'cut/whole', 'reset/whole', 'busy/whole'].map(async (words) => {
        const url = `${address}/${words}`;
        const { code, stderr, made } = await fetches(url);
        assert.deepEqual([code, asked(url), made], [0, words.split('/').length, true], `${words}: ${stderr}`);
    }));
    await Promise.all(([['absent', 404], ['another', 200]] as const).map(async ([word, status]) => {
        const url = `${address}/${word}`;
        const { code, stderr, made } = await fetches(url);
        assert.deepEqual([code, asked(url), made], [1, 1, false], `${word}: asked once, and nothing built`);
        assert.equal(stderr.replace(/[0-9a-f]{64}/g, '<sha256>'), `${url}: answered HTTP ${status} with a file of sha256 <sha256>, where <sha256> is pinned\n`);
    }));
    // Refused for good: said as such, and nothing built. One try more alone, where the script's own seven take two minutes.
    const { port } = server.address() as AddressInfo;
    await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
    const url = `${address}/whole`;
    const never = await fetches(url, (script) => script.replace('--retry 7', '--retry 1'));
    assert.deepEqual([never.code, never.made, never.stderr.trimEnd().split('\n').at(-1)], [1, false, `${url}: not fetched, tried for two minutes`], never.stderr);
    // Refused at first: the server listens there once curl has said so.
    let refused = (): void => {};
    const first = new Promise<void>((resolve) => { refused = resolve; });
    const waiting = fetches(url, undefined, (stderr) => { if (/^curl: \(7\) /m.test(stderr)) refused(); });
    await Promise.race([first, waiting]);
    await listen(server, port);
    const { code, stderr, made } = await waiting;
    assert.deepEqual([code, made, /^curl: \(7\) /m.test(stderr)], [0, true, true], stderr);
});

// @lesson -- red without the options that give up a server that says nothing: curl waits on it for ever once the handshake is made, and for
// five minutes in it. The script's thirty seconds are one here; for the slow line, which goes on for seven, they are five.
test('a server that takes the connection and says nothing, before its first byte, after some of the file or in the handshake, is given up and asked again; a slow line is not cut', async (t) => {
    const { server, fetches, asked } = beside(t);
    const address = `http://127.0.0.1:${await listen(server)}`;
    // Over https, a server that answers nothing to any connection it takes, not even its part of the handshake.
    let taken = 0;
    const mute = createServer((socket) => { taken++; socket.on('error', () => {}); t.after(() => socket.destroy()); });
    t.after(() => mute.close());
    const handshake = `https://127.0.0.1:${await listen(mute)}/whole`;
    const soon = async (url: string, seconds: string, text: (script: string) => string = (as) => as) => {
        const came = await within(fetches(url, (script) => text(script.replace(GIVEN_UP, GIVEN_UP.replaceAll('30', seconds)))), 40_000, null);
        return came === null ? 'still waiting after forty seconds' : { code: came.code, made: came.made, said: [...new Set(came.stderr.trimEnd().split('\n').map((line) => /^curl: \(\d+\)/.exec(line)?.[0] ?? line))] };
    };
    const [silent, stopped, never, slow] = await Promise.all([
        soon(`${address}/silent/whole`, '1'), soon(`${address}/stopped/whole`, '1'), soon(handshake, '1', (script) => script.replace('--retry 7', '--retry 1')), soon(`${address}/slow`, '5'),
    ]);
    const given = { code: 0, made: true, said: ['curl: (28)'] };
    assert.deepEqual({ silent, stopped, never, slow }, { silent: given, stopped: given, never: { code: 1, made: false, said: ['curl: (28)', `${handshake}: not fetched, tried for two minutes`] }, slow: { code: 0, made: true, said: [''] } });
    assert.deepEqual([asked(`${address}/silent/whole`) > 1, asked(`${address}/stopped/whole`) > 1, taken, asked(`${address}/slow`)], [true, true, 2, 1], 'each asked again, and the slow one once');
});
