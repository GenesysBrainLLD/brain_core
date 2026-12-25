// What a core of a later release answers, through this release's CLI and its local MCP: what the real core answered and more, a relay's
// doing (tools/clients/testing/lyingCore.ts) -- members none of this release's schemas name, secrets among them, a job's state it does not
// know, a refusal's action. Each command goes on: the four that make or adopt a credential print what they know and say how much they left
// out, never what; the others hand it on as it came; a refusal keeps its code; a job is waited on while the core asks for another read. And
// who the CLI and the TypeScript SDK say they are, on the lines of the core they call.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { CLI_COMMANDS, MCP_PROTOCOL_VERSION, MCP_TOOLS, RELEASE, type GenesysBrain, type Job } from '../../packages/sdk/src/index.ts';
import { encryptReply } from '../../packages/seal/src/index.ts';
import { resolverOf, validate, type Json } from '../../packages/surface/src/jsonSchema.ts';
import { clientNamed } from '../../packages/surface/src/userAgent.ts';
import type { Context } from '../../apps/cli/src/context.ts';
import { followJob } from '../../apps/cli/src/commands/memories.ts';
import { OUTCOME_IDS } from '../../services/core/src/log/events.ts';
import { guideBlock } from '../deploy/testing/guide.ts';
import { installedByNpm, typescriptPackage } from '../release/packages.ts';
import { LATER_JOBS, guideRuns, heldToTheirEnds, type JobRead } from './testing/guidePrograms.ts';
import { relayOf, type Relayed } from './testing/lyingCore.ts';
import { ok, personMakesAgent, personMakesWorkspace } from './testing/person.ts';
import { GB_ENTRY, PERSON, REPO, clientsWorld, type CliRun, type ClientsWorld } from './testing/world.ts';

const NEXT_STEP = 'gb: next step: bring the CLI to the release the installation runs, the version gb describe prints under info.';
const FORMATS = ['json', 'ndjson', 'text'] as const;

/** A secret as a later release may write one: of an API key's form. */
const secret = (): string => `gbk_${randomBytes(32).toString('base64url')}`;

/**
 * `value` as a later release's core writes it: in each object of it, at any depth, two members no schema of this release names, each a
 * secret or holding one. What it wrote is kept in `wrote`, and how many members in `count`.
 */
function later(value: unknown, added: { count: number; readonly wrote: string[] }): unknown {
    if (Array.isArray(value)) return value.map((item) => later(item, added));
    if (value === null || typeof value !== 'object') return value;
    const [held, beneath] = [secret(), secret()];
    added.count += 2;
    added.wrote.push('laterSecret', 'laterMore', held, beneath);
    return { laterSecret: held, ...Object.fromEntries(Object.entries(value).map(([name, member]) => [name, later(member, added)])), laterMore: { of: [{ secret: beneath }] } };
}

/** The world's CLI on the profile `later`, its connection the relay's. */
async function laterProfile(world: ClientsWorld, url: string): Promise<void> {
    ok(await world.gb(world.profileArgs('later').map((arg) => (arg === world.connect ? url : arg))), 'gb profile add later');
}

/** What a run printed on its stdout, a projection: its members by name, whatever the format. */
const printedIn = (format: typeof FORMATS[number], run: CliRun): Record<string, unknown> => (format === 'text'
    ? Object.fromEntries(run.stdout.trimEnd().split('\n').map((line) => [line.slice(0, line.indexOf(': ')), line.slice(line.indexOf(': ') + 2)])) : JSON.parse(run.stdout) as Record<string, unknown>);

