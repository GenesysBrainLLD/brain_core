// The edge's search on the real servers and tables: a client that does not seal -- curl -- searches with its question in clear
// on TLS to the masker's edge, which admits the read at the core, masks the question in the masker and searches at the core under the
// admission's ticket, two calls on mTLS: rows, or an answer beside them, each of its completions the masker's under the continuation the
// masker sealed. A page ingested at the edge and committed by the worker is what it finds; the masker's chat model is its double, scripted
// per lesson. Each refusal beside the request that passes, each zero beside the place a canary is found. Every name here is invented.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
    ADMISSION_TICKET_HEADER, AGENT_STEP_MS, ANSWER_REQUEST_MS, EXIT_FAMILIES, MAX_CONTENT_UNITS, type CompletionRequest, familyExits,
} from '../../packages/masker-wire/src/index.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { ANSWER_CALL_MS } from '../../services/core/src/answer/direct.ts';
import { publishGeneration } from '../../services/core/src/repositories/identityGenerations.ts';
import { openContinuation, questionDigest } from '../../services/masker/src/custody/gbcap.ts';
import { CORE_ANSWER_CALL_DEADLINE_MS, CORE_CALL_DEADLINE_MS } from '../../services/masker/src/edge/core.ts';
import { EDGE_ANSWER_DEADLINE_MS, EDGE_DEADLINE_MS, FIRST_REQUEST_MS } from '../../services/masker/src/edge/server.ts';
import { REQUEST_DEADLINE_MS, TICKET_LIFETIME_SECONDS } from '../../services/core/src/http/server.ts';
import { ANSWER_DOWN, ANSWER_MODEL_WAIT, QUOTA_SPENT } from '../../packages/surface/src/index.ts';
import { PROJECT, SPACE, SUBJECT, edgeWorld, newMemoryId, type EdgeWorld } from './testing/world.ts';
import { answerWritten, callWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { standsWhole } from '../sealed/testing/needles.ts';

/** What a reply asked in clear at the edge says where no level forbids a family: rendered in the masker's TLS, each family on request. */
const RENDERED = Object.freeze({ requested: 'tls_clear', effective: 'tls_clear', families: familyExits({ forbidden: [], key: null, app: null, host: null }) });

const WAITS = { timeout: 60_000 };
const CANARY = 'Zorabel Nuvvik';
const DOUBLE = { names: [{ surface: CANARY, category: 'person' as const }] };
const PAGE = `${CANARY} signed the lease of the Kelmarsh depot.`;
const SEARCH = `/v1/projects/${PROJECT}/search`;
const QUESTION = `What did ${CANARY} sign?`;
const SPACE_SHUT = spaceIdOf('shut');

/** A world with the page ingested at the edge by curl and its version's stages committed, and the child that wrote it. */
async function withThePage(t: TestContext): Promise<{ readonly world: EdgeWorld; readonly bearer: string }> {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const ingested = await world.curl('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, {
        bearer, headers: { 'idempotency-key': randomUUID() }, body: { memoryId: newMemoryId(), content: PAGE },
    });
    assert.equal(ingested.status, 202, ingested.text);
    const worker = await world.worker(t);
    await worker.ended(3);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    return { world, bearer };
}

/** A search at the edge, its body as given: the answer, a refusal held to edgeSearch's declaration. */
const search = (world: EdgeWorld, bearer: string | undefined, body: unknown) => world.request('POST', SEARCH, { ...(bearer === undefined ? {} : { bearer }), body, operationId: 'edgeSearch' });

type Rows = { readonly data: Array<Record<string, unknown>>; readonly partial: boolean; readonly presentation: Record<string, unknown>; readonly answer?: Record<string, unknown> };

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
/** The body of the masker's call of the core's search, and its ticket, as they left. */
const searchCall = (world: EdgeWorld) => {
    const call = world.calls.find((c) => c.path === '/v1/edge/search');
    assert.ok(call !== undefined, 'the search was asked');
    return { body: JSON.parse(call.body.toString('utf8')) as Record<string, unknown>, ticket: String(call.headers[ADMISSION_TICKET_HEADER]) };
};
/** The stored passage, and its person's tag. */
const passageOf = async (world: EdgeWorld) => {
    const [passage] = await world.h.scratch.sql<Array<{ document_id: string; ordinal: number; text: string }>>`SELECT document_id, ordinal, text FROM core.passages`;
    return { ...passage!, person: /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0] };
};
/** The core's line of its last answer to the masker's search: its outcome, the calls it made by kind among it. */
const searchLine = (world: EdgeWorld) => world.h.answered.filter((answer) => answer.path === '/v1/edge/search').at(-1)?.outcome;
/** The core's completions, each by its outcome and what it asked the model for. */
const completions = (world: EdgeWorld) => world.coreCalls.map((call) => [call.name, call.outcome, (call.request as CompletionRequest).model?.purpose]);
/** The masker's chat model's script: the direct answer's call answered `direct`, the agent's steps by `steps` in order, the last again past them. */
function scripted(world: EdgeWorld, plan: { readonly direct?: unknown; readonly steps?: readonly unknown[] }) {
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return plan.direct === undefined ? undefined : { text: JSON.stringify(plan.direct) };
        const steps = plan.steps ?? [];
        const next = steps[Math.min(step++, steps.length - 1)];
        return next === undefined ? undefined : { text: JSON.stringify(next) };
    };
}

