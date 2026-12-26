// What the CI, the images' builds and their scripts fetch by curl, each file held to its sha256: a connection refused, cut or reset is tried
// again for some two minutes, so that a server's bad moment turns no run red; and an answer that will not change, a page that says the file is
// not there or another file under its name, is refused at once, its status said.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { treeOf } from './places.ts';

const REPO = join(import.meta.dirname, '../..');

/** The one form of a download: 1, 2, 4 ... 64 seconds between its eight tries, 127 in all, none begun past two minutes. */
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

test('every file the CI, the images and their scripts fetch by curl is tried again for two minutes, told from a page that says it is not there, and held to its sha256 at once', () => {
    const tree = treeOf(REPO);
    const { found, findings } = downloadsOf(tree);
    assert.deepEqual(findings, []);
    assert.deepEqual(found.map(({ path, to }) => [path, to]), [['.github/workflows/ci.yml', '"$RUNNER_TEMP/uv.tar.gz"'], ['deploy/images/pooler/Dockerfile', 'pgbouncer.tar.gz'], ['tools/db/textsearch.sh', '"$2"']]);
    const [ci, pooler, script] = found.map(({ path }) => path) as [string, string, string];
    for (const [path, was, put, said] of [
        [ci, `${TRIED} `, '', 'not tried again for two minutes'], [pooler, '--retry 7', '--retry 3', 'not tried again for two minutes'], [script, ' --retry-all-errors', '', 'not tried again for two minutes'],
        [script, '--retry-max-time 120', '--retry-max-time 5', 'not tried again for two minutes'],
        [ci, 'curl -sSL', 'curl -sSfL', 'a page that says the file is not there is waited for as a cut connection is'], [pooler, 'curl -sSL', 'curl -sSL --fail', 'a page that says the file is not there is waited for as a cut connection is'],
        [ci, '          echo "f68d291c', '          tar -xzf "$RUNNER_TEMP/uv.tar.gz"\n          echo "f68d291c', 'what it fetched is not held to its sha256 at once'],
        [pooler, '  pgbouncer.tar.gz" | sha256sum', '  another.tar.gz" | sha256sum', 'what it fetched is not held to its sha256 at once'],
        [script, '  actual=$(digest "$2")\n', '', 'what it fetched is not held to its sha256 at once'],
    ] as const) {
        assert.ok(tree.get(path)!.includes(was), `the control: ${was}`);
        const changed = downloadsOf(new Map([[path, tree.get(path)!.replace(was, () => put)]])).findings;
        assert.deepEqual([changed.length, changed[0]?.startsWith(`${path}: ${said}: curl `)], [1, true], `${put}: ${changed.join('\n')}`);
    }
    // A new file is read the day it is written.
    assert.equal(downloadsOf(new Map([['tools/new.sh', 'curl -sSfL -o new.tar.gz https://a.test/new.tar.gz\n']])).findings.length, 3);
});

