// The rendering of the clear on the sealed path, condition by condition, on the real servers and tables: a search asked in clear by a
// session or a key answered with its rows masked as stored, encrypted by the core for the reply key (gbcrep/1), and beside them the masker's
// rendering sealed for the same key (gbreply/1), which the client opens and puts beside the tags -- each row by its own writing, a card by
// its last four digits, a family switched off or held back by the levels read again a tag beside its reason --; one audit line a request
// released, naming its recipient; one call to the masker more and no statement more; and in two worlds with the same tags and other
// values -- a long value and a short one, one past its cap, one held back -- the same lengths back to the core, the writings it hands the
// masker as it stores them. Every name and number here is invented. Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { rendered as besideTags } from '../../packages/client/src/rendering.ts';
import { COMPUTE_MOST_VALUES, narrowedPolicy, type ExitPolicy, type ReplyRenderAnswer, type ReplyRenderRequest } from '../../packages/masker-wire/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { openFamilyDictionary, sealFamilyDictionary, systemRandom } from '../../services/masker/src/codec/gbc1.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SEARCH_TARGET, SPACE, SUBJECT, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';
import { FEE_WRITTEN, berthFeePage, berthModels, berthPage, feesBeside } from './testing/worker.ts';
import { answerWritten, callWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';

const WAITS = { timeout: 120_000 };
const PERSON_A = 'Zorabel Nuvvik';
const PERSON_B = 'Zora Nuvvik';
const LEASE = `${PERSON_A} signed the lease of the Kelmarsh depot for USD 1,250.75.`;
const RENT = `${PERSON_B} paid the rent of the Kelmarsh depot with the card 4111 1111 1111 1111.`;
/** A page of a table, whose lines a plan reads by their column. */
const REGISTER = ['The register of lots of the year.', 'Lot | Buyer | Value', 'Lot 1 | Quarry Hall | $100.00', 'Lot 2 | Quarry Hall | $900.00'].join('\n');
const ner = () => nerDouble({ names: [PERSON_A, PERSON_B].map((surface) => ({ surface, category: 'person' as const })) });

type Asker = { readonly bearer: string; readonly key: KeyHeld };
type TagValue = { readonly tag: string; readonly value?: string; readonly reason?: string };
type Row = {
    readonly text: string; readonly documentId: string; readonly values?: readonly TagValue[]; readonly briefValues?: readonly TagValue[];
    readonly displaced?: { readonly by: string; readonly now: string } | null; readonly nowValues?: readonly TagValue[];
};
type Result = { readonly data: readonly Row[]; readonly presentation: { readonly effective: string; readonly degradedReason?: string; readonly families: Record<string, unknown> } };

/** A search sealed for the masker, its reply opened and its values put beside its tags by the client's own package; the body as it came. */
async function asked(world: SealedWorld, asker: Asker, question: string, consent: 'masked' | 'clear' = 'clear') {
    const { body, plaintext, result, outcome } = await world.searched(asker, { question, spaces: [SPACE] }, consent);
    return { body, plaintext, result: result as Result, outcome };
}

/** A world with the two pages ingested and committed, and any page more: three stages a page. */
async function withThePages(t: TestContext, more: readonly string[] = []) {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const pages = [LEASE, RENT, ...more];
    for (const page of pages) assert.equal((await world.ingest(session, page)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3 * pages.length);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    return { world, session };
}

/** The tag a stored passage gives the first match of `pattern`, the passage of the page holding `words`. */
async function tagIn(world: SealedWorld, words: string, pattern: RegExp): Promise<string> {
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE text LIKE ${`%${words}%`}`;
    const found = pattern.exec(passage?.text ?? '');
    assert.ok(found !== null, `a tag in the page of "${words}": ${passage?.text}`);
    return found[0];
}

/** The audit lines of requests released in clear, oldest first: the actor, where the clear went, the counts known before a value opened. */
const servedLines = async (world: SealedWorld) => [...await world.h.scratch.sql<Array<{ actor_kind: string; actor_id: string; target_doc_path: string; after_state: string }>>`
    SELECT actor_kind, actor_id, target_doc_path, after_state FROM core.audit_logs WHERE action = 'served_in_clear' ORDER BY occurred_at, id`];

/** The session's id a bearer names, as an audit line names the session that asked. */
const sessionOf = async (world: SealedWorld, bearer: string) => (await world.h.scratch.sql<Array<{ session_id: string }>>`
    SELECT session_id::pg_catalog.text FROM core.authentication_sessions WHERE token_hash = ${createHash('sha256').update(bearer).digest('hex')}`)[0]!.session_id;

const rowWith = (result: Result, words: string): Row => {
    const row = result.data.find((r) => r.text.includes(words));
    assert.ok(row !== undefined, `a row of "${words}"`);
    return row;
};

// @lesson -- red with the sealed search's rows left masked where a family is let out (services/masker/src/calls/exit.ts, the sealed path's
// renders), a row rendered by another writing than its own (services/masker/src/edge/render.ts, valuesOf), or the rendering not relayed.
test('@lesson who asks reads: rows asked in clear by a session, each masked as stored and beside it its values -- each by its own writing, an amount as its page wrote it, a card by its last four digits --, sealed for the reply key; one call to the masker more, no statement more; one audit line naming the session; neither value anywhere in the core', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const a = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const b = await tagIn(world, 'paid the rent', /\[PERSON_[0-9a-f]{16}\]/u);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const card = await tagIn(world, 'paid the rent', /\[CARD_\*1111\]/u);
    const question = `What did ${PERSON_A} do at the Kelmarsh depot?`;
    await asked(world, session, question, 'masked');
    world.h.log.clear();
    const before = { ...world.calls };
    const masked = await asked(world, session, question, 'masked');
    const statementsMasked = world.h.log.statements().filter((s) => !s.includes('pg_catalog.pg_type')).length;
    world.h.log.clear();
    const sent: ReplyRenderRequest[] = [];
    const relayed: ReplyRenderAnswer[] = [];
    world.hooks.onRendered = (request, answer) => { sent.push(request); relayed.push(answer); };
    const clear = await asked(world, session, question);
    const statementsClear = world.h.log.statements().filter((s) => !s.includes('pg_catalog.pg_type')).length;
    assert.deepEqual(rowWith(clear.result, 'signed the lease').values, [{ tag: a, value: PERSON_A }, { tag: amount, value: 'USD 1,250.75' }]);
    assert.deepEqual(rowWith(clear.result, 'paid the rent').values, [{ tag: b, value: PERSON_B }, { tag: card, value: '**** 1111' }]);
    assert.equal(clear.result.presentation.effective, 'app_encrypted.v1');
    assert.ok(!clear.body.includes(PERSON_A) && !JSON.stringify(sent).includes(PERSON_A) && !JSON.stringify(relayed).includes(PERSON_A), 'the core relays what it cannot read');
    assert.deepEqual([world.calls.question - before.question, world.calls.render - before.render], [2, 1], 'the masked one and the clear one, one rendering');
    assert.equal(statementsClear, statementsMasked, 'no statement more: the search\'s one reads what its rendering reads');
    assert.deepEqual(masked.outcome.maskerCalls, undefined);
    assert.equal(clear.outcome.maskerCalls, 2);
    const lines = await servedLines(world);
    assert.deepEqual(lines.map((l) => [l.actor_kind, l.actor_id, l.target_doc_path]), [['subject', SUBJECT, `session:${await sessionOf(world, session.bearer)}:rows`]], 'one line, the clear request\'s, none for the masked');
    assert.match(lines[0]!.after_state, /^rows 2 writings [0-9]+ results 0$/);
    assert.equal(clear.outcome.released, (await world.h.scratch.sql<Array<{ id: string }>>`SELECT id::pg_catalog.text FROM core.audit_logs WHERE action = 'served_in_clear'`)[0]!.id);
    for (const value of [PERSON_A, PERSON_B, '1,250.75', '4111 1111']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with the words of what displaces a row left masked where its row is rendered in clear (services/core/src/http/
// clearRendering.ts, renderingOf; services/masker/src/edge/render.ts, renderRows): the reader reads the amount that holds now as a tag.
test('@lesson a row displaced by the memory that replaces it, asked in clear: beside the words of what displaces it their values by that memory\'s own writing, sealed for the reply key and put beside them by the client; no statement more than masked', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const worker = await world.worker(t);
    const replaced = await world.ingest(session, LEASE);
    await worker.ended(3);
    const document = (replaced.body as { readonly documentId: string }).documentId;
    // Wrong, so that it displaces its row whatever the day the harness's clock reads: a change displaces from the day it was said. Its words
    // hold none of the question's, so that the displaced row is the one served and the displacing passage's writing is read for its words alone.
    const replacing = await world.ingest(session, 'The rent book says USD 1,400.00.', { replaces: { document, because: 'wrong' } });
    assert.deepEqual([replacing.status, replacing.body.replacement], [202, 'bound'], JSON.stringify(replacing.body));
    await worker.ended(6);
    const by = (replacing.body as { readonly documentId: string }).documentId;
    const [now] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE document_id = ${by}`;
    const amount = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(now!.text)![0];
    const question = `What did ${PERSON_A} sign at the Kelmarsh depot?`;
    const first = async (consent: 'masked' | 'clear') => (await world.searched(session, { question, spaces: [SPACE], limit: 1 }, consent)) as unknown as {
        readonly result: Result; readonly body: string };
    await first('masked');
    world.h.log.clear();
    await first('masked');
    const statementsMasked = world.h.log.statements().filter((s) => !s.includes('pg_catalog.pg_type')).length;
    world.h.log.clear();
    const clear = await first('clear');
    const statementsClear = world.h.log.statements().filter((s) => !s.includes('pg_catalog.pg_type')).length;
    assert.deepEqual(clear.result.data.map((r) => r.documentId), [document], 'the control: the displaced row the one served');
    const row = clear.result.data[0];
    assert.deepEqual([row?.displaced?.by, row?.displaced?.now], [by, now!.text], 'the row displaced, the words of what displaces it masked as stored');
    assert.deepEqual(row?.nowValues, [{ tag: amount, value: 'USD 1,400.00' }], 'beside them their values, by that memory\'s writing');
    assert.equal(statementsClear, statementsMasked, 'no statement more');
    assert.ok(!clear.body.includes('1,400.00'), 'the core relays what it cannot read');
});

type Rested = Result & { readonly answer: { readonly restsOn: readonly unknown[] } };
type Folded = Row & { readonly alsoSaid?: ReadonlyArray<{ readonly documentId: string }> };
type Contested = Row & { readonly undecided?: ReadonlyArray<{ readonly by: string; readonly value: string }> };

/** Another member of the Space, who reads the writer's published pages: a direct answer in clear resting on the first row shown. */
async function anotherAnswering(world: SealedWorld, question: string, limit = 1) {
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const reader = await world.signIn('another');
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten('So the depot\'s books say.', [1])) } : undefined);
    return async () => (await world.searched(reader, { question, spaces: [SPACE], want: 'answer', limit }, 'clear')).result as Rested;
}