/** A field's value as two languages write that it is not given, beside the model's own words when it does not know. */
const NOT_GIVEN = Object.freeze([['Not stated', 'I do not know who witnessed it.'], ['Nicht angegeben', 'Ich weiss nicht, wer es bezeugt hat.']] as const);

// @lesson -- red with an answer judged by its words (services/core/src/answer/direct.ts, agent.ts) at the edge: a page's own "Not stated",
// quoted on its row, reads as the memory not holding it; the memory's word on no row is given as stated; the model's not knowing, in any
// language, is taken for a word on the memory.
test('@lesson where an answer comes from is its field, at the edge, in English and in German: a page\'s own "Not stated" quoted on its row, the memory\'s with one model call; the memory\'s word on no row never stated, no answer and its cause; the model\'s not knowing in its own words, false as stated and on no row', WAITS, async (t) => {
    for (const [given, unknown] of NOT_GIVEN) {
        const world = await edgeWorld(t, { double: DOUBLE });
        const { bearer } = await world.child();
        const ingested = await world.curl('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, {
            bearer, headers: { 'idempotency-key': randomUUID() }, body: { memoryId: newMemoryId(), content: `${CANARY} signed the lease; its witness field reads: ${given}.` },
        });
        assert.equal(ingested.status, 202, ingested.text);
        const worker = await world.worker(t);
        await worker.ended(3);
        const body = { question: `What does the witness field of the lease ${CANARY} signed read?`, spaces: [SPACE], want: 'answer' };
        const answerOf = async () => {
            const reply = await search(world, bearer, body);
            assert.equal(reply.status, 200, reply.text);
            return (reply.body as Rows).answer!;
        };
        scripted(world, { direct: directWritten(given, [1]) });
        let before = world.model.attempts.length;
        const quoted = await answerOf();
        assert.deepEqual([quoted.text, quoted.stated, (quoted.restsOn as unknown[]).length, quoted.noAnswer, world.model.attempts.length - before], [given, true, 1, undefined, 1], given);
        scripted(world, { direct: directWritten(given, []), steps: [answerWritten(given, [])] });
        const unheld = await answerOf();
        assert.deepEqual([unheld.stated, unheld.restsOn, unheld.noAnswer], [false, [], { cause: 'no_supported_answer', action: 'retry' }], given);
        scripted(world, { direct: directWritten(unknown, [], 'unknown'), steps: [callWritten('search', { query: 'the witness' }), callWritten('records', { type: 'event' }),
            callWritten('search', { query: 'the lease' }), answerWritten(unknown, [], 'unknown')] });
        before = world.model.attempts.length;
        const told = await answerOf();
        assert.deepEqual([told.text, told.stated, told.restsOn, told.noAnswer, world.model.attempts.length - before], [unknown, false, [], undefined, 5], given);
    }
});

test('@lesson curl\'s search through the edge: the page ingested at the edge found by the question naming its person, its rows masked as stored; two calls to the core, the admission\'s one statement, its view\'s summary kept, and the search\'s one past its ticket, four round trips; the person nowhere in the core', WAITS, async (t) => {
    const { world, bearer } = await withThePage(t);
    // A first search opens the connections the pool keeps and keeps the subject's view's summary; the one after is counted on them.
    assert.equal((await search(world, bearer, { question: QUESTION, spaces: [SPACE] })).status, 200);
    world.calls.length = 0;
    world.h.log.clear();
    const before = world.h.relay!.counts();
    const found = await world.curl('POST', SEARCH, { bearer, body: { question: QUESTION, spaces: [SPACE] } });
    const after = world.h.relay!.counts();
    assert.equal(found.status, 200, found.text);
    const rows = JSON.parse(found.text) as Rows;
    assert.deepEqual([rows.partial, rows.presentation], [false, { requested: 'masked', effective: 'masked' }]);
    assert.ok(rows.data.length >= 1, found.text);
    assert.equal(rows.data[0]!.spaceId, SPACE);
    assert.match(String(rows.data[0]!.text), /^\[PERSON_[0-9a-f]{16}\] signed the lease of the Kelmarsh depot\.$/u);
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/search-admission', '/v1/edge/search']);
    const asked = searchCall(world).body;
    assert.deepEqual([asked.want, asked.continuation, asked.carry], ['rows', null, null], 'rows: no continuation sealed, nothing carried');
    assert.deepEqual(Object.keys(rows).sort(), ['data', 'partial', 'presentation'], 'no answer member');
    assert.deepEqual([world.coreCalls.length, world.model.attempts.length], [0, 0], 'no completion, no chat call');
    const sent = world.statements();
    assert.equal(sent.length, 2, sent.join('\n'));
    assert.match(sent[0]!, /"edge_credential"[\s\S]*cluster_members[\s\S]*"vocabulary_parts"/, 'the admission: the credential, the read facts and the view\'s generations, one statement');
    assert.match(sent[1]!, /"dense_index_0"/, 'the search\'s one statement, the ticket read in no statement, the summary kept');
    assert.deepEqual([after.roundTrips - before.roundTrips, after.connections - before.connections], [4, 0]);
    assert.deepEqual(await world.holding(CANARY), [], 'the person nowhere in the core, nor in what the masker sent it');
    assert.ok(world.ner.calls.some((call) => call.texts.some((text) => text.includes(`did ${CANARY} sign`))), 'the positive control: the question read at the edge');
});

