// The maintenance after the chat's deletions (services/core/src/repositories/identityRetirement.ts), on the real path: a conversation's, a turn's
// and a fact's deletion add the identities born of what they took to their project's day's batch (chatDeletions.ts); once a day the deletions'
// runner tests each by its handles, retires those no row holds any more in one erasure of identities, keeps those a row still holds, and lets
// the batch go. The masker is the real one, its model the doubles'. Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { chatWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { RETIREMENT_PERIOD_MS } from '../../services/core/src/repositories/stepAsks.ts';
import { createDeletionRunner } from '../../services/core/src/worker/deletionRunner.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 240_000 };
/** A person the page names, and one only the conversation does. */
const [PAGE_PERSON, BORN] = ['Wendeline Okkerby', 'Thaddeus Quillfeather'];
const PAGE = `${PAGE_PERSON} paid the harbour fee of 1,200 EUR to Brackwater Moorings on 3 March 2025.`;
const ner = () => nerDouble({ names: [{ surface: PAGE_PERSON, category: 'person' }, { surface: BORN, category: 'person' }, { surface: 'Brackwater Moorings', category: 'organization' }] });

/** The chat model's double, every call: a direct answer on the first row, the facts given kept as said, the ids given forgotten. */
const answering = (world: SealedWorld, text: string, facts: readonly string[] = [], forget: readonly string[] = []) => {
    world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(chatWritten(text, [1], facts.map((f) => ({ fact: `${f}.`, said: [f] })), forget)) } : undefined);
};

/** The project's day's batch: its candidates in their ids' order, and, as its project's row keeps them, when it falls due and its failures in a row. */
const batchOf = async (world: SealedWorld) => (await world.h.scratch.sql<Array<{ retiring: string[]; due: Date | null; attempts: number }>>`
    SELECT ARRAY(SELECT r.identity_id FROM core.retiring_identities r WHERE r.project_id = s.project_id ORDER BY r.identity_id) AS retiring, s.retire_due_at AS due,
        s.retire_attempts AS attempts FROM core.identity_steps s WHERE s.project_id = ${PROJECT}`)[0] ?? null;

/** Whether the registry holds an identity: its row, and its values in any Space. */
const registered = async (world: SealedWorld, id: string) => (await world.h.scratch.sql<Array<{ rows: number }>>`
    SELECT (SELECT count(*) FROM core.entity_identity WHERE project_id = ${PROJECT} AND entity_id = ${id})::int
        + (SELECT count(*) FROM core.entity_values WHERE project_id = ${PROJECT} AND entity_id = ${id})::int AS rows`)[0]!.rows > 0;

const markOf = async (world: SealedWorld) => (await world.h.scratch.sql<Array<{ mark: string }>>`
    SELECT mark::text FROM core.erasure_marks WHERE project_id = ${PROJECT}`)[0]!.mark;

