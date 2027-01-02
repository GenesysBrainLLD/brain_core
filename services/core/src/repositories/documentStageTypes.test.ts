// Who fills a type, held where a third stage writes its records (stageThree.ts; documentStages.ts, insertRecords; documentChanges.ts, typesNamed), on the
// stages' world (testing/stageWorld.ts): a type an administrator leaves to typed writes alone, or whose version they close, takes no record of a text,
// whenever they say so -- before the stage begins, after it chose its types, while its sections are read, at its commit, after its catalog moved, or as they
// adopt a type a write created. Of a version closed the records are refused, and told so, and what the text states beside is written as ever, none of it asked
// again; where the type is left to typed writes the text is read again whole, and nothing that it states is lost. And a typed write's stage goes on. A type that
// a deletion withdrew is none of these, whoever bears its name since: the text is read again whole too, and no record goes under a type its text was not read
// under. A line of a page that begins TICKET is a fact of the type an administrator declared, or an event where the model is not offered that type, as one that
// begins FACT is. Every value is invented; needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { eq, sql } from 'drizzle-orm';
import { renderRecords, type TypedField } from '../../../../packages/masker-wire/src/index.ts';
import type { AnswerSchema } from '../../../../packages/model-client/src/index.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { passagesAsked } from '../ingest/document/testing/doubles.ts';
import { documents, recordsShort } from '../schema/index.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { WAITS, embedder, laterDoubles, laterPorts, lockWaits, reachedBy, receive, relayed, stageWorld, throughStages, type Received, type StageWorld } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const TICKET = 'support_ticket';
const TICKET_FIELDS = [{ name: 'ticket', type: 'identifier', description: 'TEST Its reference.', required: true }, { name: 'status', type: 'string', description: 'TEST Where it stands.', required: false }];

/** A version of the ticket's type as an administrator declares one, or a write created: its id. */
async function ticketType(w: StageWorld, { version = 1, auto = false, typeId, state = 'open', only = false }: { version?: number; auto?: boolean; typeId?: string; state?: string; only?: boolean } = {}): Promise<string> {
    const creator = auto ? { created_by_kind: 'subject', created_by: w.member, created_by_document: `doc_${'9'.repeat(32)}`, created_by_class: 'person' } : {};
    const fields = [...TICKET_FIELDS, ...Array.from({ length: version - 1 }, (_, i) => ({ name: `note_${i}`, type: 'string', description: 'TEST A note.', required: false, default: 'none' }))];
    const [row] = await s.sql<Array<{ id: string }>>`INSERT INTO core.record_types ${s.sql({ project_id: w.projectId, type_name: TICKET, version, origin: auto ? 'auto' : 'declared',
        description: 'TEST A support ticket: where it stands.', fields: s.sql.json(fields), unit_key: s.sql.json(['ticket']), succession: 'state', subject: s.sql.json([['ticket']]), state,
        typed_writes_only: only, ...(typeId === undefined ? {} : { type_id: typeId }), ...creator } as never)} RETURNING type_id AS id`;
    return row!.id;
}

/** What an administrator says of the type, as closeType writes it: every version of it left to typed writes alone, or filled by texts; or a version's state. */
const left = (w: StageWorld, only = true) => s.sql`UPDATE core.record_types SET typed_writes_only = ${only} WHERE project_id = ${w.projectId} AND type_name = ${TICKET}`;
const closed = (w: StageWorld, version = 1, state = 'closed') => s.sql`UPDATE core.record_types SET state = ${state} WHERE project_id = ${w.projectId} AND type_name = ${TICKET} AND version = ${version}`;

/** A page of two sections: in each a fact of a ticket and one of an event, then words of no fact. */
const filler = (paragraphs: number) => Array.from({ length: paragraphs }, () => 'p'.repeat(998)).join('\n\n');
const PAGE = `TICKET TEST-1 is waiting.\nFACT the relay was replaced.\n\n${filler(18)}\n\nTICKET TEST-2 is open.\nFACT the board met.\n\n${filler(3)}`;

