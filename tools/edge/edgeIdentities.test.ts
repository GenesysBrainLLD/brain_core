// An administrator's list of a project's identities at the REST edge, on the real servers and tables: a client that does not seal asks it
// with its data session's REST child and a JSON body in clear on TLS, the masker asks the core once, and asked in clear renders each
// identity's forms beside its tag in its own TLS, by the writings the core read for it under the levels it read again, the core's audit
// line written, and asked with pairs those the judge is unsure of; asked masked, the page as the core holds it. A member who does not
// administer the project, and an MCP host's token, read nothing; a list whose statement read its administrator's grant before the grant's
// removal answers as its statement found it, and the next is refused. The pages are written at the edge and committed by the worker, the
// NER a double, the judge one that links nothing. Every name is invented. Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EXIT_FAMILIES, familyExits } from '../../packages/masker-wire/src/index.ts';
import { apiKeyWorld } from '../../services/core/src/repositories/testing/apiKeyWorld.ts';
import { heldAt, soon } from '../../services/core/src/repositories/testing/held.ts';
import { lockWaits } from '../../services/core/src/repositories/testing/stageWorld.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { PROJECT, SPACE, edgeWorld, newMemoryId, type EdgeReply, type EdgeWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const NAMES = ['Maren Holtsby', 'MAREN HOLTSBY', 'Edvin Rasku'];
const DOUBLE = { names: NAMES.map((surface) => ({ surface, category: 'person' as const })) };
const PAGES = ['Maren Holtsby chaired the board.', 'The minutes name MAREN HOLTSBY as chair.', 'Edvin Rasku kept the minutes.'];
const LIST = `/v1/projects/${PROJECT}/identity-lists`;
/** The project's owner in the world: its administrator. */
const OWNER = 'owner';

/** What a list asked in clear says where no level forbids a family: rendered in the masker's TLS, each family on request. */
const RENDERED = Object.freeze({ requested: 'tls_clear', effective: 'tls_clear', families: familyExits({ forbidden: [], key: null, app: null, host: null }) });

type Listed = {
    readonly identity: string; readonly tag: string; readonly root: string; readonly members: readonly string[]; readonly writings: number; readonly forms: number;
    readonly values?: ReadonlyArray<Readonly<Record<string, string>>>;
};
type Pair = { readonly identity: string; readonly other: string; readonly score: number; readonly threshold: number; readonly values: readonly unknown[] };
type Page = {
    readonly generation: number; readonly data: readonly Listed[]; readonly nextCursor: string | null; readonly pairs: number; readonly presentation: unknown;
    readonly unsure?: readonly Pair[]; readonly unsureOf?: number;
};

/**
 * A world whose member wrote `pages` at the edge, the NER reading `names` as persons and the judge scoring each pair it reads `score`, its
 * worker settled; and the id of the person a page's words follow.
 */
