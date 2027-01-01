// @lesson -- what the CLI and its MCP server print beyond a refusal's own text, on a peer of the suite's -- the SDK's injected fetch, the
// MCP server's client, or a loopback front between the CLI and the world's core that answers in the core's place (testing/front.ts) --,
// since the core answers none of what a hostile peer can. Each with its control in the same run: the MCP tool's result of an answer that
// holds its schema quotes no credential the process knows, in its text or in its structured content; every line the CLI writes on its
// stderr goes through output.ts's one printer -- each known secret in the line redacted, each character a terminal acts on written as its
// escape, a peer's text cut at PRINTED_TEXT_MAX where it is put in, but for one that whole() hands over, a refusal's next step --, which a
// reading of apps/cli/src holds for code written later: no write to the stderr anywhere else; a valid problem is printed bounded, but for that
// step, its arrays and objects as its strings; and the redaction comes before the cut, so that no head of a secret survives where a cut falls
// inside it.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { main } from '../../apps/cli/src/main.ts';
import { CONTRACT_RULE } from '../../services/core/src/catalog/contractRule.ts';
import { partRequires } from '../../services/core/src/catalog/contractWords.ts';
import { serveMcp } from '../../apps/cli/src/mcp/server.ts';
import { PRINTED_DEPTH_MAX, PRINTED_ITEMS_MAX, PRINTED_TEXT_MAX, printRefusal, printResult } from '../../apps/cli/src/output.ts';
import {
    GenesysBrain, GenesysBrainError, MCP_PROTOCOL_VERSION, PROBLEMS, SCHEMAS, Secret, exportClientKey, generateClientKey, refusedHere,
} from '../../packages/sdk/src/index.ts';
import { ANSWER_MOST_DEPTH } from '../../packages/seal/src/formats.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { resolverOf, validate, type Json } from '../../packages/surface/src/jsonSchema.ts';
import { loopbackFront, profileThrough, type Front } from './testing/front.ts';
import { ok, personMakesWorkspace } from './testing/person.ts';
import { GB_ENTRY, REPO, clientsWorld, type ClientsWorld } from './testing/world.ts';

const ORIGIN = 'https://api.test.example';
const PROJECT = projectIdOf('demo');
const JOB_ID = `job_${'0'.repeat(32)}`;
const JOB = { projectId: PROJECT, jobId: JOB_ID };
const NOW_MS = 1_800_000_000_000;
const resolve = resolverOf({ components: { schemas: SCHEMAS } } as unknown as Json);
const META = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };

/** A TEST bearer of an API key's form, made for the run: what the suite looks for on every output. */
const canary = (): string => `gbk_TEST${randomBytes(30).toString('base64url')}`;

/** What a terminal acts on rather than shows: C0 but the line's end, DEL, C1, the bidirectional marks and the separators. */
const UNPRINTABLE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/u;

/** A hostile peer's text: a window's title set, the screen cleared, a C1 CSI, a bidirectional override. */
const NOISE = '\u001b]0;TEST title\u0007\u001b[2J\u009b31m\u202eTEST';

/** The longest line of a text, in characters. */
const longestLine = (text: string): number => Math.max(0, ...text.split('\n').map((line) => line.length));

/** A text as an assertion's message may print it: each secret replaced, each control written as its code point, cut. */
function shown(text: string, secrets: readonly string[] = []): string {
    let out = text;
    for (const secret of secrets) if (secret.length > 0) out = out.replaceAll(secret, '<TEST-secret>');
    out = out.replace(new RegExp(UNPRINTABLE.source, 'gu'), (c) => `<U+${(c.codePointAt(0) as number).toString(16).padStart(4, '0')}>`);
    return out.length > 600 ? `${out.slice(0, 600)}... (${out.length} characters)` : out;
}

/** A problem of the declared form, its members given. */
const problemOf = (status: number, code: string, action: string, extra: Record<string, unknown> = {}) => ({
    type: `/v1/problems/${code}`, title: code, status, code, action, retryable: false, ...extra,
});

// ------------------------------------------------------------------ one printer for the stderr, for code written later too

/**
 * Every write to the stderr a module's text makes, by its line: a call of a writer named `err` -- off a stream by its dot or a literal
 * key, or destructured --, and `process.stderr` or `console` read at all. Read with TypeScript's parser, as the loader law reads a
 * module (tools/boundaries/hiddenLoads.ts). ITS LIMIT: a writer read off the streams and called under another name is not read.
 */
function stderrWrites(fileName: string, text: string): string[] {
    const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const found: string[] = [];
    const at = (node: ts.Node, what: string) => found.push(`${fileName}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1} ${what}`);
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
            const callee = node.expression;
            const name = ts.isPropertyAccessExpression(callee) ? callee.name.text
                : ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression) ? callee.argumentExpression.text
                    : ts.isIdentifier(callee) ? callee.text : null;
            if (name === 'err') at(node, callee.getText(source));
        }
        if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'process' && node.name.text === 'stderr') at(node, 'process.stderr');
        if (ts.isIdentifier(node) && node.text === 'console') at(node, 'console');
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/** The CLI's modules, their paths from the repository's root. */
function cliModules(dir = join(REPO, 'apps', 'cli', 'src')): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? cliModules(join(dir, entry.name))
        : entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [relative(REPO, join(dir, entry.name))] : []));
}

