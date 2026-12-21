// A key's two cones end to end, on the real core, masker and tables of the sealed path: a team of apps on one Space reading each other's
// published rows and never a private one; a key reading a Space it does not write in, its ingest there refused with its next step, its own
// app's rows there read as published or not at all; an end user's request through a key with a read cone reading her rows alone; a Space
// gone read as none. Then the clear held at the material: a person's published name, amount and card reach a read cone masked by
// default and in clear on request, at the same bytes; in a mixed answer the person named by the key's own row takes her value there,
// the read cone's amount and what is computed from it held; a plan's step over a read cone's value held, the steps over the key's own
// rendered; and what an answer and a plan hand the masker, arm by arm. Every name and number is invented. Needs a server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { rendered as besideTags } from '../../packages/client/src/rendering.ts';
import type { PlanComputeRequest, ReplyRenderAnswer, ReplyRenderRequest } from '../../packages/masker-wire/src/index.ts';
import { READ_CONE_WRITE } from '../../packages/surface/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { handlesIn } from '../../services/core/src/answer/prompts.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { STAGE_RECORD } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { PROJECT, SEARCH_TARGET, SPACE, newMemoryId, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';
import { worldStageAnswer } from './testing/worker.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt, type Outcome } from '../../packages/model-client/src/testing/transport.ts';
import { answerWritten, callWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';

const WAITS = { timeout: 180_000 };
const PERSON_A = 'Zorabel Nuvvik';
const PERSON_B = 'Zora Nuvvik';
const LEASE = `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`;
const RENT = `${PERSON_B} paid the rent of the Kelmarsh depot with the card 4111 1111 1111 1111.`;
const OWED = `${PERSON_A} owed USD 9,999.00 for the Kelmarsh depot.`;
const CARD = '[CARD_*1111]';
const ner = () => nerDouble({ names: [PERSON_A, PERSON_B].map((surface) => ({ surface, category: 'person' as const })) });
/** A Space of the project the key writes in, where nothing is ingested: a write cone apart from the Space it reads. */
const ELSEWHERE = spaceIdOf('elsewhere');

type Asker = { readonly bearer: string; readonly key: KeyHeld };
type TagValue = { readonly tag: string; readonly value?: string; readonly reason?: string };
type Row = { readonly text: string; readonly values?: readonly TagValue[] };
type Result = {
    readonly data: readonly Row[]; readonly presentation: { readonly effective: string };
    readonly answer?: { readonly text: string; readonly values?: readonly TagValue[] };
};

/** A search sealed for the masker, its reply opened and its values put beside its tags by the client's own package; an end user named, in her name. */
async function searched(world: SealedWorld, asker: Asker, payload: Readonly<Record<string, unknown>>, over: { readonly consent?: 'masked' | 'clear'; readonly endUser?: string } = {}) {
    const consent = over.consent ?? 'clear';
    if (over.endUser === undefined) {
        const { body, result } = await world.searched(asker, payload, consent);
        return { body: JSON.parse(body) as { readonly reply: string; readonly rendered?: ReplyRenderAnswer }, result: result as Result };
    }
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(asker.bearer, payload, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk, consent: { mode: consent } });
    const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET, endUser: over.endUser });
    const answer = await world.post({ bearer: asker.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null, endUser: over.endUser });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const opened = await openReply(JSON.stringify(answer.body), { replyKey, operationId: 'search', proof, rendering: { signingKey: world.signingKey } });
    assert.ok(opened.ok, JSON.stringify(opened));
    const beside = besideTags('search', JSON.parse(new TextDecoder().decode(opened.plaintext)), opened.frame);
    assert.ok(beside.ok, JSON.stringify(beside));
    return { body: answer.body as { readonly reply: string; readonly rendered?: ReplyRenderAnswer }, result: beside.result as Result };
}