async function written(t: TestContext, options: { readonly score?: number; readonly names?: readonly string[]; readonly pages?: readonly string[] } = {}) {
    const world = await edgeWorld(t, { double: { names: (options.names ?? NAMES).map((surface) => ({ surface, category: 'person' as const })) }, judge: judgeDouble({ score: () => options.score ?? 0 }) });
    const { bearer } = await world.child();
    const worker = await world.worker(t);
    for (const content of options.pages ?? PAGES) {
        const reply = await world.request('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, {
            bearer, headers: { 'idempotency-key': randomUUID() }, body: { memoryId: newMemoryId(), content }, operationId: 'edgeIngestMemory',
        });
        assert.equal(reply.status, 202, reply.text);
    }
    await worker.settled();
    const texts = (await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`).map((row) => row.text).join('\n');
    const idOf = (words: string): string => {
        const id = new RegExp(`\\[PERSON_([0-9a-f]{16})\\] ${words}`, 'u').exec(texts)?.[1];
        assert.ok(id !== undefined, `${words}: ${texts}`);
        return id;
    };
    return { world, worker, idOf };
}

/** A world of two persons, one written two ways on two pages, the other on a page of its own, each page written at the edge by the member. */
async function withThePages(t: TestContext): Promise<{ readonly world: EdgeWorld; readonly maren: string; readonly edvin: string }> {
    const { world, idOf } = await written(t);
    const [maren, edvin] = [idOf('chaired the board'), idOf('kept the minutes')];
    assert.notEqual(maren, edvin);
    return { world, maren, edvin };
}

/** The list asked at the edge by `bearer`, its body and its query as given: a refusal held to edgeListIdentities' declaration. */
const list = (world: EdgeWorld, bearer: string, body: unknown, query = ''): Promise<EdgeReply> => world.request('POST', `${LIST}${query}`, { bearer, body, operationId: 'edgeListIdentities' });

/** The audit lines of the clear the project holds, as the core wrote them. */
const auditOf = async (world: EdgeWorld) => [...await world.h.scratch.sql<Array<Record<string, string>>>`
    SELECT actor_kind, actor_id, target_collection, target_doc_path, after_state FROM core.audit_logs WHERE project_id = ${PROJECT} AND action = 'served_in_clear'`];

/** Whether the core handed the masker a rendering's material: the writings it read, their pieces as stored. */
const materialHanded = (world: EdgeWorld) => world.answers.some((answer) => answer.path === '/v1/edge/identity-list' && answer.body.toString('utf8').includes('"pieces"'));

/** The masker's last line of an edge's answer. */
const edgeLine = (world: EdgeWorld) => JSON.parse(world.maskerLines.flatMap((line) => line.split('\n')).filter((line) => line.includes('"masker_edge_answered"')).at(-1) ?? '{}') as Record<string, unknown>;

// @lesson -- red with the masker rendering no form (services/masker/src/edge/work.ts, edgeIdentities): each identity's values none; with
// the list's clear read as a search's (services/core/src/http/identityListRoute.ts, want): its audit line naming rows of a search; and with
// a total of none given for pairs not read (work.ts, edgeIdentities): `unsure` and `unsureOf` beside a page asked for no pair.
test('@lesson an administrator\'s REST child lists the identities in clear at the edge: 200 JSON, beside each identity\'s tag the forms its writings hold, presentation tls_clear, no pair asked and neither unsure nor unsureOf; one audit line, the REST edge\'s, its counts; no name in the core, its lines, its answers or the calls', WAITS, async (t) => {
    const { world, maren, edvin } = await withThePages(t);
    const { bearer } = await world.child(OWNER);
    const reply = await list(world, bearer, { consent: { mode: 'clear' } });
    assert.equal(reply.status, 200, reply.text);
    assert.match(String(reply.headers['content-type']), /^application\/json/u);
    const page = reply.body as Page;
    assert.deepEqual(page.presentation, RENDERED);
    assert.deepEqual([page.pairs, Object.hasOwn(page, 'unsure'), Object.hasOwn(page, 'unsureOf')], [0, false, false], 'no pair asked, none read: no total of none');
    const byId = new Map(page.data.map((row) => [row.identity, row]));
    assert.deepEqual([...byId.keys()].sort(), [maren, edvin].sort());
    const [her, him] = [byId.get(maren)!, byId.get(edvin)!];
    assert.deepEqual([her.writings, her.forms, him.writings, him.forms, her.members, him.members], [2, 2, 1, 1, [maren], [edvin]]);
    assert.deepEqual(her.values?.map((value) => `${value.tag} ${value.value}`).sort(), [`[PERSON_${maren}] MAREN HOLTSBY`, `[PERSON_${maren}] Maren Holtsby`]);
    assert.deepEqual(him.values, [{ tag: `[PERSON_${edvin}]`, value: 'Edvin Rasku' }]);
    assert.deepEqual(await auditOf(world), [{
        actor_kind: 'subject', actor_id: OWNER, target_collection: 'identities', target_doc_path: 'edge-rest:identities', after_state: 'rows 2 writings 3 results 0',
    }]);
    assert.deepEqual([edgeLine(world).route, edgeLine(world).status, edgeLine(world).coreCalls], ['edge_identities', 200, 1]);
    assert.ok(materialHanded(world), 'the positive control: the material came, sealed');
    for (const name of NAMES) assert.deepEqual(await world.holding(name), [], `${name}: nowhere in the core, nor in what the masker and the core sent each other`);
});

// @lesson -- red with the list read for any caller of the project (services/core/src/http/identityListRoute.ts, factsRefusal): a member
// who does not administer it answered a page.
test('@lesson a member\'s REST child who does not administer the project is refused, 403 operation_not_permitted, and a person of none of its Spaces 403 not_a_member: no page, no material, no audit line', WAITS, async (t) => {
    const { world } = await withThePages(t);
    const { bearer } = await world.child();
    world.calls.length = 0;
    world.answers.length = 0;
    const member = await list(world, bearer, { consent: { mode: 'clear' } });
    assert.deepEqual([member.status, (member.body as { code?: string }).code], [403, 'operation_not_permitted'], member.text);
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/identity-list'], 'the core decides, once');
    const stranger = await list(world, (await world.child('stranger')).bearer, { consent: { mode: 'clear' } });
    assert.deepEqual([stranger.status, (stranger.body as { code?: string }).code], [403, 'not_a_member'], stranger.text);
    assert.equal(materialHanded(world), false, 'no material handed');
    assert.deepEqual(await auditOf(world), []);
    // The control: the project's owner is answered the page.
    assert.equal((await list(world, (await world.child(OWNER)).bearer, { consent: { mode: 'clear' } })).status, 200);
});

/** An administrator of the project who is a member of none of its Spaces, granted by its owner. */
const STEWARD = 'steward';

// @lesson -- red with the grant read again after the list's statement (services/core/src/http/identityListRoute.ts): the list in flight
// refused; red with the removal waiting for the list, a lock between them; red with a removed grant read as live by the next list's
// caller and page (services/core/src/repositories/apiKeys.ts, administersLiveProject): the next answered.
test('@lesson a list at the edge whose statement read its administrator\'s grant before the grant\'s removal answers as its statement found it, the removal waiting for no list; the next list is refused, 403 not_a_member, no material, no line', WAITS, async (t) => {
    const { world, maren } = await withThePages(t);
    await apiKeyWorld(world.h.scratch).admin(PROJECT, STEWARD, OWNER);
    const owner = await world.h.signIn(OWNER, { use: 'admin' });
    const { bearer } = await world.child(STEWARD);
    assert.equal((await list(world, bearer, { consent: { mode: 'clear' } })).status, 200, 'the control: the administrator lists');
    // The list's page statement held at its audit line, its snapshot taken: the grant read, the material not yet handed.
    const letGo = await heldAt(t, world.h.scratch.sql, 'audit_logs', 'INSERT', `NEW.action = 'served_in_clear'`);
    const listing = list(world, bearer, { consent: { mode: 'clear' } });
    let removal: Awaited<ReturnType<EdgeWorld['h']['request']>> | 'waiting' | null = null;
    try {
        await lockWaits(t, world.h.scratch, 1, 'the list, its grant read, at its audit line', listing);
        removal = await soon(world.h.request('POST', `/v1/projects/${PROJECT}/administrator-removals`, { headers: { authorization: `Bearer ${owner.bearer}` }, body: { subject: STEWARD } }));
    } finally {
        await letGo();
    }
    assert.deepEqual(removal === null || removal === 'waiting' ? removal : [removal.status, removal.body], [200, { removed: true }], 'the removal waits for no list');
    const found = await listing;
    assert.equal(found.status, 200, found.text);
    const her = (found.body as Page).data.find((row) => row.identity === maren);
    assert.deepEqual(her?.values?.map((value) => value.value).sort(), ['MAREN HOLTSBY', 'Maren Holtsby'], 'the list in flight answered as its statement found the grant');
    world.answers.length = 0;
    const next = await list(world, bearer, { consent: { mode: 'clear' } });
    assert.deepEqual([next.status, (next.body as { code?: string }).code], [403, 'not_a_member'], next.text);
    assert.equal(materialHanded(world), false, 'no material handed for the next');
    assert.deepEqual((await auditOf(world)).map((line) => [line.actor_id, line.target_doc_path]), [[STEWARD, 'edge-rest:identities'], [STEWARD, 'edge-rest:identities']],
        'the control\'s line and the list in flight\'s, none for the next');
});

// @lesson -- red with the list asked of the core in clear whatever its consent (services/masker/src/edge/work.ts, edgeIdentities): a list
// asked masked rendered, its audit line written.
test('@lesson asked masked, or with no consent, the page is the core\'s alone, the same bytes: its counts, no form slot and no values, presentation masked; no material, no audit line', WAITS, async (t) => {
    const { world, maren, edvin } = await withThePages(t);
    const { bearer } = await world.child(OWNER);
    world.answers.length = 0;
    const unsaid = await list(world, bearer, {});
    const masked = await list(world, bearer, { consent: { mode: 'masked' } });
    assert.deepEqual([unsaid.status, masked.status, masked.text], [200, 200, unsaid.text], unsaid.text);
    const page = unsaid.body as Page;
    assert.deepEqual(page.presentation, { requested: 'masked', effective: 'masked' });
    assert.deepEqual(page.data.map((row) => [row.identity, row.writings, row.forms, Object.hasOwn(row, 'values')]).sort(), [[maren, 2, 0, false], [edvin, 1, 0, false]].sort());
    assert.equal(materialHanded(world), false, 'no material handed');
    assert.deepEqual(await auditOf(world), []);
});

// @lesson -- red with the forms rendered by every family whatever the levels the core read again (services/masker/src/edge/work.ts,
// listedFamilies): a name of a family the project switched off rendered; and with the pairs' material answered where the page stays masked
// (services/core/src/http/identityListRoute.ts, pairs): the masker refusing the core's answer; and with the names of no context yet left out of
// what the core hands (services/core/src/repositories/identityList.ts, `written`).
test('@lesson a family the project switches off stays a tag beside each of its identities, not_output, as a name of no context yet beside whichever family of names, the families still let out said rendered; every family switched off, the page stays masked and its presentation says why, asked with pairs as well: no pair, no material handed, no audit line', WAITS, async (t) => {
    const { world, maren, edvin } = await withThePages(t);
    const { bearer } = await world.child(OWNER);
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'PERSON', 'forbidden')`;
    const switched = await list(world, bearer, { consent: { mode: 'clear' } });
    assert.equal(switched.status, 200, switched.text);
    const page = switched.body as Page;
    assert.deepEqual(page.presentation, { requested: 'tls_clear', effective: 'tls_clear', families: familyExits({ forbidden: ['PERSON'], key: null, app: null, host: null }) });
    assert.deepEqual(page.data.find((row) => row.identity === maren)?.values, [{ tag: `[PERSON_${maren}]`, reason: 'not_output' }, { tag: `[PERSON_${maren}]`, reason: 'not_output' }]);
    // Places kept and persons let out: a name that no context typed yet may be a place's.
    await world.h.scratch.sql`UPDATE core.exit_switches SET family = 'LOCATION' WHERE project_id = ${PROJECT} AND family = 'PERSON'`;
    await world.h.scratch.sql`UPDATE core.entity_identity SET parts_only = true WHERE project_id = ${PROJECT} AND entity_id = ${edvin}`;
    const guessed = (await list(world, bearer, { consent: { mode: 'clear' } })).body as Page;
    assert.deepEqual([edvin, maren].map((id) => guessed.data.find((row) => row.identity === id)?.values?.map((v) => v.value ?? v.reason).sort()), [['not_output'], ['MAREN HOLTSBY', 'Maren Holtsby']]);
    await world.h.scratch.sql`DELETE FROM core.audit_logs WHERE action = 'served_in_clear'`;
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) SELECT ${PROJECT}, f.family, 'forbidden' FROM pg_catalog.unnest(${[...EXIT_FAMILIES]}::text[]) AS f (family)
        ON CONFLICT DO NOTHING`;
    world.answers.length = 0;
    const shut = await list(world, bearer, { consent: { mode: 'clear' } });
    assert.equal(shut.status, 200, shut.text);
    const masked = shut.body as Page;
    assert.deepEqual(masked.presentation, {
        requested: 'tls_clear', effective: 'masked', degradedReason: 'POLICY_REQUIRES_MASKED', families: familyExits({ forbidden: [...EXIT_FAMILIES], key: null, app: null, host: null }),
    });
    assert.deepEqual(masked.data.map((row) => [row.forms, Object.hasOwn(row, 'values')]), [[0, false], [0, false]]);
    const paired = await list(world, bearer, { consent: { mode: 'clear' }, pairs: 3 });
    assert.equal(paired.status, 200, paired.text);
    assert.deepEqual([(paired.body as Page).pairs, Object.hasOwn(paired.body as Page, 'unsure'), (paired.body as Page).presentation], [0, false, masked.presentation]);
    assert.equal(materialHanded(world), false, 'no material handed');
    assert.deepEqual(await auditOf(world), []);
});

const PAIRED_NAMES = ['Greta Lindqvist', 'G. Lindqvist', 'Oskar Brandt'];
const PAIRED_PAGES = ['Greta Lindqvist chaired the board.', 'G. Lindqvist signed the minutes.', 'Oskar Brandt kept the minutes.'];

/** A veto of two identities by the project's administrator, under its administrator's session through the core's own route: its status. */
async function vetoed(world: EdgeWorld, a: string, b: string): Promise<number> {
    const admin = await world.h.signIn(OWNER, { use: 'admin' });
    const [identity, other] = [a, b].sort();
    const reply = await world.h.request('POST', `/v1/projects/${PROJECT}/identity-vetoes`, {
        body: { identity, other }, headers: { authorization: `Bearer ${admin.bearer}`, 'idempotency-key': randomUUID() },
    });
    return reply.status;
}

// @lesson -- red with the pairs named by none (services/masker/src/edge/work.ts, edgeIdentities, namedPairs) or a pair an administrator
// vetoed named still (services/masker/src/calls/identityList.ts, unsurePairs): no pair beside the page, or the vetoed pair in it.
test('@lesson asked in clear with pairs, the page holds beside it the pair the judge is unsure of -- its ids, its score, the threshold and beside each side\'s tag its first form -- and how many there are; once the administrator vetoes it, none, and none in all', { timeout: 180_000 }, async (t) => {
    const { world, worker, idOf } = await written(t, { score: 0.45, names: PAIRED_NAMES, pages: PAIRED_PAGES });
    const [greta, g] = [idOf('chaired the board'), idOf('signed the minutes')];
    const { bearer } = await world.child(OWNER);
    world.calls.length = 0;
    const reply = await list(world, bearer, { consent: { mode: 'clear' }, pairs: 3 });
    assert.equal(reply.status, 200, reply.text);
    const page = reply.body as Page;
    const [identity, other] = [greta, g].sort() as [string, string];
    const name = (id: string) => (id === greta ? 'Greta Lindqvist' : 'G. Lindqvist');
    assert.deepEqual([page.pairs, page.unsure, page.unsureOf], [3, [{
        identity, other, score: 0.45, threshold: 0.5, values: [{ tag: `[PERSON_${identity}]`, value: name(identity) }, { tag: `[PERSON_${other}]`, value: name(other) }],
    }], 1]);
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/identity-list'], 'one call, the pairs\' material in its answer');
    assert.equal(await vetoed(world, greta, g), 200);
    await worker.settled();
    const after = (await list(world, bearer, { consent: { mode: 'clear' }, pairs: 3 })).body as Page;
    assert.deepEqual([after.pairs, after.unsure, after.unsureOf], [3, [], 0], 'the pair vetoed, none: the state kept, read again');
    for (const written of PAIRED_NAMES) assert.deepEqual(await world.holding(written), [], `${written}: nowhere in the core, nor in what the masker and the core sent each other`);
});

// @lesson -- red with the pairs asked of the core whatever the consent (services/masker/src/edge/work.ts, edgeIdentities): a list asked
// masked with pairs read in clear, or refused by the core's reader; and with a count of no form read on to the core (services/masker/src/
// edge/request.ts, readEdgeIdentityList).
test('@lesson asked masked with pairs, the page holds none of them and says 0: no pair, no count of them, no material handed, no audit line; a count past 100 or of no whole number, 400 before any call', WAITS, async (t) => {
    const { world } = await written(t, { score: 0.45, names: PAIRED_NAMES, pages: PAIRED_PAGES });
    const { bearer } = await world.child(OWNER);
    for (const pairs of [101, -1, 1.5, '3']) {
        world.calls.length = 0;
        const refused = await list(world, bearer, { consent: { mode: 'clear' }, pairs });
        const issue = ((refused.body as { issues?: Array<Record<string, unknown>> }).issues ?? [])[0];
        assert.deepEqual([refused.status, issue?.path, issue?.code, world.calls.length], [400, '/pairs', 'payload_invalid', 0], `${JSON.stringify(pairs)}: ${refused.text}`);
    }
    world.answers.length = 0;
    const reply = await list(world, bearer, { consent: { mode: 'masked' }, pairs: 3 });
    assert.equal(reply.status, 200, reply.text);
    const page = reply.body as Page;
    assert.deepEqual([page.pairs, Object.hasOwn(page, 'unsure'), Object.hasOwn(page, 'unsureOf'), page.presentation], [0, false, false, { requested: 'masked', effective: 'masked' }]);
    assert.equal(materialHanded(world), false, 'no material handed');
    assert.deepEqual(await auditOf(world), []);
    // The control: the same list asked in clear names its pair.
    assert.equal(((await list(world, bearer, { consent: { mode: 'clear' }, pairs: 3 })).body as Page).unsure?.length, 1);
});

// @lesson -- red with the list's caller and page read in more than two statements, or the core asked more than once (services/core/src/
// http/identityListRoute.ts, createEdgeIdentityListRoute; services/masker/src/edge/work.ts, edgeIdentities).
test('@lesson the list at the edge costs one call of the masker\'s to the core, two statements -- the credential with its subject\'s facts of the project, then the page, asked in clear its writings, the levels again and the audit line beside it, asked with pairs what they are read off too -- and four round trips on the connections the pool keeps', WAITS, async (t) => {
    const { world } = await withThePages(t);
    const { bearer } = await world.child(OWNER);
    const asked = { clear: { consent: { mode: 'clear' } }, masked: { consent: { mode: 'masked' } }, pairs: { consent: { mode: 'clear' }, pairs: 3 } } as const;
    for (const [how, body] of Object.entries(asked)) {
        // A first list opens the connections the pool keeps; the one after is counted on them.
        assert.equal((await list(world, bearer, body)).status, 200);
        world.calls.length = 0;
        world.h.log.clear();
        const before = world.h.relay!.counts();
        const reply = await list(world, bearer, body);
        const after = world.h.relay!.counts();
        assert.equal(reply.status, 200, reply.text);
        assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/identity-list'], how);
        const sent = world.statements();
        assert.equal(sent.length, 2, sent.join('\n'));
        assert.match(sent[0]!, /"edge_credential"[\s\S]*"cluster_members"/u, `${how}: the credential and its subject's facts, one statement`);
        assert.match(sent[1]!, /core\.entity_identity/u, `${how}: the page, one statement`);
        if (how === 'masked') {
            assert.doesNotMatch(sent[1]!, /core\.family_tier3_dictionaries|core\.audit_logs/u, 'masked: no writing read, no line written');
        } else {
            assert.match(sent[1]!, /core\.family_tier3_dictionaries[\s\S]*core\.exit_switches[\s\S]*INSERT INTO core\.audit_logs/u, 'its writings, the levels again and the audit line, in the page\'s statement');
            const pairing = /core\.identity_vetoes[\s\S]*core\.identity_links/u;
            assert.equal(pairing.test(sent[1]!), how === 'pairs', 'the inputs given read in the page\'s statement where pairs are asked, and there alone');
        }
        assert.deepEqual([after.roundTrips - before.roundTrips, after.connections - before.connections], [4, 0], how);
    }
});

