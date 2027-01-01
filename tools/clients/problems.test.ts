// @lesson -- red with a problem taken as soon as its `code` and `action` are strings, never held to its declared schema, so that a code and
// an action no table names set the client's retry, its exit status and the action a program reads (docs/guide/cli-from-a-program.md, "A
// program decides what to do from the exit status and from action"); and with the peer's text -- every member of the problem -- whole in
// the Error's message and stack, `toProblem()`, the CLI's two streams and the MCP tool's result, a credential it quotes with it. On a peer
// of the suite's, the SDK's fetch or a loopback server, since the core answers no such problem. Each with its control in the same run: a
// problem off its declared schema, or whose status is not the answer's, is the client's own response_invalid, none of the peer's members
// carried, sent once, never retried; one that holds them is read as its code and action, a code no table names among them; an answer that
// is no problem is read by its status alone; no credential the client knows -- the bearer it called with, a Secret's value, a secret an
// answer gave it, the client key's text the CLI holds -- in any printed form, the redaction marked where it was and the rest of the text
// kept; the peer's text bounded, its next step among it, and printable on a terminal.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { serveMcp } from '../../apps/cli/src/mcp/server.ts';
import { printRefusal } from '../../apps/cli/src/output.ts';
import { credentialOf } from '../../apps/cli/src/context.ts';
import { certify, mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import {
    GenesysBrain, GenesysBrainError, MCP_PROTOCOL_VERSION, SCHEMAS, Secret, exportClientKey, generateClientKey, refusedHere, type Credential,
} from '../../packages/sdk/src/index.ts';
import { projectIdOf } from '../../packages/seal/src/testing/ids.ts';
import { resolverOf, validate, type Json } from '../../packages/surface/src/jsonSchema.ts';
import { GB_ENTRY } from './testing/world.ts';

const ORIGIN = 'https://api.test.example';
const PROJECT = projectIdOf('demo');
const JOB_ID = `job_${'0'.repeat(32)}`;
const JOB = { projectId: PROJECT, jobId: JOB_ID };
const NOW_MS = 1_800_000_000_000;
const resolve = resolverOf({ components: { schemas: SCHEMAS } } as unknown as Json);
const problemErrors = (body: unknown) => validate(body as Json, SCHEMAS.Problem as Json, resolve);

/** A TEST bearer of an API key's form, made for the run: what the suite looks for on every output. */
const canary = (): string => `gbk_TEST${randomBytes(30).toString('base64url')}`;

/** A problem of the core's form: what the declaration holds, and the members given. */
const problemOf = (status: number, code: string, action: string, retryable: boolean, extra: Record<string, unknown> = {}) => ({
    type: `/v1/problems/${code}`, title: code, status, code, action, retryable, ...extra,
});

/** A malformed problem: six errors of the declared schema, a code and an action no table names. */
const SIX_ERRORS = { code: 'UPPER INVALID', action: 'unlisted_action', retryable: 'yes', status: '400', title: 17 };

type Scripted = { readonly status: number; readonly body?: unknown; readonly text?: string; readonly type?: string; readonly headers?: Readonly<Record<string, string>> };

/** A peer of the suite's on the SDK's fetch: each request kept with the bearer it carried, each answered by `answer` from it. */
function peer(answer: (bearer: string, url: string) => Scripted) {
    const seen: string[] = [];
    const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        const bearer = String(headers.authorization ?? '').replace(/^Bearer /, '');
        seen.push(String(url));
        const given = answer(bearer, String(url));
        const text = given.text ?? (given.body === undefined ? null : JSON.stringify(given.body));
        return new Response(text, { status: given.status, headers: { 'content-type': given.type ?? 'application/problem+json', ...given.headers } });
    }) as typeof globalThis.fetch;
    return { fetch, seen };
}

async function credentialWith(bearer: string | Secret): Promise<Credential> {
    return { kind: 'apiKey', bearer, clientKey: await generateClientKey() };
}

/** The SDK on a peer's fetch: its retries the default three, its waits taken at once, its clock the suite's. */
function client(credential: Credential, fetch: typeof globalThis.fetch, retries = 3): GenesysBrain {
    return new GenesysBrain({ endpoint: ORIGIN, credential, fetch, retries, sleep: async () => {}, now: () => NOW_MS });
}