/** Its document no longer published to the Space while the model runs: read by its writer alone from the answer's second read on. */
const unpublishedDuring = (world: SealedWorld, documentId: string) => {
    world.model.during = async () => {
        world.model.during = null;
        await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE document_id = ${documentId}`;
    };
};

// @lesson -- red with the row handed on, whole or standing, where its second read reads its displacing passage no longer (services/core/src/
// http/clearRendering.ts, stillRead), and with the answer resting on it all the same (services/core/src/answer/serve.ts, stillReads).
test('@lesson what displaces a row, no longer published while the model runs, is handed on not at all, nor the row it displaced: nothing of either in the reply, and the answer no longer resting on the row; the control, all of it', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const writer = await world.signIn();
    const worker = await world.worker(t);
    const replaced = await world.ingest(writer, LEASE, { publishToSpace: true });
    await worker.ended(3);
    const document = (replaced.body as { readonly documentId: string }).documentId;
    const replacing = await world.ingest(writer, 'The rent book says USD 1,400.00.', { replaces: { document, because: 'wrong' }, publishToSpace: true });
    await worker.ended(6);
    const by = (replacing.body as { readonly documentId: string }).documentId;
    const ask = await anotherAnswering(world, `What did ${PERSON_A} sign at the Kelmarsh depot?`);
    const control = await ask();
    assert.deepEqual([control.data[0]?.documentId, control.data[0]?.displaced?.by, control.answer.restsOn.length], [document, by, 1], 'the control');
    unpublishedDuring(world, by);
    const after = await ask();
    assert.deepEqual([after.data.some((row) => row.documentId === document), after.answer.restsOn.length], [false, 0], 'the row goes, and the answer rests on it no more');
    assert.ok(!JSON.stringify(after).includes(by), 'nothing of what displaced it');
});

// @lesson -- red with the copies a row folded left out of the answer's second read (services/core/src/answer/tools.ts, shownPassages and
// supportOfFound), handed on where it reads them no longer (clearRendering.ts, stillRead), or the answer resting on the row all the same.
test('@lesson a copy of a row\'s words its writer wrote, no longer published while the model runs, is handed on not at all: the row without its day, and the answer no longer resting on the row; the control, the row with both days', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const writer = await world.signIn();
    const worker = await world.worker(t);
    const words = 'The Kelmarsh depot opens at seven.';
    const first = await world.ingest(writer, words, { publishToSpace: true });
    await worker.ended(3);
    const again = await world.ingest(writer, words, { publishToSpace: true });
    await worker.ended(6);
    const ids = [first, again].map((w) => (w.body as { readonly documentId: string }).documentId);
    const ask = await anotherAnswering(world, 'When does the Kelmarsh depot open?');
    const control = await ask();
    const row = control.data[0] as Folded | undefined;
    const copy = row?.alsoSaid?.[0]?.documentId;
    assert.deepEqual([[row?.documentId, copy].sort(), control.answer.restsOn.length], [[...ids].sort(), 1], 'the control: one row, the copy folded into it');
    unpublishedDuring(world, copy!);
    const after = await ask();
    const left = after.data[0] as Folded | undefined;
    assert.deepEqual([left?.documentId, left?.alsoSaid ?? [], after.answer.restsOn.length], [row?.documentId, [], 0], 'the row alone');
    assert.ok(!JSON.stringify(after).includes(copy!), 'nothing of the copy');
});

// @lesson -- red with the documents of what stands beside a row left out of what its showing rests on (services/core/src/answer/tools.ts,
// showFound) or of the second read (serve.ts, documentsAgain), handed on where it reads them no longer (clearRendering.ts, stillRead), or
// left out of the model's rows (serve.ts, the prompt's rows).
test('@lesson another writer\'s value beside a row, its document no longer published while the model runs, is handed on not at all: the row without it, and the answer no longer resting on the row; the control, the row with it, shown to the model under the row', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const writer = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    assert.equal((await world.ingest(writer, berthPage('west', '2026-03-02'), { publishToSpace: true, speaker: 'person', source: 'said' })).status, 202);
    assert.equal((await world.ingest(key, berthPage('east', '2026-03-05'), { publishToSpace: true, source: 'said' })).status, 202);
    await worker.settled();
    const ask = await anotherAnswering(world, 'Which hut is the office of berth one?', 2);
    const control = await ask();
    const row = control.data[0] as Contested | undefined;
    const rival = row?.undecided?.[0]?.by;
    assert.deepEqual([(control.data as Contested[]).map((r) => r.undecided?.length), control.answer.restsOn.length], [[1, 1], 1],
        'the control: each row with its rival, the one the answer does not rest on too; the answer resting on the first');
    assert.ok(world.model.attempts.some((a) => a.prompt.includes('beside it in front, undecided: office "')), 'the model shown the rival under the row');
    unpublishedDuring(world, rival!);
    const after = await ask();
    const left = after.data[0] as Contested | undefined;
    assert.deepEqual([left?.documentId, left?.undecided ?? [], after.answer.restsOn.length], [row?.documentId, [], 0], 'the row alone');
    assert.ok(!JSON.stringify(after).includes(rival!), 'nothing of its rival');
});

type Uncompared = Row & { readonly not_compared?: ReadonlyArray<{ readonly by: string; readonly value: string }>; readonly besideValues?: readonly TagValue[] };

/**
 * A world whose two writers, its member and an app, each wrote the fee of berth one, published to the Space: the member an amount her page
 * writes, whose tag her record copies; the app the harbour's rate, whose fee its record writes in its own words (FEE_WRITTEN).
 */
async function feeWorld(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    const writer = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    assert.equal((await world.ingest(writer, berthFeePage('USD 120.00', '2026-03-02'), { publishToSpace: true, speaker: 'person', source: 'said' })).status, 202);
    assert.equal((await world.ingest(key, berthFeePage(null, '2026-03-05'), { publishToSpace: true, source: 'said' })).status, 202);
    await worker.settled();
    return { world, writer };
}

// @lesson -- red with what stands beside a row rendered by no write of its own record (services/core/src/repositories/storeReads.ts,
// displacementsOf's `writing` and `pageWriting`; passageSearch.ts, the statement in clear's `named`; clearRendering.ts, renderingOf's
// `beside`; services/masker/src/edge/render.ts, besideRendered; packages/client/src/rendering.ts, the beside places): a fee shown as a tag.
test('@lesson another writer\'s fee beside a row, asked in clear: beside it its value by its record\'s writes -- an amount its page writes, its record\'s own masked by its own write --, sealed for the reply key and put beside it by the client; masked, none; no statement more', WAITS, async (t) => {
    const { world, writer } = await feeWorld(t);
    const question = 'What is the fee of berth one?';
    const asked = async (consent: 'masked' | 'clear') => (await world.searched(writer, { question, spaces: [SPACE] }, consent)) as unknown as {
        readonly result: { readonly data: readonly Uncompared[] }; readonly body: string };
    await asked('masked');
    world.h.log.clear();
    const masked = await asked('masked');
    const statementsMasked = world.h.log.statements().filter((s) => !s.includes('pg_catalog.pg_type')).length;
    world.h.log.clear();
    const clear = await asked('clear');
    const statementsClear = world.h.log.statements().filter((s) => !s.includes('pg_catalog.pg_type')).length;
    const tags = feesBeside(masked.result.data);
    // Beside the amount's row the rate's fee, its record's own write's; beside the rate's row the amount, its page's.
    const [rateFee, amountFee] = [tags.amount?.beside[0], tags.rate?.beside[0]];
    assert.deepEqual([tags.amount?.values, tags.rate?.values, rateFee?.startsWith('[AMOUNT_'), amountFee?.startsWith('[AMOUNT_')], [undefined, undefined, true, true],
        'the control, masked: each row its rival\'s fee as stored, no value beside it');
    assert.deepEqual(feesBeside(clear.result.data), { amount: { beside: [rateFee], values: [{ tag: rateFee, value: FEE_WRITTEN }] },
        rate: { beside: [amountFee], values: [{ tag: amountFee, value: 'USD 120.00' }] } }, 'in clear, each by its record\'s writes');
    assert.equal(statementsClear, statementsMasked, 'no statement more');
    assert.ok(!clear.body.includes('120.00') && !clear.body.includes('145.00'), 'the core relays what it cannot read');
});

// @lesson -- red with an answer in clear reading the records of what stands beside its rows no more after its model (services/core/src/answer/
// serve.ts, besideRecords in the second read's names; storeReads.ts, readAnswerMaterial's `besideRead`; clearRendering.ts, answerRenderingOf's
// `beside`): its rows' rivals' fees reached the reader as their tags.
test('@lesson an answer in clear hands on beside its rows another writer\'s fee by its record\'s writes, read again after its model -- an amount its page writes, its record\'s own masked by its own write --, as the rows alone are', WAITS, async (t) => {
    const { world, writer } = await feeWorld(t);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten('So the books of the berth say.', [1])) } : undefined);
    const question = 'What is the fee of berth one?';
    const rows = (await world.searched(writer, { question, spaces: [SPACE] }, 'masked')).result as unknown as { readonly data: readonly Uncompared[] };
    const tags = feesBeside(rows.data);
    const [rateFee, amountFee] = [tags.amount?.beside[0], tags.rate?.beside[0]];
    const answered = (await world.searched(writer, { question, spaces: [SPACE], want: 'answer' }, 'clear')).result as unknown as {
        readonly data: readonly Uncompared[]; readonly answer: { readonly restsOn: readonly unknown[] } };
    assert.equal(answered.answer.restsOn.length, 1, 'the control: an answer resting on its first row');
    assert.deepEqual(feesBeside(answered.data), { amount: { beside: [rateFee], values: [{ tag: rateFee, value: FEE_WRITTEN }] },
        rate: { beside: [amountFee], values: [{ tag: amountFee, value: 'USD 120.00' }] } }, 'beside each row its rival\'s fee, by its record\'s writes read again');
    // One row shown, the rate's, asked in its page's own words so that both channels rank it first: beside it the amount, by the page its
    // record rests on, which no row shown writes.
    const alone = (await world.searched(writer, { question: berthFeePage(null, '2026-03-05'), spaces: [SPACE], want: 'answer', limit: 1 }, 'clear')).result as unknown as {
        readonly data: readonly Uncompared[] };
    assert.deepEqual(feesBeside(alone.data), { rate: { beside: [amountFee], values: [{ tag: amountFee, value: 'USD 120.00' }] } }, 'one row, its rival\'s fee by its page');
});

// @lesson -- red with a value beside a row rendered where the clear does not take its record (clearRendering.ts, renderingOf's and
// answerRenderingOf's `beside` by its mark; storeReads.ts, displacementsOf's `clear`; passageSearch.ts, `named` by it; turnRoute.ts, the replay's
// rows by the read after it): another writer's fee shown to a key its cone keeps it from, or its writes read and counted for none.
test('@lesson a key reads in clear its own row and, beside it, another writer\'s fee its cone keeps masked, held, a tag, in its rows, its answer and its turn asked again, the writings read and counted the clear\'s alone; a key whose cone reads on request, the fee in clear', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const elsewhere = spaceIdOf('elsewhere');
    await world.h.scratch.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${elsewhere}, 'Elsewhere')`;
    const person = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    const appId = await world.newApp();
    const writer = await world.issueKey({ appId, spaceIds: [SPACE], operations: ['ingest'] });
    // Its app's own rows in clear, the Space in both its cones; another writer's at its read cone's level, forbidden.
    const both = await world.issueKey({ appId, spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['search', 'chat'] });
    const onRequest = await world.issueKey({ appId, spaceIds: [elsewhere], readSpaceIds: [SPACE], readClearPolicy: 'on_request', operations: ['search'] });
    assert.equal((await world.ingest(person, berthFeePage('USD 120.00', '2026-03-02'), { publishToSpace: true, speaker: 'person', source: 'said' })).status, 202);
    assert.equal((await world.ingest(writer, berthFeePage(null, '2026-03-05'), { publishToSpace: true, source: 'said' })).status, 202);
    await worker.settled();
    const question = 'What is the fee of berth one?';
    const asked = async (asker: Asker, want?: 'answer') => feesBeside(((await world.searched(asker, { question, spaces: [SPACE], ...(want === undefined ? {} : { want }) }, 'clear'))
        .result as unknown as { readonly data: readonly Uncompared[] }).data);
    const masked = feesBeside(((await world.searched(both, { question, spaces: [SPACE] }, 'masked')).result as unknown as { readonly data: readonly Uncompared[] }).data);
    const [rateFee, amountFee] = [masked.amount?.beside[0], masked.rate?.beside[0]];
    // Its own row the rate's, beside it the other writer's amount, held; the other writer's row held whole, the rate beside it too.
    const held = { amount: { beside: [rateFee], values: [{ tag: rateFee, reason: 'not_held' }] }, rate: { beside: [amountFee], values: [{ tag: amountFee, reason: 'not_held' }] } };
    const handed: ReplyRenderRequest[] = [];
    world.hooks.onRendered = (request) => { handed.push(request); };
    assert.deepEqual(await asked(both), held, 'its rows');
    assert.equal((await servedLines(world)).at(-1)!.after_state, `rows 2 writings ${handed[0]!.rendering.writings.length} results 0`, 'the writings read, those handed');
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten('So the books of the berth say.', [1])) } : undefined);
    assert.deepEqual(await asked(both, 'answer'), held, 'its answer\'s rows');
    const conversationId = await world.conversation(both);
    const turn = { text: question };
    const first = await world.chatted(both, conversationId, turn, { want: 'rows', consent: 'clear' });
    assert.deepEqual(feesBeside((first.rendered as { readonly data: readonly Uncompared[] }).data), held, 'its turn');
    world.h.clock.advance(61_000);
    const again = await world.chatted(both, conversationId, turn, { want: 'rows', consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.deepEqual(feesBeside((again.rendered as { readonly data: readonly Uncompared[] }).data), held, 'its turn asked again');
    world.hooks.onRendered = undefined;
    // No rendering of its asks names a write of the fee its cone keeps masked, nor hands that writer's page: its rows, its answer, its turn twice.
    const pageOf = (tag: string) => /^\[AMOUNT_([0-9a-f]{16})_/u.exec(tag)![1]!;
    assert.deepEqual(handed.map((r) => [r.rendering.rows.flatMap((row) => row?.beside ?? []).every((b) => b === null),
        r.rendering.writings.some((w) => w.namespace === pageOf(amountFee!))]), handed.map(() => [true, false]), 'no writing of the fee its cone keeps masked named or handed');
    assert.equal(handed.length, 4, 'its rows, its answer, its turn twice');
    assert.deepEqual(await asked(onRequest), { amount: { beside: [rateFee], values: [{ tag: rateFee, value: FEE_WRITTEN }] },
        rate: { beside: [amountFee], values: [{ tag: amountFee, value: 'USD 120.00' }] } }, 'the control: its cone read on request, each fee in clear');
});

// @lesson -- red with the passages a row an agent's own search showed rested on left out of the answer's second read (services/core/src/
// answer/serve.ts, readAgain): its answer resting on a displaced row no first search showed then rests on nothing, though nothing moved.
test('@lesson an agent\'s answer resting on a displaced row its own search found rests on it while what displaces it is read, and no longer once that is unpublished before its answer\'s step', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const writer = await world.signIn();
    const worker = await world.worker(t);
    const replaced = await world.ingest(writer, LEASE, { publishToSpace: true });
    await worker.ended(3);
    const document = (replaced.body as { readonly documentId: string }).documentId;
    const replacing = await world.ingest(writer, 'The rent book says USD 1,400.00.', { replaces: { document, because: 'wrong' }, publishToSpace: true });
    assert.equal((await world.ingest(writer, 'The gate of the yard is painted blue.', { publishToSpace: true })).status, 202);
    await worker.ended(9);
    const by = (replacing.body as { readonly documentId: string }).documentId;
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const reader = await world.signIn('another');
    const ask = async (unpublish: boolean) => {
        const steps = [callWritten('search', { query: `the lease ${PERSON_A} signed` }), answerWritten('So the depot\'s books say.', [{ document, passage: 1 }])];
        let step = 0;
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten('The rows do not say.', [], 'unknown')) }
            : { text: JSON.stringify(steps[Math.min(step++, steps.length - 1)]) });
        let calls = 0;
        world.model.during = !unpublish ? null : async () => {
            calls += 1;
            if (calls < 3) return;
            world.model.during = null;
            await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE document_id = ${by}`;
        };
        return (await world.searched(reader, { question: 'What colour is the gate painted?', spaces: [SPACE], want: 'reason', limit: 1 }, 'clear')).result as Rested;
    };
    const control = await ask(false);
    assert.ok(control.data.every((row) => row.documentId !== document), 'the control: no first search shows the displaced row');
    assert.deepEqual(control.answer.restsOn, [{ documentId: document, ordinal: 1 }], 'the control: the answer rests on the row its search found');
    const after = await ask(true);
    assert.deepEqual(after.answer.restsOn, [], 'what displaced it no longer read: the answer rests on it no longer');
});

// @lesson -- red with a row handed on displaced by an earlier link of its chain, or standing, once the second read no longer reads its
// last link (services/core/src/http/clearRendering.ts, stillRead's every link; services/core/src/answer/tools.ts, shownPassages,
// foundVersions and foundRecords): a closing shown that rests on a source gone.
test('@lesson rows displaced through a chain whose last link is no longer published while the model runs are handed on not at all, nothing of that link in the reply; the control, the first two displaced by the last, its words rendered by its writing', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const writer = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    for (const [office, since] of [['west', '2026-03-02'], ['east', '2026-03-05'], ['north', '2026-03-09']] as const) {
        assert.equal((await world.ingest(writer, berthPage(office, since), { publishToSpace: true, speaker: 'person', source: 'said' })).status, 202);
    }
    await worker.settled();
    const [west, east, north] = await Promise.all(['west', 'east', 'north'].map(async (office) => (await world.h.scratch.sql<Array<{ document_id: string; tier3_ns: string | null }>>`
        SELECT p.document_id, p.tier3_ns FROM core.passages p WHERE p.text LIKE ${`%the ${office} hut%`}`)[0]!));
    assert.equal(new Set([west, east, north].map((p) => p!.tier3_ns ?? null)).size, 3, 'each page\'s words their own writing');
    const rendered: Array<ReplyRenderRequest['rendering']> = [];
    world.hooks.beforeRender = (request) => { rendered.push(request.rendering); return request; };
    const ask = await anotherAnswering(world, 'Which hut is the office of berth one?', 3);
    // Each row's document, what displaces it, and the writing its rendering hands the words of what displaces it by.
    const shown = (result: Rested) => Object.fromEntries(result.data.map((row, i) => [row.documentId, [row.displaced?.by ?? null,
        (rendered.at(-1)!.rows[i] as { readonly now?: { readonly writing: string | null } | null } | null)?.now?.writing ?? null]]));
    const control = await ask();
    assert.deepEqual(shown(control), { [west!.document_id]: [north!.document_id, north!.tier3_ns], [east!.document_id]: [north!.document_id, north!.tier3_ns],
        [north!.document_id]: [null, null] }, 'the control: the first two displaced by the last, its words rendered by its writing');
    unpublishedDuring(world, north!.document_id);
    const after = await ask();
    assert.deepEqual(shown(after), {}, 'the last link no longer read: no row its chain displaced is handed on, nor its own');
    assert.ok(!JSON.stringify(after).includes(north!.document_id), 'nothing of the link no longer read');
});

// @lesson -- red with a row a search in clear hands on displaced by an earlier link of its chain than the last (services/core/src/
// repositories/passageSearch.ts, clearDisplacement): a closing shown that is not what holds now.
test('@lesson a search in clear for rows hands on each row a chain displaced by the chain\'s last statement, what holds now', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const writer = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    for (const [office, since] of [['west', '2026-03-02'], ['east', '2026-03-05'], ['north', '2026-03-09']] as const) {
        assert.equal((await world.ingest(writer, berthPage(office, since), { publishToSpace: true, speaker: 'person', source: 'said' })).status, 202);
    }
    await worker.settled();
    const [west, east, north] = await Promise.all(['west', 'east', 'north'].map(async (office) => (await world.h.scratch.sql<Array<{ document_id: string }>>`
        SELECT p.document_id FROM core.passages p WHERE p.text LIKE ${`%the ${office} hut%`}`)[0]!));
    const { result } = await world.searched(writer, { question: 'Which hut is the office of berth one?', spaces: [SPACE], want: 'rows' }, 'clear');
    const shown = Object.fromEntries((result as unknown as Rested).data.map((row) => [row.documentId, row.displaced?.by ?? null]));
    assert.deepEqual(shown, { [west!.document_id]: north!.document_id, [east!.document_id]: north!.document_id, [north!.document_id]: null },
        'the first two displaced by the last');
});

// @lesson -- red with a record a tool showed resting on itself alone (services/core/src/answer/reads.ts, shownWith's marks; serve.ts,
// stillReads, recordsAgain and documentsAgain): an answer resting on a record its tool showed beside another writer's value keeps resting on
// it once that value's document and record are no longer read.
test('@lesson an agent\'s answer resting on a record its tool showed beside another writer\'s value -- record_search\'s mark, a unit\'s history\'s -- rests on it while that value is read, and no longer, never complete, once its document and record are unpublished before the answer\'s step', WAITS, async (t) => {
    for (const tool of ['record_search', 'unit_history'] as const) {
        const world = await sealedWorld(t, { ner: ner() });
        const writer = await world.signIn();
        const worker = await world.worker(t, { models: berthModels() });
        const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
        assert.equal((await world.ingest(writer, berthPage('west', '2026-03-02'), { publishToSpace: true, speaker: 'person', source: 'said' })).status, 202);
        assert.equal((await world.ingest(key, berthPage('east', '2026-03-05'), { publishToSpace: true, source: 'said' })).status, 202);
        await worker.settled();
        const [own] = await world.h.scratch.sql<Array<{ cluster_id: string; memory_id: string }>>`SELECT cluster_id, memory_id FROM core.memories
            WHERE extracted_fields ->> 'office' = 'west hut'`;
        const [rival] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.memories WHERE extracted_fields ->> 'office' = 'east hut'`;
        await rows(world.h).member(PROJECT, SPACE, 'another');
        const reader = await world.signIn('another');
        const ask = async (unpublish: boolean) => {
            const steps = [callWritten(tool, tool === 'record_search' ? { query: 'the office of berth one' } : { record: [own!.cluster_id, own!.memory_id] }),
                answerWritten('The office of berth one is the west hut, or the east hut by another writer.', [{ space: own!.cluster_id, record: own!.memory_id }])];
            let step = 0;
            world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten('The rows do not say.', [], 'unknown')) }
                : { text: JSON.stringify(steps[Math.min(step++, steps.length - 1)]) });
            // The other value goes once the tool has shown it, before the step that answers.
            let calls = 0;
            world.model.during = !unpublish ? null : async () => {
                calls += 1;
                if (calls < 2) return;
                world.model.during = null;
                await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE document_id = ${rival!.document_id}`;
                await world.h.scratch.sql`UPDATE core.memories SET space_publication = NULL WHERE document_id = ${rival!.document_id}`;
            };
            return (await world.searched(reader, { question: 'Which hut is the office of berth one?', spaces: [SPACE], want: 'reason', limit: 1 }, 'clear')).result as
                Rested & { readonly answer: { readonly complete: boolean } };
        };
        const control = await ask(false);
        assert.deepEqual([control.answer.restsOn, tool === 'unit_history' ? control.answer.complete : true],
            [[{ spaceId: own!.cluster_id, recordId: own!.memory_id }], true], `${tool}: the control, resting on the record, a whole history complete`);
        assert.ok(world.model.attempts.some((a) => a.prompt.includes('"undecided"')), `${tool}: the model shown the other value beside the record`);
        const after = await ask(true);
        assert.deepEqual([after.answer.restsOn, after.answer.complete], [[], false], `${tool}: the other value no longer read: the answer rests on the record no longer`);
    }
});

// @lesson -- red with a family switched off rendered, or the levels the search's statement reads again left out (clearMaterial.ts,
// levelsRead) or left unread by the masker's rendering (services/masker/src/calls/replyRender.ts): a switch turned off or a key's level
// forbidding between the masker's first answer and the search shown all the same.
test('@lesson each condition its own case: a family switched off stays a tag beside not_output; a switch turned off between the masker\'s answer and the search narrows the rendering; a key\'s own level turned to forbidden then leaves the reply masked, no rendering and no audit line; a key on request reads its rows rendered, its line naming the key', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const card = await tagIn(world, 'paid the rent', /\[CARD_\*1111\]/u);
    const b = await tagIn(world, 'paid the rent', /\[PERSON_[0-9a-f]{16}\]/u);
    const question = `What did ${PERSON_B} pay at the Kelmarsh depot?`;
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'CARD', 'forbidden')`;
    const shut = await asked(world, session, question);
    assert.deepEqual(rowWith(shut.result, 'paid the rent').values, [{ tag: b, value: PERSON_B }, { tag: card, reason: 'not_output' }]);
    assert.deepEqual(shut.result.presentation.families.CARD, { exit: 'forbidden', by: ['project'] });
    // The person's family switched off once the masker answered, before the search's statement: the levels read again narrow it.
    world.hooks.onQuestion = async () => { await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'PERSON', 'forbidden')`; };
    const narrowed = await asked(world, session, question);
    world.hooks.onQuestion = undefined;
    assert.deepEqual(rowWith(narrowed.result, 'paid the rent').values, [{ tag: b, reason: 'not_output' }, { tag: card, reason: 'not_output' }]);
    assert.deepEqual(narrowed.result.presentation.families.PERSON, { exit: 'forbidden', by: ['project'] });
    await world.h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = ${PROJECT}`;
    // A key: rendered while its levels let a family out; its own level forbidding after the masker's answer leaves the reply masked.
    const key = await world.issueKey({ operations: ['search'] });
    const linesBefore = (await servedLines(world)).length;
    const read = await asked(world, key, question);
    assert.equal(read.result.presentation.effective, 'app_encrypted.v1');
    const lines = await servedLines(world);
    assert.deepEqual(lines.slice(linesBefore).map((l) => [l.actor_kind, l.actor_id, l.target_doc_path]), [['api_key', key.written.lineageId, `key:${key.written.keyId}:rows`]]);
    const renders = world.calls.render;
    world.hooks.onQuestion = async () => { await world.h.scratch.sql`UPDATE core.api_keys SET clear_policy = 'forbidden' WHERE key_id = ${key.written.keyId}`; };
    const forbidden = await asked(world, key, question);
    world.hooks.onQuestion = undefined;
    assert.deepEqual([forbidden.result.presentation.effective, forbidden.result.presentation.degradedReason], ['masked', 'POLICY_REQUIRES_MASKED']);
    assert.deepEqual([world.calls.render - renders, (await servedLines(world)).length - lines.length, JSON.parse(forbidden.body).rendered], [0, 0, undefined]);
});

