// The remember tool of a chat's turn on the real path (services/core/src/http/turnRoute.ts, services/masker/src/calls/facts.ts): our model,
// the chat model's double through the masker's completion, writes each fact in its answer, in its speaker's voice; the masker masks it as
// her write, in the call that masks the answer; the turn's write writes it as a memory of one page, bound to its turn, published to the
// Space's members or kept to its asker; the worker runs its stages. What a turn remembers, who reads it, what it costs, and what the reply
// says of it: off the record, after an agent's text -- what an agent wrote that a prompt of its model held, a row, a brief its first
// context listed, a type its catalog showed, a tool's reply, or an agent's turn, never a turn of rows nor a document no prompt showed --,
// in a private conversation, under a credential that may not write, the Space's epoch moved; a fact its masking left a name in clear in
// never written, and none in the agent's first context. Invented names only.

import { test, type TestContext } from 'node:test';
import { heldWaits } from '../../services/core/src/repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { spacePublicationOf } from '../../packages/kernel-authorization/src/index.ts';
import type { CompletionAnswer, RememberedFact, TurnMaskAnswer, TurnMaskRequest } from '../../packages/masker-wire/src/index.ts';
import { callWritten, chatWritten, factsWritten, type WrittenFact } from '../../packages/masker-wire/src/testing/steps.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble } from '../../packages/model-client/src/testing/transport.ts';
import { REMEMBER_RULES } from '../../services/core/src/answer/prompts.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { STAGE_RECORD } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { eraseDocument } from '../../services/core/src/repositories/storeErasure.ts';
import { worldStageAnswer } from './testing/worker.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld, spaceOf, type SealedWorld } from './testing/world.ts';
import { documentAtThirdStage } from '../tests/testing/recordDocument.ts';
import { reachedBy } from '../../services/core/src/repositories/testing/stageWorld.ts';

const WAITS = { timeout: 180_000 };
const PERSON_NAME = 'Wendeline Okkerby';
const SISTER = 'Ilse Varnholt';
const PAGE = `${PERSON_NAME} paid the harbour fee of 1,200 EUR to Brackwater Moorings on 3 March 2025.`;
const TURN = `${PERSON_NAME} told me her sister ${SISTER} moves to Odense in May. Remember that.`;
const ner = () => nerDouble({ names: [
    { surface: PERSON_NAME, category: 'person' }, { surface: SISTER, category: 'person' }, { surface: 'Brackwater Moorings', category: 'organization' },
    { surface: 'Odense', category: 'city' },
] });

type Memory = {
    readonly offered: boolean; readonly offRecord?: true;
    readonly remembered: ReadonlyArray<{
        readonly memoryId: string; readonly text: string; readonly published: boolean; readonly readers: string; readonly keptPrivate?: string; readonly ifPublished?: string;
        readonly replaces?: { readonly document: string; readonly because: string }; readonly replacement?: string;
    }>;
    readonly publication?: {
        readonly memoryId: string; readonly from: string; readonly text: string; readonly readers: string;
        readonly replaces?: { readonly document: string; readonly because: string }; readonly replacement?: string;
    };
    readonly notKept?: ReadonlyArray<{ readonly place: number; readonly why: string; readonly text?: string }>;
    readonly forget?: ReadonlyArray<{ readonly id: string; readonly text: string; readonly forgetBy: string }>;
};

/** A world with the page ingested and its stages run, a member's session, and the tags the masker gives the turn's names. */
async function world_(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.settled();
    const tag = (type: 'PERSON' | 'LOCATION', surface: string) => `[${type}_${world.identityOfName(type, surface)}]`;
    return { world, session, worker, person: tag('PERSON', PERSON_NAME), sister: tag('PERSON', SISTER), place: tag('LOCATION', 'Odense') };
}

/** A fact as the double writes it: resting on its own words, said as written unless the runs it names are given, and the memory it replaces. */
type Fact = { readonly fact: string; readonly said?: readonly string[]; readonly replaces?: { readonly document: string; readonly because: 'changed' | 'wrong' } };
const written = (remember: readonly Fact[]) => factsWritten(remember.map((f) => ({ fact: f.fact, said: f.said ?? [f.fact], replaces: f.replaces ?? null })));

/** The chat model's double: the direct answer the rows state, with the facts and the ids asked forgotten it is given, every call. */
const answering = (world: SealedWorld, remember: readonly Fact[], forget: readonly string[] = []) => {
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [1], written(remember), forget)) } : undefined);
};

const memoryOf = (result: Record<string, unknown> | null) => result!.memory as Memory;
const bindings = async (world: SealedWorld) => [...await world.h.scratch.sql<Array<{
    memory_id: string; conversation_id: string | null; turn_message: string | null; published_from: string | null; published_by_kind: string | null; published_by_id: string | null;
}>>`SELECT memory_id, conversation_id, turn_message, published_from, published_by_kind, published_by_id FROM core.memory_ids WHERE conversation_id IS NOT NULL ORDER BY memory_id`];
const documentOf = async (world: SealedWorld, memoryId: string) => (await world.h.scratch.sql<Array<{ speaker: string; source: string; published: boolean }>>`
    SELECT speaker, source, space_publication IS NOT NULL AS published FROM core.documents WHERE source_doc = ${`mem_${memoryId}`}`)[0];
/** The memory a fact's write replaces, as its job keeps it and, once its first stage committed, its document: none where it bound none. */
const replacedOnJob = async (world: SealedWorld, memoryId: string) => ({ ...(await world.h.scratch.sql`SELECT replaces_document AS document, replaces_version AS version,
    replaces_because AS because FROM core.ingest_jobs WHERE memory_id = ${memoryId} AND kind = 'page'`)[0] });
const replacedOnDocument = async (world: SealedWorld, memoryId: string) => ({ ...(await world.h.scratch.sql`SELECT replaces_document AS document, replaces_version AS version,
    replaces_because AS because FROM core.documents WHERE source_doc = ${`mem_${memoryId}`}`)[0] });

test('@lesson a fact said and remembered: its speaker\'s, in her voice, masked as her write, a memory of one page bound to its turn, published to the members, its stages run; no model or masker call more than a turn that remembers nothing; our model\'s answer no memory; no name in the core', WAITS, async (t) => {
    const { world, session, worker, person, sister, place } = await world_(t);
    const conversationId = await world.conversation(session);
    answering(world, []);
    const plain = { ...world.calls, attempts: world.model.attempts.length };
    assert.equal((await world.chatted(session, conversationId, { text: `What did ${PERSON_NAME} pay?` })).answer.status, 200);
    const once = { completion: world.calls.completion - plain.completion, turn: world.calls.turn - plain.turn, attempts: world.model.attempts.length - plain.attempts };
    const fact = `${person} told me her sister ${sister} moves to ${place} in May.`;
    answering(world, [{ fact }]);
    const before = { ...world.calls, attempts: world.model.attempts.length };
    const asked = await world.chatted(session, conversationId, { text: TURN });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    assert.deepEqual({ completion: world.calls.completion - before.completion, turn: world.calls.turn - before.turn, attempts: world.model.attempts.length - before.attempts }, once,
        'no model call and no masker call more than a turn that remembers nothing');
    assert.ok(world.model.attempts.at(-1)!.prompt.includes(REMEMBER_RULES), 'the tool offered in the prompt');
    const memory = memoryOf(asked.result);
    assert.equal(memory.offered, true);
    assert.equal(memory.remembered.length, 1);
    const [kept] = memory.remembered;
    assert.match(kept!.memoryId, /^[89a-f][0-9a-f]{31}$/u, 'an id of the core\'s reserved form');
    assert.deepEqual([kept!.text, kept!.published, kept!.readers], [fact, true, 'members'], 'as written, published to the Space\'s members');
    assert.deepEqual(await bindings(world), [{ memory_id: kept!.memoryId, conversation_id: conversationId, turn_message: asked.message, published_from: null, published_by_kind: null, published_by_id: null }],
        'its id bound to its conversation and its turn');
    const [{ memories }] = await world.h.scratch.sql<Array<{ memories: number }>>`SELECT count(*)::int AS memories FROM core.documents WHERE source_doc LIKE 'mem_%'`;
    assert.equal(memories, 1 + 1, 'the page and the one fact: no answer of our model is a memory');
    await worker.settled();
    const [{ passages }] = await world.h.scratch.sql<Array<{ passages: number }>>`
        SELECT count(*)::int AS passages FROM core.passages p JOIN core.documents d ON d.project_id = p.project_id AND d.document_id = p.document_id WHERE d.source_doc = ${`mem_${kept!.memoryId}`}`;
    assert.ok(passages >= 1, 'the worker ran its stages');
    assert.deepEqual(await documentOf(world, kept!.memoryId), { speaker: 'person', source: 'said', published: true }, 'its speaker\'s, said, published');
    for (const name of [SISTER, 'Odense']) assert.deepEqual(await world.holding(name), [], `${name}: no name in the core`);
    const again = await world.chatted(session, conversationId, { text: TURN }, { message: asked.message, idempotencyKey: asked.idempotencyKey });
    assert.deepEqual(memoryOf(again.result), memory, 'asked again with its key, what it remembered as its row keeps it');
    const gesture = await world.chatted(session, conversationId, { text: 'Share it.' }, { want: 'rows', publish: kept!.memoryId });
    assert.deepEqual([gesture.answer.status, gesture.answer.body.issues?.[0]?.code], [400, 'fact_published'], 'a gesture naming a fact published at its birth');
});

// A turn with its speaker's zone: the fact it remembers is written with it -- its receipt's and, once its first stage commits, its
// document's -- and its day is the turn's date there, which its records' relative times are placed on; a turn with none, its UTC day. The
// zone is the one whose day is not UTC's at the instant of the run. @lesson -- red with a turn's facts written with no zone (ingestWrite.ts,
// writeTurnAdmitted; turnRoute.ts, writingOf): its zone none and its day the UTC one.
test('@lesson a fact a turn remembers takes the turn\'s zone: its receipt\'s and its document\'s, its day the turn\'s date there; with none, UTC', WAITS, async (t) => {
    const { world, session, worker, person, sister, place } = await world_(t);
    const conversationId = await world.conversation(session);
    const zone = new Date().getUTCHours() < 11 ? -720 : 840;
    const asked = async (text: string, fact: string, over: { readonly zone?: number }) => {
        answering(world, [{ fact }]);
        const turn = await world.chatted(session, conversationId, { text }, over);
        assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
        assert.equal(memoryOf(turn.result).remembered.length, 1, JSON.stringify(memoryOf(turn.result)));
        return memoryOf(turn.result).remembered[0]!.memoryId;
    };
    const zoned = await asked(TURN, `${person} told me her sister ${sister} moves to ${place} in May.`, { zone });
    const none = await asked(`${SISTER} keeps the boat at the south berth. Remember that.`, `${sister} keeps the boat at the south berth.`, {});
    await worker.settled();
    const kept = async (memoryId: string) => (await world.h.scratch.sql<Array<{ receipt: number | null; zone: number | null; day: string; at: Date }>>`
        SELECT (SELECT r.zone FROM core.document_receipts r WHERE r.project_id = d.project_id AND r.document_id = d.document_id AND r.version = d.version) AS receipt,
            d.zone, d.stated_day::text AS day, d.version_at AS at FROM core.documents d WHERE d.source_doc = ${`mem_${memoryId}`}`)[0]!;
    const dayIn = (at: Date, minutes: number) => new Date(at.getTime() + minutes * 60_000).toISOString().slice(0, 10);
    const [withZone, withNone] = [await kept(zoned), await kept(none)];
    assert.notEqual(dayIn(withZone.at, zone), dayIn(withZone.at, 0), 'the control: a zone whose day is not UTC\'s at its receipt');
    assert.deepEqual(withZone, { receipt: zone, zone, day: dayIn(withZone.at, zone), at: withZone.at }, 'the turn\'s zone, and its day there');
    assert.deepEqual(withNone, { receipt: null, zone: null, day: dayIn(withNone.at, 0), at: withNone.at }, 'none: its UTC day');
});

