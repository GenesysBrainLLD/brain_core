// The agent's scenario for whoever does not seal, whole, on
// the real servers and tables, through the product's clients: A PERSON WITH A BOUND CLI makes a workspace and a Space (`gb --admin`), mints
// an edge token (`gb auth edge-token --out`, its one line for curl in a file of its own at 0600) and ingests with curl through the edge, the
// job read back the same way once the worker ran; AN MCP HOST signs the person in through the authorization server -- its client id a
// metadata document fetched over HTTPS, PKCE S256, the provider's sign-in and the consent page --, redeems its code, ingests through the
// hosted MCP and reads its job. No secret in any output: the CLI's streams, curl's, the authorization server's answers but the token
// endpoint's own, the hosted MCP's answers, the core's lines and answers, the masker's lines; and the canary of the content nowhere in the
// core, beside the memory id found where it goes. Needs a server: DATABASE_URL, or the pinned one (tools/db-up). TEST MATERIAL ONLY:
// every key, certificate, token and keychain is the worlds'.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bearerSecretHash } from '../../services/core/src/bearer/bearerSecret.ts';
import { CONSENT_COOKIE } from '../../services/core/src/http/oauthRoutes.ts';
import { STATE_COOKIE } from '../../services/core/src/oauth/stateCookie.ts';
import type { Reply } from '../../services/core/src/http/testing/harness.ts';
import { authorizationQuery, hostAt, locationOf, RESOURCE } from '../../services/core/src/oauth/testing/authorizationWorld.ts';
import { HOST } from '../../services/core/src/oauth/testing/metadataServer.ts';
import { liveEdgeCredential } from '../../services/core/src/repositories/edgeCredential.ts';
import { AUTHORIZATION_URI } from '../../services/core/src/session/testing/identityProvider.ts';
import { ok } from '../clients/testing/person.ts';
import { PERSON, clientsWorld, type ClientsWorld } from '../clients/testing/world.ts';
import { EDGE_HOST, EDGE_ORIGIN, holdingIn, newMemoryId, sendTo } from './testing/world.ts';

const WAITS = { timeout: 240_000 };
const CANARY = 'Zorabel Nuvvik';
const DOUBLE = { names: [{ surface: CANARY, category: 'person' as const }] };
/** Every token of a secret's forms: a session's bearer, an API key, an edge credential, a refresh token. */
const SECRET_FORMS = /gb[sker]_[A-Za-z0-9_-]{20,}/;
const MCP_VERSION = '2026-07-28';
const MCP_META = { 'io.modelcontextprotocol/protocolVersion': MCP_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };

/** The edge of a world that runs one. */
function edgeOf(world: ClientsWorld): NonNullable<ClientsWorld['edge']> {
    assert.ok(world.edge !== null, 'the world runs the edge');
    return world.edge;
}

/** Nothing of a secret's form in `text`, nor any of `secrets` itself. */
function noSecret(where: string, text: string, secrets: readonly string[]): void {
    for (const secret of secrets) assert.ok(!text.includes(secret), `${where}: a secret of the scenario`);
    assert.doesNotMatch(text, SECRET_FORMS, `${where}: a token of a secret's form`);
}