// @lesson -- red with the release left out of the levels the search's statement reads again (clearMaterial.ts, levelsRead and releaseOf): a
// name released at the first statement and switched off before the search released all the same where the two reads are narrowed.
test('@lesson a name\'s release switched off between the masker\'s answer and the search is taken out by the levels read again: the rendering\'s levels release it no more, nor the two reads narrowed; a release left on, kept', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy, release_policy) VALUES (${PROJECT}, 'LOCATION', 'on_request', 'on_request'),
        (${PROJECT}, 'PERSON', 'on_request', 'on_request')`;
    const first: ExitPolicy[] = [];
    const then: ExitPolicy[] = [];
    world.hooks.onQuestion = async (request) => {
        first.push(request.context.policy);
        await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'forbidden' WHERE project_id = ${PROJECT} AND family = 'PERSON'`;
    };
    world.hooks.onRendered = (request) => { then.push(request.rendering.policy); };
    const read = await asked(world, session, `What did ${PERSON_A} do at the Kelmarsh depot?`);
    world.hooks.onQuestion = undefined;
    world.hooks.onRendered = undefined;
    assert.equal(read.result.presentation.effective, 'app_encrypted.v1');
    assert.deepEqual([first.map((policy) => policy.released), then.map((policy) => policy.released)], [[['PERSON', 'LOCATION']], [['LOCATION']]], 'the first statement\'s, then the levels read again');
    assert.deepEqual(narrowedPolicy(first[0]!, then[0]!).released, ['LOCATION'], 'switched off between the two reads, taken out');
    await world.h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = ${PROJECT}`;
});

type Dictionary = ReturnType<typeof openFamilyDictionary>;

/** The page of the lease's write sealed again under the Space's epoch key, its dictionary as `change` makes it, its tags and its shape the same. */
async function leaseWritten(world: SealedWorld, change: (dictionary: Dictionary) => Dictionary): Promise<void> {
    const [writing] = await world.h.scratch.sql<Array<{ ns: string; memory_id: string }>>`SELECT DISTINCT p.tier3_ns AS ns, d.memory_id FROM core.passages p
        JOIN core.family_tier3_dictionaries d ON d.project_id = p.project_id AND d.ns = p.tier3_ns WHERE p.text LIKE '%signed the lease%'`;
    const pieces = await world.h.scratch.sql<Array<{ ciphertext: Buffer }>>`SELECT ciphertext FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${writing!.ns} ORDER BY piece`;
    const wrap = world.epochWrap();
    const key = world.masker.custody.openEpochKey(PROJECT, SPACE, wrap, 'encrypt');
    const context = { workspace: PROJECT, space: SPACE, family: writing!.memory_id, namespace: writing!.ns };
    const opened = openFamilyDictionary(key, context, pieces.map((p) => new Uint8Array(p.ciphertext)));
    const sealed = sealFamilyDictionary(key, wrap.counter, context, change(opened), opened.shape, systemRandom);
    key.fill(0);
    await world.h.scratch.sql.begin(async (q) => {
        await q`DELETE FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${writing!.ns}`;
        for (const [at, blob] of sealed.entries()) {
            await q`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
                VALUES (${PROJECT}, ${writing!.ns}, ${at + 1}, ${sealed.length}, ${SPACE}, ${writing!.memory_id}, ${Buffer.from(blob)})`;
        }
    });
}

/** The lease's page sealed again, its person given `form`. */
const personWritten = (world: SealedWorld, person: string, form: string) => leaseWritten(world, (dictionary) => ({
    ...dictionary, forms: dictionary.forms.map((f) => (`[PERSON_${f.id}]` === person ? { ...f, form } : f)),
}));

/** The lease's page sealed again, its amount `value`. */
const amountWritten = (world: SealedWorld, value: string) => leaseWritten(world, (dictionary) => ({
    ...dictionary, tier3: dictionary.tier3.map((v) => (v.type === 'AMOUNT' ? { ...v, value } : v)),
}));

// @lesson -- red with a length that moves with a value: a frame's slot not at its family's cap (packages/seal/src/frame.ts, slotOf), a
// surface's slot not at it at rest (services/masker/src/codec/content.ts), or a value past its cap rendered. The writings the core hands
// the masker are as it stores them, each piece as long as the write's shape makes it.
test('@lesson two worlds with the same tags and other values give the core back the same masked result and the same lengths: a long name and a short one, a name and one past its cap, a name and one held back -- the head and the piece the same length, the reply the same length, the values each its own world\'s; the core stores the lease\'s writing at one length and hands it to the masker as it stores it, byte for byte', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const a = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const question = 'Who signed the lease of the Kelmarsh depot?';
    const [{ ns }] = await world.h.scratch.sql<Array<{ ns: string }>>`SELECT tier3_ns AS ns FROM core.passages WHERE text LIKE '%signed the lease%'`;
    const relayed: ReplyRenderAnswer[] = [];
    const handed: string[][] = [];
    world.hooks.onRendered = (request, answer) => {
        relayed.push(answer);
        handed.push(request.rendering.writings.filter((w) => w.namespace === ns).flatMap((w) => [...w.pieces]));
    };
    const worlds: Array<{ readonly form: string | null; readonly shown: TagValue }> = [
        { form: 'Al', shown: { tag: a, value: 'Al' } },
        { form: `Zorabel ${'Q'.repeat(49)} Nuvvik`, shown: { tag: a, value: `Zorabel ${'Q'.repeat(49)} Nuvvik` } },
        { form: `Zorabel ${'Q'.repeat(50)} Nuvvik`, shown: { tag: a, reason: 'too_long' } },
        { form: null, shown: { tag: a, reason: 'not_output' } },
    ];
    const seen: Array<{ plaintext: string; body: number; head: number; piece: number; stored: string }> = [];
    for (const w of worlds) {
        if (w.form === null) await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'PERSON', 'forbidden')`;
        else await personWritten(world, a, w.form);
        const reply = await asked(world, session, question);
        const lease = rowWith(reply.result, 'signed the lease');
        assert.deepEqual(lease.values?.find((v) => v.tag === a), w.shown, w.form ?? 'held back');
        const masked = JSON.parse(reply.plaintext) as Result;
        const stored = await world.h.scratch.sql<Array<{ ciphertext: Buffer }>>`SELECT ciphertext FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${ns} ORDER BY piece`;
        seen.push({
            plaintext: JSON.stringify({ ...masked, presentation: null }), body: reply.body.length, head: relayed.at(-1)!.head.length, piece: relayed.at(-1)!.piece.length,
            stored: stored.map((piece) => piece.ciphertext.length).join(' '),
        });
        assert.deepEqual(handed.at(-1), stored.map((piece) => piece.ciphertext.toString('base64url')), `${w.form ?? 'held back'}: the writing handed as stored`);
    }
    assert.equal(new Set(seen.map((s) => s.stored)).size, 1, `the lease's writing stored at one length in every world: ${seen.map((s) => s.stored).join(' / ')}`);
    assert.equal(new Set(seen.map((s) => s.plaintext)).size, 1, 'the masked result the same in every world');
    assert.deepEqual([new Set(seen.map((s) => s.head)).size, new Set(seen.map((s) => s.piece)).size], [1, 1], 'the head and the piece the same length in every world');
    assert.equal(new Set(seen.slice(0, 3).map((s) => s.body)).size, 1, 'the reply the same length, the presentation the same');
    for (const value of ['Zorabel', 'QQQQQQQQ']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

type Answer = { readonly text: string; readonly handles: readonly string[]; readonly values?: readonly TagValue[] };

/** An answer asked in clear, its reply opened and its values beside its tags: the rows and the answer. */
async function answered(world: SealedWorld, asker: Asker, question: string, want: 'answer' | 'reason', consent: 'masked' | 'clear' = 'clear') {
    const { body, result, outcome } = await world.searched(asker, { question, spaces: [SPACE], want }, consent);
    return { body, result: result as Result & { readonly answer: Answer }, outcome };
}

// @lesson -- red with an answer in clear left masked on the sealed path (services/masker/src/calls/questionMask.ts, its exits), its statement
// after the model left out (services/core/src/answer/serve.ts, served), or its rendering not relayed (services/core/src/http/searchRoute.ts).
test('@lesson who asks reads: a question with a name and an amount answered in clear on the sealed path, the rows and the answer each masked as stored and their values beside their tags; one statement past the same answer masked and one rendering, inside the same call; one audit line naming the session; neither value anywhere in the core', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const person = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const text = `${person} paid ${amount} for the lease.`;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(text, [1])) } : undefined);
    const question = `How much did ${PERSON_A} pay for the lease?`;
    await answered(world, session, question, 'answer', 'masked');
    world.h.log.clear();
    const masked = await answered(world, session, question, 'answer', 'masked');
    const statementsMasked = world.h.log.statements().filter((s) => !s.includes('pg_catalog.pg_type'));
    world.h.log.clear();
    const renders = world.calls.render;
    const clear = await answered(world, session, question, 'answer');
    const statementsClear = world.h.log.statements().filter((s) => !s.includes('pg_catalog.pg_type'));
    const expected = [{ tag: person, value: PERSON_A }, { tag: amount, value: 'USD 1,250.75' }];
    assert.deepEqual([clear.result.answer.text, clear.result.answer.values, rowWith(clear.result, 'signed the lease').values], [text, expected, expected]);
    assert.equal(clear.result.presentation.effective, 'app_encrypted.v1');
    assert.deepEqual([statementsClear.length, world.calls.render - renders], [statementsMasked.length + 1, 1], 'one statement more, after the model, and one rendering');
    assert.match(statementsClear.at(-1)!, /"answer_passages"[\s\S]*INSERT INTO core\.audit_logs/, 'the rows\' material, the levels and the audit line, after the model');
    // The question's masking and the direct answer's completion in both, the rendering beside them in clear.
    assert.deepEqual([masked.outcome.maskerCalls, clear.outcome.maskerCalls], [2, 3]);
    const lines = await servedLines(world);
    assert.deepEqual(lines.map((l) => [l.actor_kind, l.actor_id, l.target_doc_path]), [['subject', SUBJECT, `session:${await sessionOf(world, session.bearer)}:answer`]]);
    for (const value of [PERSON_A, '1,250.75']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

/** The handles of a prompt, each once, in order. */
const handlesIn = (prompt: string) => [...new Set([...prompt.matchAll(/\[RESULT_[0-9a-f]{16}_[1-9]\]/gu)].map((m) => m[0]))];

// @lesson -- red with a handle rendered whatever the families its plan read, or past its width: a maximum over an amounts' filter shown
// with the amounts' exit off, or a length that moves with its result.
test('@lesson a handle renders whole where every family its plan read may leave: a maximum over an amounts\' filter and the filter\'s rows shown; with the amounts\' exit off both stay handles beside not_output; two worlds whose results differ give the core pieces of one length', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const lease = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'reason') return undefined;
        const seen = handlesIn(attempt.prompt);
        if (seen.length === 0) return { text: JSON.stringify(callWritten('private', { op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: lease }], cmp: 'gt', threshold: '1' })) };
        if (seen.length === 1) return { text: JSON.stringify(callWritten('private', { op: 'max', rows: seen[0] })) };
        return { text: JSON.stringify(answerWritten(`The most paid is ${seen[1]}, of ${seen[0]}.`, [1])) };
    };
    const relayed: ReplyRenderAnswer[] = [];
    world.hooks.onRendered = (_request, answer) => { relayed.push(answer); };
    const open = await answered(world, session, `What did ${PERSON_A} pay?`, 'reason');
    const [most, filtered] = open.result.answer.handles;
    assert.deepEqual(open.result.answer.values, [{ tag: most, value: '1250.75 USD', result: { kind: 'number', unread: 0, all: 1, value: 1250.75, unit: 'USD', branch: null } }, { tag: filtered, value: '1250.75 USD (1 of 1 rows)', result: { kind: 'rows', unread: 0, all: 1, rows: [{ rank: 1, value: 1250.75, unit: 'USD' }], branch: null } }]);
    // The other world: the lease's amount another, its tag the same; the results differ, the piece's length does not.
    await amountWritten(world, 'USD 9');
    const other = await answered(world, session, `What did ${PERSON_A} pay?`, 'reason');
    assert.deepEqual(other.result.answer.values?.map((v) => v.value), ['9 USD', '9 USD (1 of 1 rows)']);
    assert.deepEqual([relayed[0]!.piece.length, relayed[0]!.head.length], [relayed[1]!.piece.length, relayed[1]!.head.length], 'one length in both worlds');
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'AMOUNT', 'forbidden')`;
    const shut = await answered(world, session, `What did ${PERSON_A} pay?`, 'reason');
    const [mostShut, filteredShut] = shut.result.answer.handles;
    assert.deepEqual(shut.result.answer.values, [{ tag: mostShut, reason: 'not_output' }, { tag: filteredShut, reason: 'not_output' }]);
    assert.equal(relayed[2]!.piece.length, relayed[0]!.piece.length, 'held back, the same length');
    for (const value of ['1250.75', '1,250.75']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with an answer's handle framed at the kind or the size the core names (services/masker/src/server/readers.ts,
// readReplyRender): a handle named of another kind fails the rendering where its result is defined alone, which tells the core how its
// value compares; one of another size, or past a computation's bound with no result behind it, is framed at it.
test('@lesson the masker frames an answer\'s handle at the kind and size of its sealed result alone: a core that names another kind, another size, or a size past a computation\'s bound with no result behind it is refused before any value opens, alike in a world whose result is defined and in one whose result is not; the control rendered in both', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const lease = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'reason') return undefined;
        const seen = handlesIn(attempt.prompt);
        if (seen.length === 0) return { text: JSON.stringify(callWritten('private', { op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: lease }], cmp: 'gt', threshold: '1' })) };
        if (seen.length === 1) return { text: JSON.stringify(callWritten('private', { op: 'max', rows: seen[0] })) };
        return { text: JSON.stringify(answerWritten(`The most paid is ${seen[1]}, of ${seen[0]}.`, [1])) };
    };
    const ask = () => sent(world, session, { question: `What did ${PERSON_A} pay?`, spaces: [SPACE], want: 'reason' }, 'search');
    // The maximum, a number, named otherwise: its result defined in the first world, not in the second.
    const maximum = (request: ReplyRenderRequest, named: (h: { readonly kind: string; readonly of: number }) => object) => ({
        ...request, handles: request.handles?.map((h) => (h.kind === 'number' ? { ...h, ...named(h) } : h)),
    });
    const changes: ReadonlyArray<readonly [string, (request: ReplyRenderRequest) => ReplyRenderRequest]> = [
        ['a yes or no', (request) => maximum(request, () => ({ kind: 'boolean' }))],
        ['of a size more', (request) => maximum(request, (h) => ({ of: h.of + 1 }))],
        ['past a computation\'s bound, no result behind it', (request) => ({
            ...maximum(request, () => ({ of: COMPUTE_MOST_VALUES + 1 })), rendering: { ...request.rendering, answer: { ...request.rendering.answer!, results: [] } },
        })],
    ];
    const named: Array<readonly [string, number, unknown, boolean]> = [];
    for (const amount of ['USD 1,250.75', 'TEST no amount']) {
        await amountWritten(world, amount);
        world.hooks.beforeRender = undefined;
        const control = await ask();
        assert.ok(control.status === 200 && control.body.rendered !== undefined, `the control, ${amount}: ${control.status} ${JSON.stringify(control.body)}`);
        for (const [what, change] of changes) {
            world.hooks.beforeRender = change;
            const reply = await ask();
            named.push([what, reply.status, reply.outcome.refusal, reply.body.rendered === undefined]);
        }
    }
    world.hooks.beforeRender = undefined;
    assert.deepEqual(named, [...changes, ...changes].map(([what]) => [what, 503, 'masker_unavailable', true]), 'refused alike in both worlds');
});

// @lesson -- red with an answer's second read holding no row to the version its reads saw (services/core/src/repositories/storeReads.ts,
// readAnswerMaterial; services/core/src/answer/serve.ts, SeenVersions): a page replaced while the model ran handed on, its new version's
// writing rendering the old answer's tags.
test('@lesson a page replaced by a new version while the model runs hands on nothing of the version read: neither its row nor its values, its person and its amount in the answer each a tag, not_held; the other page\'s row rendered; the control, the page left as it was, all of it rendered', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const lease = await world.ingest(session, LEASE);
    assert.equal(lease.status, 202);
    assert.equal((await world.ingest(session, RENT)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(6);
    const person = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const text = `${person} paid ${amount} for the lease.`;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(text, [1, 2])) } : undefined);
    const question = 'What was paid at the Kelmarsh depot?';
    const control = await answered(world, session, question, 'answer');
    assert.deepEqual(control.result.answer.values, [{ tag: person, value: PERSON_A }, { tag: amount, value: 'USD 1,250.75' }], 'the control');
    world.model.during = async () => {
        world.model.during = null;
        assert.equal((await world.ingest(session, 'TEST: the lease of the Kelmarsh depot was withdrawn.', { memoryId: lease.memoryId })).status, 202);
        await worker.ended(9);
    };
    const replaced = await answered(world, session, question, 'answer');
    assert.deepEqual(replaced.result.answer.values, [{ tag: person, reason: 'not_held' }, { tag: amount, reason: 'not_held' }]);
    assert.ok(replaced.result.data.every((row) => !row.text.includes('signed the lease')), 'the version read handed on not at all');
    assert.ok(rowWith(replaced.result, 'paid the rent').values?.some((v) => v.value === PERSON_B), 'the other page\'s row rendered');
});

type Planned = { readonly data: { readonly steps: ReadonlyArray<{ readonly result?: string }>; readonly values?: readonly TagValue[] }; readonly presentation: Result['presentation'] };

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
    return { body, result: beside.result as Planned, outcome: answer.outcome as Record<string, unknown> };
}

// @lesson -- red with a plan's handles asked in clear left handles or rendered whatever the families a step read (services/masker/src/calls/
// planCompute.ts), its audit line or its levels read again left out (services/core/src/repositories/storeReads.ts, readNamedWrites), or a
// length that moves with its results.
test('@lesson a plan asked in clear renders its handles in the call that computes them: a filter over the lease\'s amount and its maximum, each beside its value; no statement and no call more than the same plan masked; one audit line naming the session; two worlds whose results differ give the core pieces of one length; with the amounts\' exit off, both handles beside not_output; neither value anywhere in the core', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const lease = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const steps = [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: lease }], cmp: 'gt', threshold: '1' }, { op: 'max', rows: { step: 1 } }];
    const statements = () => world.h.log.statements().filter((s) => !s.includes('pg_catalog.pg_type'));
    await planned(world, session, steps, 'masked');
    world.h.log.clear();
    const masked = await planned(world, session, steps, 'masked');
    const statementsMasked = statements();
    world.h.log.clear();
    const open = await planned(world, session, steps);
    const statementsClear = statements();
    const [filtered, most] = open.result.data.steps.map((step) => step.result!);
    assert.deepEqual(open.result.data.values, [{ tag: filtered, value: '1250.75 USD (1 of 1 rows)', result: { kind: 'rows', unread: 0, all: 1, rows: [{ rank: 1, value: 1250.75, unit: 'USD' }], branch: null } }, { tag: most, value: '1250.75 USD', result: { kind: 'number', unread: 0, all: 1, value: 1250.75, unit: 'USD', branch: null } }]);
    assert.deepEqual([open.result.presentation.effective, masked.body.rendered], ['app_encrypted.v1', undefined]);
    assert.deepEqual([statementsClear.length, open.outcome.maskerCalls], [statementsMasked.length, masked.outcome.maskerCalls], 'no statement more, no call more');
    assert.match(statementsClear.find((s) => s.includes('INSERT INTO core.audit_logs')) ?? '', /"dictionaries"/u, 'the levels and the audit line in the writes\' statement');
    const lines = await servedLines(world);
    assert.deepEqual(lines.map((l) => [l.actor_kind, l.actor_id, l.target_doc_path, l.after_state]),
        [['subject', SUBJECT, `session:${await sessionOf(world, session.bearer)}:private`, 'rows 0 writings 1 results 2']]);
    assert.equal(open.outcome.released !== undefined, true, 'the line\'s id on the route\'s line');
    await amountWritten(world, 'USD 9');
    const other = await planned(world, session, steps);
    assert.deepEqual(other.result.data.values?.map((v) => ('value' in v ? v.value : v.reason)), ['9 USD (1 of 1 rows)', '9 USD']);
    const lengths = (reply: typeof open) => [reply.body.reply.length, reply.body.rendered?.head.length, reply.body.rendered?.piece.length];
    assert.deepEqual(lengths(other), lengths(open), 'one length in both worlds');
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'AMOUNT', 'forbidden')`;
    const shut = await planned(world, session, steps);
    // Each plan its own results' namespace: the handles of this one.
    assert.deepEqual(shut.result.data.values, shut.result.data.steps.map((step) => ({ tag: step.result, reason: 'not_output' })));
    assert.equal(shut.body.rendered?.piece.length, open.body.rendered?.piece.length, 'held back, the same length');
    for (const value of ['1250.75', '1,250.75', 'USD 9']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with a choice of numbers rendered with no branch, or a result not defined with nothing of what it read (services/masker/src/
// codec/result.ts, compute/evaluate.ts, edge/render.ts handleOf; packages/seal/src/frame.ts): the reader cannot tell which side a choice
// took, nor how much of a result not defined was read.
test('@lesson a plan asked in clear renders a choice of numbers beside the branch it took, and a result not defined beside what it read and its branch: a total its condition\'s yes chose, a ratio by zero, a choice whose yes is that ratio', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const lease = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const steps = [
        { op: 'compare', a: lease, cmp: 'gt', b: '1000' }, { op: 'sum', values: [lease, '1'] }, { op: 'max', values: [lease, '2'] },
        { op: 'choose', condition: { step: 1 }, when_true: { step: 2 }, when_false: { step: 3 } }, { op: 'ratio', values: [lease, '0'] },
        { op: 'choose', condition: { step: 1 }, when_true: { step: 5 }, when_false: { step: 2 } },
    ];
    const open = await planned(world, session, steps);
    const handles = open.result.data.steps.map((step) => step.result!);
    assert.deepEqual(open.result.data.values?.slice(3), [
        { tag: handles[3], value: '1251.75 USD (the condition\'s yes)', result: { kind: 'number', unread: 0, all: 4, value: 1251.75, unit: 'USD', branch: 'yes' } },
        { tag: handles[4], reason: 'undefined', result: { kind: 'number', unread: 0, all: 2, branch: null } },
        { tag: handles[5], reason: 'undefined', result: { kind: 'number', unread: 0, all: 4, branch: 'yes' } },
    ]);
    for (const value of ['1250.75', '1,250.75', '1251.75']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with an mcp_client app's key read without its app's host approval (services/core/src/repositories/apiKeys.ts, keyColumns;
// clearMaterial.ts, keyLevelsIn): a key in clear rendered for a host no administrator approved.
test('@lesson an mcp_client app\'s key takes its own app\'s host approval: unapproved, its search in clear masked, HOST_UNVERIFIED, no rendering and no audit line; approved, rendered and one line; its approval taken back between the masker\'s answer and the search, masked and no line more', WAITS, async (t) => {
    const { world } = await withThePages(t);
    const appId = await world.newApp();
    await world.h.scratch.sql`UPDATE core.apps SET kind = 'mcp_client', mcp_client_id = 'https://host.example/client.json', clear_approval = 'unverified' WHERE app_id = ${appId}`;
    const key = await world.issueKey({ appId });
    const question = 'Who signed the lease of the Kelmarsh depot?';
    const told = (reply: Awaited<ReturnType<typeof asked>>) => [reply.result.presentation.effective, reply.result.presentation.degradedReason, JSON.parse(reply.body).rendered];
    const renders = world.calls.render;
    // The masker answers by the first statement's levels, the host's approval among them; the search's statement reads them again.
    let masker: { readonly effective: string; readonly degradedReason?: string } | undefined;
    world.hooks.onQuestion = (_request, answered) => { masker = answered.presentation as typeof masker; };
    assert.deepEqual(told(await asked(world, key, question)), ['masked', 'HOST_UNVERIFIED', undefined], 'its host unapproved');
    world.hooks.onQuestion = undefined;
    assert.deepEqual([masker?.effective, masker?.degradedReason], ['masked', 'HOST_UNVERIFIED'], 'the masker told by the first statement');
    assert.deepEqual([world.calls.render - renders, (await servedLines(world)).length], [0, 0], 'no rendering, no line');
    await world.h.scratch.sql`UPDATE core.apps SET clear_approval = 'approved' WHERE app_id = ${appId}`;
    const approved = await asked(world, key, question);
    assert.deepEqual([approved.result.presentation.effective, world.calls.render - renders], ['app_encrypted.v1', 1], 'its host approved, rendered');
    assert.deepEqual((await servedLines(world)).map((l) => l.target_doc_path), [`key:${key.written.keyId}:rows`], 'one line');
    world.hooks.onQuestion = async () => { await world.h.scratch.sql`UPDATE core.apps SET clear_approval = 'unverified' WHERE app_id = ${appId}`; };
    const narrowed = await asked(world, key, question);
    world.hooks.onQuestion = undefined;
    assert.deepEqual(told(narrowed), ['masked', 'HOST_UNVERIFIED', undefined], 'its approval taken back, read again');
    assert.equal((await servedLines(world)).length, 1, 'no line more');
});

// @lesson -- red with an audit line written for a request asked masked, or none for one released in clear (services/core/src/repositories/
// clearMaterial.ts, servedInClear, in the search's statement, the one after the model and the plan's writes'): the project's audit
// missing a release, or naming one that never was.
test('@lesson the audit: one line for each request released to be rendered in clear on the sealed path -- rows, an answer, its reason, a plan --, each naming the session that asked and what it wanted, its counts known before a value opened; a key\'s its key; none for the same requests asked masked', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const person = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const lease = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten(`${person} signed.`, [1]) : answerWritten(`${person} signed.`, [1])) });
    const question = `What did ${PERSON_A} sign?`;
    const steps = [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: lease }], cmp: 'gt', threshold: '1' }];
    const each = async (consent: 'masked' | 'clear') => {
        await asked(world, session, question, consent);
        await answered(world, session, question, 'answer', consent);
        await answered(world, session, question, 'reason', consent);
        await planned(world, session, steps, consent);
    };
    await each('masked');
    assert.deepEqual(await servedLines(world), [], 'none asked masked');
    await each('clear');
    const id = await sessionOf(world, session.bearer);
    const lines = await servedLines(world);
    assert.deepEqual(lines.map((l) => [l.actor_kind, l.actor_id, l.target_doc_path]), ['rows', 'answer', 'reason', 'private'].map((want) => ['subject', SUBJECT, `session:${id}:${want}`]));
    assert.ok(lines.every((l) => /^rows \d+ writings \d+ results \d+$/u.test(l.after_state)), JSON.stringify(lines));
    assert.equal(lines.at(-1)!.after_state, 'rows 0 writings 1 results 1', 'the plan\'s: its writes and its results');
    const key = await world.issueKey({ operations: ['search'] });
    await asked(world, key, question, 'masked');
    assert.equal((await servedLines(world)).length, 4, 'a key asking masked, none');
    await asked(world, key, question);
    assert.deepEqual((await servedLines(world)).slice(4).map((l) => [l.actor_kind, l.actor_id, l.target_doc_path]), [['api_key', key.written.lineageId, `key:${key.written.keyId}:rows`]]);
});