// @lesson -- red without a fact's replacement carried from the model (packages/masker-wire, the remember tool's schema and RememberedFact;
// the masker's rememberOf), written with its fact (turnRoute.ts, the fact's request) or said in the reply and kept on the answer's row
// (maskedIngest.ts, withReplacements): the correction replaced nothing, or the person read no word of it; red with a turn refused for a
// document no memory its model named, or a fact beside them that names none given a word of it on the answer's row (fact_replacements).
test('@lesson a fact that corrects a memory: bound, which the reply says beside it and the answer\'s row keeps; one that names a document no memory kept, not bound, the turn whole; one that names none, as the reply says it', WAITS, async (t) => {
    const { world, session, worker, person, sister, place } = await world_(t);
    assert.equal((await world.ingest(session, 'TEST The harbour fee was paid.', { provenance: { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '1', docType: 'pdf' } })).status, 202);
    const conversationId = await world.conversation(session);
    const fact = `${person} told me her sister ${sister} moves to ${place} in May.`;
    answering(world, [{ fact }]);
    const first = await world.chatted(session, conversationId, { text: TURN });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    const [kept] = memoryOf(first.result).remembered;
    await worker.settled();
    const idOf = async (sourceDoc: string) => (await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE source_doc = ${sourceDoc}`)[0]!.document_id;
    const [corrected, page] = [await idOf(`mem_${kept!.memoryId}`), await idOf('pdf_0123456789abcdef')];
    const correction = `${person} told me her sister ${sister} moves to ${place} in June.`;
    const sails = 'She sails in June.';
    const rests = 'She rests in July.';
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [1], [
        { fact: correction, said: [correction], replaces: { document: corrected, because: 'wrong' } }, { fact: sails, said: [sails], replaces: { document: page, because: 'changed' } },
        { fact: rests, said: [rests] },
    ])) } : undefined);
    const second = await world.chatted(session, conversationId, { text: `${PERSON_NAME} told me her sister ${SISTER} moves to Odense in June. ${sails} ${rests} Remember that.` });
    assert.equal(second.answer.status, 200, JSON.stringify(second.answer.body));
    const memory = memoryOf(second.result);
    assert.deepEqual(memory.remembered.map((r) => [r.replaces, r.replacement]), [
        [{ document: corrected, because: 'wrong' }, 'bound'], [{ document: page, because: 'changed' }, 'unbound'], [undefined, undefined],
    ]);
    const [row] = await world.h.scratch.sql<Array<{ answer: { memory: unknown } }>>`SELECT answer FROM core.conversation_messages WHERE role = 'answer' ORDER BY position DESC LIMIT 1`;
    assert.deepEqual(row!.answer.memory, memory, 'the answer\'s row keeps what the reply says');
    const jobs = await world.h.scratch.sql<Array<{ memory_id: string; replaces_document: string | null; replaces_because: string | null }>>`
        SELECT memory_id, replaces_document, replaces_because FROM core.ingest_jobs WHERE memory_id IN ${world.h.scratch.sql(memory.remembered.map((r) => r.memoryId))}
        ORDER BY replaces_because DESC NULLS LAST`;
    assert.deepEqual(jobs.map((j) => [j.replaces_document, j.replaces_because]), [[corrected, 'wrong'], [null, 'changed'], [null, null]]);
});

// @lesson -- red with a fact's id as its thread lists it kept refused as a replacement (packages/masker-wire, isShownReplacement; the masker's
// rememberOf), left out of the ids shown or at another version than its one (turnRoute.ts, shownOf), or read by no source or at its visible
// version (storeReads.ts, replacedDocuments; maskedIngest.ts, replace_decided): the correction kept beside the fact, replacing nothing.
test('@lesson a fact said, then corrected at the next turn by its id as the thread lists it kept, no row showing it: the correction replaces it, bound at its one version before the fact\'s stages ran and after them, its job and then its document naming the fact\'s document at version 1, its reply and its row saying so', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const conversationId = await world.conversation(session);
    const kept = async (text: string) => {
        answering(world, [{ fact: text }]);
        const asked = await world.chatted(session, conversationId, { text: `${text} Remember that.` });
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
        const fact = memoryOf(asked.result).remembered[0]!.memoryId;
        const [held] = await world.h.scratch.sql<Array<{ document: string }>>`SELECT document_id AS document FROM core.documents WHERE source_doc = ${`mem_${fact}`}`;
        return { fact, document: held!.document };
    };
    const corrected = async (old: { readonly fact: string; readonly document: string }, text: string) => {
        const shown = { listed: false, row: false };
        world.model.script = (attempt) => {
            if (attempt.purpose !== 'answer') return undefined;
            shown.listed ||= attempt.prompt.includes(`Kept, its id ${old.fact}: `);
            shown.row ||= attempt.prompt.includes(`document ${old.document}`) || attempt.prompt.includes(`document ${old.fact}, page`);
            return { text: JSON.stringify(chatWritten('Noted.', [], written([{ fact: text, replaces: { document: old.fact, because: 'wrong' } }]), [], 'knowledge')) };
        };
        const asked = await world.chatted(session, conversationId, { text: `No: ${text} Remember that.` });
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
        assert.ok(shown.listed, 'the control: the thread listed the fact kept, by its id');
        const memory = memoryOf(asked.result);
        assert.deepEqual(memory.remembered.map((r) => [r.text, r.replaces, r.replacement]), [[text, { document: old.fact, because: 'wrong' }, 'bound']], 'by its id, bound');
        const [row] = await world.h.scratch.sql<Array<{ memory: unknown }>>`SELECT answer -> 'memory' AS memory FROM core.conversation_messages
            WHERE conversation_id = ${conversationId} AND role = 'answer' ORDER BY position DESC LIMIT 1`;
        assert.deepEqual(row!.memory, memory, 'the answer\'s row keeps what the reply says');
        const correction = memory.remembered[0]!.memoryId;
        assert.deepEqual(await replacedOnJob(world, correction), { document: old.document, version: 1, because: 'wrong' }, 'its job binds the fact\'s document at its one version');
        return { correction, row: shown.row };
    };
    const version = async (document: string) => (await world.h.scratch.sql<Array<{ version: number }>>`SELECT version FROM core.documents WHERE document_id = ${document}`)[0]!.version;
    // No worker yet: the fact's stages not run, its document at its receipt, no passage of it a row could show.
    const first = await kept('The spare oar rests under the jetty.');
    const before = await corrected(first, 'The spare oar rests in the boathouse.');
    assert.deepEqual([await version(first.document), before.row], [0, false], 'the control: the fact not staged, no row showing it');
    const worker = await world.worker(t);
    await worker.settled();
    assert.deepEqual(await replacedOnDocument(world, before.correction), { document: first.document, version: 1, because: 'wrong' }, 'its first stage copies its job\'s binding');
    // Its stages run: the fact at its one version a reader sees.
    const second = await kept('The gate code is blue.');
    await worker.settled();
    assert.equal(await version(second.document), 1, 'the control: the fact staged');
    const after = await corrected(second, 'The gate code is green.');
    await worker.settled();
    assert.deepEqual(await replacedOnDocument(world, after.correction), { document: second.document, version: 1, because: 'wrong' });
});

// @lesson -- red with a fact's replacement written at no version, or at another than its turn showed (turnRoute.ts, shownOf and the facts'
// writes), or a version moved since refused for a turn's fact (maskedIngest.ts, replace_decided): a memory written again while the model ran
// replaced unseen, or the turn answered 500.
test('@lesson a fact names a row\'s memory its writer writes again while the turn\'s model runs: not bound, the turn whole, 200; named at the version a later turn showed, bound at it', WAITS, async (t) => {
    const { world, session, worker } = await world_(t);
    const [page] = await world.h.scratch.sql<Array<{ document: string; source: string }>>`SELECT document_id AS document, source_doc AS source FROM core.documents`;
    const replaces = { document: page!.document, because: 'changed' as const };
    const conversationId = await world.conversation(session);
    const fact = 'The harbour fee is paid at the east quay.';
    const asked = async () => {
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [1], written([{ fact, replaces }]))) } : undefined);
        const turn = await world.chatted(session, conversationId, { text: `${fact} Remember that.` });
        assert.equal(turn.answer.status, 200, JSON.stringify([turn.answer.body, turn.answer.outcome]));
        const [kept] = memoryOf(turn.result).remembered;
        return [kept!.replaces, kept!.replacement, await replacedOnJob(world, kept!.memoryId)];
    };
    world.model.during = async () => {
        world.model.during = null;
        assert.equal((await world.ingest(session, 'TEST The harbour fee is paid at the west quay.', { memoryId: page!.source.slice('mem_'.length) })).status, 202);
        await worker.settled();
    };
    assert.deepEqual(await asked(), [replaces, 'unbound', { document: null, version: null, because: 'changed' }], 'written again since its search: not bound, its reason kept');
    const [read] = await world.h.scratch.sql<Array<{ version: number }>>`SELECT version FROM core.documents WHERE document_id = ${page!.document}`;
    assert.equal(read!.version, 2, 'the control: its next version visible before the turn\'s write');
    assert.deepEqual(await asked(), [replaces, 'bound', { document: page!.document, version: 2, because: 'changed' }], 'shown at it, bound at it');
});

// @lesson -- red with a fact's replacement written though its turn never showed the memory it names (turnRoute.ts, shownOf and the facts'
// writes), or with no word of it on its reply and its row (`unbound`): a memory of another Space its asker reads, or a fact of hers another
// conversation kept, bound by an id its model was never given; or the turn paying a read for it.
test('@lesson a fact names a memory its turn never showed -- one its asker reads in another Space, a fact of hers another conversation kept, one of a Space she may not read, one none holds --: written with none, not bound, which its reply and its row say, at the cost of a fact that names none', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const stranger = await world.signIn('stranger');
    const other = await spaceOf(world, 'other', [SUBJECT]);
    const third = await spaceOf(world, 'third', ['stranger']);
    const worker = await world.worker(t);
    const readable = await world.ingest(session, 'TEST The depot of the other Space opens at nine.', { space: other });
    const hidden = await world.ingest(stranger, 'TEST The depot of the third Space opens at nine.', { space: third, publishToSpace: true });
    assert.deepEqual([readable.status, hidden.status], [202, 202], JSON.stringify([readable.body, hidden.body]));
    await worker.ended(6);
    const documentOf = (answer: { readonly body: unknown }) => (answer.body as { readonly documentId: string }).documentId;
    const fact = 'The depot now opens at ten.';
    const said = (replaces: Fact['replaces'] | null) => {
        world.model.script = (attempt) => (attempt.purpose === 'answer'
            ? { text: JSON.stringify(chatWritten('Noted.', [], written([{ fact, ...(replaces === null ? {} : { replaces }) }]), [], 'knowledge')) } : undefined);
    };
    // A fact of hers another conversation of the Space kept, which this one never lists.
    said(null);
    const elsewhere = await world.chatted(session, await world.conversation(session), { text: `${fact} Remember that.` });
    assert.equal(elsewhere.answer.status, 200, JSON.stringify(elsewhere.answer.body));
    const named = [documentOf(readable), memoryOf(elsewhere.result).remembered[0]!.memoryId, documentOf(hidden), `doc_${'0'.repeat(32)}`, null];
    const conversationId = await world.conversation(session);
    const told: unknown[] = [];
    // Each turn's statements, in their words, and its round trips, its worker settled and the reader's view read again by a turn of rows before
    // it, so that no stage moves its vocabulary meanwhile: one its turn never showed costs what one that names none costs.
    const relay = world.h.relay!;
    const costs: Array<{ readonly statements: readonly string[]; readonly roundTrips: number }> = [];
    for (const document of named) {
        await worker.settled();
        assert.equal((await world.chatted(session, conversationId, { text: `${fact} Remember that.` }, { want: 'rows' })).answer.status, 200, 'a turn of rows');
        said(document === null ? null : { document, because: 'changed' });
        world.h.log.clear();
        const before = relay.counts().roundTrips;
        const asked = await world.chatted(session, conversationId, { text: `${fact} Remember that.` });
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
        costs.push({ statements: world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)), roundTrips: relay.counts().roundTrips - before });
        const [kept] = memoryOf(asked.result).remembered;
        const [row] = await world.h.scratch.sql<Array<{ memory: unknown }>>`SELECT answer -> 'memory' AS memory FROM core.conversation_messages
            WHERE conversation_id = ${conversationId} AND role = 'answer' ORDER BY position DESC LIMIT 1`;
        assert.deepEqual(row!.memory, memoryOf(asked.result), 'its row as its reply');
        told.push([kept?.replaces?.document ?? null, kept?.replacement ?? null, await replacedOnJob(world, kept!.memoryId)]);
    }
    const none = { document: null, version: null, because: null };
    assert.deepEqual(told, [...named.slice(0, 4).map((document) => [document, 'unbound', none]), [null, null, none]], 'none of the four bound, its reply and its row saying so');
    assert.deepEqual(costs.slice(0, 4), named.slice(0, 4).map(() => costs[4]), 'each by its statements and its round trips as one that names none');
});

// @lesson -- red without the turn handing its facts the mandate its first statement read (turnRoute.ts, administersProject): the owner's
// fact and a member's read alike.
test('@lesson a fact a turn remembers keeps whether its asker held the project\'s mandate: the owner\'s, kept; a member\'s, none', WAITS, async (t) => {
    const { world, session, person, sister, place } = await world_(t);
    answering(world, [{ fact: `${person} told me her sister ${sister} moves to ${place} in May.` }]);
    const mandateOf = async (asker: Parameters<SealedWorld['chatted']>[0]) => {
        const asked = await world.chatted(asker, await world.conversation(asker), { text: TURN });
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
        const [kept] = memoryOf(asked.result).remembered;
        return (await world.h.scratch.sql<Array<{ administered: boolean }>>`SELECT administered FROM core.ingest_jobs WHERE memory_id = ${kept!.memoryId}`)[0]!.administered;
    };
    assert.deepEqual([await mandateOf(await world.signIn('owner')), await mandateOf(session)], [true, false]);
});

test('@lesson a conversation off the record: the model is offered no tool, nothing is remembered, and the reply says so, a turn of rows asked again too', WAITS, async (t) => {
    const { world, session } = await world_(t);
    const conversationId = await world.conversation(session, { offRecord: true });
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify({ text: 'Noted.', rows: [1], from: 'memory', unanswered: [] }) } : undefined);
    const asked = await world.chatted(session, conversationId, { text: TURN });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    assert.ok(!world.model.attempts.at(-1)!.prompt.includes(REMEMBER_RULES), 'no tool in the prompt');
    assert.deepEqual(memoryOf(asked.result), { offered: false, offRecord: true, remembered: [] });
    assert.deepEqual(await bindings(world), []);
    const rowsTurn = await world.chatted(session, conversationId, { text: TURN }, { want: 'rows' });
    const again = await world.chatted(session, conversationId, { text: TURN }, { want: 'rows', message: rowsTurn.message, idempotencyKey: rowsTurn.idempotencyKey });
    assert.deepEqual([memoryOf(rowsTurn.result), memoryOf(again.result)], [{ offered: false, offRecord: true, remembered: [] }, { offered: false, offRecord: true, remembered: [] }]);
});

// @lesson -- red with a gesture's copy written naming no replacement (turnRoute.ts, the copy's write): the Space's members read the copy
// beside the memory its fact replaced, unreplaced; red with its reply's publication or its row silent on it (turnRoute.ts, memoryOf;
// maskedIngest.ts, withReplacements): its reply or its history said otherwise than its write did.
test('@lesson a gesture\'s copy names the memory its private fact replaces: its write binds it under its asker\'s rule, and its reply\'s publication and its history, masked and in clear, say which and that it bound it', WAITS, async (t) => {
    const { world, session, worker, sister, place } = await world_(t);
    // A memory an agent wrote and published, which the turn's search shows its model: its fact is kept to its asker, and replaces it.
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    const old = await world.ingest(key, `${PERSON_NAME} is moving her boat to Odense, ${SISTER} wrote.`, { publishToSpace: true });
    assert.equal(old.status, 202, JSON.stringify(old.body));
    await worker.settled();
    const replaced = { document: (old.body as { readonly documentId: string }).documentId, because: 'changed' as const };
    const conversationId = await world.conversation(session);
    const kept = `${sister} moves to ${place} in May.`;
    answering(world, [{ fact: kept, replaces: replaced }]);
    const asked = await world.chatted(session, conversationId, { text: TURN });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const [fact] = memoryOf(asked.result).remembered;
    assert.deepEqual([fact!.keptPrivate, fact!.replaces, fact!.replacement], ['agent_text', replaced, 'bound'], 'the private fact, bound');
    await worker.settled();
    const gesture = await world.chatted(session, conversationId, { text: 'Share it.' }, { want: 'rows', publish: fact!.memoryId });
    assert.equal(gesture.answer.status, 200, JSON.stringify(gesture.answer.body));
    const publication = memoryOf(gesture.result).publication!;
    assert.deepEqual([publication.from, publication.replaces, publication.replacement], [fact!.memoryId, replaced, 'bound'], 'the reply: the copy replaces it, bound');
    const [job] = await world.h.scratch.sql<Array<{ document: string | null; because: string | null }>>`SELECT replaces_document AS document, replaces_because AS because
        FROM core.ingest_jobs WHERE memory_id = ${publication.memoryId} AND kind = 'page'`;
    assert.deepEqual({ ...job }, replaced, 'the copy\'s write bound it');
    for (const consent of ['masked', 'clear'] as const) {
        const read = await world.history(session, conversationId, { consent });
        assert.equal(read.answer.status, 200, JSON.stringify(read.answer.body));
        const told = (read.page!.data as ReadonlyArray<{ readonly memory?: Memory }>).find((m) => m.memory?.publication !== undefined)?.memory?.publication;
        assert.deepEqual(told, publication, `its history, ${consent}, as its reply`);
    }
});

// @lesson -- red with a gesture's copy naming its private fact's replacement at no version, or written where its private fact's write bound
// none (conversationTurns.ts, the gesture's `replaces`; turnRoute.ts, the copy's write): a copy bound to what its fact did not bind, or none.
test('@lesson a gesture\'s copy replaces what its private fact replaced, by the id its turn showed, a fact kept earlier in the thread among them, bound at the version that fact\'s write bound; where that write bound none, the copy binds none', WAITS, async (t) => {
    const { world, session, worker } = await world_(t);
    // An agent's published memory the turns' search shows their model: their facts kept to their asker, which her gesture publishes.
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    assert.equal((await world.ingest(key, `${PERSON_NAME} is moving her boat to Odense, ${SISTER} wrote.`, { publishToSpace: true })).status, 202);
    await worker.settled();
    const kept = async (conversationId: string, fact: string, replaces?: Fact['replaces']) => {
        answering(world, [{ fact, ...(replaces === undefined ? {} : { replaces }) }]);
        const asked = await world.chatted(session, conversationId, { text: `${fact} Remember that.` });
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
        return memoryOf(asked.result).remembered[0]!;
    };
    // A fact of hers another conversation kept, which this one never lists: what its model names is no id it was shown.
    const theirs = await kept(await world.conversation(session), 'The depot keeps its keys.');
    const conversationId = await world.conversation(session);
    const oar = await kept(conversationId, 'The spare oar rests under the jetty.');
    const [{ oarDocument }] = await world.h.scratch.sql<Array<{ oarDocument: string }>>`SELECT document_id AS "oarDocument" FROM core.documents WHERE source_doc = ${`mem_${oar.memoryId}`}`;
    const corrected = await kept(conversationId, 'The spare oar rests in the boathouse.', { document: oar.memoryId, because: 'wrong' });
    const guessed = await kept(conversationId, 'The depot keeps its spare keys.', { document: theirs.memoryId, because: 'changed' });
    assert.deepEqual([corrected, guessed].map((fact) => [fact.keptPrivate, fact.replacement]), [['agent_text', 'bound'], ['agent_text', 'unbound']], 'the control: private, one bound');
    await worker.settled();
    const published = async (fact: Memory['remembered'][number]) => {
        const gesture = await world.chatted(session, conversationId, { text: 'Share it.' }, { want: 'rows', publish: fact.memoryId });
        assert.equal(gesture.answer.status, 200, JSON.stringify(gesture.answer.body));
        const publication = memoryOf(gesture.result).publication!;
        return [publication.replaces, publication.replacement, await replacedOnJob(world, publication.memoryId)];
    };
    assert.deepEqual(await published(corrected), [{ document: oar.memoryId, because: 'wrong' }, 'bound', { document: oarDocument, version: 1, because: 'wrong' }],
        'the copy binds the fact, by its id, at its one version');
    assert.deepEqual(await published(guessed), [{ document: theirs.memoryId, because: 'changed' }, 'unbound', { document: null, version: null, because: null }],
        'its fact\'s write bound none: the copy, written with none, binds none');
});

// @lesson -- red with a deletion that leaves the memory it takes named as replaced by a private fact and its gesture's copy (storeErasure.ts,
// heldWithBinders, bindingsTaken, factsUnlisted's copies): the copy's turn of rows, asked again and in its history, masked and in clear, still
// says which memory the copy replaced and that it bound it, or a job or a document of the two still names it. The fact's answer, which rested
// on the memory its model was shown as a row, is retired with it (derivedAnswers.ts).
test('@lesson the memory a private fact and its gesture\'s copy replace deleted: the fact\'s answer retired, the gesture\'s turn of rows, asked again and in its history, masked and in clear, saying no replacement, and no job or document of the two naming it', WAITS, async (t) => {
    const { world, session, worker, sister, place } = await world_(t);
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    const old = await world.ingest(key, `${PERSON_NAME} is moving her boat to Odense, ${SISTER} wrote.`, { publishToSpace: true });
    assert.equal(old.status, 202, JSON.stringify(old.body));
    await worker.settled();
    const replaced = { document: (old.body as { readonly documentId: string }).documentId, because: 'changed' as const };
    const conversationId = await world.conversation(session);
    answering(world, [{ fact: `${sister} moves to ${place} in May.`, replaces: replaced }]);
    const asked = await world.chatted(session, conversationId, { text: TURN });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const [fact] = memoryOf(asked.result).remembered;
    await worker.settled();
    const share = { want: 'rows' as const, publish: fact!.memoryId };
    const gesture = await world.chatted(session, conversationId, { text: 'Share it.' }, share);
    assert.equal(gesture.answer.status, 200, JSON.stringify(gesture.answer.body));
    const { replaces, replacement, ...publication } = memoryOf(gesture.result).publication!;
    assert.deepEqual([replaces, replacement], [replaced, 'bound'], 'the control: the copy replaces it, bound');
    await worker.settled();
    const ids = [fact!.memoryId, publication.memoryId];
    const naming = async () => [...await world.h.scratch.sql<Array<{ replaces: string | null; because: string | null }>>`
        SELECT d.replaces_document AS replaces, d.replaces_because AS because FROM core.documents d WHERE d.source_doc IN ${world.h.scratch.sql(ids.map((id) => `mem_${id}`))}
        UNION ALL SELECT j.replaces_document, j.replaces_because FROM core.ingest_jobs j WHERE j.memory_id IN ${world.h.scratch.sql(ids)} AND j.kind = 'page'`]
        .map((row) => [row.replaces, row.because]).sort();
    assert.deepEqual(await naming(), Array.from({ length: 4 }, () => [replaced.document, 'changed']), 'the control: both documents and both jobs bind it');
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: replaced.document }), { erased: true });
    const answers = await world.h.scratch.sql<Array<{ answer: unknown }>>`SELECT answer FROM core.conversation_messages WHERE conversation_id = ${conversationId} AND role = 'answer'`;
    assert.deepEqual(answers.map((a) => a.answer), [{}], 'the fact\'s answer, which rested on it, retired');
    const again = await world.chatted(session, conversationId, { text: 'Share it.' }, { ...share, message: gesture.message, idempotencyKey: gesture.idempotencyKey });
    assert.deepEqual(memoryOf(again.result).publication, publication, 'asked again: the copy, and no replacement');
    for (const consent of ['masked', 'clear'] as const) {
        const read = await world.history(session, conversationId, { consent });
        assert.equal(read.answer.status, 200, JSON.stringify(read.answer.body));
        const told = (read.page!.data as ReadonlyArray<{ readonly memory?: Memory }>).find((m) => m.memory?.publication !== undefined)?.memory?.publication;
        assert.deepEqual(told, publication, `its history, ${consent}: no replacement`);
    }
    assert.deepEqual(await naming(), [[null, null], [null, null], [null, 'changed'], [null, 'changed']], 'no document and no job names it, each job its reason');
});

// @lesson -- red with the model's word publishing a fact, or a gesture publishing what it may not (services/core/src/http/turnRoute.ts, the
// gesture's checks and the copy's write; services/masker/src/calls/turnMask.ts, the copy; services/core/src/repositories/maskedIngest.ts,
// published_from and published_by): a fact published after an agent's text without its asker, a copy unmarked, unbound or twice, or untold;
// red with a copy's day read as stated or attested (maskedIngest.ts, the receipt's `copied`), or its receipt keeping its gesture's zone
// (maskedIngest.ts, receipt_row); a deleted copy left listed on its gesture's row (services/core/src/repositories/storeErasure.ts, factsUnlisted's publication).
test('@lesson after an agent\'s text a fact is its asker\'s alone, whatever the model writes; her gesture, a later turn naming it, writes it again published, bound to that turn and marked as hers, the private one kept, and asked again says so; another fact, a second gesture, one of another conversation, refused', WAITS, async (t) => {
    const { world, session, worker, person, sister, place } = await world_(t);
    // A page an agent wrote and published, which the turn's search shows its model beside the person's.
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    assert.equal((await world.ingest(key, `${PERSON_NAME} is moving her boat to Odense, ${SISTER} wrote.`, { publishToSpace: true })).status, 202);
    await worker.settled();
    const conversationId = await world.conversation(session);
    const kept = `${sister} moves to ${place} in May.`;
    const other = `${person} told me her sister ${sister} moves to ${place}.`;
    answering(world, [{ fact: kept }, { fact: other }]);
    const asked = await world.chatted(session, conversationId, { text: TURN }, { zone: -480 });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const { remembered } = memoryOf(asked.result);
    assert.deepEqual(remembered.map((r) => [r.text, r.published, r.readers, r.keptPrivate ?? null, r.ifPublished ?? null]), [
        [kept, false, 'you', 'agent_text', 'members'], [other, false, 'you', 'agent_text', 'members'],
    ], 'both kept to her: no word of the model\'s publishes');
    assert.ok(!world.model.attempts.at(-1)!.prompt.includes('"publish"'), 'the model is offered no publication');
    await worker.settled();
    const [{ subject }] = await world.h.scratch.sql<Array<{ subject: string }>>`SELECT actor_id AS subject FROM core.conversation_messages WHERE role = 'turn' LIMIT 1`;
    // Her gesture, a turn of rows that names the first fact.
    const gesture = await world.chatted(session, conversationId, { text: 'Share the first one.' }, { want: 'rows', publish: remembered[0]!.memoryId, zone: 540 });
    assert.equal(gesture.answer.status, 200, JSON.stringify(gesture.answer.body));
    const publication = memoryOf(gesture.result).publication!;
    assert.deepEqual([publication.from, publication.readers, publication.text], [remembered[0]!.memoryId, 'members', kept], 'the reply says the copy');
    const again = await world.chatted(session, conversationId, { text: 'Share the first one.' }, { want: 'rows', publish: remembered[0]!.memoryId, zone: 540, message: gesture.message,
        idempotencyKey: gesture.idempotencyKey });
    assert.deepEqual(again.result, gesture.result, 'asked again, its first outcome: the copy its turn of rows keeps on its own row');
    const copy = (await bindings(world)).find((b) => b.memory_id === publication.memoryId)!;
    assert.deepEqual([copy.conversation_id, copy.turn_message, copy.published_from, copy.published_by_kind, copy.published_by_id],
        [conversationId, gesture.message, remembered[0]!.memoryId, 'subject', subject], 'bound to the turn that asked, marked as her credential\'s publication');
    const receiptZone = async (memoryId: string) => (await world.h.scratch.sql<Array<{ zone: number | null }>>`SELECT r.zone FROM core.document_receipts r
        JOIN core.documents d USING (project_id, document_id) WHERE d.source_doc = ${`mem_${memoryId}`}`)[0]?.zone;
    assert.deepEqual([await receiptZone(publication.memoryId), await receiptZone(remembered[0]!.memoryId)], [null, -480], 'the copy\'s receipt keeps no zone, its source\'s its turn\'s');
    await worker.settled();
    assert.deepEqual([(await documentOf(world, publication.memoryId))!.published, (await documentOf(world, remembered[0]!.memoryId))!.published], [true, false],
        'the copy published, the private one kept beside it');
    // The copy states no day of its own, its words said before it: its day never attested, nor read as stated, and it keeps no zone; the
    // source's both, in the zone of the turn that wrote it.
    const dayOf = async (memoryId: string) => (await world.h.scratch.sql<Array<{ copied: boolean; stated: boolean; attested: boolean; zone: number | null }>>`
        SELECT copied, day_stated AS stated, day_attested AS attested, zone FROM core.documents WHERE source_doc = ${`mem_${memoryId}`}`)[0];
    assert.deepEqual([await dayOf(publication.memoryId), await dayOf(remembered[0]!.memoryId)],
        [{ copied: true, stated: false, attested: false, zone: null }, { copied: false, stated: true, attested: true, zone: -480 }], 'a copy\'s day only its receipt bounds');
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const another = await world.signIn('another');
    const found = ((await world.searched(another, { question: `Where does ${SISTER} move?`, spaces: [SPACE], want: 'rows' }, 'masked')).result as { data: Array<{ documentId: string }> }).data.map((r) => r.documentId);
    const documentId = async (memoryId: string) => (await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE source_doc = ${`mem_${memoryId}`}`)[0]!.id;
    assert.ok(found.includes(await documentId(publication.memoryId)) && !found.includes(await documentId(remembered[0]!.memoryId)), 'another member reads the copy alone');
    const refusedFor = async (publish: string) => {
        const turn = await world.chatted(session, conversationId, { text: 'Share it.' }, { want: 'rows', publish });
        return [turn.answer.status, turn.answer.body.issues?.[0]?.code];
    };
    assert.deepEqual(await refusedFor(remembered[0]!.memoryId), [400, 'fact_published'], 'a second gesture: refused');
    assert.deepEqual(await refusedFor(publication.memoryId), [400, 'fact_published'], 'the copy, published already: refused');
    const elsewhere = await world.conversation(session);
    const there = await world.chatted(session, elsewhere, { text: 'Share it.' }, { want: 'rows', publish: remembered[1]!.memoryId });
    assert.deepEqual([there.answer.status, there.answer.body.issues?.[0]?.code], [400, 'fact_not_found'], 'another conversation\'s fact: none of its');
    assert.equal((await bindings(world)).filter((b) => b.published_from !== null).length, 1, 'one copy');
    // The copy deleted at a request: its gesture's row says no more what it published, nor its words (storeErasure.ts, factsUnlisted).
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: await documentId(publication.memoryId) }), { erased: true });
    const [row] = await world.h.scratch.sql<Array<{ answer: unknown }>>`SELECT answer FROM core.conversation_messages WHERE conversation_id = ${conversationId} AND family_id = ${gesture.message}`;
    assert.ok(!JSON.stringify(row!.answer).includes(publication.memoryId) && !JSON.stringify(row!.answer).includes('publication'), 'its gesture lists its copy no more');
    assert.deepEqual(await refusedFor(remembered[0]!.memoryId), [400, 'fact_published'], 'published once: not again');
});