/** The pages ingested, each by its writer, published or not, and every stage committed. */
async function written(t: TestContext, world: SealedWorld, pages: ReadonlyArray<readonly [Asker & { readonly endUser?: string }, string, boolean]>) {
    for (const [by, page, publish] of pages) {
        const answer = await world.ingest(by, page, { publishToSpace: publish, ...(by.endUser === undefined ? {} : { endUser: by.endUser }) });
        assert.equal(answer.status, 202, JSON.stringify(answer.body));
    }
    const worker = await world.worker(t);
    await worker.ended(3 * pages.length);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
}

/** The rows a reader finds, by a marker word each page holds once. */
const markersOf = (result: Result) => result.data.map((row) => /\b(MARK-[A-Z]+)\b/u.exec(row.text)?.[1] ?? row.text).sort();

/** The tag a stored passage gives the first match of `pattern`, the passage of the page holding `words`. */
async function tagIn(world: SealedWorld, words: string, pattern: RegExp): Promise<string> {
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE text LIKE ${`%${words}%`}`;
    const found = pattern.exec(passage?.text ?? '');
    assert.ok(found !== null, `a tag in the page of "${words}": ${passage?.text}`);
    return found[0];
}

/** The audit lines of requests released in clear, oldest first: where the clear went, and the counts known before a value opened. */
const servedLines = async (world: SealedWorld) => [...await world.h.scratch.sql<Array<{ target_doc_path: string; after_state: string }>>`
    SELECT target_doc_path, after_state FROM core.audit_logs WHERE action = 'served_in_clear' ORDER BY occurred_at, id`];

// @lesson -- red with the rule's arm reading published rows in every Space of the read for a key (readRule.ts, publishedIn), and with the
// gate admitting a key's read cone for its writes (spaceWrite.ts): one app reads another's private page, or writes where it only reads.
test('@lesson a team on one Space: three apps, each key with the Space in both cones, read their own pages and each other\'s published ones, never another\'s private; a key of no read cone its own alone', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const keys: Array<{ readonly name: string; readonly key: Awaited<ReturnType<SealedWorld['issueKey']>> }> = [];
    for (const name of ['A', 'B', 'C']) {
        const appId = await world.newApp();
        keys.push({ name, key: await world.issueKey({ appId, spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['ingest', 'search'] }) });
    }
    const pages = keys.flatMap(({ name, key }) => [[key, `The depot ledger MARK-${name}PUBLIC of the survey.`, true], [key, `The depot ledger MARK-${name}PRIVATE of the survey.`, false]] as const);
    await written(t, world, pages);
    for (const { name, key } of keys) {
        const { result } = await searched(world, key, { question: 'the depot ledger of the survey', spaces: [SPACE] }, { consent: 'masked' });
        const others = keys.filter((k) => k.name !== name).map((k) => `MARK-${k.name}PUBLIC`);
        assert.deepEqual(markersOf(result), [`MARK-${name}PRIVATE`, `MARK-${name}PUBLIC`, ...others].sort(), name);
    }
    const alone = await world.issueKey({ appId: (await world.newApp()), spaceIds: [SPACE], operations: ['search'] });
    assert.deepEqual(markersOf((await searched(world, alone, { question: 'the depot ledger of the survey', spaces: [SPACE] }, { consent: 'masked' })).result), [],
        'the control: a key of no read cone reads its own rows alone, and it wrote none');
});

// @lesson -- red with the read gate admitting a key's write cone alone (spaceRead.ts), with the gate admitting an end user's request in the
// key's read cone (sealedRead.ts), and with a Space gone read by a read cone as live.
test('@lesson across Spaces: a key that writes elsewhere and reads the Space reads its published rows, a person\'s and an agent\'s, never a private one; its ingest there refused with its next step; its end user\'s request refused there before any masking, as she reads her rows alone; a Space of its read cone gone is none', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await world.h.scratch.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${ELSEWHERE}, 'Elsewhere')`;
    const gone = spaceIdOf('gone');
    await world.h.scratch.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${gone}, 'Gone')`;
    const session = await world.signIn();
    const agent = await world.issueKey({ appId: await world.newApp() });
    const reader = await world.issueKey({ appId: await world.newApp(), spaceIds: [ELSEWHERE], readSpaceIds: [SPACE, gone], operations: ['ingest', 'search'] });
    await written(t, world, [
        [session, 'The depot ledger MARK-PERSONPUBLIC of the survey.', true], [session, 'The depot ledger MARK-PERSONPRIVATE of the survey.', false],
        [agent, 'The depot ledger MARK-AGENTPUBLIC of the survey.', true], [agent, 'The depot ledger MARK-AGENTPRIVATE of the survey.', false],
    ]);
    const asked = { question: 'the depot ledger of the survey', spaces: [SPACE] };
    assert.deepEqual(markersOf((await searched(world, reader, asked, { consent: 'masked' })).result), ['MARK-AGENTPUBLIC', 'MARK-PERSONPUBLIC']);
    // Its write cone is elsewhere: an ingest in the Space it reads is refused before any masking, the next step said.
    const envelope = await world.seal(reader.bearer, { memoryId: newMemoryId(), content: 'The depot ledger, again.' }, {});
    const refused = await world.post({ bearer: reader.bearer, envelope, key: reader.key });
    assert.deepEqual([refused.status, refused.body.code, (refused.body as { detail?: string }).detail], [403, 'not_a_member', READ_CONE_WRITE]);
    // In an end user's name the key reads her rows alone, in its write cone: the Space it only reads is refused by its place, the masker not asked.
    const endUser = await world.endUser(reader.written.appId);
    const hers = await world.seal(reader.bearer, asked, { operation: 'search', idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk, consent: { mode: 'masked' } });
    const calls = world.calls.question;
    const outside = await world.post({ bearer: reader.bearer, envelope: hers, proof: await envelopeProof(reader.key, hers, { origin: ORIGIN, target: SEARCH_TARGET, endUser }), target: SEARCH_TARGET, idempotencyKey: null, endUser });
    assert.deepEqual([outside.status, outside.body.code, (outside.body as { spacePositions?: number[] }).spacePositions, world.calls.question - calls], [403, 'not_a_member', [0], 0]);
    // A Space of its read cone gone: read as none, refused by its place where named, the Space it still reads read alike.
    await world.h.scratch.sql`UPDATE core.clusters SET deleted_at = created_at WHERE project_id = ${PROJECT} AND cluster_id = ${gone}`;
    const named = await world.seal(reader.bearer, { ...asked, spaces: [SPACE, gone] }, { operation: 'search', idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk, consent: { mode: 'masked' } });
    const proof = await envelopeProof(reader.key, named, { origin: ORIGIN, target: SEARCH_TARGET });
    const refusal = await world.post({ bearer: reader.bearer, envelope: named, proof, target: SEARCH_TARGET, idempotencyKey: null });
    assert.deepEqual([refusal.status, refusal.body.code, (refusal.body as { spacePositions?: number[] }).spacePositions], [404, 'space_not_found', [1]]);
    assert.deepEqual(markersOf((await searched(world, reader, asked, { consent: 'masked' })).result), ['MARK-AGENTPUBLIC', 'MARK-PERSONPUBLIC']);
});

// @lesson -- red with a key reading its app's rows as its own in every Space of the read (readRule.ts, ownIn; memoryRead.ts, readsOwnIn):
// another key's private page of the app read in a Space the key only reads, or its published one let out in clear past the cone's level;
// and with the gate admitting that Space for an end user's request (sealedRead.ts): asked there, it is answered past the masker, not refused.
test('@lesson its own app in a Space of its read cone alone: another key of the app writes a private page there, never read; publishes one, read at the cone\'s level, masked under forbidden and in clear on request; a key with the Space in both cones reads both as its own; an end user\'s request is admitted in the key\'s write cone alone and reads her rows alone', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await world.h.scratch.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${ELSEWHERE}, 'Elsewhere')`;
    const appId = await world.newApp();
    const writer = await world.issueKey({ appId, spaceIds: [SPACE], operations: ['ingest'] });
    const across = await world.issueKey({ appId, spaceIds: [ELSEWHERE], readSpaceIds: [SPACE], operations: ['search'] });
    const onRequest = await world.issueKey({ appId, spaceIds: [ELSEWHERE], readSpaceIds: [SPACE], readClearPolicy: 'on_request', operations: ['search'] });
    const both = await world.issueKey({ appId, spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['search'] });
    const endUser = await world.endUser(appId);
    await written(t, world, [
        [writer, 'The depot ledger MARK-APPPRIVATE of the survey.', false], [writer, `The depot ledger MARK-APPPUBLIC of the survey. ${LEASE}`, true],
        [{ ...writer, endUser }, 'The depot ledger MARK-HERPRIVATE of the survey.', false],
    ]);
    const asked = { question: 'the depot ledger of the survey', spaces: [SPACE] };
    assert.deepEqual(markersOf((await searched(world, across, asked, { consent: 'masked' })).result), ['MARK-APPPUBLIC'], 'its read cone alone: the published page');
    assert.deepEqual(markersOf((await searched(world, both, asked, { consent: 'masked' })).result), ['MARK-APPPRIVATE', 'MARK-APPPUBLIC'], 'both cones: both, its own');
    const lease = async (asker: Asker) => {
        const reply = await searched(world, asker, { question: `What did ${PERSON_A} sign at the Kelmarsh depot?`, spaces: [SPACE] });
        const row = reply.result.data.find((found) => found.text.includes('MARK-APPPUBLIC'))!;
        return { values: row.values?.map((v) => v.value ?? v.reason), bytes: [reply.body.reply.length, reply.body.rendered?.head.length, reply.body.rendered?.piece.length] };
    };
    const [held, shown, own] = [await lease(across), await lease(onRequest), await lease(both)];
    assert.deepEqual(held.values, ['not_held', 'not_held'], 'the read cone under its default level');
    assert.deepEqual(shown.values, [PERSON_A, 'USD 1,250.75'], 'on request');
    assert.deepEqual(own.values, shown.values, 'its own, in a Space of both cones');
    assert.deepEqual(held.bytes, shown.bytes, 'the same bytes, held or shown');
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(across.bearer, asked, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk, consent: { mode: 'masked' } });
    const proof = await envelopeProof(across.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET, endUser });
    const calls = world.calls.question;
    const outside = await world.post({ bearer: across.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null, endUser });
    assert.deepEqual([outside.status, outside.body.code, world.calls.question - calls], [403, 'not_a_member', 0], 'an end user\'s request where the key only reads: refused before the masker');
    assert.deepEqual(markersOf((await searched(world, both, asked, { consent: 'masked', endUser })).result), ['MARK-HERPRIVATE'], 'where it writes: her rows alone');
});