/** Three names under one masked question: a short one, a long one within the person's cap, and one past it (64 bytes). */
const NAMED = ['Ilvana Torsk', 'Ilvana Maribeth Torskeldottir-Vanderhoeven', `Ilvana ${'Torskeldottir'.repeat(5)}`] as const;

// @lesson -- red with the question's continuation sealed at its values' length (services/masker/src/custody/gbcap.ts, sealContinuation and
// heldToCaps; services/masker/src/calls/questionMask.ts): the core carrying a continuation whose length tells a name's.
test('@lesson the question\'s continuation is one length whatever its values: a short name, a long one and one past its family\'s cap, under one masked question, give the core continuations of one length; the one past its cap held as none, its tag in the answer beside too_long, the others beside their values', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [PERSON_A, PERSON_B, ...NAMED].map((surface) => ({ surface, category: 'person' as const })) }) });
    const session = await world.signIn();
    for (const page of [LEASE, RENT]) assert.equal((await world.ingest(session, page)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(6);
    let masked = '';
    const continuations: string[] = [];
    world.hooks.onQuestion = (_request, answered) => { masked = answered.masked; continuations.push(answered.continuation); };
    const asker = () => /\[PERSON_[0-9a-f]{16}\]/u.exec(masked)![0];
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(`${asker()} asked of the Kelmarsh depot.`, [1])) } : undefined);
    const values: unknown[] = [];
    for (const name of NAMED) values.push((await answered(world, session, `What did ${name} pay at the Kelmarsh depot?`, 'answer')).result.answer.values);
    assert.deepEqual(continuations.map((c) => c.length), continuations.map(() => continuations[0]!.length), 'one length');
    assert.equal(new Set(continuations).size, NAMED.length, 'three continuations');
    assert.deepEqual(values.map((v) => (v as Array<{ value?: string; reason?: string }>).map((x) => x.value ?? x.reason)), [[NAMED[0]], [NAMED[1]], ['too_long']]);
});