// @lesson -- red with a gesture that publishes a fact its conversation's choice keeps private (turnRoute.ts, the gesture's checks), or a
// private conversation marked as if it showed an agent's text (turnRoute.ts, `exposed`): the two reasons apart.
test('@lesson a private conversation keeps every fact to its author, and her gesture publishes none of them; its choice marks no agent\'s text', WAITS, async (t) => {
    const { world, session, worker, sister, place } = await world_(t);
    const conversationId = await world.conversation(session, { private: true });
    answering(world, [{ fact: `${sister} moves to ${place} in May.` }]);
    const asked = await world.chatted(session, conversationId, { text: TURN });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    assert.deepEqual(memoryOf(asked.result).remembered.map((r) => [r.published, r.keptPrivate]), [[false, 'private']]);
    await worker.settled();
    assert.equal((await documentOf(world, memoryOf(asked.result).remembered[0]!.memoryId))!.published, false);
    const gesture = await world.chatted(session, conversationId, { text: 'Share it.' }, { want: 'rows', publish: memoryOf(asked.result).remembered[0]!.memoryId });
    assert.deepEqual([gesture.answer.status, gesture.answer.body.issues?.[0]?.code], [400, 'fact_not_publishable']);
    assert.equal(await agentFlag(world, conversationId), false, 'its thread showed no agent\'s text: no mark');
});

