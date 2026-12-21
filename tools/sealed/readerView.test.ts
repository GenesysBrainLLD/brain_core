// The sealed search hands question.mask the reader's view (services/core/src/search/readerView.ts): the vocabulary's summary and the
// known identities of what the read rule lets the reader read, never the project's. Through the real route, the masker's server and the
// worker: a Space the reader may not read, a colleague's private document, an API key's and an owner's view, and the summary kept for
// the view and read again only when a commit moved one of its parts. Every name is invented. Needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import type { QuestionMaskRequest } from '../../packages/masker-wire/src/index.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { insertEpochWrap } from '../../services/core/src/repositories/enclaveWraps.ts';
import { searchWorld } from '../../services/core/src/repositories/testing/searchWorld.ts';
import type { NerPort } from '../../services/masker/src/ner/port.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { SCHEMA_CALLER } from '../../services/core/src/ingest/document/schemaStep.ts';
import { worldStageAnswer } from './testing/worker.ts';
import { PROJECT, SEARCH_TARGET, SPACE, newMemoryId, sealedWorld, type SealedWorld } from './testing/world.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt } from '../../packages/model-client/src/testing/transport.ts';

const WAITS = { timeout: 180_000 };
const NAME = 'Merovia Vensel';
const SPACE_B = spaceIdOf('b');
const OTHER = 'other';

/** A NER port that reads the name, or reads nothing, as a lesson switches it between calls. */
function switchable() {
    const reading = nerDouble({ names: [{ surface: NAME, category: 'person' }] });
    const blind = nerDouble({ names: [] });
    let current: NerPort = blind;
    const port: NerPort = { identity: reading.identity, maxChars: reading.maxChars, detect: (texts, signal) => current.detect(texts, signal) };
    return { port, read: () => { current = reading; }, blind: () => { current = blind; } };
}

type Session = { readonly bearer: string; readonly key: KeyHeld };
type Asked = { readonly status: number; readonly code: string | undefined; readonly rows: string; readonly masked: string | null; readonly handed: QuestionMaskRequest | null };

/** A question sealed, posted and opened: its status, its rows' places and scores, the masked question and what question.mask was handed. */
async function asked(world: SealedWorld, session: Session, payload: unknown): Promise<Asked> {
    let masked: string | null = null;
    let handed: QuestionMaskRequest | null = null;
    world.hooks.onQuestion = (request, answer) => { masked = answer.masked; handed = request; };
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(session.bearer, payload, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk as never });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
    const answer = await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
    if (answer.status !== 200) return { status: answer.status, code: answer.body.code, rows: '', masked, handed };
    const reply = await openReply(JSON.stringify(answer.body), { replyKey, operationId: 'search', proof });
    assert.ok(reply.ok, JSON.stringify(reply));
    const data = (JSON.parse(new TextDecoder().decode(reply.plaintext)) as { data: Array<Record<string, unknown>> }).data;
    return { status: 200, code: undefined, rows: JSON.stringify(data.map((row) => [row.spaceId, row.documentId, row.ordinal, row.score])), masked, handed };
}

/** A Space of the project, `member` its one member, its epoch's key wrapped as the masker minted it. */
async function anotherSpace(world: SealedWorld, spaceId: string, member: string): Promise<void> {
    const rows = searchWorld(world.h.scratch);
    await rows.space(PROJECT, spaceId);
    await rows.member(PROJECT, spaceId, member);
    const wrap = world.masker.custody.mintSpaceEpochKey(PROJECT, spaceId);
    await insertEpochWrap(world.h.database.db, { projectId: PROJECT, clusterId: spaceId, epoch: wrap.counter, keyId: wrap.kid, ciphertext: wrap.blob });
}

/** A write in `spaceId` by `session`, published when asked: 202. */
async function written(world: SealedWorld, session: Session, spaceId: string, content: string, publishToSpace = false): Promise<void> {
    const idempotencyKey = randomUUID();
    const envelope = await world.seal(session.bearer, { memoryId: newMemoryId(), content, ...(publishToSpace ? { publishToSpace } : {}) }, { idempotencyKey, spaces: [spaceId] });
    const answer = await world.post({ bearer: session.bearer, envelope, idempotencyKey, key: session.key, target: `/v1/projects/${PROJECT}/spaces/${spaceId}/memories` });
    assert.equal(answer.status, 202, JSON.stringify(answer.body));
}

const question = { question: `Where is ${NAME}?`, spaces: [SPACE] };
const tagged = /\[PERSON_[0-9a-f]{16}\]/u;