/** A request in clear sealed and posted as `asker` sends it, its answer whatever its status: the search's or a plan's. */
async function sent(world: SealedWorld, asker: Asker, payload: Record<string, unknown>, operation: 'search' | 'private') {
    const replyKey = await generateReplyKey();
    const target = operation === 'search' ? SEARCH_TARGET : toolTarget('private');
    const envelope = await world.seal(asker.bearer, payload, { operation: operation as never, idempotencyKey: undefined, replyKey: replyKey.publicJwk, consent: { mode: 'clear' } });
    const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target });
    const answer = await world.post({ bearer: asker.bearer, envelope, proof, target, idempotencyKey: null });
    return { status: answer.status, body: answer.body as { readonly code?: string; readonly rendered?: unknown }, outcome: answer.outcome as Record<string, unknown> };
}

// @lesson -- red with the credential that asked, or its subject's Spaces, left out of the levels read again (services/core/src/repositories/
// clearMaterial.ts, levelsRead and releaseOf), or a plan's levels read at an instant before its writes (services/core/src/answer/private.ts,
// planTool): a credential withdrawn while the model runs, or before the search's or the plan's statement, has the clear rendered all the same.
test('@lesson a credential withdrawn while a request in clear runs gets nothing in clear: a key revoked, a key ended, a session closed and a member taken out of the Space while the model runs; a key revoked before the search\'s statement; a session closed before a plan\'s writes are read; a session ended while a plan reads its lines -- each refused with its reason, no rendering, no audit line, no value in the core; the next request refused as today; the control rendered', WAITS, async (t) => {
    const { world, session } = await withThePages(t, [REGISTER]);
    const person = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(`${person} paid ${amount} for the lease.`, [1])) } : undefined);
    const answer = { question: `How much did ${PERSON_A} pay for the lease?`, spaces: [SPACE], want: 'answer' };
    const rows = { question: 'Who signed the lease of the Kelmarsh depot?', spaces: [SPACE] };
    const plan = { spaces: [SPACE], steps: [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: amount }], cmp: 'gt', threshold: '1' }] };
    const lines = { spaces: [SPACE], steps: [{ op: 'sum', rows: { value: 'Value' } }] };
    const linesRead = () => world.h.log.statements().filter((text) => text.includes('table_lines') && !text.startsWith('INSERT')).length;
    const control = await answered(world, session, answer.question, 'answer');
    assert.deepEqual(control.result.answer.values?.map((v) => v.value), [PERSON_A, 'USD 1,250.75'], 'the control');
    const tokenHash = (bearer: string) => createHash('sha256').update(bearer).digest('hex');
    const closed = async (bearer: string) => { await world.h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = pg_catalog.now() WHERE token_hash = ${tokenHash(bearer)}`; };
    const once = (withdraw: () => Promise<void>) => async () => { world.model.during = null; world.hooks.onQuestion = undefined; world.hooks.onTool = undefined; await withdraw(); };
    const cases: ReadonlyArray<readonly [string, () => Promise<Asker>, (asker: Asker) => void, Record<string, unknown>, 'search' | 'private', number, string, string]> = [
        ['a key revoked while the model runs', () => world.issueKey({ operations: ['search'] }), (key) => {
            world.model.during = once(async () => { await world.h.scratch.sql`UPDATE core.api_keys SET revoked_at = pg_catalog.now() WHERE token_hash = ${tokenHash(key.bearer)}`; });
        }, answer, 'search', 401, 'unauthorized', 'no_live_key'],
        ['a key ended while the model runs', () => world.issueKey({ operations: ['search'], expiresAt: new Date(world.h.clock.now() + 1_000) }), () => {
            world.model.during = once(async () => { world.h.clock.advance(2_000); });
        }, answer, 'search', 401, 'unauthorized', 'no_live_key'],
        ['a session closed while the model runs', () => world.signIn(), (asker) => { world.model.during = once(() => closed(asker.bearer)); }, answer, 'search', 401, 'unauthorized', 'no_live_session'],
        ['a member taken out of the Space while the model runs', () => world.signIn(), () => {
            world.model.during = once(async () => {
                await world.h.scratch.sql`UPDATE core.cluster_members SET deleted_at = pg_catalog.now(), deleted_by = 'owner' WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE} AND subject = ${SUBJECT}`;
            });
        }, answer, 'search', 403, 'not_a_member', 'not_a_member'],
        ['a key revoked before the search\'s statement', () => world.issueKey({ operations: ['search'] }), (key) => {
            world.hooks.onQuestion = once(async () => { await world.h.scratch.sql`UPDATE core.api_keys SET revoked_at = pg_catalog.now() WHERE token_hash = ${tokenHash(key.bearer)}`; });
        }, rows, 'search', 401, 'unauthorized', 'no_live_key'],
        ['a session closed before a plan\'s writes are read', () => world.signIn(), (asker) => { world.hooks.onTool = once(() => closed(asker.bearer)); }, plan, 'private', 401, 'unauthorized', 'no_live_session'],
        // The session ends once the plan's statement of its lines is read, after its admission and before its writes' statement.
        ['a session ended while a plan reads its lines', async () => {
            const asker = await world.signIn();
            await world.h.scratch.sql`UPDATE core.authentication_sessions SET expires_at = ${new Date(world.h.clock.now() + 1_000)} WHERE token_hash = ${tokenHash(asker.bearer)}`;
            return asker;
        }, () => {
            const before = linesRead();
            void world.h.log.until(() => linesRead() > before).then(() => { world.h.clock.advance(2_000); });
        }, lines, 'private', 401, 'unauthorized', 'no_live_session'],
    ];
    for (const [what, credential, withdraw, payload, operation, status, code, reason] of cases) {
        await world.h.scratch.sql`UPDATE core.cluster_members SET deleted_at = NULL, deleted_by = NULL WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE} AND subject = ${SUBJECT}`;
        const asker = await credential();
        const [lines, renders, plans] = [(await servedLines(world)).length, world.calls.render, world.calls.plan];
        withdraw(asker);
        const reply = await sent(world, asker, payload, operation);
        assert.deepEqual([reply.status, reply.body.code, reply.outcome.reason ?? reply.outcome.refusal, reply.body.rendered], [status, code, reason, undefined], `${what}: ${JSON.stringify(reply.body)}`);
        assert.deepEqual([(await servedLines(world)).length - lines, world.calls.render - renders, world.calls.plan - plans], [0, 0, 0], `${what}: no audit line, no rendering`);
        const next = await sent(world, asker, payload, operation);
        assert.deepEqual([next.status, next.body.code], [status, code], `${what}: the next request refused as today`);
    }
    for (const value of [PERSON_A, '1,250.75', '1250.75']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with a rendering sealed for a key the continuation does not bind (services/masker/src/calls/replyRender.ts and
// planCompute.ts, rpk_fp): a core that holds a key of its own reads the values sealed for it.
test('@lesson the masker seals a rendering for the reply key the continuation binds alone: a core that hands it another, for rows, an answer and a plan, is refused, nothing relayed, the request\'s audit line named on the route\'s line', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const person = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(`${person} paid ${amount}.`, [1])) } : undefined);
    const other = (await generateReplyKey()).publicJwk as ReplyRenderRequest['replyKey'];
    world.hooks.beforeRender = (request) => ({ ...request, replyKey: other });
    world.hooks.beforePlan = (request) => (request.rendering === undefined ? request : { ...request, rendering: { ...request.rendering, replyKey: other } });
    const cases = [
        ['rows', () => sent(world, session, { question: 'Who signed the lease of the Kelmarsh depot?', spaces: [SPACE] }, 'search')],
        ['an answer', () => sent(world, session, { question: `How much did ${PERSON_A} pay?`, spaces: [SPACE], want: 'answer' }, 'search')],
        ['a plan', () => sent(world, session, { spaces: [SPACE], steps: [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: amount }], cmp: 'gt', threshold: '1' }] }, 'private')],
    ] as const;
    for (const [what, ask] of cases) {
        const lines = (await servedLines(world)).length;
        const reply = await ask();
        assert.ok(reply.status >= 500 && reply.body.rendered === undefined, `${what}: ${reply.status} ${JSON.stringify(reply.body)}`);
        assert.equal(reply.outcome.maskerRefusal, 'reply_key_mismatch', `${what}: ${JSON.stringify(reply.outcome)}`);
        const written = await servedLines(world);
        assert.equal(written.length - lines, 1, `${what}: the line released before the rendering`);
        assert.equal(typeof reply.outcome.released, 'string', `${what}: the line named`);
    }
});

// @lesson -- red with the audit line a plan in clear wrote named only past its writes' refusals (services/core/src/answer/private.ts,
// writesOf; services/core/src/http/toolRoute.ts): a tool that refuses the plan once its writes are read leaves its line unnamed.
test('@lesson a plan in clear its tool refuses once its writes are read -- a tag of no write its reader may read -- keeps the audit line its statement wrote, which the route\'s line names beside toolRefused', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const lines = (await servedLines(world)).length;
    const rows = [{ id: 'lease', label: 'the lease', value: amount }, { id: 'none', label: 'TEST', value: `[AMOUNT_${'0'.repeat(16)}_1]` }];
    const reply = await sent(world, session, { spaces: [SPACE], steps: [{ op: 'filter', rows, cmp: 'gt', threshold: '1' }] }, 'private');
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.equal(reply.outcome.toolRefused, true, JSON.stringify(reply.outcome));
    assert.equal((await servedLines(world)).length - lines, 1, 'the line its statement wrote, kept');
    const [line] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT id::pg_catalog.text FROM core.audit_logs WHERE action = 'served_in_clear' ORDER BY occurred_at DESC, id DESC LIMIT 1`;
    assert.equal(reply.outcome.released, line!.id, 'named on the route\'s line');
});

