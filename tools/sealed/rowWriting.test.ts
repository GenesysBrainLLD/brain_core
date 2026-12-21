// What a row says of its writing, end to end on the real core, masker and tables of the sealed path: the day of its version's receipt
// on every row, the instant on its reader's own alone, its place among that day's rows of the read -- on every page of a read alike --,
// its version, its writer's mark and an agent's app. Read back by the search and by the
// opened tools, by its writer and by another reader; a key's own app's row read as published in a Space of its read cone alone is not
// its own. And what the model reads of them: the shared rule and each row's label. Every name and number is invented. Needs a server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { toolOperationId, type OpenedToolName } from '../../packages/masker-wire/src/index.ts';
import { WRITTEN_RULES } from '../../services/core/src/answer/prompts.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { searchWorld } from '../../services/core/src/repositories/testing/searchWorld.ts';
import { PASSAGES_PAGE } from '../../services/core/src/search/tools.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';
import { answerWritten, callWritten } from '../../packages/masker-wire/src/testing/steps.ts';

const WAITS = { timeout: 240_000 };
const PERSON = 'Ottilie Brammark';
const ner = () => nerDouble({ names: [{ surface: PERSON, category: 'person' }] });
/** A Space of the project a key writes in, where nothing is ingested: a write cone apart from the Space it reads. */
const ELSEWHERE = spaceIdOf('elsewhere');
const READER = 'reader';
/** Two members, by ids no prompt's own words hold. */
const [ELLERY, QUORRELL] = ['TEST-member-ellery', 'TEST-member-quorrell'];
const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u;

type Asker = { readonly bearer: string; readonly key: KeyHeld; readonly endUser?: string };
type Row = Readonly<Record<string, unknown>> & { readonly text: string };

/** The pages ingested in their order, each by its writer, published or not, and every stage of each committed. */
async function written(t: TestContext, world: SealedWorld, pages: ReadonlyArray<readonly [Asker, string, boolean]>) {
    for (const [by, page, publish] of pages) {
        const answer = await world.ingest(by, page, { publishToSpace: publish, ...(by.endUser === undefined ? {} : { endUser: by.endUser }) });
        assert.equal(answer.status, 202, JSON.stringify(answer.body));
    }
    const worker = await world.worker(t);
    await worker.ended(3 * pages.length);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
}

/** The rows a reader's search finds, masked, by the marker word each page holds once, with the reply as it came and as it opened. */
async function searched(world: SealedWorld, asker: Asker, question: string) {
    const { body, result } = await world.searched(asker, { question, spaces: [SPACE] }, 'masked');
    const rows = (result as { readonly data: readonly Row[] }).data;
    return { body, opened: result, rows, by: (marker: string) => rows.find((row) => row.text.includes(marker))! };
}

/** Every number and every text of an opened reply, of its rows and of every container of them alike: where a ticket or an instant would be. */
function leavesOf(value: unknown): Array<number | string> {
    if (typeof value === 'number' || typeof value === 'string') return [value];
    if (value === null || typeof value !== 'object') return [];
    return Object.values(value).flatMap(leavesOf);
}

/** The tickets an opened reply holds, as a number or inside a text, wherever they stand: a reply holds none. */
const ticketsIn = (opened: unknown, tickets: readonly number[]) =>
    leavesOf(opened).filter((leaf) => tickets.some((ticket) => leaf === ticket || (typeof leaf === 'string' && leaf.includes(String(ticket)))));

/** A tool's call sealed with a new reply key, posted with its proof, 200 asserted: its data and the reply as it came. */
async function tool(world: SealedWorld, asker: Asker, name: OpenedToolName, payload: Readonly<Record<string, unknown>>) {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(asker.bearer, { spaces: [SPACE], ...payload }, { operation: name, idempotencyKey: undefined, replyKey: replyKey.publicJwk });
    const target = toolTarget(name);
    const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target });
    const answer = await world.post({ bearer: asker.bearer, envelope, proof, target, idempotencyKey: null });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const reply = await openReply(JSON.stringify(answer.body), { replyKey, operationId: toolOperationId(name), proof });
    assert.ok(reply.ok, JSON.stringify(reply));
    return { body: JSON.stringify(answer.body), data: (JSON.parse(new TextDecoder().decode(reply.plaintext)) as { readonly data: Record<string, unknown> }).data };
}

