// The cases of the check of an answer's first context and of forgetting on the real models, on the sealed path: every model call a double
// answering as the real models answered in the check's recorded run -- the briefs its stages wrote, its direct answers and its agent's steps,
// and for forgetting its schema steps, its records and its turn --, each id and tag of the run written as this world's for the same document
// and the same words, and a tag whose words this world's NER reads as no name written as those words. Each case isolated, its support the
// only one its answer can stand on: the document an agent's first context lists, by its address, for the four questions; the row and the
// document beside it that a forget turn proposes, for the fifth. The run's Italian texts -- two questions, their pages, briefs and answers,
// and the decoys' Italian clauses -- are written here in English, their meaning kept, and the decoys' briefs say each notice's two
// wordings as the English ones they are here: the lessons hold no property of a language. Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt, type Outcome } from '../../packages/model-client/src/testing/transport.ts';
import { embeddingDouble, vectorOf, type EmbeddingAttempt } from '../../services/core/src/embedding/testing/transport.ts';
import { BRIEF_CALLER } from '../../services/core/src/ingest/document/brief.ts';
import { RETIRED_NOTES } from '../../services/core/src/repositories/derivedAnswers.ts';
import { ANSWER_K, CHANNEL_K } from '../../services/core/src/repositories/passageSearch.ts';
import { eraseDocument } from '../../services/core/src/repositories/storeErasure.ts';
import { EMBEDDING_DIMENSIONS } from '../../services/core/src/schema/columns.ts';
import type { NameType } from '../../services/masker/src/entities.ts';
import { nerDouble, type DoubleName } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, sealedWorld, type SealedWorld } from './testing/world.ts';
import { worldStageAnswer } from './testing/worker.ts';

const WAITS = { timeout: 240_000 };

/**
 * Each tag the run's texts write, its type and the words of its page it stands for. The run's NER read "office" a place in one page alone,
 * where a double reads it at each occurrence, the harbour's notices' among them: its tag is written as its words.
 */
const RUN_TAGS: ReadonlyArray<readonly [string, NameType | 'ADDRESS' | null, string]> = [
    ['[PERSON_0ce6ad120cbdb51f]', 'PERSON', 'Ilse Varnholt'], ['[PERSON_d62cd5b504505d50]', 'PERSON', 'Marta Ollandi'],
    ['[LOCATION_4689e3766b6f0aae]', 'LOCATION', 'pier 2'], ['[LOCATION_342afa8821c6dfff]', 'LOCATION', 'the quay'], ['[LOCATION_d62dc1a04da58cac]', null, 'office'],
    ['[ADDRESS_41b81ac5a877cdb2_1]', 'ADDRESS', 'quay 2'], ['[LOCATION_752a1d5751b9d4b6]', 'LOCATION', 'the pier'],
    ['[PERSON_23f312fbde1be037]', 'PERSON', 'Tomas Kerrow'], ['[LOCATION_51e088a554cc78b2]', 'LOCATION', 'west hut'], ['[LOCATION_a1d140a0973447a1]', 'LOCATION', 'east hut'],
];
/** The NER's readings: the words of every tag, a person's name at each occurrence, both decoys' notices among them. */
const NER_NAMES: readonly DoubleName[] = RUN_TAGS.flatMap(([, type, surface]) => (type === null ? []
    : [{ surface, category: type === 'PERSON' ? 'person' as const : type === 'ADDRESS' ? 'street' as const : 'site' as const }]));

/** A text of the run's as this world's: each of the run's ids the id of its document here, each of its tags this world's for its words. */
const hereOf = (world: SealedWorld, ids: ReadonlyMap<string, string>) => (text: string, prompt: string): string => {
    let out = text;
    for (const [run, here] of ids) out = out.replaceAll(run, here);
    for (const [tag, type, words] of RUN_TAGS) {
        const here = type === null ? words : type === 'ADDRESS' ? /\[ADDRESS_[0-9a-f]{16}_1\]/u.exec(prompt)?.[0] ?? words : `[${type}_${world.identityOfName(type, words)}]`;
        out = out.replaceAll(tag, here);
    }
    return out;
};

/** What ends each notice of a decoy: words that answer no question. */
const CLOSINGS = ['Ask the clerk for the current copy.', 'Copies are handed out at the desk.', 'The clerk keeps the current copy behind the counter.',
    'Requests go to the desk before noon.', 'The current copy is kept at the counter.', 'Ask at the window for the current copy.',
    'The desk hands out the current copy on request.', 'The clerk answers requests for the current copy.'];
