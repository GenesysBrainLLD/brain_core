// A typed write through the sealed route, the masker and the worker (sealedIngestRoute.ts, calls/ingestMask.ts, stageThree.ts): records of a
// declared version, named by its id and number in the header's selector and restated in the payload, held to the contract by the masker in
// the write's one call and written by the stages with no model; refused before the masker where the catalog holds no such version, or
// none an administrator declared, or a closed one; a retry matched by its fingerprint whatever the version's state since; a record refused
// by kind, by a required field or a field of no contract, each by its path and never its value; and what the write costs.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { envelopeProof, generateReplyKey } from '../../packages/client/src/index.ts';
import { answerWritten, callWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import type { ReadAs, RecordBinding } from '../../packages/masker-wire/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { REQUEST_DEADLINE_MS } from '../../services/core/src/http/server.ts';
import { MAX_UNIT_KEY_OCTETS } from '../../services/core/src/ingest/document/records.ts';
import { MAX_SUBJECTS } from '../../services/core/src/ingest/document/subjects.ts';
import { heldWords, unknownMember } from '../../packages/surface/src/index.ts';
import { sealedWorld, type SealedWorld } from './testing/world.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { newMemoryId, PROJECT, SEARCH_TARGET, SPACE } from './testing/world.ts';

const WAITS = { timeout: 60_000 };

/** A berth's quote, as the procurement's administrator declares it: the berth its key, the price an amount, the valid-from date, who quoted it. */
const QUOTE_FIELDS = [
    { name: 'berth', type: 'string', description: 'The berth quoted.', required: true },
    { name: 'price', type: 'amount', description: 'The price quoted.', required: true },
    { name: 'valid_from', type: 'date', description: 'When the price holds from.', required: false },
    { name: 'quoted_by', type: 'entity', description: 'Who quoted it.', required: false },
    { name: 'currency_note', type: 'string', description: 'A note on the currency.', required: false, default: 'as quoted' },
    { name: 'berths', type: 'list', description: 'Other berths it covers.', required: false },
    { name: 'nights', type: 'number', description: 'Nights it covers.', required: false },
];

/** The issue of a declaration refused for `words` of a text of it, read as `as`. */
const held = (path: string, text: string, as: ReadAs, words: string) => {
    const from = Array.from(text.slice(0, text.indexOf(words))).length;
    return { path, code: 'holds_tag', position: from, message: heldWords(as, { from, to: from + Array.from(words).length }) };
};

/** A declared version of a type in the world's project, its id and state as given: what an administrator's declaration writes. */
async function declared(world: SealedWorld, name: string, options: { readonly origin?: string; readonly state?: string; readonly personalValues?: unknown } = {}): Promise<{ readonly id: string; readonly version: number }> {
    const origin = options.origin ?? 'declared';
    const creator = origin === 'auto' ? world.h.scratch.sql`, created_by_kind, created_by, created_by_document, created_by_class` : world.h.scratch.sql``;
    const creatorValues = origin === 'auto' ? world.h.scratch.sql`, 'subject', 'someone', ${'doc_' + 'a'.repeat(32)}, 'person'` : world.h.scratch.sql``;
    const [row] = await world.h.scratch.sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession,
        subject, state, personal_values ${creator})
        VALUES (${PROJECT}, ${name}, 1, ${origin}, 'A quote for a berth.', ${world.h.scratch.sql.json(QUOTE_FIELDS)}, ${world.h.scratch.sql.json(['berth'])}, 'state',
            ${world.h.scratch.sql.json([['berth']])}, ${options.state ?? 'open'}, ${world.h.scratch.sql.json((options.personalValues ?? []) as never)} ${creatorValues}) RETURNING type_id AS id`;
    return { id: row!.id, version: 1 };
}

/** The canaries a typed write's values carry: none may reach the core in clear. */
const BERTH = 'Quarrowmere';
const QUOTER = 'Ottoline Brask';
const RECORDS = [
    { berth: `${BERTH} berth 7`, price: 'EUR 4,280.00', valid_from: '2027-03-01', quoted_by: QUOTER, berths: ['Berth 8', 'Berth 9'], nights: 3 },
    { berth: 'Berth 2', price: 'EUR 1,150.00' },
];
const DOUBLE = { names: [{ surface: QUOTER, category: 'person' as const }] };

const typedWrite = (world: SealedWorld, session: Awaited<ReturnType<SealedWorld['signIn']>>, type: { readonly id: string; readonly version: number }, records: readonly unknown[] = RECORDS,
    over: Parameters<SealedWorld['ingest']>[2] = {}) => world.ingest(session, '', { ...over, typed: { type, records, ...(over.typed ?? {}) } });

// @lesson -- red with a typed write's brief asked where it says it is a document (stageTwo.ts, `said`): a typed write is said by default, and
// one that says otherwise has its second stage ask the model a brief of records the masker already held to their contract.
test('@lesson a typed write: 202, its records written by the stages under the declared version, no model called, said or a document\'s, each citing its passage, a default taken, no value in clear in the core', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    const reply = await typedWrite(world, session, type);
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const worker = await world.worker(t);
    await worker.ended(3);
    assert.deepEqual(worker.endings.map((e) => e.state), ['succeeded', 'succeeded', 'succeeded'], JSON.stringify(worker.endings));
    assert.deepEqual(worker.prompts, [], 'no model called by any stage: no brief, no schema step, no extraction');
    const records = await world.h.scratch.sql<Array<{ memory_type: string; type_version: number; type_id: string; extracted_fields: Record<string, unknown>; passage_ordinal: number; unit_key: unknown }>>`
        SELECT memory_type, type_version, type_id, extracted_fields, passage_ordinal, unit_key FROM core.memories ORDER BY extracted_fields ->> 'berth'`;
    assert.deepEqual(records.map((r) => [r.memory_type, r.type_version, r.type_id]), [['berth_quote', 1, type.id], ['berth_quote', 1, type.id]]);
    const [second, first] = records;
    assert.equal(second!.extracted_fields.currency_note, 'as quoted', "a field left out takes its contract's default");
    assert.equal(first!.extracted_fields.nights, '3', 'a number as a record holds one, its text');
    assert.match(String(first!.extracted_fields.price), /^\[AMOUNT_[0-9a-f]{16}_[1-9][0-9]*\]$/u, 'the amount masked as the write masked it');
    assert.match(String(first!.extracted_fields.quoted_by), /^\[PERSON_[0-9a-f]{16}\]$/u, 'the entity masked to its tag');
    assert.ok(records.every((r) => r.passage_ordinal >= 1 && r.unit_key !== null), 'each cites a passage and is keyed by its berth');
    const [document] = await world.h.scratch.sql<Array<{ typed_records: unknown; brief_residue: { said: number }; stage: number }>>`SELECT typed_records, brief_residue, stage FROM core.documents`;
    assert.deepEqual([document!.typed_records, document!.brief_residue.said, document!.stage], [null, 1, 3], 'the records in flight cleared at stage 3, no brief asked');
    for (const canary of [BERTH, 'Ottoline', 'Brask', '4,280.00']) {
        if (canary === BERTH) continue;
        assert.deepEqual(await world.holding(canary), [], `in clear in the core: ${canary}`);
    }
    assert.ok((await world.holding(BERTH)).includes('core.memories'), 'the positive control: a word the masking leaves in clear is the record\'s');
    // A typed write that says it is a document's: its stages ask the model nothing either, its records not dated by its receipt.
    const said = await typedWrite(world, session, type, [{ berth: 'Berth 3', price: 'EUR 900.00' }], { source: 'document' });
    assert.equal(said.status, 202, JSON.stringify(said.body));
    await worker.ended(6);
    assert.deepEqual(worker.prompts, [], 'no model called by the stages of a typed write said to be a document');
});

// @lesson -- red with a record's statement and its passage's text written by two writings of its lines (packages/masker-wire/src/typed.ts,
// recordLines; records.ts, typedRows): its evidence stands in no passage, null, and nothing it says is cited. And red with a line its white
// space ends left open (typed.ts, escapedLines' GUARD): the cut trims it, and the record of a value ending so, or of an empty line, cites none.
test('@lesson each typed record cites its passage by its own lines: its evidence not empty, its masked content that evidence, and its passage\'s text at its interval the same -- a list\'s items, a value across a line\'s end, starting or ending with one, with spaces or holding an empty line, among them', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    const records = [...RECORDS, { berth: 'Berth 5', price: 'EUR 2,000.00', currency_note: 'paid at\nthe quay' },
        ...['paid at the quay\n', 'paid at\n\nthe quay', 'paid at   \nthe quay', 'paid at the quay   ', '\npaid at the quay'].map((note, i) => ({ berth: `Berth ${10 + i}`, price: 'EUR 2,000.00', currency_note: note }))];
    const reply = await typedWrite(world, session, type, records);
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const worker = await world.worker(t);
    await worker.ended(3);
    const rows = await world.h.scratch.sql<Array<{ content: string; evidence: string | null; span: string | null; text: string; berth: string; note: string | null }>>`
        SELECT m.content, m.evidence, m.evidence_span::text AS span, p.text, m.extracted_fields ->> 'berth' AS berth, m.extracted_fields ->> 'currency_note' AS note
            FROM core.memories m JOIN core.passages p
            ON (p.project_id, p.document_id, p.ordinal) = (m.project_id, m.document_id, m.passage_ordinal) WHERE m.type_id = ${type.id}`;
    assert.equal(rows.length, records.length);
    for (const row of rows) {
        const [, from, to] = /^\[([0-9]+),([0-9]+)\)$/u.exec(row.span ?? '') ?? [];
        assert.ok(row.evidence !== null && row.evidence !== '' && row.content === row.evidence, JSON.stringify(row));
        assert.equal([...row.text].slice(Number(from), Number(to)).join(''), row.evidence, `its passage's text at ${row.span}, in code points`);
    }
    for (const record of records.slice(RECORDS.length) as ReadonlyArray<{ readonly berth: string; readonly currency_note: string }>) {
        assert.equal(rows.find((row) => row.berth === record.berth)?.note, record.currency_note, `${record.berth}'s value read back as written`);
    }
});

