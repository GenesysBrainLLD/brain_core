// Who wrote a row, end to end on the real core, masker and tables of the sealed path: each credential declares only the speaker it may --
// a key alone its app's agent, never a person; a key naming an end user a person by default, or her agent; a member's session a person by
// default, or her agent --, a text a document by default or said where it says so, and every reader reads it as declared, an agent's
// row with its app. The refusal of a key alone declaring a person says its next step, before any statement more. Every name is invented.
// Needs a server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { toolOperationId, type OpenedToolName } from '../../packages/masker-wire/src/index.ts';
import { SPEAKER_OF_A_KEY, WRITING_OF_A_VERSION } from '../../packages/surface/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { STAGE_RECORD, stageAnswer } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { searchWorld } from '../../services/core/src/repositories/testing/searchWorld.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { statedIn } from './testing/toolRows.ts';
import { PROJECT, SEARCH_TARGET, SPACE, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt } from '../../packages/model-client/src/testing/transport.ts';

const WAITS = { timeout: 240_000 };
const PERSON = 'Wendeline Sorrack';
const ner = () => nerDouble({ names: [{ surface: PERSON, category: 'person' }] });
const READER = 'reader';

type Asker = { readonly bearer: string; readonly key: KeyHeld };
type Row = Readonly<Record<string, unknown>> & { readonly text: string };
type Write = readonly [Asker, string, { readonly endUser?: string; readonly speaker?: string; readonly source?: string; readonly publishToSpace?: boolean }];

/** The pages ingested in their order, each by its writer with what it declares, and every stage of each committed. */
async function written(t: TestContext, world: SealedWorld, writes: readonly Write[]) {
    for (const [by, page, over] of writes) {
        const answer = await world.ingest(by, page, over);
        assert.equal(answer.status, 202, JSON.stringify(answer.body));
    }
    const worker = await world.worker(t);
    await worker.ended(3 * writes.length);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
}

/** A reader's search, masked: the row holding `marker`, or none. */
async function rowOf(world: SealedWorld, asker: Asker, marker: string): Promise<Row | undefined> {
    const { result } = await world.searched(asker, { question: `${PERSON} at the Tamsby lock`, spaces: [SPACE] }, 'masked');
    return (result as { readonly data: readonly Row[] }).data.find((row) => row.text.includes(marker));
}

/** A search in an end user's name through her app's key, masked, its reply opened: its rows. */
async function searchedAs(world: SealedWorld, asker: Asker, endUser: string): Promise<readonly Row[]> {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(asker.bearer, { question: `${PERSON} at the Tamsby lock`, spaces: [SPACE] },
        { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk, consent: { mode: 'masked' } });
    const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET, endUser });
    const answer = await world.post({ bearer: asker.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null, endUser });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const opened = await openReply(JSON.stringify(answer.body), { replyKey, operationId: 'search', proof });
    assert.ok(opened.ok, JSON.stringify(opened));
    return (JSON.parse(new TextDecoder().decode(opened.plaintext)) as { readonly data: readonly Row[] }).data;
}

/** What a row says of who wrote it. */
const whoOf = (row: Row | undefined) => (row === undefined ? null : [row.speaker, row.source, row.mine, row.app, row.host]);