test('for code written later: no module of the CLI writes on the stderr but output.ts\'s printer -- the process\'s entry alone reads process.stderr, to make the streams', () => {
    // The reader's control: each spelling of a write to the stderr, planted, is read.
    const planted = ['ctx.io.streams.err(\'TEST\');', 'streams[\'err\'](\'TEST\');', 'const { err } = io.streams; err(\'TEST\');', 'process.stderr.write(\'TEST\');', 'console.error(\'TEST\');'].join('\n');
    assert.equal(stderrWrites('TEST.ts', planted).length, 5, `the reader reads each spelling: ${stderrWrites('TEST.ts', planted).join(', ')}`);
    const modules = cliModules();
    assert.ok(modules.includes('apps/cli/src/output.ts') && modules.includes('apps/cli/src/commands/keys.ts') && modules.includes('apps/cli/src/mcp/server.ts'), 'the control: the CLI\'s modules read, its folders among them');
    const writes = new Map(modules.map((path) => [path, stderrWrites(path, readFileSync(join(REPO, path), 'utf8'))]));
    assert.ok((writes.get('apps/cli/src/output.ts') ?? []).length > 0, 'the control: the printer\'s own write is read');
    const elsewhere = [...writes].flatMap(([path, found]) => (path === 'apps/cli/src/output.ts' ? []
        : path === 'apps/cli/src/gb.ts' ? found.filter((write) => !write.endsWith(' process.stderr')) : found));
    assert.deepEqual(elsewhere, [], 'a write to the stderr outside output.ts\'s printer');
});

test('the printer of the stderr: the line redacted whole, a value cut at PRINTED_TEXT_MAX where it is put in and the words after it kept, a value marked whole never cut, every control of a value an escape, the words\' own line breaks kept', async () => {
    // Imported here, not above: where the printer is missing, each lesson of this file runs red rather than the file failing to load.
    const { printDiagnostic, whole } = await import('../../apps/cli/src/output.ts');
    const secret = canary();
    assert.equal(new Secret(secret).reveal(), secret, 'the process knows it');
    const lines: string[] = [];
    const say = printDiagnostic({ err: (s) => lines.push(s) });
    const address = `https://idp.test.example/authorize?${'q=TEST&'.repeat(90)}end`;
    say`gb: TEST ${`${'p'.repeat(PRINTED_TEXT_MAX - 20)}${secret} ${'p'.repeat(1_000)}`} words after\u001b]0;TEST title\u0007\nTEST ${whole(address)}`;
    say`gb: TEST ${`a value\nof two lines ${NOISE}`} and ${whole(`TEST ${secret} whole`)}`;
    // A secret split between two values, neither a secret alone: the line's own redaction finds it.
    say`gb: TEST ${secret.slice(0, 24)}${secret.slice(24)} split`;
    const [first, second, split] = lines as [string, string, string];
    assert.equal(lines.length, 3, 'one write a diagnostic');
    assert.ok(first.endsWith('\n') && second.endsWith('\n'), 'a newline ends each');
    assert.ok(split === 'gb: TEST [redacted] split\n', `a secret across two values redacted, the line redacted whole: ${shown(split, [secret])}`);
    const [peer, own] = first.slice(0, -1).split('\n') as [string, string];
    assert.equal(first.split('\n').length, 3, 'the words\' own line break kept, and no other');
    assert.ok(!first.includes(secret.slice(0, 16)) && !second.includes(secret), 'a known secret in no part, its head neither where a cut falls inside it');
    assert.ok(peer.startsWith(`gb: TEST ${'p'.repeat(PRINTED_TEXT_MAX - 20)}[redacted] `) && peer.includes('\u2026 words after'), `the value redacted, cut at the bound where it is put in, the words after it kept: ${shown(peer, [secret]).slice(-80)}`);
    assert.ok(peer.length < 2 * PRINTED_TEXT_MAX, 'the line bounded');
    assert.ok(peer.endsWith('words after\\u001b]0;TEST title\\u0007'), 'a control in the words written as its escape');
    assert.equal(own, `TEST ${address}`, 'a value marked whole, an address of some 600 characters, never cut');
    assert.ok(second === `gb: TEST a value\\u000aof two lines \\u001b]0;TEST title\\u0007\\u001b[2J\\u009b31m\\u202eTEST and TEST [redacted] whole\n`, `a value of two lines on one, its controls as escapes; a value marked whole redacted all the same: ${shown(second, [secret])}`);
});

test('any member a peer wrote: an object\'s members cut at PRINTED_ITEMS_MAX and the cut said, a nested list as its parent; a document\'s stop, the client\'s own, whole', async () => {
    const { PRINTED_ITEMS_MAX } = await import('../../apps/cli/src/output.ts');
    const members = Object.fromEntries(Array.from({ length: 1_000 }, (_, i) => [`TEST-member-${i}`, ['TEST', ...Array.from({ length: 1_000 }, (__, j) => `TEST-${j}`)]]));
    const ingested = Array.from({ length: 200 }, (_, i) => ({ number: i + 1, memoryId: `${'0'.repeat(31)}${i % 10}`, idempotencyKey: `TEST-key-${String(i).padStart(8, '0')}`, jobId: JOB_ID, repeated: false, attempts: 1 }));
    const stop = { sourceDoc: 'pdf_0123456789abcdef', version: null, closes: null, page: 201, memoryId: '0'.repeat(32), idempotencyKey: 'TEST-key-stopped', attempts: 1, ingested };
    const error = new GenesysBrainError({ code: 'TEST_refused', action: 'none', retryable: false, title: 'TEST', status: 400, problem: { issues: [{ path: '/TEST', code: 'TEST', members }] }, document: stop });
    const { out } = printed(error, 'json');
    const problem = JSON.parse(out) as { issues: Array<{ members: Record<string, string[]> }>; document: typeof stop };
    const kept = problem.issues[0]!.members;
    assert.equal(Object.keys(kept).length, PRINTED_ITEMS_MAX + 1, 'the object\'s first members, and the mark');
    assert.equal(kept['\u2026'], `\u2026 ${1_000 - PRINTED_ITEMS_MAX} more`, 'the cut said, counting what it left out');
    assert.ok(Array.isArray(kept['TEST-member-0']), 'the first member kept');
    assert.deepEqual([kept['TEST-member-0']!.length, kept['TEST-member-0']!.at(-1)], [PRINTED_ITEMS_MAX + 1, `\u2026 ${1_001 - PRINTED_ITEMS_MAX} more`], 'a nested list cut as its parent');
    assert.deepEqual(problem.document, stop, 'the stop a program resumes from, whole');
    assert.ok(out.length < 128 * 1_024, `the problem printed is ${out.length} characters, its stop whole`);
});