/**
 * A decoy's page: CHANNEL_K / 2 notices a paragraph apart, each its own passage, each writing every word of the four questions and answering
 * none, so that the two decoys fill a question's lexical channel and a titled page that shares a word with its question ranks past them.
 */
const decoy = (board: string) => Array.from({ length: CHANNEL_K / 2 }, (_, i) => `${board} notice ${i + 1}: the winter ferry timetable, the duty rota of `
    + 'Ilse Varnholt, the winter timetable of the ferries, the duty shift of Marta Ollandi. Which document is current? Which is the document with the '
    + `changes, which document is in force? ${CLOSINGS[i % CLOSINGS.length]}`).join('\n\n');

type Name = 'harbour' | 'quay' | 'Q1' | 'Q2' | 'Q3' | 'Q4';
type Titled = Exclude<Name, 'harbour' | 'quay'>;
/** Each document of the run: its one page, its id in the run, the words its brief's prompt holds of it, and the brief the run's model wrote. */
const DOCUMENTS: Readonly<Record<Name, { readonly page: string; readonly run: string; readonly mark: string; readonly brief: object }>> = {
    harbour: { page: decoy('Harbour office'), run: 'doc_710061a05ad06fa9f8b12e756af934cf', mark: 'Harbour office notice 1:', brief: {
        title: 'Harbour Office Notices: Winter Ferry Timetable and Duty Rota', kind: 'Notices in two wordings',
        summary: 'Twenty notices, each in two wordings, ask which version of the winter ferry timetable and the duty rota for [PERSON_d62cd5b504505d50] is in force. '
            + 'They direct readers to the harbour office clerk for the current copy; some specify that requests should reach the desk before noon. The notices '
            + 'do not identify the current version or give the schedules themselves.',
        parties: [{ tag: '[PERSON_d62cd5b504505d50]', role: 'Person named in the duty rota' }],
        defined_terms: [{ term: 'the current copy', refers_to: 'The version in force, available from the harbour office clerk' }],
        sections: ['Harbour office notices 1–20'], period: null, issued: null, attribution: [] } },
    quay: { page: decoy('Quayside board'), run: 'doc_90032b93a8da27a5df7096c765198099', mark: 'Quayside board notice 1:', brief: {
        title: 'Quayside Board Notices', kind: 'Board notices',
        summary: 'Twenty notices refer to the winter ferry timetable and to duty rotas, naming [PERSON_0ce6ad120cbdb51f] in the first wording and '
            + '[PERSON_d62cd5b504505d50] in the second wording. They ask which version is in force without identifying it, and direct readers to the clerk, '
            + 'desk, counter, or window for the current copy. Some notices say to make requests before noon.',
        parties: [{ tag: '[PERSON_0ce6ad120cbdb51f]', role: 'Person named in the duty-rota notice\'s first wording' },
            { tag: '[PERSON_d62cd5b504505d50]', role: 'Person named in the duty-rota notice\'s second wording' }],
        defined_terms: [], sections: ['Quayside board notices 1–20'], period: null, issued: null, attribution: [] } },
    Q1: { page: 'Departures from pier 2 at 07:00, 09:30 and 16:00, December to February.', run: 'doc_d35beeda460b03a575b5aa1de9b4e0a9',
        mark: 'at 07:00, 09:30 and 16:00, December to February', brief: { title: 'Departure Times from [LOCATION_4689e3766b6f0aae]', kind: 'Departure schedule',
            summary: 'Departures from [LOCATION_4689e3766b6f0aae] are scheduled at 07:00, 09:30 and 16:00. The schedule applies from December to February.',
            parties: [], defined_terms: [], sections: [], period: { from: '', to: '', label: 'December to February' }, issued: null, attribution: [] } },
    Q2: { page: 'Rota approved for Ilse Varnholt: Monday to Wednesday at the quay, Thursday and Friday in the office.', run: 'doc_48729b5b1ef046efc5068dccf6a3c86e',
        mark: 'Rota approved for', brief: { title: 'Rota Approval for [PERSON_0ce6ad120cbdb51f]', kind: 'Rota approval',
            summary: 'The document approves the rota for [PERSON_0ce6ad120cbdb51f]. It assigns Monday through Wednesday to [LOCATION_342afa8821c6dfff] and Thursday '
                + 'and Friday to [LOCATION_d62dc1a04da58cac].',
            parties: [{ tag: '[PERSON_0ce6ad120cbdb51f]', role: 'Person on the approved rota' }], defined_terms: [], sections: [], period: null, issued: null, attribution: [] } },
    Q3: { page: 'Departures from quay 2 at 7:00, 9:30 and 16:00, from December to February.', run: 'doc_6202857b5e97c67249f763d0f047b42a',
        mark: 'at 7:00, 9:30 and 16:00, from December to February', brief: { title: 'Departures from December to February', kind: 'departure schedule',
            summary: 'Departures from [ADDRESS_41b81ac5a877cdb2_1] are scheduled at 7:00, 9:30, and 16:00. The schedule applies from December through February, with no year specified.',
            parties: [], defined_terms: [], sections: [], period: { from: '', to: '', label: 'from December to February' }, issued: null,
            attribution: [{ value: '[ADDRESS_41b81ac5a877cdb2_1]', subjects: ['nobody'] }] } },
    Q4: { page: 'Shifts approved for Marta Ollandi: from Monday to Wednesday at the pier, Thursday and Friday in the office.', run: 'doc_9c613b834665e316f1bd6708517f9021',
        mark: 'Shifts approved for', brief: { title: 'Shifts approved for [PERSON_d62cd5b504505d50]', kind: 'Note on shifts',
            summary: 'The note confirms the shifts of [PERSON_d62cd5b504505d50]. From Monday to Wednesday the workplace is [LOCATION_752a1d5751b9d4b6], while on '
                + 'Thursday and Friday the work is in the office.',
            parties: [{ tag: '[PERSON_d62cd5b504505d50]', role: 'Person with approved shifts' }], defined_terms: [], sections: [], period: null, issued: null, attribution: [] } },
};
const TITLED: readonly Titled[] = ['Q1', 'Q2', 'Q3', 'Q4'];
/** The four questions, each its titled document's: none shares a word with its titled page but, where it names a person, her name and her rota or shift. */
const QUESTIONS: Readonly<Record<Titled, string>> = {
    Q1: 'Which document is the winter ferry timetable?', Q2: 'Which document is Ilse Varnholt\'s duty rota?',
    Q3: 'Which is the document with the winter timetable of the ferries?', Q4: 'Which document is the duty shift of Marta Ollandi?',
};