// @lesson -- red with the rows in clear left masked (services/masker/src/edge/work.ts), or rendered by the core: the person's name in what
// the core sent the masker; and with the registry's values read for the rendering (services/core/src/repositories/passageSearch.ts,
// searchInClearStatement): a read of core.entity_values in the search's statement, which no rendering opens.
test('@lesson curl asks rows in clear at the edge: the masker renders them in its TLS, each row masked as stored and beside its tag the name its own writing gave it; presentation tls_clear, each family\'s exit; the same two calls, statements and round trips as masked rows, the registry\'s values read by none; one audit line, its counts; the person nowhere in the core nor in what it sent the masker', WAITS, async (t) => {
    const { world, bearer } = await withThePage(t);
    const { person } = await passageOf(world);
    assert.equal((await search(world, bearer, { question: QUESTION, spaces: [SPACE], consent: { mode: 'clear' } })).status, 200);
    await world.h.scratch.sql`DELETE FROM core.audit_logs WHERE action = 'served_in_clear'`;
    world.calls.length = 0;
    world.answers.length = 0;
    world.h.log.clear();
    const before = world.h.relay!.counts();
    const found = await world.curl('POST', SEARCH, { bearer, body: { question: QUESTION, spaces: [SPACE], consent: { mode: 'clear' } } });
    const after = world.h.relay!.counts();
    assert.equal(found.status, 200, found.text);
    const rows = JSON.parse(found.text) as Rows;
    assert.deepEqual(rows.presentation, { requested: 'tls_clear', effective: 'tls_clear', families: familyExits({ forbidden: [], key: null, app: null, host: null }) });
    assert.equal(rows.data[0]!.text, `${person} signed the lease of the Kelmarsh depot.`, 'the row masked as stored, its tag kept');
    assert.deepEqual(rows.data[0]!.values, [{ tag: person, value: CANARY }], 'beside it, its value by the page\'s own write');
    assert.equal(Object.hasOwn(rows.data[0]!, 'briefValues'), rows.data[0]!.brief !== null, 'a brief\'s values where the row holds a brief');
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/search-admission', '/v1/edge/search']);
    assert.deepEqual(searchCall(world).body.clear, EXIT_FAMILIES, 'the families the admission let out, asked of the core');
    const sent = world.statements();
    assert.equal(sent.length, 2, sent.join('\n'));
    assert.match(sent[1]!, /"dense_index_0"[\s\S]*"levels" as \(SELECT[\s\S]*core\.exit_switches[\s\S]*core\.family_tier3_dictionaries[\s\S]*INSERT INTO core\.audit_logs/, 'the rows, their writings and levels, and the audit line, in the search\'s one statement');
    assert.doesNotMatch(sent[1]!, /core\.entity_values/u, 'no registry value read: a name renders by its pages\' writings alone');
    assert.deepEqual([after.roundTrips - before.roundTrips, after.connections - before.connections], [4, 0], 'the round trips of masked rows');
    const lines = await world.h.scratch.sql<Array<{ actor_kind: string; actor_id: string; target_collection: string; target_doc_path: string; after_state: string; life: boolean }>>`
        SELECT actor_kind, actor_id, target_collection, target_doc_path, after_state, expires_at = occurred_at + interval '365 days' AS life FROM core.audit_logs WHERE action = 'served_in_clear'`;
    assert.deepEqual([...lines], [{ actor_kind: 'subject', actor_id: SUBJECT, target_collection: 'search', target_doc_path: 'edge-rest:rows', after_state: `rows ${rows.data.length} writings ${rows.data[0]!.brief === null ? 1 : 2} results 0`, life: true }]);
    assert.deepEqual(await world.holding(CANARY), [], 'the person nowhere in the core, nor in what it sent the masker, nor in what the masker sent it');
    assert.ok(world.answers.some((answer) => answer.path === '/v1/edge/search' && answer.body.toString('utf8').includes('"writings"')), 'the positive control: the material came, sealed');
    // A family switched off at the project: its tag stays a tag, its reason beside it; asked masked, the same bytes as asked by none, no audit line.
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'PERSON', 'forbidden')`;
    const switched = (await search(world, bearer, { question: QUESTION, spaces: [SPACE], consent: { mode: 'clear' } })).body as Rows;
    const told = switched.presentation as { readonly families: Record<string, unknown> };
    assert.deepEqual([told.families.PERSON, told.families.EMAIL, switched.data[0]!.values], [{ exit: 'forbidden', by: ['project'] }, { exit: 'on_request' }, [{ tag: person, reason: 'not_output' }]]);
    await world.h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = ${PROJECT}`;
    await world.h.scratch.sql`DELETE FROM core.audit_logs WHERE action = 'served_in_clear'`;
    const unsaid = await search(world, bearer, { question: QUESTION, spaces: [SPACE] });
    const named = await search(world, bearer, { question: QUESTION, spaces: [SPACE], want: 'rows', consent: { mode: 'masked' } });
    assert.deepEqual([unsaid.status, named.status, named.text], [200, 200, unsaid.text], 'rows, masked: the same bytes');
    assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.audit_logs WHERE action = 'served_in_clear'`).length, 0, 'no audit line for a masked request');
});

// @lesson -- red with the edge refusing an answer (services/masker/src/edge/work.ts, edgeSearch): no client that does not seal can ask
// one, and the hosted MCP's search answers rows alone.
test('@lesson an answer at the edge: the same two calls to the core, the second asking it with the continuation the masker sealed for the request -- the phase answer, the Spaces admitted, the question masked, the subject, the credential\'s digest, the first Space\'s epoch, the ticket\'s hash --; the direct answer one completion of the masker\'s under that continuation and the masked question, carrying what the admission read, one chat call, the core\'s line counting both, the rows\' two statements and none more; the direct answer beside the rows, masked, the name the model wrote in clear masked by the masker as the page\'s before the core reads it; the person nowhere in the core nor in what the model read', WAITS, async (t) => {
    const { world, bearer } = await withThePage(t);
    const passage = await passageOf(world);
    // The model writes the person's name in clear, which the masker masks before the core reads a word of the answer.
    scripted(world, { direct: directWritten(`${CANARY} signed the lease.`, [1]) });
    let admitted: unknown = null;
    world.hooks.afterAdmitSearch = (answer) => { admitted = answer.ok ? answer.value : null; return answer; };
    world.calls.length = 0;
    const detected = world.ner.calls.length;
    const answered = await search(world, bearer, { question: QUESTION, spaces: [SPACE], want: 'answer' });
    assert.equal(answered.status, 200, answered.text);
    assert.equal(world.ner.calls.length - detected, 2, 'the NER read the question at the edge, then the answer\'s text in its completion');
    const body = answered.body as Rows;
    assert.deepEqual(Object.keys(body).sort(), ['answer', 'data', 'partial', 'presentation']);
    assert.deepEqual(body.answer, {
        want: 'answer', text: `${passage.person} signed the lease.`, stated: true, from: 'memory', complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }], reasoned: false, steps: 0,
        restsOn: [{ documentId: passage.document_id, ordinal: passage.ordinal }], handles: [],
    });
    assert.deepEqual(body.presentation, { requested: 'masked', effective: 'masked' });
    assert.match(String(body.data[0]?.text), /^\[PERSON_[0-9a-f]{16}\] signed the lease of the Kelmarsh depot\.$/u, 'the rows beside it, masked as stored');
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/search-admission', '/v1/edge/search'], 'two calls, as for rows');
    assert.deepEqual(world.model.attempts.map((a) => a.purpose), ['answer'], 'one chat call, the direct answer\'s');
    assert.deepEqual(completions(world), [['completion', 'answered', 'answer']], 'one completion of the masker\'s, which made that call');
    assert.deepEqual([searchLine(world)?.maskerCalls, searchLine(world)?.modelCalls], [1, 2], 'the core\'s line: the completion; the question\'s vector and the chat call');
    const { body: asked, ticket } = searchCall(world);
    assert.equal(asked.want, 'answer');
    const { roots, knownIdentities, vetoes, registryGeneration } = admitted as { roots: unknown; knownIdentities: unknown; vetoes: unknown; registryGeneration: unknown };
    assert.deepEqual(asked.carry, { roots, knownIdentities, vetoes }, 'what the admission handed the masker, carried back');
    const sent = world.coreCalls[0]!.request as CompletionRequest;
    assert.deepEqual([sent.request, sent.workspace, sent.space, sent.roots, sent.knownIdentities, sent.vetoes, sent.registryGeneration, sent.catalog],
        [{ continuation: asked.continuation, question: asked.question }, PROJECT, SPACE, roots, knownIdentities, vetoes, registryGeneration, null], 'the completion: what the core received');
    const claims = JSON.parse(Buffer.from(ticket.split('.')[1] ?? '', 'base64url').toString('utf8')) as { rg?: unknown };
    assert.equal(claims.rg, registryGeneration, 'the generation the admission read, its ticket\'s, which the masker never opens');
    const opened = openContinuation(asked.continuation, (kid) => world.masker.custody.continuationKey(kid), world.h.clock.now(), { op: 'search', ph: 'answer' });
    assert.ok(opened.ok, JSON.stringify(opened));
    const bound = opened.body;
    assert.deepEqual([bound.ws, bound.sp, bound.sub, bound.sid, bound.epoch, bound.consent, bound.qd, bound.rpk_fp, bound.reason],
        [PROJECT, [SPACE], SUBJECT, sha256(bearer), 0, { mode: 'masked' }, questionDigest(String(asked.question)), undefined, undefined]);
    assert.match(bound.mid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u, 'a message id of an envelope\'s form');
    assert.ok(world.model.attempts.every((a) => !a.prompt.includes('Zorabel') && !a.prompt.includes('Nuvvik')), 'the model read no clear name');
    // Asked in clear, the answer masked as stored and its value beside its tag, read in one statement more, after its model.
    world.h.log.clear();
    assert.equal((await search(world, bearer, { question: QUESTION, spaces: [SPACE], want: 'answer' })).status, 200);
    const statements = world.statements().length;
    assert.equal(statements, 2, 'the admission\'s and the search\'s, which read the rows\' source: the completion reads none');
    world.h.log.clear();
    const clear = await search(world, bearer, { question: QUESTION, spaces: [SPACE], want: 'answer', consent: { mode: 'clear' } });
    assert.deepEqual([clear.status, (clear.body as Rows).answer?.text, (clear.body as Rows).answer?.values, (clear.body as Rows).presentation],
        [200, `${passage.person} signed the lease.`, [{ tag: passage.person, value: CANARY }], RENDERED], clear.text);
    assert.equal(world.statements().length, statements + 1, 'one statement more than the same answer masked');
    assert.deepEqual(await world.holding(CANARY), [], 'the person nowhere in the core, nor in what the masker sent it');
});

// @lesson -- red with the edge sealing no continuation (services/masker/src/edge/work.ts): an agent's completion at the core has none to
// present; with its search or its completions at another generation than its admission's (services/core/src/http/edgeSearchRoutes.ts);
// and with a step's call read before the masker masks it (services/masker/src/calls/completion.ts): a name the model wrote, in clear.
// @lesson -- red with the core's next step dropped at the edge (services/masker/src/edge/work.ts, passedOn): an answer whose model does not
// answer, or cannot, reaches an agent at the edge as a bare 503 or 500, nothing saying to ask again or to ask for the rows alone.
test('@lesson an answer whose model did not answer is 503 unavailable at the edge, one whose model\'s quota is spent the same with who renews it, one whose model cannot answer 503 answer_unavailable, each with the core\'s next step as the core wrote it, in its action and its text: ask again after the wait, or ask for the rows alone', WAITS, async (t) => {
    const { world, bearer } = await withThePage(t);
    for (const [outcome, code, detail, action] of [[{ fail: 'server_error' }, 'unavailable', ANSWER_MODEL_WAIT, 'retry'], [{ defer: null }, 'unavailable', QUOTA_SPENT, 'retry'], [{ misconfigured: 'invalid_api_key' }, 'answer_unavailable', ANSWER_DOWN, 'ask_rows']] as const) {
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? outcome : undefined);
        const answered = await search(world, bearer, { question: QUESTION, spaces: [SPACE], want: 'answer' });
        const body = answered.body as { code?: unknown; detail?: unknown; action?: unknown };
        assert.deepEqual([answered.status, body.code, body.detail, body.action], [503, code, detail, action], answered.text);
        if (action !== 'ask_rows') continue;
        const rows = await search(world, bearer, { question: QUESTION, spaces: [SPACE], want: 'rows' });
        assert.deepEqual([rows.status, (rows.body as { data?: readonly unknown[] }).data?.length], [200, 1], `asked for the rows alone, its model still down: ${rows.text}`);
    }
});

test('@lesson a reason at the edge: the agent from its first step at the core, each step a completion of the masker\'s under the very continuation the masker sealed at the edge, its budget the agent\'s step\'s past the rows\' deadline; its search\'s words, a name the model wrote in clear, masked by the masker before the core reads them; its statements and its completions at the generation its admission read; the core\'s line counting each completion and each model call; a continuation changed on its way refused by the masker at the first step, capability_unauthentic, before any model call: answer_unavailable, the rows alone its next step, the check never named', WAITS, async (t) => {
    const { world, bearer } = await withThePage(t);
    const passage = await passageOf(world);
    const steps = [callWritten('search', { query: `the lease ${CANARY} signed` }), answerWritten(`${passage.person} signed the lease.`, [1])];
    scripted(world, { steps });
    // A generation its admission reads, and one more published between the edge's two calls.
    const publish = () => world.h.database.db.transaction((tx) => publishGeneration(tx, PROJECT, []));
    const admitted = await publish();
    world.hooks.afterAdmitSearch = async (answer) => { await publish(); return answer; };
    world.calls.length = 0;
    world.h.log.clear();
    const detected = world.ner.calls.length;
    const reasoned = await search(world, bearer, { question: QUESTION, spaces: [SPACE], want: 'reason' });
    world.hooks.afterAdmitSearch = undefined;
    assert.equal(reasoned.status, 200, reasoned.text);
    const answer = (reasoned.body as Rows).answer!;
    // Its answer rests on searches alone: partial, it goes back once, and given again it is taken.
    assert.deepEqual([answer.want, answer.reasoned, answer.stated, answer.steps, answer.complete], ['reason', true, true, 3, false]);
    assert.deepEqual(world.model.attempts.map((a) => a.purpose), ['reason', 'reason', 'reason'], 'the agent from its first step: no direct answer');
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/search-admission', '/v1/edge/search'], 'two calls of the masker\'s to the core, as for rows');
    // A completion a step -- the search's call, the answer sent back, the answer taken --, the search's words masked by the first; the NER
    // reads the question at the edge, then each step's text in its completion.
    assert.deepEqual(completions(world), [['completion', 'answered', 'reason'], ['completion', 'answered', 'reason'], ['completion', 'answered', 'reason']]);
    assert.equal(world.ner.calls.length - detected, 4, 'the question, then a text a step');
    const line = searchLine(world);
    assert.deepEqual([line?.maskerCalls, line?.modelCalls, line?.steps, line?.toolCalls], [3, 5, 3, 1], 'the core\'s line: three completions; the question\'s and the search\'s vectors, three chat calls');
    const { body: asked } = searchCall(world);
    const sent = world.coreCalls.map((call) => call.request as CompletionRequest);
    assert.deepEqual(sent.map((request) => request.request), sent.map(() => ({ continuation: asked.continuation, question: asked.question })), 'the continuation the core received, the masker\'s');
    // The search's call as its model wrote it, which the next step's prompt repeats where the core placed it: the core ran it masked as the page's.
    assert.ok(world.model.attempts[1]!.prompt.includes(`Your call: ${JSON.stringify({ tool: 'search', query: `the lease ${CANARY} signed` })}`), world.model.attempts[1]!.prompt);
    assert.ok(sent.every((request) => !request.model.prompt.includes(CANARY)), 'the name in no prompt the core composed');
    // The rows' statement and the agent's search each expand the person by the admission's generation, and each completion names it.
    const expandedAt = world.h.log.logged().filter(({ statement }) => /bm25/u.test(statement)).map(({ statement, detail }) => {
        const at = /\$(\d+)::pg_catalog\.int8/u.exec(statement)?.[1];
        return at === undefined ? null : Number(new RegExp(`\\$${at} = '(\\d+)'`, 'u').exec(detail)?.[1]);
    });
    assert.deepEqual([expandedAt, sent.map((request) => request.registryGeneration)], [[admitted, admitted], [admitted, admitted, admitted]], 'the admission\'s, never the one published after it');
    assert.deepEqual(world.coreCalls.map((call) => call.budgetMs), [AGENT_STEP_MS, AGENT_STEP_MS, AGENT_STEP_MS], 'each step\'s budget the agent\'s step\'s');
    assert.ok(AGENT_STEP_MS > REQUEST_DEADLINE_MS && AGENT_STEP_MS < ANSWER_REQUEST_MS, 'past the rows\' 20 s, within the answer\'s deadline at the core');
    // The continuation changed on its way, its ciphertext's first character (six bits of data, never a padding's): the masker refuses it
    // at the agent's first step, before its model is asked, a defect of the core's: answer_unavailable, the rows alone the next step, in the
    // action and the text, its reason the core's line's alone.
    world.hooks.beforeSearch = (request) => {
        const parts = String(request.body.continuation).split('.');
        parts[2] = `${parts[2]!.startsWith('A') ? 'B' : 'A'}${parts[2]!.slice(1)}`;
        return { ticket: request.ticket, body: { ...request.body, continuation: parts.join('.') } };
    };
    scripted(world, { steps });
    world.coreCalls.length = 0;
    const attempts = world.model.attempts.length;
    const forged = await search(world, bearer, { question: QUESTION, spaces: [SPACE], want: 'reason' });
    const refused = forged.body as { code?: string; action?: string; detail?: string };
    assert.deepEqual([forged.status, refused.code, refused.action, refused.detail], [503, 'answer_unavailable', 'ask_rows', ANSWER_DOWN], forged.text);
    assert.ok(!forged.text.includes('capability'), 'the check that refused it is never named');
    assert.deepEqual([completions(world), world.model.attempts.length - attempts], [[['completion', 'capability_unauthentic', 'reason']], 0], 'refused by the masker, no model asked');
    assert.deepEqual(await world.holding(CANARY), [], 'the person nowhere in the core');
});

test('@lesson the edge\'s deadlines: rows keep the request\'s 25 s and a call\'s 10 s; an answer moves the request\'s to the answer\'s, ANSWER_REQUEST_MS past the rows\', and its search\'s call to a call\'s and the answer\'s, the masker\'s server holding the core\'s completion of it to the direct answer\'s budget; the ticket outlives either', WAITS, async (t) => {
    const { world, bearer } = await withThePage(t);
    assert.deepEqual([EDGE_ANSWER_DEADLINE_MS, CORE_ANSWER_CALL_DEADLINE_MS], [EDGE_DEADLINE_MS + ANSWER_REQUEST_MS, CORE_CALL_DEADLINE_MS + ANSWER_REQUEST_MS]);
    assert.ok(TICKET_LIFETIME_SECONDS * 1000 > EDGE_ANSWER_DEADLINE_MS, 'a ticket lives past an answer\'s request at the edge');
    // What the edge arms, in order: the connection's first request, the request's deadline, then each call's to the core; and the
    // masker's server, on the same timer, each call of the core's at the budget the core gave it.
    world.timer.arms.length = 0;
    assert.equal((await search(world, bearer, { question: QUESTION, spaces: [SPACE] })).status, 200);
    assert.deepEqual(world.timer.arms, [FIRST_REQUEST_MS, EDGE_DEADLINE_MS, CORE_CALL_DEADLINE_MS, CORE_CALL_DEADLINE_MS], 'rows: the request\'s and a call\'s, no completion');
    const passage = await passageOf(world);
    scripted(world, { direct: directWritten(`${passage.person} signed the lease.`, [1]) });
    world.timer.arms.length = 0;
    assert.equal((await search(world, bearer, { question: QUESTION, spaces: [SPACE], want: 'answer' })).status, 200);
    const [first, request, moved, admission, searched, ...more] = world.timer.arms;
    assert.deepEqual([first, request, admission, searched, more], [FIRST_REQUEST_MS, EDGE_DEADLINE_MS, CORE_CALL_DEADLINE_MS, CORE_ANSWER_CALL_DEADLINE_MS, [ANSWER_CALL_MS]], JSON.stringify(world.timer.arms));
    assert.ok(moved! > EDGE_DEADLINE_MS && moved! <= EDGE_ANSWER_DEADLINE_MS, `the request's deadline moved once, to the answer's from its arrival: ${moved}`);
});

// @lesson -- red with `self` among the edge's members (services/masker/src/edge/request.ts): a name the asker wrote in clear reaches the
// masking as the asker's own, and "my" is masked as that name's tag.
test('@lesson a search naming `self` at the edge is refused by its place among the body\'s members before the core is asked and before any masking: 400 invalid_request, unrecognized_keys; without it "Where is my lease?" reaches the core with "my" as written', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const read = world.ner.calls.length;
    world.calls.length = 0;
    const named = await search(world, bearer, { question: 'Where is my lease?', spaces: [SPACE], self: CANARY, consent: { mode: 'clear' } });
    assert.deepEqual([named.status, (named.body as { code: string }).code, (named.body as { issues?: unknown }).issues],
        [400, 'invalid_request', [{ path: '', code: 'unrecognized_keys', position: 2, message: 'the member at place 2, from 0, is none the object declares' }]], named.text);
    assert.deepEqual([world.calls.length, world.ner.calls.length - read], [0, 0], 'no call to the core, the model never asked');
    const asked = await search(world, bearer, { question: 'Where is my lease?', spaces: [SPACE] });
    assert.equal(asked.status, 200, asked.text);
    const sent = world.calls.find((call) => call.path === '/v1/edge/search')?.body.toString('utf8') ?? '';
    assert.ok(sent.includes('"Where is my lease?"'), `the masked question the core searched: ${sent}`);
});

// @lesson -- red with the edge answering a field off the search's list as its whole payload (services/masker/src/edge/request.ts): the
// client hears of no member, where a client with an SDK hears of `fields`.
test('@lesson a search\'s field at the edge that is a name, an amount or a padded name is refused by its member before the core is asked and before any masking: 400 invalid_request, /fields, never the value', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    for (const text of ['Tessa Coppervale', '12,500.00 EUR', 'TessaCoppervale'.padEnd(43, 'A')]) {
        const read = world.ner.calls.length;
        world.calls.length = 0;
        const named = await search(world, bearer, { question: 'Where is my lease?', spaces: [SPACE], fields: ['text', text] });
        assert.deepEqual([named.status, (named.body as { issues?: unknown }).issues, world.calls.length, world.ner.calls.length - read], [400, [{ path: '/fields', code: 'payload_invalid' }], 0, 0], text);
        assert.ok(!named.text.includes(text) && !world.maskerLines.join('\n').includes('Coppervale') && !standsWhole(world.maskerLines.join('\n'), '500.00'), `${text}: in no answer nor line`);
    }
});

test('@lesson a Space the subject may not read refuses the whole search at the edge: 403 not_a_member by its position and never its name, the admission alone asked, the question never masked; the readable Space alone the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    await world.h.scratch.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SPACE_SHUT}, 'A Space of others')`;
    const { bearer } = await world.child();
    const read = world.ner.calls.length;
    const shut = await search(world, bearer, { question: QUESTION, spaces: [SPACE, SPACE_SHUT] });
    assert.deepEqual([shut.status, (shut.body as { code: string }).code, (shut.body as { spacePositions?: number[] }).spacePositions], [403, 'not_a_member', [1]], shut.text);
    assert.ok(!shut.text.includes(SPACE_SHUT), shut.text);
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/search-admission'], 'the admission alone');
    assert.equal(world.ner.calls.length, read, 'nothing masked');
    assert.equal((await search(world, bearer, { question: QUESTION, spaces: [SPACE] })).status, 200, 'the control');
});

