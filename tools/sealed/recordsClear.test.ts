// The records of a type, the lines of the tables and a unit's history read in clear on the sealed path (toolRecords, toolUnitHistory,
// services/core/src/http/toolRoute.ts), on the real servers and tables: each reply masked as stored and, beside it, each of its tags once with
// its value, a record's name by its own write and an amount by the write its tag names, a line's by its passage's, by what one statement after the tool still reads; the
// other tools masked all the same. What a page's lessons hold of the levels, the credential and the reply key (pageClear.test.ts) is the one
// code's. Every name and number here is invented. Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { rendered as besideTags } from '../../packages/client/src/rendering.ts';
import { RENDERING_HEADER, toolOperationId, toolTagsIn, type OpenedToolName, type ReplyRenderAnswer } from '../../packages/masker-wire/src/index.ts';
import { RENDERED_PROFILE } from '../../packages/seal/src/formats.ts';
import { ORIGIN, rows } from '../../services/core/src/http/testing/harness.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { providerDouble, type Attempt } from '../../packages/model-client/src/testing/transport.ts';
import { betweenItsReads } from './testing/clearReads.ts';
import { PROJECT, SPACE, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';
import { BERTH_FEE_TYPE, FEE_WRITTEN, berthFeePage, berthModels, berthStages } from './testing/worker.ts';

const WAITS = { timeout: 120_000 };
const PERSON = 'Zorabel Nuvvik';
/** A page that lets a mooring to a person, paid by a card: its record copies both tags, each found by a row the reply names alone. */
const LET = `The mooring nine is let to ${PERSON} by the card 4111 1111 1111 1111.`;
const TABLE = `| Payer | Paid |\n| --- | --- |\n| ${PERSON} | USD 77.20 |\n| the harbour office | USD 31.40 |`;

type Asker = { readonly bearer: string; readonly key: KeyHeld };
type TagValue = { readonly tag: string; readonly value?: string; readonly reason?: string };
type Reply = { readonly data: Record<string, unknown> & { readonly values?: readonly TagValue[] }; readonly presentation: { readonly effective: string; readonly degradedReason?: string } };

/** A tool called sealed for the masker and posted on its route: its reply opened and its values put beside it by the client's own package. */
async function called(world: SealedWorld, asker: Asker, tool: OpenedToolName, call: Record<string, unknown>, consent: 'masked' | 'clear') {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(asker.bearer, { spaces: [SPACE], ...call }, { operation: tool as never, idempotencyKey: undefined, replyKey: replyKey.publicJwk, consent: { mode: consent } });
    const target = toolTarget(tool);
    const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target });
    const answer = await world.post({ bearer: asker.bearer, envelope, proof, target, idempotencyKey: null, headers: { [RENDERING_HEADER]: RENDERED_PROFILE } });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const body = answer.body as { readonly reply?: string; readonly rendered?: ReplyRenderAnswer };
    const opened = await openReply(JSON.stringify(body), { replyKey, operationId: toolOperationId(tool), proof, rendering: { signingKey: world.signingKey } });
    assert.ok(opened.ok, JSON.stringify(opened));
    const beside = besideTags(toolOperationId(tool), JSON.parse(new TextDecoder().decode(opened.plaintext)), opened.frame);
    assert.ok(beside.ok, JSON.stringify(beside));
    return { body, result: beside.result as Reply };
}

const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !text.includes('pg_catalog.pg_type')).length;
const releases = async (world: SealedWorld) => (await world.h.scratch.sql<Array<{ path: string; state: string }>>`
    SELECT target_collection || ' ' || pg_catalog.regexp_replace(target_doc_path, '^.*:', '') AS path, after_state AS state FROM core.audit_logs
    WHERE action = 'served_in_clear' ORDER BY occurred_at, id`).map((line) => line.path);

/** Berth one's fee by two writers, its member's an amount her page writes and an app's one its record writes in its own words, and a page of a table. */
async function feeWorld(t: TestContext) {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: PERSON, category: 'person' as const }] }) });
    const reader = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    const key = await world.issueKey({ operations: ['ingest'] });
    assert.equal((await world.ingest(reader, berthFeePage('USD 120.00', '2026-03-02'), { publishToSpace: true, speaker: 'person', source: 'said' })).status, 202);
    assert.equal((await world.ingest(key, berthFeePage(null, '2026-03-05'), { publishToSpace: true, source: 'said' })).status, 202);
    assert.equal((await world.ingest(reader, TABLE)).status, 202);
    await worker.settled();
    return { world, reader };
}

