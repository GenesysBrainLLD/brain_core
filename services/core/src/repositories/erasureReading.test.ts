// A reading of a project's texts for a name of hers that no key says (erasureReading.ts) on the real database, the masker a double that finds
// one whole name across what stands beside a text: each row of each store once, in lots of any size, each passage in its place in its document
// whatever lot it falls in; a second reading the rows written since alone; and no row found that the erasure of her rows would not rewrite. The
// whole path, with the masker's own rewriting, is tools/erasure/clearNames.test.ts. Every value is invented. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import type { Database } from '../../../../packages/db/src/index.ts';
import { MAX_CONTENT_UNITS } from '../../../../packages/masker-wire/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { othersAmong } from './erasureMaterial.ts';
import { EVERY_ROW, readLot, readingEnded, readingOf, type Since } from './erasureReading.ts';
import { ADMINISTERED, NOTHING_FOUND, erasePerson, erasePersonRows, type ClearFormsRewrite, type FoundUnkeyed, type OthersBeside, type PersonErasure } from './storeErasure.ts';
import { answersHeld } from './testing/held.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import {
    claimed, embedder, firstPorts, laterDoubles, laterPorts, receive, stageJob, stageKey, stageWorld, threadOf, throughStages, type Received, type StageWorld,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const [HER_KEY, OTHER_KEY] = [`ek1_${'a7'.repeat(32)}`, `ek1_${'b8'.repeat(32)}`];
const HERS = /Avery\s+Quill/gu;

/** The masker as a double: her name written [REDACTED] in the text it touches, read across what stands beside it; whole in "Avery Quill Harbor" and "Dame Avery Quill" where the others hold OTHER_KEY. What it was asked, in `asked`. */
function masker(asked: string[] = []): ClearFormsRewrite {
    return async (texts, others, unkeyed) => {
        assert.ok(unkeyed, 'no key of hers is on a row a reading reads');
        assert.ok(!others.includes(HER_KEY), 'none of hers among the others, which the masker refuses');
        assert.ok(texts.length === 1 || texts.reduce((n, p) => n + p.before.length + p.text.length + p.after.length, 0) <= MAX_CONTENT_UNITS, 'a call within a text\'s bound');
        return texts.map(({ before, text, after }) => {
            asked.push(text);
            const whole = `${before}${text}${after}`;
            const [start, end] = [before.length, before.length + text.length];
            let out = '';
            let from = start;
            for (const match of whole.matchAll(HERS)) {
                const [at, to] = [match.index, match.index + match[0].length];
                if (to <= start || at >= end || (others.includes(OTHER_KEY) && (/^\s+Harbor/u.test(whole.slice(to)) || /Dame\s+$/u.test(whole.slice(0, at))))) continue;
                out += `${whole.slice(from, Math.max(at, start))}${REDACTED}`;
                from = Math.min(to, end);
            }
            return { text: `${out}${whole.slice(from, end)}`, pieceKeys: [], entries: [] };
        });
    };
}

/** A write through its first stage, or through its three where `whole`. */
async function written(w: StageWorld, content: string, whole = false, erasureKeys: readonly string[] = []): Promise<Received> {
    const page = await receive(s, w, { content, erasureKeys });
    if (whole) {
        const doubles = laterDoubles([]);
        assert.equal((await runStageThree(laterPorts(w, s.db, doubles), await throughStages(s, w, page, 3, doubles))).kind, 'committed');
    } else {
        const [one] = await claimed(s, [stageJob(page, 1)]);
        assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), one!)).kind, 'committed');
    }
    await s.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
    return page;
}

const erasureIn = (w: StageWorld): PersonErasure => ({ projectId: w.projectId, tags: [], erasureKeys: [HER_KEY], pieceKeys: [] });

/**
 * Texts rewritten beside the project's names a stretch of each reads, read in its lots, the masker a double that reads OTHER_KEY's name where another's whole name
 * holds hers, and rewrites each once beside what it read, as `masker` rewrites it: each time it is asked counted in `asked`.
 */
const othersIn = (w: StageWorld, db: Database, asked: { calls: number } = { calls: 0 }): OthersBeside => async (texts) => {
    asked.calls += 1;
    const found = texts.map(() => new Set<string>());
    await othersAmong(db, erasureIn(w), async (keys) => {
        texts.forEach(({ before, text, after }, i) => {
            if (keys.includes(OTHER_KEY) && /Avery\s+Quill\s+Harbor|Dame\s+Avery\s+Quill/u.test(`${before}${text}${after}`)) found[i]!.add(OTHER_KEY);
        });
    });
    const rewrite = masker();
    return Promise.all(texts.map(async (place, i) => (await rewrite([place], [...found[i]!], true))[0]!));
};

