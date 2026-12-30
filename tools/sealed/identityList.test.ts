// An administrator's list of the project's identities, through the product: the route on the real database and the real masker, its NER a
// double, its judge one that links nothing. Asked in clear, the masker renders each identity's forms beside its tag and seals them for the
// reply key the request's body names, the core relaying what it cannot open, with its audit line; asked masked, no call of the masker and no
// line; a member of the project who does not administer it reads nothing. A list whose statement read its administrator's grant before
// the grant's removal answers as it found it, and the next is refused. Every name is invented.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { generateReplyKey, openReply } from '../../packages/client/src/index.ts';
import { randomUUID } from 'node:crypto';
import { createIdentityListRoute } from '../../services/core/src/http/identityListRoute.ts';
import { createIdentityRoutes } from '../../services/core/src/http/identityRoutes.ts';
import { createRequestProofVerifier, REQUEST_PROOF_HEADER } from '../../services/core/src/http/requestProof.ts';
import { createRequestListener, startHttpServer } from '../../services/core/src/http/server.ts';
import { builtSurface } from '../../services/core/src/http/testing/refusals.ts';
import { CONFIGURED_ORIGINS } from '../../services/core/src/http/testing/harness.ts';
import { apiKeyWorld } from '../../services/core/src/repositories/testing/apiKeyWorld.ts';
import { heldAt, soon } from '../../services/core/src/repositories/testing/held.ts';
import { lockWaits } from '../../services/core/src/repositories/testing/stageWorld.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { PROJECT, sealedWorld, type SealedWorld } from './testing/world.ts';

const NAMES = ['Greta Lindqvist', 'GRETA LINDQVIST', 'Oskar Brandt'].map((surface) => ({ surface, category: 'person' as const }));
const PAGES = ['Greta Lindqvist chaired the board.', 'The minutes name GRETA LINDQVIST as chair.', 'Oskar Brandt kept the minutes.'];
const TARGET = `/v1/projects/${PROJECT}/identity-lists`;

/**
 * A world of two persons, one written two ways on two pages, the other on a page of its own, each pair the judge reads scored `score`;
 * the list's route beside it, and the identity routes an administrator links and vetoes by.
 */
async function world(t: TestContext, score = 0, names = NAMES, pages = PAGES) {
    const w = await sealedWorld(t, { double: { names }, judge: judgeDouble({ score: () => score }) });
    const session = await w.signIn();
    const worker = await w.worker(t);
    for (const text of pages) assert.equal((await w.ingest(session, text)).status, 202);
    await worker.settled();
    const calls = { list: 0 };
    const masker = { identityList: (...args: Parameters<SealedWorld['channel']['identityList']>) => { calls.list += 1; return w.channel.identityList(...args); } };
    const handlers = createIdentityListRoute({ database: w.h.database, masker, now: w.h.clock.now, verifyRequestProof: createRequestProofVerifier({ origins: CONFIGURED_ORIGINS, now: w.h.clock.now }) });
    const listener = createRequestListener({ plane: 'core', surface: builtSurface(Object.keys(handlers)), handlers, timer: w.h.timer, clock: w.h.clock.now });
    const server = await startHttpServer(listener, { port: 0 });
    t.after(() => server.close());
    const operations = createIdentityRoutes({ database: w.h.database, masker: w.channel, now: w.h.clock.now, verifyRequestProof: createRequestProofVerifier({ origins: CONFIGURED_ORIGINS, now: w.h.clock.now }) });
    const operating = await startHttpServer(createRequestListener({ plane: 'core', surface: builtSurface(Object.keys(operations)), handlers: operations, timer: w.h.timer, clock: w.h.clock.now }), { port: 0 });
    t.after(() => operating.close());
    return { w, worker, url: server.url, operating: operating.url, calls, greta: w.identityOfName('PERSON', 'Greta Lindqvist'), oskar: w.identityOfName('PERSON', 'Oskar Brandt') };
}

