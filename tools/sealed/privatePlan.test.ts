// The opened `private` (services/core/src/answer/private.ts, planTool; services/core/src/http/toolRoute.ts) on the real path: a plan sealed by the client,
// opened by the masker's real server, its clear texts masked and its continuation minted there; its steps run as the agent's computation
// on a register of lots ingested through the sealed route, its steps that depend on a value computed by the masker's plan.compute in one
// call; the reply encrypted for the reply key. Then what the plan holds: steps naming only earlier steps, refusals before any value, public
// steps in clear, the counts the operation publishes, and non-interference -- two maps of other values under the same tags, every reply's
// bytes the same. Every name and figure is invented. Needs a server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { OPENED_TOOLS, PLAN_MOST_STEPS, PLAN_MOST_TEXTS, toolOperationId, type PlanComputeRequest, type ToolMaskAnswer } from '../../packages/masker-wire/src/index.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { searchWorld } from '../../services/core/src/repositories/testing/searchWorld.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { dictionariesOf, otherValues, useDictionaries } from './testing/otherValues.ts';
import { documentOf } from './testing/toolRows.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';
import { payloadIssue, placeLogged } from '../../packages/surface/src/payloadForms.ts';

const WAITS = { timeout: 180_000 };
const NAME = 'Ilvana Torsk';
const SHUT = 'space-shut';
const SHUT_DOC = `doc_${'2'.repeat(32)}`;
/** The register's two editions, each a page: amounts the detectors take, a plain number, a negative in brackets. */
const EDITIONS = [
    ['The register of lots of the year.', 'Lot | Buyer | Value', 'Lot 1 | Quarry Hall | $100.00', 'Lot 2 | Quarry Hall | $900.00',
        'Lot 3 | Quarry Hall | $250.00', 'Lot 4 | Quarry Hall | 1,250'].join('\n'),
    ['The register of the next year.', 'Lot | Buyer | Amount', 'Lot 3 | Quarry Hall | $40.00', 'Lot 5 | Quarry Hall | ($75.00)',
        'Lot 6 | Quarry Hall | $3,000.00'].join('\n'),
];
const VALUES = { value: ['Value', 'Amount'] };

type Session = { readonly bearer: string; readonly key: KeyHeld };
type Reply = { readonly steps: ReadonlyArray<Record<string, unknown>>; readonly note: string } | { readonly error: string };

/** The register ingested and committed by the worker; a session of the Space's member. */
async function withTheRegister(t: TestContext) {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    const session = await world.signIn();
    for (const page of EDITIONS) assert.equal((await world.ingest(session, page)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3 * EDITIONS.length);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    return { world, session };
}

/** A plan sealed for the masker with a new reply key, posted on its route: the answer, and the reply's plaintext where it is one. */
async function planned(world: SealedWorld, session: Session, payload: unknown) {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(session.bearer, payload, { operation: 'private' as never, idempotencyKey: undefined, replyKey: replyKey.publicJwk as never });
    const target = toolTarget('private');
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target });
    const answer = await world.post({ bearer: session.bearer, envelope, proof, target, idempotencyKey: null });
    if (answer.status !== 200) return { answer, plaintext: null, reply: null };
    const opened = await openReply(JSON.stringify(answer.body), { replyKey, operationId: toolOperationId('private'), proof });
    assert.ok(opened.ok, JSON.stringify(opened));
    const plaintext = new TextDecoder().decode(opened.plaintext);
    return { answer, plaintext, reply: (JSON.parse(plaintext) as { data: Reply }).data };
}

/** A plan's reply, 200 and opened: its steps. */
async function stepsOf(world: SealedWorld, session: Session, steps: readonly unknown[]) {
    const { answer, reply } = await planned(world, session, { spaces: [SPACE], steps });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.ok(reply !== null && 'steps' in reply, JSON.stringify(reply));
    return reply.steps;
}

/** The statements the server's log holds since its last clear, the driver's reads of the types aside. */
const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));

/** The plan the lessons chain: the lots past 500 selected on a value, counted, compared, and a sum of plain numbers. */
const CHAIN = [
    { op: 'filter', rows: VALUES, cmp: 'gt', threshold: '500' },
    { op: 'count', rows: { step: 1 } },
    { op: 'compare', a: { step: 2 }, cmp: 'gt', b: 1 },
    { op: 'sum', values: [1, '2'] },
    { op: 'top', rows: { step: 1 }, n: 1 },
    { op: 'sum', rows: { step: 5 } },
    { op: 'choose', condition: { step: 3 }, when_true: { step: 2 }, when_false: { step: 6 } },
];