test('@lesson a credential that may not write memory keeps no fact: the reply lists the facts not kept, not_permitted, and the turn is written', WAITS, async (t) => {
    const { world, sister, place } = await world_(t);
    const key = await world.issueKey({ operations: ['search', 'chat'] });
    const conversationId = await world.conversation(key);
    answering(world, [{ fact: `${sister} moves to ${place} in May.` }]);
    const asked = await world.chatted(key, conversationId, { text: TURN });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const memory = memoryOf(asked.result);
    assert.deepEqual([memory.remembered, memory.notKept?.map((f) => [f.place, f.why, f.text])], [[], [[1, 'not_permitted', `${sister} moves to ${place} in May.`]]]);
    assert.deepEqual(await bindings(world), []);
    const [{ turns }] = await world.h.scratch.sql<Array<{ turns: number }>>`SELECT count(*)::int AS turns FROM core.conversation_messages WHERE role = 'turn'`;
    assert.equal(turns, 1);
});

// @lesson -- red with a proposal of an id the turn showed its model no line or row of (turnRoute.ts, proposedOf), or a confirmation that deletes
// what its answer proposed not (chatDeletions.ts, forgetProposed).
test('@lesson a request to forget proposes the memories its turn showed by their ids alone: an id no line or row showed proposed not, a text of no id\'s form dropped by the masker, and a confirmation of it not_proposed', WAITS, async (t) => {
    const { world, session } = await world_(t);
    const conversationId = await world.conversation(session);
    const asked0 = '9'.repeat(32);
    answering(world, [], [asked0, 'no id of a memory']);
    const asked = await world.chatted(session, conversationId, { text: 'Forget what I said about my sister.' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    assert.equal(memoryOf(asked.result).forget, undefined, 'none proposed');
    const confirmed = await world.forgot(session, conversationId, asked.message, [asked0]);
    assert.deepEqual([confirmed.status, confirmed.body], [200, { forgotten: [], notForgotten: [{ id: asked0, why: 'not_proposed' }] }]);
});

test('@lesson who reads a fact: published, every member of the Space; kept private, its asker alone; an end user\'s, never published, her own', WAITS, async (t) => {
    const { world, session, worker, sister, place } = await world_(t);
    const open = await world.conversation(session);
    const closed = await world.conversation(session, { private: true });
    answering(world, [{ fact: `${sister} moves to ${place} in May.` }]);
    const published = memoryOf((await world.chatted(session, open, { text: TURN })).result).remembered[0]!;
    answering(world, [{ fact: `${sister} sails from ${place} in June.` }]);
    const kept = memoryOf((await world.chatted(session, closed, { text: `${SISTER} sails from Odense in June. Remember that.` })).result).remembered[0]!;
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    const her = await world.endUser();
    const hers = await world.conversation(key, {}, her);
    answering(world, [{ fact: `${sister} rows to ${place} in July.` }]);
    const asked = await world.chatted(key, hers, { text: `${SISTER} rows to Odense in July. Remember that.` }, { endUser: her });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const endUsers = memoryOf(asked.result).remembered[0]!;
    assert.deepEqual([published.published, kept.published, endUsers.published, endUsers.keptPrivate], [true, false, false, 'end_user']);
    await worker.settled();
    const documentId = async (memoryId: string) => (await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE source_doc = ${`mem_${memoryId}`}`)[0]!.id;
    const [pub, priv] = [await documentId(published.memoryId), await documentId(kept.memoryId)];
    const found = async (asker: { readonly bearer: string; readonly key: Parameters<SealedWorld['searched']>[0]['key'] }) =>
        ((await world.searched(asker, { question: `Where does ${SISTER} move?`, spaces: [SPACE], want: 'rows' }, 'masked')).result as { data: Array<{ documentId: string }> }).data.map((r) => r.documentId);
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const another = await world.signIn('another');
    const theirs = await found(another);
    assert.ok(theirs.includes(pub) && !theirs.includes(priv), `another member reads the published fact alone: ${JSON.stringify(theirs)}`);
    const mine = await found(session);
    assert.ok(mine.includes(pub) && mine.includes(priv), 'its asker reads both');
});

test('@lesson a Space mid-rekey keeps no fact its turn remembers: the reply lists them, space_rekeying, and the turn is written', WAITS, async (t) => {
    const { world, session, sister, place } = await world_(t);
    const conversationId = await world.conversation(session);
    await world.h.scratch.sql`UPDATE core.clusters SET state = 'rekeying' WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
    answering(world, [{ fact: `${sister} moves to ${place} in May.` }]);
    const asked = await world.chatted(session, conversationId, { text: TURN });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    assert.deepEqual([memoryOf(asked.result).remembered, memoryOf(asked.result).notKept?.map((f) => [f.place, f.why])], [[], [[1, 'space_rekeying']]]);
    assert.deepEqual(await bindings(world), []);
});

test('@lesson a frozen project writes no thread: its turn is refused 423 before any masking', WAITS, async (t) => {
    const { world, session } = await world_(t);
    const conversationId = await world.conversation(session);
    await world.h.scratch.sql`UPDATE core.projects SET state = 'frozen' WHERE project_id = ${PROJECT}`;
    const before = world.calls.turn;
    const asked = await world.chatted(session, conversationId, { text: TURN });
    assert.deepEqual([asked.answer.status, asked.answer.body.code, world.calls.turn - before], [423, 'project_frozen', 0]);
});

test('@lesson a thread that showed its model an agent\'s text keeps every later fact to its asker, its conversation\'s flag read by the turn\'s first statement, its reply and its write alike', WAITS, async (t) => {
    const { world, session, worker, sister, place } = await world_(t);
    const conversationId = await world.conversation(session);
    await world.h.scratch.sql`UPDATE core.conversations SET agent_text = true WHERE conversation_id = ${conversationId}`;
    answering(world, [{ fact: `${sister} moves to ${place} in May.` }]);
    const asked = await world.chatted(session, conversationId, { text: TURN });
    assert.deepEqual(memoryOf(asked.result).remembered.map((r) => [r.published, r.keptPrivate]), [[false, 'agent_text']]);
    await worker.settled();
    assert.equal((await documentOf(world, memoryOf(asked.result).remembered[0]!.memoryId))!.published, false, 'written private');
});

/** A page of the person's, each line a passage of its own that names the harbour's ledger: more passages than the first search shows. */
const LEDGERS = Array.from({ length: 11 }, (_, i) => `Ledger ${i + 1} of the harbour: ${'the harbour keeps its ledger of moorings and fees in the east shed, and its keeper reads it each morning; '.repeat(10)}`).join('\n');
/** An agent's page that shares no word with the question below: every line of the ledgers ranks before it there. */
const BOATS = 'Boats sail eastward after Easter.';
const LEDGER_TURN = `Where does the harbour keep its ledger? Remember that ${SISTER} keeps its key.`;
const agentFlag = async (world: SealedWorld, conversationId: string) =>
    (await world.h.scratch.sql<Array<{ flag: boolean }>>`SELECT agent_text AS flag FROM core.conversations WHERE conversation_id = ${conversationId}`)[0]!.flag;

/** A turn's text, and the run of it the fact its model remembers is. */
type Said = { readonly text: string; readonly fact: string };
/** A turn that names no one, which the first context summarizes no tag of. */
const PLAIN: Said = { text: 'Where does the harbour keep its ledger? Remember that the east shed holds it.', fact: 'the east shed holds it' };

/**
 * A turn the direct answer reads further: the agent calls a tool -- a search of `query`, or `call` --, then answers, remembering what the
 * turn says -- by default that her sister keeps the harbour's key --; its conversation's flag, its reply's facts and every prompt shown.
 */
async function throughTheAgent(world: SealedWorld, asker: Parameters<SealedWorld['chatted']>[0], query: string, said?: Said, call = callWritten('search', { query })) {
    const spoken = said ?? { text: LEDGER_TURN, fact: `[PERSON_${world.identityOfName('PERSON', SISTER)}] keeps its key.` };
    const remember = written([{ fact: spoken.fact }]);
    let step = 0;
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? chatWritten('I know it.', [], [], [], 'knowledge')
        : step++ === 0 ? call : { tool: 'answer', call: null, answer: { text: 'Noted.', rows: [1], from: 'memory', remember, forget: [] } }) });
    const conversationId = await world.conversation(asker);
    const from = world.model.attempts.length;
    const turn = await world.chatted(asker, conversationId, { text: spoken.text });
    assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
    return {
        reasoned: (turn.result!.answer as { reasoned: boolean }).reasoned, flag: await agentFlag(world, conversationId),
        remembered: memoryOf(turn.result).remembered.map((r) => [r.published, r.keptPrivate ?? null]), prompts: world.model.attempts.slice(from).map((a) => a.prompt),
    };
}

