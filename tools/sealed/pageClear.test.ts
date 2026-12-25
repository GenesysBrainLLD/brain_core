// A page of a document read in clear on the sealed path (toolRead, services/core/src/http/toolRoute.ts), condition by condition, on the real
// servers and tables: the page masked as stored, encrypted by the core for the reply key (gbcrep/1), and beside it the masker's rendering of
// each of its tags once, its brief's among them (gbreply/1), which the client opens and puts in its data's values; the levels, the credential
// and the rows read again once the tool ran, in one statement that writes the audit line; one call to the masker more. Every name and number
// here is invented. Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { rendered as besideTags } from '../../packages/client/src/rendering.ts';
import { RENDERING_HEADER, slotTagsIn, type ReplyRenderAnswer, type ToolRenderRequest } from '../../packages/masker-wire/src/index.ts';
import { RENDERED_PROFILE } from '../../packages/seal/src/formats.ts';
import { ORIGIN, rows } from '../../services/core/src/http/testing/harness.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { betweenItsReads } from './testing/clearReads.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const PERSON = 'Zorabel Nuvvik';
const LEASE = `${PERSON} signed the lease of the Kelmarsh depot for USD 1,250.75 with the card 4111 1111 1111 1111.`;
const PLAIN = 'The depot opens at eight and closes at six.';
const VALUES = [PERSON, '1,250.75', '4111 1111'];
const ner = () => nerDouble({ names: [{ surface: PERSON, category: 'person' as const }] });

type Asker = { readonly bearer: string; readonly key: KeyHeld };
type TagValue = { readonly tag: string; readonly value?: string; readonly reason?: string };
type Page = {
    readonly data: { readonly passages: ReadonlyArray<{ readonly text?: string }>; readonly brief?: unknown; readonly period?: unknown; readonly values?: readonly TagValue[] };
    readonly presentation: { readonly effective: string; readonly degradedReason?: string };
};

/** A page read sealed for the masker and posted on its route: its answer whatever its status, and, where it is one, its reply opened and its values put beside it by the client's own package. */
async function read(world: SealedWorld, asker: Asker, call: Record<string, unknown>, consent: 'masked' | 'clear' = 'clear', headers: Record<string, string> = { [RENDERING_HEADER]: RENDERED_PROFILE }) {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(asker.bearer, { spaces: [SPACE], ...call }, { operation: 'read' as never, idempotencyKey: undefined, replyKey: replyKey.publicJwk, consent: { mode: consent } });
    const target = toolTarget('read');
    const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target });
    const answer = await world.post({ bearer: asker.bearer, envelope, proof, target, idempotencyKey: null, headers });
    const body = answer.body as { readonly code?: string; readonly reply?: string; readonly rendered?: ReplyRenderAnswer };
    const outcome = answer.outcome as Record<string, unknown>;
    if (answer.status !== 200) return { status: answer.status, body, outcome, result: null };
    const opened = await openReply(JSON.stringify(body), { replyKey, operationId: 'toolRead', proof, rendering: { signingKey: world.signingKey } });
    assert.ok(opened.ok, JSON.stringify(opened));
    const beside = besideTags('toolRead', JSON.parse(new TextDecoder().decode(opened.plaintext)), opened.frame);
    assert.ok(beside.ok, JSON.stringify(beside));
    return { status: 200, body, outcome, result: beside.result as Page };
}

/** A world with `pages` ingested by `writer` and committed, three stages a page: the documents' ids, in their order. */
async function withPages(t: TestContext, pages: readonly string[], writer?: string) {
    const world = await sealedWorld(t, { ner: ner() });
    if (writer !== undefined) await rows(world.h).member(PROJECT, SPACE, writer);
    const session = await world.signIn();
    const by = writer === undefined ? session : await world.signIn(writer);
    const documents: string[] = [];
    for (const page of pages) {
        const taken = await world.ingest(by, page, writer === undefined ? {} : { publishToSpace: true });
        assert.equal(taken.status, 202, JSON.stringify(taken.body));
        documents.push((taken.body as { readonly documentId: string }).documentId);
    }
    const worker = await world.worker(t);
    await worker.ended(3 * pages.length);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    return { world, session, documents, worker };
}

