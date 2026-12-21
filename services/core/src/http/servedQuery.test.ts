// The query of three pages and two creations, held by the real boundary to each parameter's declared schema (server.ts,
// parametersOf), on the composition's public listener (testing/harness.ts), its proofs real and every refusal checked: the
// page's ?limit, an integer 1 to 100, and its ?cursor, 512 characters at most, on the apps', the keys' and the projects' pages;
// the dry run's ?dryRun, true or false, on the two creations that declare it. A value outside its schema is 400
// invalid_request, an issue of the query, answered by the boundary before the route -- no statement made, no 500, no false
// last page, nothing written for a dry run asked otherwise than true --, and the honest values are served.
//
// @lesson -- red with a query parameter's grammar compiled from its schema's pattern alone, which none of the three has:
// ?limit=0 and -1 read a false last page of the apps and the keys and answer 500 on the projects, abc and 1.5 answer 500, 101 is
// taken; and ?dryRun=1, TRUE, yes or empty write an app and a key, the key's secret shown.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { ORIGIN, refusal, rows, startHarness, type Harness, type Reply } from './testing/harness.ts';

let h: Harness;
const PRJ = projectIdOf('query');
const SPACE = spaceIdOf('s1');
const OWNER = 'owner-query';
let app = '';

before(async () => {
    h = await startHarness();
    const world = rows(h);
    const keys = apiKeyWorld(h.scratch);
    await world.project(PRJ, OWNER);
    await world.project(projectIdOf('query-second'), OWNER);
    await world.space(PRJ, SPACE);
    await world.member(PRJ, SPACE, OWNER);
    app = await keys.app(PRJ);
    for (let i = 0; i < 2; i++) await keys.app(PRJ);
    for (let i = 0; i < 3; i++) await keys.key({ projectId: PRJ, appId: app, heldBy: OWNER, spaceIds: [SPACE], createdAt: new Date(h.clock.now()) });
});
after(async () => { await h?.close(); });

const newOperation = () => randomUUID();
const auth = (bearer: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${bearer}`, ...extra });

/** A query parameter's issue: the boundary's 400 for a value outside the parameter's declared schema. */
const outside = (name: string) => refusal('invalid_request', { issues: [{ in: 'query', name, code: 'malformed_parameter' }] });

/** The three pages, each with the rows the owner sees on it. */
const PAGES = [[`/v1/projects/${PRJ}/apps`, 3], [`/v1/projects/${PRJ}/keys`, 3], ['/v1/projects', 2]] as const;

type Page = { readonly data: readonly unknown[]; readonly nextCursor: string | null };

test('the page\'s ?limit outside 1 to 100 or in another form than its decimal digits, and its ?cursor past 512 characters, on each page: 400, an issue of the query, no statement made; the honest values served', async () => {
    const { bearer } = await h.signIn(OWNER);
    const read = async (target: string): Promise<Reply & { readonly page: Page }> => {
        const reply = await h.request('GET', target, { headers: auth(bearer) });
        assert.equal(reply.status, 200, `${target}: ${JSON.stringify(reply.body)}`);
        return { ...reply, page: reply.body as Page };
    };
    for (const [path, rowsSeen] of PAGES) {
        const statements = h.log.statements().length;
        const asked: Array<[string, string]> = [...['0', '-1', 'abc', '1.5', '101', '', '01', '1e2'].map((value): [string, string] => ['limit', value]), ['cursor', 'a'.repeat(513)]];
        for (const [name, value] of asked) {
            const reply = await h.request('GET', `${path}?${name}=${encodeURIComponent(value)}`, { headers: auth(bearer) });
            assert.deepEqual([reply.status, reply.body], [400, outside(name)], `${path}?${name}=${value}`);
        }
        assert.equal(h.log.statements().length, statements, `${path}: each refused by the boundary, before its route made a statement`);
        // The honest values: the whole page, by default and at the bound; a page of one, its cursor to the next.
        const whole = await read(`${path}?limit=100`);
        assert.deepEqual([whole.page.data.length, whole.page.nextCursor], [rowsSeen, null], path);
        assert.deepEqual((await read(path)).page, whole.page, `${path}: the default, 25`);
        const first = await read(`${path}?limit=1`);
        assert.deepEqual(first.page.data, whole.page.data.slice(0, 1), path);
        assert.notEqual(first.page.nextCursor, null, `${path}: a page of one says the next`);
        const second = await read(`${path}?limit=1&cursor=${encodeURIComponent(first.page.nextCursor as string)}`);
        assert.deepEqual(second.page.data, whole.page.data.slice(1, 2), `${path}: the next page`);
    }
});

/** The rows a creation writes. */
const counts = async () => (await h.scratch.sql<Array<{ apps: number; keys: number }>>`
    SELECT (SELECT count(*)::int FROM core.apps) AS apps, (SELECT count(*)::int FROM core.api_keys) AS keys`)[0];

/** An app's creation, and a key's, by the administrator's session `bearer`, with `query`: the key bound to a new client key, its proof over the request. */
async function creations(bearer: string, query: string): Promise<{ readonly app: Reply; readonly key: Reply }> {
    const created = await h.request('POST', `/v1/projects/${PRJ}/apps${query}`, {
        headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { name: 'An app', kind: 'agent' },
    });
    const target = `/v1/projects/${PRJ}/keys${query}`;
    const client = newTestKey();
    const issued = await h.request('POST', target, {
        headers: auth(bearer, { 'idempotency-key': newOperation() }),
        body: {
            appId: app, spaces: [SPACE], operations: ['ingest'], clientKey: client.jwk,
            clientKeyProof: keyProofOf(client, { method: 'POST', htu: `${ORIGIN}${target}`, iat: Math.floor(h.clock.now() / 1000), bearer }),
        },
    });
    return { app: created, key: issued };
}

test('a dry run asked otherwise than true or false, on each creation that declares one: 400, an issue of the query, and nothing written -- no app, no key, no secret; true a dry run and false the creation', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    for (const value of ['1', '0', 'TRUE', 'True', 'yes', '', ' true']) {
        const before = await counts();
        const { app: refusedApp, key: refusedKey } = await creations(bearer, `?dryRun=${encodeURIComponent(value)}`);
        assert.deepEqual([refusedApp.status, refusedApp.body], [400, outside('dryRun')], `createApp, dryRun=${JSON.stringify(value)}`);
        assert.deepEqual([refusedKey.status, refusedKey.body], [400, outside('dryRun')], `createKey, dryRun=${JSON.stringify(value)}`);
        assert.deepEqual(await counts(), before, `dryRun=${JSON.stringify(value)}: nothing written`);
    }
    const before = await counts();
    const dry = await creations(bearer, '?dryRun=true');
    assert.deepEqual([dry.app.status, dry.app.body, dry.key.status, dry.key.body], [200, { wouldAccept: true }, 200, { wouldAccept: true }]);
    assert.deepEqual(await counts(), before, 'a dry run writes nothing');
    const made = await creations(bearer, '?dryRun=false');
    assert.deepEqual([made.app.status, made.key.status, (made.key.body as { secretShown?: unknown }).secretShown], [201, 201, true]);
    assert.deepEqual(await counts(), { apps: before.apps + 1, keys: before.keys + 1 }, 'false is the creation');
});