/** A reading run to its end in lots of `rows`: what it found, what the masker was asked, and its lots. */
async function read(w: StageWorld, rows: number, since: Since = EVERY_ROW, db: Database = s.db, others: OthersBeside = othersIn(w, db)): Promise<{
    readonly found: FoundUnkeyed; readonly asked: string[]; readonly lots: number;
}> {
    const asked: string[] = [];
    let [reading, found, lots] = [readingOf(since), NOTHING_FOUND, 0];
    while (!readingEnded(reading)) {
        // As the record keeps it between two lots.
        ({ reading, found } = JSON.parse(JSON.stringify(await readLot(db, erasureIn(w), reading, found, rows, masker(asked), others))) as Awaited<ReturnType<typeof readLot>>);
        lots += 1;
        assert.ok(lots < 1_000, `a reading of a lesson's project ends, ${lots} lots of ${rows} read`);
    }
    return { found, asked, lots };
}

// @lesson -- red with a lot's first or last passage read without those beside it, in the lot before or after (erasureReading.ts, passagesLot): a name cut where a lot ends is found by none;
// red with a lot that starts again at a row it read, or past one it did not, an administrator's texts' among them (administeredLot): a text asked twice, or never;
// red with a record's mark left unread (recordsLot, mark_fields): the document whose record's correction alone names her is found by none.
test('a reading asks for every text of every store once, whatever its lots, and finds a name cut between two of them as one inside a text', { timeout: 120_000 }, async () => {
    const w = await stageWorld(s);
    const lines = Array.from({ length: 40 }, (_, i) => `TEST Line ${i} of the book.`);
    lines[7] = 'TEST It was read to Avery';
    lines[8] = 'Quill by the clerk.';
    const cut = await written(w, lines.join('\n\n'));
    const yard = await written(w, 'TEST The yard is swept in March.', true);
    // Its record's correction names her, as the one the text wrongly said swept it, in no other text of the document and with no key of hers.
    await s.sql`UPDATE core.memories SET asserts = 'corrects', mark_fields = ${s.sql.json({ name: 'TEST swept by Avery Quill' })}
        WHERE project_id = ${w.projectId} AND document_id = ${yard.documentId}`;
    const inside = await written(w, 'TEST Avery Quill sweeps it.');
    const { conversationId } = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Who sweeps it?', answer: 'TEST Avery Quill does.' }, { text: 'TEST When?', answer: 'TEST In March.' }]);
    const held = await receive(s, w, { content: 'TEST Avery Quill, page one.', page: { sourceDoc: `pdf_${'c'.repeat(16)}`, number: 1, version: '4c'.repeat(16), pages: '1-2' } });
    // The texts an administrator wrote, two rows of each table but the project's, her name in a Space's description.
    await searchWorld(s).space(w.projectId, 'annex');
    await s.sql`UPDATE core.clusters SET cluster_name = 'TEST The annex', description = 'TEST Swept by Avery Quill.' WHERE project_id = ${w.projectId} AND cluster_id = 'annex'`;
    for (const which of ['first', 'second']) {
        const { appId, keyId } = await stageKey(s, w);
        await s.sql`UPDATE core.apps SET name = ${`TEST The ${which} agent`} WHERE app_id = ${appId}`;
        await s.sql`UPDATE core.api_keys SET name = ${`TEST The ${which} key`} WHERE key_id = ${keyId}`;
    }
    const texts = (await s.sql<{ text: string }[]>`SELECT text FROM core.passages WHERE project_id = ${w.projectId} UNION ALL SELECT text FROM core.conversation_messages WHERE project_id = ${w.projectId} AND role = 'turn'
        UNION ALL SELECT project_name FROM core.projects WHERE project_id = ${w.projectId} UNION ALL SELECT unnest(ARRAY[cluster_name, description]) FROM core.clusters WHERE project_id = ${w.projectId}
        UNION ALL SELECT name FROM core.apps WHERE project_id = ${w.projectId} UNION ALL SELECT name FROM core.api_keys WHERE project_id = ${w.projectId}`).flatMap((row) => row.text ?? []);
    assert.ok(texts.length > 51, `the control: ${texts.length}`);
    for (const rows of [1, 3, 1_000]) {
        const { found, asked, lots } = await read(w, rows);
        // In the stores' order: the passages' documents, then the record's.
        assert.deepEqual(found, { documents: [...[cut.documentId, inside.documentId].sort(), yard.documentId], messages: [[w.clusterId, conversationId, 2]],
            pages: [held.jobId], administered: [['clusters', 'annex']] }, `in lots of ${rows}`);
        for (const text of texts) assert.equal(asked.filter((one) => one === text).length, 1, `${text}, in lots of ${rows}`);
        assert.ok(asked.length > texts.length + 3, `the control: the brief, the record, the answers and the held page too, ${asked.length} texts`);
        assert.ok(rows > 100 ? lots === 9 : lots > 9, `${lots} lots of ${rows}, one a store at the least`);
    }
});