// @lesson -- red with a typed record's digest left out of its source (records.ts, typedRows' recordMac; answer/source.ts, the record's binding):
// an answer whose agent read a typed record took it as a source nothing proved, and the masker refused it, 503 source_unauthentic.
test('@lesson an answer whose agent reads a typed write\'s records takes each as a source its own digest proves: 200, its lines bound to it, no phrase of them counted or vouched for by its page', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    assert.equal((await typedWrite(world, session, type)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    let sources: readonly string[] = [];
    let bound: readonly RecordBinding[] = [];
    world.hooks.onCompletion = (request) => { sources = request.source.texts; bound = request.source.records ?? []; };
    let step = 0;
    world.model.script = () => ({ text: JSON.stringify(step++ === 0 ? callWritten('records', { type: 'berth_quote' }) : answerWritten('Berth 2 was quoted.', [1])) });
    const envelope = await world.seal(session.bearer, { question: 'What was quoted for the berths?', spaces: [SPACE], want: 'reason' },
        { operation: 'search', idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
    const answer = await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
    assert.deepEqual([answer.status, (answer.outcome as { readonly maskerRefusal?: string } | undefined)?.maskerRefusal], [200, undefined]);
    const records = await world.h.scratch.sql<Array<{ statement: string; units: number; mac: string }>>`SELECT m.content AS statement, m.record_mac AS mac,
        (SELECT count(*)::int FROM core.vocabulary_units u WHERE u.project_id = m.project_id AND u.cluster_id = m.cluster_id AND u.memory_id = m.memory_id
            AND (pg_catalog.cardinality(u.entries) > 0 OR pg_catalog.cardinality(u.uncounted) > 0)) AS units
        FROM core.memories m WHERE m.type_id = ${type.id} ORDER BY m.record_mac`;
    assert.deepEqual(records.map((r) => r.mac.replace(/:[A-Za-z0-9_-]{43}$/u, ':digest')), ['0:digest', '1:digest'], 'each its place in its write and its digest');
    assert.deepEqual(records.map((r) => r.units), [0, 0], 'no phrase of it counted, none vouched for by its page');
    const shown = records.filter((r) => sources.includes(r.statement));
    assert.ok(shown.length > 0, 'a typed record among the sources of the answer\'s last step');
    assert.deepEqual(shown.map((r) => bound.find((b) => sources[b.at] === r.statement)?.mac), shown.map((r) => r.mac.split(':')[1]), 'each bound to its record by its digest');
});

// @lesson -- red with a source's typed record proved by its page's words (derivedMask.ts, authenticated's binding; completion.ts, before the model):
// another record's word or tag in its lines passed, and the model read a record its write never wrote.
test('@lesson a typed record\'s lines a source changes -- another record\'s word, another record\'s tag -- are refused before the model reads them: 503 source_unauthentic, no model asked; the lines as written answered', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    assert.equal((await typedWrite(world, session, type, [{ berth: 'North tower', price: 'EUR 10.00' }, { berth: 'South grove', price: 'EUR 20.00' }])).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    const [north, south] = await world.h.scratch.sql<Array<{ statement: string }>>`SELECT content AS statement FROM core.memories WHERE type_id = ${type.id}
        ORDER BY extracted_fields ->> 'berth'`;
    const tagOf = (statement: string) => /\[AMOUNT_[0-9a-f]{16}_[0-9]+\]/u.exec(statement)![0];
    const asked = async (change: ((text: string) => string) | null) => {
        let step = 0;
        world.model.script = () => ({ text: JSON.stringify(step++ === 0 ? callWritten('records', { type: 'berth_quote' }) : answerWritten('North was quoted.', [1])) });
        world.hooks.beforeCompletion = (request) => (change === null || step === 0 ? request
            : { ...request, source: { ...request.source, texts: request.source.texts.map((text) => (text === north!.statement ? change(text) : text)) } });
        const before = world.model.attempts.length;
        const envelope = await world.seal(session.bearer, { question: 'What was quoted for the north berth?', spaces: [SPACE], want: 'reason' },
            { operation: 'search', idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk });
        const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
        const answer = await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
        return { status: answer.status, refusal: (answer.outcome as { readonly maskerRefusal?: string } | undefined)?.maskerRefusal, asked: world.model.attempts.length - before };
    };
    const control = await asked(null);
    assert.ok(control.status === 200 && control.refusal === undefined && control.asked >= 2, `the control: the lines as written, ${JSON.stringify(control)}`);
    for (const change of [(text: string) => text.replace('tower', 'grove'), (text: string) => text.replace(tagOf(north!.statement), tagOf(south!.statement))]) {
        assert.deepEqual(await asked(change), { status: 503, refusal: 'source_unauthentic', asked: 1 }, 'refused before the model reads the record\'s lines');
    }
});

test('@lesson a version the catalog does not hold 404, one no administrator declared 409 type_not_declared, a closed one 409 type_closed: each before the masker, nothing written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const auto = await declared(world, 'berth_auto', { origin: 'auto' });
    const closed = await declared(world, 'berth_closed', { state: 'closed' });
    const before = { ...world.calls };
    const answers = [
        await typedWrite(world, session, { id: `typ_${'0'.repeat(24)}`, version: 1 }),
        await typedWrite(world, session, { id: closed.id, version: 2 }),
        await typedWrite(world, session, auto),
        await typedWrite(world, session, closed),
    ].map((r) => [r.status, (r.body as { code?: string }).code]);
    assert.deepEqual(answers, [[404, 'type_not_found'], [404, 'type_not_found'], [409, 'type_not_declared'], [409, 'type_closed']]);
    assert.equal(world.calls.mask - before.mask, 0, 'no masker asked');
    const [{ n }] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs`;
    assert.equal(n, 0, 'nothing written');
});

// @lesson -- red with a field the type does not hold named as written (services/masker/src/calls/ingestMask.ts, memberRefused): a person's
// name made a record's key went back to the writer in the refusal's path, through the core.
test('@lesson a record of another kind, a required field left out and a field the type does not hold: 400 records_invalid, each by its path, a field the type does not hold by its place, never its name or a value', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    const reply = await typedWrite(world, session, type, [
        { berth: 'Berth 1', price: 'EUR 10.00', nights: 'three' },
        { price: 'EUR 11.00' },
        { berth: 'Berth 3', price: 'EUR 12.00', colour: 'Vermilionette' },
        { berth: 'Berth 4', price: 'EUR 13.00', valid_from: 'soon', berths: 'Berth 5' },
        { berth: 'Berth 6', price: 'EUR 14.00', avery_quill: 'x' },
    ]);
    assert.deepEqual([reply.status, (reply.body as { code?: string }).code], [400, 'records_invalid'], JSON.stringify(reply.body));
    assert.deepEqual((reply.body as { issues: unknown }).issues, [
        { path: '/records/0/nights', code: 'kind' }, { path: '/records/1/berth', code: 'required' },
        { path: '/records/2', code: 'unknown_field', position: 2, message: unknownMember(2) },
        { path: '/records/3/valid_from', code: 'kind' }, { path: '/records/3/berths', code: 'kind' },
        { path: '/records/4', code: 'unknown_field', position: 2, message: unknownMember(2) },
    ]);
    const said = JSON.stringify(reply.body);
    assert.ok(!said.includes('Vermilionette') && !said.includes('three'), 'no value in the refusal');
    assert.ok(!said.includes('colour') && !said.includes('avery_quill'), 'no name the type does not hold');
    assert.deepEqual([await world.holding('Vermilionette'), await world.holding('avery_quill')], [[], []], 'nor in the core, the lines or an answer');
});

// @lesson -- red with a date held to its form alone (packages/masker-wire, typed.ts, dateHolds; contractRule.ts, dateHeld): a day no calendar
// holds is written as a record's value and declared as a type's default.
test('@lesson a date a record or a default writes is a year, a month of it or a day its month holds: 2026-99-56 and 2026-02-29 refused by their paths, 2024-02-29 and 2026-05 written; a type\'s default the same, refused by the rule', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    const days = ['2026-99-56', '2026-02-29', '2024-02-29', '2026-05'];
    const reply = await typedWrite(world, session, type, days.map((day, i) => ({ berth: `Berth ${i + 1}`, price: 'EUR 10.00', valid_from: day })));
    assert.deepEqual([reply.status, (reply.body as { issues?: unknown }).issues], [400, [{ path: '/records/0/valid_from', code: 'kind' }, { path: '/records/1/valid_from', code: 'kind' }]],
        JSON.stringify(reply.body));
    assert.equal((await typedWrite(world, session, type, days.slice(2).map((day, i) => ({ berth: `Berth ${i + 1}`, price: 'EUR 10.00', valid_from: day })))).status, 202, 'the days the calendar holds');
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    const declare = (day: string) => world.proven(bearer, `/v1/projects/${PROJECT}/types`, {
        name: `dated_${day.replaceAll('-', '_')}`, description: 'A quote for a berth.', unitKey: ['berth'], subject: [['berth']], succession: 'state',
        fields: [{ name: 'berth', type: 'string', description: 'The berth.', required: true }, { name: 'valid_from', type: 'date', description: 'From when.', required: false, default: day }],
    });
    for (const day of days) {
        const answer = await declare(day);
        assert.equal(answer.status, day === '2026-99-56' || day === '2026-02-29' ? 400 : 201, `${day}: ${answer.text}`);
    }
});

// @lesson -- red with a declaration's body read past its route's bound (typeRoutes.ts, TYPE_BODY_LIMIT_BYTES): a body no client sends is read whole.
test('@lesson a declaration past its route\'s 256 KiB is 413 body_too_large, nothing read of it', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    const wide = '\u{1F40B}'.repeat(500);
    const answer = await world.proven(bearer, `/v1/projects/${PROJECT}/types`, {
        name: 'wide_quote', description: '\u{1F40B}'.repeat(2000), unitKey: [], subject: [], succession: 'each',
        fields: Array.from({ length: 64 }, (_, i) => ({ name: `field_${i}`, type: 'string', description: wide, required: false, default: wide })),
    });
    assert.equal(answer.status, 413, answer.text);
});

// @lesson -- red with a declaration's masking given a budget of its own (typeRoutes.ts, the request's time left): 30 s, past the request's own 20 s.
test('@lesson a declaration\'s masker call is given the request\'s time left, less what its statement and its answer keep', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    const before = world.budgets.length;
    const answer = await world.proven(bearer, `/v1/projects/${PROJECT}/types`, {
        name: 'timed_quote', description: 'A quote for a berth.', unitKey: [], subject: [], succession: 'each',
        fields: [{ name: 'berth', type: 'string', description: 'The berth.', required: true }],
    });
    assert.equal(answer.status, 201, answer.text);
    assert.deepEqual(world.budgets.slice(before), [REQUEST_DEADLINE_MS - 1_000]);
});

// @lesson -- red with a type's words masked as a text's (ingestMask.ts, contractStretches; pipeline/spans.ts, besideWords), or a list past its
// bound read for its copies first (maskWithoutEnvelope): a name read across a field's name has the write refused, and a list of a hundred items
// loses its path past item 99; red with a card's last digits, read in the next value, written as they are (spans.ts, hiddenInValues).
test('@lesson a name read across two fields\' lines is masked in each value it stands in, 202, no part of it in clear in the core; a card so read is refused by the path of each value, 400 records_invalid, crossed; a list past 64 items is refused by its field\'s path, before any copy in it is read; a member the type does not hold by its place at both', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [{ surface: 'Amber\nprice: Holmes', category: 'person' as const }, { surface: '4111 1111 1111 1\nberths: 111', category: 'card' as const }] } });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    const crossing = await typedWrite(world, session, type, [{ berth: 'Amber', price: 'Holmes' }]);
    assert.equal(crossing.status, 202, JSON.stringify(crossing.body));
    for (const word of ['Amber', 'Holmes']) assert.deepEqual(await world.holding(word), [], word);
    const card = await typedWrite(world, session, type, [{ berth: 'West', price: 'EUR 42.00', berths: ['4111 1111 1111 1', '111'] }]);
    assert.deepEqual([card.status, (card.body as { code?: string }).code, (card.body as { issues?: unknown }).issues],
        [400, 'records_invalid', [{ path: '/records/0/berths/0', code: 'crossed' }, { path: '/records/0/berths/1', code: 'crossed' }]], JSON.stringify(card.body));
    const listed = (n: number) => typedWrite(world, session, type, [{ berth: 'West', price: 'EUR 42.00', berths: [...Array<string>(n).fill('empty'), `[PERSON_${'a'.repeat(16)}]`] }]);
    for (const n of [64, 99, 100]) {
        const reply = await listed(n);
        assert.deepEqual([reply.status, (reply.body as { code?: string }).code, (reply.body as { issues?: unknown }).issues],
            [400, 'records_invalid', [{ path: '/records/0/berths', code: 'kind' }]], `${n + 1} items: ${JSON.stringify(reply.body)}`);
    }
    const within = await listed(63);
    assert.deepEqual([within.status, (within.body as { code?: string }).code, (within.body as { issues?: unknown }).issues],
        [400, 'tag_not_readable', [{ path: '/records/0/berths/63', code: 'copied_tag' }]], `the control, 64 items: ${JSON.stringify(within.body)}`);
    // A member the type does not hold, past the list's bound and holding a copy its writer reads nowhere: by its record's path and its place.
    const unheld = (value: unknown) => typedWrite(world, session, type, [{ berth: 'West', price: 'EUR 42.00', avery_quill: value }]);
    const long = await unheld(Array<string>(65).fill('empty'));
    assert.deepEqual([long.status, (long.body as { code?: string }).code, (long.body as { issues?: unknown }).issues],
        [400, 'records_invalid', [{ path: '/records/0', code: 'kind', position: 2, message: unknownMember(2) }]], JSON.stringify(long.body));
    const copied = await unheld(`[PERSON_${'a'.repeat(16)}]`);
    assert.deepEqual([copied.status, (copied.body as { code?: string }).code, (copied.body as { issues?: unknown }).issues],
        [400, 'tag_not_readable', [{ path: '/records/0', code: 'copied_tag', position: 2, message: unknownMember(2) }]], JSON.stringify(copied.body));
    assert.deepEqual(await world.holding('avery_quill'), [], 'no name the type does not hold, anywhere');
});

// @lesson -- red with a record of no line admitted (ingestMask.ts, heldRecords): its third stage fails on its empty evidence after a 202, and
// every record beside it is lost with it.
test('@lesson a record its defaults leave with no line -- no value, an empty list alone -- is refused by its ordinal, 400 records_invalid, empty; beside a record that states something too, nothing enqueued', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const fields = [{ name: 'note', type: 'string', description: 'A note.', required: false }, { name: 'items', type: 'list', description: 'Items.', required: false }];
    const [row] = await world.h.scratch.sql<Array<{ id: string }>>`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key,
        succession, subject) VALUES (${PROJECT}, 'loose_note', 1, 'declared', 'A note.', ${world.h.scratch.sql.json(fields)}, '[]', 'each', '[]') RETURNING type_id AS id`;
    const type = { id: row!.id, version: 1 };
    const jobs = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs`)[0]!.n;
    const before = await jobs();
    const reply = await typedWrite(world, session, type, [{ note: 'TEST dredged.' }, {}, { items: [] }]);
    assert.deepEqual([reply.status, (reply.body as { issues?: unknown }).issues], [400, [{ path: '/records/1', code: 'empty' }, { path: '/records/2', code: 'empty' }]],
        JSON.stringify(reply.body));
    assert.equal(await jobs(), before, 'nothing enqueued');
    assert.equal((await typedWrite(world, session, type, [{ note: 'TEST dredged.' }])).status, 202, 'the control: a record that states something');
});