// @lesson -- red with curl's --retry alone, which answers a server that says it is busy and no connection cut: one cut connection of an
// archive's download was a red run of the whole CI. The script itself, on a server of the lesson's, whose archive is invented; the one that
// builds it, a stand-in.
test('a download cut once, reset once, refused at first or answered busy is made again; a page that says the file is not there, and another file, are refused at once, the status said', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'downloads-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, 'pg_textsearch-1'));
    writeFileSync(join(dir, 'pg_textsearch-1/Makefile'), 'invented\n'.repeat(10_000));
    assert.equal(spawnSync('tar', ['-czf', 'archive.tar.gz', 'pg_textsearch-1'], { cwd: dir }).status, 0);
    const archive = readFileSync(join(dir, 'archive.tar.gz'));
    mkdirSync(join(dir, 'bin'));
    writeFileSync(join(dir, 'bin/make'), '#!/bin/sh\necho "$*" >> "$CASE/made"\n', { mode: 0o755 });
    writeFileSync(join(dir, 'pg_config'), '#!/bin/sh\necho invented\n', { mode: 0o755 });
    const script = readFileSync(join(REPO, 'tools/db/textsearch.sh'), 'utf8');

    let asked = 0;
    let first: 'cut' | 'reset' | 'busy' | 'none' = 'none';
    let later: 'whole' | 'absent' | 'another' = 'whole';
    const server: Server = createServer((request, response) => {
        asked++;
        const answer = (status: number, body: Buffer | string): void => { response.writeHead(status, { 'Content-Length': Buffer.byteLength(body) }).end(body); };
        if (asked === 1 && first === 'reset') { request.socket.resetAndDestroy(); return; }
        if (asked === 1 && first === 'busy') { answer(503, 'busy'); return; }
        if (asked === 1 && first === 'cut') { response.writeHead(200, { 'Content-Length': archive.length }); response.write(archive.subarray(0, 50), () => setTimeout(() => request.socket.destroy(), 20)); return; }
        if (later === 'absent') answer(404, 'not here');
        else answer(200, later === 'whole' ? archive : 'another file');
    });
    const listen = (port: number) => new Promise<number>((resolve) => { server.listen(port, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)); });
    const port = await listen(0);
    t.after(() => server.close());
    writeFileSync(join(dir, 'textsearch.sh'), script.replace(/^URL=.*$/m, `URL=http://127.0.0.1:${port}/archive.tar.gz`).replace(/^SHA256=.*$/m, `SHA256=${createHash('sha256').update(archive).digest('hex')}`));
    const fetched = (what: typeof first, then: typeof later) => new Promise<{ code: number | null; stderr: string; asked: number; made: boolean }>((resolve) => {
        [asked, first, later] = [0, what, then];
        rmSync(join(dir, 'made'), { force: true });
        const child = spawn('/bin/sh', ['textsearch.sh', 'prefix', join(dir, 'pg_config')], { cwd: dir, env: { PATH: `${join(dir, 'bin')}:${process.env['PATH']}`, CASE: dir, TMPDIR: dir }, stdio: ['ignore', 'ignore', 'pipe'] });
        let stderr = '';
        child.stderr.setEncoding('utf8').on('data', (text: string) => { stderr += text; });
        child.on('close', (code) => resolve({ code, stderr, asked, made: spawnSync('test', ['-s', join(dir, 'made')]).status === 0 }));
    });
    for (const what of ['none', 'cut', 'reset', 'busy'] as const) {
        const { code, stderr, asked: times, made } = await fetched(what, 'whole');
        assert.deepEqual([code, times, made], [0, what === 'none' ? 1 : 2, true], `${what}: ${stderr}`);
    }
    for (const [then, status] of [['absent', 404], ['another', 200]] as const) {
        const refused = await fetched('none', then);
        assert.deepEqual([refused.code, refused.asked, refused.made], [1, 1, false], `${then}: asked once, and nothing built`);
        assert.match(refused.stderr, new RegExp(`^http://127\\.0\\.0\\.1:${port}/archive\\.tar\\.gz: answered HTTP ${status} with a file of sha256 [0-9a-f]{64}, where [0-9a-f]{64} is pinned\n$`));
    }
    // Refused at first: nothing listens there until half a second on.
    await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
    // Refused for good: said as such, and nothing built. One try more alone, where the script's own seven take two minutes.
    const own = readFileSync(join(dir, 'textsearch.sh'), 'utf8');
    writeFileSync(join(dir, 'textsearch.sh'), own.replace('--retry 7', '--retry 1'));
    const never = await fetched('none', 'whole');
    assert.deepEqual([never.code, never.made, never.stderr.trimEnd().split('\n').at(-1)], [1, false, `http://127.0.0.1:${port}/archive.tar.gz: not fetched, tried for two minutes`], never.stderr);
    writeFileSync(join(dir, 'textsearch.sh'), own);
    const waiting = fetched('none', 'whole');
    await new Promise((resolve) => { setTimeout(resolve, 500); });
    await listen(port);
    const { code, stderr, made } = await waiting;
    assert.deepEqual([code, made, /Couldn't connect|Failed to connect/.test(stderr)], [0, true, true], stderr);
});