// @lesson -- the route handed the masker the project's summary and known identities, and a page of a Space the reader may not read turned
// the name the reader's own page shows in clear into a held one, the question and its scores with it.
test('@lesson a Space the reader may not read moves neither the masked question nor the rows of the Space it reads', WAITS, async (t) => {
    const ner = switchable();
    const world = await sealedWorld(t, { ner: ner.port });
    const worker = await world.worker(t);
    const reader = await world.signIn();
    ner.blind();
    await written(world, reader, SPACE, `TEST ${NAME} kept the canal ledger of the observatory.`);
    await written(world, reader, SPACE, 'TEST The canal ledger lists the keys of the observatory.');
    await worker.settled();
    ner.read();
    const first = await asked(world, reader, question);
    const again = await asked(world, reader, question);
    assert.equal(first.status, 200);
    assert.deepEqual([again.rows, again.masked], [first.rows, first.masked], 'the control: the same question, the same answer');
    await anotherSpace(world, SPACE_B, OTHER);
    const other = await world.signIn(OTHER);
    await written(world, other, SPACE_B, `TEST ${NAME} met the auditor at noon.`);
    await written(world, other, SPACE_B, `TEST ${NAME} signed the minutes of the canal board.`, true);
    await worker.settled();
    const inB = await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.documents d USING (project_id, document_id) WHERE d.cluster_id = ${SPACE_B}`;
    assert.deepEqual(inB.map((row) => tagged.test(row.text)), [true, true], 'the control: the other Space\'s pages, private and published, hold the name masked');
    const refused = await asked(world, reader, { ...question, spaces: [SPACE, SPACE_B] });
    assert.deepEqual([refused.status, refused.code], [403, 'not_a_member'], 'the control: the reader reads nothing of the other Space');
    const after = await asked(world, reader, question);
    assert.equal(after.masked, first.masked, 'the masked question');
    assert.equal(after.rows, first.rows, 'the rows, their order and their scores');
});

// @lesson -- with the reader's view read before the other Space's pages, the lesson above serves the entry kept for it, and a call site
// that handed the read the project's parts went unseen there: red with the route's summary read of every part of the project.
test('@lesson asked first after another Space\'s private page named the name: the name the reader\'s own page shows in clear stays clear', WAITS, async (t) => {
    const ner = switchable();
    const world = await sealedWorld(t, { ner: ner.port });
    const worker = await world.worker(t);
    const reader = await world.signIn();
    ner.blind();
    await written(world, reader, SPACE, `TEST ${NAME} kept the canal ledger of the observatory.`);
    await worker.settled();
    ner.read();
    await anotherSpace(world, SPACE_B, OTHER);
    await written(world, await world.signIn(OTHER), SPACE_B, `TEST ${NAME} met the auditor at noon.`);
    await worker.settled();
    const inB = await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.documents d USING (project_id, document_id) WHERE d.cluster_id = ${SPACE_B}`;
    assert.deepEqual(inB.map((row) => tagged.test(row.text)), [true], 'the control: the other Space\'s private page holds the name masked');
    const first = await asked(world, reader, question);
    assert.deepEqual([first.status, first.masked], [200, `Where is ${NAME}?`], 'the masked question');
});

// @lesson -- the read rule within one Space: a colleague's private document moved the reader's question as much as a published one.
test('@lesson within one Space a colleague\'s private document moves nothing of the reader\'s question; the same text published does', WAITS, async (t) => {
    const ner = switchable();
    const world = await sealedWorld(t, { ner: ner.port });
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, 'colleague');
    const worker = await world.worker(t);
    const reader = await world.signIn();
    const colleague = await world.signIn('colleague');
    ner.blind();
    await written(world, reader, SPACE, `TEST ${NAME} kept the canal ledger of the observatory.`);
    await worker.settled();
    ner.read();
    const first = await asked(world, reader, question);
    assert.doesNotMatch(String(first.masked), tagged, `the control: a name the reader's stores show in clear stays clear, ${first.masked}`);
    await written(world, colleague, SPACE, `TEST ${NAME} met the auditor at noon.`);
    await worker.settled();
    const unpublished = await asked(world, reader, question);
    assert.deepEqual([unpublished.masked, unpublished.rows], [first.masked, first.rows], 'a private document of another member');
    await written(world, colleague, SPACE, `TEST ${NAME} signed the minutes of the canal board.`, true);
    await worker.settled();
    const published = await asked(world, reader, question);
    assert.match(String(published.masked), tagged, 'the control: the same name in a published document, held, masks the question');
});