// @lesson -- red with a value's line ends rendered as the rendering's own (packages/masker-wire, typed.ts, escapedLines): a berth's value wrote
// a price's line, which the record's statement and evidence held beside its own price, and its digest proved as the record's.
test('@lesson a value whose text holds a line that reads as another field\'s is written as one value: one price line in the record\'s statement, its digits masked, the value read back whole', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    const written = await typedWrite(world, session, type, [{ berth: 'West\nprice: EUR 9,881.34', price: 'EUR 77.00' }]);
    assert.equal(written.status, 202, JSON.stringify(written.body));
    const worker = await world.worker(t);
    await worker.ended(3);
    const [record] = await world.h.scratch.sql<Array<{ content: string; evidence: string; fields: Record<string, string> }>>`SELECT content, evidence,
        extracted_fields AS fields FROM core.memories WHERE type_id = ${type.id}`;
    for (const text of [record!.content, record!.evidence]) assert.equal(text.split('\n').filter((line) => line.startsWith('price: ')).length, 1, text);
    assert.match(record!.fields.berth!, /^West\nprice: \[AMOUNT_[0-9a-f]{16}_1\]$/u, 'the value whole, its newline its own');
    assert.deepEqual(await world.holding('9,881.34'), [], 'its digits nowhere in clear');
});