// @lesson -- red with every row read at each reading (erasureReading.ts, writtenSince, messagesLot, heldPagesLot): a project is read again from its start each time a name is found; red with
// one written since the mark moved left out: what a stage wrote of a text found before it was rewritten stays; and red with the mark's instant written as Postgres writes a time
// (storeErasure.ts, the mark's move), a fraction's last zeros dropped: the record keeping it is one width in one world and another in the next.
test('a reading since a mark reads the documents whose last stage wrote under it or later, the messages written since it moved and the pages masked under it, and nothing else', { timeout: 120_000 }, async () => {
    const w = await stageWorld(s);
    const before = await written(w, 'TEST Avery Quill, before.');
    await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Avery Quill, asked before.' }]);
    await receive(s, w, { content: 'TEST Avery Quill, held before.', page: { sourceDoc: `pdf_${'d'.repeat(16)}`, number: 1, version: '4d'.repeat(16), pages: '1-2' } });
    // Her rows' erasure, of a name on no row: the mark moved, nothing else.
    const { mark, markedAt } = await erasePerson(s.db, { projectId: w.projectId, tags: [`[PERSON_${'9'.repeat(16)}]`], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('asked nothing'); });
    assert.ok(mark === 1 && markedAt !== null, 'the control');
    assert.match(markedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/u, 'its instant one width, ISO 8601 in UTC to the microsecond');
    const after = await written(w, 'TEST Avery Quill, after.');
    const { conversationId } = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Avery Quill, asked after.' }]);
    const held = await receive(s, w, { content: 'TEST Avery Quill, held after.', page: { sourceDoc: `pdf_${'e'.repeat(16)}`, number: 1, version: '4e'.repeat(16), pages: '1-2' } });
    const since = await read(w, 1, { mark, at: markedAt });
    assert.deepEqual([since.found, since.asked.filter((text) => text.includes('before'))], [{ documents: [after.documentId], messages: [[w.clusterId, conversationId, 1]], pages: [held.jobId], administered: [] }, []]);
    assert.ok((await read(w, 1)).found.documents.includes(before.documentId), 'the control: a first reading reads them all');
    // A document brought on by a later stage is written since, whenever its version came.
    await s.sql`UPDATE core.documents SET erasure_mark[3] = 1 WHERE project_id = ${w.projectId} AND document_id = ${before.documentId}`;
    assert.deepEqual((await read(w, 1, { mark, at: markedAt })).found.documents, [before.documentId, after.documentId].sort());
});

// @lesson -- red with a text told hers beside no other name (erasureReading.ts, holdingHer, othersInClear): another's whole name that holds hers sends the erasure back to rows it leaves as they
// are, at each attempt, and it never ends. The name is keyed on one row of its document alone. And red with the passages beside a lot's first or last left out of it (passagesLot): the other's
// name, which the cut leaves in two passages, is hers alone in one.
test('a text that holds her name inside another\'s whole name, one a row of its document or its own says stands there, is none a reading finds', { timeout: 120_000 }, async () => {
    const w = await stageWorld(s);
    // The other's name cut at every passage's end, whichever a lot ends at: its last word at the start of the next, then its first at the end of the one before.
    const ended = Array.from({ length: 40 }, (_, i) => `${i === 0 ? 'TEST' : 'Harbor'} ${i}, Avery Quill`);
    const begun = Array.from({ length: 40 }, (_, i) => `${i === 0 ? 'TEST' : 'Avery Quill'} ${i}, Dame`);
    const theirs = await written(w, ['TEST Avery Quill Harbor signed.', ...ended, 'Harbor 40.', ...begun, 'Avery Quill 40.'].join('\n\n'), false, [OTHER_KEY]);
    await s.sql`UPDATE core.passages SET erasure_keys = '{}' WHERE project_id = ${w.projectId} AND ordinal > 1`;
    await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Is Avery Quill Harbor open?', row: { erasure_keys: [OTHER_KEY] } }]);
    for (const rows of [1, 2, 1_000]) assert.deepEqual((await read(w, rows)).found, { documents: [], messages: [], pages: [], administered: [] }, `in lots of ${rows}`);
    await s.sql`UPDATE core.passages SET erasure_keys = '{}' WHERE project_id = ${w.projectId}`;
    await s.sql`UPDATE core.conversation_messages SET erasure_keys = '{}' WHERE project_id = ${w.projectId}`;
    const { found } = await read(w, 1_000);
    assert.deepEqual([found.documents, found.messages.length], [[theirs.documentId], 1], 'the control: no other name there');
});