// @lesson -- red with a masked result's members a rendering gives taken from the core (services/masker/src/server/readers.ts,
// readReplyRender and planRenderingOf; packages/seal/src/formats.ts, holdsRendered): the masker signs a result holding a value a core
// wrote there, beside a row that holds no text as the row's own.
test('@lesson the masker renders the masked result the core found alone: a core that hands it a row holding values or briefValues, values at the search\'s top, or values beside a plan\'s steps, in a step or at the plan\'s top, or deeper, in a row\'s brief or a public step\'s row, is refused, nothing relayed; the control, the same search and plan rendered', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const person = await tagIn(world, 'signed the lease', /\[PERSON_[0-9a-f]{16}\]/u);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const rows = { question: 'Who signed the lease of the Kelmarsh depot?', spaces: [SPACE], fields: ['documentId'] };
    const plan = { spaces: [SPACE], steps: [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: amount }], cmp: 'gt', threshold: '1' }] };
    const written = 'TEST Ravel Quintavalle';
    const pairs = [{ tag: person, value: written }];
    type Result = { readonly data: Record<string, unknown> | ReadonlyArray<Record<string, unknown>> };
    const stepsOf = (result: Result) => (result.data as { readonly steps: ReadonlyArray<Record<string, unknown>> }).steps;
    const cases: ReadonlyArray<readonly [string, 'search' | 'private', (result: Result) => unknown]> = [
        ['a row\'s values', 'search', (r) => ({ ...r, data: (r.data as ReadonlyArray<Record<string, unknown>>).map((row) => ({ ...row, values: pairs })) })],
        ['a row\'s briefValues', 'search', (r) => ({ ...r, data: (r.data as ReadonlyArray<Record<string, unknown>>).map((row) => ({ ...row, briefValues: pairs })) })],
        ['values at the search\'s top', 'search', (r) => ({ ...r, values: pairs })],
        ['values beside a plan\'s steps', 'private', (r) => ({ ...r, data: { ...r.data, values: pairs } })],
        ['values in a plan\'s step', 'private', (r) => ({ ...r, data: { ...r.data, steps: stepsOf(r).map((step) => ({ ...step, values: pairs })) } })],
        ['values at a plan\'s top', 'private', (r) => ({ ...r, values: pairs })],
        ['values in a row\'s brief', 'search', (r) => ({ ...r, data: (r.data as ReadonlyArray<Record<string, unknown>>).map((row) => ({ ...row, brief: { summary: 'TEST', values: pairs } })) })],
        ['values in a public step\'s row', 'private', (r) => ({ ...r, data: { ...r.data, steps: [...stepsOf(r), { step: 9, public: true, rows: [{ id: 'x', label: 'TEST', value: 3, values: pairs }] }] } })],
    ];
    for (const [what, operation, change] of cases) {
        const changed = (result: string) => JSON.stringify(change(JSON.parse(result) as Result));
        world.hooks.beforeRender = operation === 'search' ? (request) => ({ ...request, result: changed(request.result) }) : undefined;
        world.hooks.beforePlan = operation === 'private' ? (request) => (request.rendering === undefined ? request
            : { ...request, rendering: { ...request.rendering, result: changed(request.rendering.result) } }) : undefined;
        const calls = world.calls.render + world.calls.plan;
        const reply = await sent(world, session, operation === 'search' ? rows : plan, operation);
        assert.ok(reply.status >= 500 && reply.body.rendered === undefined && !JSON.stringify(reply.body).includes(written), `${what}: ${reply.status} ${JSON.stringify(reply.body)}`);
        assert.deepEqual([world.calls.render + world.calls.plan - calls, reply.outcome.refusal, typeof reply.outcome.released], [1, 'masker_unavailable', 'string'], `${what}: ${JSON.stringify(reply.outcome)}`);
    }
    world.hooks.beforeRender = undefined;
    world.hooks.beforePlan = undefined;
    for (const [operation, payload] of [['search', rows], ['private', plan]] as const) {
        const control = await sent(world, session, payload, operation);
        assert.ok(control.status === 200 && control.body.rendered !== undefined, `the control, ${operation}: ${control.status} ${JSON.stringify(control.body)}`);
    }
});

