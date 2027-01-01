// What a record is keyed by where its text writes marks around a reference (keyName.ts; writtenKeys.ts, keysHeld; stageThree.ts), on the stages' world
// (testing/stageWorld.ts): the writing without them where the project holds that one and not the text's own, in the record's field, its key, its vector's text and
// its vocabulary alike; else the text's. Every value is invented; needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { connectDatabase, type Database } from '../../../../packages/db/src/index.ts';
import { renderRecords } from '../../../../packages/masker-wire/src/index.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { passagesAsked } from '../ingest/document/testing/doubles.ts';
import type { ModelCall } from '../model/ports.ts';
import { recordTypes } from '../schema/index.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { statementLog } from './testing/statementLog.ts';
import { WAITS, laterDoubles, laterPorts, receive, stageWorld, throughStages, type StageWorld } from './testing/stageWorld.ts';
import { keysHeld } from './writtenKeys.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const TICKET = `typ_${'b'.repeat(24)}`;
const FIELDS = ['ref', 'status', 'site'].map((name) => ({ name, type: 'string' as const, required: name !== 'site', description: `TEST ${name}` }));

/** A project whose administrator declared a type keyed by a reference, and, where `bySite`, by a site beside it. */
async function desk(bySite = false): Promise<StageWorld> {
    const w = await stageWorld(s);
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId: TICKET, typeName: 'test_ticket', version: 1, origin: 'declared', standard: null, description: 'TEST A ticket and where it stands.', fields: FIELDS,
        unitKey: bySite ? ['ref', 'site'] : ['ref'], personalValues: [], period: null, succession: 'state', subject: [['ref']],
    });
    return w;
}

/** An app's typed write of a ticket. */
async function typed(w: StageWorld, ref: string, more: Record<string, string> = {}) {
    const rows = [{ ref, status: 'TEST open', ...more }];
    const { text, starts } = renderRecords('test_ticket', rows, FIELDS);
    const written = await receive(s, w, { content: text, source: 'said', typed: { type: { id: TICKET, version: 1 }, records: rows, at: starts } as never });
    const doubles = laterDoubles([]);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), await throughStages(s, w, written, 3, doubles)), { kind: 'committed', written: 1 });
}

type Reading = { readonly more?: Record<string, string>; readonly apart?: true; readonly db?: Database; readonly held?: (ref: string) => Promise<void>; readonly masked?: () => void };
/** A document read: a line of it a ticket, its reference as the line writes it, one a paragraph of a section of its own where `apart`; an answer waits for `held`, and `masked` is told of each masking. */
async function read(w: StageWorld, refs: readonly string[], options: Reading = {}) {
    const line = (ref: string) => `TEST The ticket ${ref} is closed.`;
    const written = await receive(s, w, { content: refs.map((ref) => (options.apart ? `${line(ref)} ${'p'.repeat(960)}.${`\n\n${'q'.repeat(980)}.`.repeat(17)}` : line(ref))).join('\n\n') });
    const doubles = laterDoubles([]);
    const inner = doubles.model.model;
    const model = { completeJson: async (call: ModelCall) => {
        if (call.caller.startsWith(SCHEMA_CALLER)) return { use: ['test_ticket'], create: [] };
        if (!call.caller.startsWith(RECORDS_CALLER)) return inner.completeJson(call);
        for (const ref of refs) if (call.prompt.includes(line(ref))) await options.held?.(ref);
        return { passages: [], records: passagesAsked(call.prompt).flatMap(({ ordinal, text }) => refs.filter((ref) => text.includes(line(ref))).map((ref) => ({
            type: 'test_ticket', fields: { ref, status: 'TEST closed', site: null, ...options.more }, participants: [], statement: line(ref), evidence: line(ref), passage: ordinal, event: { from: null, to: null, label: null },
            mark: { asserts: 'states', fields: null }, attribution: [],
        }))) };
    } };
    const three = await throughStages(s, w, written, 3, doubles);
    const ports = laterPorts(w, options.db ?? s.db, doubles);
    const derivedMask = (...asked: Parameters<typeof ports.masker.derivedMask>) => { options.masked?.(); return ports.masker.derivedMask(...asked); };
    assert.deepEqual(await runStageThree({ ...ports, masker: { ...ports.masker, derivedMask }, model }, three), { kind: 'committed', written: refs.length });
    return { written, doubles };
}

/** The type's units in a project, by their key's values, and how many records each has. */
const unitsOf = async (w: StageWorld): Promise<Record<string, number>> => Object.fromEntries((await s.sql<Array<{ key: string; n: number }>>`SELECT (unit_key -> 2)::text AS key, count(*)::int AS n FROM core.memories
    WHERE project_id = ${w.projectId} AND memory_type = 'test_ticket' GROUP BY 1 ORDER BY 1`).map(({ key, n }) => [Object.values(JSON.parse(key) as Record<string, string>).join(' at '), n]));