/** An agent's statement that shares no word with the ledgers' question: said, so that no first context lists it. */
const THIMBLE = 'The tessellated porcelain thimble rests in the chart room.';

// @lesson -- red with the first context's listed documents left out of what its prompts were composed of, or a key's own words taken for an
// agent's (services/core/src/answer/serve.ts, composedOf; services/core/src/search/written.ts, agentWrote): a fact after the agent was shown
// the brief of a document her agent wrote published, or one after a key read its own app's document kept to it.
test('@lesson the agent\'s first context lists a document her agent wrote by its brief: a fact the agent remembers after it is kept to her, though no row of it was shown; with none listed, or one listed of no brief, published; a key\'s own app\'s document, listed and in its rows, its own words, published', WAITS, async (t) => {
    const { world, session, worker } = await world_(t);
    assert.equal((await world.ingest(session, LEDGERS)).status, 202);
    await worker.settled();
    const none = await throughTheAgent(world, session, 'the harbour ledger');
    assert.deepEqual([none.reasoned, none.flag, none.remembered], [true, false, [[true, null]]], 'no agent\'s document: published');
    // Her own agent's note, kept to her: an agent's text to her, never to the key below.
    assert.equal((await world.ingest(session, BOATS, { speaker: 'agent' })).status, 202);
    await worker.settled();
    const [note] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE speaker = 'agent'`;
    const listed = await throughTheAgent(world, session, 'the harbour ledger');
    assert.ok(listed.prompts.some((p) => p.includes(`${note!.id} | A meeting | notes`)), 'the control: the first context lists it by its brief');
    assert.ok(listed.prompts.every((p) => !p.includes(BOATS) && !p.includes(`Document ${note!.id}`)), 'the control: no row of it shown');
    assert.deepEqual([listed.flag, listed.remembered], [true, [[false, 'agent_text']]], 'its brief listed: kept');
    // Of no brief, its line shows its id alone, no word of her agent's.
    await world.h.scratch.sql`UPDATE core.documents SET brief = NULL, brief_ns = NULL WHERE document_id = ${note!.id}`;
    const bare = await throughTheAgent(world, session, 'the harbour ledger');
    assert.ok(bare.prompts.some((p) => p.includes(`${note!.id} | (no title) | (no kind) | (no period)`)), 'the control: listed by its id alone');
    assert.deepEqual([bare.flag, bare.remembered], [false, [[true, null]]], 'listed with no brief: published');
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    assert.equal((await world.ingest(key, BOATS, { publishToSpace: true })).status, 202);
    await worker.settled();
    const own = await throughTheAgent(world, key, 'the harbour ledger');
    assert.ok(own.prompts[0]!.includes(BOATS) && own.prompts.some((p) => p.includes('| A meeting | notes')), 'the control: its rows and its brief shown');
    assert.deepEqual([own.flag, own.remembered], [false, [[true, null]]], 'the key\'s own app\'s document and its own turn: its own words, published');
});

// @lesson -- red with a tool's reply left out of what the prompts were composed of, or what its search read taken for what its reply showed
// (services/core/src/answer/tools.ts, the search's rows told): a fact after the agent's search showed her agent's statement published, or
// one after a search that found it and left it out of its reply kept.
test('@lesson her agent\'s statement, said and listed nowhere, marks the thread once the agent\'s search shows it, a fact after it kept to her; found by a search and left out of its reply, never shown, it marks nothing', WAITS, async (t) => {
    const { world, session, worker } = await world_(t);
    assert.equal((await world.ingest(session, LEDGERS)).status, 202);
    const statement = await world.ingest(session, THIMBLE, { speaker: 'agent', source: 'said' });
    assert.equal(statement.status, 202, JSON.stringify(statement.body));
    await worker.settled();
    const [said] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE source_doc = ${`mem_${statement.memoryId}`}`;
    const unshown = await throughTheAgent(world, session, 'the harbour ledger');
    assert.ok(unshown.prompts.length >= 2 && unshown.prompts.every((p) => !p.includes('thimble') && !p.includes(said!.id)), 'the control: shown nowhere');
    assert.deepEqual([unshown.flag, unshown.remembered], [false, [[true, null]]], 'never shown: published');
    const shown = await throughTheAgent(world, session, 'the tessellated porcelain thimble');
    assert.ok(!shown.prompts[0]!.includes('thimble') && shown.prompts.at(-1)!.includes(THIMBLE), 'the control: the agent\'s search alone shows it');
    assert.deepEqual([shown.flag, shown.remembered], [true, [[false, 'agent_text']]], 'its search\'s reply: kept');
});

// @lesson -- red with what the agent's search read taken for what its reply showed (services/core/src/answer/tools.ts, the search's rows
// told): her agent's statement the search found and its reply left out, past its characters, marking the thread.
test('@lesson her agent\'s statement the agent\'s search found and its reply left out, past its characters, was never shown: a fact after it is published', WAITS, async (t) => {
    const { world, session, worker } = await world_(t);
    assert.equal((await world.ingest(session, LEDGERS.split('\n').slice(0, 8).join('\n'))).status, 202);
    await worker.settled();
    // Written once the first search read the ledgers alone: the one passage past their nine the agent's search finds, longer than what is left.
    world.hooks.onCompletion = async () => {
        world.hooks.onCompletion = undefined;
        assert.equal((await world.ingest(session, `${THIMBLE} ${'Sailcloth hangs from the rafters of the loft. '.repeat(70)}`, { speaker: 'agent', source: 'said' })).status, 202);
        await worker.settled();
    };
    const turn = await throughTheAgent(world, session, 'the harbour ledger');
    assert.ok(turn.prompts.at(-1)!.includes('"not_shown":1') && turn.prompts.every((p) => !p.includes('thimble')), 'the control: found, left out, shown nowhere');
    assert.deepEqual([turn.flag, turn.remembered], [false, [[true, null]]], 'published');
});

/**
 * A type the schema step creates of the statement that names the thimble, and its one record: what the stages write of it and of nothing
 * else. Its stages are known by its own words: the type's name, which holds the word, is in every later stage's catalog, another page's too.
 */
const THIMBLE_TYPE = 'thimble_rest';
const thimbleStages = (attempt: Parameters<typeof worldStageAnswer>[0]) => {
    if (!attempt.prompt.includes(THIMBLE)) return worldStageAnswer(attempt);
    const create = { name: THIMBLE_TYPE, standard: null, description: 'Where a sewing tool rests.', fields: [{ name: 'room', type: 'string', description: 'The room it rests in.' }],
        succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null };
    const record = { type: THIMBLE_TYPE, fields: { room: 'the chart room' }, participants: [], statement: 'The thimble rests in the chart room.', evidence: '', passage: 1,
        event: { from: null, to: null, label: null }, attribution: [] };
    return attempt.purpose === 'schema' ? { text: JSON.stringify({ use: [], create: [create] }) }
        : attempt.purpose === 'extraction' ? { text: JSON.stringify({ records: [record], passages: [] }) } : worldStageAnswer(attempt);
};