// @lesson -- red with the search in clear handing the masker a read cone row's writings (passageSearch.ts, `named` without the clear's
// mark), with its rendering handing the row's writings (clearRendering.ts, renderingOf), and with the masker rendering a card or a name for
// a row handed as none (services/masker/src/edge/render.ts): her values shown to a key never given them.
test('@lesson the clear held at the material: a person\'s published name, amount and card reach a key\'s read cone masked by default, in clear on request, at the same bytes; her writings handed the masker in the second alone; a session reads them in clear', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    await written(t, world, [[session, LEASE, true], [session, RENT, true]]);
    const person = await tagIn(world, 'paid the rent', /\[PERSON_[0-9a-f]{16}\]/u);
    const card = await tagIn(world, 'paid the rent', /\[CARD_\*1111\]/u);
    const forbidden = await world.issueKey({ appId: await world.newApp(), spaceIds: [ELSEWHERE], readSpaceIds: [SPACE], operations: ['search'] });
    const onRequest = await world.issueKey({ appId: await world.newApp(), spaceIds: [ELSEWHERE], readSpaceIds: [SPACE], readClearPolicy: 'on_request', operations: ['search'] });
    const handed: ReplyRenderRequest[] = [];
    world.hooks.onRendered = (request) => { handed.push(request); };
    const asked = { question: `What did ${PERSON_B} pay at the Kelmarsh depot?`, spaces: [SPACE] };
    const held = await searched(world, forbidden, asked);
    const shown = await searched(world, onRequest, asked);
    const ours = await searched(world, session, asked);
    world.hooks.onRendered = undefined;
    const rent = (result: Result) => result.data.find((row) => row.text.includes('paid the rent'))!.values;
    assert.deepEqual(rent(held.result), [{ tag: person, reason: 'not_held' }, { tag: card, reason: 'not_held' }], 'the read cone under its default level');
    assert.deepEqual(rent(shown.result), [{ tag: person, value: PERSON_B }, { tag: card, value: '**** 1111' }], 'on request');
    assert.deepEqual(rent(ours.result), rent(shown.result), 'a session reads them in clear');
    const lengths = (reply: typeof held) => [reply.body.reply.length, reply.body.rendered?.head.length, reply.body.rendered?.piece.length];
    assert.deepEqual(lengths(held), lengths(shown), 'the same bytes, held or shown');
    assert.deepEqual([handed[0]!.rendering.writings, handed[0]!.rendering.rows], [[], held.result.data.map(() => null)],
        'none of her material handed for the read cone under its default level');
    assert.ok(handed[1]!.rendering.writings.length > 0 && handed[1]!.rendering.rows.every((row) => row !== null), 'hers handed on request');
    const lines = await servedLines(world);
    const rows = held.result.data.length;
    assert.deepEqual(lines.slice(0, 2).map((l) => l.after_state), [`rows ${rows} writings 0 results 0`,
        `rows ${rows} writings ${handed[1]!.rendering.writings.length} results 0`]);
    for (const value of [PERSON_B, '4111 1111 1111 1111', '1,250.75']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

/** A plan sealed for the masker and posted on its route, its reply opened and its handles' values put beside them by the client's own package. */
async function planned(world: SealedWorld, asker: Asker, steps: readonly unknown[], consent: 'masked' | 'clear' = 'clear') {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(asker.bearer, { spaces: [SPACE], steps }, { operation: 'private' as never, idempotencyKey: undefined, replyKey: replyKey.publicJwk, consent: { mode: consent } });
    const target = toolTarget('private');
    const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target });
    const answer = await world.post({ bearer: asker.bearer, envelope, proof, target, idempotencyKey: null });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const body = answer.body as { readonly reply: string; readonly rendered?: ReplyRenderAnswer };
    const opened = await openReply(JSON.stringify(body), { replyKey, operationId: 'toolPrivate', proof, rendering: { signingKey: world.signingKey } });
    assert.ok(opened.ok, JSON.stringify(opened));
    const beside = besideTags('toolPrivate', JSON.parse(new TextDecoder().decode(opened.plaintext)), opened.frame);
    assert.ok(beside.ok, JSON.stringify(beside));
    return { body, result: beside.result as { readonly data: { readonly steps: ReadonlyArray<{ readonly result?: string }>; readonly values?: readonly TagValue[] } } };
}