/** The world, the person's workspace, and a profile `front` whose bytes go through a loopback front of the suite's. */
async function worldThroughFront(t: TestContext): Promise<{ readonly world: ClientsWorld; readonly front: Front }> {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');
    return { world, front };
}

const isExchange = (method: string, path: string) => method === 'POST' && path === '/v1/sessions';
const isLogout = (method: string, path: string) => method === 'DELETE' && path === '/v1/sessions/current';
const isIssue = (method: string, path: string) => method === 'POST' && /\/keys$/.test(path);
const isAdoption = (method: string, path: string) => method === 'POST' && /\/keys\/[^/]+\/adoptions$/.test(path);

/** What a stderr fails of the printer's rule: a secret on it, a character a terminal acts on raw, a line past the bound. */
function stderrFaults(stderr: string, secrets: readonly string[]): string[] {
    const faults: string[] = [];
    if (secrets.some((secret) => stderr.includes(secret))) faults.push('a secret is on the stderr');
    if (UNPRINTABLE.test(stderr.replaceAll('\n', ''))) faults.push('a character a terminal acts on is on the stderr, raw');
    if (longestLine(stderr) > 2 * PRINTED_TEXT_MAX + 200) faults.push(`a line of ${longestLine(stderr)} characters is on the stderr`);
    return faults;
}

// A member's name in a printed problem's member a peer could have written is bounded as a value is: an issue's names are the
// declaration's, the problem read closed, and the printer's rule holds a name all the same.
test('a printed problem\'s member name is cut at PRINTED_TEXT_MAX and redacted, as a value is', () => {
    const secret = canary();
    assert.equal(new Secret(secret).reveal(), secret, 'the process knows it');
    const long = `TEST ${secret} ${'n'.repeat(100_000)}`;
    for (const format of ['json', 'text'] as const) {
        let out = '';
        printRefusal({ out: (s) => { out += s; }, err: () => {} }, format, new GenesysBrainError({
            code: 'TEST_refused', action: 'none', retryable: false, title: 'TEST', status: null, problem: { issues: [{ path: '/TEST', code: 'TEST', [long]: 1 }] },
        }));
        assert.ok(!out.includes(secret), `${format}: the secret in a name, printed`);
        assert.ok(out.includes('[redacted]'), `${format}: the control: the name printed, redacted`);
        assert.ok(longestLine(out) < PRINTED_TEXT_MAX + 600, `${format}: a line of ${longestLine(out)} characters`);
    }
});

test('gb --admin\'s own lines -- the session open until its expiry, the logout that failed -- print the peer\'s text redacted, printable and cut where it is put in', async (t) => {
    const { world, front } = await worldThroughFront(t);
    // The hostile peer: the exchange's answer whose expiresAt -- a string the SDK does not hold to its format -- quotes the session's
    // bearer of the same answer, a terminal's controls and a long text; then the logout refused with a valid problem alike.
    const bearers: string[] = [];
    front.arm(isExchange, {
        rewrite: (status, body) => {
            const created = JSON.parse(body.toString('utf8')) as { bearer: string; expiresAt: string };
            bearers.push(created.bearer);
            front.arm(isLogout, {
                rewrite: () => ({ status: 401, type: 'application/problem+json', body: JSON.stringify(problemOf(401, 'credential_invalid', 'reauthenticate', { detail: `TEST ${NOISE} ${'y'.repeat(100_000)}` })) }),
            });
            return { status, body: JSON.stringify({ ...created, expiresAt: `${created.expiresAt} ${created.bearer} ${NOISE} ${'x'.repeat(100_000)}` }) };
        },
    });
    const run = await world.gb(['--profile', 'front', '--admin', '--no-keep', 'projects', 'list']);
    assert.equal(run.status, 0, `the control: the command ran under the session: ${shown(run.stdout + run.stderr, bearers)}`);
    assert.equal(front.met(), 2, 'the control: the exchange and the logout answered by the peer');
    assert.ok(bearers.length === 1 && bearers[0]!.length >= 32, 'the control: the exchange answered a bearer');
    const lines = run.stderr.split('\n');
    const open = lines.find((line) => line.startsWith('gb: the administrator\'s session is open, in this process\'s memory alone, until 20')) ?? '';
    const closed = lines.find((line) => line.startsWith('gb: the administrator\'s session did not close: ')) ?? '';
    assert.ok(open !== '' && closed !== '', `the control: both lines printed:\n${shown(run.stderr, bearers)}`);
    // The controls of the zeros below: the bearer and the peer's controls reached the lines, as they are or as the printer writes them.
    assert.ok(open.includes(bearers[0]!) || open.includes('[redacted]'), `the control: the bearer was in the line: ${shown(open, bearers)}`);
    assert.ok([open, closed].every((line) => line.includes('\u001b') || line.includes('\\u001b')), 'the control: the peer\'s controls were in both lines');
    assert.deepEqual(stderrFaults(run.stderr, bearers), [], `the stderr's lines:\n${lines.map((line) => shown(line, bearers).slice(0, 200)).join('\n')}`);
    assert.ok(open.includes('[redacted]'), 'the bearer redacted where it was, the rest of the peer\'s text kept around it');
});