// @lesson -- red with each credential's default taken out (services/core/src/http/ingestWrite.ts, writingOf), with the writing not copied at
// the first stage (stageOne.ts, compose), and with an end user's agent's row read with no app: a row said another class than
// its credential declared.
test('@lesson each credential declares the speaker it may: a key alone its app\'s agent; a key naming an end user a person, or her agent; a member\'s session a person, or her agent; a document unless said; read as declared by its writer and by another reader', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, READER);
    const member = await world.signIn();
    const reader = await world.signIn(READER);
    const appId = await world.newApp();
    const key = await world.issueKey({ appId, operations: ['ingest', 'search'] });
    const endUser = await world.endUser(appId);
    await written(t, world, [
        [key, `${PERSON} opened the Tamsby lock MARKKEY at dawn.`, { publishToSpace: true }],
        [key, `${PERSON} opened the Tamsby lock MARKKEYSAID at dawn.`, { source: 'said' }],
        [key, `${PERSON} opened the Tamsby lock MARKEUPERSON at dawn.`, { endUser }],
        [key, `${PERSON} opened the Tamsby lock MARKEUAGENT at dawn.`, { endUser, speaker: 'agent', source: 'said' }],
        [member, `${PERSON} opened the Tamsby lock MARKSESSION at dawn.`, { publishToSpace: true }],
        [member, `${PERSON} opened the Tamsby lock MARKSESSIONAGENT at dawn.`, { publishToSpace: true, speaker: 'agent', source: 'said' }],
    ]);
    // As stored on each version, whatever a reader proves of it: what the feed and the types' order read.
    const stored = await world.h.scratch.sql<Array<{ text: string; speaker: string; source: string }>>`
        SELECT p.text, d.speaker, d.source FROM core.passages p JOIN core.documents d USING (project_id, document_id)`;
    const storedOf = (marker: string) => { const row = stored.find((r) => r.text.includes(marker))!; return [row.speaker, row.source]; };
    assert.deepEqual(['MARKKEY ', 'MARKKEYSAID', 'MARKEUPERSON', 'MARKEUAGENT', 'MARKSESSION ', 'MARKSESSIONAGENT'].map(storedOf),
        [['agent', 'document'], ['agent', 'said'], ['person', 'document'], ['agent', 'said'], ['person', 'document'], ['agent', 'said']], 'each version as declared');
    assert.deepEqual(whoOf(await rowOf(world, key, 'MARKKEY ')), ['agent', 'document', true, appId, null], 'a key alone: its app\'s agent, proved');
    assert.deepEqual(whoOf(await rowOf(world, key, 'MARKKEYSAID')), ['agent', 'said', true, appId, null], 'said where it says so');
    assert.deepEqual(whoOf(await rowOf(world, member, 'MARKKEY ')), ['agent', 'document', false, appId, null], 'another reader: the agent and its app');
    const asHer = async (marker: string) => whoOf((await searchedAs(world, key, endUser)).find((row) => row.text.includes(marker)));
    assert.deepEqual(await asHer('MARKEUPERSON'), ['person', 'document', true, null, null], 'a key naming an end user: a person by default');
    assert.deepEqual(await asHer('MARKEUAGENT'), ['agent', 'said', true, appId, null], 'or her agent, its app named');
    assert.deepEqual(whoOf(await rowOf(world, member, 'MARKSESSION ')), ['person', 'document', true, null, null], 'a member\'s session: a person by default');
    assert.deepEqual(whoOf(await rowOf(world, member, 'MARKSESSIONAGENT')), ['agent', 'said', true, null, null], 'or her agent, unnamed');
    assert.deepEqual(whoOf(await rowOf(world, reader, 'MARKSESSION ')), ['person', 'document', false, null, null], 'another member reads it as declared');
    assert.deepEqual(whoOf(await rowOf(world, reader, 'MARKSESSIONAGENT')), ['agent', 'said', false, null, null]);
});