// @lesson -- red with the key as the text writes it whatever the project holds (stageThree.ts, `keyed`): the app's ticket and what a text says of it are two units.
test('@lesson a record of a reference that a text writes in brackets, in quotation marks or at a sentence\'s end is of the unit that an app holds of it, its field, its key and its vector\'s text of one writing, its evidence the text\'s', WAITS, async () => {
    const w = await desk();
    await typed(w, 'LB-1042');
    const marked = ['[LB-1042]', '"LB-1042"', '«LB-1042»', 'LB-1042.', '（LB-1042）'];
    for (const ref of marked) {
        const { written } = await read(w, [ref]);
        const [row] = await s.sql<Array<{ content: string; evidence: string; extracted_fields: Record<string, string> }>>`SELECT content, evidence, extracted_fields FROM core.memories WHERE document_id = ${written.documentId}`;
        assert.deepEqual([row!.extracted_fields.ref, row!.evidence], ['LB-1042', `TEST The ticket ${ref} is closed.`]);
    }
    assert.deepEqual(await unitsOf(w), { 'LB-1042': 1 + marked.length });
});

// @lesson -- red with the project's own writing not looked for (stageThree.ts, `asHeld`): a history that 1.0.3 began under [LB-1042] is in two from the next document;
// red with a reference written without its marks where the project holds neither writing.
test('@lesson what the project holds under a value as a text writes it goes on under it, though it holds the other writing too; where it holds neither, the value stays as it is written, and so does the next one', WAITS, async () => {
    const w = await desk();
    await read(w, ['[LB-1042]']);
    await typed(w, 'LB-1042');
    await read(w, ['[LB-1042]']);
    await read(w, ['"LB-1042"']);
    assert.deepEqual(await unitsOf(w), { '[LB-1042]': 2, 'LB-1042': 2 });
    const late = await desk();
    await read(late, ['[LB-7]', 'LB-7']);
    await read(late, ['[LB-7]', 'LB-7.']);
    assert.deepEqual(await unitsOf(late), { '[LB-7]': 2, 'LB-7': 2 }, 'one document\'s two writings of a thing the project did not hold stay two; the next one\'s are each of a unit held');
});

// @lesson -- red with a number or a letter alone offered without its brackets (keyName.ts, isReference): a paragraph (2) and article 2 are one unit, in any language.
test('@lesson two things that a text tells apart by their brackets stay two, in one document and in several, whichever comes first, in six languages and scripts', WAITS, async () => {
    const pairs = [['(2)', '2'], ['(a)', 'a'], ['(135)', '135'], ['(b)', 'b'], ['(3)', '3'], ['（４）', '４']] as const;
    for (const order of [pairs.map(([a, b]) => [a, b]), pairs.map(([a, b]) => [b, a])]) {
        const [one, several] = [await desk(), await desk()];
        await read(one, order.flat());
        for (const ref of order.flat()) await read(several, [ref]);
        for (const w of [one, several]) assert.deepEqual(await unitsOf(w), Object.fromEntries(pairs.flat().map((ref) => [ref, 1])));
    }
    const w = await desk();
    for (const [, held] of pairs) await typed(w, held);
    await read(w, pairs.map(([marked]) => marked));
    assert.equal(Object.keys(await unitsOf(w)).length, 12, 'though an app holds the number');
});

// @lesson -- red with the look made for every version (stageThree.ts, `keyed`), or once a section: a document pays a statement for nothing, or eight.
test('@lesson the keys the project holds are looked for in one statement a stage, whatever its sections, and in none where no key has marks around a reference', WAITS, async (t) => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(() => logged.close());
    const looks = () => log.statements().filter((text) => text.includes('jsonb_array_elements') && text.includes('unit_key')).length;
    const w = await desk();
    await typed(w, 'LB-1042');
    log.clear();
    await read(w, ['[LB-1042]', '"LB-1043"', 'LB-1042.'], { apart: true, db: logged.db });
    assert.deepEqual([looks(), await unitsOf(w)], [1, { 'LB-1042': 3, '"LB-1043"': 1 }], 'three sections');
    log.clear();
    await read(w, ['LB-1042', '(2)', 'Gate'], { apart: true, db: logged.db });
    assert.equal(looks(), 0);
});

// @lesson -- red with every section held to the last one's answer (stageThree.ts, `keyed`): a document of no such key has its maskings begin minutes later.
test('@lesson a section none of whose keys is looked for is masked as soon as it is read, whatever the others still wait for', WAITS, async () => {
    const w = await desk();
    let [first, told] = [() => {}, false];
    const masked = new Promise<void>((resolve) => { first = () => { told = true; resolve(); }; });
    let before: boolean | null = null;
    await read(w, ['LB-1', 'LB-2', '[LB-3]'], { apart: true, masked: first, held: async (ref) => {
        if (ref !== '[LB-3]') return;
        await Promise.race([masked, new Promise((resolve) => { setTimeout(resolve, 3_000); })]);
        before = told;
    } });
    assert.equal(before, true);
});