// @lesson -- red with one computation call a step (services/core/src/answer/private.ts, planTool): it holds that a plan's steps that depend on a value
// are computed in one call of the masker, each answered its handle, its kind and its size, a public step in clear beside them.
test('@lesson a plan of chained steps in one call: each step that depends on a value its handle, kind and size, computed in one call of the masker; a public step in clear', WAITS, async (t) => {
    const { world, session } = await withTheRegister(t);
    const before = { ...world.calls };
    const steps = await stepsOf(world, session, CHAIN);
    assert.deepEqual(steps.map((s) => [s.step, s.kind ?? null, s.of ?? null, typeof s.result === 'string' ? 'handle' : 'value' in s ? s.value : null]), [
        [1, 'rows', 7, 'handle'], [2, 'number', 7, 'handle'], [3, 'boolean', 2, 'handle'], [4, null, null, 3], [5, 'rows', 7, 'handle'], [6, 'number', 7, 'handle'],
        [7, 'number', 7, 'handle'],
    ]);
    const handles = steps.flatMap((s) => (typeof s.result === 'string' ? [s.result] : []));
    assert.ok(handles.every((h) => /^\[RESULT_[0-9a-f]{16}_[1-7]\]$/.test(h)) && new Set(handles.map((h) => h.slice(8, 24))).size === 1, JSON.stringify(handles));
    assert.deepEqual([world.calls.plan - before.plan, world.calls.compute - before.compute, world.calls.tool - before.tool], [1, 0, 1], 'one opening, one computation');
    assert.equal(world.answers.at(-1)?.outcome?.maskerCalls, 2);
});

// @lesson -- red with a step's earlier step read as written (packages/masker-wire/src/plan.ts, planFault): it holds that a step names an
// earlier step by its number alone -- never a handle, never itself or a later step --, refused by the masker before the core reads a row.
test('@lesson a step names only steps before it: a handle, a step\'s own number or a later one refused by the masker before any statement past the gate and any computation; a handle another call gave, refused too', WAITS, async (t) => {
    const { world, session } = await withTheRegister(t);
    const handle = (await stepsOf(world, session, [{ op: 'sum', rows: VALUES }]))[0]!.result as string;
    const before = { ...world.calls };
    for (const [what, steps, path] of [
        ['a handle another call gave', [{ op: 'sum', values: [handle, '1'] }], '/steps/0/values/0'],
        ['a handle as rows', [{ op: 'count', rows: handle }], '/steps/0/rows'],
        ['its own number', [{ op: 'sum', values: [{ step: 1 }, '1'] }], '/steps/0/values/0'],
        ['a later step', [{ op: 'sum', values: [{ step: 2 }, '1'] }, { op: 'sum', values: ['1', '2'] }], '/steps/0/values/0'],
        ['a choice on a later step', [{ op: 'compare', a: '1', cmp: 'gt', b: '2' }, { op: 'choose', condition: { step: 1 }, when_true: { step: 3 }, when_false: { step: 1 } }, { op: 'sum', values: ['1'] }], '/steps/1/when_true'],
    ] as const) {
        world.h.log.clear();
        const { answer } = await planned(world, session, { spaces: [SPACE], steps });
        const issue = payloadIssue('private', { path, code: 'payload_invalid' })!;
        assert.deepEqual([answer.status, answer.body.code, answer.body.issues, answer.outcome], [400, 'envelope_invalid', [issue], { refusal: 'payload_invalid', place: placeLogged(issue) }], what);
        assert.ok(statements(world).length <= 2, `${what}: ${statements(world).length} statements, the gate's and the view's summary at most`);
    }
    assert.deepEqual([world.calls.plan, world.calls.compute], [before.plan, before.compute], 'no computation');
});

// @lesson -- red with a plan's ids, labels, columns' names or cells' texts handed on as written (services/masker/src/calls/toolMask.ts): it
// holds that a name an outside agent writes in clear in a plan reaches the core as its tag, and that nothing of it stands in the stores.
test('@lesson a plan\'s clear words masked at its opening: a name in a listed row\'s id and label, a column\'s name and a cell\'s text reaches the core as its tag', WAITS, async (t) => {
    const { world, session } = await withTheRegister(t);
    const seen: Array<{ answer: ToolMaskAnswer }> = [];
    world.hooks.onTool = (_request, answer) => { seen.push({ answer }); };
    const steps = await stepsOf(world, session, [
        { op: 'sum', rows: [{ id: NAME, label: `paid by ${NAME}`, value: '5' }, { id: 'b', label: '', value: '7' }] },
        { op: 'count', rows: { cell: { [NAME]: NAME }, value: NAME, label: [NAME, 1] } },
    ]);
    assert.deepEqual(steps.map((s) => s.value), [12, 0], 'public: a sum of plain numbers, and no line under a column of that name');
    const handed = JSON.stringify(seen.at(-1)!.answer);
    assert.ok(!handed.includes('Ilvana') && !handed.includes('Torsk'), handed);
    assert.equal((handed.match(/\[PERSON_[0-9a-f]{16}\]/g) ?? []).length, 6, 'the id, the label, the column, the cell\'s text, the value\'s column and a label\'s');
    assert.equal(seen.at(-1)!.answer.counts.texts, 7, 'the six, and the second row\'s id');
    for (const word of [NAME, ...NAME.split(' ')]) assert.deepEqual(await world.holding(word), [], word);
});