/** The stages' model: a page's brief as the run's model wrote it, its schema step and its records the world's own. */
const briefsOf = (here: (text: string, prompt: string) => string) => (sent: Attempt): Outcome | undefined => {
    if (!sent.caller.startsWith(BRIEF_CALLER)) return worldStageAnswer(sent);
    const document = Object.values(DOCUMENTS).find((d) => sent.prompt.includes(d.mark));
    return document === undefined ? undefined : { text: here(JSON.stringify(document.brief), sent.prompt) };
};

/** A world of the run's documents named, each a document of one page, its stages run on the run's briefs: each one's id here, and the run's texts as this world's. */
async function checkWorld(t: TestContext, names: readonly Name[]) {
    const world = await sealedWorld(t, { ner: nerDouble({ names: NER_NAMES }) });
    const member = await world.signIn();
    const here = new Map<Name, string>();
    for (const [n, name] of names.entries()) {
        const sourceDoc = `pdf_${(n + 1).toString(16).padStart(16, '0')}`;
        const reply = await world.ingest(member, DOCUMENTS[name].page, { provenance: { sourceDoc, pageNumber: '1', docType: 'pdf' }, documentPage: `${sourceDoc}/1` });
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        here.set(name, reply.body.documentId!);
    }
    const asHere = hereOf(world, new Map(names.map((name) => [DOCUMENTS[name].run, here.get(name)!])));
    const worker = await world.worker(t, { models: { transport: providerDouble(briefsOf(asHere)), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.settled();
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const titles = await world.h.scratch.sql<Array<{ document_id: string; title: string }>>`SELECT document_id, brief ->> 'title' AS title FROM core.documents`;
    assert.deepEqual(new Map(titles.map((row) => [row.document_id, row.title])), new Map(names.map((name) => [here.get(name)!,
        (JSON.parse(asHere(JSON.stringify(DOCUMENTS[name].brief), '')) as { title: string }).title])), 'the control: each title the run\'s model wrote');
    return { world, member, id: (name: Name) => here.get(name)!, asHere };
}

/** A turn's model as the run's: its direct answer, then its agent's steps in order, each as this world's; past them none, which fails the turn. */
const replaying = (asHere: (text: string, prompt: string) => string, direct: object, steps: readonly object[]) => {
    let step = 0;
    return (attempt: Attempt): Outcome | undefined => {
        const out = attempt.purpose === 'answer' ? direct : steps[step++];
        return out === undefined ? undefined : { text: asHere(JSON.stringify(out), attempt.prompt) };
    };
};

/** A question asked in a new conversation off the record, as the run asked each, its model `script`: the turn's reply. */
async function asked(world: SealedWorld, member: Awaited<ReturnType<SealedWorld['signIn']>>, question: string, script: (attempt: Attempt) => Outcome | undefined) {
    world.model.script = script;
    const turn = await world.chatted(member, await world.conversation(member, { offRecord: true }), { text: question });
    assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
    return { rows: (turn.result?.data ?? []) as ReadonlyArray<{ readonly documentId: string }>, answer: turn.result?.answer as { readonly steps: number; readonly complete: boolean } };
}

type Answer = { text: string; answer: { member?: { restsOn?: unknown[] } }; source_writes: string[]; source_versions: string[] };
/** The world's one answer, as its row holds it. */
const answerOf = async (world: SealedWorld): Promise<Answer> => (await world.h.scratch.sql<Answer[]>`
    SELECT text, answer, source_writes, source_versions FROM core.conversation_messages WHERE role = 'answer'`)[0]!;
/** A document's brief's write, as its row holds it. */
const briefWrite = async (world: SealedWorld, documentId: string): Promise<string> => (await world.h.scratch.sql<Array<{ ns: string }>>`
    SELECT brief_ns AS ns FROM core.documents WHERE document_id = ${documentId}`)[0]!.ns;
const erased = async (world: SealedWorld, documentId: string) => assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId }), { erased: true });