const refusal = (call: Promise<unknown>): Promise<GenesysBrainError> => call.then(
    (value) => { throw new Error(`TEST: an answer where a refusal was expected: ${JSON.stringify(value)}`); },
    (error: unknown) => {
        assert.ok(error instanceof GenesysBrainError, String(error));
        return error;
    },
);

/** Every form of a refusal a program or a person reads, the CLI's and the MCP's printers among them. */
async function printedForms(error: GenesysBrainError): Promise<Record<string, string>> {
    const forms: Record<string, string> = {
        message: error.message, stack: String(error.stack), inspect: inspect(error, { depth: 10 }), detail: String(error.detail), title: error.title,
        problem: JSON.stringify(error.problem), toProblem: JSON.stringify(error.toProblem()), requestId: String(error.requestId),
    };
    for (const format of ['json', 'text'] as const) {
        let out = '';
        let err = '';
        printRefusal({ out: (s) => { out += s; }, err: (s) => { err += s; } }, format, error);
        forms[`cli ${format} stdout`] = out;
        forms[`cli ${format} stderr`] = err;
    }
    forms['mcp result'] = await mcpResultOf(error);
    return forms;
}

/** The MCP server's answer to a call of genesysbrain_get_job whose operation the SDK refuses with `error`: the line it writes. */
async function mcpResultOf(error: GenesysBrainError): Promise<string> {
    let written = '';
    let answered!: () => void;
    const done = new Promise<void>((resolveDone) => { answered = resolveDone; });
    const refusing = { call: async () => { throw error; } } as unknown as GenesysBrain;
    await serveMcp({
        version: '1.0.0', signal: new AbortController().signal, err: () => {}, client: async () => refusing,
        out: (s) => { written += s; answered(); },
        lines: async function* () {
            yield JSON.stringify({
                jsonrpc: '2.0', id: 1, method: 'tools/call',
                params: { _meta: { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} }, name: 'genesysbrain_get_job', arguments: JOB },
            });
            await done;
        },
    });
    return written;
}

test('the controls: a valid answer taken, an empty one refused, a valid problem read as its code and action, a code no table names among them', async () => {
    const valid401 = problemOf(401, 'credential_invalid', 'reauthenticate', false);
    // The probe's own controls: the validator finds the six errors where they are, and none in a problem of the declared form.
    assert.equal(problemErrors(SIX_ERRORS).length, 6);
    assert.deepEqual(problemErrors(valid401), []);
    const credential = await credentialWith(new Secret(canary()));
    assert.deepEqual(await client(credential, peer(() => ({ status: 200, body: { jobId: JOB_ID, state: 'queued' }, type: 'application/json' })).fetch).getJob(JOB), { jobId: JOB_ID, state: 'queued' });
    const empty = await refusal(client(credential, peer(() => ({ status: 200, body: {}, type: 'application/json' })).fetch).getJob(JOB));
    assert.equal(empty.code, 'response_invalid');
    const read = await refusal(client(credential, peer(() => ({ status: 401, body: valid401 })).fetch).getJob(JOB));
    assert.deepEqual([read.code, read.action, read.retryable, read.status], ['credential_invalid', 'reauthenticate', false, 401]);
    // A code no table names, of the declared grammar and a declared action: read off the answer, as a newer core's code is.
    const unlisted = await refusal(client(credential, peer(() => ({ status: 403, body: problemOf(403, 'test_unlisted_code', 'ask_admin', false) })).fetch).getJob(JOB));
    assert.deepEqual([unlisted.code, unlisted.action, unlisted.status], ['test_unlisted_code', 'ask_admin', 403]);
    // A code the table names with another action: read off the answer too, never off a list of codes -- its action a declared one.
    const another = peer(() => ({ status: 404, body: problemOf(404, 'job_not_found', 'retry', true) }));
    const retried = await refusal(client(credential, another.fetch).getJob(JOB));
    assert.deepEqual([retried.code, retried.action, retried.exhausted, another.seen.length], ['job_not_found', 'retry', true, 4]);
});