type Call = { readonly kind: 'types' | 'records'; readonly offered: readonly string[]; readonly nth: number };
/** What the model does: at its `types` call, uses each type it is offered that the page holds facts of, and creates `create`; at a `records` call, a record a line, under the type it was given for it, or a ticket's under an event where it was not given the ticket's. `at` is done as a call comes. */
function reading(at: (call: Call) => Promise<unknown> = async () => {}, create: readonly string[] = []) {
    const calls: Call[] = [];
    const doubles = laterDoubles([]);
    const inner = doubles.model.model;
    const namesOf = (schema: AnswerSchema): string[] => {
        const properties = (schema.schema as { properties: { use?: { items: { enum?: string[] } }; records?: { items: { anyOf: Array<{ properties: { type: { enum: string[] } } }> } } } }).properties;
        return properties.use?.items.enum ?? properties.records!.items.anyOf.map((one) => one.properties.type.enum[0]!);
    };
    const model = { async completeJson(call: Parameters<typeof inner.completeJson>[0]): Promise<unknown> {
        const kind = call.caller.startsWith(SCHEMA_CALLER) ? 'types' : call.caller.startsWith(RECORDS_CALLER) ? 'records' : null;
        if (kind === null) return inner.completeJson(call);
        const offered = namesOf(call.schema!);
        const one = { kind, offered, nth: calls.filter((c) => c.kind === kind).length + 1 } as const;
        calls.push(one);
        // The ids of the catalog's types, which the stage reads them by, are shown to no model.
        assert.doesNotMatch(`${call.prompt} ${JSON.stringify(call.schema)}`, /typ_[0-9a-f]{24}/u);
        await at(one);
        if (kind === 'types') {
            return { use: [TICKET, 'event'].filter((name) => offered.includes(name)), create: create.map((name) => ({ name, standard: null, description: 'TEST A visit to a site.',
                fields: [{ name: 'site', type: 'string', description: 'TEST The site.' }], succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null })) };
        }
        // A record's fields as the contract that the call shows asks for them: an area where it has one.
        const area = JSON.stringify(call.schema).includes('"area"') ? { area: 'TEST north' } : {};
        const record = (type: string, fields: Record<string, unknown>, line: string, passage: number) => ({ type, fields, participants: [], statement: line, evidence: line, passage,
            event: { from: null, to: null, label: null }, mark: { asserts: 'states', fields: null }, attribution: [] });
        return { passages: [], records: passagesAsked(call.prompt).flatMap(({ ordinal, text }) => text.split('\n').flatMap((line) => (
            line.startsWith('TICKET') && offered.includes(TICKET) ? [record(TICKET, { ticket: line.split(' ')[1], status: line.split(' ').slice(2).join(' '), ...area }, line, ordinal)]
                : /^(?:TICKET|FACT) /u.test(line) && offered.includes('event') ? [record('event', { name: line, date: null, end_date: null, location: null, participants: null, outcome: null }, line, ordinal)]
                    : line.startsWith('FACT') && offered.includes('site_visit') ? [record('site_visit', { site: line, ...area }, line, ordinal)] : []))) };
    } };
    return { calls, doubles, model };
}

/** The document after its third stage: its records by their type's name and version, what its row says was left, and whether a set of records tells of it as not read whole. */
async function written(document: Received) {
    const records = (await s.sql<Array<{ of: string; n: number }>>`SELECT memory_type || ' ' || type_version AS of, count(*)::int AS n FROM core.memories WHERE document_id = ${document.documentId}
        GROUP BY 1 ORDER BY 1`).map((r) => `${r.of}: ${r.n}`);
    const [row] = await s.db.select({ residue: documents.recordsResidue, short: sql<boolean | null>`${recordsShort(documents.recordsResidue)}` }).from(documents).where(eq(documents.documentId, document.documentId));
    const { unread, refused, typesRefused } = row!.residue as { unread: number; refused: number; typesRefused: Record<string, number> };
    return { records, unread, refused, typesRefused, short: row!.short === true };
}
/** A third stage of a page on `model`, its vectors' port told when it is asked: after every section answered and before the commit. */
async function third(w: StageWorld, page: string, { doubles, model }: Pick<ReturnType<typeof reading>, 'doubles' | 'model'>, atVectors: (nth: number) => Promise<unknown> = async () => {}, before: () => Promise<unknown> = async () => {}) {
    const document = await receive(s, w, { content: page });
    const job = await throughStages(s, w, document, 3, doubles);
    await before();
    const vectors = embedder();
    let nth = 0;
    const ports = { ...laterPorts(w, s.db, { ...doubles, embed: vectors }), model };
    const outcome = await runStageThree({ ...ports, embedRecords: async (texts) => { await atVectors(nth += 1); return ports.embedRecords(texts); } }, job);
    return { outcome, document, ...await written(document) };
}