/** The receipts the core holds of the documents, by the marker each holds: the instant and the ticket, read where the core keeps them. */
async function receipts(world: SealedWorld) {
    const rows = await world.h.scratch.sql<Array<{ text: string; version_at: Date; instant: string; version_ticket: string }>>`
        SELECT p.text, d.version_at, pg_catalog.to_char(d.version_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS instant, d.version_ticket
        FROM core.passages p JOIN core.documents d USING (project_id, document_id)`;
    return (marker: string) => rows.find((row) => row.text.includes(marker))!;
}

// @lesson -- red with the instant shown on every row (search/written.ts, writtenOf), with the order of a day's rows taken from the page and
// not the read's set (storeReads.ts, dayOrderOver and dayOrderOfSet), with the receipt not copied at the first stage (documentStages.ts,
// transitionToFirst), and with a ticket in any member of an opened reply: another writer's instant or a ticket leaves the core.
test('@lesson a row says its version\'s receipt: to its writer the instant, to another member its day; its place among that day\'s rows of the read, the same on every page of it; its version; the instant and the ticket of another\'s row in no reply', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, READER);
    const writer = await world.signIn();
    const reader = await world.signIn(READER);
    // One more passage naming her than a page of an identity's passages holds, each its own document, all received on one day.
    const pages = Array.from({ length: PASSAGES_PAGE + 1 }, (_, i) => [writer, `${PERSON} inspected the Varrow slipway MARK${String(i).padStart(2, '0')} on her round.`, true] as const);
    // Tickets no count, place, version or page of a reply could be, so that one found anywhere in an opened reply is a ticket.
    await world.h.scratch.sql`SELECT pg_catalog.setval('core.receipt_tickets', 987654000)`;
    await written(t, world, pages);
    const held = await receipts(world);
    const markers = pages.map((_, i) => `MARK${String(i).padStart(2, '0')}`);
    // The core's own receipt: the arrival and the ticket of each document's page, in the order they were sent.
    const tickets = markers.map((marker) => Number(held(marker).version_ticket));
    assert.deepEqual(tickets, [...tickets].sort((a, b) => a - b), 'received in their order');
    const own = await searched(world, writer, `${PERSON} inspected the Varrow slipway`);
    const other = await searched(world, reader, `${PERSON} inspected the Varrow slipway`);
    assert.ok(own.rows.length >= 2 && other.rows.length === own.rows.length, JSON.stringify(own.rows));
    for (const row of own.rows) {
        const marker = /MARK\d\d/u.exec(row.text)![0];
        assert.deepEqual([row.mine, row.writtenAt, row.version], [true, held(marker).instant, 1], `${marker}: its writer reads the instant, to the microsecond`);
        assert.match(String(row.writtenAt), INSTANT);
    }
    for (const row of other.rows) {
        const marker = /MARK\d\d/u.exec(row.text)![0];
        assert.deepEqual([row.mine, row.writtenAt, row.version], [false, held(marker).version_at.toISOString().slice(0, 10), 1], `${marker}: another member reads the day`);
        assert.match(String(row.writtenAt), DAY);
    }
    // A day's rows in their receipt's order, as each reply ranks the rows it holds.
    const ranked = (rows: readonly Row[]) => [...rows].sort((a, b) => Number(a.order) - Number(b.order)).map((row) => /MARK\d\d/u.exec(row.text)![0]);
    assert.deepEqual(ranked(other.rows), [...ranked(other.rows)].sort(), 'the search\'s rows of one day by their receipt');
    assert.deepEqual(other.rows.map((row) => row.order), own.rows.map((row) => row.order), 'one order whoever reads');
    const seconds = markers.map((marker) => held(marker).version_at.toISOString().slice(0, 19));
    assert.deepEqual(leavesOf(other.opened).filter((leaf) => typeof leaf === 'string' && seconds.some((at) => leaf.includes(at))), [], 'no instant of another\'s row');
    assert.deepEqual([ticketsIn(own.opened, tickets), ticketsIn(other.opened, tickets)], [[], []], 'no ticket in the search\'s opened replies, its writer\'s or another\'s');
    // The entity's passages, a page and the next: every passage's place in its day the set's, so that the next page continues the first.
    const first = await tool(world, reader, 'entity', { tag: PERSON, list: 'passages' });
    const second = await tool(world, reader, 'entity', { tag: PERSON, list: 'passages', cursor: first.data.next_cursor });
    const passages = [...first.data.passages as Row[], ...second.data.passages as Row[]];
    assert.deepEqual([(first.data.passages as Row[]).length, (second.data.passages as Row[]).length], [PASSAGES_PAGE, 1]);
    const places = passages.map((row) => [/MARK\d\d/u.exec(row.text)![0], row.order] as const).sort(([a], [b]) => (a < b ? -1 : 1));
    assert.deepEqual(places.map(([, order]) => order), markers.map((_, i) => i + 1), 'each document\'s place among the day\'s, by its receipt, across the two pages');
    assert.ok(passages.every((row) => row.mine === false && DAY.test(String(row.written_at)) && row.version === 1), JSON.stringify(passages[0]));
    assert.deepEqual([ticketsIn(first.data, tickets), ticketsIn(second.data, tickets)], [[], []], 'no ticket in a tool\'s opened reply, its rows or their containers');
    // The check itself, on a reply with one number more, a row's member and a container's: each found.
    const forgedRow = { ...first.data, passages: [{ ...(first.data.passages as Row[])[0]!, at: tickets[0] }, ...(first.data.passages as Row[]).slice(1)] };
    assert.deepEqual([ticketsIn(forgedRow, tickets), ticketsIn({ ...second.data, place: tickets[1] }, tickets)], [[tickets[0]], [tickets[1]]], 'a ticket added is found');
    // The writer's own: the instant, the same places.
    const mine = await tool(world, writer, 'entity', { tag: PERSON, list: 'passages' });
    assert.ok((mine.data.passages as Row[]).every((row) => row.mine === true && INSTANT.test(String(row.written_at))), JSON.stringify(mine.data.passages));
    assert.deepEqual(ticketsIn(mine.data, tickets), [], 'no ticket to its writer either');
    // The read tool: the document's writing, once, of the version its passages were read at.
    const document = String(other.rows[0]!.documentId);
    const page = await tool(world, reader, 'read', { doc: document, page: 1 });
    assert.deepEqual([page.data.mine, DAY.test(String(page.data.written_at)), page.data.order, page.data.version, page.data.source, page.data.speaker],
        [false, true, 1, 1, 'document', 'person']);
    assert.deepEqual(ticketsIn(page.data, tickets), [], 'no ticket in the read tool\'s opened reply');
});