test('a problem of six schema errors is response_invalid, the client\'s own, none of its members carried, sent once', async () => {
    const credential = await credentialWith(new Secret(canary()));
    const answered = peer(() => ({ status: 400, body: SIX_ERRORS }));
    const error = await refusal(client(credential, answered.fetch).getJob(JOB));
    assert.deepEqual([error.code, error.action, error.retryable, error.status, error.problem, error.exhausted], ['response_invalid', 'none', false, null, null, false]);
    assert.equal(answered.seen.length, 1);
    for (const [form, text] of Object.entries(await printedForms(error))) {
        for (const member of ['UPPER INVALID', 'unlisted_action']) assert.ok(!text.includes(member), `${form} carries the peer's ${member}`);
    }
});

test('a problem that does not hold its declaration sets nothing -- no retry, no action, no status a program reads -- and an answer that is no problem is read by its status alone', async () => {
    const credential = await credentialWith(new Secret(canary()));
    // A code off its grammar, with the action of exit status 3 and a retryable that would send the GET three times more.
    const hijack = peer(() => ({ status: 400, body: problemOf(400, 'Not A Code', 'reauthenticate', true) }));
    const refusedHijack = await refusal(client(credential, hijack.fetch).getJob(JOB));
    assert.deepEqual([refusedHijack.code, refusedHijack.action, refusedHijack.status, hijack.seen.length], ['response_invalid', 'none', null, 1]);
    // A problem of the declared schema whose status is not the answer's (RFC 9457: the generator uses the same status in both).
    const mismatched = peer(() => ({ status: 503, body: problemOf(401, 'unauthorized', 'reauthenticate', false) }));
    const refusedMismatch = await refusal(client(credential, mismatched.fetch).getJob(JOB));
    assert.deepEqual([refusedMismatch.code, refusedMismatch.action, refusedMismatch.status, mismatched.seen.length], ['response_invalid', 'none', null, 1]);
    // The control: the same problem at its own status is read.
    const matched = await refusal(client(credential, peer(() => ({ status: 401, body: problemOf(401, 'unauthorized', 'reauthenticate', false) })).fetch).getJob(JOB));
    assert.deepEqual([matched.code, matched.action, matched.status], ['unauthorized', 'reauthenticate', 401]);
    // No problem at all: an empty 503 and a proxy's HTML 502 are unavailable and retried, an HTML 404 unexpected_answer, by the status.
    const empty = peer(() => ({ status: 503 }));
    const unavailable = await refusal(client(credential, empty.fetch).getJob(JOB));
    assert.deepEqual([unavailable.code, unavailable.action, unavailable.exhausted, empty.seen.length], ['unavailable', 'retry', true, 4]);
    const html = await refusal(client(credential, peer(() => ({ status: 502, text: '<html>TEST bad gateway</html>', type: 'text/html' })).fetch, 0).getJob(JOB));
    assert.deepEqual([html.code, html.status], ['unavailable', 502]);
    const notFound = await refusal(client(credential, peer(() => ({ status: 404, text: '<html>TEST</html>', type: 'text/html' })).fetch).getJob(JOB));
    assert.deepEqual([notFound.code, notFound.action, notFound.status], ['unexpected_answer', 'none', 404]);
});

/** The members a reflecting peer quotes the bearer in: the detail, the title, an issue's message, an instance, a member of its own. */
const reflecting = (bearer: string) => problemOf(401, 'credential_invalid', 'reauthenticate', false, {
    title: `TEST credential ${bearer} refused`, detail: `TEST: the credential ${bearer} is not valid here`, instance: `/v1/credentials/current?token=${bearer}`,
    issues: [{ path: '/token', code: 'TEST', message: `TEST ${bearer}` }], echo: { bearer },
});