/** A call asked masked and in clear: the reply in clear the masked one with its values beside it, each of its tags once; what the clear cost more. */
async function bothWays(world: SealedWorld, reader: Asker, tool: OpenedToolName, call: Record<string, unknown>) {
    await called(world, reader, tool, call, 'masked');
    const counted = async (consent: 'masked' | 'clear') => {
        const [trips, renders] = [world.h.relay!.counts().roundTrips, world.calls.render];
        world.h.log.clear();
        const reply = await called(world, reader, tool, call, consent);
        return { reply, cost: [statements(world), world.h.relay!.counts().roundTrips - trips, world.calls.render - renders] as const };
    };
    const [masked, clear] = [await counted('masked'), await counted('clear')];
    const { values, ...shown } = clear.reply.result.data;
    assert.deepEqual(shown, masked.reply.result.data, `${tool}: masked as it is asked masked`);
    assert.equal(clear.reply.result.presentation.effective, 'app_encrypted.v1');
    assert.deepEqual((values ?? []).map((v) => v.tag).sort(), [...toolTagsIn(shown)].sort(), `${tool}: each tag once`);
    assert.deepEqual(clear.cost.map((n, at) => n - masked.cost[at]!), [1, 2, 1], `${tool}: a statement, two round trips and a call to the masker more`);
    assert.ok(!['120.00', '145.00', '77.20', PERSON].some((value) => JSON.stringify(clear.reply.body).includes(value)), `${tool}: the core relays what it cannot read`);
    return { shown, values: (values ?? []).map((v) => v.value ?? v.reason).sort() };
}

// @lesson -- red with either tool's mark gone (packages/masker-wire/src/tools.ts, renders). Its amounts are found by the write each tag names, so
// that the rows a tool tells are the next lessons': a name is found by them alone.
test('@lesson the records of a type, a unit\'s history and the lines of a table asked in clear: masked as stored, and each tag once beside its value, a fee its page writes and one its record writes in its own words among them; one statement more, its release naming the tool', WAITS, async (t) => {
    const { world, reader } = await feeWorld(t);
    const records = await bothWays(world, reader, 'records', { type: BERTH_FEE_TYPE });
    assert.deepEqual(records.values, ['USD 120.00', FEE_WRITTEN]);
    const [unit] = records.shown.rows as Array<{ front: Record<string, Array<{ said_by: Array<{ id: readonly [string, string] }> }>> }>;
    const history = await bothWays(world, reader, 'unit_history', { record: Object.values(unit!.front).flat()[0]!.said_by[0]!.id });
    assert.deepEqual([history.shown.total, history.values], [2, ['USD 120.00', FEE_WRITTEN]]);
    const lines = await bothWays(world, reader, 'records', { type: 'table_line' });
    assert.deepEqual([(lines.shown.rows as unknown[]).length >= 3, lines.values], [true, ['USD 31.40', 'USD 77.20', PERSON]]);
    assert.deepEqual(await releases(world), ['tools records', 'tools unit_history', 'tools records']);
});

// @lesson -- red with entity or record_search marked as rendered (packages/masker-wire/src/tools.ts, renders): no statement of theirs is read again.
test('@lesson an identity\'s places and the records nearest a question, asked in clear, stay masked, MODE_UNSUPPORTED, with no rendering and no release', WAITS, async (t) => {
    const { world, reader } = await feeWorld(t);
    for (const [tool, call] of [['entity', { tag: PERSON }], ['record_search', { query: 'the fee of berth one' }]] as const) {
        const reply = await called(world, reader, tool, call, 'clear');
        assert.deepEqual([reply.result.presentation.effective, reply.result.presentation.degradedReason, reply.body.rendered, reply.result.data.values], ['masked', 'MODE_UNSUPPORTED', undefined, undefined], tool);
        assert.ok(toolTagsIn(reply.result.data).length > 0, `${tool}: the control, a reply that holds a tag`);
    }
    assert.deepEqual([world.calls.render, await releases(world)], [0, []]);
});