// @lesson -- red with `mine` read off the row's namespace alone, ignoring the Space (readRule.ts, ownRows in place of the kernel's mark): a key's
// own app's row read in a Space of its read cone alone carries the instant of a row it reads as published.
test('@lesson a key\'s own app\'s row read as published in a Space of its read cone alone is not its own: its day, no instant; its app named, the agent proved; the key that wrote it reads its instant', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await world.h.scratch.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${ELSEWHERE}, 'Elsewhere')`;
    const appId = await world.newApp();
    const writer = await world.issueKey({ appId, spaceIds: [SPACE], operations: ['ingest', 'search'] });
    const across = await world.issueKey({ appId, spaceIds: [ELSEWHERE], readSpaceIds: [SPACE], operations: ['search'] });
    await written(t, world, [[writer, `${PERSON} sealed the Varrow slipway MARKAPP for the winter.`, true]]);
    const [instant] = await world.h.scratch.sql<Array<{ version_at: Date; text: string }>>`
        SELECT version_at, pg_catalog.to_char(version_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS text FROM core.documents`;
    const theirs = (await searched(world, writer, `${PERSON} sealed the Varrow slipway`)).by('MARKAPP');
    assert.deepEqual([theirs.mine, theirs.writtenAt, theirs.app, theirs.speaker], [true, instant!.text, appId, 'agent']);
    const { rows, opened } = await searched(world, across, `${PERSON} sealed the Varrow slipway`);
    const read = rows.find((row) => row.text.includes('MARKAPP'))!;
    assert.deepEqual([read.mine, read.writtenAt, read.order, read.app, read.speaker, read.host], [false, instant!.version_at.toISOString().slice(0, 10), 1, appId, 'agent', null]);
    const second = instant!.version_at.toISOString().slice(0, 19);
    assert.deepEqual(leavesOf(opened).filter((leaf) => typeof leaf === 'string' && leaf.includes(second)), [], 'its instant in no part of the opened reply');
});

// @lesson -- red with the rule left out of the agent's prompt (prompts.ts, WRITTEN_RULES), with a row's label taken off another member than
// its writer's class (search/written.ts, writerLabel), and with the tools' rows shown to the model in the client's form (tools.ts,
// writingOf): a row's words read as an instruction, or a subject's id, an app's name or whole id, or an instant in what the model reads.
test('@lesson the model reads the shared rule and each row\'s writer, day and place, in the first search\'s rows and in its tools\' replies: yours, your agent, person, an agent by six hex digits of its app; no subject\'s id, app\'s name, app\'s whole id or instant in any prompt', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, QUORRELL);
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, ELLERY);
    const member = await world.signIn(ELLERY);
    const reader = await world.signIn(QUORRELL);
    const appId = await world.newApp();
    await world.h.scratch.sql`UPDATE core.apps SET name = 'Varrowmere Ledger Bot' WHERE app_id = ${appId}`;
    const key = await world.issueKey({ appId, spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['ingest', 'search'] });
    const pages: ReadonlyArray<readonly [Asker, string, Readonly<Record<string, unknown>>]> = [
        [member, `${PERSON} tarred the Varrow slipway MARKMINE in spring.`, { publishToSpace: true }],
        [member, `${PERSON} tarred the Varrow slipway MARKAGENT in spring.`, { publishToSpace: true, speaker: 'agent', source: 'said' }],
        [key, `${PERSON} tarred the Varrow slipway MARKAPP in spring.`, { publishToSpace: true }],
        [reader, `${PERSON} tarred the Varrow slipway MARKOTHER in spring.`, { publishToSpace: true }],
    ];
    for (const [by, page, over] of pages) assert.equal((await world.ingest(by, page, over)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3 * pages.length);
    const person = `[PERSON_${world.identityOfName('PERSON', PERSON)}]`;
    let step = 0;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? undefined
        : { text: JSON.stringify(step++ === 0 ? callWritten('entity', { tag: person, list: 'passages' }) : answerWritten('not stated', [], 'unknown')) });
    const { result } = await world.searched(member, { question: `${PERSON} tarred the Varrow slipway`, spaces: [SPACE], want: 'reason' }, 'masked');
    assert.equal((result as { readonly answer?: { readonly want: string } }).answer?.want, 'reason');
    const prompts = world.model.attempts.map((attempt) => attempt.prompt);
    assert.ok(prompts.length >= 2 && prompts.every((prompt) => prompt.includes(WRITTEN_RULES)), 'the rule, at every step');
    const [day] = (await world.h.scratch.sql<Array<{ day: string }>>`SELECT pg_catalog.to_char(min(version_at), 'YYYY-MM-DD') AS day FROM core.documents`).map((row) => row.day);
    const labelled = (prompt: string, marker: string) => {
        const documentId = /(doc_[a-f0-9]{32})/u.exec(prompt.slice(0, prompt.indexOf(marker)).split('\n').reverse().find((line) => /doc_[a-f0-9]{32}/u.test(line)) ?? '')?.[1];
        return documentId === undefined ? null : new RegExp(`Document ${documentId}, written ${day} #\\d+ by ([^,\\n]+)`, 'u').exec(prompt)?.[1] ?? null;
    };
    const first = prompts[0]!;
    assert.deepEqual(['MARKMINE', 'MARKAGENT', 'MARKAPP', 'MARKOTHER'].map((marker) => labelled(first, marker)),
        ['yours', 'your agent', `agent ${appId.slice(-6)}`, 'person'], 'the first search\'s rows, each document\'s writer');
    const replied = prompts[1]!.slice(prompts[1]!.indexOf('The steps so far:'));
    for (const [marker, label] of [['MARKMINE', 'yours'], ['MARKAGENT', 'your agent'], ['MARKAPP', `agent ${appId.slice(-6)}`], ['MARKOTHER', 'person']] as const) {
        assert.match(replied, new RegExp(`MARK${marker.slice(4)}[^}]*"written":"${day} #\\d+ by ${label}"`, 'u'), `the tool's reply: ${marker}`);
    }
    for (const prompt of prompts) {
        for (const word of [SUBJECT, ELLERY, QUORRELL, 'Varrowmere', appId]) assert.ok(!prompt.includes(word), `no ${word} in a prompt`);
        assert.doesNotMatch(prompt, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u, 'no instant');
    }
});