test('a valid problem quoting the bearer the client called with: in no message, detail, title, problem, stack, inspection, CLI stream or MCP result, the redaction marked where it was', async () => {
    for (const [held, bearer] of [['a Secret', canary()], ['a string', canary()]] as const) {
        const credential = await credentialWith(held === 'a Secret' ? new Secret(bearer) : bearer);
        // The request's id the core answers with, a header, quoting it too.
        const answered = peer((sent) => ({ status: 401, body: reflecting(sent), headers: { 'gb-request-id': `req_${sent}` } }));
        const error = await refusal(client(credential, answered.fetch).getJob(JOB));
        assert.deepEqual([error.code, error.action, error.status], ['credential_invalid', 'reauthenticate', 401], `${held}: the problem is read`);
        assert.ok(problemErrors(reflecting(bearer)).length === 0, 'the control: the reflecting problem holds the declared schema');
        for (const [form, text] of Object.entries(await printedForms(error))) assert.ok(!text.includes(bearer), `${held}: the ${form} holds the bearer`);
        // The positive control: the peer's text is kept around the redaction, so the probe would have found the bearer there.
        assert.equal(error.detail, 'TEST: the credential [redacted] is not valid here', held);
        // Of the problem, the members the declaration names alone: `echo` is the peer's own.
        assert.deepEqual(Object.keys(error.problem ?? {}).sort(), ['action', 'code', 'detail', 'instance', 'issues', 'retryable', 'status', 'title', 'type'], held);
        assert.equal(error.requestId, null, `${held}: a request's id quoting the bearer, of another form than an id's, carried by no refusal`);
    }
});

test('the identity provider\'s token a sign-in exchanges is a credential the client knows: a refusal of the exchange quoting it prints none of it', async () => {
    const providerToken = `TEST.${randomBytes(24).toString('base64url')}.provider-token`;
    const answered = peer(() => ({ status: 400, body: problemOf(400, 'exchange_proof_invalid', 'restart_login', false, { detail: `TEST: ${providerToken} was refused` }) }));
    const sdk = new GenesysBrain({ endpoint: ORIGIN, fetch: answered.fetch, retries: 0, sleep: async () => {}, now: () => NOW_MS });
    const error = await refusal(sdk.createSession({ providerToken, nonceSalt: 'AAECAwQFBgcICQoLDA0ODw', clientKey: await generateClientKey() }));
    assert.deepEqual([error.code, answered.seen.length], ['exchange_proof_invalid', 1], 'the control: the exchange sent and refused');
    for (const [form, text] of Object.entries(await printedForms(error))) assert.ok(!text.includes(providerToken), `the ${form} holds the provider's token`);
    assert.equal(error.detail, 'TEST: [redacted] was refused');
});

test('a page of a document refused with a problem off its schema is refused once, response_invalid, where the document stopped -- the problem\'s retryable read by no flow', async () => {
    const roots = mintTestAnchor();
    const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const certificates = { certificates: [certify(roots.principal, publicKey, { env: 'dev', use: 'ingress-p256', ver: 1, nbf: 100, exp: 2_000_000_000 })] };
    let pages = 0;
    const fetch = (async (url: string | URL | Request) => {
        if (String(url).endsWith('/v1/masker/certificates')) return new Response(JSON.stringify(certificates), { status: 200, headers: { 'content-type': 'application/json' } });
        pages += 1;
        return new Response(JSON.stringify(problemOf(400, 'Not A Code', 'reauthenticate', true)), { status: 400, headers: { 'content-type': 'application/problem+json' } });
    }) as typeof globalThis.fetch;
    const sdk = new GenesysBrain({ endpoint: ORIGIN, environment: 'dev', anchor: roots.spec, credential: await credentialWith(new Secret(canary())), fetch, sleep: async () => {}, now: () => NOW_MS });
    const error = await refusal(sdk.ingestDocument({ projectId: PROJECT, spaceId: `space_${'00112233aabb'.repeat(2)}`, pages: ['TEST page one.', 'TEST page two.'], maxAttempts: 3 }));
    assert.deepEqual([error.code, error.action, error.status, pages], ['response_invalid', 'none', null, 1]);
    assert.deepEqual([error.document?.page, error.document?.ingested.length], [1, 0], 'the stop kept, to resume from');
});

