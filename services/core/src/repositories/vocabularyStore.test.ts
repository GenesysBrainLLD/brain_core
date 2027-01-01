// The store of a project's clear vocabulary (services/core/src/schema/clear-vocabulary.ts; documentStages.ts, the stages' units;
// vocabularySummary.ts): each unit's entries as the masker answered them and the ids its rows' tags name, written by the stage that stores
// the unit, gone with it, counted by the database at the commit in the parts its audience gives it and never above what the units show;
// the summary a question carries, summaryOf's over a view whose units here are all the project's: the world's writer's. Every value is
// invented: an entry here is a string of the grammar made of a word, no masker's. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { REDACTED, VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, VOCABULARY_MOST_KEYS } from '../../../../packages/gbtag/src/index.ts';
import { summaryOf } from '../../../../packages/gbtag/src/testing/summary.ts';
import { inClientForm } from '../../../../packages/masker-wire/src/index.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import { UNIT_MOST_ENTRIES } from '../schema/clear-vocabulary.ts';
import { eraseDocument, erasePerson, type ClearFormsRewrite } from './storeErasure.ts';
import { aheadOf } from './testing/held.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { heldWaiters, waitsOf } from './testing/waits.ts';
import { searchWorld } from './testing/searchWorld.ts';
import {
    WAITS, claimed, derivedMasker, embedder, firstPorts, laterDoubles, laterPorts, markTaken, receive, stageJob, stageWorld, threadOf, throughStages, type LaterDoubles, type StageWorld,
} from './testing/stageWorld.ts';
import { RETIRED_NOTES } from './derivedAnswers.ts';
import { postgresError } from './postgresError.ts';
import { VocabularySummaryFailure } from './statementFailures.ts';
import { viewParts } from './readRule.ts';
import { readViewVocabulary } from './vocabularySummary.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const HER = `[PERSON_${'a1'.repeat(8)}]`;
const HIM = `[PERSON_${'b2'.repeat(8)}]`;
/** The erasure key of her name in clear (ek1_), invented. */
const HER_KEY = `ek1_${'a'.repeat(64)}`;
const hex = (bytes: number): string => randomBytes(bytes).toString('hex');

/** An entry of the grammar invented of a phrase: its word count, then 20 base64url characters of its digest. */
const entry = (phrase: string): string => `${phrase.split(' ').length}${createHash('sha256').update(`TEST ${phrase}`).digest('base64url').slice(0, 20)}`;
/** A text's entries as the doubles invent them: one for each word of it, lower case, each once. */
const entriesOf = (text: string): string[] => [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(entry))].sort();
/** The entries of the words a masked text shows in clear: those outside its tags and its [REDACTED]. */
const shownIn = (text: string): string[] => entriesOf(text.replaceAll(/\[[^\]]*\]/gu, ' '));

type Unit = { readonly page: number | null; readonly memoryId: string | null; readonly typeName: string | null; readonly entries: string[]; readonly ids: string[] };

/** The project's units, each by its owner, its lists sorted: pages and the brief by page, then records, then types. */
async function unitsOf(projectId: string): Promise<Unit[]> {
    const rows = await s.sql<Array<{ page: number | null; memory_id: string | null; type_name: string | null; entries: string[]; ids: string[] }>>`
        SELECT page, memory_id, type_name, entries, ids FROM core.vocabulary_units WHERE project_id = ${projectId}
        ORDER BY page NULLS LAST, memory_id NULLS LAST, type_name`;
    return rows.map((r) => ({ page: r.page, memoryId: r.memory_id, typeName: r.type_name, entries: [...r.entries].sort(), ids: [...r.ids].sort() }));
}

type UnitAudience = { audience_space: string | null; audience_owner_kind: string | null; audience_owner_id: string | null; audience_published: boolean | null };

/** The parts a unit is counted in by its audience: the catalog's for a type's version; its owner's published or not; a published one's Space's too. */
const partsOfUnit = (u: UnitAudience): string[] => (u.audience_space === null ? ['catalog||'] : [
    `${u.audience_published ? 'published' : 'unpublished'}|${u.audience_space}|${u.audience_owner_kind}/${u.audience_owner_id}`,
    ...(u.audience_published ? [`space|${u.audience_space}|`] : []),
]);

/**
 * The project's counts by part and the counts its units show by part, each a map, and the parts held: the database's must be the units'
 * at every commit, no part held without a count; `shown`, each value by the units that show it, whatever their parts.
 */
async function countsOf(projectId: string) {
    const counted = await s.sql<Array<{ part: string; value: string; units: number }>>`SELECT kind || '|' || space_id || '|' || CASE WHEN owner_kind = '' THEN ''
        ELSE owner_kind || '/' || owner_id END AS part, value, units FROM core.vocabulary_counts WHERE project_id = ${projectId}`;
    const held = await s.sql<Array<{ part: string }>>`SELECT kind || '|' || space_id || '|' || CASE WHEN owner_kind = '' THEN '' ELSE owner_kind || '/' || owner_id END AS part
        FROM core.vocabulary_parts WHERE project_id = ${projectId}`;
    const units = await s.sql<Array<UnitAudience & { values: string[] }>>`SELECT audience_space, audience_owner_kind, audience_owner_id, audience_published,
        ARRAY(SELECT DISTINCT v FROM pg_catalog.unnest(entries || ids) AS v) AS values FROM core.vocabulary_units WHERE project_id = ${projectId}`;
    const byPart = new Map<string, number>();
    const shown = new Map<string, number>();
    for (const unit of units) {
        for (const value of unit.values) shown.set(value, (shown.get(value) ?? 0) + 1);
        for (const part of partsOfUnit(unit)) for (const value of unit.values) byPart.set(`${part} ${value}`, (byPart.get(`${part} ${value}`) ?? 0) + 1);
    }
    return { counted: new Map(counted.map((r) => [`${r.part} ${r.value}`, r.units])), byPart, shown, held: held.map((r) => r.part).sort(), parts: [...new Set(counted.map((r) => r.part))].sort() };
}

/** The counts are what the units show, part by part and value by value, none above and none missing, every part held counting; the project's values by their units. */
async function countsHold(projectId: string, where: string): Promise<Map<string, number>> {
    const { counted, byPart, shown, held, parts } = await countsOf(projectId);
    assert.deepEqual([...counted].sort(), [...byPart].sort(), `${where}: the counts are the units', part by part`);
    assert.deepEqual(held, parts, `${where}: a part held is a part that counts`);
    return shown;
}

/** The summary of the world's writer's view, in the world's Space: every unit of these lessons is the writer's or the catalog's. */
const writerSummary = async (w: StageWorld) => (await readViewVocabulary(s.db, w.projectId, viewParts({ kind: 'subject', subject: w.writer }, [w.clusterId]))).summary;

/** A version's first stage, claimed and run to its commit; the second stage it enqueued claimed and left, so that the next claim is its own. */
async function firstStage(w: StageWorld, written: Awaited<ReturnType<typeof receive>>): Promise<void> {
    const [job] = await claimed(s, [stageJob(written, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), job!)).kind, 'committed', 'the first stage committed');
    await claimed(s, [stageJob(written, 2)]);
}

// @lesson -- red with the contract that read no vocabulary (contract.ts), with the first stage that wrote none (stageOne.ts, the
// pages' vocabulary), and with a unit's ids not read off its passages' tags: the page's entries never reached a count.
test('@lesson a page\'s entries travel from its held request to its unit at its first stage, its ids read off its passages\' tags; the counts and the summary follow', WAITS, async () => {
    const w = await stageWorld(s);
    const content = `TEST ${HER} signed the lease.\n\nTEST ${HIM} witnessed it.`;
    const vocabulary = entriesOf('TEST signed the lease witnessed it');
    const written = await receive(s, w, { content, vocabulary });
    const [held] = await s.sql<Array<{ vocabulary: string[] }>>`SELECT request->'source'->'vocabulary' AS vocabulary FROM core.ingest_jobs WHERE job_id = ${written.jobId}`;
    assert.deepEqual(held!.vocabulary, vocabulary, 'the held page\'s request holds its entries');
    await firstStage(w, written);
    assert.deepEqual(await unitsOf(w.projectId), [{ page: 1, memoryId: null, typeName: null, entries: [...vocabulary].sort(), ids: ['a1'.repeat(8), 'b2'.repeat(8)] }]);
    const counted = await countsHold(w.projectId, 'after the first stage');
    const both = new Map((['a1', 'b2'] as const).map((byte) => [byte.repeat(8), 'PERSON'] as const));
    assert.deepEqual(await writerSummary(w), summaryOf(new Map([...counted].filter(([v]) => v.length === 21)), new Map([...counted].filter(([v]) => v.length === 16)), both));
    assert.ok(vocabulary.every((e) => counted.get(e) === 1), 'each entry shown once');
});

