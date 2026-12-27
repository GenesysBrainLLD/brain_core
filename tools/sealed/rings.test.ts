// What holds of a unit two statements of which take each other's place (services/core/db/unit_front.sql), on the real path: three ordinary
// writes of one member -- a bulletin that sets a gate right as open, a later one that sets it right as shut, open being wrong, and one dated
// before both that replaces the second as wrong and says sold -- read by another member through each door that says what holds: the records
// tool, a unit's history, a search and an answer. Neither open nor sold proves the other wrong, so both stand; what the third replaced does not.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey, openReply } from '../../packages/client/src/index.ts';
import { toolOperationId, type OpenedToolName } from '../../packages/masker-wire/src/index.ts';
import { directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt, type Outcome } from '../../packages/model-client/src/testing/transport.ts';
import { ORIGIN, rows } from '../../services/core/src/http/testing/harness.ts';
import { STAGE_BRIEF } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { worldStageAnswer } from './testing/worker.ts';
import { PROJECT, SPACE, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const GATE = {
    name: 'gate', description: 'A gate of a basin and how it stands.', unitKey: ['gate'], subject: [['gate']], succession: 'state', commonOrder: true,
    fields: [
        { name: 'gate', type: 'string', description: 'The gate, by its mark.', required: true },
        { name: 'stands', type: 'string', description: 'How it stands.', required: false },
    ],
};
type Bulletin = { readonly text: string; readonly stands: string; readonly issued: number; readonly period?: readonly [number, number]; readonly mark?: { readonly wrong: string | null } };
const [OPEN, SHUT, SOLD]: readonly Bulletin[] = [
    { text: 'The first bulletin: gate G-1 stands open for the season.', stands: 'open', issued: -80, period: [-110, 20], mark: { wrong: null } },
    { text: 'The second bulletin, an error put right: gate G-1 stands shut, not open.', stands: 'shut', issued: -60, mark: { wrong: 'open' } },
    { text: 'The third bulletin: gate G-1 is sold.', stands: 'sold', issued: -90 },
];

type Asker = Awaited<ReturnType<SealedWorld['signIn']>>;

/** A tool's reply to `asker`, 200 and opened under the call's own reply key: its data. */
async function toolReply(world: SealedWorld, asker: Asker, tool: OpenedToolName, payload: unknown): Promise<Record<string, unknown>> {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(asker.bearer, payload, { operation: tool, idempotencyKey: undefined, replyKey: replyKey.publicJwk });
    const target = toolTarget(tool);
    const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target });
    const answer = await world.post({ bearer: asker.bearer, envelope, proof, target, idempotencyKey: null });
    assert.equal(answer.status, 200, `${tool}: ${JSON.stringify(answer.body)}`);
    const reply = await openReply(JSON.stringify(answer.body), { replyKey, operationId: toolOperationId(tool), proof });
    assert.ok(reply.ok, JSON.stringify(reply));
    return (JSON.parse(new TextDecoder().decode(reply.plaintext)) as { readonly data: Record<string, unknown> }).data;
}