/** A page a key of the world's app ingested, committed as the worker's second document: her app's own, which every key of that app reads. */
async function keyPage(world: SealedWorld, worker: Awaited<ReturnType<SealedWorld['worker']>>) {
    const taken = await world.ingest(await world.issueKey({ operations: ['ingest'] }), LEASE);
    assert.equal(taken.status, 202, JSON.stringify(taken.body));
    await worker.ended(6);
    return (taken.body as { readonly documentId: string }).documentId;
}

/** A page read in clear, `meanwhile` run once its tool's statements read it and before the statement that reads its rows again. */
const readAround = (t: TestContext, world: SealedWorld, asker: Asker, call: Record<string, unknown>, meanwhile: () => Promise<unknown>) =>
    betweenItsReads(t, world, () => read(world, asker, call), meanwhile);

const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !text.includes('pg_catalog.pg_type'));
const servedLines = async (world: SealedWorld) => [...await world.h.scratch.sql<Array<{ id: string; actor_id: string; target_collection: string; target_doc_path: string; after_state: string }>>`
    SELECT id::pg_catalog.text, actor_id, target_collection, target_doc_path, after_state FROM core.audit_logs WHERE action = 'served_in_clear' ORDER BY occurred_at, id`];
const tokenHash = (bearer: string) => createHash('sha256').update(bearer).digest('hex');
const sessionOf = async (world: SealedWorld, bearer: string) => (await world.h.scratch.sql<Array<{ session_id: string }>>`
    SELECT session_id::pg_catalog.text FROM core.authentication_sessions WHERE token_hash = ${tokenHash(bearer)}`)[0]!.session_id;