// @lesson -- red with the list's credential read for the hosted MCP's audience (services/core/src/http/identityListRoute.ts, the caller's
// read): an MCP host's token of the project's owner answered the page.
test('@lesson an MCP host\'s token, its subject the project\'s owner, is refused at the REST edge\'s list, masked or in clear: 401 unauthorized and its challenge, one call, no page and no audit line; the owner\'s REST child, the control, is answered', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken(OWNER);
    for (const body of [{}, { consent: { mode: 'clear' } }]) {
        world.calls.length = 0;
        const reply = await list(world, bearer, body);
        assert.deepEqual([reply.status, (reply.body as { code?: string }).code, reply.headers['www-authenticate']], [401, 'unauthorized', 'Bearer error="invalid_token"'], reply.text);
        assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/identity-list'], 'the core decides, once');
    }
    assert.deepEqual(await auditOf(world), []);
    assert.equal((await list(world, (await world.child(OWNER)).bearer, { consent: { mode: 'clear' } })).status, 200);
});

// @lesson -- red with the list's query held to the job's (services/masker/src/edge/server.ts, QUERY_NAMES), its page's size to no
// bound or its cursor to no list's form (services/masker/src/edge/request.ts, pageOf): a list paged by none, a size past the API's or a NUL
// reaching the core.
test('@lesson a list pages by its limit and cursor, each once: one identity a page, the next by the cursor; a size of 0 or 101, a cursor past 512 characters, a parameter twice or another one, 400 before any call, and a cursor no list wrote; a search\'s route takes none of them', WAITS, async (t) => {
    const { world, maren, edvin } = await withThePages(t);
    const { bearer } = await world.child(OWNER);
    const [low, high] = [maren, edvin].sort();
    const first = await list(world, bearer, {}, '?limit=1');
    assert.equal(first.status, 200, first.text);
    assert.deepEqual([(first.body as Page).data.map((row) => row.identity), (first.body as Page).nextCursor], [[low], low]);
    const second = await list(world, bearer, {}, `?limit=1&cursor=${low}`);
    assert.equal(second.status, 200, second.text);
    assert.deepEqual([(second.body as Page).data.map((row) => row.identity), (second.body as Page).nextCursor], [[high], null]);
    const refused = [
        ['?limit=0', 'limit', 'malformed_parameter'], ['?limit=101', 'limit', 'malformed_parameter'], ['?limit=01', 'limit', 'malformed_parameter'],
        [`?cursor=${'c'.repeat(513)}`, 'cursor', 'malformed_parameter'], ['?limit=1&limit=2', 'limit', 'repeated_parameter'],
    ] as const;
    for (const [query, name, code] of refused) {
        world.calls.length = 0;
        const reply = await list(world, bearer, {}, query);
        assert.deepEqual([reply.status, (reply.body as { issues?: unknown }).issues, world.calls.length], [400, [{ in: 'query', name, code }], 0], `${query}: ${reply.text}`);
    }
    // A name the list does not take, another route's among them, by its pair's place alone.
    world.calls.length = 0;
    const another = await list(world, bearer, {}, '?limit=1&fields=identity');
    assert.deepEqual([another.status, (another.body as { issues?: unknown }).issues, world.calls.length], [400, [unknownPair(1)], 0], another.text);
    // A cursor no list wrote, a NUL or one of other letters or length, 400 before any call; the control: the last id a list may write,
    // which no identity follows, is no refusal.
    for (const cursor of ['%00', 'F'.repeat(16), 'f'.repeat(512)]) {
        world.calls.length = 0;
        const reply = await list(world, bearer, {}, `?cursor=${cursor}`);
        assert.deepEqual([reply.status, (reply.body as { issues?: unknown }).issues, world.calls.length], [400, [{ in: 'query', name: 'cursor', code: 'invalid_cursor' }], 0], `${cursor}: ${reply.text}`);
    }
    assert.deepEqual(((await list(world, bearer, {}, `?cursor=${'f'.repeat(16)}`)).body as Page).data, []);
    const searched = await world.request('POST', `/v1/projects/${PROJECT}/search?limit=1`, { bearer, body: { question: 'Who chaired the board?', spaces: [SPACE] }, operationId: 'edgeSearch' });
    assert.deepEqual([searched.status, (searched.body as { issues?: unknown }).issues], [400, [unknownPair(0)]]);
});