// @lesson -- red with the first stage's delete of the pages it does not carry left out (documentStages.ts, pagesVocabulary): a page
// taken again collided with its old unit, and a page retired kept its entries; red with every page deleted, carried ones too.
test('@lesson a replaced version\'s page entries go with it: a page taken anew holds its new write\'s, a page carried keeps its own, a page retired holds none; the counts follow the units', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const texts = ['TEST The first page as drafted', 'TEST The second page as written', 'TEST The first page written again', 'TEST The second page written anew'];
    const [a1, a2, b1, c2] = texts.map(entriesOf) as [string[], string[], string[], string[]];
    const pageOf = async () => Object.fromEntries((await unitsOf(w.projectId)).map((u) => [u.page, u.entries]));
    await firstStage(w, await receive(s, w, { content: texts[0]!, vocabulary: a1, page: { sourceDoc, number: 1 } }));
    await firstStage(w, await receive(s, w, { content: texts[1]!, vocabulary: a2, page: { sourceDoc, number: 2 } }));
    assert.deepEqual(await pageOf(), { 1: a1, 2: a2 }, 'version 2: page 1 carried, page 2 taken');
    await countsHold(w.projectId, 'version 2');
    await firstStage(w, await receive(s, w, { content: texts[2]!, vocabulary: b1, page: { sourceDoc, number: 1 } }));
    assert.deepEqual(await pageOf(), { 1: b1, 2: a2 }, 'version 3: page 1 taken anew, page 2 carried');
    const counted = await countsHold(w.projectId, 'version 3');
    const replaced = a1.filter((e) => !b1.includes(e) && !a2.includes(e));
    assert.deepEqual(replaced, [entry('drafted')], 'the control: one word only the page replaced showed');
    assert.ok(!counted.has(entry('drafted')) && counted.get(entry('page')) === 2, 'what only the page replaced showed is counted no more; what both pages show, twice');
    // A version sent whole of page 2 alone: page 1 retired.
    const version = hex(16);
    await firstStage(w, await receive(s, w, { content: texts[3]!, vocabulary: c2, page: { sourceDoc, number: 2, version, pages: '2' } }));
    assert.deepEqual(await pageOf(), { 2: c2 }, 'version 4: page 2 taken anew, page 1 retired');
    const last = await countsHold(w.projectId, 'version 4');
    assert.deepEqual([...last.keys()].sort(), [...c2].sort(), 'only what the version a reader sees shows');
});

// @lesson -- red with a page's entries apart left out of its unit (stageOne.ts, the pages' vocabulary; documentStages.ts, pagesVocabulary): a
// page's long word reaches no unit, and the next stage's MAC vouches for none of it; red with a unit of entries apart alone left out
// (documentStages.ts, #units): a page whose clear words are all long has no MAC at all.
test('@lesson a page\'s entries apart, of its words past a phrase\'s bound, travel from its held request to its unit at its first stage, counted by none, and its next stage sends them in the page\'s MAC; a page of such words alone keeps a unit of them', WAITS, async () => {
    const w = await stageWorld(s);
    const word = 'thrennvale'.repeat(28);
    const content = `TEST The ledger code is ${word}.`;
    const vocabulary = entriesOf('TEST The ledger code is');
    const apart = [entry(word)];
    const written = await receive(s, w, { content, vocabulary, uncounted: apart });
    const [held] = await s.sql<Array<{ uncounted: string[] }>>`SELECT request->'source'->'uncounted' AS uncounted FROM core.ingest_jobs WHERE job_id = ${written.jobId}`;
    assert.deepEqual(held!.uncounted, apart, 'the held page\'s request holds them');
    const doubles = laterDoubles([]);
    await throughStages(s, w, written, 3, doubles);
    const units = await s.sql<Array<{ entries: string[]; uncounted: string[] }>>`SELECT entries, uncounted FROM core.vocabulary_units WHERE project_id = ${w.projectId} AND page = 1`;
    assert.deepEqual(units.map((u) => [[...u.entries].sort(), u.uncounted]), [[vocabulary, apart]], 'its unit: its vocabulary counted, its long word apart');
    const counted = await countsHold(w.projectId, 'after the first two stages');
    assert.ok(!counted.has(apart[0]!) && vocabulary.every((e) => counted.has(e)), 'the long word\'s entry counted by none');
    const [brief] = doubles.masker.calls.map((call) => call.source);
    assert.deepEqual([...(brief?.macs[brief.texts.indexOf(content)] ?? [])].sort(), [...vocabulary, ...apart].sort(), 'the brief\'s source: the page\'s MAC, the long word\'s entry among it');
    // A page whose only clear word is long: a unit of its entry apart alone.
    const alone = await stageWorld(s);
    await firstStage(alone, await receive(s, alone, { content: word, uncounted: apart }));
    const [only] = await s.sql<Array<{ entries: string[]; uncounted: string[]; ids: string[] }>>`SELECT entries, uncounted, ids FROM core.vocabulary_units WHERE project_id = ${alone.projectId}`;
    assert.deepEqual([only?.entries, only?.uncounted, only?.ids], [[], apart, []], 'a unit all the same, its MAC');
});

/** A note's later stages, each text's entries invented of its words: its brief, whose one section holds a bracket unless given another, a created type, two records, the first of `participants`. */
function vocabularyNote(base: LaterDoubles, section = 'TEST Ledger [PERSON_12] torn', participants: unknown[] = []): LaterDoubles {
    const event = (name: string, statement: string, participants: unknown[] = []) => ({
        type: 'event', fields: { name, date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null }, participants, statement,
        evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [],
    });
    const proposal = {
        name: 'test_vocabulary_note', standard: null, description: 'TEST A note kept in a ledger.', fields: [{ name: 'ledger', type: 'string', description: 'TEST The ledger.' }],
        succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null,
    };
    const answer = (caller: string): unknown => {
        if (caller.startsWith(BRIEF_CALLER)) {
            return { title: 'TEST Note', kind: 'note', summary: `TEST ${HER} signed the note.`, parties: [], defined_terms: [], sections: [section], period: null, attribution: [] };
        }
        if (caller.startsWith(SCHEMA_CALLER)) return { use: ['event'], create: [proposal] };
        if (caller.startsWith(RECORDS_CALLER)) return { records: [event('TEST signing', `TEST ${HER} signed the note.`, participants), event('TEST filing', 'TEST The note was filed.')], passages: [] };
        throw new Error(`the model double has no answer for ${caller}`);
    };
    return { ...base, masker: derivedMasker({ vocabulary: entriesOf }), model: { ...base.model, model: { completeJson: async (call) => answer(call.caller) } } };
}

// @lesson -- red with a leaf changed once the masker answered it (brief.ts, `masked`): its section is stored as no masking answered it, and no
// entry of the brief's unit vouches for its words, which the third stage sends derived.mask as a source; red with the records' and the
// types' units left unwritten (stageThree.ts).
test('@lesson the brief\'s, the records\' and a created type\'s units hold the entries of the texts they store, each stored as the masker answered it, so that a later stage sends none with a word its unit does not vouch for; the base vocabulary none', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${HER} signed the note.`, vocabulary: entriesOf('TEST signed the note') });
    const doubles = vocabularyNote(laterDoubles([]));
    const three = await throughStages(s, w, written, 3, doubles);
    assert.deepEqual(await runStageThree({ ...laterPorts(w, s.db, doubles) }, three), { kind: 'committed', written: 2 });
    const units = await unitsOf(w.projectId);
    const brief = units.find((u) => u.page === 0);
    const [stored] = (await s.sql<Array<{ section: string }>>`SELECT brief->'sections'->>0 AS section FROM core.documents WHERE document_id = ${written.documentId}`);
    assert.equal(stored!.section, 'TEST Ledger [PERSON_12] torn', 'the section as the masker\'s double answered it');
    assert.deepEqual(brief?.entries, [...new Set(['TEST Note', 'note', `TEST ${HER} signed the note.`, stored!.section].flatMap(entriesOf))].sort(), 'the brief\'s stored texts, every one');
    assert.deepEqual(brief?.ids, ['a1'.repeat(8)]);
    assert.deepEqual(await unvouched(w.projectId), [], 'no word of a page, a brief or a record without its entry');
    const sent = doubles.masker.calls.flatMap(({ source }) => source.texts.map((text, i) => ({ text, mac: source.macs[i] ?? [] })));
    assert.ok(sent.some((one) => one.text === stored!.section), 'the control: the section a source of the third stage');
    for (const one of sent) assert.deepEqual(shownIn(one.text).filter((word) => !one.mac.includes(word)), [], `sent with a word no entry vouches for: ${one.text}`);
    const records = units.filter((u) => u.memoryId !== null);
    assert.deepEqual(records.map((r) => r.entries).sort(), [
        [...new Set(['TEST signing', '2024-03-01', `TEST ${HER} signed the note.`].flatMap(entriesOf))].sort(),
        [...new Set(['TEST filing', '2024-03-01', 'TEST The note was filed.'].flatMap(entriesOf))].sort(),
    ].sort(), 'each record its stored texts\'');
    const types = units.filter((u) => u.typeName !== null);
    assert.deepEqual(types.map((t) => [t.typeName, t.entries]), [['test_vocabulary_note',
        [...new Set(['test_vocabulary_note ledger', 'TEST A note kept in a ledger.', 'TEST The ledger.'].flatMap(entriesOf))].sort()]], 'the created type alone: the base vocabulary has none');
    await countsHold(w.projectId, 'after stage 3');
});

// @lesson -- red with a later stage's source sent with no MAC (documentStages.ts, readStageLaterSource; brief.ts, records.ts,
// schemaStep.ts): derived.mask refuses every brief, type and record, their sources' texts vouched for by no entry.
test('@lesson each source text a later stage sends derived.mask carries its unit\'s entries as its MAC: a passage its page\'s, a leaf of the brief the brief\'s, those no count counts among them', WAITS, async () => {
    const w = await stageWorld(s);
    const content = `TEST ${HER} signed the note at noon.`;
    const page = entriesOf('TEST signed the note at noon');
    const written = await receive(s, w, { content, vocabulary: page });
    const base = vocabularyNote(laterDoubles([]));
    const kept = entry('kept on source');
    const doubles = { ...base, masker: derivedMasker({ vocabulary: entriesOf, kept: (text) => (text.includes('signed') ? [kept] : []) }) };
    const three = await throughStages(s, w, written, 3, doubles);
    assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles) }, three)).kind, 'committed');
    const [brief] = (await unitsOf(w.projectId)).filter((u) => u.page === 0);
    const [{ uncounted }] = await s.sql<Array<{ uncounted: string[] }>>`SELECT uncounted FROM core.vocabulary_units WHERE project_id = ${w.projectId} AND page = 0`;
    assert.deepEqual(uncounted, [kept], 'the control: the brief keeps what its summary keeps on its source\'s word, uncounted');
    const briefMac = [...brief!.entries, kept].sort();
    const calls = doubles.masker.calls.map((call) => call.source);
    assert.ok(calls.length >= 3, `a brief, a type and a records write: ${calls.length}`);
    for (const source of calls) {
        source.texts.forEach((text, i) => {
            const mac = [...(source.macs[i] ?? [])].sort();
            if (text === content) assert.deepEqual(mac, [...page].sort(), 'a passage, its page\'s entries');
            else assert.deepEqual(mac, briefMac, `a leaf of the brief, the brief's: ${text}`);
        });
    }
    assert.ok(calls.some((source) => source.texts.length > 1), 'the control: a write whose source holds the brief\'s leaves');
});