// @lesson -- red with an amount the model reads with no numeral taken for a value of the declaration whatever it reads of its span alone
// (services/masker/src/calls/typeMask.ts, findNames): a generic contract, a price and a berth read as amounts in its sentence, is refused; and
// red with such an amount let through by a list of one language's number words (amountsAlone): a sum in Italian, German or Japanese words is
// admitted, in its description or in a field's name.
test('@lesson a declaration in general words is admitted, an amount the model reads with no numeral no value of it where it reads none in that span alone; one holding a person, or an amount in figures or in any language\'s words, refused, 422 type_holds_data by its path', WAITS, async (t) => {
    // The runtime's reading, measured on the local model: a price and a berth amounts in a sentence and nothing alone; a sum in words, both.
    const base = nerDouble({ names: [
        { surface: 'price', category: 'amount' as const }, { surface: 'berth', category: 'amount' as const }, { surface: 'twenty euros', category: 'amount' as const },
        { surface: 'venti euro', category: 'amount' as const }, { surface: 'zwanzig Euro', category: 'amount' as const }, { surface: '二十万円', category: 'amount' as const },
        { surface: 'Amelia Greenfield', category: 'person' as const },
    ] });
    const ner = { ...base, detect: async (texts: readonly string[], signal: AbortSignal) => (await base.detect(texts, signal))
        .map((spans, i) => spans.filter((span) => !['price', 'berth'].includes(texts[i]!.slice(span.start, span.end)) || texts[i] !== texts[i]!.slice(span.start, span.end))) };
    const world = await sealedWorld(t, { ner });
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    const declare = (name: string, description: string) => world.proven(bearer, `/v1/projects/${PROJECT}/types`, {
        name, description, unitKey: ['berth'], subject: [['berth']], succession: 'state',
        fields: [{ name: 'berth', type: 'string', description: 'The berth quoted.', required: true }, { name: 'price', type: 'amount', description: 'The price quoted.', required: true }],
    });
    const generic = await declare('generic_quote', 'A price quoted for a berth.');
    assert.equal(generic.status, 201, generic.text);
    for (const [name, description, as, words] of [['named_quote', 'A price Amelia Greenfield quoted.', 'PERSON', 'Amelia Greenfield'], ['figured_quote', 'A price of EUR 3,572.46 for a berth.', 'AMOUNT', 'EUR 3,572.46'],
        ['worded_quote', 'A price of twenty euros for a berth.', 'AMOUNT', 'twenty euros'], ['italian_quote', 'Un prezzo di venti euro.', 'AMOUNT', 'venti euro'],
        ['german_quote', 'Der Preis war zwanzig Euro.', 'AMOUNT', 'zwanzig Euro'], ['japanese_quote', 'The last quote was 二十万円.', 'AMOUNT', '二十万円']] as const) {
        const refused = await declare(name, description);
        assert.deepEqual([refused.status, (JSON.parse(refused.text) as { issues?: unknown }).issues], [422, [held('/description', description, as, words)]], `${name}: ${refused.text}`);
        assert.ok(!refused.text.includes(words), `${name}: the words never said`);
    }
    // Its names as its texts: a field's name holding a sum in any language's words.
    for (const [name, field] of [['italian_field', 'fee_venti_euro'], ['english_field', 'fee_twenty_euros']] as const) {
        const refused = await world.proven(bearer, `/v1/projects/${PROJECT}/types`, {
            name, description: 'A fee for a berth.', unitKey: ['berth'], subject: [['berth']], succession: 'state',
            fields: [{ name: 'berth', type: 'string', description: 'The berth quoted.', required: true }, { name: field, type: 'amount', description: 'The fee.', required: true }],
        });
        assert.deepEqual([refused.status, (JSON.parse(refused.text) as { code?: string }).code], [422, 'type_holds_data'], `${name}: ${refused.text}`);
        assert.deepEqual((JSON.parse(refused.text) as { issues?: unknown }).issues, [{ path: '/fields/1/name', code: 'identifier_masked', message: heldWords('AMOUNT') }], `${name}: which field`);
    }
});