const WHOLE = { unread: 0, refused: 0, typesRefused: {}, short: false };

/** When an administrator speaks: `say` done once, at a point of the stage, its calls and its vectors told; and what the model was asked, each call by its kind and whether it was offered the ticket's type. */
const POINTS: ReadonlyArray<readonly [string, (w: StageWorld, say: () => Promise<unknown>) => Promise<Awaited<ReturnType<typeof third>> & { readonly asked: readonly string[] }>]> = ([
    ['after the stage chose its types', (call: Call) => call.kind === 'types' && call.nth === 1, false],
    ['while its sections are read', (call: Call) => call.kind === 'records' && call.nth === 2, false],
    ['once every section answered, before its commit', () => false, true],
] as const).map(([when, as, atVectors]) => [when, async (w, say) => {
    const model = reading(async (call) => { if (as(call)) await say(); });
    return { ...await third(w, PAGE, model, async (nth) => { if (atVectors && nth === 1) await say(); }), asked: model.calls.map((call) => `${call.kind}${call.offered.includes(TICKET) ? ` ${TICKET}` : ''}`) };
}] as const);
const READ_ONCE = [`types ${TICKET}`, `records ${TICKET}`, `records ${TICKET}`];
const READ_AGAIN = [...READ_ONCE, 'types', 'records', 'records'];

// @lesson -- red at each point with the choice, or the state, left to the schema step alone (documentStages.ts, insertRecords): two records under a type that the
// administrator was told takes none. And red with what the stage read kept where the type is left to typed writes (stageThree.ts, standsUnder): what the page states of
// the two tickets is in no record, and nobody is told.
for (const [when, run] of POINTS) {
    test(`@lesson a type left to typed writes alone ${when} takes none of its records, and no fact is lost: the text is read again whole, what it states of the tickets under a type that is for texts`, WAITS, async () => {
        const w = await stageWorld(s);
        await ticketType(w);
        const { outcome, document: _document, ...rest } = await run(w, () => left(w));
        assert.deepEqual([outcome, rest], [{ kind: 'committed', written: 4 }, { records: ['event 1: 4'], ...WHOLE, asked: READ_AGAIN }]);
    });
    test(`@lesson a version closed ${when} takes none of its records, which are counted refused, their type told closed: what the text states beside them is written, nothing asked again`, WAITS, async () => {
        const w = await stageWorld(s);
        await ticketType(w);
        const { outcome, document: _document, ...rest } = await run(w, () => closed(w));
        assert.deepEqual([outcome, rest], [{ kind: 'committed', written: 2, recordsDropped: 2 }, { records: ['event 1: 2'], unread: 0, refused: 2, typesRefused: { closed: 1 }, short: false, asked: READ_ONCE }]);
    });
    test(`a type filled by texts again, or a version opened again, ${when} by a stage that read it otherwise gives no record it was not read for; one that was left and given back meanwhile keeps its records`, WAITS, async () => {
        const w = await stageWorld(s);
        await ticketType(w, { only: true });
        const back = await run(w, () => left(w, false));
        assert.deepEqual([back.outcome, back.records, back.short], [{ kind: 'committed', written: 4 }, ['event 1: 4'], false]);
        const twice = await stageWorld(s);
        await ticketType(twice);
        const kept = await run(twice, async () => { await left(twice); await closed(twice); await left(twice, false); await closed(twice, 1, 'open'); });
        assert.deepEqual([kept.outcome, kept.records], [{ kind: 'committed', written: 4 }, ['event 1: 2', `${TICKET} 1: 2`]]);
    });
}

test('a type left to typed writes alone, or closed, before the stage begins is offered to no call: what the text states, of its things too, is written under the others, its calls as ever', WAITS, async () => {
    for (const say of [left, closed]) {
        const w = await stageWorld(s);
        await ticketType(w);
        const model = reading();
        const { outcome, document: _document, ...rest } = await third(w, PAGE, model, undefined, () => say(w));
        assert.deepEqual([outcome, rest], [{ kind: 'committed', written: 4 }, { records: ['event 1: 4'], ...WHOLE }]);
        assert.deepEqual(model.calls.map((call) => [call.kind, call.offered.includes(TICKET)]), [['types', false], ['records', false], ['records', false]]);
    }
});