// @lesson -- red with the erasure taking the unit of every text it rewrites (storeErasure.ts, the units of the texts it rewrites): the
// page it rewrote by her tag alone went to its version's next stage with no MAC, which derived.mask refuses, source_unauthentic; red
// with her id left in that unit.
test('@lesson a page an erasure rewrites by her tag alone keeps its unit, her id out, and its version\'s next stage sends its entries as the page\'s MAC', WAITS, async () => {
    const page = entriesOf('TEST and signed the note at noon');
    const byTag = await stageWorld(s);
    const tagged = await receive(s, byTag, { content: `TEST ${HER} and ${HIM} signed the note at noon.`, vocabulary: page });
    const doubles = vocabularyNote(laterDoubles([]));
    const two = await throughStages(s, byTag, tagged, 2, doubles);
    await erasePerson(s.db, { projectId: byTag.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('the masker is asked nothing: she is erased by her tag'); });
    assert.deepEqual(await unitsOf(byTag.projectId), [{ page: 1, memoryId: null, typeName: null, entries: [...page].sort(), ids: ['b2'.repeat(8)] }], 'its entries, his id alone');
    await countsHold(byTag.projectId, 'her erasure by her tag');
    assert.equal((await runStageTwo(laterPorts(byTag, s.db, doubles), two)).kind, 'committed');
    const rewritten = `TEST ${REDACTED} and ${HIM} signed the note at noon.`;
    const sent = doubles.masker.calls.flatMap((call) => call.source.texts.map((text, i) => ({ text, mac: [...(call.source.macs[i] ?? [])].sort() })));
    assert.ok(sent.some((one) => one.text === rewritten), `the control: the page as the erasure left it, sent: ${JSON.stringify(sent.map((one) => one.text))}`);
    for (const one of sent.filter((x) => x.text === rewritten)) assert.deepEqual(one.mac, [...page].sort(), 'the page\'s entries, its MAC');
});

/** Her name left in clear, as a profile that releases the persons writes it. */
const CLEAR = 'Avery Quill';

/** The masker's rewrite as a double: her name in clear written [REDACTED], each new text's entries those of its words; `asked`, each call's texts. */
function rewriter(asked: Array<readonly string[]> = []): ClearFormsRewrite {
    return async (texts) => {
        asked.push(texts.map(({ text }) => text));
        return texts.map(({ text }) => {
            const out = text.replaceAll(CLEAR, REDACTED);
            return { text: out, pieceKeys: [], entries: shownIn(out) };
        });
    };
}

/** What each text shows that its unit has no entry for, counted or not, over the project's pages, briefs and records: none where a later call's source is vouched for. */
async function unvouched(projectId: string): Promise<string[]> {
    const texts = await s.sql<Array<{ text: string; entries: string[] }>>`
        SELECT p.text, coalesce(u.entries || u.uncounted, '{}') AS entries FROM core.passages p
            LEFT JOIN core.vocabulary_units u ON u.project_id = p.project_id AND u.document_id = p.document_id AND u.page = p.page WHERE p.project_id = ${projectId}
        UNION ALL SELECT l.leaf #>> '{}', coalesce(u.entries || u.uncounted, '{}') FROM core.documents d
            CROSS JOIN LATERAL jsonb_path_query(d.brief, '$.** ? (@.type() == "string")') AS l(leaf)
            LEFT JOIN core.vocabulary_units u ON u.project_id = d.project_id AND u.document_id = d.document_id AND u.page = 0 WHERE d.project_id = ${projectId}
        UNION ALL SELECT l.leaf #>> '{}', coalesce(u.entries || u.uncounted, '{}') FROM core.memories m
            CROSS JOIN LATERAL (SELECT to_jsonb(m.content) UNION ALL SELECT jsonb_path_query(m.extracted_fields, '$.** ? (@.type() == "string")')) AS l(leaf)
            LEFT JOIN core.vocabulary_units u ON u.project_id = m.project_id AND u.cluster_id = m.cluster_id AND u.memory_id = m.memory_id WHERE m.project_id = ${projectId}`;
    return texts.flatMap(({ text, entries }) => shownIn(text).filter((one) => !entries.includes(one)).map((one) => `${one} of ${text}`));
}

// @lesson -- red with a page's unit taken off the passage the masker rewrote alone (storeErasure.ts, a page's other passages): the next
// stage sends the page's other passage with words no entry vouches for; red with the entries of her name kept, or counted after no text
// shows them; red with her id, whose tag the second passage shows, left in the unit.
test('@lesson a page one of whose passages the masker rewrote holds what all its passages show: her name\'s entries gone, her id out, its next stages run to their commits on sources vouched for whole', WAITS, async () => {
    const w = await stageWorld(s);
    const content = `TEST ${CLEAR} signed the note at noon.\n\nTEST ${HER} and ${HIM} filed it.`;
    const written = await receive(s, w, { content, vocabulary: entriesOf(`TEST ${CLEAR} signed the note at noon and filed it`) });
    const doubles = vocabularyNote(laterDoubles([]), 'TEST Ledger');
    const two = await throughStages(s, w, written, 2, doubles);
    const [first] = await s.sql<Array<{ ordinal: number }>>`UPDATE core.passages SET erasure_keys = ${[HER_KEY]}
        WHERE project_id = ${w.projectId} AND strpos(text, ${CLEAR}) > 0 RETURNING ordinal`;
    assert.equal(first?.ordinal, 1, 'the control: her name in clear in the page\'s first passage');
    const asked: Parameters<typeof rewriter>[0] = [];
    await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [HER_KEY], pieceKeys: [] }, rewriter(asked));
    const page = entriesOf('TEST signed the note at noon and filed it');
    assert.deepEqual(await unitsOf(w.projectId), [{ page: 1, memoryId: null, typeName: null, entries: page, ids: ['b2'.repeat(8)] }]);
    assert.ok(!(await countsHold(w.projectId, 'her erasure')).has(entry('avery')), 'her name\'s entries counted no more');
    // The page's passage that holds no key of hers, read for a name no masking read, then the one that holds hers.
    assert.deepEqual(asked.slice(-2), [[`TEST ${HER} and ${HIM} filed it.`], [`TEST ${CLEAR} signed the note at noon.`]]);
    assert.equal((await runStageTwo(laterPorts(w, s.db, doubles), two)).kind, 'committed');
    const [three] = await claimed(s, [stageJob(written, 3)]);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three!)).kind, 'committed');
    const sources = doubles.masker.calls.map((call) => call.source);
    assert.ok(sources.some((source) => source.texts.includes(`TEST ${REDACTED} signed the note at noon.`)), 'the control: the rewritten passage sent to its later stages');
    for (const source of sources) source.texts.forEach((text, i) => {
        assert.deepEqual(shownIn(text).filter((one) => !(source.macs[i] ?? []).includes(one)), [], `a word no entry vouches for: ${text}`);
    });
    assert.deepEqual(await unvouched(w.projectId), []);
});