/** A world with the page and its stages, a member, and the deletions' runner on the world's clock and its masker. */
async function withThePage(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    assert.equal((await world.ingest(member, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.settled();
    const runner = createDeletionRunner({ database: world.h.database, masker: world.channel, now: world.h.clock.now });
    t.after(() => runner.close());
    const [born, held] = [world.identityOfName('PERSON', BORN), world.identityOfName('PERSON', PAGE_PERSON)];
    return { world, member, worker, runner, born, held, said: `[PERSON_${born}] keeps the quorvantine boathouse key` };
}

// @lesson -- red with a conversation's deletion adding none of the identities its thread and its facts named (chatDeletions.ts, bornOf and
// retiringAdded), the batch served before its day (identityRetirement.ts, owedRetirement; deletions.ts, nextDeletionDue), an identity a page
// holds retired, one no row holds kept, the mark moved more than once, or the batch not let go (retireBatch, letGo).
test('@lesson a conversation\'s deletion adds the identities its thread and its fact named to its project\'s day\'s batch, due a day after it; before then nothing is retired; once due, the deletions\' runner retires the one no row holds any more, its registry\'s row and its values gone and the mark moved once, keeps the one the page holds, and lets the batch go', WAITS, async (t) => {
    const { world, member, worker, runner, born, held, said } = await withThePage(t);
    const conversationId = await world.conversation(member);
    answering(world, 'Noted.', [said]);
    const kept = await world.chatted(member, conversationId, { text: `Remember that ${BORN} keeps the quorvantine boathouse key; ${PAGE_PERSON} said so.` });
    assert.equal(kept.answer.status, 200, JSON.stringify(kept.answer.body));
    await worker.settled();
    assert.ok(await registered(world, born) && await registered(world, held), 'the control: both in the registry, the one the turn saved and the page\'s');
    const at = world.h.clock.now();
    assert.equal((await world.deleted(member, conversationId)).status, 204);
    assert.deepEqual(await batchOf(world), { retiring: [born, held].sort(), due: new Date(at + RETIREMENT_PERIOD_MS), attempts: 0 }, 'both named, due a day after');
    const mark = await markOf(world);
    await runner.pass();
    assert.ok(await registered(world, born), 'not yet due: nothing retired');
    world.h.clock.advance(RETIREMENT_PERIOD_MS);
    await runner.pass();
    assert.deepEqual([await registered(world, born), await registered(world, held)], [false, true], 'the one no row holds retired, the page\'s kept');
    assert.equal(BigInt(await markOf(world)), BigInt(mark) + 1n, 'one erasure of identities for the batch: the mark moved once');
    assert.deepEqual(await batchOf(world), { retiring: [], due: null, attempts: 0 }, 'the batch let go');
    assert.deepEqual(await world.holding(BORN), [], 'nothing of the core holds the name');
});

/** The family id of the thread's message at `position`: a turn's, its id the client named. */
const messageAt = async (world: SealedWorld, conversationId: string, position: number) => (await world.h.scratch.sql<Array<{ family_id: string }>>`
    SELECT family_id FROM core.conversation_messages WHERE conversation_id = ${conversationId} AND position = ${position}`)[0]!.family_id;

// @lesson -- red with a fact's forgetting or a turn's deletion adding none of what it took (chatDeletions.ts, forgetProposed's and deleteMessage's
// candidates), a batch that waits losing its candidates or moved later by a deletion that adds to it (retiringAdded), a candidate a row still
// holds retired or the mark moved where none is retired (identityRetirement.ts, retireBatch), or the batch not let go.
test('@lesson a fact forgotten adds the identity its passages named, a turn deleted the one its row named, to the batch that waits, its day kept; at its day the turn that still names the first and the page that names the second keep both, and the batch goes; that turn deleted, the next batch retires the first', WAITS, async (t) => {
    const { world, member, worker, runner, born, held, said } = await withThePage(t);
    const conversationId = await world.conversation(member);
    answering(world, 'Noted.', [said]);
    const kept = await world.chatted(member, conversationId, { text: `Remember that ${BORN} keeps the quorvantine boathouse key.` });
    assert.equal(kept.answer.status, 200, JSON.stringify(kept.answer.body));
    const fact = (kept.result!.memory as { remembered: Array<{ memoryId: string }> }).remembered[0]!.memoryId;
    await worker.settled();
    answering(world, 'Noted.');
    assert.equal((await world.chatted(member, conversationId, { text: `${PAGE_PERSON} said so.` })).answer.status, 200);
    const at = world.h.clock.now();
    answering(world, 'Forgotten.', [], [fact]);
    const forgot = await world.chatted(member, conversationId, { text: 'Forget the boathouse key.' });
    assert.equal(forgot.answer.status, 200, JSON.stringify(forgot.answer.body));
    const confirmed = await world.forgot(member, conversationId, forgot.message, [fact]);
    assert.deepEqual([confirmed.status, confirmed.body], [200, { forgotten: [fact], notForgotten: [] }]);
    assert.deepEqual(await batchOf(world), { retiring: [born], due: new Date(at + RETIREMENT_PERIOD_MS), attempts: 0 }, 'the fact\'s identity, due a day after');
    world.h.clock.advance(60_000);
    assert.equal((await world.deleted(member, conversationId, { message: await messageAt(world, conversationId, 3) })).status, 204);
    assert.deepEqual(await batchOf(world), { retiring: [born, held].sort(), due: new Date(at + RETIREMENT_PERIOD_MS), attempts: 0 }, 'the turn\'s added, its day kept');
    world.h.clock.advance(RETIREMENT_PERIOD_MS - 60_000);
    const mark = await markOf(world);
    await runner.pass();
    assert.deepEqual([await registered(world, born), await registered(world, held)], [true, true], 'its turn holds the first, the page the second: both kept');
    assert.equal(await markOf(world), mark, 'no erasure where none is retired');
    assert.deepEqual(await batchOf(world), { retiring: [], due: null, attempts: 0 }, 'the batch let go');
    const again = await world.signIn();
    assert.equal((await world.deleted(again, conversationId, { message: await messageAt(world, conversationId, 1) })).status, 204);
    world.h.clock.advance(RETIREMENT_PERIOD_MS);
    await runner.pass();
    assert.equal(await registered(world, born), false, 'nothing holds it once its turn went: retired');
    assert.deepEqual(await batchOf(world), { retiring: [], due: null, attempts: 0 });
});

// @lesson -- red with a held page's type map left out of what a deletion found born (chatDeletions.ts, bornOf): a fact forgotten before its
// stages ran has no unit yet, its page held alone naming its identities.
test('@lesson a fact forgotten before its stages ran adds the identities its held page names', WAITS, async (t) => {
    const { world, member, worker, born, said } = await withThePage(t);
    await worker.close();
    const conversationId = await world.conversation(member);
    answering(world, 'Noted.', [said]);
    const kept = await world.chatted(member, conversationId, { text: `Remember that ${BORN} keeps the quorvantine boathouse key.` });
    const fact = (kept.result!.memory as { remembered: Array<{ memoryId: string }> }).remembered[0]!.memoryId;
    const [{ held }] = await world.h.scratch.sql<Array<{ held: number }>>`SELECT count(*)::int AS held FROM core.ingest_jobs j JOIN core.documents d
        ON d.project_id = j.project_id AND d.document_id = j.document_id WHERE d.source_doc = ${`mem_${fact}`} AND j.kind = 'page' AND j.state = 'held' AND j.type_map ? ${born}`;
    const [{ units }] = await world.h.scratch.sql<Array<{ units: number }>>`SELECT count(*)::int AS units FROM core.vocabulary_units u JOIN core.documents d
        ON d.project_id = u.project_id AND d.document_id = u.document_id WHERE d.source_doc = ${`mem_${fact}`}`;
    assert.deepEqual([held, units], [1, 0], 'the control: its page held, naming it, and no unit');
    answering(world, 'Forgotten.', [], [fact]);
    const forgot = await world.chatted(member, conversationId, { text: 'Forget the boathouse key.' });
    assert.equal(forgot.answer.status, 200);
    assert.equal((await world.forgot(member, conversationId, forgot.message, [fact])).status, 200);
    assert.deepEqual((await batchOf(world))?.retiring, [born]);
});
