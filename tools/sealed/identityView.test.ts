// The view a request fixes on the registry's published generation (identityGenerations.ts), on the real path and on two connections of
// the real database: the first statement reads the generation, the question's masking, every completion of its answer and every search
// statement of its answer take that one, whatever is published meanwhile; a publication held open is read by no request; a generation gone
// past its bound refuses the request 503 unavailable, which asked again is served; the bound past the edge's answer too. Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey, type KeyHeld } from '../../packages/client/src/index.ts';
import { AGENT_MOST_STEPS } from '../../packages/masker-wire/src/index.ts';
import { vectorOf } from '../../services/core/src/embedding/testing/transport.ts';
import { DEADLINE_GRACE_MS } from '../../services/core/src/http/server.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { GENERATION_KEPT_MS, publishGeneration, type IdentityLink } from '../../services/core/src/repositories/identityGenerations.ts';
import { EMBEDDING_DIMENSIONS } from '../../services/core/src/schema/columns.ts';
import { EDGE_ANSWER_DEADLINE_MS } from '../../services/masker/src/edge/server.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SEARCH_TARGET, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';
import { answerWritten, callWritten } from '../../packages/masker-wire/src/testing/steps.ts';

const WAITS = { timeout: 120_000 };
const [HER, HIM] = ['Wendeline Okkerby', 'Ottoline Varsk'];
const QUESTION = `What did ${HER} pay?`;
/** What each page says after the name of the person it names: its passage's words outside its tag. */
const [PAID, SIGNED] = [' paid the harbour fee to the moorings.', ' signed the moorings\' ledger.'];
type Session = { readonly bearer: string; readonly key: KeyHeld };

/** A question sealed and posted: the core's answer, unopened. */
async function asked(world: SealedWorld, session: Session, payload: Record<string, unknown>) {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(session.bearer, payload, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk as never });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
    return world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
}

/** The id of the one person a page names, its passage found by what it says outside its tag: a tag's hex can hold any of its words. */
function personIn(texts: readonly string[], says: string): string {
    const ids = texts.flatMap((text) => {
        const tagged = /^\[PERSON_([0-9a-f]{16})\](.*)$/su.exec(text);
        return tagged !== null && tagged[2] === says ? [tagged[1]!] : [];
    });
    assert.equal(ids.length, 1, `one passage says "${says}": ${JSON.stringify(texts)}`);
    return ids[0]!;
}

