// What a read narrows its rows to, end to end on the real core, masker and tables of the sealed path: `writers` and `source` on the
// search and on each opened tool, alone and together -- `mine` the rows the read reads as the reader's own, an app its agents' rows, a
// source the rows of that source --, by a key that writes and reads in one Space, by a key of the same app that reads there through its
// read cone alone, whose app's rows it reads as published and never as its own, and by a member's session. Every name is invented. Needs a
// server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { toolOperationId, type OpenedToolName } from '../../packages/masker-wire/src/index.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { catalogOf, documentOf } from './testing/toolRows.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';
import { answerWritten, callWritten } from '../../packages/masker-wire/src/testing/steps.ts';

const WAITS = { timeout: 240_000 };
const PERSON = 'Hesper Quillon';
const ner = () => nerDouble({ names: [{ surface: PERSON, category: 'person' }] });
/** A Space of the project the read cone's key writes in, where nothing is written. */
const ELSEWHERE = spaceIdOf('elsewhere');
const MARKER = /MARK[A-Z]{2}/u;

type Asker = { readonly bearer: string; readonly key: KeyHeld };
type Filters = { readonly writers?: readonly string[]; readonly source?: string };

/** The world's readers: a key of app A writing and reading in SPACE, another of app B, a key of A reading SPACE through its read cone alone, a member. */
async function readers(world: SealedWorld) {
    await world.h.scratch.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${ELSEWHERE}, 'Elsewhere')`;
    const appA = await world.newApp();
    const appB = await world.newApp();
    return {
        appA, appB,
        writer: await world.issueKey({ appId: appA, spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['ingest', 'search'] }),
        other: await world.issueKey({ appId: appB, spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['ingest', 'search'] }),
        across: await world.issueKey({ appId: appA, spaceIds: [ELSEWHERE], readSpaceIds: [SPACE], operations: ['search'] }),
        member: await world.signIn(),
    };
}

/** The markers of the rows a text holds, each once, in their order. */
const markersIn = (texts: readonly string[]) => [...new Set(texts.flatMap((text) => text.match(new RegExp(MARKER.source, 'gu')) ?? []))].sort();

/** The world with a page of each writer's, published, its stages committed: app A's document and what it said, app B's said, a member's document. */
async function ingested(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    const { appA, appB, writer, other, across, member } = await readers(world);
    const pages: ReadonlyArray<readonly [Asker, string, Readonly<Record<string, unknown>>]> = [
        [writer, `${PERSON} moored at the Corrow quay MARKAD at noon.`, { publishToSpace: true }],
        [writer, `${PERSON} moored at the Corrow quay MARKAS at noon.`, { publishToSpace: true, source: 'said' }],
        [other, `${PERSON} moored at the Corrow quay MARKBS at noon.`, { publishToSpace: true, source: 'said' }],
        [member, `${PERSON} moored at the Corrow quay MARKMD at noon.`, { publishToSpace: true }],
    ];
    for (const [by, page, over] of pages) assert.equal((await world.ingest(by, page, over)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3 * pages.length);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    return { world, appA, appB, writer, across, member };
}

// @lesson -- red with the search's filters dropped on their way (the masker's payload, payload.ts, readQuestionPayload; its options,
// admission.ts; the core's read, searchRoute.ts, filtersOf): a search narrowed to its own rows reads every writer's.
test('@lesson the search narrows to the writers and the source it names, alone and together: a key\'s own rows and what it said, another app\'s, a member\'s own; through its read cone its app\'s rows are its app\'s, never its own', WAITS, async (t) => {
    const { world, appA, appB, writer, across, member } = await ingested(t);
    const found = async (asker: Asker, filters: Filters) => {
        const { result } = await world.searched(asker, { question: `${PERSON} moored at the Corrow quay`, spaces: [SPACE], ...filters }, 'masked');
        return markersIn((result as { readonly data: ReadonlyArray<{ readonly text: string }> }).data.map((row) => row.text));
    };
    assert.deepEqual(await found(writer, {}), ['MARKAD', 'MARKAS', 'MARKBS', 'MARKMD'], 'none: every writer\'s it reads');
    assert.deepEqual(await found(writer, { writers: ['mine'] }), ['MARKAD', 'MARKAS']);
    assert.deepEqual(await found(writer, { writers: ['mine'], source: 'said' }), ['MARKAS'], 'what it said');
    assert.deepEqual(await found(writer, { writers: [appB] }), ['MARKBS'], 'another app\'s agents');
    assert.deepEqual(await found(writer, { writers: ['mine', appB] }), ['MARKAD', 'MARKAS', 'MARKBS'], 'either');
    assert.deepEqual(await found(writer, { source: 'document' }), ['MARKAD', 'MARKMD']);
    assert.deepEqual(await found(across, {}), ['MARKAD', 'MARKAS', 'MARKBS', 'MARKMD'], 'through its read cone, every published row');
    assert.deepEqual(await found(across, { writers: ['mine'] }), [], 'none its own there');
    assert.deepEqual(await found(across, { writers: [appA] }), ['MARKAD', 'MARKAS'], 'its app\'s, read as published');
    assert.deepEqual(await found(across, { writers: [appA], source: 'said' }), ['MARKAS']);
    assert.deepEqual(await found(member, { writers: ['mine'] }), ['MARKMD'], 'a member\'s own');
});

// @lesson -- red with the answer's read left without the search's filters (searchRoute.ts, serveAnswer's read): the agent's tool reads rows
// the search was narrowed away from.
test('@lesson an answer\'s agent reads under the filters its search names: its tool\'s rows those of the writers and the source named, none other in any prompt', WAITS, async (t) => {
    const { world, writer } = await ingested(t);
    const person = `[PERSON_${world.identityOfName('PERSON', PERSON)}]`;
    let step = 0;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? undefined
        : { text: JSON.stringify(step++ === 0 ? callWritten('entity', { tag: person, list: 'passages' }) : answerWritten('not stated', [], 'unknown')) });
    const { result } = await world.searched(writer, { question: `${PERSON} moored at the Corrow quay`, spaces: [SPACE], want: 'reason', writers: ['mine'], source: 'said' }, 'masked');
    assert.equal((result as { readonly answer?: { readonly want: string } }).answer?.want, 'reason', JSON.stringify(result).slice(0, 300));
    const prompts = world.model.attempts.map((attempt) => attempt.prompt);
    assert.ok(prompts.length >= 2 && prompts[1]!.includes('MARKAS'), 'the tool\'s reply read in the next step');
    assert.deepEqual(markersIn(prompts), ['MARKAS'], 'no other writer\'s row, nor its own document');
});

/** A tool's call sealed with a new reply key, posted with its proof, 200 asserted: its data. */
async function tool(world: SealedWorld, asker: Asker, name: OpenedToolName, payload: Readonly<Record<string, unknown>>): Promise<Readonly<Record<string, unknown>>> {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(asker.bearer, { spaces: [SPACE], ...payload }, { operation: name, idempotencyKey: undefined, replyKey: replyKey.publicJwk });
    const target = toolTarget(name);
    const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target });
    const answer = await world.post({ bearer: asker.bearer, envelope, proof, target, idempotencyKey: null });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const reply = await openReply(JSON.stringify(answer.body), { replyKey, operationId: toolOperationId(name), proof });
    assert.ok(reply.ok, JSON.stringify(reply));
    return (JSON.parse(new TextDecoder().decode(reply.plaintext)) as { readonly data: Record<string, unknown> }).data;
}

// @lesson -- red with a tool's filters dropped on their way (the masker's hold, payload.ts, toolMemberHolds; the core's route, toolRoute.ts,
// which takes them into the read): a tool narrowed to a writer's rows reads every writer's.
test('@lesson each tool narrows to the writers and the source its call names, alone and together, in the statements it makes: entity, records, read, record_search, private; through its read cone a key\'s app\'s rows are never its own', WAITS, async (t: TestContext) => {
    const world = await sealedWorld(t, { ner: ner() });
    await catalogOf(world, PROJECT);
    const { appA, appB, writer, across, member } = await readers(world);
    const person = `[PERSON_${world.identityOfName('PERSON', PERSON)}]`;
    const docs = { AD: [appA, 'app', 'document'], AS: [appA, 'app', 'said'], BS: [appB, 'app', 'said'], MD: [SUBJECT, 'subject', 'document'] } as const;
    const ids = new Map<string, string>();
    // Each writer's record a unit of its own, keyed by the berth its marker names: a records row names its unit by its key's words.
    for (const [n, [marker, [owner, ownerKind, source]]] of Object.entries(docs).entries()) {
        const id = `doc_${String(n + 1).repeat(32)}`;
        ids.set(marker, id);
        await documentOf(world, PROJECT, {
            id, space: SPACE, owner, ownerKind, source,
            passages: [{ page: 1, text: `${person} leased the Corrow berth MARK${marker}.` }, { page: 2, table: [['Berth', 'Lot'], [`Bay MARK${marker}`, '1']] }],
            records: [{ type: 'agreement', statement: `${person} leased the Corrow berth MARK${marker}.`, fields: { object: `berth MARK${marker}` }, participants: [[person, 'tenant']], passage: 1,
                unit: { object: `berth MARK${marker}` } }],
        });
    }
    const texts = (value: unknown) => markersIn([JSON.stringify(value)]);
    const every = ['MARKAD', 'MARKAS', 'MARKBS', 'MARKMD'];
    const cases: ReadonlyArray<readonly [Asker, Filters, readonly string[]]> = [
        [writer, {}, every], [writer, { writers: ['mine'] }, ['MARKAD', 'MARKAS']], [writer, { writers: ['mine'], source: 'said' }, ['MARKAS']],
        [writer, { writers: [appB] }, ['MARKBS']], [writer, { source: 'document' }, ['MARKAD', 'MARKMD']],
        [across, { writers: ['mine'] }, []], [across, { writers: [appA] }, ['MARKAD', 'MARKAS']], [member, { writers: ['mine'] }, ['MARKMD']],
    ];
    for (const [asker, filters, expected] of cases) {
        const at = JSON.stringify(filters);
        assert.deepEqual(texts((await tool(world, asker, 'entity', { tag: person, list: 'passages', ...filters })).passages), expected, `entity ${at}`);
        assert.deepEqual(texts((await tool(world, asker, 'records', { type: 'agreement', ...filters })).rows), expected, `records ${at}`);
        assert.deepEqual(texts((await tool(world, asker, 'record_search', { query: `${PERSON} leased the Corrow berth`, ...filters })).records), expected, `record_search ${at}`);
        const counted = await tool(world, asker, 'private', { steps: [{ op: 'count', rows: { contains: 'Bay' } }], ...filters });
        assert.deepEqual((counted.steps as ReadonlyArray<{ readonly value: unknown }>).map((step) => step.value), [expected.length], `private ${at}`);
        for (const marker of every) {
            const page = await tool(world, asker, 'read', { doc: ids.get(marker.slice(4))!, page: 1, ...filters });
            assert.equal(texts(page).includes(marker), expected.includes(marker), `read ${marker} ${at}: ${JSON.stringify(page).slice(0, 200)}`);
        }
    }
});