// @lesson -- red with a typed write's records left out of its request's fingerprint (services/masker/src/envelope/fingerprint.ts): the same key
// asked again with other records is taken for the first, repeated, and the records it holds are never written.
test('@lesson a typed write asked again under its key: the same records, repeated; other records, 422 idempotency_key_reused', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    const at = { memoryId: newMemoryId(), idempotencyKey: randomUUID() };
    const records = [{ berth: 'North', price: 'EUR 1,180.00' }];
    assert.equal((await typedWrite(world, session, type, records, at)).status, 202);
    assert.equal((await typedWrite(world, session, type, records, at)).status, 202, 'the same, repeated');
    const other = await typedWrite(world, session, type, [{ berth: 'West', price: 'EUR 1,180.00' }], at);
    assert.deepEqual([other.status, (other.body as { code?: string }).code], [422, 'idempotency_key_reused'], JSON.stringify(other.body));
});

/** Seventeen persons a record's list names, one more than a value's subjects hold (subjects.ts, MAX_SUBJECTS). */
const SEVENTEEN = ['Ansel Quorrin', 'Bettany Vrell', 'Corwin Hask', 'Delphine Ostrav', 'Emeric Tolland', 'Fenna Brisk', 'Garrick Maule', 'Hesper Quill',
    'Isolde Varrow', 'Jessamy Thorne', 'Kestrel Domm', 'Lorcan Vey', 'Maelis Craddock', 'Niall Ferro', 'Odile Prester', 'Percival Strane', 'Quenby Holt'];

