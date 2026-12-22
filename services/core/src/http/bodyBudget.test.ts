// The bodies that would exhaust a parse, sent to the routes that read a body in a process of their own with a heap of 256 MiB
// (services/core/src/http/testing/bodyServer.ts): a body nested five million deep, five million numbers, 650,000 keys no schema
// names -- refused before the parse, whether the masked ingest's peer is the masker or none --, and a session's route's body nested
// deep within its bound, refused before it is read when its bearer or its proof is missing, and at its structure when both are
// there; the process alive after each. And their controls, a flat body of 10 MB, a page's ingest at its bounds and the largest
// valid exchange, which still reach the route. What each answer cost the process is its peak memory, said in the test's diagnostics.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import { exchangeProof, generateClientKey, newNonceSalt } from '../../../../packages/client/src/index.ts';
import { ADMISSION_TICKET_HEADER, SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import { projectIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { sealedFor } from '../repositories/testing/maskedJob.ts';
import { INGEST_BODY_LIMIT_BYTES } from './ingestBody.ts';
import { testTicket } from './testing/admissionTicket.ts';
import { largestIngest } from './testing/largestIngest.ts';

/** The whole run: its child starts, and takes the bodies that would exhaust a parse, most of them of 10 MB, and six other routes' bodies. */
const WAITS = { timeout: 60_000 };

const SCRIPT = fileURLToPath(new URL('./testing/bodyServer.ts', import.meta.url));

type Answer = { readonly status: number; readonly path: string | null; readonly outcome: Record<string, unknown> | null; readonly reached: number; readonly verified: number; readonly maxRssKiB: number };

/** The child, its answers as it writes them, and its end; killed with its test. */
async function child(t: TestContext) {
    const server = spawn(process.execPath, ['--max-old-space-size=256', SCRIPT], {
        env: { ...process.env, TZ: 'UTC', BODY_SERVER_ORIGIN: ORIGIN, BODY_SERVER_NOW: String(IAT * 1000) }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    t.after(() => { if (server.exitCode === null && server.signalCode === null) server.kill('SIGKILL'); });
    const lines: Array<Record<string, unknown>> = [];
    const waiting: Array<() => void> = [];
    let pending = '';
    let stderr = '';
    server.stderr.on('data', (d: Buffer) => { stderr += d.toString('utf8'); });
    server.stdout.on('data', (d: Buffer) => {
        pending += d.toString('utf8');
        for (let end = pending.indexOf('\n'); end !== -1; end = pending.indexOf('\n')) {
            lines.push(JSON.parse(pending.slice(0, end)) as Record<string, unknown>);
            pending = pending.slice(end + 1);
        }
        for (const resolve of waiting.splice(0)) resolve();
    });
    const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => server.on('exit', (code, signal) => resolve({ code, signal })));
    const line = async (n: number): Promise<Record<string, unknown>> => {
        while (lines.length < n) {
            if (t.signal.aborted || server.exitCode !== null || server.signalCode !== null) {
                throw new Error(`the child gave ${lines.length} lines, not ${n}; exit ${server.exitCode} ${server.signalCode}: ${stderr.slice(0, 2_000)}`);
            }
            await new Promise<void>((resolve) => { waiting.push(resolve); setTimeout(resolve, 50); });
        }
        return lines[n - 1];
    };
    const ready = await line(1);
    // The ingest is the internal listener's, every other path the public one's.
    const urlOf = (path: string) => (path === '/v1/ingest' ? ready.internalUrl as string : ready.url as string);
    /** The masked ingest as the masker sends it, on mTLS under its certificate: its status. */
    const onChannel = (headers: Record<string, string>, body: string, signal: AbortSignal) => new Promise<number>((resolve, reject) => {
        const { hostname, port } = new URL(ready.channelUrl as string);
        const payload = Buffer.from(body, 'utf8');
        const request = https.request({
            hostname, port: Number(port), path: '/v1/ingest', method: 'POST', agent: false, signal, ...(ready.masker as { key: string; cert: string }), ca: ready.ca as string, minVersion: 'TLSv1.3',
            servername: SERVICE_IDENTITY.core, checkServerIdentity: () => undefined, headers: { 'content-type': 'application/json', 'content-length': payload.length, ...headers },
        }, (answer) => {
            answer.resume();
            answer.on('end', () => resolve(answer.statusCode ?? 0));
            answer.on('error', reject);
        });
        request.on('error', reject);
        request.end(payload);
    });
    return { urlOf, onChannel, line, lines, exited, alive: () => server.exitCode === null && server.signalCode === null, end: () => server.kill('SIGTERM') };
}

/** The masked ingest on the channel: no path of the core's, the case's mark for it. */
const CHANNEL = 'the channel';
const SHAPED_BEARER = `gbs_${'A'.repeat(43)}`;
const SHAPED = `Bearer ${SHAPED_BEARER}`;
/** A proof the boundary lets through to the body's read, and no route could verify: what a request past its budget needs, to be counted at all. */
const UNREAD_PROOF = { 'gb-request-proof': 'x.y.z' };
const PROJECT = projectIdOf('prj');
const INGEST_HEADERS = { 'x-memory-project-id': PROJECT, 'x-memory-cluster-id': 'default' };
const minimal = { type: 'text', content: 'Met someone.', memoryId: `0${'a'.repeat(31)}`, entityAnchors: [] as string[] };
const ORIGIN = 'https://api.suite.example';
const IAT = 1_800_000_000;


test('the bodies that would exhaust a parse, under a heap of 256 MiB: refused before any parse, and the process alive after each; a flat body of 10 MB, a page\'s ingest at its bounds and the largest valid exchange still reach their route', WAITS, async (t) => {
    const c = await child(t);
    const largestBody = JSON.stringify(largestIngest());
    // Built as text: a value five million deep is past what JSON.stringify can recurse through.
    const deep = `${'['.repeat(5_000_000)}0${']'.repeat(5_000_000)}`;
    const wide = `[${'0,'.repeat(5_000_000)}0]`;
    const edgeDeep = `${'['.repeat(1024 / 2 - 8)}${']'.repeat(1024 / 2 - 8)}`;
    const unknownKeys = `{"source":${JSON.stringify(minimal)},"metadata":{${Array.from({ length: 650_000 }, (_, i) => `"k${i}":0`).join(',')}}}`;
    const sealed = JSON.stringify(sealedFor([]));
    const flat = `{"source":${JSON.stringify({ ...minimal, epoch: 0, content: 'a'.repeat(INGEST_BODY_LIMIT_BYTES - 1_000 - sealed.length) })},"sealed":${sealed}}`;
    // The edge's admission's ticket for the request, as the masker presents it: the body server's route verifies it before the body is read.
    const withKey = () => {
        const idempotencyKey = randomUUID();
        const ticket = testTicket({ subject: 'owner', projectId: PROJECT, spaceId: 'default', idempotencyKey, incarnationId: randomUUID(), nowMs: Date.now() });
        return { ...INGEST_HEADERS, [ADMISSION_TICKET_HEADER]: ticket, 'idempotency-key': idempotencyKey };
    };
    const key = await generateClientKey();
    const providerToken = 'x'.repeat(60 * 1024);
    const cases: Array<[string, string, Record<string, string>, string, number, Record<string, unknown> | ((a: Answer) => boolean)]> = [
        ['nested five million deep, on no channel', '/v1/ingest', withKey(), deep, 401, { reason: 'no_service_identity' }],
        ['nested five million deep, the masker\'s', CHANNEL, withKey(), deep, 400, { refusal: 'body_too_complex', bound: 'depth' }],
        ['five million numbers', CHANNEL, withKey(), wide, 400, { refusal: 'body_too_complex', bound: 'values' }],
        ['650,000 keys no schema names', CHANNEL, withKey(), unknownKeys, 400, { refusal: 'body_too_complex', bound: 'keys' }],
        // A route of a session, its proof and a JSON body, its body nested deep within its 1 KiB: refused before the body is read
        // when the bearer or the proof is missing, and at its structure when both are there.
        ['an edge token\'s body nested deep, no bearer', '/v1/edge-tokens', {}, edgeDeep, 401, { reason: 'no_bearer' }],
        ['an edge token\'s body nested deep, a bearer of a session\'s shape, no proof', '/v1/edge-tokens', { authorization: SHAPED }, edgeDeep, 401, { reason: 'client_proof_missing' }],
        ['an edge token\'s body nested deep, a bearer of a session\'s shape', '/v1/edge-tokens', { authorization: SHAPED, ...UNREAD_PROOF }, edgeDeep, 400, { refusal: 'body_too_complex', bound: 'depth' }],
        ['an exchange nested deep within its 64 KiB', '/v1/sessions', {}, `${'['.repeat(30_000)}${']'.repeat(30_000)}`, 400, { refusal: 'body_too_complex', bound: 'depth' }],
        // Routes of apps, keys, projects and Spaces that read a JSON body, each nested deep within its bound, its bearer and its proof's
        // presence all it is read with before the body: refused at its structure, before any parse.
        ...([
            ['an app', `/v1/projects/${PROJECT}/apps`, 8 * 1024, {}],
            ['a key', `/v1/projects/${PROJECT}/keys`, 16 * 1024, {}],
            ['an adoption', `/v1/projects/${PROJECT}/keys/key_${'a'.repeat(24)}/adoptions`, 16 * 1024, {}],
            ['a revocation of what a subject holds', `/v1/projects/${PROJECT}/key-revocations`, 16 * 1024, {}],
            ['a project', '/v1/projects', 16 * 1024, { 'idempotency-key': randomUUID() }],
            ['a Space', `/v1/projects/${PROJECT}/spaces`, 16 * 1024, { 'idempotency-key': randomUUID() }],
        ] as const).map(([which, path, bound, extra]): [string, string, Record<string, string>, string, number, Record<string, unknown>] => [
            `${which} nested deep within its ${bound / 1024} KiB`, path, { authorization: SHAPED, ...UNREAD_PROOF, ...extra },
            `${'['.repeat(bound / 2 - 8)}${']'.repeat(bound / 2 - 8)}`, 400, { refusal: 'body_too_complex', bound: 'depth' },
        ]),
        // The controls: read, and on to the route's statement, or the identity port.
        ['a flat body of 10 MB', CHANNEL, withKey(), flat, 500, (a) => a.outcome?.failure === 'DatabaseReached'],
        ['a page\'s ingest at its bounds', CHANNEL, withKey(), largestBody, 500, (a) => a.outcome?.failure === 'DatabaseReached'],
        ['the largest valid exchange', '/v1/sessions', {}, JSON.stringify({
            providerToken, clientKey: key.publicJwk, nonceSalt: newNonceSalt(), proof: await exchangeProof(key, { origin: ORIGIN, iat: IAT, providerToken, closeCompromise: true }), closeCompromise: true,
        }), 401, (a) => a.verified === 1],
    ];
    assert.ok(Buffer.byteLength(flat) <= INGEST_BODY_LIMIT_BYTES && Buffer.byteLength(deep) <= INGEST_BODY_LIMIT_BYTES && Buffer.byteLength(wide) <= INGEST_BODY_LIMIT_BYTES);
    for (const [index, [what, path, headers, body, status, expected]] of cases.entries()) {
        const answered = path === CHANNEL ? await c.onChannel(headers, body, t.signal) : await (async () => {
            const response = await fetch(`${c.urlOf(path)}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body, signal: t.signal });
            await response.text();
            return response.status;
        })();
        const answer = await c.line(index + 2) as unknown as Answer;
        assert.equal(answered, status, `${what}: ${JSON.stringify(answer)}`);
        if (typeof expected === 'function') assert.ok(expected(answer), `${what}: ${JSON.stringify(answer)}`);
        else assert.deepEqual(answer.outcome, expected, what);
        assert.ok(c.alive(), `${what}: the process alive`);
        t.diagnostic(`${what}: ${status}, peak RSS of the process so far ${answer.maxRssKiB} KiB`);
    }
    c.end();
    assert.deepEqual(await c.exited, { code: 0, signal: null }, 'ended by the suite, and by nothing before');
});
