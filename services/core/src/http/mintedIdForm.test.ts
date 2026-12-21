// A project's id and a Space's wherever the core reads one a client wrote, through the whole binding over a live Postgres: the path of
// every operation the core serves that names one, a key's Spaces in its body, and the discovery's cursor. Each other form -- a name, a
// name in snake case, an amount, the minted form in upper case, 23 or 25 hex digits, another prefix, the other id's prefix -- is refused
// by the name its reader refuses an argument with, before any statement; the minted form goes past it, the control. An envelope's are
// tools/sealed/mintedIds.test.ts's, the edge's and the hosted MCP's tools/edge/mintedIds.test.ts's.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OTHER_PROJECT_IDS, OTHER_SPACE_IDS, projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { cursorAfter } from './discoveryRoute.ts';
import { ORIGIN, refusal, rows, startHarness, type Harness } from './testing/harness.ts';

const PROJECT = projectIdOf('form');
const SPACE = spaceIdOf('form');
const OWNER = 'owner-form';

let h: Harness;
let app = '';
before(async () => {
    h = await startHarness();
    await rows(h).project(PROJECT, OWNER);
    await rows(h).space(PROJECT, SPACE);
    app = await apiKeyWorld(h.scratch).app(PROJECT);
});
after(async () => { await h?.close(); });

/** The product's statements since the log was cleared, the driver's own read of the array types aside. */
const statements = () => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));

/** Every operation the core serves whose path names a project or a Space, by its method and its path's template. */
const SERVED = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', '..', 'packages', 'surface', 'emitted', 'openapi-served.json'), 'utf8')) as {
    readonly paths: Record<string, Record<string, unknown>>;
};
const ROUTES = Object.entries(SERVED.paths).filter(([path]) => /\{(projectId|spaceId)\}/.test(path)).flatMap(([path, methods]) =>
    Object.keys(methods).filter((method) => ['get', 'post', 'put', 'patch', 'delete'].includes(method)).map((method) => [method.toUpperCase(), path] as const));

/**
 * A path's parameters in their forms: the minted ids, and a job's, a key's, an app's, an erasure's, a request's, a document's, a conversation's,
 * a turn's and a closing grant's of their own grammars.
 */
const FILLED: Readonly<Record<string, string>> = {
    projectId: PROJECT, spaceId: SPACE, jobId: `job_${'0'.repeat(32)}`, keyId: `key_${'0'.repeat(24)}`, appId: `app_${'0'.repeat(24)}`, erasureId: `era_${'0'.repeat(32)}`,
    requestId: `req_${'0'.repeat(24)}`, documentId: `doc_${'0'.repeat(32)}`, endUserId: `eu_${'0'.repeat(24)}`, conversationId: `conv_${'0'.repeat(24)}`, messageId: '0'.repeat(32),
    grantId: `grt_${'0'.repeat(24)}`,
    typeId: `typ_${'0'.repeat(24)}`,
};
const target = (path: string, over: Readonly<Record<string, string>> = {}) => path.replace(/\{([A-Za-z]+)\}/g, (_, name: string) => over[name] ?? FILLED[name] ?? name);

// @lesson -- red with a path's grammar wider than the minted form (packages/surface/src/parameters.ts, ProjectId and SpaceId): a name, a
// client's code or an amount a client wrote reached the first statement of a request as its parameter.
test('@lesson every operation the core serves refuses a project\'s id or a Space\'s of another form in its path, 400 invalid_request malformed_parameter, before any statement; the minted form goes past it', async () => {
    assert.ok(ROUTES.length >= 30, `the routes read: ${ROUTES.length}`);
    for (const [method, path] of ROUTES) {
        const named = [...path.matchAll(/\{(projectId|spaceId)\}/g)].map((m) => m[1] as 'projectId' | 'spaceId');
        for (const name of named) {
            for (const [what, id] of name === 'projectId' ? OTHER_PROJECT_IDS : OTHER_SPACE_IDS) {
                h.log.clear();
                const reply = await h.request(method, target(path, { [name]: id }));
                assert.deepEqual([reply.status, reply.body], [400, refusal('invalid_request', { issues: [{ in: 'path', name, code: 'malformed_parameter' }] })],
                    `${method} ${path}, ${name} ${what}`);
                assert.deepEqual(statements(), [], `${method} ${path}, ${name} ${what}: no statement`);
            }
        }
        // The control: the minted forms go past the path, to the bearer that is missing.
        const control = await h.request(method, target(path));
        assert.equal(control.status, 401, `${method} ${path}: the minted ids taken, ${JSON.stringify(control.body)}`);
    }
});

// @lesson -- red with a key's Spaces held to a grammar wider than the minted form (packages/surface/src/schemas/keys.ts): a name standing
// in for a Space is written into a key.
test('@lesson a key\'s creation refuses a Space of another form in its body, 400 invalid_request at its place, before any statement; the minted form goes past it', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const path = `/v1/projects/${PROJECT}/keys`;
    const create = (spaces: readonly string[]) => {
        const key = newTestKey();
        const body = { appId: app, spaces, operations: ['ingest'], clientKey: key.jwk, clientKeyProof: keyProofOf(key, { htu: `${ORIGIN}${path}`, iat: Math.floor(h.clock.now() / 1000), bearer }) };
        return h.request('POST', path, { headers: { authorization: `Bearer ${bearer}`, 'idempotency-key': randomUUID() }, body });
    };
    for (const [what, id] of OTHER_SPACE_IDS) {
        h.log.clear();
        const reply = await create([SPACE, id]);
        const body = reply.body as { code?: string; issues?: Array<{ path: string }> };
        assert.deepEqual([reply.status, body.code, body.issues?.map((i) => i.path)], [400, 'invalid_request', ['/spaces/1']], `${what}: ${JSON.stringify(reply.body)}`);
        assert.deepEqual(statements(), [], `${what}: no statement`);
    }
    // The control: the project's own Space, minted, issues the key.
    assert.equal((await create([SPACE])).status, 201);
});

// @lesson -- red with the discovery's cursor read to a grammar wider than the minted form (discoveryRoute.ts, readCursor): a cursor a
// client wrote put its own text into the page's statement.
test('@lesson the discovery refuses a cursor that names a project\'s id of another form, 400 invalid_request invalid_cursor, before any statement; a minted id\'s cursor goes past it', async () => {
    const { bearer } = await h.signIn(OWNER);
    for (const [what, id] of OTHER_PROJECT_IDS) {
        h.log.clear();
        const reply = await h.request('GET', `/v1/projects?cursor=${cursorAfter(id)}`, { headers: { authorization: `Bearer ${bearer}` } });
        assert.deepEqual([reply.status, reply.body], [400, refusal('invalid_request', { issues: [{ in: 'query', name: 'cursor', code: 'invalid_cursor' }] })], what);
        assert.deepEqual(statements(), [], `${what}: no statement`);
    }
    const control = await h.request('GET', `/v1/projects?cursor=${cursorAfter(projectIdOf('before'))}`, { headers: { authorization: `Bearer ${bearer}` } });
    assert.equal(control.status, 200, JSON.stringify(control.body));
});