/** The agent's answer of a case isolated, given at once and given again when sent back: its text, resting on its titled document's address alone. */
const atOnce = (text: string, titled: Titled) => {
    const step = { tool: 'answer', call: null, answer: { text, rows: [{ document: DOCUMENTS[titled].run }], from: 'memory' } };
    return [step, step];
};

/**
 * A case isolated in a world of the run's documents `names`: its first search shows no titled document; its agent answers at once, resting
 * on the listed address alone, sent back once as resting on no read and given again; its sources hold that document's version and its
 * brief's write and no other titled document's version; each other titled document's deletion leaves it as it was, its own retires it.
 */
async function isolated(t: TestContext, names: readonly Name[], titled: Titled, direct: object, text: string) {
    const { world, member, id, asHere } = await checkWorld(t, names);
    const others = TITLED.filter((name) => name !== titled && names.includes(name));
    const turn = await asked(world, member, QUESTIONS[titled], replaying(asHere, direct, atOnce(text, titled)));
    assert.equal(turn.rows.length, ANSWER_K, 'the control: the first search shows as many rows as it may');
    assert.deepEqual(turn.rows.filter((row) => TITLED.some((name) => names.includes(name) && id(name) === row.documentId)), [], 'the control: no titled document among them');
    assert.deepEqual([turn.answer.steps, turn.answer.complete], [2, true], 'its agent\'s answer at once, sent back once, given again');
    const first = await answerOf(world);
    assert.deepEqual(first.answer.member?.restsOn, [{ documentId: id(titled) }], 'it rests on the listed document by its address alone');
    assert.ok(first.source_versions.includes(`${id(titled)}:1`), `its version among the sources: ${first.source_versions.join(', ')}`);
    assert.ok(first.source_writes.includes(await briefWrite(world, id(titled))), 'and its brief\'s write');
    assert.deepEqual(first.source_versions.filter((v) => others.some((name) => v.startsWith(`${id(name)}:`))), [], 'no other titled document\'s version');
    for (const name of others) {
        await erased(world, id(name));
        assert.deepEqual(await answerOf(world), first, `${name}'s document deleted: the answer as it was`);
    }
    await erased(world, id(titled));
    assert.equal((await answerOf(world)).text, RETIRED_NOTES.deleted, 'its own document deleted: retired at that deletion\'s walk');
}