// @lesson -- red with a public step sent to the masker (services/core/src/answer/private.ts, planTool): it holds that a plan of plain numbers and of
// counts of a table's lines is answered in clear, its opening the masker's one call.
test('@lesson public steps answered in clear, no call of the masker past the opening: plain numbers, a count of lines, a selection of listed plain rows', WAITS, async (t) => {
    const { world, session } = await withTheRegister(t);
    const before = { ...world.calls };
    const steps = await stepsOf(world, session, [
        { op: 'sum', values: [3, '4.5'] }, { op: 'count', rows: { contains: 'Lot' } }, { op: 'ratio', values: [{ step: 1 }, 3] },
        { op: 'filter', rows: [{ id: 'a', label: 'a', value: '1' }, { id: 'b', label: 'b', value: '9' }], cmp: 'gt', threshold: 5 }, { op: 'count', rows: { step: 4 } },
    ]);
    assert.deepEqual(steps.map((s) => [s.public, 'value' in s ? s.value : s.rows]), [[true, 7.5], [true, 7], [true, 2.5], [true, [{ id: 'b', label: 'b', value: '9' }]], [true, 1]]);
    assert.deepEqual([world.calls.plan - before.plan, world.calls.compute - before.compute], [0, 0]);
    assert.equal(world.answers.at(-1)?.outcome?.maskerCalls, 1);
});

// @lesson -- red with the documents' check skipped for a step's lines, or a plan's cap raised (plan.ts, private.ts; planFault): it holds that
// a document the reader may not read, a tag no write it may read holds, too many steps, rows or lines are refused before any computation.
test('@lesson the read rule and the caps before any value: a document of a Space the reader may not read, a tag no readable write holds, a 2,001st line, a 17th step, a 2,001st listed row, a text in clear past the most', WAITS, async (t) => {
    const { world, session } = await withTheRegister(t);
    await searchWorld(world.h.scratch).space(PROJECT, SHUT);
    await documentOf(world, PROJECT, { id: SHUT_DOC, space: SHUT, owner: 'owner', passages: [{ page: 1, table: [['Lot', 'Value'], ['Lot 9', '$5.00']] }], records: [] });
    const big = `doc_${'3'.repeat(32)}`;
    await documentOf(world, PROJECT, {
        id: big, space: SPACE, owner: 'owner', records: [],
        passages: [{ page: 1, table: [['N', 'Value'], ...Array.from({ length: 2_001 }, (_, i) => [String(i + 1), '1'])] }],
    });
    const before = { ...world.calls };
    for (const [what, steps, said] of [
        ['a document the reader may not read', [{ op: 'sum', rows: { doc: SHUT_DOC, value: 'Value' } }], /^step 1: "doc" names no document this reader may read: give each document's id as a search's row or a tool's reply names it$/],
        ['a tag no readable write holds', [{ op: 'sum', values: ['1', `[AMOUNT_${'f'.repeat(16)}_1]`] }], /^step 1: "values" at place 1, from 0, holds a tag that stands in nothing this reader may read$/],
        ['the 2,001st line', [{ op: 'sum', rows: { doc: big, value: 'Value' } }], /^step 1: the lines of "rows" are 2,001, past the 2,000 a computation reads/],
    ] as const) {
        const { answer, reply } = await planned(world, session, { spaces: [SPACE], steps });
        assert.equal(answer.status, 200, what);
        assert.match((reply as { error: string }).error, said, what);
        assert.ok(!(reply as { error: string }).error.includes('AMOUNT_'), `${what}: no tag as written`);
    }
    for (const [what, steps, place] of [
        ['a 17th step', Array.from({ length: 17 }, () => ({ op: 'sum', values: ['1', '2'] })), '/steps'],
        ['a 2,001st listed row', [{ op: 'sum', rows: Array.from({ length: 2_001 }, (_, i) => ({ id: `r${i}`, label: '', value: '1' })) }], '/steps/*/rows'],
    ] as const) {
        const { answer } = await planned(world, session, { spaces: [SPACE], steps });
        assert.deepEqual([answer.status, answer.outcome], [400, { refusal: 'payload_invalid', place }], what);
    }
    assert.deepEqual([world.calls.plan, world.calls.compute], [before.plan, before.compute], 'no computation');
    // The texts in clear a plan holds at most, each a row's id or label: past them the masker refuses the call, before the core reads a row.
    const rows = (n: number) => [{ op: 'count', rows: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, label: `lot ${i}`, value: '1' })) }];
    const over = await planned(world, session, { spaces: [SPACE], steps: rows(PLAN_MOST_TEXTS / 2 + 1) });
    assert.deepEqual([over.answer.status, over.answer.body.code], [413, 'content_too_long']);
    assert.deepEqual([world.calls.plan, world.calls.compute], [before.plan, before.compute], 'no computation');
    // The controls at the caps: 16 steps, the most the operation publishes, and the most texts in clear.
    assert.equal(PLAN_MOST_STEPS, 16);
    assert.equal((await stepsOf(world, session, Array.from({ length: 16 }, () => ({ op: 'sum', values: ['1', '2'] })))).length, 16);
    assert.equal((await stepsOf(world, session, rows(PLAN_MOST_TEXTS / 2)))[0]!.value, PLAN_MOST_TEXTS / 2);
});