/** A world of two pages, one naming each person, their stages run, and each person's id; `embed` the vectors' hook, before each search. */
async function twoPeople(t: TestContext, embed: (masked: string) => Promise<void>) {
    const world = await sealedWorld(t, {
        ner: nerDouble({ names: [{ surface: HER, category: 'person' }, { surface: HIM, category: 'person' }] }),
        embed: async (masked) => { await embed(masked); return vectorOf(masked, EMBEDDING_DIMENSIONS); },
    });
    const session = await world.signIn();
    for (const page of [`${HER}${PAID}`, `${HIM}${SIGNED}`]) assert.equal((await world.ingest(session, page)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(6);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    // The identity step their first stages asked, published before any lesson publishes its own: the generation the lessons count from.
    await worker.settled();
    const [newest] = await world.h.scratch.sql<Array<{ g: number }>>`SELECT coalesce(max(generation), 0)::int AS g FROM core.identity_generations WHERE project_id = ${PROJECT}`;
    const texts = (await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`).map((p) => p.text);
    const [her, him] = [personIn(texts, PAID), personIn(texts, SIGNED)];
    assert.notEqual(her, him, 'two people, two ids: a link of one to the other');
    return { world, session, her, him, g: newest!.g };
}

// @lesson -- a tag's hex can hold a word of a page: the first passage a word is in can be another page's, and its person taken for two.
test('@lesson each person is found by what their page says outside its tag: a tag whose hex holds a word of the other page, its row first, is not taken for that page', () => {
    const rows = [`[PERSON_000000fee0000000]${SIGNED}`, `[PERSON_1111111111111111]${PAID}`];
    assert.deepEqual([personIn(rows, PAID), personIn(rows, SIGNED)], ['1111111111111111', '000000fee0000000']);
});

const publish = (world: SealedWorld, links: readonly IdentityLink[]) => world.h.database.db.transaction((tx) => publishGeneration(tx, PROJECT, links));

/** The generations each search statement since the log's last clear was handed: the int8 its parameters hold, whichever its place. */
const searchedAt = (world: SealedWorld) => world.h.log.logged().filter(({ statement }) => /bm25/u.test(statement))
    .map(({ detail }) => [...detail.matchAll(/\$\d+ = '(\d+)'/gu)].map((m) => Number(m[1])));

test('@lesson an answer\'s view is fixed at its first statement: across a publication its question\'s masking, every completion of its answer and every search statement take the generation that statement read; the next request reads the newest', WAITS, async (t) => {
    let searches = 0;
    let between: (() => Promise<unknown>) | null = null;
    const { world, session, her, him, g } = await twoPeople(t, async () => { if (++searches === 3) await between?.(); });
    for (let n = 0; n < 3; n++) await publish(world, []);
    assert.equal(await publish(world, [{ id: him, root: her }]), g + 4);
    between = () => publish(world, []);
    const questions: number[] = [];
    const completions: number[] = [];
    world.hooks.beforeQuestion = (request) => { questions.push(request.registryGeneration); return request; };
    world.hooks.beforeCompletion = (request) => { completions.push(request.registryGeneration); return request; };
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return undefined;
        const steps = [callWritten('search', { query: `the fee ${HER} paid` }), callWritten('search', { query: `what ${HER} signed` }), answerWritten('not stated', [], 'unknown')];
        return { text: JSON.stringify(steps[Math.min(step++, steps.length - 1)]) };
    };
    world.h.log.clear();
    const answered = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'reason' });
    assert.equal(answered.status, 200, JSON.stringify(answered.body));
    assert.equal(searches, 3, 'the question\'s vector, then each search of the agent\'s');
    // An answer beyond the memory after two reads goes back at every step but the last: a completion a step, all but the first two after the publication.
    assert.deepEqual([questions, completions], [[g + 4], Array.from({ length: AGENT_MOST_STEPS }, () => g + 4)], 'the question\'s masking and each completion');
    const at = searchedAt(world);
    assert.equal(at.length, 3, 'the route\'s search and the agent\'s two');
    for (const handed of at) assert.ok(handed.includes(g + 4) && !handed.includes(g + 5), `each search statement at ${g + 4}, ${JSON.stringify(at)}`);
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'rows' })).status, 200);
    assert.deepEqual(questions, [g + 4, g + 5], 'the next request, at the newest');
});

test('@lesson a publication held open is read by no request: its question\'s masking and its search take the generation before it; at its commit the next request takes it', WAITS, async (t) => {
    const { world, session, her, him, g } = await twoPeople(t, async () => {});
    assert.equal(await publish(world, [{ id: him, root: her }]), g + 1);
    const questions: number[] = [];
    world.hooks.beforeQuestion = (request) => { questions.push(request.registryGeneration); return request; };
    let open!: () => void;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    t.signal.addEventListener('abort', () => open(), { once: true });
    let held!: (generation: number) => void;
    const published = new Promise<number>((resolve) => { held = resolve; });
    const done = world.h.database.db.transaction(async (tx) => { held(await publishGeneration(tx, PROJECT, [])); await opened; });
    assert.equal(await published, g + 2);
    world.h.log.clear();
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'rows' })).status, 200);
    assert.deepEqual([questions, searchedAt(world).map((handed) => handed.includes(g + 1) && !handed.includes(g + 2))], [[g + 1], [true]], 'the generation before it');
    open();
    await done;
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'rows' })).status, 200);
    assert.deepEqual(questions, [g + 1, g + 2], 'at its commit, the next request');
});

test('@lesson a request whose generation is gone past its bound before its search is refused 503 unavailable, a retry its problem asks for; asked again, it is served', WAITS, async (t) => {
    let gone: (() => Promise<void>) | null = null;
    const { world, session, her, him, g } = await twoPeople(t, async () => { const now = gone; gone = null; await now?.(); });
    assert.equal(await publish(world, [{ id: him, root: her }]), g + 1);
    // Between the request's first statement and its search, its generation superseded and the bound past, then a publication deletes it.
    gone = async () => {
        await publish(world, []);
        await publish(world, []);
        await world.h.scratch.sql`UPDATE core.identity_generations SET published_at = published_at - '1 hour'::pg_catalog.interval WHERE project_id = ${PROJECT}`;
        await publish(world, []);
    };
    const refused = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'rows' });
    assert.equal(refused.status, 503, JSON.stringify(refused.body));
    assert.deepEqual([(refused.body as { code?: string }).code, world.answers.at(-1)?.outcome], ['unavailable', { failure: 'PassageSearchFailure', code: 'GB013' }]);
    assert.match(String(refused.headers.get('retry-after')), /^[1-9][0-9]*$/u, 'a retry, and when');
    assert.equal((await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'rows' })).status, 200, 'asked again: the newest generation');
});

// An edge answer reads its admission's generation until its last search: at the most its whole deadline from its arrival, the admission
// within it, and the core's grace past the answer's own (services/masker/src/edge/server.ts, EDGE_ANSWER_DEADLINE_MS).
test('the bound a generation is kept past is past the edge\'s answer too: EDGE_ANSWER_DEADLINE_MS from its arrival and the boundary\'s grace', () => {
    assert.ok(GENERATION_KEPT_MS > EDGE_ANSWER_DEADLINE_MS + DEADLINE_GRACE_MS, `${GENERATION_KEPT_MS} ms against ${EDGE_ANSWER_DEADLINE_MS + DEADLINE_GRACE_MS}`);
});

// @lesson -- red with an answer's tools handed no generation (services/core/src/answer/tools.ts, classRead; serve.ts, summariesOf): its
// first context's summary of a tag and its agent's own call of a tool would read the tag alone.
test('@lesson an answer\'s first context and its agent\'s tools read the class of the tag they are asked, at the answer\'s generation: two documents of her class, one of hers alone at a generation that links her to none', WAITS, async (t) => {
    const { world, session, her, him } = await twoPeople(t, async () => {});
    const [root, member] = [her, him].sort();
    const herTag = `[PERSON_${her}]`;
    const placesSaid = async () => {
        const prompts: string[] = [];
        let step = 0;
        world.model.script = (attempt) => {
            if (attempt.purpose === 'answer') return undefined;
            prompts.push(attempt.prompt);
            const steps = [callWritten('entity', { tag: herTag }), answerWritten('not stated', [], 'unknown')];
            return { text: JSON.stringify(steps[Math.min(step++, steps.length - 1)]) };
        };
        const answered = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'reason' });
        assert.equal(answered.status, 200, JSON.stringify(answered.body));
        return prompts.slice(0, 2).map((prompt) => [...prompt.matchAll(/"places_total":\s*(\d+)/gu)].map((m) => Number(m[1])));
    };
    await publish(world, [{ id: member!, root: root! }]);
    const linked = await placesSaid();
    assert.deepEqual([linked[0]!.includes(2), linked[1]!.at(-1)], [true, 2], 'the first context\'s summary and the agent\'s entity, of her class');
    await publish(world, []);
    const alone = await placesSaid();
    assert.deepEqual([alone[0]!.includes(2), alone[1]!.at(-1)], [false, 1], 'at a generation that links her to none, hers alone');
});