// @lesson -- red with a use of such a type, or a proposal by its name, counted as no refusal where the answer has no other type for the text (schemaStep.ts, chooseTypes, `leftOut`): nothing is
// read of the page, its fact is in no record, and no set of records says so, as it does of a closed type's proposal. Where the model chooses no type at all, none says so, as ever.
test('@lesson a text for which the model has no type but one left to typed writes alone, used all the same or proposed by its name, is told of as one not read whole, as where a proposal is refused; one for which it chooses none is not', WAITS, async () => {
    const page = 'TICKET TEST-1 is waiting.';
    const proposal = { name: TICKET, standard: null, description: 'TEST A ticket.', fields: TICKET_FIELDS.map(({ name, type, description }) => ({ name, type, description })), succession: 'state', subject: [['ticket']],
        unit_key: ['ticket'], reference: null, personal_values: [], period: null };
    const answering = (answer: unknown) => { const base = reading(); return { ...base, model: { completeJson: async (call: Parameters<typeof base.model.completeJson>[0]) => (call.caller.startsWith(SCHEMA_CALLER) ? answer : base.model.completeJson(call)) } }; };
    for (const [what, answer, told] of [['chooses none', { use: [], create: [] }, false], ['uses it', { use: [TICKET], create: [] }, true], ['proposes it', { use: [], create: [proposal] }, true],
        ['proposes it in capitals', { use: [], create: [{ ...proposal, name: 'Support-Ticket' }] }, true]] as const) {
        const w = await stageWorld(s);
        await ticketType(w, { only: true });
        const { outcome, records, unread, typesRefused, short } = await third(w, page, answering(answer));
        assert.deepEqual([outcome, records, unread, typesRefused, short],
            [{ kind: 'committed', written: 0, unread: { sections: 1, unread: 1, inPart: 0, failure: null } }, [], 1, told ? { incompatible_contract: 1 } : {}, told], what);
    }
    for (const only of [false, true]) {
        const w = await stageWorld(s);
        await ticketType(w, { state: 'closed', only });
        const { typesRefused, short } = await third(w, page, answering({ use: [], create: [proposal] }));
        assert.deepEqual([typesRefused, short], [only ? { incompatible_contract: 1 } : { closed: 1 }, true], `a closed one, ${only ? 'left to typed writes too' : 'the control'}`);
    }
    // Beside another type it is left out, and the text is read with that one: nothing is refused.
    const w = await stageWorld(s);
    await ticketType(w, { only: true });
    const { records, typesRefused, short } = await third(w, page, answering({ use: [TICKET, 'event'], create: [proposal] }));
    assert.deepEqual([records, typesRefused, short], [['event 1: 1'], {}, false]);
});

// @lesson -- red with what the commit said of a version left aside (stageThree.ts, `stopped`): the newest version is open, so the records of the one before it, closed, are
// tried again until the stage gives up, or are lost.
test('@lesson a version closed while its text is read, its type having a later one open, gives its facts under the later one: the sections that held some read again for that type alone', WAITS, async () => {
    const w = await stageWorld(s);
    const typeId = await ticketType(w);
    const model = reading();
    const { outcome, document: _document, ...rest } = await third(w, PAGE, model, async (nth) => { if (nth === 1) { await ticketType(w, { version: 2, typeId }); await closed(w); } });
    assert.deepEqual([outcome, rest], [{ kind: 'committed', written: 4 }, { records: ['event 1: 2', `${TICKET} 2: 2`], ...WHOLE }]);
    assert.deepEqual(model.calls.map((call) => `${call.kind} ${call.offered.length === 1 ? call.offered[0] : 'several'}`), ['types several', 'records several', 'records several', `records ${TICKET}`, `records ${TICKET}`]);
    // A later version closed too leaves them nowhere to go, and one the administrator leaves to typed writes has the text read again whole.
    for (const [what, later, expected] of [['closed too', { state: 'closed' }, { events: 2, refused: 2, typesRefused: { closed: 1 } }], ['left to typed writes', { only: true }, { events: 4, refused: 0, typesRefused: {} }]] as const) {
        const other = await stageWorld(s);
        const id = await ticketType(other);
        const end = await third(other, PAGE, reading(), async (nth) => { if (nth === 1) { await ticketType(other, { version: 2, typeId: id, ...later }); await closed(other); if ('only' in later) await left(other); } });
        assert.deepEqual([end.records, end.refused, end.typesRefused], [[`event 1: ${expected.events}`], expected.refused, expected.typesRefused], what);
    }
    // The control: a later version alone, the one read still open, takes nothing from it.
    const open = await stageWorld(s);
    const openId = await ticketType(open);
    const asked = reading();
    assert.deepEqual((await third(open, PAGE, asked, async (nth) => { if (nth === 1) await ticketType(open, { version: 2, typeId: openId }); })).records, ['event 1: 2', `${TICKET} 1: 2`]);
    assert.equal(asked.calls.length, 3, 'nothing asked again');
});