// @lesson -- red with the key alone's refusal taken out of the door (ingestWrite.ts, writingOf): a key wrote a person's words it names not.
test('@lesson a key alone declaring a person speaking is refused with its next step, in its issue by its place, nothing written and no statement past the first; agent, the control, written', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const key = await world.issueKey({ appId: await world.newApp(), operations: ['ingest', 'search'] });
    world.h.log.clear();
    const refused = await world.ingest(key, `${PERSON} closed the Tamsby lock at dusk.`, { speaker: 'person' });
    assert.deepEqual([refused.status, refused.body.code, (refused.body as { issues?: unknown }).issues],
        [400, 'invalid_request', [{ path: '/speaker', code: 'speaker_undeclarable', message: SPEAKER_OF_A_KEY }]]);
    assert.ok(!JSON.stringify(refused.body).includes('"person"'), 'the member named by its place, never as written');
    const statements = world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/u.test(text));
    assert.equal(statements.length, 1, 'the first statement alone, the credential\'s');
    assert.ok(!statements.some((text) => /INSERT INTO core\.ingest_jobs/u.test(text)), 'no job written');
    assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.ingest_jobs`).length, 0, 'nothing enqueued');
    const control = await world.ingest(key, `${PERSON} closed the Tamsby lock at dusk.`, { speaker: 'agent' });
    assert.equal(control.status, 202, JSON.stringify(control.body));
});

/** A page of a document sent alone, published: its provenance names the document and the page. */
const pageOf = (sourceDoc: string, page: number) => ({ provenance: { sourceDoc, pageNumber: String(page), docType: 'pdf' }, publishToSpace: true });

// @lesson -- red with the comparison taken out of the admission (services/core/src/repositories/maskedIngest.ts, differsFrom): a page her
// agent said, sent after her own page of a version, entered it, and the version read neither's writing.
test('@lesson a page declaring otherwise than the pages of its version is refused at its write, 400 invalid_request by the member\'s place with the next step, nothing written and no statement more; declared as they are it is taken, and the version reads what its pages declared, to its writer and to another member', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, READER);
    const member = await world.signIn();
    const reader = await world.signIn(READER);
    const worker = await world.worker(t);
    const [ALONE, WHOLE] = ['1', '2'].map((n) => `pdf_${n.repeat(16)}`) as [string, string];
    const whole = (page: number) => ({ provenance: { sourceDoc: WHOLE, pageNumber: String(page), docType: 'pdf', version: 'e'.repeat(32), pages: '1-2' }, publishToSpace: true });
    const said = { speaker: 'agent', source: 'said' } as const;
    const refused = async (marker: string, over: Readonly<Record<string, unknown>>, path: string) => {
        const jobs = (await world.h.scratch.sql`SELECT 1 FROM core.ingest_jobs`).length;
        world.h.log.clear();
        const answer = await world.ingest(member, `${PERSON} opened the Tamsby lock ${marker} at dawn.`, over);
        assert.deepEqual([answer.status, answer.body.code, (answer.body as { issues?: unknown }).issues],
            [400, 'invalid_request', [{ path, code: 'writing_mismatch', message: WRITING_OF_A_VERSION }]], JSON.stringify(over));
        assert.ok(!JSON.stringify(answer.body).includes('"person"') && !JSON.stringify(answer.body).includes('"said"'), 'the member by its place, never as written');
        const statements = world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/u.test(text));
        assert.equal(statements.length, 2, 'the route\'s two statements, the refusal inside the second');
        assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.ingest_jobs`).length, jobs, 'nothing enqueued');
    };
    assert.equal((await world.ingest(member, `${PERSON} opened the Tamsby lock MARKALONEA at dawn.`, { ...pageOf(ALONE, 1), ...said })).status, 202);
    await worker.ended(3);
    // A page sent alone keeps the pages of its document's newest version: declared otherwise, it is refused, the first member that differs named.
    await refused('MARKALONEB', pageOf(ALONE, 2), '/speaker');
    await refused('MARKALONEB', { ...pageOf(ALONE, 2), speaker: 'agent' }, '/source');
    assert.equal((await world.ingest(member, `${PERSON} opened the Tamsby lock MARKALONEB at dawn.`, { ...pageOf(ALONE, 2), ...said })).status, 202);
    await worker.ended(6);
    // A page of a version sent whole is held to its first page's declaration.
    assert.equal((await world.ingest(member, `${PERSON} opened the Tamsby lock MARKWHOLEA at dawn.`, { ...whole(1), ...said })).status, 202);
    await refused('MARKWHOLEB', whole(2), '/speaker');
    assert.equal((await world.ingest(member, `${PERSON} opened the Tamsby lock MARKWHOLEB at dawn.`, { ...whole(2), ...said })).status, 202);
    await worker.ended(9);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    for (const marker of ['MARKALONEA', 'MARKALONEB', 'MARKWHOLEA', 'MARKWHOLEB']) {
        assert.deepEqual(whoOf(await rowOf(world, reader, `${marker} `)), ['agent', 'said', false, null, null], `${marker}, another member`);
        assert.deepEqual(whoOf(await rowOf(world, member, `${marker} `)), ['agent', 'said', true, null, null], `${marker}, her own`);
    }
});