// @lesson -- a key's view is its own rows: the route handed it the project's summary, a subject's published page among it.
test('@lesson an API key\'s view is its own rows, private or not: a subject\'s published page moves nothing of the key\'s question; the key\'s own private page does', WAITS, async (t) => {
    const ner = switchable();
    const world = await sealedWorld(t, { ner: ner.port });
    const worker = await world.worker(t);
    const member = await world.signIn();
    const key = await world.issueKey({ operations: ['ingest', 'search'] });
    const keyed: Session = { bearer: key.bearer, key: key.key };
    ner.blind();
    await written(world, keyed, SPACE, `TEST ${NAME} kept the canal ledger of the observatory.`);
    await worker.settled();
    ner.read();
    const first = await asked(world, keyed, question);
    assert.equal(first.status, 200, String(first.code));
    assert.doesNotMatch(String(first.masked), tagged, 'the control: the key\'s own page shows the name in clear');
    await written(world, member, SPACE, `TEST ${NAME} met the auditor at noon.`, true);
    await worker.settled();
    const after = await asked(world, keyed, question);
    assert.deepEqual([after.masked, after.rows], [first.masked, first.rows], 'a subject\'s published page');
    assert.match(String((await asked(world, member, question)).masked), tagged, 'the control: the subject\'s own view holds the name');
    await written(world, keyed, SPACE, `TEST ${NAME} signed the minutes of the canal board.`);
    await worker.settled();
    assert.match(String((await asked(world, keyed, question)).masked), tagged, 'the key\'s own private page holds the name');
});

// @lesson -- an owner's and an administrator's view: every Space's published rows and their own, never another member's private ones.
test('@lesson the project\'s owner and an administrator read every Space\'s published rows and no private row of another: a private page of another Space moves nothing, a published one moves both', WAITS, async (t) => {
    const ner = switchable();
    const world = await sealedWorld(t, { ner: ner.port });
    await searchWorld(world.h.scratch).user('steward');
    await world.h.scratch.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${PROJECT}, 'steward', 'owner')`;
    const worker = await world.worker(t);
    const member = await world.signIn();
    const readers = { owner: await world.signIn('owner'), steward: await world.signIn('steward') };
    ner.blind();
    await written(world, member, SPACE, `TEST ${NAME} kept the canal ledger of the observatory.`, true);
    await worker.settled();
    ner.read();
    const before = { owner: await asked(world, readers.owner, question), steward: await asked(world, readers.steward, question) };
    for (const [who, one] of Object.entries(before)) {
        assert.equal(one.status, 200, `${who}: ${one.code}`);
        assert.doesNotMatch(String(one.masked), tagged, `the control, ${who}: a published page shows the name in clear`);
    }
    await anotherSpace(world, SPACE_B, OTHER);
    const other = await world.signIn(OTHER);
    await written(world, other, SPACE_B, `TEST ${NAME} met the auditor at noon.`);
    await worker.settled();
    for (const [who, session] of Object.entries(readers)) {
        const after = await asked(world, session, question);
        const was = before[who as keyof typeof before];
        assert.deepEqual([after.masked, after.rows], [was.masked, was.rows], `${who}: another member's private page of another Space`);
    }
    await written(world, other, SPACE_B, `TEST ${NAME} signed the minutes of the canal board.`, true);
    await worker.settled();
    for (const [who, session] of Object.entries(readers)) assert.match(String((await asked(world, session, question)).masked), tagged, `${who}: a published page of every Space`);
});

/** The statements of the core's log since its last clear, the driver's reads of the types aside. */
const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));

// @lesson -- the summary, read in a statement of its own, kept for the reader's view: it is read again only when a commit moved one of the
// view's parts, never for a commit outside it, and never handed to another view.
test('@lesson the view\'s summary is kept and read again only when a commit moved one of its parts: a commit outside the view moves neither it nor the question; another view never shares it', WAITS, async (t) => {
    const ner = switchable();
    const world = await sealedWorld(t, { ner: ner.port });
    const worker = await world.worker(t);
    const reader = await world.signIn();
    ner.blind();
    await written(world, reader, SPACE, `TEST ${NAME} kept the canal ledger of the observatory.`);
    await worker.settled();
    ner.read();
    const counted = async (session: Session) => {
        world.h.log.clear();
        const answer = await asked(world, session, question);
        assert.equal(answer.status, 200, String(answer.code));
        return { masked: answer.masked, summaries: statements(world).filter((text) => /"vocabulary_counts"/.test(text)).length, statements: statements(world).length };
    };
    const first = await counted(reader);
    assert.deepEqual([first.summaries, first.statements], [1, 3], 'the first question: its facts, the view\'s summary, the search');
    const kept = await counted(reader);
    assert.deepEqual([kept.summaries, kept.statements, kept.masked], [0, 2, first.masked], 'the same view, no commit: kept');
    await anotherSpace(world, SPACE_B, OTHER);
    await written(world, await world.signIn(OTHER), SPACE_B, `TEST ${NAME} met the auditor at noon.`);
    await worker.settled();
    const outside = await counted(reader);
    assert.deepEqual([outside.summaries, outside.masked], [0, first.masked], 'a commit outside the view');
    await written(world, reader, SPACE, 'TEST The canal ledger lists the keys of the observatory.');
    await worker.settled();
    assert.equal((await counted(reader)).summaries, 1, 'a commit in the view: read again');
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, 'colleague');
    const colleague = await world.signIn('colleague');
    assert.equal((await counted(colleague)).summaries, 1, 'another view never served the reader\'s');
    assert.equal((await counted(reader)).summaries, 0, 'the reader\'s entry kept beside the colleague\'s: two views, two entries');
    assert.equal((await counted(colleague)).summaries, 0, 'the colleague\'s kept too');
});