// @lesson -- red with a document's passages read inside the erasure's transaction (storeErasure.ts, readAhead): it holds the project's mark, against every
// write of it, for as long as the masker reads each document that holds her; red with a text read ahead taken as read where it changed since, or where what
// stands beside it did (remembering, its key): a name that now runs into it stays.
test('the masker reads a document\'s passages, her key on them or not, before the erasure takes the project\'s mark, and under it those changed since alone, with those whose words beside them did', WAITS, async () => {
    const w = await stageWorld(s);
    // A passage of more words than a name holds keeps the first out of the third's reach.
    const between = 'TEST The clerk filed it in the long hall by the yard, where every deed of the town is kept until the spring.';
    const written = await receive(s, w, { content: `TEST ${CLEAR} signed the note.\n\n${between}\n\nTEST The clerk sealed it.` });
    await throughStages(s, w, written, 2, vocabularyNote(laterDoubles([]), 'TEST Ledger'));
    await s.sql`UPDATE core.passages SET erasure_keys = ${[HER_KEY]} WHERE project_id = ${w.projectId} AND ordinal = 1`;
    const inner = rewriter();
    const calls: Array<readonly [readonly string[], 'held' | 'free']> = [];
    const masker: ClearFormsRewrite = async (texts, others, unkeyed) => {
        calls.push([texts.map(({ text }) => text), await markTaken(s, w.projectId) ? 'held' : 'free']);
        return inner(texts, others, unkeyed);
    };
    const changed = aheadOf(s.db, 2, async () => { await s.sql`UPDATE core.passages SET text = ${`TEST ${CLEAR} sealed it.`} WHERE project_id = ${w.projectId} AND ordinal = 3`; });
    await erasePerson(changed, { projectId: w.projectId, tags: [], erasureKeys: [HER_KEY], pieceKeys: [] }, masker);
    assert.deepEqual(calls, [[[between, 'TEST The clerk sealed it.'], 'free'], [[`TEST ${CLEAR} signed the note.`], 'free'], [[between, `TEST ${CLEAR} sealed it.`], 'held']]);
    assert.equal((await s.sql`SELECT 1 FROM core.passages WHERE project_id = ${w.projectId} AND strpos(text, ${CLEAR}) > 0`).length, 0);
});