test('@lesson a dead credential at the edge\'s search: 401 with its challenge and invalid_token, the admission\'s one call; a bound one and none 401 before any call; a body of another grammar 400 invalid_request before any call', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer, mother } = await world.child();
    const dead = await search(world, `gbe_TEST${'A'.repeat(39)}`, { question: QUESTION, spaces: [SPACE] });
    assert.deepEqual([dead.status, (dead.body as { code: string }).code, dead.headers['www-authenticate']], [401, 'unauthorized', 'Bearer error="invalid_token"'], dead.text);
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/search-admission']);
    world.calls.length = 0;
    for (const [what, credential, code] of [['a bound one', mother, 'bound_credential_requires_request_proof'], ['none', undefined, 'unauthorized']] as const) {
        const refused = await search(world, credential, { question: QUESTION, spaces: [SPACE] });
        assert.deepEqual([refused.status, (refused.body as { code: string }).code, refused.headers['www-authenticate']], [401, code, 'Bearer'], what);
    }
    const bodies: Array<[string, unknown]> = [
        ['no Spaces', { question: QUESTION }], ['a member the search does not name', { question: QUESTION, spaces: [SPACE], memoryId: newMemoryId() }],
        ['a consent of no mode', { question: QUESTION, spaces: [SPACE], consent: { mode: 'rehydrated' } }], ['an empty question', { question: '', spaces: [SPACE] }],
        ['a field the search does not serve', { question: QUESTION, spaces: [SPACE], fields: ['memoryId'] }],
    ];
    for (const [what, body] of bodies) {
        const refused = await search(world, bearer, body);
        assert.deepEqual([refused.status, (refused.body as { code: string }).code], [400, 'invalid_request'], `${what}: ${refused.text}`);
    }
    assert.equal(world.calls.length, 0, 'no call to the core');
});