/** curl as a person runs it against the edge: the header file the CLI wrote, the edge's TEST authority, its name resolved to 127.0.0.1. */
function curl(world: ClientsWorld, header: string, args: readonly string[]): Promise<{ readonly status: number; readonly body: unknown; readonly stdout: string; readonly stderr: string }> {
    const edge = edgeOf(world);
    const ca = join(world.home, 'edge-ca.pem');
    writeFileSync(ca, edge.ca, { mode: 0o600 });
    return new Promise((resolve, reject) => {
        const child = spawn('curl', ['-sS', '--resolve', `${EDGE_HOST}:${edge.port}:127.0.0.1`, '--cacert', ca, '-H', `@${header}`, '-w', '\n%{http_code}', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
        child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
        child.on('error', reject);
        child.on('close', () => {
            const cut = stdout.lastIndexOf('\n');
            const text = stdout.slice(0, cut);
            resolve({ status: Number(stdout.slice(cut + 1)), body: text === '' ? undefined : JSON.parse(text), stdout, stderr });
        });
    });
}

/** A request to the hosted MCP, its transport's headers as a host sends them. */
async function mcp(world: ClientsWorld, bearer: string, method: string, params: Record<string, unknown>) {
    const edge = edgeOf(world);
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { _meta: MCP_META, ...params } }), 'utf8');
    return sendTo(edge.port, edge.ca, 'POST', '/mcp', {
        host: `${EDGE_HOST}:${edge.port}`, authorization: `Bearer ${bearer}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream',
        'mcp-protocol-version': MCP_VERSION, 'mcp-method': method, ...(method === 'tools/call' ? { 'mcp-name': String(params.name) } : {}),
    }, body);
}

/** Where a secret or the canary is in the core and the masker. */
const holding = (world: ClientsWorld, needle: string) => holdingIn(world.h, needle, { 'the masker\'s lines': world.maskerLines.join('') });

test('a person with a bound CLI: gb auth edge-token into its file at 0600, then curl -H @file through the edge, the ingest 202 and its job read back; the gbe_ on no output, the canary nowhere in the core', WAITS, async (t) => {
    const world = await clientsWorld(t, { edge: true, double: DOUBLE });
    const edge = edgeOf(world);
    const keychain = world.keychain !== null;
    const session = join(world.home, 'session.env');
    const outputs: Array<readonly [string, string]> = [];
    const gb = async <T>(step: string, args: readonly string[], env: Readonly<Record<string, string>> = {}): Promise<T> => {
        const run = await world.gb(args, { env });
        outputs.push([`${step}'s stdout`, run.stdout], [`${step}'s stderr`, run.stderr]);
        return ok<T>(run, step);
    };
    await gb('gb profile add', world.profileArgs());
    await gb('gb auth login', ['auth', 'login', ...(keychain ? [] : ['--out', session])]);
    const agent: Record<string, string> = keychain ? {} : { GB_CREDENTIALS: session };
    const { projectId } = await gb<{ projectId: string }>('gb --admin projects create', ['--admin', 'projects', 'create', 'TEST-project']);
    const { spaceId } = await gb<{ spaceId: string }>('gb --admin spaces create', ['--admin', 'spaces', 'create', 'notes', '--project', projectId]);
    const header = join(world.home, 'edge.header');
    const minted = await gb<{ audience: string; stored: { kind: string; location: string } }>('gb auth edge-token', ['auth', 'edge-token', '--out', header], agent);
    assert.deepEqual([minted.audience, minted.stored], ['edge-rest', { kind: 'file-0600', location: header }]);
    // The file the CLI wrote: one of its own at 0600, its one line the header curl sends.
    const stat = lstatSync(header);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && (stat.mode & 0o777) === 0o600, 'a file of its own at 0600');
    const matched = /^Authorization: Bearer (gbe_[A-Za-z0-9_-]{43})\n$/.exec(readFileSync(header, 'utf8'));
    assert.ok(matched !== null, 'one line, the header and the gbe_');
    const token = matched[1] as string;
    assert.equal((await liveEdgeCredential(world.h.database.db, { tokenHash: bearerSecretHash(token), at: world.h.clock.now(), audience: 'edge-rest' })).length, 1, 'the gbe_ holds at the REST edge');

    // The ingest by curl, its content in clear on TLS to the edge; the job read back once the worker ran, by curl again.
    const memoryId = newMemoryId();
    const body = join(world.home, 'ingest.json');
    writeFileSync(body, JSON.stringify({ memoryId, content: `TEST: met ${CANARY} at the station.` }), { mode: 0o600 });
    const ingested = await curl(world, header, ['-X', 'POST', '-H', 'content-type: application/json', '-H', `idempotency-key: ${randomUUID()}`,
        '--data-binary', `@${body}`, `${EDGE_ORIGIN}:${edge.port}/v1/projects/${projectId}/spaces/${spaceId}/memories`]);
    assert.equal(ingested.status, 202, ingested.stdout);
    const { jobId, state } = ingested.body as { jobId: string; state: string };
    assert.equal(state, 'queued');
    const worker = await world.worker(t);
    await worker.ended(1);
    const read = await curl(world, header, [`${EDGE_ORIGIN}:${edge.port}/v1/projects/${projectId}/jobs/${jobId}`]);
    assert.equal(read.status, 200, read.stdout);
    assert.deepEqual([(read.body as { jobId: string }).jobId, (read.body as { state: string }).state], [jobId, 'succeeded']);
    outputs.push(['curl\'s ingest', `${ingested.stdout}${ingested.stderr}`], ['curl\'s job', `${read.stdout}${read.stderr}`]);

    // No secret on any output; the gbe_ itself, the canary of the scenario, in the sessions' table alone, by its digest: never in clear.
    assert.match(token, SECRET_FORMS, 'the control: the pattern finds the gbe_ itself');
    for (const [where, text] of outputs) noSecret(where, text, [token]);
    assert.deepEqual(await holding(world, token), [], 'the gbe_ in clear nowhere in the core, its lines, its answers, the masker\'s lines');
    assert.ok((await holding(world, bearerSecretHash(token))).includes('core.authentication_sessions'), 'the control: its digest where the core keeps it');
    assert.deepEqual(await holding(world, CANARY), [], 'the content\'s clear text nowhere in the core');
    assert.ok((await holding(world, memoryId)).includes('core.ingest_jobs'), 'the positive control: the memory id where it goes');
});

test('an MCP host: the person signed in through the authorization server, its client id a metadata document and PKCE S256, the code redeemed; then the hosted MCP ingests and reads its job; no secret on any answer but the token endpoint\'s', WAITS, async (t) => {
    const world = await clientsWorld(t, { edge: true, double: DOUBLE });
    const edge = edgeOf(world);
    const h = world.h;
    // The person's workspace, as the other scenario makes it, through the administrator's session the exchange mints.
    const admin = await h.signIn(PERSON, { use: 'admin' });
    const project = await h.request('POST', '/v1/projects', { headers: { authorization: `Bearer ${admin.bearer}`, 'idempotency-key': randomUUID() }, body: { name: 'TEST-project' } });
    assert.equal(project.status, 201, JSON.stringify(project.body));
    const projectId = (project.body as { projectId: string }).projectId;
    const space = await h.request('POST', `/v1/projects/${projectId}/spaces`, { headers: { authorization: `Bearer ${admin.bearer}`, 'idempotency-key': randomUUID() }, body: { name: 'notes' } });
    assert.equal(space.status, 201, JSON.stringify(space.body));
    const spaceId = (space.body as { spaceId: string }).spaceId;

    // The host's document, at its client id; the browser's steps as a person takes them, the redirects kept.
    const host = hostAt(edge.hosts, '/client.json', [`https://${HOST}/callback`]);
    const answers: Array<readonly [string, Reply]> = [];
    const step = async (what: string, reply: Promise<Reply>) => {
        const answered = await reply;
        answers.push([what, answered]);
        return answered;
    };
    const asked = await step('the authorization', h.request('GET', `/oauth/authorize?${authorizationQuery(host)}`, { redirect: 'manual' }));
    assert.equal(asked.status, 302, JSON.stringify(asked.body));
    // The client's state, in the cookie the browser carries to the consent's POST, never in a row.
    const stateCookie = asked.headers.getSetCookie().find((c) => c.startsWith(`${STATE_COOKIE}=`))?.split(';')[0];
    assert.ok(stateCookie !== undefined, 'the state\'s cookie');
    const atProvider = locationOf(asked);
    assert.equal(`${atProvider.origin}${atProvider.pathname}`, AUTHORIZATION_URI, 'the browser sent to the provider');
    assert.deepEqual(edge.hosts.asked, ['/client.json'], 'the host\'s document fetched once, over HTTPS');
    const back = new URL(h.idp.authorize(atProvider.href, PERSON));
    const page = await step('the provider\'s return', h.request('GET', `${back.pathname}${back.search}`, { redirect: 'manual' }));
    assert.equal(page.status, 200, String(page.body));
    const consentToken = /name="consent_token" value="([^"]*)"/.exec(String(page.body))?.[1];
    const cookie = page.headers.getSetCookie().find((c) => c.startsWith(`${CONSENT_COOKIE}=`))?.split(';')[0];
    assert.ok(consentToken !== undefined && cookie !== undefined, 'the consent page, its token and its cookie');
    const approved = await step('the approval', h.request('POST', '/oauth/consent', {
        redirect: 'manual', rawBody: new URLSearchParams({ consent_token: consentToken, decision: 'approve' }).toString(),
        headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `${cookie}; ${stateCookie}` },
    }));
    assert.equal(approved.status, 302, JSON.stringify(approved.body));
    const callback = locationOf(approved);
    assert.deepEqual([`${callback.origin}${callback.pathname}`, callback.searchParams.get('state'), callback.searchParams.get('iss')], [host.redirectUri, host.state, h.authorizationServer.issuer]);
    const code = callback.searchParams.get('code');
    assert.ok(code !== null, 'the code, sent back to the host');
    const redeemed = await h.request('POST', '/oauth/token', {
        rawBody: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: host.verifier, client_id: host.clientId, redirect_uri: host.redirectUri, resource: RESOURCE }).toString(),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    assert.equal(redeemed.status, 200, JSON.stringify(redeemed.body));
    const tokens = redeemed.body as { access_token: string; refresh_token: string; token_type: string };
    assert.match(tokens.access_token, /^gbe_[A-Za-z0-9_-]{43}$/);
    assert.equal(tokens.token_type.toLowerCase(), 'bearer');

    // The hosted MCP: the ingest masked, its job's id the result; the job's state in one call.
    const called = await mcp(world, tokens.access_token, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId, spaceId, content: `TEST: met ${CANARY} at noon.` } });
    assert.equal(called.status, 200, called.text);
    const result = (called.body as { result: { isError?: boolean; structuredContent: { jobId: string; status: string } } }).result;
    assert.deepEqual([result.isError, result.structuredContent.status], [undefined, 'Accepted'], called.text);
    const worker = await world.worker(t);
    await worker.ended(1);
    const state = await mcp(world, tokens.access_token, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId, jobId: result.structuredContent.jobId } });
    assert.equal(state.status, 200, state.text);
    assert.equal((state.body as { result: { structuredContent: { state: string } } }).result.structuredContent.state, 'succeeded');

    // No secret on any answer but the token endpoint's, whose access and refresh tokens are the host's to hold -- the code and the
    // consent page's token ride on the steps that carry them, the approval's redirect and the page, and on no other --; and neither token
    // in clear in the core.
    for (const [what, reply] of answers) noSecret(`${what}'s answer`, `${JSON.stringify(reply.body)}${JSON.stringify([...reply.headers])}`, [tokens.access_token, tokens.refresh_token, host.verifier]);
    noSecret('the authorization\'s answer', JSON.stringify([...asked.headers]), [code, consentToken]);
    noSecret('the hosted MCP\'s answers', `${called.text}${state.text}${JSON.stringify(called.headers)}${JSON.stringify(state.headers)}`,
        [tokens.access_token, tokens.refresh_token, code, consentToken, host.verifier]);
    for (const secret of [tokens.access_token, tokens.refresh_token]) {
        assert.match(secret, SECRET_FORMS, 'the control: the pattern finds the token itself');
        assert.deepEqual(await holding(world, secret), [], 'a token in clear nowhere in the core');
    }
    assert.ok((await holding(world, bearerSecretHash(tokens.access_token))).includes('core.authentication_sessions'), 'the control: the gbe_\'s digest where the core keeps it');
    assert.ok((await holding(world, bearerSecretHash(tokens.refresh_token))).includes('core.oauth_refresh_tokens'), 'the control: the refresh\'s digest where the core keeps it');
    assert.deepEqual(await holding(world, CANARY), [], 'the content\'s clear text nowhere in the core');
    const [job] = await world.h.scratch.sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.ingest_jobs WHERE job_id = ${result.structuredContent.jobId}`;
    assert.match(job?.memory_id ?? '', /^[0-7][a-f0-9]{31}$/, 'its memory id the edge minted, in a client\'s form');
    assert.ok((await holding(world, job!.memory_id)).includes('core.ingest_jobs'), 'the positive control: the memory id where it goes');
});