// @lesson -- red with the catalog's types left out of what the prompts were composed of, a type no record of which its reader holds counted,
// or a type's creator's class misread (services/core/src/answer/serve.ts, composedOf and typeCreator; services/core/src/search/written.ts,
// creatorOf and creatorForModel): a fact after the catalog showed a type her agent's statement created published, or one after a person's
// type, or another's unprinted, kept; or its creator named otherwise than in a row's writer's words, or by a subject's id.
test('@lesson the catalog shows a type her agent\'s statement created, of a record she holds: a fact the agent remembers after it is kept to her, nothing else of it shown; a type her own statement created, or one of a key\'s private write she holds no record of and the catalog leaves out, publishes', WAITS, async (t) => {
    const outcome = async (writer: 'agent' | 'person' | 'key') => {
        const world = await sealedWorld(t, { ner: ner() });
        const session = await world.signIn();
        const worker = await world.worker(t, { models: { transport: providerDouble(thimbleStages), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
        assert.equal((await world.ingest(session, LEDGERS)).status, 202);
        const by = writer === 'key' ? await world.issueKey({ operations: ['ingest', 'search', 'chat'] }) : session;
        const statement = await world.ingest(by, THIMBLE, writer === 'key' ? { source: 'said' } : { speaker: writer, source: 'said' });
        assert.equal(statement.status, 202, JSON.stringify(statement.body));
        await worker.settled();
        const [type] = await world.h.scratch.sql<Array<{ kind: string }>>`SELECT created_by_kind AS kind FROM core.record_types WHERE type_name = ${THIMBLE_TYPE}`;
        assert.equal(type?.kind, writer === 'key' ? 'app' : 'subject', 'the control: the statement\'s write created the type');
        const turn = await throughTheAgent(world, session, 'the harbour ledger');
        // The catalog's line of the type, who created it in a row's writer's words beside its name.
        const line = new RegExp(`- ${THIMBLE_TYPE}(?: \\(by ([^)]*)\\))?, 1 record:`, 'u');
        const shown = turn.prompts.map((p) => line.exec(p)).find((m) => m !== null);
        return { printed: shown !== undefined, by: shown?.[1] ?? null, flag: turn.flag, remembered: turn.remembered };
    };
    assert.deepEqual(await outcome('agent'), { printed: true, by: 'person\'s agent', flag: true, remembered: [[false, 'agent_text']] }, 'her agent\'s type in the catalog: kept');
    assert.deepEqual(await outcome('person'), { printed: true, by: 'person', flag: false, remembered: [[true, null]] }, 'her own type: published');
    const keyed = await outcome('key');
    assert.deepEqual(keyed, { printed: false, by: null, flag: false, remembered: [[true, null]] }, 'a type of no record she holds, unprinted: published');
});

/**
 * Her agent's statement, sharing no word with the turns' questions, and a table: its record of its own, a unit no other page's record
 * states, the table's lines as its first stage reads them.
 */
const TENDING = 'The thimble is tended in the chart room.\nItem | Count\nThimble | 3';
const tendingStages = (attempt: Parameters<typeof worldStageAnswer>[0]) => (attempt.purpose !== 'extraction' || !attempt.prompt.includes('thimble')
    ? worldStageAnswer(attempt)
    : { text: JSON.stringify({ records: [{ ...STAGE_RECORD, passage: 1, statement: 'The thimble is tended.', fields: { ...STAGE_RECORD.fields, name: 'the tending' } }], passages: [] }) });

// @lesson -- red with a tool's reply, a computation's or the first context's summary of the question's tags left out of what the prompts
// were composed of, or a role's records' writers read without their documents' speaker (services/core/src/answer/serve.ts and tools.ts,
// onShown; services/core/src/repositories/storeReads.ts, readRoles): a fact after the agent was shown her agent's words published.
test('@lesson her agent\'s statement marks the thread wherever a step shows it -- its page read, its record listed, its nearest record, a computation on its table\'s lines --, and an app\'s role of her sister where the first context summarizes her; a fact after each kept to her', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const worker = await world.worker(t, { models: { transport: providerDouble(tendingStages), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    assert.equal((await world.ingest(session, LEDGERS)).status, 202);
    const statement = await world.ingest(session, TENDING, { speaker: 'agent', source: 'said' });
    assert.equal(statement.status, 202, JSON.stringify(statement.body));
    await worker.settled();
    const [said] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE source_doc = ${`mem_${statement.memoryId}`}`;
    const [tended] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT memory_id AS id FROM core.memories WHERE document_id = ${said!.id}`;
    // What each step shows of her agent's statement: a records row its record by its id, among those that state its unit.
    const steps: ReadonlyArray<readonly [string, ReturnType<typeof callWritten>, string]> = [
        ['its page', callWritten('read', { doc: said!.id, page: 1 }), 'The thimble is tended in the chart room.'],
        ['its record', callWritten('records', { type: 'event', where: { doc: [said!.id] } }), tended!.id],
        ['the nearest records', callWritten('record_search', { query: 'the thimble is tended' }), 'The thimble is tended.'],
        ['a computation', callWritten('private', { op: 'sum', rows: { doc: [said!.id], value: 'Count' } }), '"first_cells_taken":["3"]'],
    ];
    for (const [what, call, shown] of steps) {
        const turn = await throughTheAgent(world, session, '', PLAIN, call);
        assert.ok(turn.prompts.slice(0, 2).every((p) => !p.includes('thimble') && !p.includes(shown)) && turn.prompts.at(-1)!.includes(shown),
            `the control: its step alone shows it, ${what}`);
        assert.deepEqual([turn.flag, turn.remembered], [true, [[false, 'agent_text']]], what);
    }
    // Her sister's role an app's record writes, on its memory, published: what the summary of her shows, and no passage a search finds holds.
    await world.issueKey({ operations: ['search'] });
    const [{ app }] = await world.h.scratch.sql<Array<{ app: string }>>`SELECT app_id AS app FROM core.apps`;
    const [record, sister] = ['5e'.repeat(16), `[PERSON_${world.identityOfName('PERSON', SISTER)}]`];
    const sql = world.h.scratch.sql;
    await sql`INSERT INTO core.tier3_namespaces ${sql({ project_id: PROJECT, ns: record.slice(-16), owner_kind: 'family', cluster_id: SPACE, memory_id: record, masked_by: 'TEST' })}`;
    await documentAtThirdStage(sql, { projectId: PROJECT, clusterId: SPACE, ownerKind: 'app', ownerId: app! }, record, { published: true, speaker: 'agent' }, async (tx, d) => {
        await tx`INSERT INTO core.memories ${tx({ project_id: PROJECT, cluster_id: SPACE, memory_id: record, owner_kind: 'app', owner_id: app!, memory_type: 'event', type_version: 1,
            content: 'A wardenship.', extracted_fields: tx.json({ name: 'the wardenship' }), tags: [sister], entity_anchors: [sister], tier3_ns: record.slice(-16),
            space_publication: tx.json(spacePublicationOf({ projectId: PROJECT, clusterId: SPACE, ownerId: app!, memoryId: record, sourceDigest: 'c'.repeat(64) })!), ...d })}`;
        await tx`INSERT INTO core.record_participants ${tx({ project_id: PROJECT, cluster_id: SPACE, memory_id: record, ordinal: 1, participant: sister, role: 'keeper' })}`;
    });
    const summarized = await throughTheAgent(world, session, 'the harbour ledger');
    assert.ok(summarized.prompts[1]!.includes('{"role":"keeper","records":1}') && summarized.prompts.every((p) => !p.includes('wardenship')), 'the control: its role alone shown');
    assert.deepEqual([summarized.flag, summarized.remembered], [true, [[false, 'agent_text']]], 'the summary of her sister');
});

// @lesson -- red with a turn's own speaker left out of what an agent's text is (turnRoute.ts, agentTurn): an agent's words under a
// member's session, and every later turn whose model the thread shows them to, publish their facts to the members.
test('@lesson an agent\'s turn under a member\'s session is an agent\'s text: its facts and every later one of its conversation kept to its asker; her own turn publishes', WAITS, async (t) => {
    const { world, session, sister, place } = await world_(t);
    const remembered = async (conversationId: string, text: string, speaker: 'agent' | 'person') => {
        answering(world, [{ fact: `${sister} moves to ${place} in May.` }]);
        const turn = await world.chatted(session, conversationId, { text, speaker });
        assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
        return memoryOf(turn.result).remembered.map((r) => [r.published, r.keptPrivate ?? null]);
    };
    // The control first: the agent's fact, once its stages run, is an agent's row every later search may show.
    assert.deepEqual(await remembered(await world.conversation(session), TURN, 'person'), [[true, null]], 'the control: her own turn publishes');
    const agents = await world.conversation(session);
    assert.deepEqual(await remembered(agents, TURN, 'agent'), [[false, 'agent_text']], 'the agent\'s turn');
    assert.equal(await agentFlag(world, agents), true);
    assert.deepEqual(await remembered(agents, `${SISTER} moves to Odense in May. Remember that.`, 'person'), [[false, 'agent_text']], 'her later turn, its thread the agent\'s');
});

// @lesson -- red with a turn of rows taken for an agent's text (turnRoute.ts, exposed): a search whose rows no model reads flags its conversation.
test('@lesson a turn of rows whose search shows an agent\'s row flags nothing: no model read it', WAITS, async (t) => {
    const { world, session, worker } = await world_(t);
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    assert.equal((await world.ingest(key, BOATS, { publishToSpace: true })).status, 202);
    await worker.settled();
    const conversationId = await world.conversation(session);
    const turn = await world.chatted(session, conversationId, { text: 'Which boats sail eastward?' }, { want: 'rows' });
    assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
    const [agents] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE speaker = 'agent'`;
    assert.ok((turn.result!.data as Array<{ documentId: string }>).some((r) => r.documentId === agents!.id), 'the control: its rows hold the agent\'s');
    assert.equal(await agentFlag(world, conversationId), false);
});

// @lesson -- red with a turn that remembers answering its write's refusal as a defect (services/core/src/repositories/maskedIngest.ts,
// writeTurn and refusalOf): the Space's epoch moved during it, the turn's one statement answers 500.
test('@lesson a turn that remembers, the Space\'s epoch moved during it: 503 stale_epoch, nothing written; asked again, it writes', WAITS, async (t) => {
    const { world, session, sister, place } = await world_(t);
    const conversationId = await world.conversation(session);
    answering(world, [{ fact: `${sister} moves to ${place} in May.` }]);
    world.hooks.onTurn = async () => {
        world.hooks.onTurn = undefined;
        await world.rotate();
    };
    const refused = await world.chatted(session, conversationId, { text: TURN });
    assert.deepEqual([refused.answer.status, refused.answer.outcome?.failure], [503, 'stale_epoch'], JSON.stringify(refused.answer.body));
    const written = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.conversation_messages`)[0]!.n;
    assert.deepEqual([await written(), await bindings(world)], [0, []], 'nothing written');
    const again = await world.chatted(session, conversationId, { text: TURN }, { message: refused.message, idempotencyKey: refused.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual([await written(), (await bindings(world)).length], [2, 1]);
});

// @lesson -- red with a remembered fact among the agent's first context (services/core/src/repositories/storeReads.ts, readAgentContext): a
// statement said in a chat listed as a document of the Space, where the search alone finds it.
test('@lesson the agent\'s first context lists the Space\'s documents and no fact remembered in a chat, which its search finds', WAITS, async (t) => {
    const { world, session, worker, sister, place } = await world_(t);
    const conversationId = await world.conversation(session);
    answering(world, [{ fact: `${sister} moves to ${place} in May.` }]);
    assert.equal((await world.chatted(session, conversationId, { text: TURN })).answer.status, 200);
    await worker.settled();
    const documents = await world.h.scratch.sql<Array<{ id: string; source: string; doc: string }>>`SELECT document_id AS id, source, source_doc AS doc FROM core.documents`;
    const said = documents.find((d) => d.source === 'said')!;
    const [fact, page] = [said.id, documents.find((d) => d.source !== 'said')!.id];
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? chatWritten('I know it.', [], [], [], 'knowledge')
        : { tool: 'answer', call: null, answer: { text: 'Noted.', rows: [1], from: 'memory', remember: [], forget: [] } }) });
    const from = world.model.attempts.length;
    assert.equal((await world.chatted(session, conversationId, { text: `Where does ${SISTER} move?` })).answer.status, 200);
    const first = world.model.attempts.slice(from).find((a) => a.purpose !== 'answer')!.prompt;
    assert.ok(first.includes(`${page} | `) && !first.includes(`${fact} | `), 'the first context: the page, not the fact');
    assert.ok([fact, said.doc.slice('mem_'.length)].some((id) => first.includes(`Document ${id}, written`)), 'the control: the search finds the fact');
});

// @lesson -- red with the agent's context showing a fact its thread lists by the fact's id (services/core/src/answer/serve.ts, `numbered` beside
// `rows`): the rows its replies showed name a document by its id, so that an answer citing that row as its context showed it rests on nothing.
test('@lesson an agent\'s answer citing a fact\'s row as its first context showed it rests on that row, which its context shows by its document\'s id; the direct answer\'s prompt shows it by the id its thread lists it kept by', WAITS, async (t) => {
    const { world, session, worker, sister, place } = await world_(t);
    const conversationId = await world.conversation(session);
    answering(world, [{ fact: `${sister} moves to ${place} in May.` }]);
    const kept = await world.chatted(session, conversationId, { text: TURN });
    assert.equal(kept.answer.status, 200);
    const memoryId = (kept.result!.memory as { remembered: Array<{ memoryId: string }> }).remembered[0]!.memoryId;
    await worker.settled();
    const [{ id: documentId }] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE source_doc = ${`mem_${memoryId}`}`;
    // Its direct answer leaves the question to the agent, which cites the fact's row as its context names it.
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('I know it.', [], [], [], 'knowledge')) };
        const row = /\[\d+\] document ([^,\s]+), page \d+, passage (\d+): [^\n]*moves to/u.exec(attempt.prompt);
        const cited = row === null ? [] : [{ document: row[1], passage: Number(row[2]) }];
        return { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: 'In May.', rows: cited, from: 'memory', remember: [], forget: [] } }) };
    };
    const from = world.model.attempts.length;
    const asked = await world.chatted(session, conversationId, { text: `Where does ${SISTER} move?` });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const attempts = world.model.attempts.slice(from);
    const direct = attempts.find((a) => a.purpose === 'answer')!.prompt;
    const agent = attempts.find((a) => a.purpose !== 'answer')!.prompt;
    assert.ok([documentId, memoryId].some((id) => agent.includes(`document ${id}, page`)), 'the control: the agent\'s context shows the fact\'s row');
    const answer = asked.result!.answer as { stated: boolean; restsOn: unknown[]; noAnswer?: unknown };
    assert.deepEqual([answer.stated, answer.restsOn, answer.noAnswer], [true, [{ documentId, ordinal: 1 }], undefined], 'its answer rests on the row it cited');
    assert.ok(direct.includes(`document ${memoryId}, page`) && !direct.includes(documentId), 'the direct prompt: the fact\'s row by its id alone');
    assert.ok(agent.includes(`document ${documentId}, page`), 'the agent\'s context: the fact\'s row by its document\'s id');
});

// @lesson -- red with a fact masked again from its clear (services/masker/src/calls/facts.ts, factOf, masked as its answer is): a tag glued
// to a word, which a masking of its clear reads as her first name inside it, dropped or left in clear; or a word that holds a masked name
// inside it masked, or the fact that writes it dropped.
test('@lesson a fact keeps the tags its sources show, one glued to a word among them, and no name of theirs in clear, masked as its answer is and never read in clear again; a word that holds a masked name inside it stays as written', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [
        { surface: PERSON_NAME, category: 'person' }, { surface: SISTER, category: 'person' }, { surface: 'Ilse', category: 'person' }, { surface: 'Odense', category: 'city' },
    ] }) });
    const session = await world.signIn();
    const [sister, place] = [`[PERSON_${world.identityOfName('PERSON', SISTER)}]`, `[LOCATION_${world.identityOfName('LOCATION', 'Odense')}]`];
    const conversationId = await world.conversation(session);
    // Each fact rests on her words: the first on a run where her name stands before its apostrophe, which its masking reads glued.
    const remember = [
        { fact: `${sister}s boat moves to ${place} in May.`, said: [`${sister}'s boat moves to ${place} in May`], replaces: null },
        ...written([{ fact: `${sister} moves to ${place} in May.` }, { fact: `${place} hosts the Odenseborg regatta.` }]),
    ];
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [], remember, [], 'knowledge')) }
        : { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: 'Noted.', rows: [], from: 'knowledge', remember, forget: [] } }) });
    const asked = await world.chatted(session, conversationId, { text: `${SISTER}'s boat moves to Odense in May. ${SISTER} moves to Odense in May. Odense hosts the Odenseborg regatta. Remember that.` });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    assert.deepEqual(memoryOf(asked.result).remembered.map((r) => r.text), [`${sister}s boat moves to ${place} in May.`, `${sister} moves to ${place} in May.`,
        `${place} hosts the Odenseborg regatta.`], 'each kept, her tag glued to a word as written');
    assert.equal(memoryOf(asked.result).notKept, undefined);
    for (const name of ['Varnholt', 'Ilse']) assert.deepEqual(await world.holding(name), [], `${name}: no name in the core`);
});