/** The stages of LET: its type created, its record written with the page's own tags; any other page the berths'. */
function letStages(sent: Attempt) {
    const said = /The mooring nine is let to (\[PERSON_[0-9a-f]{16}\]) by the card (\[CARD_\*[0-9]{4}\])\./u.exec(sent.prompt);
    if (said === null) return berthStages(sent);
    const text = (name: string) => ({ name, type: 'string', description: `The mooring's ${name}.` });
    if (sent.purpose === 'schema') return { text: JSON.stringify({ use: [], create: [{ name: LET_TYPE, standard: null, description: 'To whom a mooring is let.', fields: ['mooring', 'tenant', 'card'].map(text),
        succession: 'state', subject: [['mooring']], unit_key: ['mooring'], reference: null, personal_values: [], period: null }] }) };
    if (sent.purpose !== 'extraction') return berthStages(sent);
    return { text: JSON.stringify({ passages: [], records: [{ type: LET_TYPE, fields: { mooring: 'mooring nine', tenant: said[1], card: said[2] }, participants: [], statement: said[0], evidence: '', passage: 1,
        event: { from: '2026-03-02', to: null, label: null }, attribution: [] }] }) };
}
const LET_TYPE = 'mooring_let';

/** LET ingested by another member, published to the Space, and read by the world's own. */
async function letWorld(t: TestContext) {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: PERSON, category: 'person' as const }] }) });
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const [reader, writer] = [await world.signIn(), await world.signIn('another')];
    const worker = await world.worker(t, { models: { ...berthModels(), transport: providerDouble(letStages) } });
    assert.equal((await world.ingest(writer, LET, { publishToSpace: true })).status, 202);
    await worker.settled();
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const [record] = await world.h.scratch.sql<Array<{ memory_id: string; fields: string }>>`
        SELECT memory_id, extracted_fields::pg_catalog.text AS fields FROM core.memories WHERE project_id = ${PROJECT} AND extracted_fields ? 'tenant'`;
    assert.match(String(record?.fields), /\[PERSON_.*\[CARD_|\[CARD_.*\[PERSON_/u, 'the fixture: a record that holds both tags');
    return { world, reader, record: [SPACE, record!.memory_id] as const };
}
const reasons = (reply: Reply) => [...new Set((reply.data.values ?? []).map((v) => v.reason ?? 'a value'))];

// @lesson -- red with the records a reply names not told (services/core/src/search/tools.ts, onShown) or left out of what is read again
// (services/core/src/http/toolRoute.ts, restsOn): a name is found by no namespace of its tag, as an amount is, but by the writes of those rows.
test('@lesson a record\'s name and card, copied from its page, in clear in the type\'s records and in the unit\'s history', WAITS, async (t) => {
    const { world, reader, record } = await letWorld(t);
    assert.deepEqual((await bothWays(world, reader, 'records', { type: LET_TYPE })).values, ['**** 1111', PERSON]);
    assert.deepEqual((await bothWays(world, reader, 'unit_history', { record })).values, ['**** 1111', PERSON]);
});

// @lesson -- red with a record's values rendered by what the tool read, not by what the second statement still reads (toolRoute.ts).
test('@lesson a record its writer takes out of the Space between the tool\'s statements and the one its rendering reads keeps its tags, each not held, no value of it in the reply; the control, its values', WAITS, async (t) => {
    const { world, reader, record } = await letWorld(t);
    for (const [tool, call] of [['records', { type: LET_TYPE }], ['unit_history', { record }]] as const) {
        const asked = () => called(world, reader, tool, call, 'clear');
        assert.deepEqual(reasons((await asked()).result), ['a value'], `${tool}: the control`);
        const taken = await world.h.scratch.sql<Array<{ p: unknown }>>`SELECT space_publication::pg_catalog.text AS p FROM core.memories WHERE memory_id = ${record[1]}`;
        const between = await betweenItsReads(t, world, asked, () => unpublished(world));
        assert.deepEqual(reasons(between.result), ['not_held'], tool);
        assert.ok(![PERSON, '**** 1111'].some((value) => JSON.stringify(between.result).includes(value)), tool);
        await world.h.scratch.sql`UPDATE core.memories SET space_publication = ${taken[0]!.p as string}::pg_catalog.text::pg_catalog.jsonb WHERE project_id = ${PROJECT}`;
        await world.h.scratch.sql`UPDATE core.documents SET space_publication = ${taken[0]!.p as string}::pg_catalog.text::pg_catalog.jsonb WHERE project_id = ${PROJECT}`;
    }
});
/** Every row of the project out of its Space, its writer's alone. */
const unpublished = (world: SealedWorld) => world.h.scratch.sql.begin(async (tx) => {
    await tx`UPDATE core.memories SET space_publication = NULL WHERE project_id = ${PROJECT}`;
    await tx`UPDATE core.documents SET space_publication = NULL WHERE project_id = ${PROJECT}`;
});

// @lesson -- red with a tool's second read told no name that its reply writes, or those of its rows alone (services/core/src/http/toolRoute.ts, `written`),
// or with the masker reading a tool's rendering without them (packages/masker-wire/src/edge.ts, isToolRendering): the tag that one type lets out says whom
// the other type's keeps.
test('@lesson a name that its rows tag as one type and its project holds as another is read in clear in the type\'s records, the unit\'s history, a page and a table\'s first line beside no row only where both types are let out, and while no context has typed it only where every kind of name is; else it stays a tag, not_output', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: PERSON, category: 'person' as const }] }) });
    const reader = await world.signIn();
    const worker = await world.worker(t, { models: { ...berthModels(), transport: providerDouble(letStages) } });
    for (const page of [LET, `| Paid by ${PERSON} | Due |\n| --- | --- |\n| the harbour office | none |`]) assert.equal((await world.ingest(reader, page)).status, 202);
    await worker.settled();
    const { sql } = world.h.scratch;
    const [record] = await sql<Array<{ id: string; doc: string }>>`SELECT memory_id AS id, document_id AS doc FROM core.memories WHERE project_id = ${PROJECT} AND extracted_fields ? 'tenant'`;
    const calls: ReadonlyArray<readonly [OpenedToolName, Record<string, unknown>]> = [['records', { type: LET_TYPE }], ['unit_history', { record: [SPACE, record!.id] }],
        ['read', { doc: record!.doc, page: 1 }], ['records', { type: 'table_line', where: { cell: { Berth: 'none' } } }]];
    const id = world.identityOfName('PERSON', PERSON);
    const read = async () => {
        const replies = [];
        for (const [tool, call] of calls) replies.push(((await called(world, reader, tool, call, 'clear')).result.data.values ?? []).filter((v) => v.tag === `[PERSON_${id}]`).map((v) => v.value ?? v.reason));
        return replies;
    };
    const names = ['PERSON', 'ORGANIZATION', 'LOCATION'];
    // As a context types it after its rows were written, or none has yet (services/core/src/repositories/registryWrite.ts, promotion).
    for (const [type, inPart, keptBy] of [['ORGANIZATION', false, ['PERSON', 'ORGANIZATION']], ['PERSON', true, names]] as const) {
        await sql`UPDATE core.entity_identity SET entity_type = ${type}, type_version = 2, parts_only = ${inPart} WHERE project_id = ${PROJECT} AND entity_id = ${id}`;
        for (const kept of [null, ...names]) {
            await sql`DELETE FROM core.exit_switches WHERE project_id = ${PROJECT}`;
            if (kept !== null) await sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, ${kept}, 'forbidden')`;
            const shown = kept !== null && (keptBy as readonly string[]).includes(kept) ? 'not_output' : PERSON;
            assert.deepEqual(await read(), calls.map(() => [shown]), `${inPart ? 'of no context yet' : `held as ${type}`}, ${kept ?? 'nothing'} kept`);
        }
    }
});

// @lesson -- red with the first line of a table that names no column asked left out of the rows shown, or its document's version not told
// (services/core/src/search/tools.ts, tableLines). It holds a name and no amount, whose tag would name the write that holds the name.
test('@lesson the first line of a table that names no column asked, shown beside no line of it, in clear by its passage\'s write', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: PERSON, category: 'person' as const }] }) });
    const reader = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    assert.equal((await world.ingest(reader, `| Paid by ${PERSON} | Due |\n| --- | --- |\n| the harbour office | none |`)).status, 202);
    await worker.settled();
    const lines = await bothWays(world, reader, 'records', { type: 'table_line', where: { cell: { Berth: 'none' } } });
    assert.deepEqual([lines.shown.rows, (lines.shown.their_first_lines as unknown[] | undefined)?.length, lines.values], [[], 1, [PERSON]]);
});