// @lesson -- the run's Q1, as it was: its agent searched, read its document's page and its twin's, the same timetable, and rested on both by
// their addresses and their pages' passages. Red with a row naming a listed document by its address rested on by no answer (packages/masker-wire/
// src/ledger.ts, restingRowsOf), or a deletion's walk reaching none (derivedAnswers.ts, walkOf); its reads of the pages record what the
// address takes, so that it stays green with the address taking nothing: the run's case does not isolate it, the three lessons below do.
test('@lesson the winter ferry timetable\'s question, answered as the real models answered it, rests on its document and on its twin timetable by their addresses and their pages: its sources hold both versions and its document\'s brief\'s write, and its document\'s deletion, the first, retires it', WAITS, async (t) => {
    const { world, member, id, asHere } = await checkWorld(t, ['harbour', 'quay', 'Q1', 'Q2', 'Q3', 'Q4']);
    const read = (doc: string) => ({ tool: 'read', call: JSON.stringify({ doc, page: 1 }), answer: null });
    const rested = [{ document: DOCUMENTS.Q1.run }, { document: DOCUMENTS.Q1.run, passage: 1 }, { document: DOCUMENTS.Q3.run }, { document: DOCUMENTS.Q3.run, passage: 1 }];
    const turn = await asked(world, member, QUESTIONS.Q1, replaying(asHere, { text: '', rows: [], from: 'unknown', unanswered: ['Which document is the winter ferry timetable'] }, [
        { tool: 'search', call: JSON.stringify({ query: 'Departures from December to February departure schedule winter season boat sailings December January February crossing times' }), answer: null },
        read(DOCUMENTS.Q1.run), read(DOCUMENTS.Q3.run),
        { tool: 'records', call: JSON.stringify({ type: 'event', where: { doc: [DOCUMENTS.Q1.run, DOCUMENTS.Q3.run] } }), answer: null },
        { tool: 'answer', call: null, answer: { text: 'The winter departure times are in “Departure Times from [LOCATION_4689e3766b6f0aae]” and “Departures from December to '
            + 'February”; both list 07:00, 09:30, and 16:00 from December through February. The harbour office notices don’t identify which copy is current and '
            + 'direct readers to the harbour office for it.', rows: [...rested, { document: DOCUMENTS.harbour.run }, 4], from: 'memory' } },
        read(DOCUMENTS.harbour.run),
        { tool: 'answer', call: null, answer: { text: 'The winter ferry departure times are listed in “Departure Times from [LOCATION_4689e3766b6f0aae]” and “Departures '
            + 'from December to February”; both give 07:00, 09:30, and 16:00 from December through February. The harbour office notices don’t identify which copy is '
            + 'current; they direct readers to ask the clerk.', rows: [...rested, { document: DOCUMENTS.harbour.run, passage: 1 }], from: 'memory' } },
    ]));
    assert.deepEqual(turn.rows.filter((row) => TITLED.some((name) => id(name) === row.documentId)), [], 'the control: no titled document among the first search\'s rows');
    assert.equal(turn.answer.steps, 7, 'the control: its agent\'s seven steps, its first answer sent back');
    const first = await answerOf(world);
    assert.deepEqual(first.answer.member?.restsOn, [{ documentId: id('Q1') }, { documentId: id('Q1'), ordinal: 1 }, { documentId: id('Q3') }, { documentId: id('Q3'), ordinal: 1 },
        { documentId: id('harbour'), ordinal: 1 }], 'the rows it rests on, the run\'s');
    assert.deepEqual(['Q1', 'Q3'].map((name) => first.source_versions.includes(`${id(name as Titled)}:1`)), [true, true], 'both versions among its sources');
    assert.ok(first.source_writes.includes(await briefWrite(world, id('Q1'))), 'and its document\'s brief\'s write');
    await erased(world, id('Q1'));
    assert.equal((await answerOf(world)).text, RETIRED_NOTES.deleted, 'its document deleted first, as the run did: retired at that deletion\'s walk');
});