/** A page's values by the kind of their tags: a value, or why its tag stays one. */
const byKind = (page: Page) => Object.fromEntries((page.data.values ?? []).map((v) => [/^\[([A-Z]+)_/u.exec(v.tag)![1], v.value ?? v.reason]));

// @lesson -- red with a page asked in clear left masked (packages/masker-wire/src/tools.ts, read's renders), its brief left out of its first
// page (services/core/src/search/tools.ts, readPage), or a tag of its reply left without its slot (answer.ts, toolTagsIn).
test('@lesson a page asked in clear: masked as stored, its brief and its period on it, and each tag of it once beside its value, a card by its last four digits, sealed for the reply key; one statement, two round trips and one call to the masker more than masked; one audit line naming the session and the read; no value in the core', WAITS, async (t) => {
    const { world, session, documents: [doc] } = await withPages(t, [`${LEASE} ${PERSON} holds its keys.`]);
    await read(world, session, { doc, page: 1 }, 'masked');
    const relay = world.h.relay!;
    const counted = async (consent: 'masked' | 'clear') => {
        const before = { trips: relay.counts().roundTrips, tool: world.calls.tool, render: world.calls.render };
        world.h.log.clear();
        const reply = await read(world, session, { doc, page: 1 }, consent);
        return { reply, cost: [statements(world).length, relay.counts().roundTrips - before.trips, world.calls.tool - before.tool, world.calls.render - before.render] };
    };
    const masked = await counted('masked');
    const sent: ToolRenderRequest[] = [];
    world.hooks.onToolRendered = (request) => { sent.push(request); };
    const clear = await counted('clear');
    assert.deepEqual([masked.cost, clear.cost], [[4, 8, 1, 0], [5, 10, 1, 1]], 'as the operation declares them (x-gb-round-trips)');
    const page = clear.reply.result!;
    assert.equal(page.presentation.effective, 'app_encrypted.v1');
    const { values, ...shown } = page.data;
    assert.deepEqual(shown, masked.reply.result!.data, 'the page masked, as it is asked masked');
    const [stored] = await world.h.scratch.sql<Array<{ brief: unknown }>>`SELECT brief FROM core.documents WHERE document_id = ${doc!}`;
    assert.ok(stored!.brief !== null && 'period' in shown, 'the fixture: a brief written');
    assert.deepEqual(shown.brief, stored!.brief, 'its brief, masked as stored');
    const written = JSON.stringify(shown), tags = slotTagsIn(written);
    assert.ok(tags.some((tag) => written.split(tag).length > 2), 'the fixture: a tag the page writes twice');
    assert.deepEqual(values!.map((v) => v.tag).sort(), tags.sort(), 'each tag once');
    assert.deepEqual(byKind(page), { PERSON, AMOUNT: 'USD 1,250.75', CARD: '**** 1111' });
    for (const value of VALUES) {
        assert.ok(!JSON.stringify([clear.reply.body, sent]).includes(value), `${value}: the core relays what it cannot read`);
        assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
    }
    const lines = await servedLines(world);
    assert.deepEqual(lines.map((l) => [l.actor_id, l.target_collection, l.target_doc_path]), [[SUBJECT, 'tools', `session:${await sessionOf(world, session.bearer)}:read`]], 'the clear one\'s alone');
    assert.match(lines[0]!.after_state, /^rows 2 writings [0-9]+ results 0$/u);
    assert.equal(clear.reply.outcome.released, lines[0]!.id, 'named on the route\'s line');
});

// @lesson -- red with a page in clear rendered for a client that names no rendering it opens (toolRoute.ts, RENDERING_HEADER): 1.0.1's clients
// take no member beside the reply, and refuse the whole answer.
test('@lesson a page asked in clear as a client of 1.0.1 asks it, no rendering named, or another than the one there is: the answer 1.0.1 gave, the reply alone, masked, MODE_UNSUPPORTED, no statement and no call more, no audit line', WAITS, async (t) => {
    const { world, session, documents: [doc] } = await withPages(t, [LEASE]);
    const masked = await read(world, session, { doc, page: 1 }, 'masked');
    for (const headers of [{}, { [RENDERING_HEADER]: 'gbreply/2' }] as ReadonlyArray<Record<string, string>>) {
        world.h.log.clear();
        const { body, result } = await read(world, session, { doc, page: 1 }, 'clear', headers);
        assert.deepEqual([Object.keys(body), result!.presentation.effective, result!.presentation.degradedReason, statements(world).length], [['reply'], 'masked', 'MODE_UNSUPPORTED', 4], JSON.stringify(headers));
        assert.deepEqual(result!.data, masked.result!.data);
    }
    assert.deepEqual([world.calls.render, await servedLines(world)], [0, []]);
    assert.equal((await read(world, session, { doc, page: 1 })).result!.presentation.effective, 'app_encrypted.v1', 'the control: named, rendered');
});

// @lesson -- red with a page that holds no tag, or one the tool refused, read again or handed to the masker (toolRoute.ts): a release written of nothing.
test('@lesson a page of no tag, and a page the tool refuses, asked in clear: served as they are, no rendering, no statement and no call more, no audit line', WAITS, async (t) => {
    const { world, session, documents: [doc] } = await withPages(t, [PLAIN]);
    await world.h.scratch.sql`UPDATE core.documents SET brief = NULL, brief_ns = NULL WHERE document_id = ${doc!}`;
    await read(world, session, { doc, page: 1 }, 'masked');
    for (const call of [{ doc, page: 1 }, { doc: `doc_${'0'.repeat(32)}`, page: 1 }]) {
        world.h.log.clear();
        const masked = await read(world, session, call, 'masked');
        const without = statements(world).length;
        world.h.log.clear();
        const clear = await read(world, session, call);
        assert.deepEqual([statements(world).length, clear.body.rendered, clear.result!.data], [without, undefined, masked.result!.data], JSON.stringify(call));
    }
    assert.deepEqual([world.calls.render, await servedLines(world)], [0, []]);
});

// @lesson -- red with the levels of a page read once, before its tool (toolRoute.ts; storeReads.ts, readAnswerMaterial): a family switched off in between leaves in clear.
test('@lesson each level of a page in clear its own case: a family switched off a tag beside not_output; switched off between the masker\'s answer and the page, the same; a key whose own level forbids the clear, the page masked, POLICY_REQUIRES_MASKED, no rendering and no audit line', WAITS, async (t) => {
    const { world, session, documents: [doc], worker } = await withPages(t, [LEASE]);
    const off = () => world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'AMOUNT', 'forbidden')`;
    world.hooks.onTool = async () => { world.hooks.onTool = undefined; await off(); };
    const between = await read(world, session, { doc, page: 1 });
    assert.deepEqual(byKind(between.result!), { PERSON, AMOUNT: 'not_output', CARD: '**** 1111' }, 'between the two reads');
    assert.deepEqual(byKind((await read(world, session, { doc, page: 1 })).result!), { PERSON, AMOUNT: 'not_output', CARD: '**** 1111' }, 'before the request');
    const own = await keyPage(world, worker);
    assert.equal(byKind((await read(world, await world.issueKey({ operations: ['search'] }), { doc: own, page: 1 })).result!).PERSON, PERSON, 'the control, a key that lets the clear out');
    const [lines, renders] = [(await servedLines(world)).length, world.calls.render];
    const key = await world.issueKey({ operations: ['search'], clearPolicy: 'forbidden' });
    const keyed = await read(world, key, { doc: own, page: 1 });
    assert.match(String(keyed.result?.data.passages[0]?.text), /signed the lease/u, 'the page itself, not a refusal of it');
    assert.deepEqual([keyed.status, keyed.result?.presentation.effective, keyed.result?.presentation.degradedReason, keyed.body.rendered], [200, 'masked', 'POLICY_REQUIRES_MASKED', undefined]);
    assert.deepEqual([(await servedLines(world)).length, world.calls.render], [lines, renders]);
});

// @lesson -- red with the credential left out of a page's second read (toolRoute.ts, CredentialWithdrawn): one withdrawn while its tool runs has the page in clear.
test('@lesson a credential withdrawn while a page in clear is read gets nothing: a key revoked, a session closed and a member taken out of the Space once the masker answered, each refused with its reason, no reply, no rendering, no audit line; the control rendered', WAITS, async (t) => {
    const { world, session, documents: [doc], worker } = await withPages(t, [LEASE]);
    assert.equal(byKind((await read(world, session, { doc, page: 1 })).result!).PERSON, PERSON, 'the control');
    const own = await keyPage(world, worker);
    const cases: ReadonlyArray<readonly [string, string, () => Promise<Asker>, (asker: Asker) => Promise<unknown>, number, string, string]> = [
        ['a key revoked', own, () => world.issueKey({ operations: ['search'] }),
            (key) => world.h.scratch.sql`UPDATE core.api_keys SET revoked_at = pg_catalog.now() WHERE token_hash = ${tokenHash(key.bearer)}`, 401, 'unauthorized', 'no_live_key'],
        ['a session closed', doc!, () => world.signIn(),
            (asker) => world.h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = pg_catalog.now() WHERE token_hash = ${tokenHash(asker.bearer)}`, 401, 'unauthorized', 'no_live_session'],
        ['a member taken out of the Space', doc!, () => world.signIn(), () => world.h.scratch.sql`UPDATE core.cluster_members SET deleted_at = pg_catalog.now(), deleted_by = 'owner'
            WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE} AND subject = ${SUBJECT}`, 403, 'not_a_member', 'not_a_member'],
    ];
    for (const [what, page, credential, withdraw, status, code, reason] of cases) {
        const asker = await credential();
        const [lines, renders] = [(await servedLines(world)).length, world.calls.render];
        world.hooks.onTool = async () => { world.hooks.onTool = undefined; await withdraw(asker); };
        const reply = await read(world, asker, { doc: page, page: 1 });
        assert.deepEqual([reply.status, reply.body.code, reply.outcome.reason ?? reply.outcome.refusal, reply.body.reply, reply.body.rendered], [status, code, reason, undefined, undefined], what);
        assert.deepEqual([(await servedLines(world)).length, world.calls.render], [lines, renders], `${what}: no audit line, no rendering`);
    }
});