// @lesson -- red with the day's order ranked by the receipt's instant alone (storeReads.ts, dayOrderOver): two versions received at one
// instant share a place, and their order hangs on the plan.
test('@lesson two versions received at one instant take their places by their receipts\' tickets, the same to every reader and in every reply', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, READER);
    const writer = await world.signIn();
    const reader = await world.signIn(READER);
    await written(t, world, ['MARKTIEA', 'MARKTIEB', 'MARKTIEC'].map((marker) => [writer, `${PERSON} painted the Varrow slipway ${marker} in autumn.`, true] as const));
    await world.h.scratch.sql`UPDATE core.documents SET version_at = (SELECT pg_catalog.min(version_at) FROM core.documents)`;
    const tickets = await world.h.scratch.sql<Array<{ text: string; ticket: string }>>`
        SELECT p.text, d.version_ticket::pg_catalog.text AS ticket FROM core.passages p JOIN core.documents d USING (project_id, document_id)`;
    const byTicket = [...tickets].sort((a, b) => Number(a.ticket) - Number(b.ticket)).map((row) => /MARKTIE[A-C]/u.exec(row.text)![0]);
    for (const asker of [writer, reader]) {
        const { rows } = await searched(world, asker, `${PERSON} painted the Varrow slipway`);
        const placed = [...rows].sort((a, b) => Number(a.order) - Number(b.order)).map((row) => [/MARKTIE[A-C]/u.exec(row.text)![0], row.order]);
        assert.deepEqual(placed, byTicket.map((marker, i) => [marker, i + 1]), 'one instant, three places, by their tickets');
    }
    const passages = (await tool(world, reader, 'entity', { tag: PERSON, list: 'passages' })).data.passages as Row[];
    assert.deepEqual([...passages].sort((a, b) => Number(a.order) - Number(b.order)).map((row) => /MARKTIE[A-C]/u.exec(row.text)![0]), byTicket, 'the entity\'s passages alike');
});