// @lesson -- red with a typed record its third stage does not write admitted (sealedIngestRoute.ts, typedRecordRead before the enqueue): one
// whose key passes its bound, or a value given to more persons than a value holds, is dropped after a 202, its stages succeeding. And with a bound
// its step does not say, or says another: a contract that the record holds to already is all its writer is sent to.
test('@lesson a record its third stage would not write -- its key past its bound, a value\'s subjects past theirs -- is refused before its job, 400 records_invalid by its path, never a value; the write without them written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: SEVENTEEN.map((surface) => ({ surface, category: 'person' as const })) } });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote', { personalValues: [{ field: 'price', person: 'berths' }] });
    const jobs = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs`)[0]!.n;
    const before = await jobs();
    const fine = { berth: 'Berth 1', price: 'EUR 10.00', berths: SEVENTEEN.slice(0, 16) };
    const reply = await typedWrite(world, session, type, [fine, { berth: 'quiet '.repeat(360), price: 'EUR 11.00' }, { berth: 'Berth 3', price: 'EUR 12.00', berths: SEVENTEEN }]);
    assert.deepEqual([reply.status, (reply.body as { code?: string }).code, (reply.body as { issues?: unknown }).issues],
        [400, 'records_invalid', [{ path: '/records/1/berth', code: 'key_too_long' }, { path: '/records/2/price', code: 'subjects_past_bound' }]], JSON.stringify(reply.body));
    assert.ok(!JSON.stringify(reply.body).includes('quiet') && !SEVENTEEN.some((name) => JSON.stringify(reply.body).includes(name)), 'no value in the refusal');
    const step = (reply.body as { nextStep?: string }).nextStep ?? '';
    assert.ok(step.includes(`where one is key_too_long, shorten the values of the type's unit key, ${MAX_UNIT_KEY_OCTETS.toLocaleString('en-US')} bytes at most once masked;`), step);
    assert.ok(step.includes(`where one is subjects_past_bound, name ${MAX_SUBJECTS} persons at most as whose that value is;`), step);
    assert.equal(await jobs(), before, 'no job');
    const written = await typedWrite(world, session, type, [fine]);
    assert.equal(written.status, 202, JSON.stringify(written.body));
    const worker = await world.worker(t);
    await worker.ended(3);
    const [kept] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memories WHERE type_id = ${type.id}`;
    assert.equal(kept!.n, 1, 'the control: sixteen persons a value holds, its record written');
});

// @lesson -- red with a record's number rendered for its masking with its sign against its digits (packages/masker-wire, typed.ts, renderedParts),
// a number held unsafely admitted (valueHolds, numberDigits), or a value its masking left as rendered taken for masked (ingestMask.ts, maskedRecords):
// a card's number written negative stood in clear in the core, and a plain negative number came back as text.
test('@lesson a record\'s number masked as its digits, its sign apart and kept: a card\'s number, negative or not, nowhere in clear in the core; a plain one kept; one held unsafely or written as text 400 records_invalid by its path', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    const card = 4111111111111111;
    const reply = await typedWrite(world, session, type, [{ berth: 'Berth 1', price: 'EUR 10.00', nights: -card }, { berth: 'Berth 2', price: 'EUR 11.00', nights: card },
        { berth: 'Berth 3', price: 'EUR 12.00', nights: -5 }]);
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const worker = await world.worker(t);
    await worker.ended(3);
    const rows = await world.h.scratch.sql<Array<{ nights: string; content: string }>>`SELECT extracted_fields ->> 'nights' AS nights, content FROM core.memories
        ORDER BY extracted_fields ->> 'berth'`;
    assert.deepEqual(rows.map((r) => r.nights.replace(/\[CARD_[^\]]+\]/u, '[CARD]')), ['- [CARD]', '[CARD]', '-5'], JSON.stringify(rows));
    assert.ok(rows[2]!.content.includes('nights: - 5'), 'its sign apart in the record\'s lines, as its masking read it');
    assert.deepEqual(await world.holding(String(card)), [], 'the card\'s digits nowhere in clear');
    const refused = await typedWrite(world, session, type, [{ berth: 'Berth 4', price: 'EUR 13.00', nights: 1e21 }, { berth: 'Berth 5', price: 'EUR 14.00', nights: 2 ** 53 },
        { berth: 'Berth 6', price: 'EUR 15.00', nights: 1e-7 }, { berth: 'Berth 7', price: 'EUR 16.00', nights: String(card) }]);
    assert.deepEqual([refused.status, (refused.body as { code?: string }).code, (refused.body as { issues?: unknown }).issues], [400, 'records_invalid',
        [0, 1, 2, 3].map((i) => ({ path: `/records/${i}/nights`, code: 'kind' }))], JSON.stringify(refused.body));
});

// @lesson -- red with a card's run kept from starting after a sign (services/masker/src/detectors/card.ts, RUN): a card written signed in a
// record's text, a list's item or a text default stood in clear in the core, in its records, its passages and its catalog.
test('@lesson a card\'s number written signed in a record\'s text or a list\'s item is masked as any card, nowhere in clear in the core; one in a text default refuses the declaration by its path', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    const card = '4111111111111111';
    const reply = await typedWrite(world, session, type, [{ berth: 'Berth 1', price: 'EUR 10.00', currency_note: `-${card}` },
        { berth: 'Berth 2', price: 'EUR 11.00', berths: [`+${card}`, `\u2013${card}`] }]);
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const worker = await world.worker(t);
    await worker.ended(3);
    assert.deepEqual(await world.holding(card), [], 'its digits nowhere in clear');
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    const refused = await world.proven(bearer, `/v1/projects/${PROJECT}/types`, {
        name: 'signed_note', description: 'A note on a berth.', unitKey: ['berth'], subject: [['berth']], succession: 'state',
        fields: [{ name: 'berth', type: 'string', description: 'The berth.', required: true }, { name: 'note', type: 'string', description: 'A note.', required: false, default: `-${card}` }],
    });
    assert.deepEqual([refused.status, (JSON.parse(refused.text) as { issues?: unknown }).issues], [422, [held('/fields/1/default', `-${card}`, 'CARD', card)]], refused.text);
});

// @lesson -- red with the header's selector held to its payload's by its version alone (services/masker/src/envelope/admission.ts): a write
// asked again under another type's id of the same version, its body and its fingerprint its first's, is answered as its first, repeated.
test('@lesson a payload whose type is not its header\'s selector -- on its first asking, or asked again with the header\'s id alone changed --, or a selector with no typed payload, or a typed payload with none: 400 selector_mismatch, nothing written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    const other = await declared(world, 'berth_other');
    const cases = [
        await typedWrite(world, session, type, RECORDS, { typed: { type, records: RECORDS, selector: `${other.id}@1` } }),
        await typedWrite(world, session, type, RECORDS, { typed: { type, records: RECORDS, selector: `${type.id}@2` } }),
    ];
    const text = await world.ingest(session, 'A note.', {});
    assert.equal(text.status, 202, 'the control: a text with no selector');
    const idempotencyKey = randomUUID();
    const plain = await world.post({
        bearer: session.bearer, envelope: await world.seal(session.bearer, { memoryId: newMemoryId(), content: 'A note.' }, { idempotencyKey, selector: `${type.id}@1` }),
        idempotencyKey, key: session.key,
    });
    // The header names the selector's version, the one the core reads: a payload of another type is the masker's to refuse.
    assert.deepEqual(cases.map((r) => [r.status, (r.body as { code?: string }).code]), [[400, 'selector_mismatch'], [404, 'type_not_found']]);
    assert.deepEqual([plain.status, (plain.body as { code?: string }).code], [400, 'selector_mismatch']);
    // Asked again, its body and its key its first's, the header naming another type of the same version: refused, never the first's job.
    const asked = { memoryId: newMemoryId(), idempotencyKey: randomUUID() };
    const first = await typedWrite(world, session, type, RECORDS, asked);
    assert.equal(first.status, 202, JSON.stringify(first.body));
    const renamed = await typedWrite(world, session, type, RECORDS, { ...asked, typed: { type, records: RECORDS, selector: `${other.id}@1` } });
    assert.deepEqual([renamed.status, (renamed.body as { code?: string }).code], [400, 'selector_mismatch'], JSON.stringify(renamed.body));
});

test('@lesson a typed write asked again after its version closed: the same 202, its job, matched by its fingerprint', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    const memoryId = newMemoryId();
    const idempotencyKey = randomUUID();
    const first = await typedWrite(world, session, type, RECORDS, { memoryId, idempotencyKey });
    assert.equal(first.status, 202, JSON.stringify(first.body));
    await world.h.scratch.sql`UPDATE core.record_types SET state = 'closed' WHERE type_id = ${type.id}`;
    const again = await typedWrite(world, session, type, RECORDS, { memoryId, idempotencyKey });
    assert.deepEqual([again.status, (again.body as { repeated?: boolean }).repeated, (again.body as { jobId?: string }).jobId], [202, true, (first.body as { jobId: string }).jobId]);
    const fresh = await typedWrite(world, session, type, RECORDS);
    assert.deepEqual([fresh.status, (fresh.body as { code?: string }).code], [409, 'type_closed'], 'the control: a new write is refused');
});

/** A request's statements on the server's log and its round trips and connections on the relay, and the masker's calls. */
async function costOf(world: SealedWorld, send: () => Promise<unknown>) {
    const relay = world.h.relay!;
    const before = relay.counts();
    world.h.log.clear();
    const calls = { ...world.calls };
    await send();
    const after = relay.counts();
    const statements = world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
    return { connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips, statements: statements.length, mask: world.calls.mask - calls.mask, texts: statements };
}

// @lesson -- red with the job an operation names read again by every column that asks for it (sealedIngestFacts.ts, namedJob): the first
// statement probed the operation's unique index once a column, five times and more.
test('@lesson a typed write costs a write: 2 statements, 4 round trips and one masker call, its version read in the first by its unique index, the job its operation names once', WAITS, async (t: TestContext) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const type = await declared(world, 'berth_quote');
    assert.equal((await typedWrite(world, session, type)).status, 202);
    const cost = await costOf(world, () => typedWrite(world, session, type));
    assert.deepEqual({ ...cost, texts: undefined }, { connections: 0, roundTrips: 4, statements: 2, mask: 1, texts: undefined }, cost.texts.join('\n---\n'));
    assert.match(cost.texts[0]!, /core\.record_types t WHERE t\.project_id = .* AND t\.type_id = .* AND t\.version = /su, 'the version read in the first statement');
    // The job its operation names read once, a lateral of the first statement, its absence what the ticket, the version and the copies read.
    assert.equal(cost.texts[0]!.match(/from "?core"?\."?ingest_jobs"?/giu)?.length, 1, 'the job read once');
});
