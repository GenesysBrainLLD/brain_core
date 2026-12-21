// The operation's key at every route of the core that reads one, through the whole binding over a live Postgres: the sealed ingest, a
// project's and a Space's creations, an app's, a key's and an adoption. A key of another form than a lowercase UUIDv4 -- a text of
// letters, digits and dashes, a UUID in uppercase or of another version, one quoted on one side -- is refused by its name, 400
// malformed_idempotency_key, before any statement; the form the clients mint, bare or quoted, goes past it, the control.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { rows, startHarness, type Harness } from './testing/harness.ts';

const PROJECT = projectIdOf('prj');
const SPACE = spaceIdOf('default');

let h: Harness;
before(async () => {
    h = await startHarness();
    await rows(h).project(PROJECT, 'owner');
    await rows(h).space(PROJECT, SPACE);
});
after(async () => { await h?.close(); });

/** The product's statements since the log was cleared, the driver's own read of the array types aside. */
const statements = () => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));

/** The keys no reader takes, each by what it is. */
const OTHER_FORMS: ReadonlyArray<readonly [string, string]> = [
    ['a text of letters, digits and dashes', 'TEST-idempotency-key-0001'], ['a UUID in uppercase', randomUUID().toUpperCase()],
    ['a UUID of version 1', '00000000-0000-1000-8000-000000000000'], ['quoted on one side', `"${randomUUID()}`], ['a prefixed non-UUID key', `mcp-${'0'.repeat(32)}`],
];

// @lesson -- red with a reader of the operation's key wider than a lowercase UUIDv4 (packages/masker-wire, IDEMPOTENCY_KEY): a key of the
// caller's choosing reaches the core from every client, a name among them.
test('@lesson every route of the core that reads an Idempotency-Key refuses one of another form than a lowercase UUIDv4 by its name, before any statement; the clients\' form, bare or quoted, the control', async () => {
    const data = await h.signIn('owner');
    const admin = await h.signIn('owner', { use: 'admin' });
    const routes: ReadonlyArray<readonly [string, string, string, string]> = [
        ['the sealed ingest', 'POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, data.bearer],
        ['a project\'s creation', 'POST', '/v1/projects', admin.bearer],
        ['a Space\'s creation', 'POST', `/v1/projects/${PROJECT}/spaces`, admin.bearer],
        ['an app\'s creation', 'POST', `/v1/projects/${PROJECT}/apps`, admin.bearer],
        ['a key\'s creation', 'POST', `/v1/projects/${PROJECT}/keys`, admin.bearer],
        ['an adoption', 'POST', `/v1/projects/${PROJECT}/keys/key_${'0'.repeat(24)}/adoptions`, admin.bearer],
        ['an end user\'s mint', 'POST', `/v1/projects/${PROJECT}/end-users`, `gbk_${'A'.repeat(43)}`],
    ];
    for (const [route, method, target, bearer] of routes) {
        for (const [what, key] of OTHER_FORMS) {
            h.log.clear();
            const reply = await h.request(method, target, { headers: { authorization: `Bearer ${bearer}`, 'idempotency-key': key }, body: {} });
            assert.deepEqual([reply.status, (reply.body as { code?: string }).code], [400, 'malformed_idempotency_key'], `${route}, ${what}: ${JSON.stringify(reply.body)}`);
            assert.deepEqual(statements(), [], `${route}, ${what}: no statement`);
        }
        // The control: the clients' form, bare and quoted, goes past the key -- to the body, the envelope or the gate, whatever refuses it there.
        for (const key of [randomUUID(), `"${randomUUID()}"`]) {
            const reply = await h.request(method, target, { headers: { authorization: `Bearer ${bearer}`, 'idempotency-key': key }, body: {} });
            assert.notEqual((reply.body as { code?: string }).code, 'malformed_idempotency_key', `${route}: ${key} taken`);
        }
    }
});