// @lesson -- red with our model's answer kept as memory, or its own words masked (services/core/src/http/turnRoute.ts, the facts of the
// answer alone; services/masker/src/calls/completion.ts, a name in no source as the model wrote it): a question it answers from what it
// knows remembers what nobody said, or hides from the thread a name only the model wrote.
test('@lesson a question the model answers from what it knows remembers nothing: no memory written, the reply saying so, and a name only the model wrote stays as it wrote it, in the reply and in the thread', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: PERSON_NAME, category: 'person' }, { surface: 'Ottavio Brunetti', category: 'person' }] }) });
    const session = await world.signIn();
    const conversationId = await world.conversation(session);
    const said = 'Ottavio Brunetti painted it in 1907.';
    // The memory read further, as a direct answer from what the model knows asks: the agent's answer, from what it knows too.
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? chatWritten(said, [], [], [], 'knowledge')
        : { tool: 'answer', call: null, answer: { text: said, rows: [], from: 'knowledge', remember: [], forget: [] } }) });
    const asked = await world.chatted(session, conversationId, { text: 'Who painted the Dock of the Seven Lanterns?' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    assert.deepEqual([(asked.result!.answer as { text: string }).text, memoryOf(asked.result)], ['Ottavio Brunetti painted it in 1907.', { offered: true, remembered: [] }]);
    assert.deepEqual(await bindings(world), [], 'no memory written');
    const [answer] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.conversation_messages WHERE role = 'answer'`;
    assert.equal(answer!.text, 'Ottavio Brunetti painted it in 1907.', 'the model\'s own words in the thread, as it wrote them');
});

/** The double: the same facts in the direct answer, from what it knows, and in the agent's answer that reads further. */
const concluding = (world: SealedWorld, text: string, remember: readonly WrittenFact[]) => {
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? chatWritten(text, [], remember, [], 'knowledge')
        : { tool: 'answer', call: null, answer: { text, rows: [], from: 'knowledge', remember: factsWritten(remember), forget: [] } }) });
};

// @lesson -- red with a fact kept on the model's word alone (services/masker/src/calls/said.ts, restsOnSaid; completion.ts, the facts held
// to her words): a sum the model works out, a run of words she never said, or a fact that names none, kept as her memory.
test('@lesson a sum the model works out stays an answer: its fact, of a word she did not say, is offered to her and not kept, nothing written; a run she never said, or none, the same', WAITS, async (t) => {
    const world = await sealedWorld(t);
    const session = await world.signIn();
    const conversationId = await world.conversation(session, { private: true });
    for (const said of [['What is six plus eight?'], ['six plus eight is fourteen'], []]) {
        concluding(world, 'Six plus eight is fourteen.', [{ fact: 'The sum is fourteen.', said }]);
        const asked = await world.chatted(session, conversationId, { text: 'What is six plus eight?' });
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
        assert.deepEqual(memoryOf(asked.result), { offered: true, remembered: [], notKept: [{ place: 1, why: 'not_said', text: 'The sum is fourteen.' }] }, JSON.stringify(said));
    }
    assert.deepEqual(await bindings(world), [], 'no memory written');
});

// @lesson -- red with an offer adopted without her word, or her word not adopting it (said.ts, the offer beside a run of her turn now;
// services/core/src/http/turnRoute.ts, spokenOf and threadOf's offers): an offer kept on the model's word, or never kept.
test('@lesson an answer she adopts is kept: the fact the reply offered, shown to the next turn\'s model, kept where her turn now says to keep it, and only then', WAITS, async (t) => {
    const world = await sealedWorld(t);
    const session = await world.signIn();
    const conversationId = await world.conversation(session, { private: true });
    const offer = 'The sum is fourteen.';
    concluding(world, 'Six plus eight is fourteen.', [{ fact: offer, said: ['What is six plus eight?'] }]);
    assert.equal((await world.chatted(session, conversationId, { text: 'What is six plus eight?' })).answer.status, 200);
    concluding(world, 'You are welcome.', [{ fact: offer, said: [offer] }]);
    const thanked = await world.chatted(session, conversationId, { text: 'Thanks.' });
    assert.ok(world.model.attempts.at(-1)!.prompt.includes(`Offered to keep, where the asker says so: ${offer}`), 'the offer shown to the next turn\'s model');
    assert.deepEqual(memoryOf(thanked.result).notKept, [{ place: 1, why: 'not_said', text: offer }], 'the offer alone is not hers');
    concluding(world, 'Kept.', [{ fact: offer, said: [offer, 'Yes, keep that'] }]);
    const adopted = await world.chatted(session, conversationId, { text: 'Yes, keep that.' });
    assert.equal(adopted.answer.status, 200, JSON.stringify(adopted.answer.body));
    assert.deepEqual(memoryOf(adopted.result).remembered.map((r) => r.text), [offer], 'adopted by her word, kept');
    assert.equal((await bindings(world)).length, 1);
});

// @lesson -- red with a fact's readers decided on the mark the turn's first statement read (services/core/src/repositories/maskedIngest.ts,
// writeTurn's held thread; services/core/src/http/ingestWrite.ts, heldBy; turnRoute.ts, the reply composed after the write): another turn
// of its thread marking it meanwhile, the first turn's fact published all the same, or its reply or its row saying so.
test('@lesson two turns of one thread: an agent\'s turn under her session marks it while her own turn is answered; her fact is written private, as the mark her turn\'s write holds says, and her reply, her row and asked again say so', WAITS, async (t) => {
    const { world, session, worker, sister, place } = await world_(t);
    const conversationId = await world.conversation(session);
    answering(world, [{ fact: `${sister} moves to ${place} in May.` }]);
    world.hooks.onTurn = async () => {
        world.hooks.onTurn = undefined;
        const other = await world.chatted(session, conversationId, { text: 'The boathouse is blue, the agent notes.', speaker: 'agent' });
        assert.equal(other.answer.status, 200, JSON.stringify(other.answer.body));
    };
    const first = await world.chatted(session, conversationId, { text: TURN });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    const told = memoryOf(first.result).remembered.map((r) => [r.published, r.readers, r.keptPrivate ?? null]);
    assert.deepEqual(told, [[false, 'you', 'agent_text']], 'the reply: kept to her');
    const [row] = await world.h.scratch.sql<Array<{ answer: { memory: Memory } }>>`SELECT answer FROM core.conversation_messages WHERE role = 'answer' ORDER BY position DESC LIMIT 1`;
    assert.deepEqual(row!.answer.memory.remembered.map((r) => [r.published, r.readers, r.keptPrivate ?? null]), told, 'her row the same');
    await worker.settled();
    assert.equal((await documentOf(world, memoryOf(first.result).remembered[0]!.memoryId))!.published, false, 'written private');
    const again = await world.chatted(session, conversationId, { text: TURN }, { message: first.message, idempotencyKey: first.idempotencyKey });
    assert.deepEqual(memoryOf(again.result), memoryOf(first.result), 'asked again, the same');
});

// @lesson -- red with two copies of one private fact (services/core/src/schema/core-hierarchy.ts, memory_ids_published_from_uq; maskedIngest.ts,
// its refusal): two gestures at once, each past its first statement, both writing a copy.
test('@lesson two gestures naming one fact at once: one writes its copy, the other answers 503 and nothing, and asked again is refused, published', WAITS, async (t) => {
    const { world, session, worker, sister, place } = await world_(t);
    await world.h.scratch.sql`UPDATE core.conversations SET agent_text = true`;
    const conversationId = await world.conversation(session);
    await world.h.scratch.sql`UPDATE core.conversations SET agent_text = true WHERE conversation_id = ${conversationId}`;
    answering(world, [{ fact: `${sister} moves to ${place} in May.` }, { fact: `${PERSON_NAME} told me her sister ${SISTER}` }]);
    const asked = await world.chatted(session, conversationId, { text: TURN });
    const [fact, other] = memoryOf(asked.result).remembered.map((r) => r.memoryId);
    await worker.settled();
    let sent: TurnMaskRequest['publish'];
    world.hooks.onTurn = async () => {
        world.hooks.onTurn = undefined;
        world.hooks.beforeTurn = (request) => { sent = request.publish; return request; };
        const first = await world.chatted(session, conversationId, { text: 'Share it.' }, { want: 'rows', publish: fact });
        world.hooks.beforeTurn = undefined;
        assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    };
    const second = await world.chatted(session, conversationId, { text: 'Share it now.' }, { want: 'rows', publish: fact });
    assert.equal(second.answer.status, 503, JSON.stringify([second.answer.body, second.answer.outcome]));
    const [{ turns }] = await world.h.scratch.sql<Array<{ turns: number }>>`SELECT count(*)::int AS turns FROM core.conversation_messages WHERE family_id = ${second.message}`;
    assert.equal(turns, 0, 'nothing of it written');
    const again = await world.chatted(session, conversationId, { text: 'Share it now.' }, { want: 'rows', publish: fact, message: second.message, idempotencyKey: second.idempotencyKey });
    assert.deepEqual([again.answer.status, again.answer.body.issues?.[0]?.code], [400, 'fact_published']);
    assert.equal((await bindings(world)).filter((b) => b.published_from === fact).length, 1, 'one copy');
    // The masker holds the fact the core sends to the one its envelope names: another one's material refused, nothing written.
    world.hooks.beforeTurn = (request) => (request.publish === undefined ? request : { ...request, publish: sent });
    const swapped = await world.chatted(session, conversationId, { text: 'Share the other.' }, { want: 'rows', publish: other });
    world.hooks.beforeTurn = undefined;
    assert.ok(swapped.answer.status >= 400, JSON.stringify(swapped.answer.body));
    assert.equal((await bindings(world)).filter((b) => b.published_from === other).length, 0, 'no copy of the other');
});

// @lesson -- red with a gesture naming a fact whose first stage has not committed, or one the write gate refuses (services/core/src/http/
// turnRoute.ts, the gesture's checks): a copy masked from a dictionary not yet written, or written where its credential may not write.
test('@lesson a gesture before its fact\'s stages ran answers 503 and writes nothing, and after them publishes it; in a Space mid-rekey, refused as the write gate refuses a write', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const conversationId = await world.conversation(session);
    await world.h.scratch.sql`UPDATE core.conversations SET agent_text = true WHERE conversation_id = ${conversationId}`;
    const sister = `[PERSON_${world.identityOfName('PERSON', SISTER)}]`;
    answering(world, [{ fact: `${sister} rents the boathouse.` }]);
    const asked = await world.chatted(session, conversationId, { text: `${SISTER} rents the boathouse. Remember that.` });
    const fact = memoryOf(asked.result).remembered[0]!.memoryId;
    const early = await world.chatted(session, conversationId, { text: 'Share it.' }, { want: 'rows', publish: fact });
    assert.deepEqual([early.answer.status, early.answer.outcome?.failure], [503, 'fact_pending'], JSON.stringify(early.answer.body));
    const worker = await world.worker(t);
    await worker.settled();
    await world.h.scratch.sql`UPDATE core.clusters SET state = 'rekeying' WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
    const rekeying = await world.chatted(session, conversationId, { text: 'Share it.' }, { want: 'rows', publish: fact });
    assert.deepEqual([rekeying.answer.status, rekeying.answer.body.code, rekeying.answer.headers.get('retry-after')], [409, 'space_rekeying', '5'], JSON.stringify(rekeying.answer.body));
    await world.h.scratch.sql`UPDATE core.clusters SET state = 'active' WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
    const later = await world.chatted(session, conversationId, { text: 'Share it.' }, { want: 'rows', publish: fact });
    assert.equal(later.answer.status, 200, JSON.stringify(later.answer.body));
    assert.deepEqual((await bindings(world)).filter((b) => b.published_from === fact).length, 1, 'one copy, once its stages ran');
});

// @lesson -- red with a gesture copying a fact an epoch past seals (services/core/src/http/turnRoute.ts, the gesture's checks): a copy
// masked from pieces the Space's key in service does not seal.
test('@lesson a gesture naming a fact whose pieces an epoch past seals answers 503 stale_epoch and writes no copy', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const conversationId = await world.conversation(session);
    await world.h.scratch.sql`UPDATE core.conversations SET agent_text = true WHERE conversation_id = ${conversationId}`;
    const sister = `[PERSON_${world.identityOfName('PERSON', SISTER)}]`;
    answering(world, [{ fact: `${sister} rents the boathouse.` }]);
    const asked = await world.chatted(session, conversationId, { text: `${SISTER} rents the boathouse. Remember that.` });
    const fact = memoryOf(asked.result).remembered[0]!.memoryId;
    await (await world.worker(t)).settled();
    await world.rotate();
    const stale = await world.chatted(session, conversationId, { text: 'Share it.' }, { want: 'rows', publish: fact });
    assert.deepEqual([stale.answer.status, stale.answer.outcome?.failure], [503, 'stale_epoch'], JSON.stringify(stale.answer.body));
    assert.equal((await bindings(world)).filter((b) => b.published_from === fact).length, 0, 'no copy');
});

/** The statements the server's log holds since its last clear, the driver's reads of the types aside. */
const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
const counted = async (world: SealedWorld, table: 'conversation_messages' | 'memory_ids' | 'ingest_jobs') => (await world.h.scratch.sql.unsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM core.${table}${table === 'memory_ids' ? ' WHERE conversation_id IS NOT NULL' : table === 'ingest_jobs' ? ' WHERE memory_id IN (SELECT memory_id FROM core.memory_ids WHERE conversation_id IS NOT NULL)' : ''}`))[0]!.n;