// @lesson -- red with the choice held on the version an administrator declares alone: the stage reads under the version the write created, which says nothing.
test('@lesson a type that a write created, adopted for typed writes alone while a text is read under it, takes none of its records; adopted with no such choice, it takes them', WAITS, async () => {
    for (const only of [true, false]) {
        const w = await stageWorld(s);
        const typeId = await ticketType(w, { auto: true });
        const { outcome, records, short } = await third(w, PAGE, reading(), async (nth) => { if (nth === 1) { await ticketType(w, { version: 2, typeId, only }); if (only) await left(w); } });
        assert.deepEqual([outcome, records, short], [{ kind: 'committed', written: 4 }, only ? ['event 1: 4'] : ['event 1: 2', `${TICKET} 1: 2`], false]);
    }
});

// @lesson -- red with a stage started again reading what its catalog moved for alone (stageThree.ts): the choice made in between is not looked at, and its next commit
// is refused; red with a type joined while closed (schemaStep.ts, joins reads no state): records under a version that takes none. Red with a type left to typed writes
// looked for among those of the catalog alone (standsUnder): what was read under one that the stage creates is refused, where an administrator left that name to them.
test('@lesson after its catalog moved, a stage that reads again leaves out the records of a type closed since, and reads the text again whole where one is left to typed writes; so it does of a type it creates whose name an administrator declared meanwhile for typed writes alone, and refuses one declared closed', WAITS, async () => {
    for (const [say, refused] of [[left, 0], [closed, 2]] as const) {
        const w = await stageWorld(s);
        await ticketType(w);
        // The stage creates site_visit for the facts, and another stage's of that name is there at its first commit; the administrator speaks as it reads those again.
        const taken = () => s.sql`INSERT INTO core.record_types ${s.sql({ project_id: w.projectId, type_name: 'site_visit', version: 1, origin: 'auto', description: 'TEST Another visit.',
            fields: s.sql.json([{ name: 'site', type: 'string', description: 'TEST The site.', required: false }]), unit_key: s.sql.json([]), succession: 'each', subject: s.sql.json([]), created_by_kind: 'subject',
            created_by: w.member, created_by_document: `doc_${'8'.repeat(32)}`, created_by_class: 'person' } as never)}`;
        const model = reading(async (call) => { if (call.kind === 'records' && call.nth === 3) await say(w); }, ['site_visit']);
        const only = { ...model, model: { completeJson: async (call: Parameters<typeof model.model.completeJson>[0]) => {
            const answer = await model.model.completeJson(call) as { use?: string[] };
            return call.caller.startsWith(SCHEMA_CALLER) && model.calls.length === 1 ? { ...answer, use: [TICKET] } : answer;
        } } };
        const { outcome, records, short } = await third(w, PAGE, only, async (nth) => { if (nth === 1) await taken(); });
        assert.deepEqual([outcome, records, short], refused === 0 ? [{ kind: 'committed', written: 4 }, ['event 1: 4'], false] : [{ kind: 'committed', written: 2, recordsDropped: refused }, ['site_visit 1: 2'], false]);
    }
    for (const [type, loss] of [[{ only: true }, 0], [{ state: 'closed' }, 2]] as const) {
        const w = await stageWorld(s);
        const model = reading(undefined, []);
        const creating = { ...model, model: { completeJson: async (call: Parameters<typeof model.model.completeJson>[0]) => (call.caller.startsWith(SCHEMA_CALLER)
            ? { use: ['event'], create: [{ name: TICKET, standard: null, description: 'TEST A ticket.', fields: TICKET_FIELDS.map(({ name, type: of, description }) => ({ name, type: of, description })), succession: 'state',
                subject: [['ticket']], unit_key: ['ticket'], reference: null, personal_values: [], period: null }] } : model.model.completeJson(call)) } };
        const { outcome, records, typesRefused, short } = await third(w, PAGE, creating, async (nth) => { if (nth === 1) await ticketType(w, type); });
        assert.deepEqual([outcome, records, typesRefused, short], loss === 0 ? [{ kind: 'committed', written: 4 }, ['event 1: 4'], {}, false] : [{ kind: 'committed', written: 2, recordsDropped: loss }, ['event 1: 2'], { closed: 1 }, false]);
    }
});

