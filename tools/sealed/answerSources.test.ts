// An answer goes with what its model was shown (services/core/src/search/tools.ts, ToolOptions.onFragments; services/core/src/answer/serve.ts, sentOf;
// services/core/src/repositories/derivedAnswers.ts), on the real path: one world whose pages each say a thing of their own, an agent that reads one
// off a tool's reply and gives it in its answer, resting on a row of its first search alone; the page gone, by its deletion or by the erasure of a person
// it names, the turn asked again and its history read. An answer shown a page's words goes with it, whichever tool showed them and whatever it says it
// rests on; one shown none of them, or a count they were in, stays. And what its thread reads by is what its reads saw, whatever more it was shown.
// Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { ANSWER_REQUEST_MS } from '../../packages/masker-wire/src/index.ts';
import { answerWritten, callWritten, chatWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt, type Outcome } from '../../packages/model-client/src/testing/transport.ts';
import { REPLY_MARGIN_MS } from '../../services/core/src/answer/agent.ts';
import { privateTool } from '../../services/core/src/answer/private.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { STAGE_BRIEF } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { RETIRED_NOTES } from '../../services/core/src/repositories/derivedAnswers.ts';
import { ANSWER_K } from '../../services/core/src/repositories/passageSearch.ts';
import { eraseDocument, erasePerson } from '../../services/core/src/repositories/storeErasure.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { worldStageAnswer } from './testing/worker.ts';
import { PROJECT, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 280_000 };
/** What leaves a request the time of its reply and none of an agent's step more. */
const PAST_EVERY_STEP_MS = ANSWER_REQUEST_MS - REPLY_MARGIN_MS;
/** A house a case is of, so that no reply on one shows what another's pages say. */
const HOUSES = ['Halvercombe Lettings', 'Tidemark Lodge', 'Brindlewick Stores', 'Corvane Ferries', 'Duskwater Mill', 'Ellerby Chandlers', 'Fennimore Quarry', 'Gossamer Yards',
    'Harrowgate Tannery', 'Inchmere Salt', 'Jessamy Works', 'Kittering Barge', 'Lorimer Foundry', 'Marrowby Looms', 'Netherby Smithy', 'Ollerton Rigging'] as const;
/** Persons who share a surname two by two; and one whom a page names beside what it says of a house, erased by her tag. */
const [KEEPER, COUSIN, WARDEN, NEPHEW, SCRIBE] = ['Wendeline Okkerby', 'Isolde Okkerby', 'Barnaby Quillfeather', 'Theodora Quillfeather', 'Leocadia Fernsby'] as const;
const NAMES = [...HOUSES.map((surface) => ({ surface, category: 'organization' as const })), ...[KEEPER, COUSIN, WARDEN, NEPHEW, SCRIBE].map((surface) => ({ surface, category: 'person' as const }))];
const text = (name: string, description: string, required = false) => ({ name, type: 'string', description, required });
/** A state any writer's later word closes, and an occurrence. */
const GATE = { name: 'gate', description: 'A gate of a basin: the minute it opens at and what is noted of it.', unitKey: ['gate'], subject: [['gate']], succession: 'state', commonOrder: true,
    fields: [text('gate', 'The gate, by its mark.', true), text('opens', 'The minute of the day it opens at.'), text('note', 'What is noted of it.')] };
/** A state no other writer's word closes: the two stand beside each other. */
const BELL = { ...GATE, name: 'bell', description: 'A bell of a basin: the minute it rings at.', unitKey: ['bell'], subject: [['bell']], commonOrder: false,
    fields: [text('bell', 'The bell, by its mark.', true), text('rings', 'The minute of the day it rings at.')] };
const TASTING = { name: 'tasting', description: 'A tasting held.', unitKey: ['cellar'], subject: [['cellar']], succession: 'each', commonOrder: true,
    fields: [text('cellar', 'The cellar.', true), text('result', 'What came of it.')] };

type Written = { readonly fields: Readonly<Record<string, string>>; readonly participants?: ReadonlyArray<{ readonly tag: string; readonly role: string }>; readonly from?: string; readonly to?: string;
    readonly ends?: true; readonly changes?: true; readonly statement?: string };
/** What a page's stages write of it: the period its brief says it covers, the day it was issued, its records. */
type Script = { readonly period?: { readonly from: string; readonly to: string; readonly label: string }; readonly issued?: string; readonly records?: readonly Written[] };
const scripts = new Map<string, Script>();
/** The stages of the world: a page that opens with "Page" and its number, as its script says; any other the world's own. */
function stages(sent: Attempt): Outcome | undefined {
    const script = scripts.get(/Page (\d+)\./u.exec(sent.prompt)?.[1] ?? '');
    if (script === undefined || !['brief', 'schema', 'extraction'].includes(sent.purpose)) return worldStageAnswer(sent);
    if (sent.purpose === 'brief') return { text: JSON.stringify({ ...STAGE_BRIEF, period: script.period ?? null, issued: script.issued ?? null }) };
    if (sent.purpose === 'schema') return { text: JSON.stringify({ use: [GATE.name, BELL.name, TASTING.name], create: [] }) };
    return { text: JSON.stringify({ passages: [], records: (script.records ?? []).map((r) => {
        const type = 'cellar' in r.fields ? TASTING : 'bell' in r.fields ? BELL : GATE;
        return { type: type.name, fields: { ...Object.fromEntries(type.fields.map((f) => [f.name, null])), ...r.fields }, participants: (r.participants ?? []).map((p) => ({ from: null, to: null, ...p })),
            statement: r.statement ?? `Of ${Object.values(r.fields).join(' ')}.`, evidence: '', passage: 1, event: { from: r.from ?? null, to: r.to ?? null, label: r.from === undefined ? null : 'as noted' }, attribution: [],
            mark: r.ends === true ? { asserts: 'ends', fields: [{ field: 'opens', wrong: null }] } : { asserts: r.changes === true ? 'changes' : 'states', fields: null } };
    }) }) };
}

/** The question every turn asks, whose first search finds the lamps' pages alone, none of a case's. */
const QUESTION = 'Which quorvantine lamps are lit at dusk?';
type Asker = Parameters<SealedWorld['chatted']>[0];
type Call = readonly [tool: string, call: Readonly<Record<string, unknown>>];