// @lesson -- red with the receipt copied through the claim's JavaScript Date, or moved by a millisecond (documentStages.ts,
// transitionToFirst): a version's instant is not its page's arrival, and three versions received in one millisecond take their tickets' places.
test('@lesson the first stage copies its version\'s receipt as the server holds it: the completing page\'s arrival to the microsecond and its ticket, column for column; three versions received in one millisecond, their tickets against their instants, take their places by their instants', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const writer = await world.signIn();
    for (const marker of ['MARKMSA', 'MARKMSB', 'MARKMSC']) {
        assert.equal((await world.ingest(writer, `${PERSON} measured the Varrow slipway ${marker} in spring.`, { publishToSpace: true })).status, 202);
    }
    // Before any stage: within one millisecond, the instants of the three arrivals against their tickets, the page's job and its stage's alike.
    await world.h.scratch.sql`UPDATE core.ingest_jobs j SET enqueued_at = pg_catalog.date_trunc('second', pg_catalog.now())
        + pg_catalog.make_interval(secs => (SELECT 0.0009 - 0.0002 * (pg_catalog.count(*) - 1) FROM core.ingest_jobs o
            WHERE o.kind = 'page' AND o.receipt_ticket <= j.receipt_ticket))`;
    const worker = await world.worker(t);
    await worker.ended(9);
    const copied = await world.h.scratch.sql<Array<{ text: string; same: boolean; job: string; row: string; arrival: string }>>`
        SELECT p.text, (d.version_at, d.version_ticket) = (j.enqueued_at, j.receipt_ticket) AS same, pg_catalog.to_char(j.enqueued_at, 'SS.US') AS job,
            pg_catalog.to_char(d.version_at, 'SS.US') AS row, pg_catalog.to_char(j.enqueued_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS arrival
        FROM core.passages p JOIN core.documents d USING (project_id, document_id) JOIN core.ingest_jobs j ON j.document_id = d.document_id AND j.kind = 'page'`;
    assert.equal(copied.length, 3);
    assert.ok(copied.every((row) => row.same), `the page's arrival and ticket, copied: ${JSON.stringify(copied)}`);
    const byInstant = [...copied].sort((a, b) => (a.row < b.row ? -1 : 1)).map((row) => /MARKMS[A-C]/u.exec(row.text)![0]);
    assert.deepEqual(byInstant, ['MARKMSC', 'MARKMSB', 'MARKMSA'], 'the instants against the tickets');
    const { rows } = await searched(world, writer, `${PERSON} measured the Varrow slipway`);
    assert.deepEqual([...rows].sort((a, b) => Number(a.order) - Number(b.order)).map((row) => [/MARKMS[A-C]/u.exec(row.text)![0], row.order]),
        byInstant.map((marker, i) => [marker, i + 1]), 'three places in one millisecond, by their instants, never their tickets');
    const arrivalOf = (text: string) => copied.find((row) => row.text.includes(/MARKMS[A-C]/u.exec(text)![0]))!.arrival;
    assert.deepEqual(rows.map((row) => row.writtenAt), rows.map((row) => arrivalOf(row.text)), 'its writer reads each arrival to the microsecond, as the server holds it');
});