// @lesson -- red with the types read where the records are written and not held (documentChanges.ts, typesNamed's FOR SHARE): the administrator is answered while the stage
// has written the records and not committed them, and they are there after the answer.
test('@lesson an administrator who leaves a type to typed writes while a stage\'s records are being committed is answered once they are; one whose change is being written has the stage wait for it, and write none', WAITS, async (t) => {
    const w = await stageWorld(s);
    await ticketType(w);
    const document = await receive(s, w, { content: PAGE });
    const { doubles, model } = reading();
    const job = await throughStages(s, w, document, 3, doubles);
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const held = relay.nextHeld();
    const stage = runStageThree({ ...laterPorts(w, db, doubles), model }, job);
    await reachedBy(held, stage, 'the stage\'s COMMIT, held at the relay');
    let answered = false;
    const change = (async () => { await left(w); answered = true; })();
    await lockWaits(t, s, 1, 'the administrator\'s change waiting on the stage', change);
    assert.equal(answered, false);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await stage, { kind: 'committed', written: 4 });
    await change;
    assert.deepEqual((await written(document)).records, ['event 1: 2', `${TICKET} 1: 2`], 'what was committed before the answer stays');

    // The other way: the change written and not committed as the stage comes to its records.
    const other = await stageWorld(s);
    await ticketType(other);
    let commit = () => {};
    let wrote = () => {};
    const writing = new Promise<void>((resolve) => { wrote = resolve; });
    let changed: Promise<unknown> = Promise.resolve();
    const second = third(other, PAGE, reading(), async (nth) => {
        if (nth !== 1) return;
        changed = s.sql.begin(async (tx) => {
            await tx`UPDATE core.record_types SET typed_writes_only = true WHERE project_id = ${other.projectId} AND type_name = ${TICKET}`;
            wrote();
            await new Promise<void>((resolve) => { commit = resolve; setTimeout(resolve, 20_000).unref(); });
        });
        await reachedBy(writing, changed, 'the change written');
    });
    await reachedBy(writing, second, 'the change written');
    await lockWaits(t, s, 1, 'the stage waiting on the administrator\'s change', second);
    commit();
    await changed;
    const { outcome, records } = await second;
    assert.deepEqual([outcome, records], [{ kind: 'committed', written: 4 }, ['event 1: 4']]);
});