// @lesson -- red with a fact written in a statement of its own, or a claim of its identities apart (services/core/src/repositories/
// maskedIngest.ts, writeTurn and statement; services/core/src/http/ingestWrite.ts, writeTurnAdmitted): a turn's statements, or its write's
// text, growing with its facts.
test('@lesson a turn that remembers 0, 1 or 10 facts costs the same: its first statement, its search\'s and its write, one statement whose text is the same whatever its facts and claims its identities once; the same masker and model calls', WAITS, async (t) => {
    const { world, session, worker, person, sister, place } = await world_(t);
    const conversationId = await world.conversation(session);
    const fact = `${person} told me her sister ${sister} moves to ${place} in May.`;
    const cost = async (n: number) => {
        // The stages of the facts before it ended, and the reader's view made again by a turn of rows, which the first read after a stage
        // that moves the vocabulary makes: no cost of the turn measured, whatever the stages' timing.
        await worker.settled();
        assert.equal((await world.chatted(session, conversationId, { text: TURN }, { want: 'rows' })).answer.status, 200, 'a turn of rows, which reads the reader\'s view');
        answering(world, Array.from({ length: n }, () => ({ fact })));
        world.h.log.clear();
        const before = { completion: world.calls.completion, turn: world.calls.turn, attempts: world.model.attempts.length, bound: await counted(world, 'memory_ids') };
        const asked = await world.chatted(session, conversationId, { text: TURN });
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
        const sent = statements(world);
        const write = sent.filter((text) => text.includes('INSERT INTO core.conversation_messages'));
        assert.equal(write.length, 1, 'the write, one statement');
        return {
            statements: sent.length, write: write[0]!, claims: write[0]!.split('INSERT INTO core.entity_identity').length - 1, remembered: memoryOf(asked.result).remembered.length,
            bound: await counted(world, 'memory_ids') - before.bound,
            calls: [world.calls.completion - before.completion, world.calls.turn - before.turn, world.model.attempts.length - before.attempts],
        };
    };
    const [none, one, ten] = [await cost(0), await cost(1), await cost(10)];
    assert.deepEqual([none, one, ten].map((c) => [c.statements, c.claims, c.remembered, c.bound]), [[3, 1, 0, 0], [3, 1, 1, 1], [3, 1, 10, 10]]);
    assert.deepEqual([one.calls, ten.calls], [none.calls, none.calls], 'the same masker and model calls');
    assert.deepEqual([one.write, ten.write], [none.write, none.write], 'the same text: its facts are rows of it');
});

// @lesson -- red with a fact's job holding another's names, or a fact's rows another's (services/core/src/repositories/maskedIngest.ts,
// statement: job_row's type map by its place, received and ns_row by its job): two facts of one turn, each its own.
test('@lesson two facts of one turn are written each its own: its job\'s type map its own names alone, those it keeps of the registry\'s among them, its namespace and its id bound to the turn', WAITS, async (t) => {
    const { world, session, worker, person, sister, place } = await world_(t);
    // No stage of its facts before the reads: a fact's first stage ends its page's job, its type map and its namespace cleared.
    await worker.close();
    const conversationId = await world.conversation(session);
    answering(world, [{ fact: `${person} told me.` }, { fact: `${sister} moves to ${place} in May.` }]);
    const asked = await world.chatted(session, conversationId, { text: TURN });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const remembered = memoryOf(asked.result).remembered;
    assert.equal(remembered.length, 2);
    const jobs = await world.h.scratch.sql<Array<{ memory_id: string; type_map: Record<string, string>; tier3_ns: string; job_id: string }>>`
        SELECT memory_id, type_map, tier3_ns, job_id FROM core.ingest_jobs WHERE kind = 'page' AND memory_id IN ${world.h.scratch.sql(remembered.map((r) => r.memoryId))}`;
    const id = (tag: string) => tag.slice(tag.indexOf('_') + 1, -1);
    const byFact = remembered.map((r) => jobs.find((j) => j.memory_id === r.memoryId)!);
    assert.deepEqual(byFact.map((j) => j.type_map), [{ [id(person)]: 'PERSON' }, { [id(sister)]: 'PERSON', [id(place)]: 'LOCATION' }], 'each its own names');
    const namespaces = await world.h.scratch.sql<Array<{ ns: string; memory_id: string; job_id: string }>>`
        SELECT ns, memory_id, job_id FROM core.tier3_namespaces WHERE memory_id IN ${world.h.scratch.sql(remembered.map((r) => r.memoryId))}`;
    assert.deepEqual(byFact.map((j) => namespaces.filter((n) => n.memory_id === j.memory_id).map((n) => [n.ns, n.job_id])), byFact.map((j) => [[j.tier3_ns, j.job_id]]));
    assert.notEqual(byFact[0]!.tier3_ns, byFact[1]!.tier3_ns);
    const documents = await world.h.scratch.sql<Array<{ job: string; own: boolean }>>`
        SELECT j.memory_id AS job, j.document_id = d.document_id AS own FROM core.ingest_jobs j JOIN core.documents d ON d.source_doc = 'mem_' || j.memory_id
        WHERE j.kind = 'page' AND j.memory_id IN ${world.h.scratch.sql(remembered.map((r) => r.memoryId))}`;
    assert.deepEqual(documents.map((d) => d.own), [true, true], 'each job its own fact\'s document');
    assert.deepEqual((await bindings(world)).map((b) => [b.memory_id, b.conversation_id, b.turn_message]).sort(),
        remembered.map((r) => [r.memoryId, conversationId, asked.message]).sort());
});

// @lesson -- red with a turn's facts written apart from it (services/core/src/repositories/maskedIngest.ts, statement: each write of the set
// reading the turn's `fresh` and `guard`): a deletion or an erasure met during a turn of two facts, a fact written without its turn.
test('@lesson a turn of two facts meeting a deletion or an erasure writes nothing, 503: no message, no fact, no job; asked again, it writes its two messages and its two facts', WAITS, async (t) => {
    const { world, session, sister, place, person } = await world_(t);
    const conversationId = await world.conversation(session);
    answering(world, [{ fact: `${person} told me.` }, { fact: `${sister} moves to ${place} in May.` }]);
    const nothing = async () => [await counted(world, 'conversation_messages'), await counted(world, 'memory_ids'), await counted(world, 'ingest_jobs')];
    for (const [moved, failure] of [
        [() => world.h.scratch.sql`UPDATE core.deletion_counters SET counter = counter + 1 WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`, 'deletion_meanwhile'],
        [() => world.h.scratch.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${PROJECT}`, 'erasure_meanwhile'],
    ] as const) {
        world.hooks.onTurn = async () => { world.hooks.onTurn = undefined; await moved(); };
        const refused = await world.chatted(session, conversationId, { text: TURN });
        assert.deepEqual([refused.answer.status, refused.answer.outcome?.failure], [503, failure], JSON.stringify(refused.answer.body));
        assert.deepEqual(await nothing(), [0, 0, 0], `${failure}: nothing written`);
    }
    const asked = await world.chatted(session, conversationId, { text: TURN });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    assert.deepEqual((await nothing()).slice(0, 2), [2, 2]);
});

/** Whether a backend of the scratch database waits on a lock: the turn's write, the one statement running where the lesson holds the mark. */
const waitingWrite = async (world: SealedWorld) => await heldWaits(world.h.scratch.sql, world.h.scratch.name) > 0;

// @lesson -- red with the turn's locks out of their statement's order (services/core/src/repositories/maskedIngest.ts,
// statement and turnHeadPart): the deletion counter taken before the erasure mark, or held exclusively, a turn waiting on an erasure
// holding a deletion back, or a turn refusing another turn's share.
test('@lesson a turn\'s write holds the erasure mark before the deletion counter, and the counter shared: waiting on an erasure it holds no counter a deletion would wait on; another holder of the counter\'s share lets it through', WAITS, async (t) => {
    const { world, session, sister, place } = await world_(t);
    const conversationId = await world.conversation(session);
    answering(world, [{ fact: `${sister} moves to ${place} in May.` }]);
    const holding = (lock: (q: typeof world.h.scratch.sql) => Promise<unknown>) => {
        let release: () => void = () => {};
        let held: () => void = () => {};
        const taken = new Promise<void>((resolve) => { held = resolve; });
        const done = world.h.scratch.sql.begin(async (q) => { await lock(q as never); held(); await new Promise<void>((resolve) => { release = resolve; }); });
        return { taken, done, release: () => release() };
    };
    let counterFree: unknown = null;
    let erased: Promise<unknown> = Promise.resolve();
    // An erasure taking the mark once the turn is masked, its first statement past: the write waits on it, and a deletion then takes the counter.
    world.hooks.onTurn = async () => {
        world.hooks.onTurn = undefined;
        const erasure = holding((q) => q`SELECT mark FROM core.erasure_marks WHERE project_id = ${PROJECT} FOR UPDATE`);
        await reachedBy(erasure.taken, erasure.done, 'the mark taken');
        erased = erasure.done;
        void (async () => {
            while (!await waitingWrite(world)) await new Promise((resolve) => setTimeout(resolve, 5));
            counterFree = await world.h.scratch.sql.begin(async (q) => q`SELECT counter FROM core.deletion_counters WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE} FOR UPDATE NOWAIT`)
                .then(() => true, (error: unknown) => (error as { code?: string }).code);
            erasure.release();
        })();
    };
    const waited = await world.chatted(session, conversationId, { text: TURN });
    await erased;
    assert.deepEqual([waited.answer.status, counterFree], [200, true], JSON.stringify(waited.answer.body));
    const share = holding((q) => q`SELECT counter FROM core.deletion_counters WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE} FOR SHARE`);
    await reachedBy(share.taken, share.done, 'the counter taken');
    const shared = await world.chatted(session, conversationId, { text: TURN });
    share.release();
    await share.done;
    assert.equal(shared.answer.status, 200, JSON.stringify(shared.answer.body));
});

/** Each fact of the masker's answer, as the core reads it back from its completion: a lesson changes it in place before the route reads it. */
const factsOf = (answer: CompletionAnswer) => ((answer.step as { readonly remembered?: RememberedFact[] }).remembered ?? []) as Array<RememberedFact & Record<string, unknown>>;

// @lesson -- red with one identity claimed twice in a statement, or its proposals read apart (services/core/src/repositories/maskedIngest.ts,
// claimPart's DISTINCT ON and the turn's proposals at place 0): a turn and its facts that propose one identity, refused or failing; red with the first
// proposal of a statement claimed though it reads the name in part and another whole: the registry keeps the type that no context gave.
test('@lesson a turn and its two facts that each propose one identity claim it once, in one statement: the turn written, each fact\'s job its name among its own; of a name that one fact reads in part and the next whole, the whole\'s type', WAITS, async (t) => {
    const { world, session, worker, sister, place } = await world_(t);
    // No stage of its facts before the read: a fact's first stage ends its page's job, its type map cleared.
    await worker.close();
    const conversationId = await world.conversation(session);
    answering(world, [{ fact: `${sister} moves to ${place} in May.` }, { fact: `${sister} moves to ${place}.` }]);
    const id = sister.slice('[PERSON_'.length, -1), shop = 'e7'.repeat(8);
    let write: TurnMaskAnswer['write'] | undefined;
    world.hooks.onTurn = (_request, answer) => { write = answer.write; };
    // Each fact proposing the sister the turn proposes, her value beside it, as a masking that mints her would.
    world.hooks.onCompletion = (_request, answer) => {
        const [her, hers] = [write!.identities.find((i) => i.id === id)!, write!.values.find((v) => v.id === id)!];
        factsOf(answer).forEach((fact, at) => {
            const type = at === 0 ? 'LOCATION' : 'ORGANIZATION';
            Object.assign(fact, { kept: fact.kept.filter((k) => k.id !== id), values: [...fact.values, hers, { ...hers, id: shop }], anchors: [...fact.anchors, `[${type}_${shop}]`],
                identities: [...fact.identities, her, { id: shop, class: 'name', type, commitment: shop + her.commitment.slice(16), ...(at === 0 ? { partsOnly: true } : {}) }] });
        });
    };
    const asked = await world.chatted(session, conversationId, { text: TURN });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    const remembered = memoryOf(asked.result).remembered;
    assert.equal(remembered.length, 2);
    const maps = await world.h.scratch.sql<Array<{ type_map: Record<string, string> }>>`
        SELECT type_map FROM core.ingest_jobs WHERE kind = 'page' AND memory_id IN ${world.h.scratch.sql(remembered.map((r) => r.memoryId))}`;
    assert.deepEqual(maps.map((m) => [m.type_map[id], m.type_map[shop]]), [['PERSON', 'ORGANIZATION'], ['PERSON', 'ORGANIZATION']]);
    assert.deepEqual((await world.h.scratch.sql<Array<{ of: string }>>`SELECT entity_type || ' ' || type_version || ' ' || parts_only AS of FROM core.entity_identity
        WHERE entity_id IN (${id}, ${shop}) ORDER BY entity_type`).map((row) => row.of), ['ORGANIZATION 1 false', 'PERSON 1 false']);
});