/** A veto or a link of two identities by the project's administrator, as a client sends it: its status. */
async function operated(w: SealedWorld, url: string, kind: 'vetoes' | 'links', a: string, b: string): Promise<number> {
    const admin = await w.h.signIn('owner', { use: 'admin' });
    const target = `/v1/projects/${PROJECT}/identity-${kind}`;
    const [identity, other] = [a, b].sort();
    const body = JSON.stringify({ identity, other });
    const headers = { 'idempotency-key': randomUUID(), 'content-type': 'application/json' };
    const proof = await w.h.proofFor(admin.bearer, 'POST', target, { body, headers });
    const response = await fetch(url + target, { method: 'POST', headers: { ...headers, authorization: `Bearer ${admin.bearer}`, [REQUEST_PROOF_HEADER]: proof }, body });
    await response.arrayBuffer();
    return response.status;
}

/** The list asked by `subject`'s data session, in `mode`, as a client sends it: its status, its body, and its reply opened with its rendering. */
async function listed(w: SealedWorld, url: string, subject: string, mode: 'masked' | 'clear', pairs?: number) {
    const asker = await w.h.signIn(subject);
    const replyKey = await generateReplyKey();
    const body = JSON.stringify({ replyKey: replyKey.publicJwk, consent: { mode }, ...(pairs === undefined ? {} : { pairs }) });
    const headers = { 'content-type': 'application/json' };
    const proof = await w.h.proofFor(asker.bearer, 'POST', TARGET, { body, headers });
    const response = await fetch(url + TARGET, { method: 'POST', headers: { ...headers, authorization: `Bearer ${asker.bearer}`, [REQUEST_PROOF_HEADER]: proof }, body });
    const text = await response.text();
    if (response.status !== 200) return { status: response.status, body: JSON.parse(text) as Record<string, unknown>, opened: null };
    const opened = await openReply(text, { replyKey, operationId: 'listIdentities', proof, rendering: { signingKey: w.signingKey } });
    assert.ok(opened.ok, JSON.stringify(opened));
    return { status: 200, body: JSON.parse(text) as Record<string, unknown>, opened: { page: JSON.parse(new TextDecoder().decode(opened.plaintext)), frame: opened.frame } };
}

/** The audit lines of the clear the project holds, as the core wrote them. */
const auditOf = (w: SealedWorld) => w.h.scratch.sql<Array<{ actor_id: string; target_collection: string; target_doc_path: string; after_state: string }>>`
    SELECT actor_id, target_collection, target_doc_path, after_state FROM core.audit_logs WHERE project_id = ${PROJECT} AND action = 'served_in_clear'`;