// @lesson -- red with gb --admin's line of a logout the core refused quoting the refusal and saying its step nowhere (apps/cli/src/commands/auth.ts,
// closeAdminSession): the command's own outcome printed, exit 0, what the refusal asks of its caller lost.
test('@lesson gb --admin\'s logout the core refused is said on its line by the refusal\'s code and words, then its step on a line of its own, once', async (t) => {
    const { world, front } = await worldThroughFront(t);
    front.arm(isLogout, { rewrite: () => ({ status: 401, type: 'application/problem+json', body: JSON.stringify(problemOf(401, 'unauthorized', 'reauthenticate', { detail: 'TEST: the session is ended' })) }) });
    const run = await world.gb(['--profile', 'front', '--admin', '--no-keep', 'projects', 'list']);
    assert.equal(run.status, 0, `the command's own outcome: ${run.stderr}`);
    const lines = run.stderr.split('\n');
    const at = lines.findIndex((line) => line === 'gb: the administrator\'s session did not close: unauthorized: TEST: the session is ended; it ends at its expiry');
    assert.ok(at !== -1, `the logout's line, its refusal by its code and its words: ${run.stderr}`);
    const step = `gb: next step: ${PROBLEMS.unauthorized!.nextStep}`;
    assert.deepEqual([lines[at + 1], lines.filter((line) => line === step).length], [step, 1], `the refusal's step after its line, once: ${run.stderr}`);
});

test('the keys commands\' lines of an answer asked again print the peer\'s key id printable and cut where it is put in -- an issue\'s and an adoption\'s', async (t) => {
    const { world, front } = await worldThroughFront(t);
    const secrets: string[] = [];
    // A key's id is a string the declaration gives no pattern; an answer asked again carries no secret.
    const repeated = (tail: string) => (status: number, body: Buffer) => {
        const answer = JSON.parse(body.toString('utf8')) as { apiKey: string; keyId: string };
        secrets.push(answer.apiKey);
        return { status, body: JSON.stringify({ ...answer, apiKey: null, secretShown: false, keyId: `${answer.keyId}${NOISE}${tail}` }) };
    };
    /** The line of `stderr` that opens with `head`, the peer's controls in it as they are or as the printer writes them: the control. */
    const lineOf = (stderr: string, head: string): string => {
        const line = stderr.split('\n').find((l) => l.startsWith(head)) ?? '';
        assert.ok(line.includes('\u001b') || line.includes('\\u001b'), `the control: the repetition said, the peer's controls in it: ${shown(stderr, secrets)}`);
        return line;
    };
    front.arm(isIssue, { rewrite: repeated(` ${'k'.repeat(100_000)}`) });
    const issue = await world.gb(['--profile', 'front', '--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'TEST-repeat.env')]);
    lineOf(issue.stderr, 'gb: the core answered this operation once already: key_');
    // An adoption's: the old key issued, then adopted through the front, its answer the repetition's.
    const old = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'TEST-old.env')]), 'the old key');
    front.arm(isAdoption, { rewrite: repeated('') });
    const adoption = await world.gb(['--profile', 'front', '--admin', 'keys', 'adopt', old.keyId, '--out', join(world.home, 'TEST-heir.env')]);
    lineOf(adoption.stderr, 'gb: the core answered this adoption once already: its heir key_');
    assert.equal(secrets.length, 2, 'the control: both answers carried a secret, which the peer withheld');
    for (const run of [issue, adoption]) assert.ok(secrets.every((secret) => !run.stdout.includes(secret) && !run.stderr.includes(secret)), 'a secret on a stream');
    // The adoption's line holds the command that recovers, the CLI's own and whole: its length is the outcome's.
    const faults = [
        ...stderrFaults(issue.stderr, secrets).map((fault) => `the issue: ${fault}`),
        ...(UNPRINTABLE.test(adoption.stderr.replaceAll('\n', '')) ? ['the adoption: a character a terminal acts on is on the stderr, raw'] : []),
    ];
    assert.deepEqual(faults, [], `the stderrs:\n${shown(issue.stderr, secrets)}\n${shown(adoption.stderr, secrets)}`);
});

// ------------------------------------------------------------------ the MCP's result of an answer that holds its schema

/** The MCP server's answer to one call of genesysbrain_get_job that the client answers with `job`: the line it writes. */
async function mcpAnswerOf(job: unknown): Promise<string> {
    let written = '';
    let answered!: () => void;
    const done = new Promise<void>((resolveDone) => { answered = resolveDone; });
    const answering = { call: async () => job } as unknown as GenesysBrain;
    await serveMcp({
        version: '1.0.0', signal: new AbortController().signal, err: () => {}, client: async () => answering,
        out: (s) => { written += s; answered(); },
        lines: async function* () {
            yield JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: META, name: 'genesysbrain_get_job', arguments: JOB } });
            await done;
        },
    });
    return written;
}