// @lesson -- red with a plan run before its Spaces are decided (services/core/src/http/toolRoute.ts): it holds that a plan naming a Space the
// reader may not read is refused by its position, its continuation presented to nothing and nothing of it computed.
test('@lesson a plan naming a Space the reader may not read is refused from the first statement alone, by its position and never its name: no computation, its continuation presented to nothing; a plan over the reader\'s two Spaces runs', WAITS, async (t) => {
    const { world, session } = await withTheRegister(t);
    const [two, absent] = [spaceIdOf('two'), spaceIdOf('absent')];
    await searchWorld(world.h.scratch).space(PROJECT, two);
    await searchWorld(world.h.scratch).member(PROJECT, two, SUBJECT);
    const seen: ToolMaskAnswer[] = [];
    world.hooks.onTool = (_request, answer) => { seen.push(answer); };
    const snake = 'ilvana_torsk';
    // The reader's view's summary kept, so that the refusal counts the first statement alone.
    await stepsOf(world, session, [{ op: 'sum', values: ['1', '2'] }]);
    const before = { ...world.calls };
    world.h.log.clear();
    const { answer } = await planned(world, session, { spaces: [SPACE, absent], steps: CHAIN });
    assert.deepEqual([answer.status, answer.body.code, (answer.body as Record<string, unknown>).spacePositions], [403, 'not_a_member', [1]], JSON.stringify(answer.body));
    assert.deepEqual([seen.at(-1)!.spaces, seen.at(-1)!.unknown], [[SPACE, absent], []], 'the Spaces its payload names, answered for the core to decide');
    assert.deepEqual([statements(world).length, world.calls.plan - before.plan, world.calls.compute - before.compute], [1, 0, 0]);
    assert.ok(!JSON.stringify([answer, world.h.log.statements(), world.h.log.details()]).includes(absent), 'no word of the Space in a statement, its parameters or the answer');
    // A person's name where a Space's id goes: the masker's reader refuses it, and nothing of it is said or kept.
    const named = await planned(world, session, { spaces: [SPACE, snake], steps: CHAIN });
    assert.deepEqual([named.answer.status, named.answer.body.code, named.answer.outcome], [400, 'envelope_invalid', { refusal: 'payload_invalid', place: '/spaces/*' }], JSON.stringify(named.answer.body));
    assert.ok(!JSON.stringify([named.answer, world.h.log.statements(), world.h.log.details()]).includes(snake), 'no word of the name in a statement, its parameters or the answer');
    assert.deepEqual(await world.holding(snake), []);
    assert.deepEqual([world.calls.plan - before.plan, world.calls.compute - before.compute], [0, 0], 'no computation');
    // The control: a plan over the reader's two Spaces, the second its own, runs.
    const both = await planned(world, session, { spaces: [SPACE, two], steps: [{ op: 'count', rows: { contains: 'Lot' } }] });
    assert.equal(both.answer.status, 200, JSON.stringify(both.answer.body));
    assert.ok(both.reply !== null && 'steps' in both.reply, JSON.stringify(both.reply));
    assert.deepEqual([seen.at(-1)!.spaces, both.reply.steps[0]!.value], [[SPACE, two], 7]);
});