// @lesson -- red with the masker rendering no form (services/masker/src/calls/identityList.ts): the forms' slots empty; red with a name of no context yet
// let out by the type its words read alone (identityListRoute.ts, `names`): a place its project keeps, listed as a person.
test('@lesson an administrator lists the identities in clear: each identity its forms beside its tag, the masker\'s rendering sealed for the body\'s reply key, one audit line; a name that no context typed yet a tag while its project keeps any kind of name', { timeout: 120_000 }, async (t) => {
    const { w, url, calls, greta, oskar } = await world(t);
    const { status, body, opened } = await listed(w, url, 'owner', 'clear');
    assert.equal(status, 200, JSON.stringify(body));
    assert.deepEqual(Object.keys(body).sort(), ['rendered', 'reply']);
    const { page, frame } = opened!;
    const byId = new Map((page.data as Array<Record<string, unknown>>).map((row) => [row.identity, row]));
    assert.deepEqual([...byId.keys()].sort(), [greta, oskar].sort());
    assert.deepEqual([byId.get(greta)!.writings, byId.get(greta)!.forms, byId.get(oskar)!.writings, byId.get(oskar)!.forms], [2, 2, 1, 1]);
    const formsIn = (of: typeof frame) => (of ?? []).filter((s) => s.place === 'form').map((s) => [s.slots[0]!.tag, s.slots[0]!.value ?? s.slots[0]!.code]);
    const values = formsIn(frame);
    assert.deepEqual(values.filter(([tag]) => tag === `[PERSON_${greta}]`).map(([, v]) => v).sort(), ['GRETA LINDQVIST', 'Greta Lindqvist']);
    assert.deepEqual(values.filter(([tag]) => tag === `[PERSON_${oskar}]`).map(([, v]) => v), ['Oskar Brandt']);
    assert.equal(calls.list, 1, 'one call of the masker');
    const lines = await auditOf(w);
    assert.deepEqual(lines.map((l) => [l.actor_id, l.target_collection, l.after_state]), [['owner', 'identities', 'rows 2 writings 3 results 0']]);
    await w.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'LOCATION', 'forbidden')`;
    await w.h.scratch.sql`UPDATE core.entity_identity SET parts_only = true WHERE project_id = ${PROJECT} AND entity_id = ${oskar}`;
    assert.deepEqual(formsIn((await listed(w, url, 'owner', 'clear')).opened!.frame).sort(), [[`[PERSON_${greta}]`, 'GRETA LINDQVIST'], [`[PERSON_${greta}]`, 'Greta Lindqvist'], [`[PERSON_${oskar}]`, 'not_output']].sort());
});

// @lesson -- red with the list read for any caller of the project (services/core/src/http/identityListRoute.ts, callerRefused): a member reads it.
test('@lesson a member who does not administer the project is refused, 403 operation_not_permitted: no row, no call of the masker, no line', { timeout: 120_000 }, async (t) => {
    const { w, url, calls } = await world(t);
    const { status, body } = await listed(w, url, 'member', 'clear');
    assert.deepEqual([status, body.code], [403, 'operation_not_permitted']);
    assert.equal(calls.list, 0);
    assert.equal((await auditOf(w)).length, 0);
});

/** An administrator of the project who is a member of none of its Spaces, granted by its owner. */
const STEWARD = 'steward';

// @lesson -- red with the grant read again after the list's statement (services/core/src/http/identityListRoute.ts): the list in flight
// refused; red with the removal waiting for the list, a lock between them; red with a removed grant read as live by the next list's
// caller and page (services/core/src/repositories/apiKeys.ts, administersLiveProject): the next answered.
test('@lesson a list whose statement read its administrator\'s grant before the grant\'s removal answers as it found it, the removal waiting for no list; the next list is refused, 403 not_a_member, no call of the masker, no line', { timeout: 120_000 }, async (t) => {
    const { w, url, calls, greta } = await world(t);
    await apiKeyWorld(w.h.scratch).admin(PROJECT, STEWARD, 'owner');
    const owner = await w.h.signIn('owner', { use: 'admin' });
    assert.equal((await listed(w, url, STEWARD, 'clear')).status, 200, 'the control: the administrator lists');
    // The list's page statement held at its audit line, its snapshot taken: the grant read, the forms not yet rendered.
    const letGo = await heldAt(t, w.h.scratch.sql, 'audit_logs', 'INSERT', `NEW.action = 'served_in_clear'`);
    const listing = listed(w, url, STEWARD, 'clear');
    let removal: Awaited<ReturnType<SealedWorld['h']['request']>> | 'waiting' | null = null;
    try {
        await lockWaits(t, w.h.scratch, 1, 'the list, its grant read, at its audit line', listing);
        removal = await soon(w.h.request('POST', `/v1/projects/${PROJECT}/administrator-removals`, { headers: { authorization: `Bearer ${owner.bearer}` }, body: { subject: STEWARD } }));
    } finally {
        await letGo();
    }
    assert.deepEqual(removal === null || removal === 'waiting' ? removal : [removal.status, removal.body], [200, { removed: true }], 'the removal waits for no list');
    const { status, opened } = await listing;
    assert.equal(status, 200, 'the list in flight answered as its statement found the grant');
    const forms = (opened!.frame ?? []).filter((s) => s.place === 'form' && s.slots[0]!.tag === `[PERSON_${greta}]`).map((s) => s.slots[0]!.value);
    assert.deepEqual(forms.sort(), ['GRETA LINDQVIST', 'Greta Lindqvist']);
    const next = await listed(w, url, STEWARD, 'clear');
    assert.deepEqual([next.status, next.body.code, calls.list], [403, 'not_a_member', 2], 'the next refused, the masker called for the two lists before it alone');
    assert.deepEqual((await auditOf(w)).map((l) => l.actor_id), [STEWARD, STEWARD], 'the control\'s line and the list in flight\'s, none for the next');
});

// @lesson -- red with the masker called for a list asked masked (identityListRoute.ts): a rendering of a masked list.
test('@lesson asked masked, the list is the core\'s alone: no rendering, no form slot, no call of the masker, no audit line', { timeout: 120_000 }, async (t) => {
    const { w, url, calls } = await world(t);
    const { status, body, opened } = await listed(w, url, 'owner', 'masked');
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(body), ['reply']);
    assert.ok((opened!.page.data as Array<Record<string, unknown>>).every((row) => row.forms === 0));
    assert.equal(calls.list, 0);
    assert.equal((await auditOf(w)).length, 0);
});

const PAIRED = [...NAMES, { surface: 'G. Lindqvist', category: 'person' as const }];
const PAIRED_PAGES = ['Greta Lindqvist chaired the board.', 'G. Lindqvist signed the minutes.', 'Oskar Brandt kept the minutes.'];

// @lesson -- red with the pairs read off no state (services/core/src/repositories/identityList.ts, pairs) or with a pair given an input
// listed (services/masker/src/calls/identityList.ts, unsurePairs): no record held, or the vetoed pair still listed.
test('@lesson asked with pairs, the rendering holds the pair the judge is unsure of, its threshold and score, each side named by its first writing, the rest none; once vetoed from the list, it is none', { timeout: 180_000 }, async (t) => {
    const { w, worker, url, operating, greta } = await world(t, 0.45, PAIRED, PAIRED_PAGES);
    const g = w.identityOfName('PERSON', 'G. Lindqvist');
    const { opened } = await listed(w, url, 'owner', 'clear', 3);
    assert.equal(opened!.page.pairs, 3);
    const records = (opened!.frame ?? []).filter((s) => s.place === 'pair').map((s) => s.pair);
    const [a, b] = [greta, g].sort();
    const name = (id: string) => (id === greta ? 'Greta Lindqvist' : 'G. Lindqvist');
    assert.deepEqual(records, [
        { held: true, of: 1, threshold: 0.5, score: 0.45, a: { id: a, type: 'PERSON', code: 'value', value: name(a!) }, b: { id: b, type: 'PERSON', code: 'value', value: name(b!) } },
        { held: false }, { held: false },
    ]);
    assert.equal(await operated(w, operating, 'vetoes', greta, g), 200);
    await worker.settled();
    const after = await listed(w, url, 'owner', 'clear', 3);
    assert.deepEqual((after.opened!.frame ?? []).filter((s) => s.place === 'pair').map((s) => s.pair), [{ held: false }, { held: false }, { held: false }]);
});

// @lesson -- red with the links an administrator gave left out of the inputs (services/core/src/repositories/identityList.ts, pairs): the
// linked pair still listed as one the judge is unsure of.
test('@lesson a pair the judge is unsure of, confirmed from the list by a link of its two ids, is one class at the next generation and listed no more', { timeout: 180_000 }, async (t) => {
    const { w, worker, url, operating, greta } = await world(t, 0.45, PAIRED, PAIRED_PAGES);
    const g = w.identityOfName('PERSON', 'G. Lindqvist');
    const { opened } = await listed(w, url, 'owner', 'clear', 3);
    const [held] = (opened!.frame ?? []).filter((s) => s.place === 'pair').map((s) => s.pair).filter((p) => p?.held === true);
    assert.ok(held !== undefined && held.held, 'the control: the pair listed');
    assert.equal(await operated(w, operating, 'links', held.a.id, held.b.id), 200);
    await worker.settled();
    const after = await listed(w, url, 'owner', 'clear', 3);
    const byId = new Map((after.opened!.page.data as Array<{ identity: string; members: string[]; root: string }>).map((row) => [row.identity, row]));
    assert.deepEqual([byId.get(greta)!.members, byId.get(g)!.members], [[greta, g].sort(), [greta, g].sort()]);
    assert.ok(after.opened!.page.generation > opened!.page.generation, 'the next generation');
    assert.deepEqual((after.opened!.frame ?? []).filter((s) => s.place === 'pair').map((s) => s.pair), [{ held: false }, { held: false }, { held: false }]);
});