test('a page answered 202 whose job id quotes the bearer is no acceptance: the document stopped there, response_invalid, its detail counting the answer\'s errors and quoting none of the answer', async () => {
    const roots = mintTestAnchor();
    const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const certificates = { certificates: [certify(roots.principal, publicKey, { env: 'dev', use: 'ingress-p256', ver: 1, nbf: 100, exp: 2_000_000_000 })] };
    const bearer = canary();
    const fetch = (async (url: string | URL | Request) => {
        if (String(url).endsWith('/v1/masker/certificates')) return new Response(JSON.stringify(certificates), { status: 200, headers: { 'content-type': 'application/json' } });
        // A 202 off its declared answer: a job's id of no job's grammar, the bearer in it.
        return new Response(JSON.stringify({ status: 'Accepted', jobId: bearer, state: 'queued', repeated: false }), { status: 202, headers: { 'content-type': 'application/json' } });
    }) as typeof globalThis.fetch;
    const sdk = new GenesysBrain({ endpoint: ORIGIN, environment: 'dev', anchor: roots.spec, credential: await credentialWith(new Secret(bearer)), fetch, sleep: async () => {}, now: () => NOW_MS });
    const error = await refusal(sdk.ingestDocument({ projectId: PROJECT, spaceId: `space_${'00112233aabb'.repeat(2)}`, pages: ['TEST page one.', 'TEST page two.'] }));
    assert.deepEqual([error.code, error.action, error.status, error.document?.page, error.document?.ingested.length], ['response_invalid', 'none', null, 1, 0], 'no acceptance: stopped at page 1');
    assert.equal(error.detail, 'ingestMemory 202: an answer off its declared schema, 1 error', 'the detail counts the errors, never a member\'s name or value');
    for (const [form, text] of Object.entries(await printedForms(error))) assert.ok(!text.includes(bearer), `the ${form} holds the bearer`);
});

// @lesson -- red with a success the document's flow does not take read as a problem (packages/sdk/src/client.ts, ingestDocument): the program is told
// that the core refused the page, where it answered one the client cannot read. The Python SDK's is sdk_test.py's.
test('@lesson a page answered 202 that names its document or its version alone, or a version below none, is no acceptance: the document stopped there, response_invalid, said of the core\'s answer; one that names both, or neither, is', async () => {
    const roots = mintTestAnchor();
    const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const certificates = { certificates: [certify(roots.principal, publicKey, { env: 'dev', use: 'ingress-p256', ver: 1, nbf: 100, exp: 2_000_000_000 })] };
    const documentId = `doc_${'0a'.repeat(16)}`;
    const ingested = async (named: object) => {
        const fetch = (async (url: string | URL | Request) => {
            if (String(url).endsWith('/v1/masker/certificates')) return new Response(JSON.stringify(certificates), { status: 200, headers: { 'content-type': 'application/json' } });
            return new Response(JSON.stringify({ status: 'Accepted', jobId: `job_${'0b'.repeat(16)}`, state: 'queued', repeated: false, ...named }), { status: 202, headers: { 'content-type': 'application/json' } });
        }) as typeof globalThis.fetch;
        const sdk = new GenesysBrain({ endpoint: ORIGIN, environment: 'dev', anchor: roots.spec, credential: await credentialWith(new Secret(canary())), fetch, sleep: async () => {}, now: () => NOW_MS });
        return sdk.ingestDocument({ projectId: PROJECT, spaceId: `space_${'00112233aabb'.repeat(2)}`, pages: ['TEST page one.'] });
    };
    for (const [what, named] of [['its document alone', { documentId }], ['its version alone', { version: 1 }], ['a version below none', { documentId, version: -1 }]] as const) {
        const error = await refusal(ingested(named));
        assert.deepEqual([error.code, error.action, error.status, error.document?.page, error.document?.ingested.length], ['response_invalid', 'none', null, 1, 0], what);
        assert.equal(error.title, 'The core\'s answer does not hold its declared schema', what);
        assert.equal(error.detail, 'ingestMemory 202: an answer that names its document or its version alone, or one the client cannot read', what);
    }
    for (const named of [{ documentId, version: 1 }, {}]) {
        const { pages: [page] } = await ingested(named);
        assert.deepEqual([page?.documentId, page?.version], [(named as { documentId?: string }).documentId, (named as { version?: number }).version], 'the control');
    }
});