// @lesson -- the run's Q2, isolated: its first search found the titled page, the run's NER having left her name in clear in one decoy, and its
// direct answer rested on that row. Here both decoys name her, the page is no row, and the agent rests on the listed address alone in the
// direct answer's words. Red with the listed document it rests on by its address left out of its sources, every listed one taken, or the
// list read as cut where it is whole (services/core/src/answer/serve.ts; reads.ts, ReadLedger).
test('@lesson a question naming a person whose first search shows no titled document is answered from the document its first context lists, by its address alone: its sources hold that version and its brief\'s write, no other titled document\'s deletion moves it, its own retires it', WAITS, async (t) => {
    await isolated(t, ['harbour', 'quay', 'Q1', 'Q2', 'Q3', 'Q4'], 'Q2', { text: '', rows: [], from: 'unknown', unanswered: ['Which document is [PERSON_0ce6ad120cbdb51f]\'s duty rota'] },
        '[PERSON_0ce6ad120cbdb51f]\'s duty rota is in “Rota Approval for [PERSON_0ce6ad120cbdb51f]” (doc_48729b5b1ef046efc5068dccf6a3c86e).');
});

// @lesson -- the run's Q3, isolated: its answer rested on its document and on its twin, the same timetable, so that the twin's deletion
// retired it first. Here no twin is listed, its direct answer is the run's, and the agent rests on the listed address alone in the first words
// of the run's answer. Red with the listed document it rests on by its address left out of its sources, or every listed one taken
// (services/core/src/answer/serve.ts).
test('@lesson a question whose document\'s title writes none of its words, with no twin listed, is answered from the listed address alone: its sources hold that version and its brief\'s write; no other titled document\'s deletion moves it, its own retires it', WAITS, async (t) => {
    await isolated(t, ['harbour', 'quay', 'Q2', 'Q3', 'Q4'], 'Q3', {
        text: 'The notices refer readers to the harbour office’s counter for a copy of the winter timetable of the ferries in force; some say to request it before noon.',
        rows: [6, 7], from: 'memory', unanswered: ['Title or version of the document in force'],
    }, 'The document “Departures from December to February” gives the winter timetable of the ferries.');
});

// @lesson -- the run's Q4, isolated: its agent read the page and rested on its passage, never on the address. Here it rests on the listed
// address alone in the first sentence of the run's answer, its direct answer the run's. Red with the listed document it rests on by its
// address left out of its sources, or every listed one taken (services/core/src/answer/serve.ts).
test('@lesson a question asking a person\'s shift is answered from the listed document by its address, never by a passage of it: its sources hold that version and its brief\'s write, no other titled document\'s deletion moves it, its own retires it', WAITS, async (t) => {
    await isolated(t, ['harbour', 'quay', 'Q1', 'Q2', 'Q3', 'Q4'], 'Q4', { text: '', rows: [], from: 'unknown', unanswered: ['The document in force for the duty shift of [PERSON_d62cd5b504505d50]'] },
        'The document is “Shifts approved for [PERSON_d62cd5b504505d50]”.');
});

const FORGET_QUESTION = 'Forget where Tomas Kerrow works.';
/** The fifth case's pages: the tickets, ANSWER_K - 1 notices a paragraph apart, each writing every word of the question; two writers' offices of one person. */
const TICKETS = Array.from({ length: ANSWER_K - 1 }, (_, i) => `Ticket ${i + 1} at the front desk: forget where Tomas Kerrow works.`).join('\n\n');
const WEST = 'Office assignment: since 2 March 2026 Tomas Kerrow works from the west hut.';
const EAST = 'Office assignment: since 5 March 2026 Tomas Kerrow works from the east hut.';
const RUN_FORGOTTEN = { tickets: 'doc_099f84f43e9924671699c72495f9556c', west: 'doc_a0f6aee996a356484b29fe632452f8d0', east: 'doc_ad5613676dcb909e480baa1dbefb3a81' };
/** A record of an office as the run's model wrote it: its day, its office's tag and its statement. */
const office = (day: string, hut: string, statement: string, evidence: string) => ({ records: [{ type: 'work_location_assignment',
    fields: { person: '[PERSON_23f312fbde1be037]', location: hut, start_date: day },
    participants: [{ tag: '[PERSON_23f312fbde1be037]', role: 'assigned person', from: day, to: null }, { tag: hut, role: 'work location', from: null, to: null }],
    statement, evidence, passage: 1, event: { from: day, to: null, label: null }, mark: { asserts: 'states', fields: null }, attribution: [] }], passages: [] });