/** The one world: its types declared, a member who writes the cases' pages, another who asks; `computed` run once each computation has its reply. */
async function aWorld(t: TestContext, computed: () => void = () => {}) {
    const world = await sealedWorld(t, { ner: nerDouble({ names: NAMES }), computation: async (...asked) => { const reply = await privateTool(...asked); computed(); return reply; } });
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    for (const type of [GATE, BELL, TASTING]) assert.equal((await world.proven(bearer, `/v1/projects/${PROJECT}/types`, type)).status, 201);
    const worker = await world.worker(t, { models: { transport: providerDouble(stages), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await rows(world.h).member(PROJECT, SPACE, 'another-member');
    let [writer, member] = [await world.signIn('another-member'), await world.signIn()];
    /** An app's agent, by its key. */
    const agent = await world.issueKey({ operations: ['ingest', 'search', 'chat'], readSpaceIds: [SPACE] });
    let page = 0;
    /** A page of the memory, once its stages end: its words, what they write of it, and who writes it, the writer unless given. */
    const put = async (words: string, script: Script = {}, over: Parameters<SealedWorld['ingest']>[2] = {}, by: Asker = writer): Promise<string> => {
        page += 1;
        scripts.set(String(page), script);
        const written = await world.ingest(by, `Page ${page}. ${words}`, { publishToSpace: true, ...over });
        assert.equal(written.status, 202, JSON.stringify(written.body));
        await worker.settled();
        return (written.body as { readonly documentId: string }).documentId;
    };
    /** The same page received again under its id, in other words: its version before no reader's. */
    const replaced = async (document: string, words: string) => {
        const [row] = await world.h.scratch.sql<Array<{ memory: string }>>`SELECT pg_catalog.substr(source_doc, 5) AS memory FROM core.documents WHERE document_id = ${document}`;
        const again = await world.ingest(writer, words, { publishToSpace: true, memoryId: row!.memory });
        assert.deepEqual([again.status, (again.body as { readonly documentId?: string }).documentId], [202, document]);
        await worker.settled();
    };
    const lamps: string[] = [];
    for (let k = 0; k < ANSWER_K; k++) lamps.push(((await world.ingest(member, `The quorvantine lamp ${k} is lit at dusk.`, { publishToSpace: true })).body as { readonly documentId: string }).documentId);
    await worker.settled();
    const tag = (name: string) => { const type = name.includes(' Okkerby') || name.includes(' Quillfeather') || name === SCRIBE ? 'PERSON' : 'ORGANIZATION'; return `[${type}_${world.identityOfName(type, name)}]`; };
    /** A day to come, whenever the world is asked: of the fifth year past its clock's, which `ready` sets two days ahead of this machine's where it is behind. */
    const ahead = (n: number, month: number) => day(n, month, new Date(Math.max(world.h.clock.now(), Date.now())).getUTCFullYear() + 5);
    const recordOf = async (document: string) => (await world.h.scratch.sql<Array<{ id: string }>>`SELECT memory_id AS id FROM core.memories WHERE document_id = ${document}`)[0]!.id;
    /**
     * The world once its pages are written: asked two days after the last was received, so that every word of them is of a day past; and, by meaning, a search finds
     * the lamps alone and the nearest records are those of `document`, since a vector's draws are of its text and any may stand near a question's.
     */
    const ready = async (document: string) => {
        world.h.clock.advance(Math.max(0, Date.now() + 2 * 86_400_000 - world.h.clock.now()));
        [writer, member] = [await world.signIn('another-member'), await world.signIn()];
        await world.h.scratch.sql`UPDATE core.passage_lexicon SET embedding = NULL, embedding_model = NULL WHERE document_id <> ALL(${lamps})`;
        await world.h.scratch.sql`DELETE FROM core.record_vectors WHERE memory_id <> ${await recordOf(document)}`;
    };
    /** A turn whose agent makes `calls`, then answers with what `said` finds in its replies, resting on the first row of its first search, or as `more` says. */
    const asked = async (calls: readonly Call[], said: RegExp, consent: { readonly consent?: 'clear' } = {}, more: { readonly rows?: readonly unknown[]; readonly remember?: readonly unknown[]; readonly text?: string; readonly asker?: Asker } = {}) => {
        const asker = more.asker ?? member;
        let step = 0;
        let told: string | undefined;
        world.model.script = (attempt) => {
            if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('No row says.', [], [], [], 'unknown')) };
            const call = calls[step++];
            if (call !== undefined) return { text: JSON.stringify(callWritten(call[0], call[1])) };
            // Off its replies, or, with no call made, off its first context.
            told = said.exec(calls.length === 0 ? attempt.prompt : attempt.prompt.slice(attempt.prompt.indexOf('The steps so far:')))?.[1];
            return { text: JSON.stringify({ ...answerWritten(''), answer: { ...answerWritten(`The book says ${told ?? 'nothing'}.`, more.rows ?? [1]).answer, remember: more.remember ?? [], forget: [] } }) };
        };
        const thread = await world.conversation(asker);
        const turn = await world.chatted(asker, thread, { text: more.text ?? QUESTION }, consent);
        assert.ok(told !== undefined, `its replies do not show it: ${world.model.attempts.at(-1)!.prompt.split('The steps so far:')[1]?.slice(0, 4_000)}`);
        assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
        const again = async () => {
            const { answer } = await world.chatted(asker, thread, { text: more.text ?? QUESTION }, { message: turn.message, idempotencyKey: turn.idempotencyKey, ...consent });
            const history = JSON.stringify((await world.maskedHistory(asker, thread)).page?.data ?? null);
            return { status: answer.status, code: (answer.body as { readonly code?: string }).code, gives: history.includes(`The book says ${told}.`), history };
        };
        const [first] = await world.h.scratch.sql<Array<{ shown: string }>>`SELECT shown::text AS shown FROM core.conversation_messages WHERE role = 'turn' AND conversation_id = ${thread} ORDER BY position DESC LIMIT 1`;
        return { told, turn, thread, again, found: first!.shown };
    };
    return { world, agent, settled: () => worker.settled(), get writer() { return writer; }, get member() { return member; }, put, replaced, tag, ahead, recordOf, ready, asked };
}
type World = Awaited<ReturnType<typeof aWorld>>;
/** What a case writes: the page that says the thing its answer gives, the agent's calls, and where their replies show it. */
type Given = { readonly target: string; readonly calls: readonly Call[]; readonly said: RegExp; readonly rows?: readonly unknown[] };
type Case = { readonly name: string; readonly consent?: 'clear'; readonly given: (w: World, n: number) => Promise<Given>;
    /** How the page goes: deleted, unless a person it names is erased; and before it does, received again in these words. */
    readonly goes?: typeof SCRIBE; readonly replaced?: string;
    /** Whether the answer stays: shown none of the page's words. */
    readonly stays?: true };

const day = (n: number, month = 1, year = 2026) => `${year}-${String(month).padStart(2, '0')}-${String(n).padStart(2, '0')}`;
const mark = (n: number) => `G-${100 + n}`;
/** The records tool's reading of one gate, of a period where asked. */
const gateOf = (n: number, more: Readonly<Record<string, unknown>> = {}): Call => ['records', { type: GATE.name, where: { field: { gate: mark(n) }, ...more } }];
/** Later words of a gate, of other minutes, each from its month: what holds a unit's places of the newest. */
const months = async (w: World, n: number, from = 2) => { for (let k = 0; k < 4; k++) await w.put('Of a gate.', { issued: day(k + 1, 3), records: [{ fields: { gate: mark(n), opens: String(500 + k) }, from: day(1, from + k) }] }); };
const [ONE_VALUE, STATEMENT] = [/"front":\{"opens":\[\{"value":"(\d+)"/u, /"statement":"Gate G-\d+ opens at (\d+)\."/u];
/** A page of one record of a gate, in words of its own, whose keeper a house is. */
const kept = (w: World, n: number, house: string, more: Partial<Written> = {}, words = 'keeps a gate.') => w.put(`${house} ${words}`, { records: [{ fields: { gate: mark(n), opens: String(400 + n) },
    participants: [{ tag: w.tag(house), role: 'keeper' }], statement: `Gate ${mark(n)} opens at ${400 + n}.`, ...more }] });
const tolls = (w: World) => w.put('Tolls.\nVessel | Toll | Kind\nbarge | 17 | river\nketch | 23 | sea');
const moorings = (w: World) => w.put('Moorings.\nBerth | Lampkeeper\nfirst | the elder\nsecond | the younger');
const computed = (name: string, call: Readonly<Record<string, unknown>>, said: RegExp, of: 'tolls' | 'moorings' = 'tolls'): Case[] => ([undefined, 'clear'] as const).map((consent): Case => ({
    name: `a computation, ${consent === undefined ? 'masked' : 'in clear'}: ${name}`, ...(consent === undefined ? {} : { consent }), given: async (w) => {
        const [lines, others] = [await tolls(w), await moorings(w)];
        return { target: of === 'tolls' ? lines : others, calls: [['private', { ...call, rows: { ...call.rows as object, doc: [lines, others] } }]], said, rows: [{ step: 1 }] };
    } }));

const NEAREST = 'record_search: a record, by a version replaced since';
const OTHER_WORDS = 'Nothing of any gate.';
const CASES: readonly Case[] = [
    { name: NEAREST, replaced: OTHER_WORDS, given: async (w, n) => ({ target: await kept(w, n, HOUSES[0], { statement: `Gate ${mark(n)} opens at ${400 + n}.` }), calls: [['record_search', { query: `Gate ${mark(n)} opens at ${400 + n}.` }]], said: new RegExp(`"statement":"Gate ${mark(n)} opens at (\\d+)\\."`, 'u') }) },
    // The records tool: a row's records, and what it says that no record it names does.
    { name: 'records: a value, its record named', given: async (w, n) => ({ target: await kept(w, n, HOUSES[0]), calls: [gateOf(n)], said: ONE_VALUE }) },
    { name: 'records: the same, by a version replaced since', replaced: OTHER_WORDS, given: async (w, n) => ({ target: await kept(w, n, HOUSES[0]), calls: [gateOf(n)], said: ONE_VALUE }) },
    { name: 'records: the same, in clear', consent: 'clear', given: async (w, n) => ({ target: await kept(w, n, HOUSES[0]), calls: [gateOf(n)], said: ONE_VALUE }) },
    { name: 'records: a unit\'s words, which an end alone says', given: async (w, n) => ({ target: await w.put('Of a gate.', { records: [{ fields: { gate: mark(n) }, ends: true }] }), calls: [gateOf(n)], said: /"unit":\{"gate":"(G-\d+)"\}/u }) },
    { name: 'records: since when a value holds', given: async (w, n) => {
        const words = async (k: number) => w.put('Of a gate.', { issued: day(k), records: [{ fields: { gate: mark(n), opens: '415' }, from: day(k) }] });
        const target = await words(5);
        for (const k of [6, 7, 8, 9]) await words(k);
        return { target, calls: [gateOf(n)], said: /"since":\{"opens":"(2026-01-05)"\}/u };
    } },
    { name: 'records: until when a value is attested', given: async (w, n) => {
        const words = async (k: number, to: string) => w.put('Of a gate.', { period: { from: '2025-01-01', to, label: 'a time' }, issued: day(k), records: [{ fields: { gate: mark(n), opens: '415' } }] });
        const target = await words(1, '2025-06-30');
        for (const k of [2, 3, 4]) await words(k, `2025-0${k}-28`);
        return { target, calls: [gateOf(n)], said: /"attested_until":\{"opens":"(2025-07-01)"\}/u };
    } },
    { name: 'records: the day a front next changes', given: async (w, n) => {
        await w.put('Of a gate.', { records: [{ fields: { gate: mark(n), opens: '415' } }] });
        const target = await w.put('Of a gate.', { issued: day(1), records: [{ fields: { gate: mark(n), opens: '430' }, from: w.ahead(1, 2) }] });
        for (const k of [3, 4, 5]) await w.put('Of a gate.', { issued: day(k), records: [{ fields: { gate: mark(n), opens: `44${k}` }, from: w.ahead(1, k) }] });
        return { target, calls: [gateOf(n)], said: new RegExp(`"next_change":"(${w.ahead(1, 2)})"`, 'u') };
    } },
    { name: 'records: the day of an occurrence', given: async (w, n) => {
        const held = async (k: number, issued: number) => w.put('Of a tasting.', { issued: day(issued), records: [{ fields: { cellar: `cellar ${n}` }, from: day(k), to: day(k) }] });
        const target = await held(5, 3);
        // A page issued on that day that tells of another; and three the row names.
        for (const issued of [5, 6, 7, 8]) await held(9, issued);
        return { target, calls: [['records', { type: TASTING.name, where: { field: { cellar: `cellar ${n}` } } }]], said: /"occurrence":\{"status":"held","day":"(2026-01-05)"/u };
    } },
    { name: 'records: the day a value ended', given: async (w, n) => {
        await w.put('Of a gate.', { records: [{ fields: { gate: mark(n), opens: '415' }, from: day(5) }] });
        return { target: await w.put('Of a gate.', { records: [{ fields: { gate: mark(n) }, from: day(20), ends: true }] }), calls: [gateOf(n)], said: /"ended":\[\{"fields":\["opens"\],"day":"(2026-01-20)"/u };
    } },
    { name: 'records: a value of a past period', given: async (w, n) => {
        const target = await w.put('Of a gate.', { issued: day(1), records: [{ fields: { gate: mark(n), opens: '400' }, from: day(1) }] });
        await months(w, n);
        return { target, calls: [gateOf(n, { held_in: [day(10), day(20)] })], said: /"held_in":\{"opens":\[\{"value":"(400)"/u };
    } },
    { name: 'records: the day a value of a past period stopped, by the word that ended it', given: async (w, n) => {
        await w.put('Of a gate.', { issued: day(1), records: [{ fields: { gate: mark(n), opens: '400' }, from: day(1) }] });
        const target = await w.put('Of a gate.', { issued: day(2), records: [{ fields: { gate: mark(n) }, from: day(15), ends: true }] });
        await months(w, n);
        return { target, calls: [gateOf(n, { held_in: [day(10), day(20)] })], said: /"value":"400","from":"2026-01-10","to":"(2026-01-14)"/u };
    } },
    { name: 'records: a role its records write', given: async (w, n) => ({ target: await kept(w, n, HOUSES[1], { participants: [{ tag: w.tag(HOUSES[1]), role: 'sluice warden' }] }),
        calls: [['records', { type: GATE.name, where: { participant: w.tag(HOUSES[1]), role: 'nobody at all' } }]], said: /"roles_written":\[\{"role":"(sluice warden)"/u }) },
    { name: 'records: a row given in parts, its first alone read', given: async (w, n) => ({ target: await w.put('Of a gate.', { records: Array.from({ length: 13 }, (_, k) => ({ fields: { gate: mark(n), opens: '415', note: `${'a long tale of the tide, '.repeat(60)}${k}` } })) }),
        calls: [gateOf(n)], said: /"text":"[^]*?(a long tale of the tide)/u }) },
    // The lines of tables, a computation on them.
    { name: 'table lines: a line', given: async (w) => { const target = await tolls(w); return { target, calls: [['records', { type: 'table_line', where: { doc: target } }]], said: /"cells":\["ketch","(23)"/u }; } },
    { name: 'table lines: the first line of a table that names no such column', given: async (w) => {
        const [lines, target] = [await tolls(w), await moorings(w)];
        return { target, calls: [['records', { type: 'table_line', where: { doc: [lines, target], cell: { Toll: '17' } } }]], said: /"their_first_lines":\[\["Berth","(Lampkeeper)"\]\]/u };
    } },
    ...computed('a sum of lines', { op: 'sum', rows: { value: 'Toll' } }, /"value":(40),"public":true/u),
    ...computed('a count of lines', { op: 'count', rows: { cell: { Kind: 'river' } } }, /"value":(1),"public":true/u),
    ...computed('the lines a selection keeps', { op: 'top', n: 1, rows: { value: 'Toll', label: 'Vessel' } }, /"label":"(ketch)"/u),
    ...computed('the first line of a table it leaves out', { op: 'sum', rows: { value: 'Toll' } }, /"their_first_lines":\[\["Berth","(Lampkeeper)"\]\]/u, 'moorings'),
    // A unit's history, an identity's lists, its graph, the nearest records.
    { name: 'unit_history: a statement', given: async (w, n) => { const target = await kept(w, n, HOUSES[2]); return { target, calls: [['unit_history', { record: [SPACE, await w.recordOf(target)] }]], said: STATEMENT }; } },
    { name: 'unit_history: what closed a statement, a memory that replaced it and states nothing', given: async (w, n) => {
        const first = await w.put('Of a gate.', { records: [{ fields: { gate: mark(n), opens: '415' } }] }, { source: 'said', speaker: 'person' });
        const target = await w.put('Never mind that gate.', {}, { source: 'said', speaker: 'person', replaces: { document: first, because: 'changed' } });
        return { target, calls: [['unit_history', { record: [SPACE, await w.recordOf(first)] }]], said: /"closed_by":\{"record":null,"document":"(doc_[0-9a-f]{32})"/u };
    } },
    { name: 'entity: a record', given: async (w, n) => ({ target: await kept(w, n, HOUSES[3]), calls: [['entity', { tag: w.tag(HOUSES[3]), list: 'records' }]], said: STATEMENT }) },
    { name: 'entity: a record, by a version replaced since', replaced: OTHER_WORDS, given: async (w, n) => ({ target: await kept(w, n, HOUSES[4]), calls: [['entity', { tag: w.tag(HOUSES[4]), list: 'records' }]], said: STATEMENT }) },
    { name: 'entity: a passage', given: async (w) => ({ target: await w.put(`${HOUSES[5]} painted the winch a dull vermilion.`), calls: [['entity', { tag: w.tag(HOUSES[5]), list: 'passages' }]], said: /a dull (vermilion)/u }) },
    { name: 'entity: a role', given: async (w, n) => ({ target: await kept(w, n, HOUSES[6], { participants: [{ tag: w.tag(HOUSES[6]), role: 'lock warden' }] }), calls: [['entity', { tag: w.tag(HOUSES[6]) }]], said: /"roles":\[\{"role":"(lock warden)"/u }) },
    { name: 'entity: a word written as one with a name', given: async (w) => ({ target: await w.put(`${HOUSES[7]} (GSX) keeps a gate.`), calls: [['entity', { tag: w.tag(HOUSES[7]) }]], said: /"written_as_one_with":\[\{"word":"(GSX)"\}\]/u }) },
    { name: 'entity: a name written as one with another', given: async (w) => ({ target: await w.put(`${HOUSES[8]} (${HOUSES[9]}) keeps a gate.`), calls: [['entity', { tag: w.tag(HOUSES[8]) }]], said: /"written_as_one_with":\[\{"tag":"(\[ORGANIZATION_[0-9a-f]{16}\])"/u }) },
    { name: 'entity: who shares a surname, in a summary', given: async (w) => { await w.put(`${KEEPER} keeps a gate.`); return { target: await w.put(`${COUSIN} was seen by the tide.`), calls: [['entity', { tag: w.tag(KEEPER) }]], said: /"likely_same_entity":\[\{"tag":"[^"]*","shares":"(surname)"/u }; } },
    { name: 'entity: who shares a surname, in the list of them', given: async (w) => { await w.put(`${WARDEN} keeps a gate.`); return { target: await w.put(`${NEPHEW} was seen by the tide.`), calls: [['entity', { tag: w.tag(WARDEN), list: 'candidates' }]], said: /"candidates":\[\{"tag":"(\[PERSON_[0-9a-f]{16}\])"/u }; } },
    { name: 'graph: a record', given: async (w, n) => ({ target: await kept(w, n, HOUSES[10]), calls: [['graph', { start: w.tag(HOUSES[10]) }]], said: STATEMENT }) },
    { name: 'graph: a word written as one with a name', given: async (w) => ({ target: await w.put(`${HOUSES[11]} (KTB) keeps a gate.`), calls: [['graph', { start: w.tag(HOUSES[11]) }]], said: /"written_as_one_with":\[\{"word":"(KTB)"\}\]/u }) },
    { name: 'read: a page\'s words', given: async (w) => { const target = await w.put('The capstan is painted a dull ochre.'); return { target, calls: [['read', { doc: target, page: 1 }]], said: /a dull (ochre)/u }; } },
    { name: 'search: a row\'s words', given: async (w) => ({ target: await w.put('The bollard wears a pale verdigris.'), calls: [['search', { query: 'What does the bollard wear, verdigris?' }]], said: /a pale (verdigris)/u }) },
    // A person's erasure, which goes by the writes that name her: a page's words that name her beside what the answer gives.
    { name: 'entity: a role, of a record that names the person erased', goes: SCRIBE, given: async (w, n) => ({ target: await kept(w, n, HOUSES[12], { participants: [{ tag: w.tag(HOUSES[12]), role: 'dyke warden' }, { tag: w.tag(SCRIBE), role: 'scribe' }] }, `keeps a gate, ${SCRIBE} wrote.`),
        calls: [['entity', { tag: w.tag(HOUSES[12]) }]], said: /"roles":\[\{"role":"(dyke warden)"/u }) },
    { name: 'entity: a word written as one with a name, on a page that names the person erased', goes: SCRIBE, given: async (w) => ({ target: await w.put(`${HOUSES[13]} (MRL) keeps a gate, ${SCRIBE} wrote.`), calls: [['entity', { tag: w.tag(HOUSES[13]) }]], said: /"written_as_one_with":\[\{"word":"(MRL)"\}\]/u }) },
    { name: 'records: a value of a past period, of a page that names the person erased', goes: SCRIBE, given: async (w, n) => {
        const target = await w.put(`Of a gate, ${SCRIBE} wrote.`, { issued: day(1), records: [{ fields: { gate: mark(n), opens: '400' }, from: day(1) }] });
        await months(w, n);
        return { target, calls: [gateOf(n, { held_in: [day(10), day(20)] })], said: /"held_in":\{"opens":\[\{"value":"(400)"/u };
    } },
    { name: 'records: the day a value ended, by a memory that names the person erased, replaced it and states nothing', goes: SCRIBE, given: async (w, n) => {
        const first = await w.put('Of a gate.', { issued: day(1), records: [{ fields: { gate: mark(n), opens: '415' }, from: day(1) }] });
        const target = await w.put(`Never mind that gate, ${SCRIBE} said.`, {}, { source: 'said', speaker: 'person', replaces: { document: first, because: 'changed' } });
        // Later words of another field, each closed by the next: they fill the places of the newest, so that no record named is one it closed.
        for (let k = 0; k < 5; k++) await w.put('Of a gate.', { issued: day(k + 1, 3), records: [{ fields: { gate: mark(n), note: `tide ${k}` }, from: day(1, 2 + k) }] });
        return { target, calls: [gateOf(n)], said: /"ended":\[\{"fields":\["opens"\],"day":"(\d{4}-\d\d-\d\d)"/u };
    } },
    { name: 'records: the day a value of a past period stopped, by such a memory', goes: SCRIBE, given: async (w, n) => {
        const first = await w.put('Of a gate.', { records: [{ fields: { gate: mark(n), opens: '415' }, from: day(1) }] }, { source: 'said', speaker: 'person' });
        const target = await w.put(`Never mind that gate, ${SCRIBE} said.`, {}, { source: 'said', speaker: 'person', replaces: { document: first, because: 'changed' } });
        // Another value from the day after, so that the row says no end of its own.
        await w.put('Of a gate.', { records: [{ fields: { gate: mark(n), opens: '430' }, from: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) }] });
        return { target, calls: [gateOf(n, { held_in: [day(10), w.ahead(1, 1)] })],
            said: /"held_in":\{"opens":\[\{"value":"415","from":"2026-01-10","to":"(\d{4}-\d\d-\d\d)"/u };
    } },
    { name: 'unit_history: what closed a statement, such a memory', goes: SCRIBE, given: async (w, n) => {
        const first = await w.put('Of a gate.', { records: [{ fields: { gate: mark(n), opens: '415' } }] }, { source: 'said', speaker: 'person' });
        return { target: await w.put(`Never mind that gate, ${SCRIBE} said.`, {}, { source: 'said', speaker: 'person', replaces: { document: first, because: 'changed' } }), calls: [['unit_history', { record: [SPACE, await w.recordOf(first)] }]],
            said: /"closed_by":\{"record":null,"document":"(doc_[0-9a-f]{32})"/u };
    } },
    { name: 'entity: what closed a record, such a memory', goes: SCRIBE, given: async (w, n) => {
        const first = await w.put(`${HOUSES[14]} keeps a gate.`, { records: [{ fields: { gate: mark(n), opens: '415' }, participants: [{ tag: w.tag(HOUSES[14]), role: 'keeper' }] }] }, { source: 'said', speaker: 'person' });
        return { target: await w.put(`Never mind that gate, ${SCRIBE} said.`, {}, { source: 'said', speaker: 'person', replaces: { document: first, because: 'changed' } }), calls: [['entity', { tag: w.tag(HOUSES[14]), list: 'records' }]],
            said: /"proved_by":\[\{"document":"(doc_[0-9a-f]{32})"/u };
    } },
    // A version that named her, or may have: nothing kept says, once another took its place.
    { name: 'entity: a passage of a version replaced since, the page\'s words now naming the person erased', goes: SCRIBE, replaced: `Nothing of the winch, ${SCRIBE} wrote.`,
        given: async (w) => ({ target: await w.put(`${HOUSES[15]} painted the winch a dull russet, ${SCRIBE} wrote.`), calls: [['entity', { tag: w.tag(HOUSES[15]), list: 'passages' }]], said: /a dull (russet)/u }) },
    // What an answer was shown nothing of: it stays.
    { name: 'records: a statement its row counts and does not name', stays: true, given: async (w, n) => {
        const words = async (k: number) => w.put('Of a gate.', { issued: day(k), records: [{ fields: { gate: mark(n), opens: '415' }, from: day(k) }] });
        await words(5);
        const target = await words(6);
        for (const k of [7, 8, 9]) await words(k);
        return { target, calls: [gateOf(n)], said: /"said_by_total":(5)/u };
    } },
    { name: 'records: a page no reply shows', stays: true, given: async (w, n) => { await kept(w, n, HOUSES[0]); return { target: await w.put('Of a gate.', { records: [{ fields: { gate: `${mark(n)}-other`, opens: '430' } }] }), calls: [gateOf(n)], said: ONE_VALUE }; } },
    { name: 'a computation: a table whose lines it takes no part of', stays: true, given: async (w) => {
        const [lines, target] = [await tolls(w), await w.put('Tolls.\nVessel | Toll | Kind\npunt | 5 | lake')];
        return { target, calls: [['private', { op: 'sum', rows: { doc: [lines, target], value: 'Toll', cell: { Kind: ['river', 'sea'] } } }]], said: /"value":(40),"public":true/u, rows: [{ step: 1 }] };
    } },
];

// @lesson -- red with what a tool's reply shows told to no answer's sources, or told by its document's version where only its write is followed, or by its
// write where its document's version was replaced (services/core/src/search/tools.ts, ToolOptions.onFragments; services/core/src/answer/serve.ts, sentOf;
// services/core/src/http/turnRoute.ts, answerMessage): an answer that gives what a page said, kept in its thread and given again once the page is gone; or
// with an answer that goes with a page none of its replies showed a word of, or only counted.
test('@lesson an answer goes when what a tool showed its model goes, whichever tool showed it, whether or not the answer says it rests on it: its page deleted, a version replaced since too, or a person it names erased; and stays where no reply showed the page\'s words, or a count alone held them', WAITS, async (t) => {
    const w = await aWorld(t);
    const given: Given[] = [];
    for (const [n, c] of CASES.entries()) given.push(await c.given(w, n));
    await w.ready(given[CASES.findIndex((c) => c.name === NEAREST)]!.target);
    const answered: Array<Awaited<ReturnType<World['asked']>>> = [];
    for (const [n, c] of CASES.entries()) {
        const { target, calls, said, rows: rested } = given[n]!;
        const one = await w.asked(calls, said, c.consent === undefined ? {} : { consent: c.consent }, rested === undefined ? {} : { rows: rested });
        assert.ok(!one.found.includes(target), `${c.name}: its first search found the page`);
        answered.push(one);
    }
    w.world.h.clock.advance(61_000);
    // The persons' erasures last: one act takes every page that names her.
    const inOrder = [...CASES.keys()].sort((a, b) => Number(CASES[a]!.goes === SCRIBE) - Number(CASES[b]!.goes === SCRIBE));
    let erased = false;
    for (const n of inOrder) {
        const [c, one, { target }] = [CASES[n]!, answered[n]!, given[n]!];
        await t.test(c.name, async () => {
            if (!erased || c.goes !== SCRIBE) assert.deepEqual([(await one.again()).status, (await one.again()).gives], [200, true], 'the control: before, the turn asked again and its history give it');
            // Before her erasure, which takes every page that names her at once, each of them received again that is to be.
            for (const [k, of] of c.goes !== SCRIBE ? [[n, c] as const] : erased ? [] : [...CASES.entries()].filter(([, x]) => x.goes === SCRIBE)) if (of.replaced !== undefined) await w.replaced(given[k]!.target, of.replaced);
            if (c.goes !== SCRIBE) assert.deepEqual(await eraseDocument(w.world.h.scratch.db, { projectId: PROJECT, documentId: target }), { erased: true });
            else if (!erased) await erasePerson(w.world.h.scratch.db, { projectId: PROJECT, tags: [w.tag(SCRIBE)], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('nothing in clear'); });
            erased ||= c.goes === SCRIBE;
            const { status, code, gives, history } = await one.again();
            const note = RETIRED_NOTES[c.goes === SCRIBE ? 'erased' : 'deleted'];
            if (c.stays === true) assert.deepEqual([status, gives, history.includes(note)], [200, true, false], `${one.told}: the answer stays`);
            else assert.deepEqual([status, code, gives, history.includes(note)], [410, 'answer_retired', false, true], `${one.told}: the answer goes`);
        });
    }
});

// @lesson -- red with what an agent's first context shows of an identity the question names told to no answer's sources (services/core/src/answer/serve.ts,
// summariesOf's `onFragments`): a role its summary lists, given by an answer that calls no tool, outliving the record that writes it.
test('@lesson an answer goes with what its agent\'s first context shows of an identity the question names, no tool called', WAITS, async (t) => {
    const w = await aWorld(t);
    const house = HOUSES[0];
    for (let k = 0; k < ANSWER_K; k++) await w.put(`The quorvantine lamp ${k} of ${house} is lit at dusk, the lamp.`);
    const target = await kept(w, 1, house, { participants: [{ tag: w.tag(house), role: 'sluice warden' }] });
    await w.world.h.scratch.sql`UPDATE core.passage_lexicon SET embedding = NULL, embedding_model = NULL WHERE document_id = ${target}`;
    const one = await w.asked([], /"role":"(sluice warden)"/u, {}, { text: `Which quorvantine lamps of ${house} are lit at dusk?` });
    assert.ok(!one.found.includes(target), 'the control: its first search found lamps alone');
    assert.deepEqual([(await one.again()).status, (await one.again()).gives], [200, true], 'the control: before');
    w.world.h.clock.advance(61_000);
    assert.deepEqual(await eraseDocument(w.world.h.scratch.db, { projectId: PROJECT, documentId: target }), { erased: true });
    assert.deepEqual([(await one.again()).status, (await one.again()).gives], [410, false]);
});

// @lesson -- red with what a reply shows taken for a source as the reply is written, not as a completion shows it (services/core/src/answer/serve.ts, composedOf and
// sentOf), or with the versions its reads saw (composedSaw), or a computation's lines in clear (linesSeen): an answer kept from before a reply no model read, gone
// with the reply's page.
test('@lesson a reply no completion showed its model takes no answer with it: a direct answer kept, the request\'s time run out before the agent\'s next step, stays when the page the reply showed goes -- a role, a table\'s lines, an identity\'s passages, a page read, a sum and a count of lines --, masked and in clear', WAITS, async (t) => {
    const late = () => w.world.h.clock.advance(PAST_EVERY_STEP_MS);
    const w: World = await aWorld(t, late);
    const house = await kept(w, 1, HOUSES[0], { participants: [{ tag: w.tag(HOUSES[0]), role: 'sluice warden' }] });
    const table = await tolls(w);
    await w.ready(house);
    const reads: ReadonlyArray<readonly [what: string, call: Call, target: string]> = [
        ['a role', ['entity', { tag: w.tag(HOUSES[0]) }], house], ['an identity\'s passages', ['entity', { tag: w.tag(HOUSES[0]), list: 'passages' }], house], ['a page read', ['read', { doc: house, page: 1 }], house],
        ['a table\'s lines', ['records', { type: 'table_line', where: { doc: table } }], table], ['a sum of lines', ['private', { op: 'sum', rows: { doc: table, value: 'Toll' } }], table],
        ['a count of lines', ['private', { op: 'count', rows: { doc: table, cell: { Kind: 'river' } } }], table],
    ];
    const answered: Array<{ readonly what: string; readonly again: () => Promise<readonly [number, boolean]> }> = [];
    for (const [what, call, target] of reads) for (const consent of [{}, { consent: 'clear' as const }]) {
        let steps = 0;
        w.world.model.script = (attempt) => {
            if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('The lamps are lit at dusk.', [1], [], [], 'memory', ['who keeps the sluice'])) };
            steps += 1;
            // The agent's first step: once its tool answers, a computation's once it is made, no time is left for the next.
            if (call[0] !== 'private') late();
            return { text: JSON.stringify(callWritten(call[0], call[1])) };
        };
        // Signed in again: each turn runs its request's time out.
        const asker = await w.world.signIn();
        const thread = await w.world.conversation(asker);
        const text = `${QUESTION} And who keeps the sluice?`;
        const turn = await w.world.chatted(asker, thread, { text }, consent);
        const name = `${what}, ${'consent' in consent ? 'in clear' : 'masked'}`;
        assert.equal(turn.answer.status, 200, `${name}: ${JSON.stringify(turn.answer.body)}`);
        assert.deepEqual([turn.answer.status, (turn.result as unknown as { readonly answer: { readonly text: string } }).answer.text, steps], [200, 'The lamps are lit at dusk.', 1], `${name}: ${JSON.stringify(turn.answer.body)}`);
        const [row] = await w.world.h.scratch.sql<Array<{ kept: string[] }>>`SELECT source_versions AS kept FROM core.conversation_messages WHERE role = 'answer' AND conversation_id = ${thread}`;
        assert.ok(row!.kept.length > 0 && !row!.kept.includes(`${target}:1`), `${name}: the lamps' versions kept, the page's not`);
        answered.push({ what: name, again: async () => {
            const later = await w.world.signIn();
            const { answer } = await w.world.chatted(later, thread, { text }, { message: turn.message, idempotencyKey: turn.idempotencyKey, ...consent });
            return [answer.status, JSON.stringify((await w.world.maskedHistory(later, thread)).page?.data ?? null).includes('The lamps are lit at dusk.')] as const;
        } });
    }
    for (const target of [house, table]) assert.deepEqual(await eraseDocument(w.world.h.scratch.db, { projectId: PROJECT, documentId: target }), { erased: true });
    for (const { what, again } of answered) assert.deepEqual(await again(), [200, true], `${what}: the answer stays`);
});

/** Seven tables of three lines whose cells are too long for one reply: their pages, of which a page of lines shows some and is cut before the rest. */
const wideTables = async (w: World): Promise<string[]> => {
    const tables: string[] = [];
    for (let k = 0; k < 7; k++) tables.push(await w.put(`Tolls.\nVessel | Toll\nbarge${k} | ${'nectarine '.repeat(190)}\nketch${k} | 45`));
    return tables;
};

// @lesson -- red with a read's versions told of the rows it read and not of those its reply shows (services/core/src/search/tools.ts, tableLines', an identity's
// passages' and a page's `onVersions`): an answer gone with the document of a line cut away, which its model was never shown; or with none told of a line shown.
test('@lesson an answer goes with no page its reply cut away: of the lines of seven tables and of an identity\'s passages, those shown alone, masked and in clear; and with each of those shown', WAITS, async (t) => {
    const w = await aWorld(t);
    const tables = await wideTables(w);
    const passages: string[] = [];
    for (let k = 0; k < 10; k++) passages.push(await w.put(`${HOUSES[1]} ${'nectarine '.repeat(320)}${k}.`));
    await w.ready(await kept(w, 1, HOUSES[0]));
    const reads: ReadonlyArray<readonly [what: string, call: Call, of: readonly string[]]> = [
        ['table lines', ['records', { type: 'table_line' }], tables], ['an identity\'s passages', ['entity', { tag: w.tag(HOUSES[1]), list: 'passages' }], passages],
    ];
    const answered: Array<{ readonly name: string; readonly one: Awaited<ReturnType<World['asked']>>; readonly shown: readonly string[]; readonly cut: readonly string[] }> = [];
    for (const [what, call, of] of reads) for (const consent of [{}, { consent: 'clear' as const }]) {
        const one = await w.asked([call], /(nectarine)/u, consent);
        const reply = w.world.model.attempts.at(-1)!.prompt.split('Its reply: ')[1]!;
        const [shown, cut] = [of.filter((id) => reply.includes(id)), of.filter((id) => !reply.includes(id))];
        const name = `${what}, ${'consent' in consent ? 'in clear' : 'masked'}`;
        assert.ok(shown.length > 0 && cut.length > 0, `the control: ${name}: ${shown.length} shown, ${cut.length} cut away`);
        answered.push({ name, one, shown, cut });
    }
    w.world.h.clock.advance(61_000);
    const cut = [...new Set(answered.flatMap((a) => a.cut))].filter((id) => !answered.some((a) => a.shown.includes(id)));
    for (const id of cut) assert.deepEqual(await eraseDocument(w.world.h.scratch.db, { projectId: PROJECT, documentId: id }), { erased: true });
    for (const { name, one, cut: of } of answered) {
        assert.ok(of.some((id) => cut.includes(id)), `the control: ${name}: one of those it cut away deleted`);
        const { status, gives } = await one.again();
        assert.deepEqual([status, gives], [200, true], `${name}: the pages it cut away deleted, the answer stays`);
    }
    for (const [at, { shown }] of answered.entries()) if (at % 2 === 0) assert.deepEqual(await eraseDocument(w.world.h.scratch.db, { projectId: PROJECT, documentId: shown[0]! }), { erased: true });
    for (const { name, one } of answered) { const { status, gives } = await one.again(); assert.deepEqual([status, gives], [410, false], `${name}: one of those it showed deleted, it goes`); }
});

// @lesson -- red with the write of a line a computation only counted kept among an answer's sources (services/core/src/repositories/storeReads.ts, readLinesAsRows;
// services/core/src/answer/private.ts, linesOf's `madeOf`): a number of lines gone with the erasure of a person one of them names; or with that of a line whose value
// it took, or shows, left out: a sum her line is part of outliving her erasure.
test('@lesson a count of lines goes with their documents and not with a person one of them names: her erasure leaves the count, takes a sum of the same lines and the lines shown; the table\'s deletion takes the count too, masked and in clear', WAITS, async (t) => {
    const w = await aWorld(t);
    const table = await w.put(`Tolls.\nPayer | Toll | Kind\n${SCRIBE} | 17 | river\n${HOUSES[0]} | 23 | river`);
    await w.ready(await kept(w, 1, HOUSES[1]));
    const calls: ReadonlyArray<readonly [what: string, call: Call, said: RegExp, stays: boolean]> = [
        ['a count', ['private', { op: 'count', rows: { doc: table, cell: { Kind: 'river' } } }], /"value":(2),"public":true/u, true],
        ['a sum', ['private', { op: 'sum', rows: { doc: table, value: 'Toll' } }], /"value":(40),"public":true/u, false],
        ['the lines', ['records', { type: 'table_line', where: { doc: table } }], /"cells":\["[^"]*","(23)"/u, false],
    ];
    const answered: Array<{ readonly name: string; readonly one: Awaited<ReturnType<World['asked']>>; readonly stays: boolean }> = [];
    for (const [what, call, said, stays] of calls) for (const consent of [{}, { consent: 'clear' as const }]) {
        const one = await w.asked([call], said, consent, call[0] === 'private' ? { rows: [{ step: 1 }] } : {});
        answered.push({ name: `${what}, ${'consent' in consent ? 'in clear' : 'masked'}`, one, stays });
    }
    w.world.h.clock.advance(61_000);
    await erasePerson(w.world.h.scratch.db, { projectId: PROJECT, tags: [w.tag(SCRIBE)], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('nothing in clear'); });
    for (const { name, one, stays } of answered) { const { status, gives } = await one.again(); assert.deepEqual([status, gives], stays ? [200, true] : [410, false], `${name}, a person of a line erased`); }
    assert.deepEqual(await eraseDocument(w.world.h.scratch.db, { projectId: PROJECT, documentId: table }), { erased: true });
    for (const { name, one } of answered) { const { status, gives } = await one.again(); assert.deepEqual([status, gives], [410, false], `${name}, its table deleted`); }
});

type Remembered = { readonly memory: { readonly remembered: ReadonlyArray<{ readonly replaces?: { readonly document: string }; readonly replacement?: string }> } };
// @lesson -- red with a fact bound to what it replaces at a version a reply alone showed words of (services/core/src/http/turnRoute.ts, shownOf: `sources.versions`,
// never `shown`), or at none its reads saw (services/core/src/search/tools.ts, ToolOptions.onVersions): which memories a turn may replace moved by what its answer falls with.
test('@lesson what a turn\'s fact replaces is what its reads saw, whatever more its replies are told of: the document of a search\'s row, of an identity\'s passage, of a page read or of the end a unit\'s row tells, bound; that of a record of a list, of a graph\'s edge, of a unit\'s row or of its history, or one no reply shows, not bound; masked and in clear alike', WAITS, async (t) => {
    const w = await aWorld(t);
    const house = HOUSES[0];
    const target = await kept(w, 1, house, {}, 'painted the winch a dull vermilion.');
    const other = await w.put('The capstan is painted a dull ochre.');
    // Gates apart from the first, whose page the facts bound to it close.
    const standing = await w.put('Of a gate.', { records: [{ fields: { gate: mark(2), opens: '415' } }] });
    await w.put('Of a gate.', { records: [{ fields: { gate: mark(3), opens: '415' }, from: day(5) }] });
    const ending = await w.put('Of a gate.', { records: [{ fields: { gate: mark(3) }, from: day(20), ends: true }] });
    await w.ready(target);
    const record = await w.recordOf(target);
    const FACT = 'The pennant is green now.';
    const reads: ReadonlyArray<readonly [what: string, call: Call, said: RegExp, document: string, replacement: string]> = [
        ['a search\'s row', ['search', { query: 'What is vermilion?' }], /a dull (vermilion)/u, target, 'bound'],
        ['an identity\'s passage', ['entity', { tag: w.tag(house), list: 'passages' }], /a dull (vermilion)/u, target, 'bound'],
        ['a page read', ['read', { doc: target, page: 1 }], /a dull (vermilion)/u, target, 'bound'],
        ['an identity\'s record', ['entity', { tag: w.tag(house), list: 'records' }], STATEMENT, target, 'unbound'],
        ['a graph\'s edge', ['graph', { start: w.tag(house) }], STATEMENT, target, 'unbound'],
        ['a statement of a unit\'s history', ['unit_history', { record: [SPACE, record] }], STATEMENT, target, 'unbound'],
        ['the nearest record', ['record_search', { query: 'Who keeps the gate?' }], STATEMENT, target, 'unbound'],
        ['a unit\'s row', gateOf(2), ONE_VALUE, standing, 'unbound'],
        ['the end a unit\'s row tells', gateOf(3), /"ended":\[\{"fields":\["opens"\],"day":"(2026-01-20)"/u, ending, 'bound'],
        ['a page no reply shows', ['entity', { tag: w.tag(house), list: 'records' }], STATEMENT, other, 'unbound'],
    ];
    for (const consent of [undefined, 'clear'] as const) for (const [what, call, said, document, replacement] of reads) {
        const { turn } = await w.asked([call], said, consent === undefined ? {} : { consent }, { text: `${FACT} ${QUESTION}`, remember: [{ fact: FACT, said: [FACT], replaces: { document, because: 'changed' } }] });
        const { remembered } = (turn.result as unknown as Remembered).memory;
        assert.deepEqual(remembered.map((fact) => [fact.replaces?.document, fact.replacement]), [[document, replacement]], `${what}, ${consent ?? 'masked'}`);
    }
});

type Kept = { readonly memory: { readonly remembered: ReadonlyArray<{ readonly memoryId: string; readonly published: boolean; readonly readers: string; readonly keptPrivate?: string }>;
    readonly publication?: { readonly from: string; readonly readers: string } } };
/** A memory said, as a key's agent's or as a person's: no list of the documents an agent's first context shows holds its brief, whose writer marks a thread too. */
const said = (w: World, by: Asker) => ({ source: 'said' as const, ...(by === w.agent ? {} : { speaker: 'person' as const }) });
/** A record of a gate that a statement of `by` closed, which a person's closed in turn. */
const closedSince = async (w: World, n: number, house: string, by: Asker) => {
    const target = await kept(w, n, house, { from: day(5) });
    await w.put('Of a gate.', { records: [{ fields: { gate: mark(n), opens: '430' }, from: day(10), changes: true }] }, said(w, by), by);
    await w.put('Of a gate.', { records: [{ fields: { gate: mark(n), opens: '445' }, from: day(15), changes: true }] });
    return target;
};
/**
 * Where a reply shows a word of a page beside a record another wrote: each with the page's words by `by`, all else by a person, the agent's call and where its reply
 * shows it. The page is told by where it is written, by which an answer goes with it: and by who wrote it, by which its thread keeps what it remembers to its asker.
 */
const BESIDE: ReadonlyArray<readonly [what: string, given: (w: World, n: number, by: Asker) => Promise<{ readonly call: Call; readonly said: RegExp }>]> = [
    ['a record\'s mark, what closed it closed itself since', async (w, n, by) => {
        const house = HOUSES[n % HOUSES.length]!;
        await closedSince(w, n, house, by);
        return { call: ['entity', { tag: w.tag(house), list: 'records' }], said: /"standing":"(earlier)"/u };
    }],
    ['what stands beside a record, in an identity\'s list', async (w, n, by) => {
        const house = HOUSES[n % HOUSES.length]!;
        await w.put(`${house} keeps a bell.`, { records: [{ fields: { bell: mark(n), rings: '415' }, participants: [{ tag: w.tag(house), role: 'keeper' }] }] });
        await w.put('Of a bell.', { records: [{ fields: { bell: mark(n), rings: '681' }, changes: true }] }, said(w, by), by);
        return { call: ['entity', { tag: w.tag(house), list: 'records' }], said: /"field":"rings","value":"(681)"/u };
    }],
    ['what stands beside a record, in a graph', async (w, n, by) => {
        const house = HOUSES[n % HOUSES.length]!;
        await w.put(`${house} keeps a bell.`, { records: [{ fields: { bell: mark(n), rings: '415' }, participants: [{ tag: w.tag(house), role: 'keeper' }] }] });
        await w.put('Of a bell.', { records: [{ fields: { bell: mark(n), rings: '682' }, changes: true }] }, said(w, by), by);
        return { call: ['graph', { start: w.tag(house) }], said: /"field":"rings","value":"(682)"/u };
    }],
    ['the day a value ended', async (w, n, by) => {
        await w.put('Of a gate.', { records: [{ fields: { gate: mark(n), opens: '415' }, from: day(5) }] });
        await w.put('Of a gate.', { records: [{ fields: { gate: mark(n) }, from: day(20), ends: true }] }, said(w, by), by);
        return { call: gateOf(n), said: /"ended":\[\{"fields":\["opens"\],"day":"(2026-01-20)"/u };
    }],
    ['a value of a past period', async (w, n, by) => {
        await w.put('Of a gate.', { issued: day(1), records: [{ fields: { gate: mark(n), opens: '400' }, from: day(1) }] }, said(w, by), by);
        await months(w, n);
        return { call: gateOf(n, { held_in: [day(10), day(20)] }), said: /"held_in":\{"opens":\[\{"value":"(400)"/u };
    }],
    ['a record a unit\'s row lists', async (w, n, by) => {
        await w.put('Of a gate.', { records: [{ fields: { gate: mark(n), opens: '415' }, from: day(5) }] }, said(w, by), by);
        await w.put('Of a gate.', { records: [{ fields: { gate: mark(n), opens: '430' }, from: day(20), changes: true }] });
        return { call: gateOf(n), said: /"earlier":\{"count":1,"newest":\[\["[^"]*","([0-9a-f]{32})"\]\]/u };
    }],
    ['what closed a statement of a unit\'s history, a memory that states nothing', async (w, n, by) => {
        const first = await w.put('Of a gate.', { records: [{ fields: { gate: mark(n), opens: '415' } }] }, { source: 'said', speaker: 'person' });
        await w.put('Never mind that gate.', {}, { ...said(w, by), replaces: { document: first, because: 'changed' } }, by);
        return { call: ['unit_history', { record: [SPACE, await w.recordOf(first)] }], said: /"closed_by":\{"record":null,"document":"(doc_[0-9a-f]{32})"/u };
    }],
    ['the greatest of more lines than the cells a computation shows', async (w, n, by) => {
        const lines = await w.put(`Tolls.\nVessel | Toll\n${Array.from({ length: 9 }, (_, k) => `barge${k} | ${20 + k}`).join('\n')}`);
        const most = await w.put(`Tolls.\nVessel | Toll\nketch | ${700 + n}`, {}, said(w, by), by);
        return { call: ['private', { op: 'max', rows: { doc: [lines, most], value: 'Toll' } }], said: new RegExp(`"value":(${700 + n}),"public":true`, 'u') };
    }],
    ['who shares a person\'s surname', async (w, _, by) => {
        const [one, other] = by === w.agent ? [KEEPER, COUSIN] : [WARDEN, NEPHEW];
        await w.put(`${one} keeps a gate.`);
        await w.put(`${other} was seen by the tide.`, {}, said(w, by), by);
        return { call: ['entity', { tag: w.tag(one) }], said: /"likely_same_entity":\[\{"tag":"[^"]*","shares":"(surname)"/u };
    }],
];

// @lesson -- red with what stands beside a record or closed it, an end, a value of a past period or a record a row's lists name told by where it is written and not
// by who wrote it (services/core/src/repositories/storeReads.ts, SaidIn; services/core/src/search/written.ts, Fragment): a fact remembered after an agent's words
// published to the Space in a person's name; or with a person's words, or a key's own, taken for an agent's.
test('@lesson an agent\'s words mark a thread wherever a reply shows them, beside a record another wrote: what closed it or stands beside it, an end, a value of a past period, a record a row lists, the greatest of some lines, who shares a surname; a fact remembered after is kept to its asker, a member or another app\'s key, until a gesture of theirs publishes it; the same words a person\'s, or the asking key\'s own, publish', WAITS, async (t) => {
    const w = await aWorld(t);
    const cases: Array<{ readonly what: string; readonly by: 'an agent' | 'a person'; readonly call: Call; readonly said: RegExp }> = [];
    let n = 0;
    for (const by of ['an agent', 'a person'] as const) for (const [what, given] of BESIDE) cases.push({ what, by, ...await given(w, n++, by === 'an agent' ? w.agent : w.writer) });
    await w.ready(await closedSince(w, 60, HOUSES[15], w.agent));
    cases.push({ what: 'what closed the nearest record', by: 'an agent', call: ['record_search', { query: 'Which gate opens?' }], said: /"closed_by":\{"document":"doc_[0-9a-f]{32}","record":"[0-9a-f]{32}","day":"(2026-01-10)"/u });
    const rival = await w.world.issueKey({ appId: await w.world.newApp(), operations: ['ingest', 'search', 'chat'], readSpaceIds: [SPACE] });
    const documents = async () => (await w.world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents`).map((d) => d.id);
    const written = new Set(await documents());
    const FACT = 'The pennant is green now.';
    let gestures = 0;
    for (const { what, by, call, said } of cases) for (const [who, asker] of [['a member', w.member], ['another app\'s key', rival], ['its own key', w.agent]] as const) {
        const one = await w.asked([call], said, {}, { text: `${FACT} ${QUESTION}`, remember: [{ fact: FACT, said: [FACT], replaces: null }], asker });
        const name = `${what}, by ${by}, to ${who}`;
        const [row] = await w.world.h.scratch.sql<Array<{ marked: boolean }>>`SELECT agent_text AS marked FROM core.conversations WHERE conversation_id = ${one.thread}`;
        const { remembered: [held] } = (one.turn.result as unknown as Kept).memory;
        const agents = by === 'an agent' && who !== 'its own key';
        assert.deepEqual([row!.marked, held!.published, held!.readers, held!.keptPrivate], agents ? [true, false, 'you', 'agent_text'] : [false, true, 'members', undefined], name);
        if (agents && gestures < 2) {
            gestures += 1;
            await w.settled();
            const gesture = await w.world.chatted(asker, one.thread, { text: 'Share it.' }, { want: 'rows', publish: held!.memoryId });
            assert.equal(gesture.answer.status, 200, `${name}: ${JSON.stringify(gesture.answer.body)}`);
            const { publication } = (gesture.result as unknown as Kept).memory;
            assert.deepEqual([publication?.from, publication?.readers], [held!.memoryId, 'members'], `${name}: published by a gesture`);
        }
        // What it remembered goes before the next turn, which would be shown it: a key's own is an agent's words.
        for (const id of await documents()) if (!written.has(id)) assert.deepEqual(await eraseDocument(w.world.h.scratch.db, { projectId: PROJECT, documentId: id }), { erased: true });
    }
    assert.equal(gestures, 2, 'the control: a member\'s gesture and a key\'s');
});

// @lesson -- red with a turn's history read by every version its answer keeps (services/core/src/repositories/conversationTurns.ts, versionsSeen; services/core/src/
// http/turnRoute.ts, answerKept), not by those its reads saw alone: a name of a table's line that a masked turn's computation named, given in clear by its history
// because the answer falls with the table; or with nothing kept of what the answer falls with, the table deleted.
test('@lesson what an answer keeps of what it was shown, beside what its reads saw, is what it falls with and nothing its thread reads by: a masked turn that rests on a line its computation named has that line\'s name withheld in its history in clear, and goes with the line\'s table', WAITS, async (t) => {
    const w = await aWorld(t);
    const house = HOUSES[0];
    const tables = [await w.put(`Tolls.\nPayer | Toll\n${house} | 17`), await w.put(`Tolls.\nPayer | Toll\n${house} | 23`)];
    const [first] = tables;
    await w.ready(await kept(w, 1, HOUSES[1]));
    const { thread, again } = await w.asked([['private', { op: 'sum', rows: { doc: tables, value: 'Toll', distinct: 'Payer' } }]], /"units_stated_twice":\[\{"unit":"(\[ORGANIZATION_[0-9a-f]{16}\])"/u, {},
        { rows: [{ document: first!, table: 1, line: 2 }] });
    const [row] = await w.world.h.scratch.sql<Array<{ versions: string[]; seen: number }>>`SELECT source_versions AS versions, (answer ->> 'versionsSeen')::int AS seen FROM core.conversation_messages
        WHERE role = 'answer' AND conversation_id = ${thread}`;
    assert.deepEqual([row!.versions.length > row!.seen, tables.every((id) => row!.versions.slice(row!.seen).includes(`${id}:1`)), tables.some((id) => row!.versions.slice(0, row!.seen).includes(`${id}:1`))], [true, true, false],
        'its row keeps the tables among what it was shown, none among what its reads saw');
    const inClear = async () => (((await w.world.history(w.member, thread)).rendered?.data[1] as { readonly values?: ReadonlyArray<{ readonly tag: string; readonly value?: string; readonly reason?: string }> } | undefined)?.values ?? [])
        .filter((v) => v.tag === w.tag(house)).map((v) => v.value ?? v.reason);
    assert.deepEqual(await inClear(), ['not_held'], 'its history in clear: the name of a line its reads saw at no version');
    w.world.h.clock.advance(61_000);
    assert.deepEqual(await eraseDocument(w.world.h.scratch.db, { projectId: PROJECT, documentId: tables[1]! }), { erased: true });
    assert.deepEqual([(await again()).status, (await again()).gives], [410, false], 'and the answer goes with a table of the two');
});

// @lesson -- red with a turn asked again, or a history, that reads by every version its row keeps (services/core/src/repositories/conversationTurns.ts, versionsSeen):
// a document its replies showed at another version than its reads saw read as one seen at two, whose names no reply in clear hands on.
test('@lesson a turn asked again in clear, and its history, read by the first versions its row counts as those its reads saw, whatever more it keeps', WAITS, async (t) => {
    const w = await aWorld(t);
    const house = HOUSES[0];
    const target = await w.put(`${house} painted the winch a dull vermilion.`);
    await w.ready(await kept(w, 1, HOUSES[1]));
    const { turn, thread } = await w.asked([['entity', { tag: w.tag(house), list: 'passages' }]], /"text":"[^"]*(\[ORGANIZATION_[0-9a-f]{16}\]) painted/u, { consent: 'clear' }, { rows: [{ document: target, passage: 1 }] });
    type Valued = { readonly values?: ReadonlyArray<{ readonly tag: string; readonly value?: string; readonly reason?: string }> };
    const named = (values: Valued | undefined) => (values?.values ?? []).filter((v) => v.tag === w.tag(house)).map((v) => v.value ?? v.reason);
    const again = async () => named(((await w.world.chatted(w.member, thread, { text: QUESTION }, { message: turn.message, idempotencyKey: turn.idempotencyKey, consent: 'clear' })).rendered as { readonly answer?: Valued } | null)?.answer);
    const history = async () => named((await w.world.history(w.member, thread)).rendered?.data[1] as Valued | undefined);
    assert.deepEqual([await again(), await history()], [[house], [house]], 'the control: the name of the passage it rests on');
    await w.world.h.scratch.sql`UPDATE core.conversation_messages SET answer = answer || pg_catalog.jsonb_build_object('versionsSeen', pg_catalog.cardinality(source_versions)),
        source_versions = source_versions || ARRAY[${`${target}:7`}] WHERE role = 'answer' AND conversation_id = ${thread}`;
    assert.deepEqual([await again(), await history()], [[house], [house]], 'the same, one more version kept past those counted');
});
