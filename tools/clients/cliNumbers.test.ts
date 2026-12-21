// The CLI's one reader of a number on its line (apps/cli/src/args.ts, valueOf), which every flag of an integer goes through -- a page's
// limit, a generation, a zone, a key's overlap --: a text empty after its trim, every white space and line end Number reads as 0, is
// refused as the line, by its flag, before any request; a number written with spaces around it stays the number written.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { exportClientKey, generateClientKey } from '../../packages/client/src/index.ts';
import { GenesysBrainError, OPERATIONS, type ClientOperation, type OperationId } from '../../packages/sdk/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { valueOf } from '../../apps/cli/src/args.ts';
import { PATTERNS, flagsOf } from '../../apps/cli/src/context.ts';
import { ownFlags } from '../../apps/cli/src/main.ts';
import { GB_ENTRY } from './testing/world.ts';

/** The empty text, and every white space and line end ECMAScript's StringToNumber skips, alone and in a run: each reads as 0. */
const BLANKS = ['', ' ', '\t', '\n', '\r', '\u000b', '\u000c', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', '　', '﻿', ' \t　 '];

/** The type a schema declares at its top, null aside. */
const typeOf = (schema: unknown): unknown => {
    const type = (schema as { readonly type?: unknown } | null)?.type;
    return Array.isArray(type) ? type.find((t) => t !== 'null') : type;
};

const refusedAsNumber = (flag: string) => (error: unknown) => error instanceof GenesysBrainError && error.code === 'usage' && error.detail === `--${flag} is a number`;

// @lesson -- red with a number's text empty after its trim read as Number reads it (apps/cli/src/args.ts, valueOf): `--generation ' '`
// sent 0, the generation of none published; `--zone ' '` sent UTC; `--overlap-seconds ' '` ended the key replaced at once.
test('@lesson every flag of an integer, of every command, refuses a text empty after its trim, each white space and line end Number reads as 0, by its name; 0 and a number with spaces around it read as written', () => {
    const flags: string[] = [];
    for (const pattern of PATTERNS) {
        const operation = OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation;
        for (const [flag, spec] of flagsOf(operation, ownFlags(pattern))) {
            const input = typeof spec.input === 'string' ? operation.inputs.find((i) => i.name === spec.input) : undefined;
            if (input === undefined || (typeOf(input.schema) !== 'integer' && typeOf(input.schema) !== 'number')) continue;
            flags.push(`${pattern.view.command} --${flag}`);
            for (const blank of BLANKS) assert.throws(() => valueOf(flag, input, blank), refusedAsNumber(flag), `${pattern.view.command} --${flag} ${JSON.stringify(blank)}`);
            assert.deepEqual([valueOf(flag, input, '0'), valueOf(flag, input, ' 7 '), valueOf(flag, input, '\t12\n')], [0, 7, 12], `${pattern.view.command} --${flag}: the control`);
        }
    }
    for (const flag of ['gb chat send --zone', 'gb erasures confirm <identity> --generation', 'gb keys create --overlap-seconds', 'gb identities list --limit']) {
        assert.ok(flags.includes(flag), `${flag}, among the ${flags.length} read: ${flags.join(', ')}`);
    }
});

// @lesson -- red with `--zone ' '` read as 0 (apps/cli/src/args.ts, valueOf): the turn went on to its request, its zone UTC.
test('@lesson `gb chat send --zone \' \'` is refused as its line, exit 2, before any request; the control, a zone of a number, goes on to its request', async (t) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-numbers-')));
    chmodSync(dir, 0o700);
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const work = join(dir, 'work');
    mkdirSync(work);
    const anchor = join(dir, 'TEST-anchor.json');
    writeFileSync(anchor, JSON.stringify(mintTestAnchor().spec), { mode: 0o600 });
    // The core's place: a loopback that counts what reaches it and answers none of it as the core would.
    let requests = 0;
    const core = createServer((request, response) => {
        requests += 1;
        request.resume();
        response.writeHead(503, { 'content-type': 'text/plain' }).end('TEST');
    });
    await new Promise<void>((resolve) => core.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>((resolve) => core.close(() => resolve())));
    const env = {
        HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_STATE_HOME: join(dir, 'state'), PATH: '/usr/bin:/bin', TZ: 'UTC',
        GB_API_KEY: `gbk_${'T'.repeat(43)}`, GB_CLIENT_KEY: await exportClientKey(await generateClientKey({ extractable: true })),
    };
    // A process of its own, never one that holds this one's loop, which the loopback answers on.
    const gb = (args: readonly string[]) => new Promise<{ readonly status: number | null; readonly stdout: string; readonly stderr: string }>((resolve, reject) => {
        const child = spawn(process.execPath, [GB_ENTRY, '--no-retry', ...args], { cwd: work, env, stdio: ['pipe', 'pipe', 'pipe'] });
        let [stdout, stderr] = ['', ''];
        child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
        child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
        child.on('error', reject).on('close', (status) => resolve({ status, stdout, stderr }));
        t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
        child.stdin.end('TEST: a turn.');
    });
    const added = await gb(['profile', 'add', 'TEST', '--endpoint', 'https://test.example', '--environment', 'dev', '--issuer', 'https://idp.test.example', '--client-id', 'TEST',
        '--anchor', anchor, '--connect', `http://127.0.0.1:${(core.address() as AddressInfo).port}`]);
    assert.equal(added.status, 0, added.stdout + added.stderr);
    const turn = ['chat', 'send', `conv_${'0'.repeat(24)}`, '--project', projectIdOf('TEST'), '--space', spaceIdOf('TEST'), '--file', '-', '--want', 'rows'];
    for (const zone of [' ', ' ', '　']) {
        const refused = await gb([...turn, '--zone', zone]);
        const problem = JSON.parse(refused.stdout) as { readonly code?: string; readonly detail?: string };
        assert.deepEqual([refused.status, problem.code, problem.detail, requests], [2, 'usage', '--zone is a number', 0], `--zone ${JSON.stringify(zone)}: ${refused.stdout}${refused.stderr}`);
    }
    const control = await gb([...turn, '--zone', '540']);
    assert.ok(control.status !== 0 && requests > 0, `the control: a zone of a number goes on to its request: ${control.stdout}${control.stderr}`);
});