// @lesson -- red with a projection held to its declared stdout closed (apps/cli/src/output.ts, projectionOf): a credential made and stored,
// and the command refused for a member more; or with what it does not know printed, its name or its value, where it may be a secret.
test('@lesson on a core of a later release, gb auth login, keys create, keys adopt and auth edge-token, in each format: the credential stored, the members this CLI knows printed and no other, at any depth; on the stderr how many it left out and what to do, never a name nor a value', async (t) => {
    const world = await clientsWorld(t);
    let added = { count: 0, wrote: [] as string[] };
    const relay = await relayOf(t, world.connect, (answer: Relayed) => {
        if (answer.status !== 201 || !answer.headers['content-type']?.startsWith('application/json')) return answer;
        added = { count: 0, wrote: added.wrote };
        return { ...answer, body: JSON.stringify(later(JSON.parse(answer.body), added)) };
    });
    await personMakesWorkspace(world);
    await laterProfile(world, relay.url);
    const as = ['--profile', 'later'];
    const known = (command: string) => CLI_COMMANDS.find((c) => c.command === command)!.outputs.find((o) => o.status === '201' && o.kind === 'projection')!.stdout as Json;
    /** The run ended well, printed what it knows and no other, and said how many members it left out. */
    const held = (run: CliRun, format: typeof FORMATS[number], command: string, count: number) => {
        const what = `${command}, ${format}`;
        assert.equal(run.status, 0, `${what}: ${run.stdout}${run.stderr}`);
        const printed = printedIn(format, run);
        if (format !== 'text') assert.deepEqual(validate(printed as Json, known(command), resolverOf(known(command))), [], `${what}: the declared stdout, no member more`);
        const names = Object.keys((known(command) as { readonly properties: object }).properties);
        assert.ok(Object.keys(printed).length > 2 && Object.keys(printed).every((name) => names.includes(name)), `${what}: ${Object.keys(printed).join(' ')}`);
        assert.ok(count > 0 && added.wrote.length > 0);
        for (const text of added.wrote) assert.ok(!`${run.stdout}${run.stderr}`.includes(text), `${what}: ${text.slice(0, 4)} printed`);
        const said = run.stderr.split('\n');
        const at = said.indexOf(`gb: ${count} members of the answer left out of what it printed: this CLI does not know them, and what it does not know may be a secret`);
        assert.deepEqual([at >= 0, said[at + 1]], [true, NEXT_STEP], `${what}: ${run.stderr}`);
        return printed;
    };
    const keys: string[] = [];
    for (const format of FORMATS) {
        const to = (name: string) => join(world.home, `${name}-${format}`);
        held(await world.gb([...as, '--format', format, 'auth', 'login', '--out', to('session')]), format, 'gb auth login', added.count);
        const made = await world.gb([...as, '--format', format, '--admin', 'keys', 'create', '--operations', 'ingest', '--out', to('key')]);
        keys.push(String(held(made, format, 'gb keys create', added.count).keyId));
        held(await world.gb([...as, '--format', format, '--admin', 'keys', 'adopt', keys.at(-1)!, '--out', to('adopted')]), format, 'gb keys adopt <keyId>', added.count);
        // The edge's credential comes encrypted for the CLI's reply key: the relay writes the whole answer, the token the lesson's.
        const token = `gbe_${randomBytes(32).toString('base64url')}`;
        const answer = later({ token, audience: 'edge-rest', expiresAt: new Date(world.h.clock.now() + 900_000).toISOString() }, added = { count: 0, wrote: added.wrote });
        relay.answerNext((replyKey, proof) => JSON.stringify({ reply: encryptReply({ replyKey, operationId: 'createEdgeToken', proof, plaintext: JSON.stringify(answer) }) }), 201);
        const edge = await world.gb([...as, '--format', format, 'auth', 'edge-token', '--out', to('edge')], { env: { GB_CREDENTIALS: to('session') } });
        held(edge, format, 'gb auth edge-token', added.count);
        assert.ok(!`${edge.stdout}${edge.stderr}`.includes(token), 'nor the token');
    }
    // The control: this release's core, and nothing left out; the credential the later one made is a credential.
    const own = await world.gb(['auth', 'login', '--out', join(world.home, 'own')]);
    assert.ok(own.status === 0 && !own.stderr.includes('left out'), own.stderr);
    ok(await world.gb(['auth', 'status'], { env: { GB_CREDENTIALS: join(world.home, 'session-json') } }), 'the session stored calls');
});