test('the MCP tool\'s result of an answer that holds its schema quotes no credential the process knows, in its text or its structured content -- as the CLI prints the same answer', async () => {
    const bearer = canary();
    assert.equal(new Secret(bearer).reveal(), bearer, 'the process knows the bearer, as it knows a credential it calls with');
    // A job of the declared schema whose free texts -- a date the validator does not hold to its format, a failure's name -- quote it.
    const job = { jobId: JOB_ID, state: 'failed', enqueuedAt: `TEST ${bearer}`, outcome: { failure: `TEST: ${bearer} refused` } };
    assert.deepEqual(validate(job as unknown as Json, SCHEMAS.Job as Json, resolve), [], 'the control: the job holds the declared schema');
    let cli = '';
    printResult({ out: (s) => { cli += s; }, err: () => {} }, 'json', job);
    assert.ok(!cli.includes(bearer) && cli.includes('[redacted]'), `the control: the CLI prints it redacted: ${shown(cli, [bearer])}`);
    const written = await mcpAnswerOf(job);
    const result = (JSON.parse(written) as { result: { isError?: boolean; content: Array<{ text: string }>; structuredContent?: { state?: string; enqueuedAt?: string } } }).result;
    assert.equal(result.structuredContent?.state, 'failed', 'the control: the tool answered the job');
    assert.ok(!written.includes(bearer), `the MCP tool's result holds the bearer: ${shown(written, [bearer])}`);
    // Redacted where the bearer was, the rest of the peer's text kept: in the structured content and in the text alike.
    assert.ok(result.structuredContent?.enqueuedAt === 'TEST [redacted]', `the structured content: ${shown(written, [bearer])}`);
    assert.ok((JSON.parse(result.content[0]!.text) as { enqueuedAt: string }).enqueuedAt === 'TEST [redacted]', 'the text');
});

/** A TEST home whose one profile connects to `connect`, and the environment of a run with the CI's API key `bearer`. */
async function homeFor(t: TestContext, connect: string, bearer: string): Promise<{ readonly cwd: string; readonly env: Record<string, string> }> {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'gb-printed-')));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    mkdirSync(join(home, 'config', 'genesysbrain'), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, 'config', 'genesysbrain', 'config.json'), JSON.stringify({
        format: 'gb-config/1', default: 'TEST',
        profiles: { TEST: { endpoint: ORIGIN, environment: 'dev', issuer: 'https://idp.test.example', clientId: 'TEST', anchor: join(home, 'unused-anchor.json'), connect } },
    }), { mode: 0o600 });
    const clientKey = await exportClientKey(await generateClientKey({ extractable: true }));
    return {
        cwd: home,
        env: { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_STATE_HOME: join(home, 'state'), PATH: '/usr/bin:/bin', TZ: 'UTC', GB_API_KEY: bearer, GB_CLIENT_KEY: clientKey },
    };
}

type Run = { status: number | null; stdout: string; stderr: string };

/** The CLI as a process, `input` on its stdin; under `untilLine` the stdin closed once the stdout wrote a whole line (the MCP's answer). */
function gb(t: TestContext, args: readonly string[], where: { readonly cwd: string; readonly env: Record<string, string> }, input = '', untilLine = false): Promise<Run> {
    return new Promise((resolveRun, reject) => {
        const child = spawn(process.execPath, [GB_ENTRY, ...args], { cwd: where.cwd, env: where.env, stdio: ['pipe', 'pipe', 'pipe'] });
        t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
        let stdout = '';
        let stderr = '';
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
            stdout += chunk;
            if (untilLine && stdout.includes('\n')) child.stdin.end();
        });
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
        child.on('error', reject);
        child.on('close', (status) => resolveRun({ status, stdout, stderr }));
        if (untilLine) child.stdin.write(input);
        else child.stdin.end(input);
    });
}

// A member's NAME a peer wrote: a declared answer that is an open object -- JobAccepted declares no closed set of members -- holds one
// named by a credential the process knows, and validates; JSON.stringify hands a replacer the name and lets it change none, so a jsonText
// that redacts the values alone sends the name out raw on the MCP's stdout and in the CLI's json and ndjson. The controls: the answer
// holds its schema; the credential in a member's value is redacted.
test('an answer that holds its schema, a member named by a credential the process knows, is printed with the name redacted -- the MCP tool\'s result, the CLI\'s json, ndjson and text', async () => {
    const bearer = canary();
    assert.equal(new Secret(bearer).reveal(), bearer, 'the process knows the bearer');
    const named = { status: 'Accepted', jobId: JOB_ID, state: 'queued', repeated: false, [`TEST ${bearer}`]: true };
    assert.deepEqual(validate(named as unknown as Json, SCHEMAS.JobAccepted as Json, resolve), [], 'the control: the answer holds its schema');
    const ingested = async (answer: unknown): Promise<string> => {
        let written = '';
        let answered!: () => void;
        const done = new Promise<void>((resolveDone) => { answered = resolveDone; });
        await serveMcp({
            version: 'TEST', signal: new AbortController().signal, err: () => {}, client: async () => ({ call: async () => answer }) as unknown as GenesysBrain,
            out: (line) => { written += line; answered(); },
            lines: async function* () {
                yield JSON.stringify({ jsonrpc: '2.0', id: 'TEST-1', method: 'tools/call', params: { _meta: META, name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: spaceIdOf('notes'), content: 'TEST content' } } });
                await done;
            },
        });
        return written;
    };
    const byValue = await ingested({ status: 'Accepted', jobId: JOB_ID, state: 'queued', repeated: false, TEST: `TEST ${bearer}` });
    assert.ok(!byValue.includes(bearer) && byValue.includes('[redacted]'), `the control: a value redacted: ${shown(byValue, [bearer])}`);
    const byName = await ingested(named);
    assert.equal((JSON.parse(byName) as { result: { structuredContent: { jobId: string } } }).result.structuredContent.jobId, JOB_ID, 'the control: the tool answered the job');
    const outputs: Array<readonly [string, string]> = [['the MCP tool\'s result', byName]];
    for (const format of ['json', 'ndjson', 'text'] as const) {
        let out = '';
        printResult({ out: (s) => { out += s; }, err: () => {} }, format, named);
        outputs.push([`the CLI's ${format}`, out]);
    }
    assert.deepEqual(outputs.filter(([, out]) => out.includes(bearer)).map(([where]) => where), [], 'the credential in a member\'s name, on no output');
    assert.ok(outputs.every(([, out]) => out.includes('[redacted]')), 'the control: each output names the member, redacted');
});