// @lesson -- red with a carried page or a held write declared otherwise taken into a version (services/core/src/ingest/document/stageOne.ts,
// compose): a person's page read as her agent's statement, under the version that closed her agent's open one or that a late page reached.
test('@lesson a version mixes no declarations at its first stage either: closing an open version keeps of the version a reader sees only the pages declared as it is, the others retired, never carried; a page of an earlier version admitted after it, under its own declaration, is superseded by it', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, READER);
    const member = await world.signIn();
    const reader = await world.signIn(READER);
    const worker = await world.worker(t);
    const [CLOSED, LATE] = ['3', '4'].map((n) => `pdf_${n.repeat(16)}`) as [string, string];
    const said = { speaker: 'agent', source: 'said' } as const;
    const sent = async (marker: string, over: Readonly<Record<string, unknown>>) => {
        const answer = await world.ingest(member, `${PERSON} opened the Tamsby lock ${marker} at dawn.`, over);
        assert.equal(answer.status, 202, JSON.stringify(answer.body));
        return answer.body as { readonly jobId: string };
    };
    const held = async (sourceDoc: string) => (await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.documents d
        USING (project_id, document_id) WHERE d.source_doc = ${sourceDoc} ORDER BY p.page`).map((p) => /MARK[A-Z0-9]+/u.exec(p.text)?.[0]);
    // Her own three pages, each sent alone; then her agent's version of the document, open after two of its three pages, closed by a fourth.
    for (const n of [1, 2, 3]) {
        await sent(`MARKOWN${n}`, pageOf(CLOSED, n));
        await worker.ended(3 * n);
    }
    const VERSION = 'c'.repeat(32);
    for (const n of [1, 2]) await sent(`MARKAGENT${n}`, { provenance: { sourceDoc: CLOSED, pageNumber: String(n), docType: 'pdf', version: VERSION, pages: '1-3' }, publishToSpace: true, ...said });
    await sent('MARKAGENT4', { provenance: { sourceDoc: CLOSED, pageNumber: '4', docType: 'pdf', closes: VERSION }, publishToSpace: true, ...said });
    await worker.ended(12);
    assert.deepEqual(await held(CLOSED), ['MARKAGENT1', 'MARKAGENT2', 'MARKAGENT4'], 'her page three, of another declaration, retired');
    assert.deepEqual(whoOf(await rowOf(world, reader, 'MARKAGENT4 ')), ['agent', 'said', false, null, null]);
    // A version of hers, committed; her agent's version, open after two of its three pages; a late page three of hers, under her version;
    // the agent's version closed by a fourth: the late page, the newest write of page three, is no page of a version declared otherwise.
    const mine = (n: number) => ({ provenance: { sourceDoc: LATE, pageNumber: String(n), docType: 'pdf', version: 'a'.repeat(32), pages: '1-3' }, publishToSpace: true });
    const agents = (n: number) => ({ provenance: { sourceDoc: LATE, pageNumber: String(n), docType: 'pdf', version: 'b'.repeat(32), pages: '1-3' }, publishToSpace: true, ...said });
    for (const n of [1, 2, 3]) await sent(`MARKMINE${n}`, mine(n));
    await worker.ended(15);
    await sent('MARKAGENTA', agents(1));
    await sent('MARKAGENTB', agents(2));
    const late = await sent('MARKLATE', mine(3));
    await sent('MARKAGENTD', { provenance: { sourceDoc: LATE, pageNumber: '4', docType: 'pdf', closes: 'b'.repeat(32) }, publishToSpace: true, ...said });
    await worker.ended(18);
    assert.deepEqual(await held(LATE), ['MARKAGENTA', 'MARKAGENTB', 'MARKAGENTD'], 'the late page of her version superseded, her page three retired');
    const [ended] = await world.h.scratch.sql<Array<{ state: string; outcome: { written?: number; unchanged?: string } | null }>>`SELECT state, outcome FROM core.ingest_jobs WHERE job_id = ${late.jobId}`;
    assert.deepEqual([ended?.state, ended?.outcome?.written, ended?.outcome?.unchanged], ['succeeded', 0, 'older_version'], 'its job ended as an older version\'s write, nothing written');
    assert.deepEqual(whoOf(await rowOf(world, reader, 'MARKAGENTD ')), ['agent', 'said', false, null, null]);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
});

// @lesson -- red with a version's writing taken from anything but its receipt's declaration (services/core/src/ingest/document/stageOne.ts,
// compose): a first version whose other page its stage could not take held the page her agent said alone, read otherwise.
test('@lesson a version reads its receipt\'s declaration: a first version whose other page an erasure\'s mark kept out reads what its pages declared', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    const DOC = `pdf_${'8e'.repeat(8)}`;
    const page = (n: number) => ({ provenance: { sourceDoc: DOC, pageNumber: String(n), docType: 'pdf', version: 'f'.repeat(32), pages: '1-2' }, speaker: 'agent', source: 'said' });
    // Page two masked under the project's mark, the mark moved, page one masked under the new one: the stage takes page one alone.
    assert.equal((await world.ingest(member, `${PERSON} opened the Tamsby lock MARKOUT at dawn.`, page(2))).status, 202);
    await world.h.scratch.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${PROJECT}`;
    assert.equal((await world.ingest(member, `${PERSON} opened the Tamsby lock MARKIN at dawn.`, page(1))).status, 202);
    const worker = await world.worker(t);
    await worker.settled();
    const passages = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages ORDER BY page`;
    assert.deepEqual(passages.map((p) => /MARK[A-Z]+/u.exec(p.text)?.[0]), ['MARKIN'], 'the version holds page one alone');
    assert.deepEqual(whoOf(await rowOf(world, member, 'MARKIN ')), ['agent', 'said', true, null, null]);
});

/** A tool's call by a reader, its reply opened: its data, the call held to its form by the masker first. */
async function tool(world: SealedWorld, asker: Asker, name: OpenedToolName, payload: Readonly<Record<string, unknown>>, endUser?: string) {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(asker.bearer, { spaces: [SPACE], ...payload }, { operation: name, idempotencyKey: undefined, replyKey: replyKey.publicJwk });
    const target = toolTarget(name);
    const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target, ...(endUser === undefined ? {} : { endUser }) });
    const answer = await world.post({ bearer: asker.bearer, envelope, proof, target, idempotencyKey: null, ...(endUser === undefined ? {} : { endUser }) });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const opened = await openReply(JSON.stringify(answer.body), { replyKey, operationId: toolOperationId(name), proof });
    assert.ok(opened.ok, JSON.stringify(opened));
    return (JSON.parse(new TextDecoder().decode(opened.plaintext)) as { readonly data: Record<string, unknown> }).data;
}

/** What a tool's row says of its writing: its receipt, an instant by its form and else as given, its place in its day, who wrote it. */
const toolWho = (row: Readonly<Record<string, unknown>> | undefined) => (row === undefined ? null
    : [INSTANT.test(String(row.written_at)) ? 'instant' : row.written_at, row.order, row.speaker, row.source, row.mine, row.app, row.host]);
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u;
/** The marker a page's passage, the statement of its record, or the words of its record's unit hold. */
const markerOf = (row: Readonly<Record<string, unknown>>) => /MARK[A-Z]+/u.exec(String(row.text ?? row.statement ?? JSON.stringify(row.unit)))?.[0];

// @lesson -- red with a tool's rows read with the client's writing left off (services/core/src/search/tools.ts, writingOf and recordWriting),
// with another reader's instant or its place in the day lost, with an end user's agent refused (http/ingestWrite.ts, writingOf) or read with
// no app, with a list's count and order or a page read taken past the rule (repositories/storeReads.ts), and with a publication read where
// it reaches not (packages/kernel-authorization/src/memoryRead.ts, readsPublishedIn): a tool's row said too little or too much of who
// wrote it, or reached a reader the rule refuses.
test('@lesson each credential\'s page says the same writing through every tool as through the search -- the entity\'s passages, the records, the nearest records, a page read --: its writer the instant; a reader its publication reaches -- a member, a key in its read cone, never a request in an end user\'s name -- the day, its place among the versions of that day it reads and who wrote it; any other reader no row at all', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, READER);
    const member = await world.signIn();
    const reader = await world.signIn(READER);
    const appId = await world.newApp();
    const key = await world.issueKey({ appId, operations: ['ingest', 'search'] });
    const endUser = await world.endUser(appId);
    // The pages in their order, each by its writer -- the key alone, her through it, a member -- with what it declares and who its rows say
    // wrote it: speaker, source, app. Hers are hers alone: no publication names an end user's namespace.
    const pages: ReadonlyArray<readonly [string, Asker, string, Readonly<Record<string, unknown>>, readonly unknown[]]> = [
        ['key', key, 'MARKKEY', { publishToSpace: true }, ['agent', 'document', appId]],
        ['her', key, 'MARKEU', { endUser }, ['person', 'document', null]],
        ['her', key, 'MARKEUAGENT', { endUser, speaker: 'agent', source: 'said' }, ['agent', 'said', appId]],
        ['member', member, 'MARKSES', { publishToSpace: true }, ['person', 'document', null]],
        ['member', member, 'MARKSESAGENT', { publishToSpace: true, speaker: 'agent', source: 'said' }, ['agent', 'said', null]],
    ];
    for (const [, by, marker, over] of pages) assert.equal((await world.ingest(by, `${PERSON} opened the Tamsby lock ${marker} at dawn.`, over)).status, 202);
    // Each page's version gives one record of its own, a unit of its own: its statement and its meeting's name naming its page's marker.
    const transport = providerDouble((sent: Attempt) => {
        if (!sent.caller.startsWith(RECORDS_CALLER)) return stageAnswer(sent.caller);
        const marker = /MARK[A-Z]+/u.exec(sent.prompt)?.[0] ?? 'MARKNONE';
        return { text: JSON.stringify({ records: [{ ...STAGE_RECORD, statement: `A meeting ${marker} took place.`, fields: { ...STAGE_RECORD.fields, name: `the meeting ${marker}` } }], passages: [] }) };
    });
    const worker = await world.worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.ended(3 * pages.length);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const person = `[PERSON_${world.identityOfName('PERSON', PERSON)}]`;
    // Each page's document and the day of its receipt, as the core holds them.
    const held = await world.h.scratch.sql<Array<{ text: string; document_id: string; version_at: Date }>>`
        SELECT p.text, p.document_id, d.version_at FROM core.passages p JOIN core.documents d USING (project_id, document_id)`;
    const heldOf = (marker: string) => {
        const row = held.find((r) => markerOf(r) === marker);
        assert.ok(row !== undefined, marker);
        return { document: row.document_id, day: row.version_at.toISOString().slice(0, 10) };
    };
    /** What a reader reads through every tool: the pages each list holds and its count; by page, what each tool's row of it says, or null. */
    const readBy = async (asker: Asker, endUserOf?: string) => {
        const entity = await tool(world, asker, 'entity', { tag: person, list: 'passages' }, endUserOf);
        // The meetings of their day: a read a key's field bounds counts its units, which a read of the type whole leaves uncounted.
        const records = await tool(world, asker, 'records', { type: 'event', where: { field: { date: STAGE_RECORD.fields.date } } }, endUserOf);
        const nearest = await tool(world, asker, 'record_search', { query: 'A meeting took place' }, endUserOf);
        const lists = [entity.passages, statedIn(records.rows), nearest.records] as Array<Array<Readonly<Record<string, unknown>>>>;
        const rows = new Map<string, unknown>();
        for (const [, , marker] of pages) {
            const [ofEntity, ofRecords, ofNearest] = lists.map((list) => toolWho(list.find((row) => markerOf(row) === marker)));
            // Its document asked by its id, whether this reader may read it or not.
            const page = await tool(world, asker, 'read', { doc: heldOf(marker).document, page: 1 }, endUserOf);
            rows.set(marker, { entity: ofEntity, records: ofRecords, nearest: ofNearest, read: 'error' in page ? null : toolWho(page) });
        }
        return { listed: lists.map((list) => list.map(markerOf).sort()), counted: [entity.total, records.total], rows };
    };
    /** A page through every tool, at its place among the versions of its day the reader reads; a page read holds one version, the first. */
    const every = (receipt: unknown, place: number, who: readonly unknown[]) => {
        const row = [receipt, place, ...who];
        return { entity: row, records: row, nearest: row, read: [receipt, 1, ...who] };
    };
    // Who reads, and whether a publication reaches it: a member, as every member does; a key of another app, its read cone the Space; never
    // the key alone, given no read cone, nor a request in her name, which reads hers alone.
    const across = await world.issueKey({ appId: await world.newApp(), readSpaceIds: [SPACE], operations: ['search'] });
    const readers: ReadonlyArray<readonly [string, Asker, string | undefined, boolean]> = [
        ['key', key, undefined, false], ['her', key, endUser, false], ['member', member, undefined, true], ['reader', reader, undefined, true],
        ['across', across, undefined, true],
    ];
    for (const [name, asker, endUserOf, readsPublished] of readers) {
        const read = await readBy(asker, endUserOf);
        // What it reads, in their order of receipt: its own pages, and the published where a publication reaches it; never a private row,
        // in a list or in its count.
        const reads = pages.filter(([by, , , over]) => by === name || (readsPublished && over.publishToSpace === true)).map(([, , marker]) => marker);
        const sorted = [...reads].sort();
        assert.deepEqual([read.listed, read.counted], [[sorted, sorted, sorted], [reads.length, reads.length]], `${name}: what it may read, and no more`);
        for (const [by, , marker, , [speaker, source, app]] of pages) {
            const { day } = heldOf(marker);
            const place = reads.slice(0, reads.indexOf(marker) + 1).filter((other) => heldOf(other).day === day).length;
            const expected = !reads.includes(marker) ? { entity: null, records: null, nearest: null, read: null }
                : by === name ? every('instant', place, [speaker, source, true, app, null]) : every(day, place, [speaker, source, false, app, null]);
            assert.deepEqual(read.rows.get(marker), expected, `${marker}, read by ${name}`);
        }
    }
});