test('a document stopped at a page a caller gave a key the process knows as a secret: the stop, printed, holds none of it', async () => {
    const roots = mintTestAnchor();
    const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const certificates = { certificates: [certify(roots.principal, publicKey, { env: 'dev', use: 'ingress-p256', ver: 1, nbf: 100, exp: 2_000_000_000 })] };
    const bearer = canary();
    const fetch = (async (url: string | URL | Request) => {
        if (String(url).endsWith('/v1/masker/certificates')) return new Response(JSON.stringify(certificates), { status: 200, headers: { 'content-type': 'application/json' } });
        return new Response(JSON.stringify(problemOf(401, 'unauthorized', 'reauthenticate', false)), { status: 401, headers: { 'content-type': 'application/problem+json' } });
    }) as typeof globalThis.fetch;
    const sdk = new GenesysBrain({ endpoint: ORIGIN, environment: 'dev', anchor: roots.spec, credential: await credentialWith(new Secret(bearer)), fetch, sleep: async () => {}, now: () => NOW_MS });
    // The key is a lowercase UUIDv4, the envelope's grammar, so the page is sent with it; the process knows it as a secret: a caller is a third party.
    const key = new Secret(randomUUID()).reveal();
    const error = await refusal(sdk.ingestDocument({ projectId: PROJECT, spaceId: `space_${'00112233aabb'.repeat(2)}`, pages: [{ content: 'TEST page one.', idempotencyKey: key }] }));
    assert.deepEqual([error.code, error.document?.page, error.document?.idempotencyKey], ['unauthorized', 1, '[redacted]'], 'the stop at page 1, its key redacted');
    for (const [form, text] of Object.entries(await printedForms(error))) assert.ok(!text.includes(key) && !text.includes(bearer), `the ${form} holds the key or the bearer`);
});

test('a secret the process comes to know after a refusal quoting it was made: the error keeps what it was made with, the CLI and the MCP print none of it', async () => {
    const later = canary();
    const error = refusedHere('internal', 'none', 'The CLI failed', `TEST: a message quoting ${later}`);
    assert.ok(String(error.detail).includes(later), 'the control: made before the secret was known, the error holds it');
    // From here the process knows it -- an answer's secret wrapped, a stored credential read.
    assert.equal(new Secret(later).reveal(), later);
    const forms = await printedForms(error);
    for (const form of ['cli json stdout', 'cli json stderr', 'cli text stdout', 'cli text stderr', 'mcp result']) assert.ok(!String(forms[form]).includes(later), `the ${form} holds it`);
});

test('a secret an answer gave the client, and the client key\'s text the CLI read, are redacted from a refusal quoting them later', async () => {
    const admin = await credentialWith(new Secret(canary()));
    const issued = canary();
    // An issue whose answer holds a new key, then a refusal of the next call that quotes that key back.
    const answers: Scripted[] = [
        {
            status: 201, type: 'application/json',
            body: {
                keyId: `key_${'fedcba987654'.repeat(2)}`, appId: `app_${'0123456789ab'.repeat(2)}`, spaces: [`space_${'00112233aabb'.repeat(2)}`], operations: ['ingest'],
                clear: 'on_request', readSpaces: [], readClear: 'forbidden', clientKeyThumbprint: 'A'.repeat(43), createdAt: '2027-01-15T08:00:00.000Z', apiKey: issued, secretShown: true, name: 'TEST-key',
                expiresAt: null, replaces: null, replaceKind: null, revokedAt: null,
            },
        },
        { status: 409, body: problemOf(409, 'key_already_replaced', 'fix_request', false, { detail: `TEST: ${issued} was replaced` }) },
    ];
    const scripted = peer(() => answers.shift()!);
    const sdk = new GenesysBrain({ endpoint: ORIGIN, credential: { ...admin, kind: 'session', use: 'admin' }, fetch: scripted.fetch, retries: 0, sleep: async () => {}, now: () => NOW_MS });
    const answer = await sdk.createKey({ projectId: PROJECT, appId: `app_${'0123456789ab'.repeat(2)}`, operations: ['ingest'], spaces: [`space_${'00112233aabb'.repeat(2)}`], clientKey: await generateClientKey() });
    assert.ok('apiKey' in answer && answer.apiKey instanceof Secret && answer.apiKey.reveal() === issued, 'the control: the answer held the new key');
    const quoted = await refusal(sdk.revokeKey({ projectId: PROJECT, keyId: `key_${'fedcba987654'.repeat(2)}` }));
    for (const [form, text] of Object.entries(await printedForms(quoted))) assert.ok(!text.includes(issued), `the ${form} holds the key the issue answered`);
    assert.equal(quoted.detail, 'TEST: [redacted] was replaced');
    // The client key's PKCS#8, which no peer sees: a refusal of the client's own whose detail quotes it, once the CLI read the key.
    const pkcs8 = await exportClientKey(await generateClientKey({ extractable: true }));
    await credentialOf({ format: 'gb-credential/1', kind: 'apiKey', bearer: canary(), clientKey: pkcs8 });
    const internal = refusedHere('internal', 'none', 'The CLI failed', `TEST: a library's message quoting ${pkcs8} as its input`);
    for (const [form, text] of Object.entries(await printedForms(internal))) assert.ok(!text.includes(pkcs8), `the ${form} holds the client key`);
    assert.equal(internal.detail, 'TEST: a library\'s message quoting [redacted] as its input');
});