// @lesson -- red with the answer's re-read handing a read cone row's writing, canonical or card (storeReads.ts, readAnswerMaterial's arms),
// its results handed where a write they read is no clear row's (`handed`, `still`), a cited row's slot handed (clearRendering.ts), the
// plan's writes held back left out (readNamedWrites, private.ts) or not followed through a step's handles (planCompute.ts).
test('@lesson a mixed answer and a plan: the person both the key\'s own page and a published one name takes her value from its own; the read cone\'s amount, a sum over it and its slot held, the key\'s own amount shown, at the bytes of the read cone given on request; a plan\'s step over the read cone\'s amount and one built on it held, the step over its own shown', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const levels = { forbidden: 'forbidden', onRequest: 'on_request' } as const;
    const keys = {
        forbidden: await world.issueKey({ appId: await world.newApp(), spaceIds: [SPACE], readSpaceIds: [SPACE], readClearPolicy: levels.forbidden }),
        onRequest: await world.issueKey({ appId: await world.newApp(), spaceIds: [SPACE], readSpaceIds: [SPACE], readClearPolicy: levels.onRequest }),
    };
    await written(t, world, [[keys.forbidden, LEASE, false], [keys.onRequest, LEASE, false], [session, OWED, true]]);
    const person = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const owed = await tagIn(world, 'owed', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const results = { forbidden: '', onRequest: '' };
    const answers: Record<string, Awaited<ReturnType<typeof searched>>> = {};
    for (const which of ['forbidden', 'onRequest'] as const) {
        const own = (await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.documents d ON d.project_id = p.project_id
            AND d.document_id = p.document_id WHERE d.owner_id = ${keys[which].written.appId} AND p.text LIKE '%signed the lease%'`)[0]!.text;
        const lease = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(own)![0];
        results[which] = lease;
        const text = `${person} paid ${lease} and owed ${owed}.`;
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(text, [1, 2])) } : undefined);
        answers[which] = await searched(world, keys[which], { question: `What did ${PERSON_A} pay and owe at the depot?`, spaces: [SPACE], want: 'answer' });
        world.model.script = null;
    }
    const valuesOf = (which: 'forbidden' | 'onRequest') => answers[which]!.result.answer?.values;
    assert.deepEqual(valuesOf('forbidden'), [{ tag: person, value: PERSON_A }, { tag: results.forbidden, value: 'USD 1,250.75' }, { tag: owed, reason: 'not_held' }],
        'her name and the key\'s own amount from its own page, the read cone\'s amount held');
    assert.deepEqual(valuesOf('onRequest'), [{ tag: person, value: PERSON_A }, { tag: results.onRequest, value: 'USD 1,250.75' }, { tag: owed, value: 'USD 9,999.00' }]);
    const lengths = (reply: Awaited<ReturnType<typeof searched>>) => [reply.body.reply.length, reply.body.rendered?.head.length, reply.body.rendered?.piece.length];
    assert.deepEqual(lengths(answers.forbidden!), lengths(answers.onRequest!), 'the same bytes, held or shown');
    // A plan: a filter over each amount, and the maximum of the read cone's: the steps over the read cone's value held, the key's own shown.
    for (const which of ['forbidden', 'onRequest'] as const) {
        const steps = [
            { op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: results[which] }], cmp: 'gt', threshold: '1' },
            { op: 'filter', rows: [{ id: 'owed', label: 'the debt', value: owed }], cmp: 'gt', threshold: '1' },
            { op: 'max', rows: { step: 2 } },
        ];
        const plan = await planned(world, keys[which], steps);
        const reasons = plan.result.data.values?.map((v) => v.reason ?? 'shown');
        assert.deepEqual(reasons, which === 'forbidden' ? ['shown', 'not_held', 'not_held'] : ['shown', 'shown', 'shown'], which);
    }
    for (const value of [PERSON_A, '1,250.75', '9,999.00']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with any arm of the answer's re-read taking a read cone row its level holds (storeReads.ts, readAnswerMaterial): a
// passage's writing, its document's brief's, a record's, a write its tags name, a card a passage or a record of it holds, a result counted
// handed over its write; with a plan's write left out of what it holds back, or counted, or a result over it counted released
// (readNamedWrites); and with a masked plan's witnesses marked for the clear, which nothing reads.
test('@lesson what an answer and a plan hand the masker, arm by arm: under its default level a read cone\'s rows hand it no writing -- a passage\'s, a brief\'s, a record\'s, a write\'s --, no card and no result, the audit line counting none; a plan\'s write held back, its line counting no writing and no result; on request each', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await world.h.scratch.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${ELSEWHERE}, 'Elsewhere')`;
    const session = await world.signIn();
    for (const page of [RENT, OWED]) assert.equal((await world.ingest(session, page, { publishToSpace: true })).status, 202);
    // The rent's section recorded with its card, as an extraction writes a record of that passage.
    const stage = (sent: Attempt): Outcome | undefined => (sent.caller.startsWith(RECORDS_CALLER) && sent.prompt.includes(CARD)
        ? { text: JSON.stringify({ records: [{ ...STAGE_RECORD, statement: `The rent was paid with the card ${CARD}.`, passage: 1 }], passages: [] }) }
        : worldStageAnswer(sent));
    const worker = await world.worker(t, { models: { transport: providerDouble(stage), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.ended(6);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const person = await tagIn(world, 'paid the rent', /\[PERSON_[0-9a-f]{16}\]/u);
    const owed = await tagIn(world, 'owed', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const [record] = await world.h.scratch.sql<Array<{ cluster_id: string; memory_id: string; tier3_ns: string }>>`
        SELECT cluster_id, memory_id, tier3_ns FROM core.memories WHERE content LIKE ${`%${CARD}%`}`;
    const pages = await world.h.scratch.sql<Array<{ text: string; brief: string }>>`
        SELECT p.tier3_ns AS text, d.brief_ns AS brief FROM core.passages p JOIN core.documents d ON d.project_id = p.project_id AND d.document_id = p.document_id`;
    const theirs = [...pages.flatMap((page) => [page.text, page.brief]), record!.tier3_ns].sort();
    const keys = {
        forbidden: await world.issueKey({ appId: await world.newApp(), spaceIds: [ELSEWHERE], readSpaceIds: [SPACE] }),
        onRequest: await world.issueKey({ appId: await world.newApp(), spaceIds: [ELSEWHERE], readSpaceIds: [SPACE], readClearPolicy: 'on_request' }),
    };
    const handed: ReplyRenderRequest[] = [];
    world.hooks.onRendered = (request) => { handed.push(request); };
    const answers: Record<string, Awaited<ReturnType<typeof searched>>> = {};
    for (const which of ['forbidden', 'onRequest'] as const) {
        // The agent reads the records, filters the debt, and answers on both pages and the rent's record, naming no one in its question.
        let step = 0;
        world.model.script = (attempt) => {
            if (attempt.purpose !== 'reason') return undefined;
            step += 1;
            const seen = handlesIn(attempt.prompt);
            if (step === 1) return { text: JSON.stringify(callWritten('records', { type: 'event' })) };
            if (seen.length === 0) return { text: JSON.stringify(callWritten('private', { op: 'filter', rows: [{ id: 'owed', label: 'the debt', value: owed }], cmp: 'gt', threshold: '1' })) };
            return { text: JSON.stringify(answerWritten(`${person} paid with ${CARD}; ${owed} owed, ${seen[0]}.`, [1, 2, { space: record!.cluster_id, record: record!.memory_id }])) };
        };
        answers[which] = await searched(world, keys[which], { question: 'What was paid and owed at the depot?', spaces: [SPACE], want: 'reason' });
        world.model.script = null;
    }
    const material = (request: ReplyRenderRequest) => ({
        writings: request.rendering.writings.map((w) => w.namespace).sort(), cards: request.rendering.answer?.cards, results: request.rendering.answer?.results.length,
    });
    assert.deepEqual(material(handed[0]!), { writings: [], cards: [], results: 0 }, 'none of theirs under the default level');
    assert.deepEqual(material(handed[1]!), { writings: theirs, cards: [CARD], results: 1 }, 'each arm of theirs on request');
    const shown = (which: 'forbidden' | 'onRequest') => answers[which]!.result.answer?.values?.map((v) => v.value ?? v.reason);
    assert.deepEqual(shown('forbidden'), ['not_held', 'not_held', 'not_held', 'not_held']);
    assert.deepEqual(shown('onRequest'), [PERSON_B, '**** 1111', 'USD 9,999.00', '9999 USD (1 of 1 rows)']);
    // A plan over the debt: its write computed over under both levels, held back from the clear under the default one with the result over it,
    // both counted under the other.
    const plans: PlanComputeRequest[] = [];
    world.hooks.onPlan = (request) => { plans.push(request); };
    for (const which of ['forbidden', 'onRequest'] as const) {
        await planned(world, keys[which], [{ op: 'filter', rows: [{ id: 'owed', label: 'the debt', value: owed }], cmp: 'gt', threshold: '1' }]);
    }
    const debt = /\[AMOUNT_([0-9a-f]{16})_1\]/u.exec(owed)![1]!;
    assert.deepEqual(plans.map((p) => [p.writes.map((w) => w.namespace), p.rendering?.heldBack]), [[[debt], [debt]], [[debt], []]]);
    assert.deepEqual((await servedLines(world)).map((l) => l.after_state), ['rows 2 writings 0 results 0', 'rows 2 writings 5 results 1',
        'rows 0 writings 0 results 0', 'rows 0 writings 1 results 1']);
    // The same plan masked: its writes read by the rule alone, its witnesses never marked for a clear it does not build.
    const witnessed = () => world.h.log.statements().filter((text) => text.includes('"witness"'));
    for (const consent of ['masked', 'clear'] as const) {
        world.h.log.clear();
        await planned(world, keys.forbidden, [{ op: 'filter', rows: [{ id: 'owed', label: 'the debt', value: owed }], cmp: 'gt', threshold: '1' }], consent);
        assert.deepEqual(witnessed().map((text) => text.includes('"clear"')), [consent === 'clear'], `${consent}: ${witnessed().length} statements of its writes`);
    }
});

// @lesson -- red with a read through the read cone that skips the key's holding (repositories/apiKeys.ts, keyHolds and appLive): a key of an
// app removed reads what others published, its own rows gone with it or not.
test('@lesson an app removed: its keys, revoked in the removal\'s statement or committed while it waited, read nothing through either cone, each 401 before any masking; another app\'s key with the same cones reads on', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    await written(t, world, [[session, 'The depot ledger MARK-PERSONPUBLIC of the survey.', true]]);
    const appId = await world.newApp();
    const key = await world.issueKey({ appId, spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['search'] });
    const control = await world.issueKey({ appId: await world.newApp(), spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['search'] });
    const asked = { question: 'the depot ledger of the survey', spaces: [SPACE] };
    assert.deepEqual(markersOf((await searched(world, key, asked, { consent: 'masked' })).result), ['MARK-PERSONPUBLIC'], 'before: its read cone reads');
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    const removed = await world.h.request('DELETE', `/v1/projects/${PROJECT}/apps/${appId}`, { headers: { authorization: `Bearer ${bearer}` } });
    assert.equal(removed.status, 204, JSON.stringify(removed.body));
    // A key of the app written after the removal's snapshot, its row never revoked: it holds nowhere all the same.
    const late = await world.issueKey({ appId, spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['search'] });
    for (const [what, asker] of [['revoked by the removal', key], ['committed after it', late]] as const) {
        const replyKey = await generateReplyKey();
        const envelope = await world.seal(asker.bearer, asked, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk, consent: { mode: 'masked' } });
        const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
        const calls = world.calls.question;
        const answer = await world.post({ bearer: asker.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
        assert.deepEqual([answer.status, answer.body.code, world.calls.question - calls], [401, 'unauthorized', 0], what);
    }
    assert.deepEqual(markersOf((await searched(world, control, asked, { consent: 'masked' })).result), ['MARK-PERSONPUBLIC'], 'the control');
});