/** The world with the three bulletins written, each through the route and its stages: their documents, and the member who reads. */
async function written(t: TestContext) {
    const world = await sealedWorld(t);
    const day = (n: number) => new Date(world.h.clock.now() + n * 86_400_000).toISOString().slice(0, 10);
    /** The stages: a bulletin's brief says its day and its period, its record how the gate stands; any other page the world's. */
    const stages = (sent: Attempt): Outcome | undefined => {
        const said = [OPEN, SHUT, SOLD].find((b) => sent.prompt.includes(b!.text));
        if (said === undefined) return worldStageAnswer(sent);
        if (sent.purpose === 'brief') return { text: JSON.stringify({ ...STAGE_BRIEF, issued: day(said.issued),
            period: said.period === undefined ? null : { from: day(said.period[0]), to: day(said.period[1]), label: 'the season' } }) };
        if (sent.purpose === 'schema') return { text: JSON.stringify({ use: [GATE.name], create: [] }) };
        if (sent.purpose !== 'extraction') return worldStageAnswer(sent);
        return { text: JSON.stringify({ passages: [], records: [{ type: GATE.name, fields: { gate: 'G-1', stands: said.stands }, participants: [], statement: said.text, evidence: '', passage: 1,
            event: { from: null, to: null, label: null }, attribution: [],
            mark: said.mark === undefined ? { asserts: 'states', fields: null } : { asserts: 'corrects', fields: [{ field: 'stands', wrong: said.mark.wrong }] } }] }) };
    };
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    const declared = await world.proven(bearer, `/v1/projects/${PROJECT}/types`, GATE);
    assert.equal(declared.status, 201, declared.text);
    const worker = await world.worker(t, { models: { transport: providerDouble(stages), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await rows(world.h).member(PROJECT, SPACE, 'another-member');
    const writer = await world.signIn('another-member');
    const put = async (bulletin: Bulletin, over: Parameters<SealedWorld['ingest']>[2] = {}): Promise<string> => {
        const taken = await world.ingest(writer, bulletin.text, { publishToSpace: true, ...over });
        assert.equal(taken.status, 202, JSON.stringify(taken.body));
        await worker.settled();
        return taken.body.documentId!;
    };
    const open = await put(OPEN!);
    const shut = await put(SHUT!);
    const sold = await put(SOLD!, { replaces: { document: shut, version: 1, because: 'wrong' } });
    return { world, open, shut, sold, member: await world.signIn() };
}

// @lesson -- red with the walk of what takes a gone statement's place that follows a ring round: each read of the unit runs into its statement's
// 20 seconds and is refused, `503 unavailable`.
test('@lesson three ordinary writes two of which take each other\'s place: every door that says what holds answers, both values shown and the replaced one behind', WAITS, async (t) => {
    const { world, open, shut, sold, member } = await written(t);

    const read = await toolReply(world, member, 'records', { spaces: [SPACE], type: GATE.name }) as { readonly rows: ReadonlyArray<{
        readonly front: { readonly stands: ReadonlyArray<{ readonly value: string }> }; readonly undecided: unknown; readonly corrected: { readonly count: number; readonly newest: ReadonlyArray<readonly string[]> } }> };
    const [unit, ...rest] = read.rows;
    assert.deepEqual([unit!.front.stands.map((v) => v.value), unit!.undecided, unit!.corrected.count, rest.length], [['open', 'sold'], ['stands'], 1, 0], 'one unit, its two values undecided');

    const history = await toolReply(world, member, 'unit_history', { spaces: [SPACE], record: [SPACE, unit!.corrected.newest[0]![1]] }) as { readonly rows: ReadonlyArray<{
        readonly document: string; readonly standing: string; readonly closed_by?: { readonly document: string }; readonly undecided?: ReadonlyArray<{ readonly value: string; readonly document: string }> }> };
    assert.deepEqual(history.rows.map((r) => [r.document, r.standing, r.closed_by?.document, r.undecided?.map((u) => [u.value, u.document])]),
        [[shut, 'corrected', sold, undefined], [open, 'front', undefined, [['sold', sold]]], [sold, 'front', undefined, [['open', open]]]], 'each statement of the unit, latest first');

    let prompt = '';
    world.model.script = (attempt) => { prompt = attempt.prompt; return { text: JSON.stringify(directWritten('The bulletins disagree.', [1])) }; };
    const found = await world.searched(member, { question: 'How does gate G-1 stand?', spaces: [SPACE], want: 'answer' });
    const hits = (found.result as { readonly data: ReadonlyArray<{ readonly documentId: string; readonly displaced: { readonly by: string; readonly now: string } | null;
        readonly undecided: ReadonlyArray<{ readonly value: string; readonly by: string }> }> }).data;
    assert.deepEqual(new Map(hits.map((h) => [h.documentId, [h.displaced?.by ?? null, h.displaced?.now ?? null, h.undecided.map((u) => [u.value, u.by])]])), new Map([
        [open, [null, null, [['sold', sold]]]], [shut, [sold, SOLD!.text, [['open', open]]]], [sold, [null, null, [['open', open]]]]]), 'a search\'s rows');
    const told = prompt.split('\n').filter((line) => line.includes('never held, of gate'));
    assert.equal(told.length, 1, prompt);
    assert.match(told[0]!, new RegExp(`stands "shut"; now undecided: "open", document ${open}, .*; "sold", document ${sold}, `, 'u'), 'what the model is told of the replaced one');
});