/** The characters a terminal acts on rather than shows: C0 but the line's end, DEL, C1, and the bidirectional overrides and isolates. */
const UNPRINTABLE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/u;

test('the peer\'s text is bounded where the CLI prints it and holds no control character on a terminal: a stderr line of the refusal and one of its next step, each member of the text form one line', async () => {
    const credential = await credentialWith(new Secret(canary()));
    const noise = '\u001b]0;TEST title\u0007\u001b[2J\r\nTEST: forged line\u009b31m\u202eTEST\u0000'.repeat(4000);
    const error = await refusal(client(credential, peer(() => ({ status: 401, body: problemOf(401, 'credential_invalid', 'reauthenticate', false, { detail: noise, title: `TEST ${noise}`, nextStep: `TEST step ${noise}` }) })).fetch).getJob(JOB));
    assert.ok(String(error.detail).length > 100_000 && String(error.nextStep).length > 100_000, 'the control: the SDK holds the peer\'s detail and its step whole, for a program');
    let out = '';
    let err = '';
    printRefusal({ out: (s) => { out += s; }, err: (s) => { err += s; } }, 'json', error);
    const said = err.slice(0, -1).split('\n');
    assert.deepEqual(said.map((line) => line.split(' ', 3)[1]), ['credential_invalid:', 'next'], 'the stderr is two lines');
    assert.ok(said.every((line) => line.length < 1_200), `each line of the stderr is bounded: ${said.map((line) => line.length).join(', ')} characters`);
    assert.doesNotMatch(said.join(''), UNPRINTABLE, 'no control character on the stderr');
    const printed = JSON.parse(out) as { detail: string; title: string; nextStep: string; code: string };
    assert.equal(printed.code, 'credential_invalid', 'the control: the refusal printed');
    assert.ok([printed.detail, printed.title, printed.nextStep].every((member) => member.length < 1_200), 'each member of the problem printed is bounded');
    assert.doesNotMatch(out.slice(0, -1), UNPRINTABLE, 'the JSON on the stdout escapes every control character');
    let text = '';
    printRefusal({ out: (s) => { text += s; }, err: () => {} }, 'text', error);
    const lines = text.slice(0, -1).split('\n');
    assert.ok(lines.every((line) => /^[a-zA-Z]+: /.test(line) && line.length < 1_200 && !UNPRINTABLE.test(line)), `the text form, one member a line: ${lines.length} lines`);
    const mcp = await mcpResultOf(error);
    assert.ok(mcp.length < 5_000, `the MCP result is bounded: ${mcp.length}`);
    assert.doesNotMatch(mcp.slice(0, -1), UNPRINTABLE);
});