// @lesson -- red with a plan's handles read off its text by their form alone (services/masker/src/server/readers.ts, planRenderingOf):
// a step that writes a handle with neither kind nor size beside the step that writes its form has the masker sign the plan's rendering.
test('@lesson the masker reads a plan\'s handles as a client does: a step that writes a handle with neither kind nor size, before or after the step that writes its form, is refused before any value opens; the control rendered', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const plan = { spaces: [SPACE], steps: [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: amount }], cmp: 'gt', threshold: '1' }] };
    type Steps = ReadonlyArray<Record<string, unknown>>;
    const cases: ReadonlyArray<readonly [string, (steps: Steps) => Steps]> = [
        ['before', (steps) => [{ step: 1, result: steps[0]!.result }, ...steps]],
        ['after', (steps) => [...steps, { step: 2, result: steps[0]!.result }]],
    ];
    for (const [where, change] of cases) {
        world.hooks.beforePlan = (request) => {
            if (request.rendering === undefined) return request;
            const result = JSON.parse(request.rendering.result) as { readonly data: { readonly steps: Steps } };
            return { ...request, rendering: { ...request.rendering, result: JSON.stringify({ ...result, data: { ...result.data, steps: change(result.data.steps) } }) } };
        };
        const plans = world.calls.plan;
        const reply = await sent(world, session, plan, 'private');
        assert.ok(reply.status >= 500 && reply.body.rendered === undefined, `${where}: ${reply.status} ${JSON.stringify(reply.body)}`);
        assert.deepEqual([world.calls.plan - plans, reply.outcome.refusal], [1, 'masker_unavailable'], `${where}: ${JSON.stringify(reply.outcome)}`);
    }
    world.hooks.beforePlan = undefined;
    const control = await sent(world, session, plan, 'private');
    assert.ok(control.status === 200 && control.body.rendered !== undefined, `the control: ${control.status} ${JSON.stringify(control.body)}`);
});