// @lesson -- red with a version that the records name and the catalog no longer holds read as one that takes them (documentStages.ts, insertRecords, `withdrawn`): the records' keys to
// their types are checked at the commit alone, where a type made again under that name passes for the one they were read under, and they stand under it with no type's id.
test('@lesson a type that a write created, withdrawn by a deletion as a text\'s records are written and its name taken again before their commit, by an administrator for typed writes alone or by another stage, takes none of them: the stage chooses its types again', WAITS, async (t) => {
    for (const again of [{ only: true }, { auto: true }]) {
        const w = await stageWorld(s);
        await ticketType(w, { auto: true });
        const document = await receive(s, w, { content: PAGE });
        const { doubles, model, calls } = reading();
        const job = await throughStages(s, w, document, 3, doubles);
        const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
        const ports = { ...laterPorts(w, db, doubles), model };
        let nth = 0;
        const held = relay.nextHeld();
        const stage = runStageThree({ ...ports, embedRecords: async (texts) => {
            if ((nth += 1) === 1) {
                await s.sql`DELETE FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = ${TICKET}`;
                relay.hold(true);
            }
            return ports.embedRecords(texts);
        } }, job);
        await reachedBy(held, stage, 'the stage\'s COMMIT, held at the relay');
        await ticketType(w, again);
        relay.hold(false);
        relay.release();
        assert.deepEqual(await stage, { kind: 'committed', written: 4 });
        const [{ n }] = await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memories WHERE document_id = ${document.documentId} AND type_id IS NULL`;
        assert.deepEqual([(await written(document)).records, n, calls.map((call) => call.kind)], [['event 1: 4'], 0, ['types', 'records', 'records', 'types', 'records', 'records']]);
    }
});

/**
 * The ticket's type withdrawn, as a deletion of its creator's document and of its last user withdraws it, and its name given at once to another type: of a contract that
 * requires an area, which the one before does not know; or one an administrator leaves to typed writes alone.
 */
async function replaced(w: StageWorld, only = false): Promise<void> {
    await s.sql`DELETE FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = ${TICKET}`;
    if (only) { await ticketType(w, { only }); return; }
    await s.sql`INSERT INTO core.record_types ${s.sql({ project_id: w.projectId, type_name: TICKET, version: 1, origin: 'declared', description: 'TEST The tickets of an area.',
        fields: s.sql.json([{ name: 'area', type: 'string', description: 'TEST The area.', required: true }, { name: 'ticket', type: 'identifier', description: 'TEST Its reference.', required: false }]),
        unit_key: s.sql.json(['area']), succession: 'state', subject: s.sql.json([['area']]) } as never)}`;
}

// @lesson -- red with a record's type found by its name and its version alone where it is written (documentStages.ts, insertRecords, `readUnder`), or with the catalog's ids left out of what the
// stage reads (readStageLaterSource): the tickets go under the type that took the name, none with the area that it requires.
for (const [when, run] of POINTS) {
    test(`@lesson a type that a deletion withdraws ${when}, its name given at once to a type of another contract, takes no record that was read under the one before: the text is read again whole, and what goes under the new one was read under it`, WAITS, async () => {
        const w = await stageWorld(s);
        await ticketType(w, { auto: true });
        const { outcome, document, records, refused, short } = await run(w, () => replaced(w));
        const rows = await s.sql<Array<{ area: string | null; same: boolean }>>`SELECT m.extracted_fields ->> 'area' AS area, m.type_id = t.type_id AS same FROM core.memories m
            JOIN core.record_types t ON t.project_id = m.project_id AND t.type_name = m.memory_type WHERE m.document_id = ${document.documentId} AND m.memory_type = ${TICKET}`;
        assert.deepEqual([outcome, records, refused, short, rows.map((r) => [r.area, r.same])], [{ kind: 'committed', written: 4 }, ['event 1: 2', `${TICKET} 1: 2`], 0, false, [['TEST north', true], ['TEST north', true]]]);
    });
}

// @lesson -- red with what a stage kept held to its types' names as it starts again (stageThree.ts, standsUnder): with a type that is gone, its name nobody's or another's, taken for one that
// stands, the other type's sections are read again, and paid for, before the insert finds it gone and everything is read anew.
test('@lesson a type withdrawn while a stage starts again for another that moved has the text read again whole at once, whether its name is by then a type\'s that typed writes alone fill or nobody\'s', WAITS, async () => {
    for (const taken of [true, false]) {
        const w = await stageWorld(s);
        await ticketType(w, { auto: true });
        const model = reading(undefined, ['site_visit']);
        // At first the stage uses the ticket's type and creates one for the facts, whose name another stage's type has by its commit.
        const first = { ...model, model: { completeJson: async (call: Parameters<typeof model.model.completeJson>[0]) => {
            const answer = await model.model.completeJson(call) as { use?: string[] };
            return call.caller.startsWith(SCHEMA_CALLER) && model.calls.length === 1 ? { ...answer, use: [TICKET] } : answer;
        } } };
        const { outcome, records } = await third(w, PAGE, first, async (nth) => {
            if (nth !== 1) return;
            await s.sql`INSERT INTO core.record_types ${s.sql({ project_id: w.projectId, type_name: 'site_visit', version: 1, origin: 'auto', description: 'TEST Another visit.',
                fields: s.sql.json([{ name: 'site', type: 'string', description: 'TEST The site.', required: false }]), unit_key: s.sql.json([]), succession: 'each', subject: s.sql.json([]), created_by_kind: 'subject',
                created_by: w.member, created_by_document: `doc_${'8'.repeat(32)}`, created_by_class: 'person' } as never)}`;
            if (taken) await replaced(w, true);
            else await s.sql`DELETE FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = ${TICKET}`;
        });
        assert.deepEqual([outcome, records], [{ kind: 'committed', written: 4 }, ['event 1: 4']], String(taken));
        assert.deepEqual(model.calls.map((call) => [call.kind, call.offered.includes(TICKET)]), [['types', true], ['records', true], ['records', true], ['types', false], ['records', false], ['records', false]], String(taken));
    }
});

// @lesson -- red with the ids that a stage read its catalog by as it started again not kept with what it read then (stageThree.ts, `readUnder` of an attempt kept): the facts read under the type
// it joined stand under the one that took its name since, and lack the area that it requires.
test('@lesson a type that a stage joined as it started again, withdrawn by a deletion before its next commit, its name given at once to a type of another contract, takes no record that was read under the one before', WAITS, async () => {
    const w = await stageWorld(s);
    // Another stage's type of the name that this one creates for the facts; then, once this one joined it, an administrator's of that name.
    const visit = (fields: readonly object[], columns: object) => s.sql`INSERT INTO core.record_types ${s.sql({ project_id: w.projectId, type_name: 'site_visit', version: 1, description: 'TEST Another visit.',
        fields: s.sql.json(fields as never), unit_key: s.sql.json([]), succession: 'each', subject: s.sql.json([]), ...columns } as never)}`;
    const site = { name: 'site', type: 'string', description: 'TEST The site.', required: false };
    const model = reading(undefined, ['site_visit']);
    const alone = { ...model, model: { completeJson: async (call: Parameters<typeof model.model.completeJson>[0]) => {
        const answer = await model.model.completeJson(call) as { use?: string[] };
        return call.caller.startsWith(SCHEMA_CALLER) ? { ...answer, use: [], ...(model.calls.length === 1 ? {} : { use: ['site_visit'], create: [] }) } : answer;
    } } };
    const { outcome, document, records, refused, short } = await third(w, PAGE, alone, async (nth) => {
        if (nth === 1) await visit([site], { origin: 'auto', created_by_kind: 'subject', created_by: w.member, created_by_document: `doc_${'8'.repeat(32)}`, created_by_class: 'person' });
        if (nth !== 2) return;
        await s.sql`DELETE FROM core.record_types WHERE project_id = ${w.projectId} AND type_name = 'site_visit'`;
        await visit([site, { name: 'area', type: 'string', description: 'TEST The area.', required: true }], { origin: 'declared' });
    });
    const rows = await s.sql<Array<{ area: string | null; same: boolean }>>`SELECT m.extracted_fields ->> 'area' AS area, m.type_id = t.type_id AS same FROM core.memories m
        JOIN core.record_types t ON t.project_id = m.project_id AND t.type_name = m.memory_type WHERE m.document_id = ${document.documentId}`;
    assert.deepEqual([outcome, records, refused, short, rows.map((r) => [r.area, r.same])], [{ kind: 'committed', written: 2 }, ['site_visit 1: 2'], 0, false, [['TEST north', true], ['TEST north', true]]]);
    assert.deepEqual(model.calls.map((call) => call.kind), ['types', 'records', 'records', 'records', 'records', 'types', 'records', 'records'], 'read, joined and read for it alone, and read again whole');
});

test('a typed write of a type left to typed writes alone, or closed since its door admitted it, goes on through its stages: its records written, and asked of no model', WAITS, async () => {
    for (const say of [left, closed]) for (const when of ['before its third stage', 'at its commit'] as const) {
        const w = await stageWorld(s);
        const id = await ticketType(w);
        const records = [{ ticket: 'TEST-7', status: 'open' }];
        const rendered = renderRecords(TICKET, records, TICKET_FIELDS as readonly TypedField[]);
        const document = await receive(s, w, { content: rendered.text, source: 'said', typed: { type: { id, version: 1 }, records, at: rendered.starts } });
        const { doubles, model, calls } = reading();
        const job = await throughStages(s, w, document, 3, doubles);
        if (when === 'before its third stage') await say(w);
        const ports = { ...laterPorts(w, s.db, doubles), model };
        const outcome = await runStageThree({ ...ports, embedRecords: async (texts) => { if (when === 'at its commit') await say(w); return ports.embedRecords(texts); } }, job);
        assert.deepEqual([outcome, (await written(document)).records, calls.length], [{ kind: 'committed', written: 1 }, [`${TICKET} 1: 1`], 0], when);
    }
});