// ------------------------------------------------------------------ the CLI and its MCP server, as processes, on a peer of the suite's

type Peer = { readonly url: string; readonly requests: () => number; mode: 'reflect' | 'hijack' };

/** A loopback server of the suite's in the core's place: it reflects the bearer it is sent in a valid 401, or answers the hijack. */
async function loopbackPeer(t: TestContext): Promise<Peer> {
    let requests = 0;
    const state: { mode: Peer['mode'] } = { mode: 'reflect' };
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
        requests += 1;
        const bearer = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
        const body = state.mode === 'reflect' ? reflecting(bearer) : problemOf(400, 'Not A Code', 'reauthenticate', true);
        res.writeHead(state.mode === 'reflect' ? 401 : 400, { 'content-type': 'application/problem+json' });
        res.end(JSON.stringify(body));
    });
    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', () => resolveListen()));
    t.after(() => new Promise<void>((resolveClose) => { server.close(() => resolveClose()); server.closeAllConnections(); }));
    const address = server.address() as { port: number };
    return {
        url: `http://127.0.0.1:${address.port}`, requests: () => requests,
        get mode() { return state.mode; },
        set mode(mode) { state.mode = mode; },
    };
}

/** A TEST home whose one profile talks to `connect`, and the environment of a run with an API key of the CI's variables. */
async function homeFor(t: TestContext, connect: string, bearer: string): Promise<{ readonly cwd: string; readonly env: Record<string, string> }> {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'gb-problems-')));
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

/**
 * The CLI run once as a process, `input` on its stdin: its status and its two streams. Under `untilLine` the stdin is closed only once
 * the stdout wrote a whole line -- the MCP server's answer: a stdio server cancels what is in flight when its stdin closes.
 */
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

test('the CLI\'s process and its MCP server\'s, on a loopback peer: the bearer reflected on neither stream nor the tool\'s result; a problem off its schema exit 1, not its action\'s class', async (t) => {
    const reflector = await loopbackPeer(t);
    const bearer = canary();
    const where = await homeFor(t, reflector.url, bearer);
    for (const format of ['json', 'text'] as const) {
        const run = await gb(t, ['--no-retry', '--format', format, 'auth', 'status'], where);
        assert.equal(run.status, 3, `${format}: reauthenticate is exit 3: ${run.stdout}${run.stderr}`);
        assert.ok(!run.stdout.includes(bearer) && !run.stderr.includes(bearer), `${format}: the bearer on a stream:\n${run.stdout}\n${run.stderr}`);
        assert.match(run.stderr, /^gb: credential_invalid: TEST: the credential \[redacted\] is not valid here\ngb: issue: body \/token: TEST: TEST \[redacted\]\n$/,
            `${format}: the stderr's lines, the detail and the issue kept around the redaction`);
    }
    const mcp = await gb(t, ['mcp', 'serve'], where, `${JSON.stringify({
        jsonrpc: '2.0', id: 'TEST-call', method: 'tools/call',
        params: { _meta: { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} }, name: 'genesysbrain_get_job', arguments: JOB },
    })}\n`, true);
    assert.equal(mcp.status, 0, mcp.stderr);
    const answer = JSON.parse(mcp.stdout) as { id: string; result: { isError: boolean; content: Array<{ text: string }> } };
    assert.equal(answer.result.isError, true);
    assert.equal((JSON.parse(answer.result.content[0]!.text) as { code: string }).code, 'credential_invalid', 'the control: the tool\'s result is the refusal');
    assert.ok(!mcp.stdout.includes(bearer) && !mcp.stderr.includes(bearer), `the MCP server printed the bearer:\n${mcp.stdout}`);
    reflector.mode = 'hijack';
    const before = reflector.requests();
    const hijacked = await gb(t, ['auth', 'status'], where);
    assert.equal(hijacked.status, 1, `a problem off its schema is the client's own response_invalid, exit 1: ${hijacked.stdout}${hijacked.stderr}`);
    assert.equal((JSON.parse(hijacked.stdout) as { code: string }).code, 'response_invalid');
    assert.equal(reflector.requests() - before, 1, 'sent once: its retryable read nowhere');
});