// @lesson -- red with a key told held by its reference alone (writtenKeys.ts, keysHeld): another ticket of the same reference, at another site, is taken for the
// app's; red with a unit of another project or type taken for this one's.
test('@lesson a key of several fields is held where the project holds them all so, each identity in them a place; of another type, project or value it is not', WAITS, async () => {
    const [w, other] = [await desk(true), await desk(true)];
    await typed(w, 'LB-1042', { site: 'TEST north' });
    await typed(other, 'LB-1043', { site: 'TEST north' });
    await read(w, ['[LB-1042]'], { more: { site: 'TEST north' } });
    await read(w, ['[LB-1042]'], { more: { site: 'TEST south' } });
    await read(w, ['[LB-1043]'], { more: { site: 'TEST north' } });
    assert.deepEqual(await unitsOf(w), { 'LB-1042 at TEST north': 2, '[LB-1042] at TEST south': 1, '[LB-1043] at TEST north': 1 });
    const key = (ref: string, type = 'test_ticket', version = 1) => ({ key: [type, [], { ref, site: 'TEST north' }] as const, version });
    assert.deepEqual(await keysHeld(s.db, w.projectId, [key('LB-1042'), key('LB-1043'), key('LB-1042', 'event'), key('LB-1042', 'test_ticket', 2), key('LB-1042')]), [true, false, false, false, true], 'each in its place');
    assert.deepEqual(await keysHeld(s.db, w.projectId, []), []);
});

// @lesson -- red with the words written otherwise than memories_unit_words_idx writes them (writtenKeys.ts, keysHeld): every unit of the project is read for each
// key that is looked for.
test('@lesson a key is looked for by one probe of its index, however many units the project holds', WAITS, async (t) => {
    const w = await desk();
    await typed(w, 'LB-1042');
    const held = (await s.sql<Array<{ name: string }>>`SELECT attname AS name FROM pg_catalog.pg_attribute WHERE attrelid = 'core.memories'::pg_catalog.regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = ''`).map(({ name }) => name);
    const other: Record<string, string> = { memory_id: 'pg_catalog.md5(n::text)', unit_key: 'pg_catalog.jsonb_set(unit_key, \'{2,ref}\', pg_catalog.to_jsonb(\'LB-\' || (2000 + n)))' };
    await s.sql.begin(async (q) => {
        await q`SET LOCAL session_replication_role = replica`;
        await q.unsafe(`INSERT INTO core.memories (${held.join(', ')}) SELECT ${held.map((name) => other[name] ?? name).join(', ')} FROM core.memories, pg_catalog.generate_series(1, 20000) AS n WHERE project_id = '${w.projectId}'`);
    });
    await s.sql`ANALYZE core.memories`;
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const sent: Array<{ readonly text: string; readonly params: unknown[] }> = [];
    const client = postgres(url.toString(), { max: 1, debug: (_connection, text, params) => { if (text.includes('unit_key')) sent.push({ text, params: [...params] }); } });
    t.after(() => client.end({ timeout: 5 }));
    const keys = ['LB-1042', 'LB-9', 'LB-2001', 'LB-21999'].map((ref) => ({ key: ['test_ticket', [], { ref }] as const, version: 1 }));
    assert.deepEqual(await keysHeld(drizzle(client), w.projectId, keys), [true, false, true, true]);
    const [{ 'QUERY PLAN': [root] }] = await client.unsafe(`EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF, FORMAT JSON) ${sent[0]!.text}`, sent[0]!.params as never[]) as unknown as [{ 'QUERY PLAN': [{ Plan: PlanNode }] }];
    const scans: PlanNode[] = [];
    const walk = (node: PlanNode): void => { if (node['Relation Name'] === 'memories') scans.push(node); for (const child of node.Plans ?? []) walk(child); };
    walk(root.Plan);
    assert.deepEqual(scans.map((scan) => [scan['Index Name'], scan['Actual Loops']]), [['memories_unit_words_idx', keys.length]]);
    assert.ok(root.Plan['Shared Hit Blocks'] + root.Plan['Shared Read Blocks'] < 10 * keys.length, JSON.stringify(root.Plan));
});
type PlanNode = { readonly 'Relation Name'?: string; readonly 'Index Name'?: string; readonly 'Actual Loops': number; readonly 'Shared Hit Blocks': number; readonly 'Shared Read Blocks': number; readonly Plans?: readonly PlanNode[] };