// @lesson -- red with the printers held to no depth of their own (apps/cli/src/output.ts, heldToPrintedDepth): a value nested past what
// they reach answered internal with nothing printed, and the MCP's call a JSON-RPC error. At the bound every format prints it whole.
test('@lesson the CLI and the local MCP print a value PRINTED_DEPTH_MAX lists and objects deep whole, in text, JSON and NDJSON and as the MCP tool\'s result, and refuse one a level deeper output_too_deep, nothing of it printed, never internal', async () => {
    const nestedTo = (levels: number): unknown => {
        let held: unknown = 'TEST';
        for (let level = levels; level >= 1; level -= 1) held = level % 2 === 1 ? { more: held } : [held];
        return held;
    };
    // As deep as a client reads an answer of the core's: beneath the answer's object and its data, a value at that bound and one past it.
    assert.equal(PRINTED_DEPTH_MAX, ANSWER_MOST_DEPTH, 'every answer a client takes prints');
    const at = { data: [nestedTo(ANSWER_MOST_DEPTH - 2)] };
    const past = { data: [nestedTo(ANSWER_MOST_DEPTH - 1)] };
    for (const format of ['json', 'ndjson', 'text'] as const) {
        let out = '';
        printResult({ out: (s) => { out += s; }, err: () => {} }, format, at);
        if (format === 'text') assert.ok(out.includes('TEST'), 'text: printed at the bound');
        else assert.deepEqual(JSON.parse(out), format === 'json' ? at : at.data[0], `${format}: printed whole at the bound`);
        out = '';
        assert.throws(() => printResult({ out: (s) => { out += s; }, err: () => {} }, format, past),
            (error: unknown) => error instanceof GenesysBrainError && error.code === 'output_too_deep', `${format}: refused a level past it`);
        assert.equal(out, '', `${format}: nothing of it printed`);
    }
    const called = async (answer: unknown): Promise<{ result?: { isError?: boolean; structuredContent?: unknown; content: Array<{ text: string }> }; error?: unknown }> => {
        let written = '';
        let answered!: () => void;
        const done = new Promise<void>((resolveDone) => { answered = resolveDone; });
        await serveMcp({
            version: 'TEST', signal: new AbortController().signal, err: () => {}, client: async () => ({ call: async () => answer }) as unknown as GenesysBrain,
            out: (line) => { written += line; answered(); },
            lines: async function* () {
                yield JSON.stringify({ jsonrpc: '2.0', id: 'TEST-1', method: 'tools/call', params: { _meta: META, name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: spaceIdOf('notes'), content: 'TEST content' } } });
                await done;
            },
        });
        return JSON.parse(written) as { result?: { isError?: boolean; structuredContent?: unknown; content: Array<{ text: string }> }; error?: unknown };
    };
    const atTheBound = await called(at);
    assert.deepEqual([atTheBound.error, atTheBound.result?.isError, atTheBound.result?.structuredContent], [undefined, undefined, at], 'the MCP: its result whole at the bound');
    const pastIt = await called(past);
    assert.deepEqual([pastIt.error, pastIt.result?.isError, pastIt.result?.content[0]?.text.includes('output_too_deep')], [undefined, true, true], 'the MCP: the tool\'s refusal past it, no JSON-RPC error');
});

test('the processes: on a peer whose job quotes the bearer the CLI called with, gb mcp serve\'s result holds none of it, as gb jobs get prints it redacted', async (t) => {
    const bearer = canary();
    let requests = 0;
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
        requests += 1;
        const sent = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jobId: JOB_ID, state: 'failed', enqueuedAt: `TEST ${sent}`, outcome: { failure: `TEST: ${sent} refused` } }));
    });
    await new Promise<void>((resolveListen) => { server.listen(0, '127.0.0.1', resolveListen); });
    t.after(() => new Promise<void>((resolveClose) => { server.closeAllConnections(); server.close(() => resolveClose()); }));
    const where = await homeFor(t, `http://127.0.0.1:${(server.address() as AddressInfo).port}`, bearer);
    const cli = await gb(t, ['jobs', 'get', '--project', PROJECT, '--job', JOB_ID], where);
    assert.equal(cli.status, 0, shown(cli.stdout + cli.stderr, [bearer]));
    assert.ok(cli.stdout.includes('[redacted]') && !cli.stdout.includes(bearer), `the control: the CLI's stdout redacted: ${shown(cli.stdout, [bearer])}`);
    const mcp = await gb(t, ['mcp', 'serve'], where, `${JSON.stringify({
        jsonrpc: '2.0', id: 'TEST-call', method: 'tools/call', params: { _meta: META, name: 'genesysbrain_get_job', arguments: JOB },
    })}\n`, true);
    assert.equal(mcp.status, 0, shown(mcp.stderr, [bearer]));
    assert.equal(requests, 2, 'the control: each process asked the peer once');
    assert.equal((JSON.parse(mcp.stdout) as { result: { structuredContent: { state: string } } }).result.structuredContent.state, 'failed', 'the control: the tool answered');
    assert.ok(!mcp.stdout.includes(bearer) && !mcp.stderr.includes(bearer), `gb mcp serve's result holds the bearer: ${shown(mcp.stdout, [bearer])}`);
});