// @lesson -- red with a plan rendered by the levels read again alone or by the families its masking bound alone (services/masker/src/
// calls/planCompute.ts), or rows by the levels read again alone (replyRender.ts): a switch turned off after a plan's masking, or off at
// a masking and on again after.
test('@lesson a rendering takes both the families its masking let out and the levels read again: the amounts\' exit switched off after a plan\'s masking, its handle beside not_output; switched off before a plan or a search and on again after its masking, not_output all the same', WAITS, async (t) => {
    const { world, session } = await withThePages(t);
    const amount = await tagIn(world, 'signed the lease', /\[AMOUNT_[0-9a-f]{16}_1\]/u);
    const steps = [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: amount }], cmp: 'gt', threshold: '1' }, { op: 'max', rows: { step: 1 } }];
    const off = () => world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'AMOUNT', 'forbidden')`;
    const on = () => world.h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = ${PROJECT}`;
    const reasons = (planned_: Awaited<ReturnType<typeof planned>>) => planned_.result.data.values?.map((v) => ('reason' in v ? v.reason : 'a value'));
    assert.deepEqual(reasons(await planned(world, session, steps)), ['a value', 'a value'], 'the control');
    world.hooks.onTool = async () => { await off(); };
    assert.deepEqual(reasons(await planned(world, session, steps)), ['not_output', 'not_output'], 'off after the plan\'s masking: the levels read again');
    world.hooks.onTool = async () => { await on(); };
    assert.deepEqual(reasons(await planned(world, session, steps)), ['not_output', 'not_output'], 'off at the plan\'s masking, on again after: the families it bound');
    world.hooks.onTool = undefined;
    await off();
    world.hooks.onQuestion = async () => { await on(); };
    const rows = await asked(world, session, 'Who signed the lease of the Kelmarsh depot?');
    world.hooks.onQuestion = undefined;
    assert.deepEqual(rowWith(rows.result, 'signed the lease').values?.find((v) => v.tag === amount), { tag: amount, reason: 'not_output' }, 'a search, off at its masking, on again after');
});