// @lesson -- red with a step's size taken from what its selection keeps (services/masker/src/calls/planCompute.ts): it holds that what a plan
// answers depends on the steps' forms alone, never on a value under a tag, however long.
test('@lesson non-interference through the opened plan: two maps of other values under the same tags, of very different lengths, one at its family\'s cap and one past it, give the same reply\'s bytes for every operation', WAITS, async (t) => {
    const { world, session } = await withTheRegister(t);
    const plan = [
        ...CHAIN, { op: 'sum', rows: VALUES }, { op: 'mean', rows: { value: -1 } }, { op: 'argmax', rows: { ...VALUES, distinct: 'Lot' } },
        { op: 'bottom', rows: VALUES, n: 2 }, { op: 'sort', rows: { step: 1 }, order: 'desc' }, { op: 'match', left: { value: 'Value' }, right: { value: 'Amount' } },
        { op: 'difference', values: [{ step: 8 }, { step: 6 }] }, { op: 'percent_change', values: [{ step: 6 }, { step: 8 }] }, { op: 'abs', values: [{ step: 14 }] },
    ];
    let computed: PlanComputeRequest | null = null;
    world.hooks.onPlan = (request) => { computed = request; };
    const replies: string[] = [];
    const ingested = await dictionariesOf(world);
    // The amounts' cap is 64 bytes: the second value stands at it, the third past it, held as too_long.
    for (const values of [null, ['$1.00', `$${'9'.repeat(60)}.00`, `$${'9'.repeat(61)}.00`, '(£2.5 million)', 'no figure at all', '$0.00', '$12%', '$7.50']]) {
        await useDictionaries(world, values === null ? ingested : await otherValues(world, values));
        const { answer, plaintext } = await planned(world, session, { spaces: [SPACE], steps: plan });
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        replies.push(plaintext!.replace(/RESULT_[0-9a-f]{16}_/g, 'RESULT_'));
    }
    assert.equal(replies[0], replies[1]);
    assert.ok(computed !== null && (computed as PlanComputeRequest).steps.length >= 12, 'the masker computed the plan\'s steps that depend on a value');
    assert.ok(!replies[0]!.includes('"sealed"'), replies[0]);
});

// @lesson -- red with a statement more than private publishes (packages/masker-wire/src/tools.ts, roundTrips): it holds that what a plan
// costs on the socket is what its operation declares, a unit's lines read by the rule of proof inside the lines' one statement.
test('@lesson a plan\'s cost on the socket is what its operation publishes: the facts\' statement, 1 a step\'s lines, a unit asked or none, and 1 more for their documents, 1 for the writes, 2 round trips each; the opening, and one call more for the steps that depend on a value', WAITS, async (t) => {
    const { world, session } = await withTheRegister(t);
    const relay = world.h.relay!;
    const [doc] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents ORDER BY document_id LIMIT 1`;
    const counted = async (steps: readonly unknown[]) => {
        const before = relay.counts();
        const calls = world.calls.tool + world.calls.plan;
        world.h.log.clear();
        const { answer } = await planned(world, session, { spaces: [SPACE], steps });
        return { status: answer.status, statements: statements(world).length, roundTrips: relay.counts().roundTrips - before.roundTrips, maskerCalls: world.calls.tool + world.calls.plan - calls };
    };
    await counted([{ op: 'sum', values: ['1', '2'] }]);
    assert.deepEqual({
        public: await counted([{ op: 'sum', values: ['1', '2'] }]),
        lines: await counted([{ op: 'count', rows: { contains: 'Lot' } }]),
        unit: await counted([{ op: 'count', rows: { contains: 'Lot', distinct: 'Lot' } }]),
        documents: await counted([{ op: 'count', rows: { doc: doc!.document_id } }]),
        value: await counted([{ op: 'sum', rows: VALUES }]),
        chain: await counted(CHAIN),
    }, {
        public: { status: 200, statements: 1, roundTrips: 2, maskerCalls: 1 },
        lines: { status: 200, statements: 2, roundTrips: 4, maskerCalls: 1 },
        unit: { status: 200, statements: 2, roundTrips: 4, maskerCalls: 1 },
        documents: { status: 200, statements: 3, roundTrips: 6, maskerCalls: 1 },
        value: { status: 200, statements: 3, roundTrips: 6, maskerCalls: 2 },
        chain: { status: 200, statements: 3, roundTrips: 6, maskerCalls: 2 },
    });
    assert.match(OPENED_TOOLS.private.roundTrips, /1 statement each a step's lines are read, 1 more where they name documents, and 1 for the writes/);
});