// @lesson -- red with an administrator's text read beside no other name (erasureReading.ts, holdingHer, OthersBeside): another's whole name in an app's name
// that holds hers, keyed on a passage of the project, sent the erasure back to a text it leaves as it is; or beside her key, which a text of the project still
// holds, refused by the masker; and red with the project's names read for a lot none of whose administrator's texts holds her: each lot of each store read every
// key of the project's texts once more.
test('an app\'s name that holds her name inside another\'s whole name, keyed on a text of the project, is none a reading finds, the project\'s names read for its lot alone', async () => {
    const w = await stageWorld(s);
    await written(w, 'TEST Avery Quill Harbor signed.', false, [OTHER_KEY, HER_KEY]);
    const { appId } = await stageKey(s, w);
    let executed = 0;
    const counted = answersHeld(s.db, '', async () => { executed += 1; });
    const projects = { calls: 0 };
    const none = { documents: [], messages: [], pages: [], administered: [] };
    assert.deepEqual((await read(w, 1_000, EVERY_ROW, counted, othersIn(w, s.db, projects))).found, none, 'no administrator\'s text holds her');
    assert.deepEqual([executed, projects.calls], [ADMINISTERED.length, 0], 'each of their tables read, and no name of the project');
    await s.sql`UPDATE core.apps SET name = 'TEST The agent of Avery Quill Harbor' WHERE app_id = ${appId}`;
    executed = 0;
    assert.deepEqual((await read(w, 1_000, EVERY_ROW, counted, othersIn(w, s.db, projects))).found, none, 'another\'s whole name holding hers');
    assert.deepEqual([executed, projects.calls], [ADMINISTERED.length, 1], 'the project\'s names read for the app\'s lot alone');
    await s.sql`UPDATE core.passages SET erasure_keys = '{}' WHERE project_id = ${w.projectId}`;
    assert.deepEqual((await read(w, 1_000)).found.administered, [['apps', appId]], 'the control: no other name in the project');
});

// @lesson -- red with a message a reading found taken as one that names nobody by the answers that cite a value that went (storeErasure.ts, namingMessage, in what cites): the answer, rewritten
// without her name, is written again from what it was before, and her name comes back.
test('an answer a reading found her in, which cites a value that goes with her turn, loses her name and the value both', { timeout: 120_000 }, async () => {
    const w = await stageWorld(s);
    const [her, value] = [`[PERSON_${'a1'.repeat(8)}]`, `[AMOUNT_${'c5'.repeat(8)}_1]`];
    const { conversationId } = await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: `TEST ${her} earns ${value}.`, answer: `TEST Avery Quill earns ${value}.`, row: { tags: [her], value_subjects: { [value]: [her] } } }]);
    const found = { documents: [], messages: [[w.clusterId, conversationId, 2]] as const, pages: [], administered: [] };
    await erasePersonRows(s.db, { ...erasureIn(w), tags: [her] }, async (texts) => texts.map(({ text }) => ({ text: text.replace(HERS, REDACTED), pieceKeys: [], entries: [] })), undefined,
        { unkeyed: { found, others: othersIn(w, s.db) } });
    const rows = await s.sql`SELECT text, answer FROM core.conversation_messages WHERE project_id = ${w.projectId} ORDER BY position`;
    const text = 'TEST [REDACTED] earns [REDACTED].';
    assert.deepEqual(rows.map((row) => [row.text, row.answer]), [[text, null], [text, { member: { text } }]]);
});