// ------------------------------------------------------------------ a valid problem's arrays, bounded as its strings are

/** A refusal of the SDK's, read off `body` as the core's answer at `status`. */
async function refusalOf(body: unknown, status: number): Promise<GenesysBrainError> {
    const credential = { kind: 'apiKey' as const, bearer: new Secret(canary()), clientKey: await generateClientKey() };
    const fetch = (async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/problem+json' } })) as typeof globalThis.fetch;
    const sdk = new GenesysBrain({ endpoint: ORIGIN, credential, fetch, retries: 0, sleep: async () => {}, now: () => NOW_MS });
    try {
        await sdk.getJob(JOB);
    } catch (error) {
        if (error instanceof GenesysBrainError) return error;
        throw error;
    }
    throw new Error('TEST: an answer where a refusal was expected');
}

/** A refusal printed by the CLI in `format`: its stdout and its stderr. */
function printed(error: GenesysBrainError, format: 'json' | 'text'): { readonly out: string; readonly err: string } {
    let out = '';
    let err = '';
    printRefusal({ out: (s) => { out += s; }, err: (s) => { err += s; } }, format, error);
    return { out, err };
}

// @lesson -- red with the Problem's issue naming no place (packages/surface/src/schemas/common.ts), which read a core's refusal by place as an
// answer off its schema, or with an issue of no name printed as `query :` (apps/cli/src/output.ts, printRefusal).
test('@lesson an issue the core names by its place -- a query\'s pair, a body\'s member -- is taken by the SDK as the core wrote it and printed by the CLI on the stderr by where it stands and its message, the place in it', async () => {
    const pair = { in: 'query', name: '', code: 'unknown_parameter', position: 2, message: 'the query\'s pair at place 2, from 0, names no parameter of the operation' };
    const member = { path: '/writing', code: 'unrecognized_keys', position: 0, message: 'the member at place 0, from 0, is none the object declares' };
    const error = await refusalOf(problemOf(400, 'invalid_request', 'fix_request', { issues: [pair, member] }), 400);
    assert.deepEqual([error.code, error.problem?.issues], ['invalid_request', [pair, member]], 'taken whole, each place among it');
    const { err } = printed(error, 'json');
    assert.deepEqual(err.split('\n').filter((line) => line.startsWith('gb: issue: ')), [
        'gb: issue: query: unknown_parameter: the query\'s pair at place 2, from 0, names no parameter of the operation',
        'gb: issue: body /writing: unrecognized_keys: the member at place 0, from 0, is none the object declares',
    ], err);
    // A later release's, which says its place by neither, or by a name alone: its code and its words, and no place made up.
    const elsewhere = await refusalOf(problemOf(400, 'invalid_request', 'fix_request', { issues: [{ code: 'later_code', message: 'TEST of a page', page: 3 }, { code: 'later_code', name: 'limit' }] }), 400);
    assert.deepEqual(printed(elsewhere, 'json').err.split('\n').filter((line) => line.startsWith('gb: issue: ')), ['gb: issue: later_code: TEST of a page', 'gb: issue: limit: later_code']);
});

// @lesson -- red with the issues of a 400 alone printed on the stderr (apps/cli/src/output.ts, printRefusal): a content too long, 413, and a
// type refused for what its text holds, 422, told no place on the line a person reads.
test('@lesson the CLI prints each issue of a refusal on the stderr whatever its status: a 413\'s and a 422\'s as a 400\'s, its place, its code and its message', async () => {
    const identities = { path: '/content', code: 'too_many_identities' };
    const held = { path: '/fields/3/description', code: 'holds_tag', position: 4, message: "from code point 4 up to 12, counted from 0: read as an organization's name" };
    for (const [status, code, issue, line] of [
        [400, 'invalid_request', identities, 'gb: issue: body /content: too_many_identities'], [413, 'content_too_long', identities, 'gb: issue: body /content: too_many_identities'],
        [422, 'type_holds_data', held, "gb: issue: body /fields/3/description: holds_tag: from code point 4 up to 12, counted from 0: read as an organization's name"],
    ] as const) {
        const error = await refusalOf(problemOf(status, code, 'fix_request', { issues: [issue] }), status);
        for (const format of ['json', 'text'] as const) {
            assert.deepEqual(printed(error, format).err.split('\n').filter((said) => said.startsWith('gb: issue: ')), [line], `${status}, ${format}`);
        }
    }
});

test('a refusal keeps no list of a member the declaration does not name, and prints a declared one\'s first PRINTED_ITEMS_MAX items, however many a peer wrote, its detail cut; the longest list the core answers, 50 positions, and one past it, printed whole', async () => {
    const listed = Array.from({ length: 5_000 }, (_, i) => `TEST-space-${i}-${'s'.repeat(480)}`);
    const body = problemOf(403, 'space_write_forbidden', 'ask_admin', { detail: `TEST ${'d'.repeat(10_000)}`, spaces: listed });
    assert.deepEqual(validate(body as unknown as Json, SCHEMAS.Problem as Json, resolve), [], 'the control: the problem holds the declared schema');
    const error = await refusalOf(body, 403);
    assert.deepEqual([error.code, Object.hasOwn(error.problem ?? {}, 'spaces')], ['space_write_forbidden', false], 'read as its code, a member of no declaration dropped');
    for (const format of ['json', 'text'] as const) {
        const { out, err } = printed(error, format);
        assert.ok(out.length < 4_096 && err.length < 1_200 && !out.includes('TEST-space-'), `${format}: ${out.length} characters printed`);
    }
    assert.ok((JSON.parse(printed(error, 'json').out) as { detail: string }).detail.length <= PRINTED_TEXT_MAX + 1, 'the detail cut');
    const positions = (n: number) => Array.from({ length: n }, (_, i) => i);
    const listing = async (n: number) => {
        const refused = await refusalOf(problemOf(403, 'not_a_member', 'ask_admin', { spacePositions: positions(n) }), 403);
        assert.equal(refused.code, 'not_a_member', `${n} positions: a longer list is a later release's, read as its code`);
        return (JSON.parse(printed(refused, 'json').out) as { spacePositions: unknown[] }).spacePositions;
    };
    // The longest list the core answers today -- a request names 50 Spaces at most --, one past it, and what a peer could write.
    for (const n of [50, 51]) assert.deepEqual(await listing(n), positions(n), `${n} positions, whole`);
    assert.deepEqual(await listing(5_000), [...positions(PRINTED_ITEMS_MAX), `\u2026 ${5_000 - PRINTED_ITEMS_MAX} more`], 'cut at the bound, the cut said');
});

// ------------------------------------------------------------------ the redaction before the cut

/** The longest head, of 16 characters or more, of `secret` that `text` holds: 0 for none. */
const headKept = (text: string, secret: string): number => [...Array(secret.length + 1).keys()].reverse().find((n) => n >= 16 && text.includes(secret.slice(0, n))) ?? 0;

test('a secret the process comes to know after a refusal quoting it was made is printed redacted where the cut at PRINTED_TEXT_MAX falls inside it -- on the stdout as on the stderr', () => {
    const early = canary();
    const late = canary();
    const atStart = refusedHere('internal', 'none', 'The CLI failed', `TEST ${early} quoted`);
    const straddling = refusedHere('internal', 'none', 'The CLI failed', `${'x'.repeat(PRINTED_TEXT_MAX - 30)}${late} quoted`);
    // Both learned after their refusals were made, as an answer's secret or a stored credential read later.
    assert.equal(new Secret(early).reveal() + new Secret(late).reveal(), early + late);
    const control = printed(atStart, 'json');
    assert.ok(headKept(control.out + control.err, early) === 0 && control.out.includes('[redacted]'), 'the control: quoted where no cut falls, it is redacted');
    for (const format of ['json', 'text'] as const) {
        const { out, err } = printed(straddling, format);
        assert.equal(headKept(err, late), 0, `${format}: the stderr's line keeps a head of the secret`);
        assert.equal(headKept(out, late), 0, `${format}: the stdout's detail keeps the first ${headKept(out, late)} of the secret's ${late.length} characters`);
    }
});

test('an unexpected failure\'s message quoting a credential the process knows is printed in no part -- where a cut at PRINTED_TEXT_MAX would fall inside it too: its refusal internal, of no detail', async () => {
    const known = canary();
    assert.equal(new Secret(known).reveal(), known, 'the process knows it');
    const run = async (message: string): Promise<{ status: number; out: string; err: string }> => {
        let out = '';
        let err = '';
        let thrown = false;
        const status = await main({
            argv: ['--version'], env: {}, cwd: tmpdir(), platform: process.platform, signal: new AbortController().signal,
            // The first write fails as a library's failure would, quoting what it was handed; the CLI then prints its refusal.
            streams: { out: (s) => { if (!thrown) { thrown = true; throw new Error(message); } out += s; }, err: (s) => { err += s; } },
            stdin: async () => '', lines: async function* () {}, input: async function* () {}, read: (path) => readFileSync(path),
        });
        return { status, out, err };
    };
    for (const message of [`TEST: a failure quoting ${known} as its input`, `TEST: ${'x'.repeat(PRINTED_TEXT_MAX - 42)}${known} as its input`]) {
        const said = await run(message);
        assert.equal(said.status, 1, 'an internal failure, exit 1');
        assert.deepEqual([(JSON.parse(said.out) as { code?: unknown }).code, 'detail' in (JSON.parse(said.out) as object)], ['internal', false], `its refusal: ${shown(said.out, [known])}`);
        assert.equal(headKept(said.out + said.err, known), 0, `the outputs keep the first ${headKept(said.out + said.err, known)} of the credential's ${known.length} characters`);
        assert.ok(!`${said.out}${said.err}`.includes('as its input'), `the message in no part: ${shown(said.out + said.err, [known])}`);
    }
});

// @lesson -- red with a part of a type's contract whose words, a declaration's refusal's detail (services/core/src/catalog/contractWords.ts),
// run past what the CLI prints of a peer's text: its last clauses cut where `gb --admin types declare` shows the refusal.
test('@lesson every part\'s words of a type\'s contract reach the CLI whole: none past PRINTED_TEXT_MAX', () => {
    const past = CONTRACT_RULE.map(({ part }) => [part, partRequires(part).length] as const).filter(([, length]) => length > PRINTED_TEXT_MAX);
    assert.deepEqual(past, [], 'each part\'s words within what the CLI prints');
});