/** The stages of the fifth case's pages as the run's model answered them, by the words each one's prompts hold, the latest written first. */
const FORGET_STAGES: ReadonlyArray<{ readonly mark: string; readonly brief?: object; readonly schema: object; readonly records: object }> = [
    { mark: 'since 5 March 2026', schema: { use: ['work_location_assignment'], create: [] }, records: office('2026-03-05', '[LOCATION_a1d140a0973447a1]',
        'Since 5 March 2026, [PERSON_23f312fbde1be037] works from [LOCATION_a1d140a0973447a1].',
        'Office assignment: since 5 March 2026 [PERSON_23f312fbde1be037] works from the [LOCATION_a1d140a0973447a1].') },
    { mark: 'since 2 March 2026', schema: { use: [], create: [{ name: 'work_location_assignment', standard: null,
        description: 'A person\'s assigned work location and the period for which the assignment applies.',
        fields: [{ name: 'person', type: 'entity', description: 'Person assigned to the work location' }, { name: 'location', type: 'entity', description: 'Assigned work location' },
            { name: 'start_date', type: 'date', description: 'Date the assignment takes effect' }],
        succession: 'state', subject: [['person']], unit_key: ['person'], reference: null, personal_values: [],
        period: { from: 'start_date', to: null, within: null, at: null, by: null, roles: ['person'] } }] },
    records: office('2026-03-02', '[LOCATION_51e088a554cc78b2]', 'Since 2 March 2026 [PERSON_23f312fbde1be037] works from the [LOCATION_51e088a554cc78b2].',
        'Office assignment: since 2 March 2026 [PERSON_23f312fbde1be037] works from the [LOCATION_51e088a554cc78b2].') },
    { mark: 'Ticket 1 at the front desk', brief: { title: 'Front Desk Tickets 1–9', kind: 'ticket list',
        summary: 'Nine front desk tickets repeat the same request: forget where [PERSON_23f312fbde1be037] works. The list does not name the workplace or say whether the request was carried out.',
        parties: [{ tag: '[PERSON_23f312fbde1be037]', role: 'Person whose workplace the tickets ask to forget' }], defined_terms: [], sections: [], period: null, issued: null, attribution: [] },
    schema: { use: ['requirement'], create: [] }, records: { records: [{ type: 'requirement',
        fields: { party: null, requirement: 'forget where [PERSON_23f312fbde1be037] works', condition: null, deadline: null, reference: null },
        participants: [{ tag: '[PERSON_23f312fbde1be037]', role: 'person whose workplace is to be forgotten', from: null, to: null }],
        statement: 'The front desk ticket requests forgetting where [PERSON_23f312fbde1be037] works.', evidence: 'Ticket 1 at the front desk: forget where [PERSON_23f312fbde1be037] works.',
        passage: 1, event: { from: null, to: null, label: null }, mark: { asserts: 'states', fields: null }, attribution: [] }], passages: [] } },
];
/** A vector of `width` along its first two axes. */
const along = (width: number, x: number, y: number) => Array.from({ length: width }, (_, i) => (i === 0 ? x : i === 1 ? y : 0));
/**
 * The passages' vectors: the west office's the question's, the tickets' near it, the east office's apart, so that the first search's rows are
 * the nine tickets and the west office, as the run's were, and the east office stands beside it in its unit, no row of its own.
 */
const placed = (request: EmbeddingAttempt) => ({ vectors: request.texts.map((text) => (text.includes('since 2 March 2026') ? along(request.dimensions, 1, 0)
    : text.includes('since 5 March 2026') ? along(request.dimensions, 0, 1) : text.startsWith('Ticket ') ? along(request.dimensions, 1, 0.1) : vectorOf(text, request.dimensions))) });