/** The issue of a query's pair whose name the route does not declare, by its place alone. */
const unknownPair = (position: number) => ({ in: 'query', name: '', code: 'unknown_parameter', position, message: `the query's pair at place ${position}, from 0, names no parameter of the operation` });

// @lesson -- red with the edge saying back an undeclared query name of the grammar of ours (services/masker/src/edge/server.ts), or naming no
// place of a body's member its operation does not take (services/masker/src/edge/request.ts): the Latin name came back as written.
test('@lesson at the REST edge, a query parameter and a body\'s member the operation does not take, each named with a value in four scripts, are refused by their places alone, from 0, before any call; no line, call, answer or table keeps what was written', WAITS, async (t) => {
    const { world } = await withThePages(t);
    const { bearer } = await world.child(OWNER);
    const member = (position: number) => ({ path: '', code: 'unrecognized_keys', position, message: `the member at place ${position}, from 0, is none the object declares` });
    for (const name of ['velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن']) {
        const value = `${name}-TEST-value`;
        world.calls.length = 0;
        const query = `?limit=1&${encodeURIComponent(name)}=${encodeURIComponent(value)}`;
        const listed = await list(world, bearer, {}, query);
        const searched = await world.request('POST', `/v1/projects/${PROJECT}/search${query}`, { bearer, body: { question: 'Who chaired the board?', spaces: [SPACE] }, operationId: 'edgeSearch' });
        const listBody = await list(world, bearer, { consent: { mode: 'masked' }, [name]: value });
        const searchBody = await world.request('POST', `/v1/projects/${PROJECT}/search`, { bearer, body: { question: 'Who chaired the board?', [name]: value, spaces: [SPACE] }, operationId: 'edgeSearch' });
        assert.deepEqual([listed, searched, listBody, searchBody].map((reply) => [reply.status, (reply.body as { issues?: unknown }).issues]),
            [[400, [unknownPair(1)]], [400, [unknownPair(0)]], [400, [member(1)]], [400, [member(1)]]], name);
        assert.equal(world.calls.length, 0, `${name}: no call`);
        for (const reply of [listed, searched, listBody, searchBody]) assert.ok(![name, value].some((text) => reply.text.includes(text)), `${name}: ${reply.text}`);
        assert.deepEqual([...await world.holding(name), ...await world.holding(value)], [], `${name}: nothing written kept`);
    }
});