// @lesson -- red with a text the masker left as it was asked again beside one name more (storeErasure.ts, remembering): a stage that committed another's
// name between the reading and the erasure's transaction has the whole document read again under the project's mark.
test('a name of another\'s keyed in a document between the reading ahead and the erasure\'s transaction has none of its texts the reading left as they were asked again, the one it rewrote alone', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${CLEAR} signed the note.\n\nTEST The clerk filed it.\n\nTEST The clerk sealed it.` });
    await throughStages(s, w, written, 2, vocabularyNote(laterDoubles([]), 'TEST Ledger'));
    await s.sql`UPDATE core.passages SET erasure_keys = ${[HER_KEY]} WHERE project_id = ${w.projectId} AND ordinal = 1`;
    const asked: Array<readonly string[]> = [];
    const keyed = aheadOf(s.db, 2, async () => { await s.sql`UPDATE core.passages SET erasure_keys = ${[`ek1_${'d'.repeat(64)}`]} WHERE project_id = ${w.projectId} AND ordinal = 3`; });
    await erasePerson(keyed, { projectId: w.projectId, tags: [], erasureKeys: [HER_KEY], pieceKeys: [] }, rewriter(asked));
    const hers = [`TEST ${CLEAR} signed the note.`];
    assert.deepEqual(asked, [['TEST The clerk filed it.', 'TEST The clerk sealed it.'], hers, hers]);
});

// @lesson -- red with a brief's or a record's unit left as it was, her name's entries in it, or taken, its texts with none; red with a word
// its stage kept apart counted after the rewrite; red with a list past a unit's bound, which its CHECK refuses: the erasure whole.
test('@lesson a brief and a record the masker rewrote hold what they show: her name\'s entries gone, what their stages kept apart still apart, what each counted still counted; a list past a unit\'s bound is cut there', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${HER} signed the note, ${HIM} its witness.`, vocabulary: entriesOf('TEST signed the note its witness') });
    const role = { tag: HIM, role: 'witness', from: '2024-03-01', to: null, label: null };
    const doubles = { ...vocabularyNote(laterDoubles([]), 'TEST Ledger', [role]), masker: derivedMasker({ vocabulary: shownIn }) };
    const three = await throughStages(s, w, written, 3, doubles);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three)).kind, 'committed');
    // Her name left in clear in the brief's summary and in a record's statement, as their stages keep it on their source's word, its entries
    // apart; the brief's period labelled, its words counted.
    const named = `TEST ${CLEAR} signed the note.`;
    const apart = entriesOf(CLEAR);
    const [record] = await s.sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.memories WHERE project_id = ${w.projectId} AND content LIKE '%signed%'`;
    await s.sql.begin(async (q) => {
        await q`UPDATE core.documents SET brief = jsonb_set(brief, '{summary}', to_jsonb(${named}::text)), erasure_keys = ${[HER_KEY]},
            document_period = '[2024-01-01,2024-12-31]', document_period_label = 'the lease year' WHERE project_id = ${w.projectId}`;
        await q`UPDATE core.memories SET content = ${named}, erasure_keys = ${[HER_KEY]}, event_period_label = 'opening term' WHERE project_id = ${w.projectId} AND memory_id = ${record!.memory_id}`;
        await q`UPDATE core.vocabulary_units SET entries = array_remove(entries, ${entry('note')}) || CASE WHEN page = 0 THEN ${['lease', 'year'].map(entry)}::text[] ELSE '{}'::text[] END,
            uncounted = ${[...apart, entry('note')]} WHERE project_id = ${w.projectId} AND (page = 0 OR memory_id = ${record!.memory_id})`;
    });
    assert.deepEqual(await unvouched(w.projectId), [], 'the control: every text vouched for before');
    const unit = async (which: 'brief' | 'record') => {
        const [row] = await s.sql<Array<{ entries: string[]; uncounted: string[] }>>`SELECT entries, uncounted FROM core.vocabulary_units WHERE project_id = ${w.projectId}
            AND CASE WHEN ${which} = 'brief' THEN page = 0 ELSE memory_id = ${record!.memory_id} END`;
        return { entries: [...row!.entries].sort(), uncounted: [...row!.uncounted].sort() };
    };
    const before = { brief: await unit('brief'), record: await unit('record') };
    assert.ok(before.brief.entries.includes(entry('year')) && before.record.entries.includes(entry('witness')), 'the control: a word of the period\'s label alone, one of a role alone');
    await erasePerson(s.db, { projectId: w.projectId, tags: [], erasureKeys: [HER_KEY], pieceKeys: [] }, rewriter());
    // Beside the word its stage kept apart, the record's unit takes apart the words of its period's label and of its role's, which its writer composed.
    assert.deepEqual(await unit('brief'), { entries: before.brief.entries, uncounted: [entry('note')] }, 'the brief\'s');
    assert.deepEqual(await unit('record'), { entries: before.record.entries, uncounted: ['opening', 'term', 'from', 'note'].map(entry).sort() }, 'the record\'s');
    assert.deepEqual(await unvouched(w.projectId), [], 'every text of the project vouched for after');
    const held = await countsHold(w.projectId, 'her erasure');
    assert.ok(apart.every((one) => !held.has(one)), 'nothing of her name counted');
    // The masker answering more than a unit holds: cut at its bound, nothing counted that was not, the erasure made.
    await s.sql`UPDATE core.memories SET content = ${named}, erasure_keys = ${[HER_KEY]} WHERE project_id = ${w.projectId} AND content LIKE '%signed%'`;
    const many = Array.from({ length: UNIT_MOST_ENTRIES + 1 }, (_, i) => entry(`TEST ${i}`));
    await erasePerson(s.db, { projectId: w.projectId, tags: [], erasureKeys: [HER_KEY], pieceKeys: [] },
        async (texts) => texts.map(({ text }) => ({ text: text.replaceAll(CLEAR, REDACTED), pieceKeys: [], entries: many })))
        .catch((error: unknown) => assert.fail(`her erasure refused: ${postgresError(error)?.constraint}`));
    const cut = await unit('record');
    assert.deepEqual([cut.entries, cut.uncounted.length], [[], UNIT_MOST_ENTRIES]);
});

// @lesson -- red with the brief's unit left to a new version (documentStages.ts, pagesVocabulary): the brief its transition cleared
// is counted after it, as the records its replacement took with their passages would be had their units not gone with them.
test('@lesson a new version\'s first stage takes the version before\'s brief\'s and records\' units with what it replaces; its page holds its own write\'s; a created type\'s, the catalog\'s, stays', WAITS, async () => {
    const w = await stageWorld(s);
    const v1 = await receive(s, w, { content: `TEST ${HER} signed the note.`, vocabulary: entriesOf('TEST signed the note') });
    const doubles = vocabularyNote(laterDoubles([]));
    const three = await throughStages(s, w, v1, 3, doubles);
    assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles) }, three)).kind, 'committed');
    const before = await unitsOf(w.projectId);
    assert.deepEqual([before.filter((u) => u.page === 0).length, before.filter((u) => u.memoryId !== null).length], [1, 2], 'the control: the brief\'s unit and the records\'');
    const v2 = await receive(s, w, { content: 'TEST The note was torn up.', memoryId: v1.memoryId, vocabulary: entriesOf('TEST The note was torn up') });
    await firstStage(w, v2);
    const after = await unitsOf(w.projectId);
    assert.deepEqual(after.map((u) => [u.page, u.memoryId === null, u.typeName]), [[1, true, null], [null, true, 'test_vocabulary_note']], 'its page\'s and the type\'s alone');
    assert.deepEqual(after[0]?.entries, entriesOf('TEST The note was torn up'));
    assert.ok(!(await countsHold(w.projectId, 'version 2\'s first stage')).has(entry('signed')), 'nothing of the brief and the records the version replaced');
});

// @lesson -- red with the counting function's delete left out (core.vocabulary_counted): a record's, a document's and a project's
// delete took their units and left their counts, above what any stored unit shows; red with the type the document alone created kept
// (createdTypes.ts, withdrawUnnamed): its unit and its counts left after the document's deletion.
test('@lesson no count above what the units show after a delete: a record\'s, a document\'s and a project\'s delete take their units, the document\'s the unit of the type it alone created, and the counts with them', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${HER} signed the note.`, vocabulary: entriesOf('TEST signed the note') });
    const doubles = vocabularyNote(laterDoubles([]));
    const three = await throughStages(s, w, written, 3, doubles);
    assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles) }, three)).kind, 'committed');
    const [record] = await s.sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.memories WHERE document_id = ${written.documentId} AND content LIKE '%filed%'`;
    assert.ok((await countsHold(w.projectId, 'before any delete')).has(entry('filed')));
    await s.sql`DELETE FROM core.memories WHERE project_id = ${w.projectId} AND memory_id = ${record!.memory_id}`;
    assert.ok(!(await countsHold(w.projectId, 'a record deleted')).has(entry('filed')), 'the deleted record\'s words counted no more');
    // Another document's page, which the project's delete takes last.
    const kept = await receive(s, w, { content: 'TEST The quarry was sold.', vocabulary: entriesOf('TEST The quarry was sold') });
    await firstStage(w, kept);
    const owners = async () => (await unitsOf(w.projectId)).map((u) => [u.page, u.memoryId === null, u.typeName]);
    assert.deepEqual((await owners()).filter(([, , type]) => type !== null), [[null, true, 'test_vocabulary_note']], 'the control: the type the document created, with its unit');
    await eraseDocument(s.db, { projectId: w.projectId, documentId: written.documentId });
    const left = await countsHold(w.projectId, 'the document erased');
    assert.deepEqual(await owners(), [[1, true, null]], 'the other page\'s unit alone: the type the document alone created withdrawn with its unit');
    assert.deepEqual([...left.keys()].sort(), entriesOf('TEST The quarry was sold'), 'counted: the other page\'s entries alone');
    await s.sql`DELETE FROM core.projects WHERE project_id = ${w.projectId}`;
    assert.deepEqual(await countsOf(w.projectId), { counted: new Map(), byPart: new Map(), shown: new Map(), held: [], parts: [] }, 'the project deleted, nothing of it counted');
});

// @lesson -- red with every version of a candidate that no record names withdrawn, a declared one among them (createdTypes.ts,
// withdrawUnnamed): the version an administrator declared of the type the document's write created goes with the document, which never gave it.
test('@lesson a deletion takes the automatic versions its documents gave and no more: a version an administrator declared of the type a document created stays, with its texts and its unit, the counts and its creator\'s types following', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: `TEST ${HER} signed the note.`, vocabulary: entriesOf('TEST signed the note') });
    const doubles = vocabularyNote(laterDoubles([]));
    const three = await throughStages(s, w, written, 3, doubles);
    assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles) }, three)).kind, 'committed');
    const [created] = await s.sql<Array<{ type_id: string; fields: Array<Record<string, string | boolean>>; created_by_kind: string; created_by: string }>>`
        SELECT type_id, fields, created_by_kind, created_by FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = 'test_vocabulary_note' AND version = 1`;
    // Its version 2, declared under its id: its optional field with a default added, its common order given, written with its unit as a declaration
    // writes them (typeDeclarations.ts, declareVersion), no record naming it.
    const fields = [...created!.fields, { name: 'shelf', type: 'string', description: 'TEST The shelf it stands on.', required: false, default: 'TEST the first shelf' }];
    await s.sql`INSERT INTO core.record_types (project_id, type_name, version, type_id, origin, standard, description, fields, unit_key, personal_values, period,
        succession, subject, reference, common_order, state) VALUES (${w.projectId}, 'test_vocabulary_note', 2, ${created!.type_id}, 'declared', NULL,
        'TEST A note kept in a ledger.', ${s.sql.json(fields)}, '[]', '[]', NULL, 'each', '[]', NULL, true, 'open')`;
    const declaredEntries = entriesOf('test_vocabulary_note ledger shelf TEST A note kept in a ledger. TEST The ledger. TEST The shelf it stands on. TEST the first shelf');
    await s.sql`INSERT INTO core.vocabulary_units (project_id, type_name, type_version, entries, uncounted)
        VALUES (${w.projectId}, 'test_vocabulary_note', 2, ${declaredEntries}, '{}')`;
    const versions = async () => (await s.sql<Array<{ version: number; origin: string; description: string; fields: unknown }>>`SELECT version, origin, description, fields
        FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = 'test_vocabulary_note' ORDER BY version`).map((v) => [v.version, v.origin, v.description, v.fields]);
    const typeUnits = async () => (await s.sql<Array<{ type_version: number; entries: string[] }>>`SELECT type_version, entries FROM core.vocabulary_units
        WHERE project_id = ${w.projectId} AND type_name IS NOT NULL ORDER BY type_version`).map((u) => [u.type_version, [...u.entries].sort()]);
    const creators = async () => Number((await s.sql<Array<{ n: number }>>`SELECT pg_catalog.count(DISTINCT type_id)::int4 AS n FROM core.record_types
        WHERE project_id = ${w.projectId} AND created_by_kind = ${created!.created_by_kind} AND created_by = ${created!.created_by}`)[0]!.n);
    assert.deepEqual([(await versions()).map(([version, origin]) => [version, origin]), (await typeUnits()).map(([version]) => version), await creators()],
        [[[1, 'auto'], [2, 'declared']], [1, 2], 1], 'the control: the version the write created and the one declared, each with its unit; its creator\'s one type');
    await countsHold(w.projectId, 'version 2 declared');
    await eraseDocument(s.db, { projectId: w.projectId, documentId: written.documentId });
    assert.deepEqual(await versions(), [[2, 'declared', 'TEST A note kept in a ledger.', fields]], 'the version the document gave withdrawn, no record naming it; the declared one as declared');
    assert.deepEqual(await typeUnits(), [[2, declaredEntries]], 'the declared version\'s unit with it, as written');
    await countsHold(w.projectId, 'the document erased');
    assert.equal(await creators(), 0, 'its creator\'s types: none, the version its write created gone');
});

/**
 * A note's later stages as vocabularyNote's, of a document that `creates` the note's type and `test_bare_note`, which no record names, or that
 * `uses` the note's type, one record of it written.
 */
function notesOf(base: LaterDoubles, which: 'creates' | 'uses'): LaterDoubles {
    const note = vocabularyNote(base);
    const bare = { name: 'test_bare_note', standard: null, description: 'TEST A note never filed.', fields: [{ name: 'shelf', type: 'string', description: 'TEST The shelf.' }],
        succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null };
    const filed = { type: 'test_vocabulary_note', fields: { ledger: 'TEST the blue ledger' }, participants: [], statement: 'TEST The note was kept in the blue ledger.',
        evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [] };
    const completeJson = async (call: Parameters<LaterDoubles['model']['model']['completeJson']>[0]) => {
        const answer = await note.model.model.completeJson(call) as Record<string, unknown>;
        if (call.caller.startsWith(SCHEMA_CALLER)) return which === 'creates' ? { ...answer, create: [...(answer.create as unknown[]), bare] } : { use: ['test_vocabulary_note'], create: [] };
        return call.caller.startsWith(RECORDS_CALLER) && which === 'uses' ? { records: [filed], passages: [] } : answer;
    };
    return { ...note, model: { ...note.model, model: { ...note.model.model, completeJson } } } as LaterDoubles;
}

/** A thread of `w`'s writer's, its answer resting on the catalog's versions `types` (TYPE_VERSION), as a turn's write keeps one. */
const restingOn = async (w: StageWorld, answer: string, types: readonly string[]) => threadOf(s, w, { kind: 'subject', id: w.writer },
    [{ text: 'TEST Which types are there?', answer, answerRow: { source_types: types } }, { text: 'TEST And then?', answer: 'TEST A later answer.' }]);

/** The texts of each thread's answers, by their places. */
const answersOf = async (threads: ReadonlyArray<{ readonly conversationId: string }>): Promise<string[][]> => Promise.all(threads.map(async ({ conversationId }) =>
    (await s.sql<Array<{ text: string }>>`SELECT text FROM core.conversation_messages WHERE conversation_id = ${conversationId} AND role = 'answer' ORDER BY position`).map((m) => m.text)));

// @lesson -- red with a deletion's walk handed none of the catalog's versions its withdrawal took or left without their texts (createdTypes.ts,
// withdrawUnnamed; storeErasure.ts, documentsDeleted), or reading no answer by them (derivedAnswers.ts, walkOf): an answer resting on a version
// the deleted document's write created stays, citing a version the catalog no longer holds, or texts it took.
test('@lesson a document deleted retires every answer resting on a version of the catalog its write created, withdrawn or left without its texts, with the later answers of their threads; an answer resting on an administrator\'s version, kept as declared, stays', WAITS, async () => {
    const w = await stageWorld(s);
    const run = async (content: string, which: 'creates' | 'uses') => {
        const written = await receive(s, w, { content, vocabulary: entriesOf(content) });
        const doubles = notesOf(laterDoubles([]), which);
        assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles) }, await throughStages(s, w, written, 3, doubles))).kind, 'committed', which);
        return written;
    };
    const created = await run('TEST The note was signed.', 'creates');
    await run('TEST The note was kept in the blue ledger.', 'uses');
    const ids = new Map((await s.sql<Array<{ type_name: string; type_id: string }>>`SELECT type_name, type_id FROM core.record_types
        WHERE project_id = ${w.projectId} AND origin = 'auto'`).map((t) => [t.type_name, t.type_id]));
    const [note, bare] = [ids.get('test_vocabulary_note')!, ids.get('test_bare_note')!];
    // The note's type adopted: its version 2, declared under its id with its texts, as a declaration repeats them (typeRoutes.ts, versionStanding).
    await s.sql`INSERT INTO core.record_types (project_id, type_name, version, type_id, origin, description, fields, unit_key, succession, subject, common_order)
        SELECT project_id, type_name, 2, type_id, 'declared', description, fields, unit_key, succession, subject, true FROM core.record_types
        WHERE project_id = ${w.projectId} AND type_id = ${note} AND version = 1`;
    const threads = [await restingOn(w, 'TEST A bare note.', [`${bare}:1`]), await restingOn(w, 'TEST A note.', [`${note}:1`]),
        await restingOn(w, 'TEST The note, adopted.', [`${note}:2`])];
    await eraseDocument(s.db, { projectId: w.projectId, documentId: created.documentId });
    const versions = (await s.sql<Array<{ type_name: string; version: number; description: string }>>`SELECT type_name, version, description FROM core.record_types
        WHERE project_id = ${w.projectId} AND type_name LIKE 'test_%' ORDER BY type_name, version`).map((v) => [v.type_name, v.version, v.description]);
    assert.deepEqual(versions, [['test_vocabulary_note', 1, REDACTED], ['test_vocabulary_note', 2, 'TEST A note kept in a ledger.']],
        'the control: the bare type withdrawn, the note\'s version 1 kept by the other document\'s record without its texts, version 2 as declared');
    assert.deepEqual(await answersOf(threads), [[RETIRED_NOTES.deleted, RETIRED_NOTES.deleted], [RETIRED_NOTES.deleted, RETIRED_NOTES.deleted],
        ['TEST The note, adopted.', 'TEST A later answer.']]);
    const sources = (await s.sql<Array<{ source_types: string[] }>>`SELECT source_types FROM core.conversation_messages WHERE project_id = ${w.projectId}
        AND role = 'answer' AND text <> ${'TEST A later answer.'} ORDER BY conversation_id`).map((m) => m.source_types).sort((a, b) => b.length - a.length);
    assert.deepEqual(sources, [[`${note}:2`], [], [], [], []], 'a retired answer\'s sources taken out with it; the kept one\'s as they were');
});

// @lesson -- red with an erasure's walk handed none of the catalog's versions it rewrites (storeErasure.ts, erasePersonRows, catalogTaken):
// an answer resting on a version whose text named her stays.
test('@lesson an erasure that rewrites a version of the catalog whose text held her name retires every answer resting on it, with the later answers of their threads, its note her erasure\'s; an answer resting on another version stays', WAITS, async () => {
    const w = await stageWorld(s);
    const [hers, plain] = [`typ_${randomBytes(12).toString('hex')}`, `typ_${randomBytes(12).toString('hex')}`];
    const declared = (name: string, typeId: string, description: string) => s.sql`INSERT INTO core.record_types (project_id, type_name, version, type_id, origin,
        description, fields, unit_key, succession, subject, common_order) VALUES (${w.projectId}, ${name}, 1, ${typeId}, 'declared', ${description},
        '[{"name": "shelf", "type": "string", "description": "TEST The shelf.", "required": false}]', '[]', 'each', '[]', true)`;
    await declared('test_quill_ledger', hers, `TEST ${CLEAR}'s ledger.`);
    await declared('test_plain_ledger', plain, 'TEST A plain ledger.');
    const threads = [await restingOn(w, 'TEST Her ledger.', [`${hers}:1`]), await restingOn(w, 'TEST A plain ledger.', [`${plain}:1`])];
    await erasePerson(s.db, { projectId: w.projectId, tags: [], erasureKeys: [HER_KEY], pieceKeys: [] }, rewriter());
    const [rewritten] = await s.sql<Array<{ description: string }>>`SELECT description FROM core.record_types WHERE project_id = ${w.projectId} AND type_id = ${hers}`;
    assert.equal(rewritten?.description, `TEST ${REDACTED}'s ledger.`, 'the control: the version\'s text rewritten');
    assert.deepEqual(await answersOf(threads), [[RETIRED_NOTES.erased, RETIRED_NOTES.erased], ['TEST A plain ledger.', 'TEST A later answer.']]);
});