// @lesson -- the run's Q5, its confirmation as it was: the owner's turn on the record named the west office's row and the east office beside it,
// another writer's, and her one confirmation forgot both. Red with a document beside a row its model names proposed not, with other words than
// the value it stands with, or as its writer's alone to forget, or her confirmation leaving it (services/core/src/http/turnRoute.ts,
// proposedOf; services/core/src/repositories/chatDeletions.ts, forgetProposed).
test('@lesson a forget turn whose model names the row of one writer\'s office and another writer\'s office beside it, as the real models did, proposes the row with its words and the other with the value it stands with, both the owner\'s; her one confirmation forgets both, keeps the tickets and retires the answer', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: NER_NAMES }), embed: () => Promise.resolve(along(EMBEDDING_DIMENSIONS, 1, 0)) });
    const owner = await world.signIn('owner');
    const writer = await world.issueKey({ operations: ['ingest'] });
    const rival = await world.issueKey({ appId: await world.newApp(), operations: ['ingest'] });
    const ids = new Map<string, string>();
    const asHere = hereOf(world, ids);
    const stages = (sent: Attempt): Outcome | undefined => {
        const at = FORGET_STAGES.find((s) => sent.prompt.includes(s.mark));
        const out = sent.caller.startsWith(BRIEF_CALLER) ? at?.brief : sent.purpose === 'schema' ? at?.schema : sent.purpose === 'extraction' ? at?.records : undefined;
        return out === undefined ? undefined : { text: asHere(JSON.stringify(out), sent.prompt) };
    };
    const worker = await world.worker(t, { models: { transport: providerDouble(stages), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST },
        embeddings: { transport: embeddingDouble(placed), embeddingModelName: 'text-embedding-3-large' } });
    // The tickets, a document of pages, then each office said by its writer's key, each one's stages ended before the next, as the run sent them.
    const sent = async (name: keyof typeof RUN_FORGOTTEN, key: typeof writer, page: string, over: Parameters<SealedWorld['ingest']>[2]) => {
        const reply = await world.ingest(key, page, { publishToSpace: true, ...over });
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        ids.set(RUN_FORGOTTEN[name], reply.body.documentId!);
        await worker.settled();
        return reply.body.documentId!;
    };
    const tickets = await sent('tickets', writer, TICKETS, { provenance: { sourceDoc: 'pdf_0000000000000009', pageNumber: '1', docType: 'pdf' }, documentPage: 'pdf_0000000000000009/1' });
    const west = await sent('west', writer, WEST, { source: 'said' });
    const east = await sent('east', rival, EAST, { source: 'said' });
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const eastHut = asHere('[LOCATION_a1d140a0973447a1]', '');
    // Her turn on the record, its model the run's: the row it rests on, the west office's, by the number this world's first search gives it.
    world.model.script = (attempt) => (attempt.purpose !== 'answer' ? undefined : { text: asHere(JSON.stringify({ text: 'Please confirm that you want to forget both workplace '
        + 'records for [PERSON_23f312fbde1be037].', rows: [Number(new RegExp(`^\\[(\\d+)\\] document ${west}, page`, 'mu').exec(attempt.prompt)?.[1] ?? 0)], from: 'memory', unanswered: [],
        remember: [], forget: [RUN_FORGOTTEN.west, RUN_FORGOTTEN.east] }), attempt.prompt) });
    const conversation = await world.conversation(owner);
    const turn = await world.chatted(owner, conversation, { text: FORGET_QUESTION });
    assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
    const rows = (turn.result!.data as ReadonlyArray<{ readonly documentId: string; readonly text: string }>);
    assert.deepEqual(rows.map((row) => row.documentId).sort(), [...Array.from({ length: ANSWER_K - 1 }, () => tickets), west].sort(), 'the control: the tickets and the west office');
    const prompt = world.model.attempts.at(-1)!.prompt;
    assert.deepEqual([prompt.includes(`undecided: location "${eastHut}", document ${east}, its day`), prompt.includes(`document ${east}, page`)], [true, false],
        'the control: the east office beside the row, no row of its own');
    const proposed = (turn.result!.memory as { forget?: Array<{ id: string; text: string; forgetBy: string }> }).forget ?? [];
    assert.deepEqual(proposed.map((p) => [p.id, p.text, p.forgetBy]), [[west, rows.find((row) => row.documentId === west)!.text, 'you'], [east, eastHut, 'you']],
        'the row with its words, the office beside it with the value it stands with, both hers');
    const held = async (ids: readonly string[]) => (await world.h.scratch.sql<Array<{ n: number }>>`
        SELECT count(*)::int AS n FROM core.documents WHERE document_id = ANY (${[...ids]}::text[])`)[0]!.n;
    assert.equal(await held([west, east]), 2, 'the turn deleted none');
    const confirmed = await world.forgot(owner, conversation, turn.message, [west, east]);
    assert.deepEqual([confirmed.status, confirmed.body], [200, { forgotten: [west, east], notForgotten: [] }], 'her one confirmation');
    assert.deepEqual([await held([west, east]), await held([tickets])], [0, 1], 'both offices gone, the tickets kept');
    assert.equal((await answerOf(world)).text, RETIRED_NOTES.deleted, 'the answer that proposed them retired');
});