// @lesson -- red with the view kept under the reader's namespace and its Spaces alone (readerView.ts): two keys of one app on one Space, one
// reading what a person published there, took each other's summary in turn, each question of one reading it again for the other's.
test('@lesson two keys of one app on one Space, one reading what a person published there, keep a view each: each summary read once and kept, whichever asks between; a person beside them a view of its own', WAITS, async (t) => {
    const ner = switchable();
    const world = await sealedWorld(t, { ner: ner.port });
    const worker = await world.worker(t);
    const person = await world.signIn();
    ner.blind();
    await written(world, person, SPACE, `TEST ${NAME} kept the canal ledger of the observatory.`, true);
    await worker.settled();
    ner.read();
    const own = await world.issueKey({ operations: ['search'] });
    const reading = await world.issueKey({ operations: ['search'], readSpaceIds: [SPACE] });
    const summaries = async (session: Session) => {
        world.h.log.clear();
        const answer = await asked(world, session, question);
        assert.equal(answer.status, 200, String(answer.code));
        return statements(world).filter((text) => /"vocabulary_counts"/.test(text)).length;
    };
    assert.deepEqual([await summaries(own), await summaries(reading)], [1, 1], 'each reads its own');
    assert.deepEqual([await summaries(own), await summaries(reading), await summaries(own), await summaries(reading)], [0, 0, 0, 0], 'and keeps it, whichever asks between');
    assert.deepEqual([await summaries(person), await summaries(reading)], [1, 0], 'a person on the same Space, a view of its own');
});

/** The schema step's answer bringing a type of its own to the catalog: what a stage 3 commits, its units the catalog's part's. */
const SITE_VISIT = {
    use: ['event'], create: [{
        name: 'site_visit', standard: null, description: 'TEST A visit to a site.', succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null,
        fields: [{ name: 'site', type: 'string', description: 'TEST The site visited.' }, { name: 'outcome', type: 'string', description: 'TEST What the visit found.' }],
    }],
};

// @lesson -- a type's commit moves the catalog's part, which every view holds: the first statement reads its generation and the view's
// summary is read again. Red with the catalog's generation left out of the first statement or of the view's fingerprint.
test('@lesson a type\'s commit makes the view\'s summary read again: a colleague\'s private document that brings a type to the catalog, which every view reads; one that brings none moves nothing', WAITS, async (t) => {
    const world = await sealedWorld(t);
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, 'colleague');
    // The stages' answers, but a schema step that brings a type for the page that names the planetarium.
    const transport = providerDouble((sent: Attempt) => (sent.caller.startsWith(SCHEMA_CALLER) && sent.prompt.includes('planetarium')
        ? { text: JSON.stringify(SITE_VISIT) } : worldStageAnswer(sent)));
    const worker = await world.worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    const reader = await world.signIn();
    const colleague = await world.signIn('colleague');
    await written(world, reader, SPACE, 'TEST The canal ledger of the observatory.');
    await worker.settled();
    const catalog = async () => (await world.h.scratch.sql<Array<{ g: string }>>`SELECT generation::text AS g FROM core.vocabulary_parts WHERE project_id = ${PROJECT} AND kind = 'catalog'`)[0]?.g;
    const summaries = async () => {
        world.h.log.clear();
        assert.equal((await asked(world, reader, { question: 'Where is the canal ledger?', spaces: [SPACE] })).status, 200);
        return statements(world).filter((text) => /"vocabulary_counts"/.test(text)).length;
    };
    assert.deepEqual([await summaries(), await summaries()], [1, 0], 'read once, then kept');
    const before = await catalog();
    await written(world, colleague, SPACE, 'TEST The keys of the canal board.');
    await worker.settled();
    assert.deepEqual([await summaries(), await catalog()], [0, before], 'the control: a private document of another member, no type');
    await written(world, colleague, SPACE, 'TEST A visit to the planetarium of the canal board.');
    await worker.settled();
    assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.record_types WHERE project_id = ${PROJECT} AND type_name = 'site_visit'`).length, 1, 'the type committed');
    assert.notEqual(await catalog(), before, 'the catalog\'s part moved');
    assert.equal(await summaries(), 1, 'the type\'s commit: the summary read again');
    assert.equal(await summaries(), 0, 'and kept again');
});