// @lesson -- red with the summary ranked by its counts alone, its one-word entries not first, or the records' keys' in the phrases' room, which a
// project's pages fill; with the least shown first; with the code-unit order of the server's collation; and with no bound: the summary is
// summaryOf's, read in one statement. Red with the type of the names' first 2,048 told alone (vocabularySummary.ts, `types`), or a letter beside another id.
test('@lesson the summary is summaryOf over the counts, read in one statement: one-word entries first, the records\' keys\' in a room of their own and in what the phrases leave of theirs, those of a value first, then the most shown, then by code unit, each list cut at its bound, and beside every id the type of a name that the registry holds', WAITS, async () => {
    const w = await stageWorld(s);
    const document = (n: number) => ({ documentId: `doc_${hex(16)}`, sourceDoc: `mem_${inClientForm(hex(16))}`, n });
    const docs = [document(1), document(2), document(3)];
    for (const d of docs) {
        await s.sql`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version)
            VALUES (${w.projectId}, ${w.clusterId}, ${d.documentId}, 'subject', ${w.writer}, ${d.sourceDoc}, 1)`;
    }
    // Entries of one, two and three words shown by one, two or three units, in mixed case and with '-' and '_', which the server's
    // default collation would order otherwise; ids by one to three.
    const words = (k: number) => `${k}AbZz-_${String(k).padStart(14, '0')}`.slice(0, 21);
    const of = (n: number, k: number) => `${k}${createHash('sha256').update(`${n}`).digest('base64url').slice(0, 20)}`;
    // And of records' keys, words and tags, each shown by every unit.
    const keys = ['2wordAbZz-_0000000001', '2word_bZz-A0000000002', '20123456789abcdefAb-_', '2fedcba9876543210-_Zz'], fields = ['30123456789abcdefAb-_', '3fedcba9876543210_-zZ'];
    const unit = (k: number) => Array.from({ length: 40 }, (_, i) => of(i, ((i % 3) + 1))).slice(0, 40 - k * 5).concat(words(1), words(2), words(3), keys, fields);
    const ids = (k: number) => ['0123456789abcdef', 'fedcba9876543210', `${'0'.repeat(15)}${k}`].slice(0, 4 - k);
    for (const [k, d] of docs.entries()) {
        await s.sql`INSERT INTO core.vocabulary_units (project_id, document_id, page, entries, ids, audience_space, audience_owner_kind, audience_owner_id, audience_published)
            VALUES (${w.projectId}, ${d.documentId}, 1, ${unit(k)}::text[], ${ids(k + 1)}::text[], ${w.clusterId}, 'subject', ${w.writer}, false)`;
    }
    const counted = await countsHold(w.projectId, 'three units');
    const summary = await writerSummary(w);
    const entries = new Map([...counted].filter(([v]) => v.length === 21));
    const idCounts = new Map([...counted].filter(([v]) => v.length === 16));
    assert.deepEqual(summary, summaryOf(entries, idCounts));
    // Of the ids that the registry holds, a name's letter is its type's, whatever the mark of one born of its parts; a value's says nothing.
    const types = ['PERSON', 'ORGANIZATION', 'LOCATION'] as const, [person, mail, place] = ids(1) as [string, string, string], names = new Map([[person, 'PERSON'], [place, 'LOCATION']] as const);
    const registered = (rows: ReadonlyArray<readonly [string, string, string]>) => s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment, parts_only)
        SELECT ${w.projectId}, i.id, i.class, i.type, i.id || pg_catalog.repeat('0', 48), i.type = 'LOCATION' FROM ROWS FROM (pg_catalog.unnest(${rows.map(([id]) => id)}::text[]),
            pg_catalog.unnest(${rows.map(([, of]) => of)}::text[]), pg_catalog.unnest(${rows.map(([, , type]) => type)}::text[])) AS i(id, class, type)`;
    await registered([...[...names].map(([id, type]) => [id, 'name', type] as const), [mail, 'email', 'EMAIL']]);
    const typed = await writerSummary(w);
    assert.deepEqual(typed, summaryOf(entries, idCounts, names));
    assert.deepEqual(typed.types, 'P-L', 'the control: a person, a value, a place');
    assert.ok(summary.entries.indexOf(words(1)) < summary.entries.indexOf(words(2)), 'the control: one word before two');
    assert.deepEqual(summary.keys, [...keys.toSorted(), ...fields], 'the control: the keys\' apart, by code unit where every unit shows them');
    // More keys' than their own room holds, where the phrases leave of theirs: all there, those of no value last, however many units show them.
    const keysMany = Array.from({ length: VOCABULARY_MOST_KEYS }, (_, i) => `2${(2 ** 40 + i).toString(16).padStart(16, 'a')}Ab-_`);
    for (let at = 0; at < keysMany.length; at += 30_000) {
        await s.sql`INSERT INTO core.vocabulary_units (project_id, document_id, page, entries, audience_space, audience_owner_kind, audience_owner_id, audience_published)
            VALUES (${w.projectId}, ${docs[2]!.documentId}, ${2 + at / 30_000}, ${keysMany.slice(at, at + 30_000)}::text[], ${w.clusterId}, 'subject', ${w.writer}, false)`;
    }
    const roomy = await writerSummary(w);
    assert.deepEqual([roomy.keys.length, roomy.keys.slice(0, keys.length), roomy.keys.slice(-2)], [VOCABULARY_MOST_KEYS + keys.length + 2, keys.toSorted(), fields]);
    // Past each bound: more one-word entries than a summary carries, more keys' and more ids, the least shown cut.
    const many = Array.from({ length: VOCABULARY_MOST_ENTRIES + 1 }, (_, i) => of(i + 1000, 1));
    for (let at = 0; at < many.length; at += 30_000) {
        await s.sql`INSERT INTO core.vocabulary_units (project_id, document_id, page, entries, audience_space, audience_owner_kind, audience_owner_id, audience_published)
            VALUES (${w.projectId}, ${docs[0]!.documentId}, ${2 + at / 30_000}, ${many.slice(at, at + 30_000)}::text[], ${w.clusterId}, 'subject', ${w.writer}, false)`;
    }
    const idsMany = Array.from({ length: VOCABULARY_MOST_IDS + 1 }, (_, i) => i.toString(16).padStart(16, '0'));
    for (let at = 0; at < idsMany.length; at += 512) {
        await s.sql`INSERT INTO core.vocabulary_units (project_id, document_id, page, ids, audience_space, audience_owner_kind, audience_owner_id, audience_published)
            VALUES (${w.projectId}, ${docs[1]!.documentId}, ${2 + at / 512}, ${idsMany.slice(at, at + 512)}::text[], ${w.clusterId}, 'subject', ${w.writer}, false)`;
    }
    // Every third of them a name past the names' bound, the last ones among them: each told its type all the same.
    const more = idsMany.filter((id, i) => i % 3 === 0 && !ids(1).includes(id)).map((id, i) => [id, types[i % 3]!] as const);
    await registered(more.map(([id, type]) => [id, 'name', type] as const));
    const full = await countsHold(w.projectId, 'past the bounds');
    const cut = await writerSummary(w);
    assert.deepEqual([cut.keys.length, cut.keys.slice(0, keys.length), cut.keys.at(-1)], [VOCABULARY_MOST_KEYS, keys.toSorted(), keysMany[VOCABULARY_MOST_KEYS - keys.length - 1]], 'the pages\' words push no key\'s entry out of their room, nor do other keys\' the most shown');
    assert.deepEqual(cut, summaryOf(new Map([...full].filter(([v]) => v.length === 21)), new Map([...full].filter(([v]) => v.length === 16)), new Map([...names, ...more])));
    assert.deepEqual([cut.entries.length, cut.ids.length, cut.types.length], [VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, VOCABULARY_MOST_IDS], 'each list at its bound');
});

// @lesson -- red with the summary's read failing as the driver's error (vocabularySummary.ts): the search's routes could not tell a
// failure of the way to the database from the statement's own, and answered each 500.
test('@lesson a summary whose read fails is a VocabularySummaryFailure with its code alone: a database with no schema, a server that refuses the connection; its message names no project', async () => {
    const bare = await createScratchDatabase({ install: false });
    const refused = postgres('postgresql://postgres@127.0.0.1:9/nowhere', { max: 1, connect_timeout: 5, onnotice: () => {} });
    try {
        for (const [db, code] of [[bare.db, '42P01'], [drizzle(refused), 'ECONNREFUSED']] as const) {
            await assert.rejects(readViewVocabulary(db, 'prj-secret', viewParts({ kind: 'subject', subject: 'TEST-reader' }, ['default'])), (error: unknown) => {
                assert.ok(error instanceof VocabularySummaryFailure, String(error));
                assert.equal(error.code, code);
                assert.ok(!error.message.includes('prj-secret'), error.message);
                assert.equal((error as { cause?: unknown }).cause, undefined);
                return true;
            });
        }
    } finally {
        await refused.end({ timeout: 5 });
        await bare.drop();
    }
});

/**
 * A note's type created by a document of the world's second Space, `archive`, with its record, and used by a record of a document of its own: the
 * two documents and the type's id, its version 1 the write's.
 */
async function createdAndUsed(w: StageWorld) {
    await searchWorld(s).space(w.projectId, 'archive');
    await searchWorld(s).member(w.projectId, 'archive', w.writer);
    const run = async (at: StageWorld, content: string, which: 'creates' | 'uses') => {
        const written = await receive(s, at, { content, vocabulary: entriesOf(content) });
        const doubles = notesOf(laterDoubles([]), which);
        assert.equal((await runStageThree({ ...laterPorts(at, s.db, doubles) }, await throughStages(s, at, written, 3, doubles))).kind, 'committed', which);
        return written.documentId;
    };
    const creator = await run({ ...w, clusterId: 'archive' }, 'TEST The note was signed.', 'creates');
    const user = await run(w, 'TEST The note was kept in the blue ledger.', 'uses');
    const [note] = await s.sql<Array<{ type_id: string; document: string }>>`SELECT type_id, created_by_document AS document FROM core.record_types
        WHERE project_id = ${w.projectId} AND type_name = 'test_vocabulary_note' AND version = 1 AND origin = 'auto'`;
    assert.equal(note?.document, creator, 'the control: the note\'s version born of the archive\'s document');
    return { creator, user, typeId: note!.type_id };
}

/** The note's versions, each with how many records name it and whether its creator's document stands. */
const noteVersions = async (w: StageWorld) => (await s.sql<Array<{ version: number; origin: string; users: number; creator: boolean }>>`SELECT t.version, t.origin,
    (SELECT pg_catalog.count(*)::int4 FROM core.memories m WHERE m.project_id = t.project_id AND m.memory_type = t.type_name AND m.type_version = t.version) AS users,
    EXISTS (SELECT 1 FROM core.documents d WHERE d.project_id = t.project_id AND d.document_id = t.created_by_document) AS creator
    FROM core.record_types t WHERE t.project_id = ${w.projectId} AND t.type_name = 'test_vocabulary_note' ORDER BY t.version`).map((v) => [v.version, v.origin, v.users, v.creator]);

/**
 * The deletion of `held` held at its document's delete, its candidates locked, until the deletion of `other` ends or waits on its lock; then both run
 * to their ends. A trigger on the documents' delete waits on an advisory lock the lesson holds; dropped after.
 */
async function deletedTogether(w: StageWorld, held: string, other: string): Promise<void> {
    await s.sql.unsafe(`CREATE FUNCTION core.zz_deletion_held() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF OLD.document_id = '${held}' THEN PERFORM pg_catalog.pg_advisory_xact_lock(4151); END IF; RETURN OLD; END $$`);
    await s.sql.unsafe('CREATE TRIGGER zz_deletion_held BEFORE DELETE ON core.documents FOR EACH ROW EXECUTE FUNCTION core.zz_deletion_held()');
    try {
        let first: Promise<unknown> = Promise.resolve();
        let second: Promise<unknown> = Promise.resolve();
        await s.sql.begin(async (holder) => {
            await holder`SELECT pg_catalog.pg_advisory_xact_lock(4151)`;
            first = eraseDocument(s.db, { projectId: w.projectId, documentId: held });
            const pid = await waiterOn(4151);
            let ended = false;
            second = eraseDocument(s.db, { projectId: w.projectId, documentId: other }).finally(() => { ended = true; });
            for (let tries = 0; !ended && !(await blockedBy(pid)); tries++) {
                assert.ok(tries < 2_000, 'the other deletion ended or waited on the held one');
                await new Promise((resolve) => setTimeout(resolve, 10));
            }
        });
        assert.deepEqual([await first, await second], [{ erased: true }, { erased: true }], 'both deletions ended, no deadlock');
    } finally {
        await s.sql.unsafe('DROP TRIGGER zz_deletion_held ON core.documents');
        await s.sql.unsafe('DROP FUNCTION core.zz_deletion_held()');
    }
}
/** The lesson's backend waiting on the advisory lock `key` the lesson holds, once one does. */
async function waiterOn(key: number): Promise<number> {
    for (let tries = 0; tries < 2_000; tries++) {
        const waiter = (await heldWaiters(s.sql, s.name)).find((w) => w.locktype === 'advisory' && w.objid === key);
        if (waiter !== undefined) return waiter.pid;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('no backend waited on the lock');
}
/** Whether a backend waits on a lock `pid` holds. */
const blockedBy = async (pid: number): Promise<boolean> => (await waitsOf(s.sql, [pid])).some((w) => w.holder === pid);

// @lesson -- red with a deletion's candidates those of its documents' records born of a document no longer there alone (createdTypes.ts, createdBy),
// or a withdrawal that reads no creator (withdrawUnnamed): the deletions of a version's creator and of its last user, at once in two Spaces, leave it
// in the catalog with no document and no record, the user's deletion reading its creator there and the creator's its user.
test('@lesson two deletions at once, of the document a version was born of and of the last record of another Space that names it, withdraw it: the user\'s locks it as its candidate and keeps it, its creator standing; the creator\'s, waiting on it, then withdraws it; both end', WAITS, async () => {
    const w = await stageWorld(s);
    const { creator, user } = await createdAndUsed(w);
    assert.deepEqual(await noteVersions(w), [[1, 'auto', 1, true]], 'the control: the version, the other Space\'s record of it and its creator');
    await deletedTogether(w, user, creator);
    assert.deepEqual(await noteVersions(w), [], 'withdrawn: no record names it, its creator gone');
    await countsHold(w.projectId, 'both deleted');
});

/** The note doubles of a page that files a record of the bare note, which its creator's page created and filed none of. */
function bareOf(base: LaterDoubles): LaterDoubles {
    const note = vocabularyNote(base);
    const filed = { type: 'test_bare_note', fields: { shelf: 'TEST the third shelf' }, participants: [], statement: 'TEST The note was put on the third shelf.',
        evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [] };
    const completeJson = async (call: Parameters<LaterDoubles['model']['model']['completeJson']>[0]) => {
        const answer = await note.model.model.completeJson(call) as Record<string, unknown>;
        if (call.caller.startsWith(SCHEMA_CALLER)) return { use: ['test_bare_note'], create: [] };
        return call.caller.startsWith(RECORDS_CALLER) ? { records: [filed], passages: [] } : answer;
    };
    return { ...note, model: { ...note.model, model: { ...note.model.model, completeJson } } } as LaterDoubles;
}

// @lesson -- red with a withdrawal that reads no creator (createdTypes.ts, withdrawUnnamed's `creating`): the deletion of the last record naming
// a version its creator's page created and filed none of withdraws it while that page stands, the type its write made gone from the catalog.
test('@lesson a deletion of the last record naming a version whose creator\'s document stands, filing none of it, keeps it; the creator\'s deletion then withdraws it', WAITS, async () => {
    const w = await stageWorld(s);
    const { creator } = await createdAndUsed(w);
    const content = 'TEST The note was put on the third shelf.';
    const written = await receive(s, w, { content, vocabulary: entriesOf(content) });
    const doubles = bareOf(laterDoubles([]));
    assert.equal((await runStageThree({ ...laterPorts(w, s.db, doubles) }, await throughStages(s, w, written, 3, doubles))).kind, 'committed');
    const bare = async () => (await s.sql<Array<{ version: number; origin: string; users: number; creator: boolean }>>`SELECT t.version, t.origin,
        (SELECT pg_catalog.count(*)::int4 FROM core.memories m WHERE m.project_id = t.project_id AND m.memory_type = t.type_name AND m.type_version = t.version) AS users,
        EXISTS (SELECT 1 FROM core.documents d WHERE d.project_id = t.project_id AND d.document_id = t.created_by_document) AS creator
        FROM core.record_types t WHERE t.project_id = ${w.projectId} AND t.type_name = 'test_bare_note'`).map((v) => [v.version, v.origin, v.users, v.creator]);
    assert.deepEqual(await bare(), [[1, 'auto', 1, true]], 'the control: born of the archive\'s page, filed by the other page alone');
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: written.documentId }), { erased: true });
    assert.deepEqual(await bare(), [[1, 'auto', 0, true]], 'kept: no record names it, its creator stands');
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: creator }), { erased: true });
    assert.deepEqual(await bare(), [], 'withdrawn: its creator gone, no record naming it');
    await countsHold(w.projectId, 'both deleted');
});

// @lesson -- a control: the same deletions in the other order, the creator's held at its document's delete, the user's waiting on its candidate.
test('@lesson two deletions at once, the creator\'s held while the last user\'s waits on the version it holds: the creator\'s keeps it without its texts for the user\'s record, the user\'s then withdraws it; both end', WAITS, async () => {
    const w = await stageWorld(s);
    const { creator, user } = await createdAndUsed(w);
    await deletedTogether(w, creator, user);
    assert.deepEqual(await noteVersions(w), [], 'withdrawn: no record names it, its creator gone');
    await countsHold(w.projectId, 'both deleted');
});

// @lesson -- a control: a stage of a new document naming the version commits while the last user's deletion holds it as its candidate; its commit
// waits on that lock, the deletion withdraws the version on what stands then, and the stage reads its catalog again (stageThree.ts, 23503).
test('@lesson a new record of the version arriving while the last user\'s deletion holds it: its stage waits on the version, the deletion withdraws it, no record naming it then, the stage reads its catalog again and commits; no deadlock', WAITS, async () => {
    const w = await stageWorld(s);
    const { creator, user } = await createdAndUsed(w);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: creator }), { erased: true });
    assert.deepEqual(await noteVersions(w), [[1, 'auto', 1, false]], 'the control: kept for the user\'s record, its creator gone');
    const content = 'TEST The note was filed again in the blue ledger.';
    const arriving = await receive(s, w, { content, vocabulary: entriesOf(content) });
    const doubles = notesOf(laterDoubles([]), 'uses');
    const three = await throughStages(s, w, arriving, 3, doubles);
    await s.sql.unsafe(`CREATE FUNCTION core.zz_deletion_held() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF OLD.document_id = '${user}' THEN PERFORM pg_catalog.pg_advisory_xact_lock(4152); END IF; RETURN OLD; END $$`);
    await s.sql.unsafe('CREATE TRIGGER zz_deletion_held BEFORE DELETE ON core.documents FOR EACH ROW EXECUTE FUNCTION core.zz_deletion_held()');
    try {
        let deleting: Promise<unknown> = Promise.resolve();
        let staging: Promise<{ readonly kind: string }> = Promise.resolve({ kind: 'none' });
        await s.sql.begin(async (holder) => {
            await holder`SELECT pg_catalog.pg_advisory_xact_lock(4152)`;
            deleting = eraseDocument(s.db, { projectId: w.projectId, documentId: user });
            const pid = await waiterOn(4152);
            staging = runStageThree({ ...laterPorts(w, s.db, doubles) }, three);
            for (let tries = 0; !(await blockedBy(pid)); tries++) {
                assert.ok(tries < 2_000, 'the stage\'s commit waited on the version the deletion holds');
                await new Promise((resolve) => setTimeout(resolve, 10));
            }
        });
        assert.deepEqual([await deleting, (await staging).kind], [{ erased: true }, 'committed'], 'both ended');
    } finally {
        await s.sql.unsafe('DROP TRIGGER zz_deletion_held ON core.documents');
        await s.sql.unsafe('DROP FUNCTION core.zz_deletion_held()');
    }
    const versions = await s.sql<Array<{ origin: string; document: string | null }>>`SELECT origin, created_by_document AS document FROM core.record_types
        WHERE project_id = ${w.projectId} AND type_name = 'test_vocabulary_note'`;
    assert.deepEqual(versions.map((v) => [v.origin, v.document === arriving.documentId]), [], 'the version withdrawn, no record of it then');
    await countsHold(w.projectId, 'the user deleted, the new record\'s stage read again');
});