// @lesson -- red with a page's rows rendered as the tool read them, not as its second statement does (toolRoute.ts): a page unpublished in between leaves in clear.
test('@lesson a page its writer unpublishes between the tool\'s statements and the one its rendering reads keeps its tags, each not held, no value of it in the reply; the control, its values', WAITS, async (t) => {
    const { world, session, documents: [doc] } = await withPages(t, [LEASE], 'another');
    assert.equal(byKind((await read(world, session, { doc, page: 1 })).result!).AMOUNT, 'USD 1,250.75', 'the control');
    const reply = await readAround(t, world, session, { doc, page: 1 }, () => world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE document_id = ${doc!}`);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.deepEqual(byKind(reply.result!), { PERSON: 'not_held', AMOUNT: 'not_held', CARD: 'not_held' });
    assert.ok(VALUES.every((value) => !JSON.stringify(reply.result).includes(value)));
});

// @lesson -- red with a page's rows rendered at whatever version stands at its second read (toolRoute.ts, SeenVersions): the values of a version its reply does not show.
test('@lesson a page its writer replaces between the tool\'s statements and the one its rendering reads: the page as the tool read it, each of its tags not held, no value of either version; asked again, the version that stands with its values', WAITS, async (t) => {
    const { world, session, worker } = await withPages(t, []);
    const memoryId = '1'.repeat(32);
    const taken = await world.ingest(session, LEASE, { memoryId });
    assert.equal(taken.status, 202, JSON.stringify(taken.body));
    const doc = (taken.body as { readonly documentId: string }).documentId;
    await worker.ended(3);
    // No stage of a write names the audit's table: the new version's first stage commits behind the barrier.
    const reply = await readAround(t, world, session, { doc, page: 1 }, async () => {
        const again = await world.ingest(session, `${PERSON} left the depot for USD 77.20.`, { memoryId });
        assert.equal(again.status, 202, JSON.stringify(again.body));
        await worker.ended(4);
    });
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.match(String(reply.result!.data.passages[0]!.text), /signed the lease/u, 'the version the tool read');
    assert.deepEqual(byKind(reply.result!), { PERSON: 'not_held', AMOUNT: 'not_held', CARD: 'not_held' });
    assert.ok([...VALUES, '77.20'].every((value) => !JSON.stringify(reply.result).includes(value)));
    await worker.ended(6);
    assert.deepEqual(byKind((await read(world, session, { doc, page: 1 })).result!), { PERSON, AMOUNT: 'USD 77.20' }, 'the version that stands');
});

// @lesson -- red with a page's rendering sealed for a key its envelope does not bind (services/masker/src/calls/replyRender.ts, toolRender): a core that holds a key of its own reads the page.
test('@lesson the masker seals a page\'s rendering for the reply key its envelope binds alone: a core that hands it another is refused, nothing relayed, the audit line its statement wrote named on the route\'s line', WAITS, async (t) => {
    const { world, session, documents: [doc] } = await withPages(t, [LEASE]);
    const other = (await generateReplyKey()).publicJwk as ToolRenderRequest['replyKey'];
    world.hooks.beforeToolRender = (request) => ({ ...request, replyKey: other });
    const reply = await read(world, session, { doc, page: 1 });
    assert.ok(reply.status >= 500 && reply.body.rendered === undefined && reply.body.reply === undefined, `${reply.status} ${JSON.stringify(reply.body)}`);
    assert.equal(reply.outcome.maskerRefusal, 'reply_key_mismatch', JSON.stringify(reply.outcome));
    const lines = await servedLines(world);
    assert.deepEqual([lines.length, reply.outcome.released], [1, lines[0]!.id]);
});