test('@lesson the edge\'s question holds the content\'s bound as a sealed question does, one pipeline: one unit past it 413 content_too_long, the model never asked, the admission alone and no search; at the bound it is masked and searched', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.child();
    const read = world.ner.calls.length;
    const past = await search(world, bearer, { question: `${'a'.repeat(MAX_CONTENT_UNITS - 1)}??`, spaces: [SPACE] });
    assert.deepEqual([past.status, (past.body as { code: string }).code], [413, 'content_too_long'], past.text);
    assert.equal(world.ner.calls.length, read, 'the model never asked');
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/search-admission'], 'the admission alone');
    world.calls.length = 0;
    const at = await search(world, bearer, { question: `${'a'.repeat(MAX_CONTENT_UNITS - 1)}?`, spaces: [SPACE] });
    assert.equal(at.status, 200, at.text);
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/search-admission', '/v1/edge/search'], 'the control: masked and searched');
});

// @lesson -- red with an answer beyond the memory taken as the memory's (services/core/src/answer/agent.ts): a client of the edge reads what
// the model knows as what the documents state.
test('@lesson an answer beyond the memory at the edge: the agent\'s model answers from what it knows, its member as the core wrote it -- false as stated, the model\'s text masked, the person\'s name the user\'s data its tag, on no row, never complete', WAITS, async (t) => {
    const { world, bearer } = await withThePage(t);
    const passage = await passageOf(world);
    const known = (name: string) => `From what I know, ${name} leases depots; the memory does not hold it.`;
    scripted(world, { steps: [answerWritten(known(CANARY), [], 'knowledge')] });
    const reasoned = await search(world, bearer, { question: QUESTION, spaces: [SPACE], want: 'reason' });
    assert.equal(reasoned.status, 200, reasoned.text);
    assert.deepEqual((reasoned.body as Rows).answer,
        { want: 'reason', text: known(passage.person), stated: false, from: 'knowledge', complete: false, partialReads: [], reasoned: true, steps: 10, restsOn: [], handles: [] });
    assert.ok(!reasoned.text.includes(CANARY), 'the name in no reply');
});
