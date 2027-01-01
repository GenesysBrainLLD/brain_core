// One name under its two tags, read at each door on the real core, masker, edge and worker: the tools through the SDK and through the local MCP
// server, and the edge's search, its rows and an answer whose agent reads with the same tools. A shop that a statement's line names by itself, a
// person for all its words say, and a contract calls a company: the line first, so that the rows write it by two tags of one id, or the contract first,
// by one. Either way each read is of one shop; and what the edge shows in clear, of a project that lets out both kinds of name, one, and none, is told of
// each tag, and an answer writes the shop by the tag that its reader may be shown. Every name is invented. Needs a server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { serveMcp } from '../../apps/cli/src/mcp/server.ts';
import { answerWritten, callWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { MCP_PROTOCOL_VERSION, type GenesysBrain } from '../../packages/sdk/src/index.ts';
import { bearerSecretHash } from '../../services/core/src/bearer/bearerSecret.ts';
import { insertEdgeChild } from '../../services/core/src/repositories/testing/edgeCredentials.ts';
import { TAG_TYPE, type Reading } from '../../services/masker/src/categories.ts';
import type { NerPort, NerSpan } from '../../services/masker/src/ner/port.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { EDGE_HOST, edgeBearer, sendTo } from '../edge/testing/world.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { personMakesWorkspace } from './testing/person.ts';
import { PERSON, clientsWorld } from './testing/world.ts';

const WAITS = { timeout: 240_000 };
const SHOP = 'ZORVANE';
/** A model that takes a shop beside CARD for the card's name, reads its words alone as a person's, and in a sentence as a company's. */
const ner: NerPort = { ...nerDouble(), detect: async (texts) => texts.map((text) => [...text.matchAll(/ZORVANE/gu)].map(({ index: at }): NerSpan => {
    const category: Reading = text === SHOP ? 'person' : text.startsWith('CARD ', at - 5) ? 'card' : 'organization';
    return { start: at, end: at + SHOP.length, type: TAG_TYPE[category], category, score: 0.9 };
})) };
/** A page of a year's rents: a table one column of which, and one stall, are named as a card's line names the shop. */
const rents = (year: number, taken: number) => [`The rents of ${year}.`, `Stall | Rent | CARD ${SHOP}`, `Quay 4 | 40 | ${taken}`, `CARD ${SHOP} | 55 | 9`].join('\n');
const CONTRACT = `${SHOP} sells quills and pays its rent.`;
const KINDS = ['PERSON', 'ORGANIZATION', 'LOCATION'] as const;
type Rows = { readonly rows: ReadonlyArray<Readonly<Record<string, unknown>>> };
type Unit = { readonly front: { readonly payer: ReadonlyArray<{ readonly value: string; readonly said_by: ReadonlyArray<{ readonly id: readonly [string, string] }> }> }; readonly since: { readonly payer: string } };

/** A Space whose pages and records name the shop, `first` what is written before the rest; its reader's SDK and edge bearer; and the shop's tags in its rows. */
async function shopped(t: TestContext, first: 'line' | 'contract') {
    const world = await clientsWorld(t, { edge: true, ner });
    const { projectId, spaceId } = await personMakesWorkspace(world);
    const [admin, sdk] = await Promise.all((['admin', 'data'] as const).map(async (use) => { const { bearer, key } = await world.h.signIn(PERSON, { use }); return world.sdk({ kind: 'session', bearer, clientKey: key, use }); })) as [GenesysBrain, GenesysBrain];
    const declared = await admin.declareType({ projectId, name: 'stall_let', description: 'A stall let.', unitKey: ['stall'], subject: [['stall']], succession: 'state', commonOrder: true,
        fields: [{ name: 'stall', type: 'string', description: 'The stall.', required: true }, { name: 'payer', type: 'string', description: 'Who pays.', required: true }, { name: 'since', type: 'date', description: 'The day it is let from.', required: true }], period: { from: 'since' } } as never) as { readonly typeId: string };
    const worker = await world.worker(t);
    const page = async (content: string) => { await sdk.ingestMemory({ projectId, spaceId, content }); await worker.settled(); };
    const record = async (since: string) => { await sdk.ingestMemory({ projectId, spaceId, type: { id: declared.typeId, version: 1 }, records: [{ stall: 'Quay 4', payer: `CARD ${SHOP}`, since }] } as never); await worker.settled(); };
    if (first === 'contract') await page(CONTRACT);
    await page(rents(2025, 7));
    await record('2026-09-01');
    if (first === 'line') await page(CONTRACT);
    await page(rents(2026, 8));
    await record('2026-10-01');
    const { sql } = world.h.scratch;
    const written = (await sql<Array<{ tag: string }>>`SELECT DISTINCT g AS tag FROM (SELECT unnest(tags) AS g FROM core.passages UNION ALL SELECT unnest(tags) FROM core.memories) AS t ORDER BY 1`).map((row) => row.tag);
    const [{ session_id: mother }] = await sql<Array<{ session_id: string }>>`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash((await world.h.signIn(PERSON)).bearer)}`;
    const child = edgeBearer(), now = world.h.clock.now();
    await insertEdgeChild(world.h.database.db, mother!, { tokenHash: bearerSecretHash(child), subject: PERSON, createdAt: new Date(now), expiresAt: new Date(now + 900_000) });
    const edge = world.edge!;
    /** The edge's search, in clear. */
    const searched = async (want: 'rows' | 'reason') => {
        const reply = await sendTo(edge.port, edge.ca, 'POST', `/v1/projects/${projectId}/search`, { host: `${EDGE_HOST}:${edge.port}`, 'content-type': 'application/json', authorization: `Bearer ${child}` },
            Buffer.from(JSON.stringify({ question: `Who is ${SHOP}, paid by card for the rents?`, spaces: [spaceId], want, consent: { mode: 'clear' } })));
        assert.equal(reply.status, 200, reply.text);
        type Values = ReadonlyArray<{ readonly tag: string; readonly value?: string; readonly reason?: string }>;
        return reply.body as { readonly data: ReadonlyArray<{ readonly text: string; readonly values?: Values }>; readonly answer?: { readonly values?: Values } };
    };
    /** A tool through the SDK, and through the local MCP server: one reply. */
    const tool = async (name: 'records' | 'entity' | 'unit_history' | 'private', args: Readonly<Record<string, unknown>>): Promise<unknown> => {
        const operation = `tool${name.split('_').map((word) => word[0]!.toUpperCase() + word.slice(1)).join('')}` as 'toolRecords';
        const { data } = await sdk[operation]({ projectId, spaces: [spaceId], ...args } as never) as unknown as { readonly data: unknown };
        const out: string[] = [];
        let answered!: () => void;
        const one = new Promise<void>((resolve) => { answered = resolve; });
        const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
        await serveMcp({
            version: 'TEST', err: () => {}, signal: t.signal, client: async () => sdk, out: (line) => { out.push(line); answered(); },
            lines: async function* () { yield JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: meta, name: `genesysbrain_${name}`, arguments: { projectId, spaces: [spaceId], ...args } } }); await one; },
        });
        const { result } = JSON.parse(out[0]!) as { readonly result: { readonly isError?: boolean; readonly structuredContent?: { readonly data: unknown } } };
        const steps = (reply: unknown) => JSON.parse(JSON.stringify(reply).replace(/\[RESULT_[0-9a-f]{16}_/gu, '[RESULT_')) as unknown;
        assert.deepEqual([result.isError, steps(result.structuredContent?.data)], [undefined, steps(data)], `${name}: the local MCP server's reply, the SDK's`);
        return data;
    };
    /** Which kinds of name the project keeps from everybody, the others let out. */
    const keeps = (kept: readonly string[]) => sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) SELECT ${projectId}, f, CASE WHEN f = ANY(${[...kept]}::text[]) THEN 'forbidden' ELSE 'on_request' END
        FROM pg_catalog.unnest(${[...KINDS]}::text[]) AS f ON CONFLICT (project_id, family) DO UPDATE SET clear_policy = EXCLUDED.clear_policy`;
    /** Another member's word on who pays for the stall, published to the Space. */
    const another = async (payer: string, since: string) => {
        await rows(world.h).member(projectId, spaceId, 'quill');
        const { bearer, key } = await world.h.signIn('quill', { use: 'data' });
        await world.sdk({ kind: 'session', bearer, clientKey: key, use: 'data' }).ingestMemory({ projectId, spaceId, type: { id: declared.typeId, version: 1 }, records: [{ stall: 'Quay 4', payer, since }], publishToSpace: true } as never);
        await worker.settled();
    };
    return { world, projectId, spaceId, sdk, written, searched, tool, keeps, another };
}

// @lesson -- red with a name's rows read by the one tag that a read is handed (services/core/src/repositories/storeReads.ts: isColumn, columnAt, readLinesAsRows, frontOfUnit;
// nameTags.ts): of the pages and the records written before the contract, a filter on the column finds none, the sum takes the shop's rent twice, and who pays for the
// stall is told as two. Red with who pays told by the latest record's tag alone (asShown), or an answer's tools not told what its reader may be shown
// (services/core/src/answer/serve.ts, http/edgeSearchRoutes.ts, `leaves`): who may be shown one kind of name reads a tag, where the record beside writes the shop by that kind.
for (const first of ['line', 'contract'] as const) {
    test(`@lesson one shop, the ${first === 'line' ? 'line of a card first and a contract after, by two tags' : 'contract first and the line after, by one'}: one at every door and to every reader`, WAITS, async (t) => {
        const { world, projectId, written, searched, tool, keeps } = await shopped(t, first);
        const id = written[0]!.slice(-17, -1), [asPerson, asFirm] = [`[PERSON_${id}]`, `[ORGANIZATION_${id}]`];
        assert.deepEqual(written, first === 'line' ? [asFirm, asPerson] : [asFirm], 'the control: the tags that its rows write');
        const taken = async (value: string) => (await tool('records', { type: 'table_line', where: { cell: { [`CARD ${SHOP}`]: value } } })) as Rows & { readonly tables_with_no_such_column?: number };
        for (const value of ['7', '8']) { const { rows, tables_with_no_such_column: none } = await taken(value); assert.deepEqual([rows.map((row) => (row.cells as string[])[0]), none], [['Quay 4'], undefined], `the column that the shop heads, ${value}`); }
        // What the column that the shop heads sums to, a stall once: its own, which each page says alike, and none of the quay's, which they say otherwise.
        const sum = await tool('private', { steps: [{ op: 'sum', rows: { value: `CARD ${SHOP}`, distinct: 'Stall' } }] }) as { readonly steps: ReadonlyArray<{ readonly value: number; readonly lines: { readonly rows: {
            readonly lines_taken: number; readonly units_stated_twice: ReadonlyArray<{ readonly unit: string; readonly values: ReadonlyArray<{ readonly value: string }> }> } } }> };
        const { value: total, lines: { rows: { lines_taken: lines, units_stated_twice: twice } } } = sum.steps[0]!;
        assert.deepEqual([total, lines, twice.map(({ unit, values }) => [unit, values.map(({ value }) => value).sort()])], [9, 1, [['Quay 4', ['7', '8']]]]);
        const units = await tool('records', { type: 'stall_let' }) as unknown as { readonly rows: readonly Unit[] };
        assert.deepEqual(units.rows.map(({ front, since }) => [front.payer.map(({ value, said_by: by }) => [value, by.length]), since.payer]), [[[[`CARD ${asFirm}`, 2]], '2026-09-01']], 'one stall, one payer, whom two records name, since the first');
        const history = await tool('unit_history', { record: units.rows[0]!.front.payer[0]!.said_by[1]!.id }) as { readonly rows: ReadonlyArray<{ readonly standing: string }> };
        assert.deepEqual(history.rows.map(({ standing }) => standing), ['front', 'front']);
        const who = await tool('entity', { tag: SHOP }) as { readonly found: boolean; readonly places_total: number };
        assert.deepEqual([who.found, who.places_total], [true, 5], 'where it stands: the contract, two pages and two records');
        // The edge: its rows, and an answer whose agent asks a tool for the column.
        let step = 0;
        const column = { type: 'table_line', where: { cell: { [`CARD ${asFirm}`]: '7' } } };
        world.model.script = () => ({ text: JSON.stringify((step += 1) === 1 ? callWritten('records', column) : answerWritten('Seven were taken.', [1])) });
        await searched('reason');
        const read = world.model.attempts.at(-1)!.prompt.split('\n').find((line) => line.startsWith('Its reply: {"type":"table_line"'))!;
        assert.deepEqual((JSON.parse(read.slice('Its reply: '.length)) as Rows).rows.map((row) => (row.cells as string[])[0]), ['Quay 4'], 'the agent\'s reply, read through the edge');
        for (const [who, kept] of [['both', []], ['one', ['PERSON']], ['the other', ['ORGANIZATION']], ['none', KINDS]] as const) {
            await keeps(kept);
            const data = (await searched('rows')).data.filter((row) => row.text.includes(id));
            const shown = data.flatMap((row) => (row.values ?? []).filter(({ tag }) => tag.includes(id)).map(({ tag, value, reason }) => `${tag.slice(1, tag.indexOf('_'))} ${value ?? reason}`)).sort();
            // The tag of a card's line leaves where both what it says and what the contract does may.
            const [firm, person] = [(kept as readonly string[]).includes('ORGANIZATION'), (kept as readonly string[]).includes('PERSON')], lines = first === 'line' ? 2 : 0;
            assert.deepEqual(shown, [...Array.from({ length: 5 - lines }, () => `ORGANIZATION ${firm ? 'not_output' : SHOP}`), ...Array.from({ length: lines }, () => `PERSON ${firm || person ? 'not_output' : SHOP}`)],
                `${who}: the contract, each table and each record, found by either tag`);
        }
        if (first === 'contract') return;
        // An answer whose agent reads who pays, whom one record writes as a person and the latest as a firm: held as either, or as a place that neither writes.
        const paying = async (type: string, kept: readonly string[]) => {
            await world.h.scratch.sql`UPDATE core.entity_identity SET entity_type = ${type} WHERE project_id = ${projectId} AND entity_id = ${id}`;
            await keeps(kept);
            let asked = 0;
            world.model.script = ({ prompt }) => ({ text: JSON.stringify((asked += 1) === 1 ? callWritten('records', { type: 'stall_let' }) : answerWritten(`${/"payer":\[\{"value":"CARD (\[[A-Z]+_[0-9a-f]{16}\])"/u.exec(prompt)![1]!} pays.`, [1])) });
            return (await searched('reason')).answer!.values?.map(({ tag, value, reason }) => `${tag.slice(1, tag.indexOf('_'))} ${value ?? reason}`);
        };
        assert.deepEqual([await paying('PERSON', []), await paying('PERSON', ['ORGANIZATION']), await paying('ORGANIZATION', ['PERSON']), await paying('LOCATION', ['ORGANIZATION']), await paying('LOCATION', ['PERSON']), await paying('PERSON', ['PERSON']), await paying('PERSON', KINDS)],
            [[`PERSON ${SHOP}`], [`PERSON ${SHOP}`], [`ORGANIZATION ${SHOP}`], [`PERSON ${SHOP}`], [`ORGANIZATION ${SHOP}`], ['PERSON not_output'], ['PERSON not_output']]);
    });
}

// @lesson -- red with a search told nothing of what its reader may be shown, at any of its three doors (services/core/src/http/edgeSearchRoutes.ts, searchRoute.ts, turnRoute.ts, `leaves`):
// of the payer who stands beside a row that it found, who may be shown one kind of name reads the tag of the other.
test('@lesson who stands beside a row that a search found is written by the tag that its reader may be shown the name by: through the edge, by the SDK, and in a turn of the chat', WAITS, async (t) => {
    const { world, projectId, spaceId, sdk, written, searched, keeps, another } = await shopped(t, 'line');
    // Of the day of the shop's latest: nothing orders the two, and each stands beside the other.
    await another('The fair', '2026-10-01');
    // Held as a kind that no row writes: by the reader's own.
    const id = written[0]!.slice(-17, -1);
    await world.h.scratch.sql`UPDATE core.entity_identity SET entity_type = 'LOCATION' WHERE project_id = ${projectId} AND entity_id = ${id}`;
    const { conversationId } = await sdk.createConversation({ projectId, spaceId });
    const question = `Who is ${SHOP}, paid by card for the rents?`;
    const doors: ReadonlyArray<readonly [string, () => Promise<unknown>]> = [['the edge', () => searched('rows')], ['the SDK', () => sdk.search({ projectId, question, spaces: [spaceId], consent: { mode: 'clear' } })],
        ['the chat', () => sdk.sendMessage({ projectId, spaceId, conversationId, text: question, want: 'rows', consent: { mode: 'clear' } } as never)]];
    for (const [kept, shown] of [['PERSON', 'ORGANIZATION'], ['ORGANIZATION', 'PERSON']] as const) {
        await keeps([kept]);
        for (const [door, ask] of doors) {
            const { data } = await ask() as { readonly data: ReadonlyArray<{ readonly text: string; readonly undecided?: ReadonlyArray<{ readonly value: string }>; readonly besideValues?: unknown }> };
            const [fair] = data.filter(({ text }) => text.includes('The fair')), tag = `[${shown}_${id}]`;
            assert.deepEqual([fair?.undecided?.map(({ value }) => value), fair?.besideValues], [[`CARD ${tag}`], [{ tag, value: SHOP }]], `${door}, no ${kept}`);
        }
    }
});