/** One local MCP server's answers to calls of its tools under the profile `later`, in turn. */
async function mcpCalls(t: TestContext, world: ClientsWorld, env: Readonly<Record<string, string>>, calls: ReadonlyArray<readonly [string, Record<string, unknown>]>) {
    const child = spawn(process.execPath, [GB_ENTRY, '--profile', 'later', 'mcp', 'serve'], { cwd: world.workdir, env: world.env(env) });
    t.after(() => { if (child.exitCode === null) child.kill('SIGKILL'); });
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const closed = new Promise((resolve) => child.once('close', resolve));
    const results: Array<{ readonly isError?: boolean; readonly structuredContent?: unknown; readonly content: ReadonlyArray<{ readonly text: string }> }> = [];
    const _meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    for (const [id, [name, args]] of calls.entries()) {
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { _meta, name, arguments: args } })}\n`);
        const line = await lines.next();
        if (line.done === true) throw new Error('the local MCP ended before its answer');
        results.push((JSON.parse(line.value) as { readonly result: typeof results[number] }).result);
    }
    child.stdin.end();
    await closed;
    return results;
}

// @lesson -- red with an answer, or an MCP tool's output schema, held to this release's members and values (packages/surface/src/opened.ts), or
// a refusal's action it does not know taken for no problem at all (packages/sdk/src/client.ts, problemFault): a later release's core stops
// every program that was not upgraded with it.
test('@lesson on a core of a later release, an answer comes through the CLI and the local MCP as it came, held by the tool\'s output schema; a refusal keeps its code and its issues, an action no table of this release holds is none, and the exit status is its status\'s', async (t) => {
    const world = await clientsWorld(t);
    const added = { count: 0, wrote: [] as string[] };
    let sent: unknown = null;
    const relay = await relayOf(t, world.connect, (answer: Relayed) => {
        if (answer.body === '' || !/^application\/(problem\+)?json/u.test(answer.headers['content-type'] ?? '')) return answer;
        const grown = later(JSON.parse(answer.body), added) as Record<string, unknown>;
        if (answer.status >= 400) Object.assign(grown, { action: 'wait_for_quota', issues: [{ path: '/later', code: 'later_code', since: '1.4' }] });
        else if (typeof grown.state === 'string') grown.state = 'postponed';
        sent = grown;
        return { ...answer, body: JSON.stringify(grown) };
    });
    const { projectId } = await personMakesWorkspace(world);
    await laterProfile(world, relay.url);
    // A key in a file, which either profile calls with.
    const env = { GB_CREDENTIALS: join(world.home, 'key') };
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', env.GB_CREDENTIALS]), 'a key in a file');
    const { jobId } = ok<{ jobId: string }>(await world.gb(['memories', 'ingest', '--content', 'TEST: Ada met Charles in London.'], { env }), 'gb memories ingest');
    const job = await world.gb(['--profile', 'later', 'jobs', 'get', jobId], { env });
    assert.deepEqual(ok(job, 'gb jobs get'), sent);
    assert.equal((sent as { state: string }).state, 'postponed');
    const absent = `job_${'0'.repeat(32)}`;
    const refused = await world.gb(['--profile', 'later', 'jobs', 'get', absent], { env });
    const problem = JSON.parse(refused.stdout) as Record<string, unknown>;
    assert.deepEqual([refused.status, problem.code, problem.action, problem.retryable, problem.issues], [5, 'job_not_found', 'none', false, [{ path: '/later', code: 'later_code', since: '1.4' }]], refused.stdout);
    assert.ok(!('laterSecret' in problem), 'a member of the problem no table names is not handed on');
    // The local MCP: what a host may hold the tool's answer to is what it declares.
    const [read, none] = await mcpCalls(t, world, env, [['genesysbrain_get_job', { projectId, jobId }], ['genesysbrain_get_job', { projectId, jobId: absent }]]);
    const tool = MCP_TOOLS.find((one) => one.name === 'genesysbrain_get_job')!;
    assert.ok(read!.isError !== true, JSON.stringify(read));
    assert.deepEqual([(read!.structuredContent as { state?: string }).state, 'laterSecret' in (read!.structuredContent as object)], ['postponed', true]);
    assert.deepEqual(validate(read!.structuredContent as Json, tool.outputSchema as Json, resolverOf(tool.outputSchema as Json)), []);
    assert.deepEqual([none!.isError, (JSON.parse(none!.content[0]!.text) as { code: string; action: string }).code, (JSON.parse(none!.content[0]!.text) as { action: string }).action], [true, 'job_not_found', 'none']);
});

/** followJob over `reads`, on a clock the test moves: the job at its end, the reads made, the waits before each, and what it wrote. */
async function followed(t: TestContext, reads: readonly JobRead[], format: 'json' | 'ndjson' = 'json') {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const [out, err, waits] = [[] as string[], [] as string[], [] as number[]];
    let made = 0;
    let asked: () => void = () => {};
    const client = {
        getJob: async (_input: unknown, options: { readonly answered: (status: number, headers: Headers) => void }) => {
            const [state, retryAfter] = reads[made]!;
            made += 1;
            options.answered(200, new Headers(retryAfter === null ? {} : { 'retry-after': retryAfter }));
            asked();
            return { jobId: 'job_TEST', state };
        },
    } as unknown as GenesysBrain;
    const ctx = { format, io: { signal: new AbortController().signal, streams: { out: (text: string) => out.push(text), err: (text: string) => err.push(text) } } } as unknown as Context;
    let ended: Job | null = null;
    let next = new Promise<void>((resolve) => { asked = resolve; });
    const done = followJob(ctx, client, 'prj_TEST', 'job_TEST', undefined).then((job) => { ended = job; });
    try {
        while (ended === null) {
            await next;
            next = new Promise<void>((resolve) => { asked = resolve; });
            await new Promise((resolve) => { setImmediate(resolve); });
            if (ended !== null) break;
            // The wait the core asked for, a second at a time, until the next read.
            const from = made;
            let waited = 0;
            while (made === from && waited < 100) {
                t.mock.timers.tick(1_000);
                waited += 1;
                await new Promise((resolve) => { setImmediate(resolve); });
            }
            waits.push(waited);
        }
        await done;
    } finally {
        t.mock.timers.reset();
    }
    return { ended: ended as Job | null, made, waits, out: out.join(''), err: err.join('') };
}

// @lesson -- red with a state no table of this release holds waited on whatever the core says (apps/cli/src/commands/memories.ts, followJob):
// a job that ended in a later release's state is read for ever; or with it taken for the end while the core asks for another read.
test('@lesson a job followed to its end: a state this CLI does not know is waited on while the answer carries Retry-After, for as long as it says; without one it is the job\'s end, said on the stderr with what to do; the states it knows as ever', async (t) => {
    const waits = await followed(t, [['queued', '3'], ['postponed', '5'], ['postponed', '4'], ['running', null], ['succeeded', null]], 'ndjson');
    assert.deepEqual([waits.ended?.state, waits.made, waits.waits, waits.err], ['succeeded', 5, [3, 5, 4, 2], ''], 'a known state with no Retry-After waits 2 s, as ever');
    assert.deepEqual(waits.out.trimEnd().split('\n').map((line) => (JSON.parse(line) as Job).state), ['queued', 'postponed', 'running', 'succeeded'], 'each state it is seen in, once');
    const ends = await followed(t, [['running', '3'], ['postponed', '3'], ['archived', null], ['queued', null]]);
    assert.deepEqual([ends.ended?.state, ends.made, ends.waits], ['archived', 3, [3, 3]]);
    assert.deepEqual(ends.err.trimEnd().split('\n'), ['gb: the job is in a state this CLI does not know, and the core asks for no other read of it: it is taken for the job\'s end', NEXT_STEP]);
});

// @lesson -- red with the guide's program waiting on any state but the four a job ends in, or on one of those while its answer carries a
// Retry-After (docs/guide/sdks.md, TypeScript): it reads for ever a job that ended. The Python program's is pythonSdk.test.ts's.
test('@lesson the guide\'s TypeScript program, run as it is written, waits on a state it does not know while the answer carries Retry-After, takes it for the job\'s end without one, ends at a state a job ends in whatever the answer carries, and goes on to its search', async (t) => {
    heldToTheirEnds(await guideRuns(t, 'TypeScript', 'ts', LATER_JOBS, (world, made) => installedByNpm(REPO, typescriptPackage(REPO, made).archive, world.workdir), (world, program, spaceId) =>
        [process.execPath, ['--import', `data:text/javascript,Date.now = () => ${world.h.clock.now()}`, program, spaceId]]));
});

// @lesson -- red with a client that sends the runtime's User-Agent (packages/sdk/src/client.ts, #send; apps/cli/src/context.ts, namedFetch), or the
// CLI's and the local MCP's requests named the SDK's they go through: whoever runs the installation does not see who calls it.
test('@lesson on the core\'s lines, each request of the CLI and of its local MCP is gb\'s, each of the TypeScript SDK\'s its own, of this release, beside the key it calls with; under a session, no one\'s, and no client\'s beside an id that leads to a person; and the guide\'s command counts each key by its client and its release', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, keyId, agent } = await personMakesAgent(world);
    await laterProfile(world, world.connect);
    const answered = () => world.h.lines.filter((line) => line.message === 'http_answered');
    const callers = () => answered().map((line) => line.caller);
    const ours = (name: string) => clientNamed([`${name}/${RELEASE}`]);
    assert.ok(ours('gb') !== null);
    // A person's administration through the CLI: gb, and no one; and not even gb where the line names the session a sign-in minted or the key made.
    const leads = (line: Record<string, unknown>) => OUTCOME_IDS.some((name) => (line.outcome as Record<string, unknown> | undefined)?.[name] !== undefined);
    for (const line of answered()) assert.deepEqual(line.caller, leads(line) ? undefined : ours('gb'), JSON.stringify(line));
    assert.deepEqual([...new Set(answered().filter(leads).map((line) => line.operation))], ['createSession', 'createKey']);
    assert.ok(answered().some((line) => !leads(line)));
    const from = callers().length;
    ok(await world.gb(['spaces', 'list'], agent), 'gb spaces list');
    const env = { GB_CREDENTIALS: join(world.home, 'later-key') };
    const { keyId: other } = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', env.GB_CREDENTIALS]), 'a key in a file');
    const before = callers().length;
    await mcpCalls(t, world, env, [['genesysbrain_spaces', { projectId }]]);
    assert.deepEqual([callers()[from], callers().slice(before)], [{ ...ours('gb'), key: keyId }, [{ ...ours('gb'), key: other }]]);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'data' });
    await world.sdk({ kind: 'session', bearer, clientKey: key, use: 'data' }).listSpaces({ projectId });
    assert.deepEqual(callers().at(-1), ours('genesysbrain-typescript'));
    // The guide's command on those lines, and on one of a client of 1.0.0's, which says nothing of itself: `kubectl` a double that gives them.
    const line = world.h.lines.find((one) => (one.caller as { key?: string } | undefined)?.key === other)!;
    writeFileSync(join(world.home, 'lines'), [...world.h.lines, { ...line, caller: { key: other } }].map((one) => `${JSON.stringify(one)}\n`).join(''));
    writeFileSync(join(world.home, 'kubectl'), `#!/bin/sh\ncat '${join(world.home, 'lines')}'\n`, { mode: 0o700 });
    const counted = spawnSync('sh', ['-eu'], { input: guideBlock('"caller"'), encoding: 'utf8', env: { PATH: `${world.home}:/usr/bin:/bin` } });
    const told = (caller: unknown) => JSON.stringify({ caller }).slice(1, -1);
    assert.deepEqual(counted.stdout.trimEnd().split('\n').map((one) => one.trim()).sort(), [
        `1 ${told({ ...ours('gb'), key: keyId })}`, `1 ${told({ ...ours('gb'), key: other })}`, `1 ${told({ key: other })}`,
    ].sort(), counted.stderr);
});
