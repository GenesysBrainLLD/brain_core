// The sealed search (services/core/src/http/searchRoute.ts) on the real path: a page ingested through the sealed route and committed by the
// worker, its passages, words and vectors stored; then a question sealed by the client for the masker, its reply key in the envelope,
// posted with its proof, masked by the masker's real server on mTLS, found by the search's one statement, and answered encrypted for the
// reply key (gbcrep/1), which the client opens. What it refuses once the masker has read the payload, and the rows as the payload asks them;
// the entry, up to the masker's call, is tools/sealed/oneEntry.test.ts's, an answer and its reason tools/sealed/searchAnswer.test.ts's. Every
// name here is invented.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { envelopeProof, generateReplyKey, importClientKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { ModelCallDeferred } from '../../packages/model-client/src/index.ts';
import { QUOTA_SPENT } from '../../packages/surface/src/index.ts';
import { ProjectNotAdmitted } from '../../services/core/src/http/answers.ts';
import { RETRY_AFTER_SECONDS } from '../../services/core/src/http/server.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { SEARCH_MOST_ROWS, familyExits } from '../../packages/masker-wire/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { ANSWER_K } from '../../services/core/src/repositories/passageSearch.ts';
import { apiKeyWorld, newClientKey } from '../../services/core/src/repositories/testing/apiKeyWorld.ts';
import { searchWorld } from '../../services/core/src/repositories/testing/searchWorld.ts';
import { lexiconOfSpace, spaceKeyOf } from '../../services/core/src/search/lexical.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { questionReadingPort } from './testing/questionReading.ts';
import { PROJECT, SEARCH_TARGET, SPACE, SUBJECT, sealedWorld, type SealedWorld } from './testing/world.ts';

/** What a reply asked in clear says where no level forbids a family: each family on request, rendered and sealed for its reader. */
const CLEAR_RENDERED = Object.freeze({ requested: 'app_encrypted.v1', effective: 'app_encrypted.v1', families: familyExits({ forbidden: [], key: null, app: null, host: null }) });

const WAITS = { timeout: 60_000 };
/** A second Space of the project, and one of others: the lessons write their rows. */
const [TWO, SHUT] = [spaceIdOf('two'), spaceIdOf('shut')];
const PAGE = 'Orsolya Thrennick signed the lease of the Kelderwick depot.';
/** The model of this world: the double's reading of the two names, everywhere. */
const ner = () => nerDouble({ names: [{ surface: 'Orsolya Thrennick', category: 'person' }, { surface: 'Kelderwick', category: 'organization' }] });

type Session = { readonly bearer: string; readonly key: KeyHeld };

/** A question sealed for the masker with a new reply key, posted with its proof: the answer, and the reply opened where it is one. */
async function asked(world: SealedWorld, session: Session, payload: unknown, over: { readonly consent?: { mode: 'masked' | 'clear' } } = {}) {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(session.bearer, payload, {
        operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk,
        ...(over.consent === undefined ? {} : { consent: over.consent }),
    });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
    const answer = await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
    if (answer.status !== 200) return { answer, result: null };
    const reply = await openReply(JSON.stringify(answer.body), { replyKey, operationId: 'search', proof, rendering: { signingKey: world.signingKey } });
    assert.ok(reply.ok, JSON.stringify(reply));
    const result = JSON.parse(new TextDecoder().decode(reply.plaintext)) as { data: Array<Record<string, unknown>>; partial: boolean; presentation: Record<string, unknown> };
    return { answer, result };
}

/** A world with the page ingested and its version's stages committed. */
async function withThePage(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    return { world, session };
}

test('@lesson a sealed question finds the page that names its people, by their tags: the rows masked as stored, encrypted for the reply key, one masking and no clear text', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    const before = world.calls.question;
    const { answer, result } = await asked(world, session, { question: 'What did Orsolya Thrennick sign?', spaces: [SPACE] });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.equal(answer.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Object.keys(answer.body), ['reply']);
    assert.equal(world.calls.question - before, 1);
    assert.ok(result !== null && result.data.length >= 1);
    const [row] = result.data;
    assert.equal(row!.spaceId, SPACE);
    assert.match(String(row!.text), /^\[PERSON_[0-9a-f]{16}\] signed the lease of the \[ORGANIZATION_[0-9a-f]{16}\] depot\.$/u);
    assert.deepEqual([result.partial, result.presentation], [false, { requested: 'masked', effective: 'masked' }]);
    for (const secret of ['Orsolya', 'Thrennick', 'Kelderwick']) assert.equal((await world.holding(secret)).length, 0, secret);
});

test('@lesson asked in clear, the rows come back masked as stored and rendered beside them, sealed for their reader: the presentation says so', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    const { answer, result } = await asked(world, session, { question: 'What did Orsolya Thrennick sign?', spaces: [SPACE] }, { consent: { mode: 'clear' } });
    assert.deepEqual(Object.keys(answer.body), ['reply', 'rendered']);
    assert.deepEqual(result?.presentation, CLEAR_RENDERED);
    assert.match(String(result?.data[0]?.text), /^\[PERSON_[0-9a-f]{16}\]/u);
});

// @lesson -- red with any level left out of the search's first statement or of the policy the route hands the masker (sealedRead.ts): a
// clear search whose project, key or app forbids a family is told it on request, the masker's answer the only place the levels meet.
test('@lesson every level a sealed search reads -- its project\'s switch, a key\'s own level, its app\'s --, alone and together, seen in what a clear request is told, none past the narrowest; asked masked, masked whatever they say', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'EMAIL', 'forbidden')`;
    const forbidding = await apiKeyWorld(world.h.scratch).app(PROJECT, { clearPolicy: 'forbidden' });
    const askers = [
        ['a session', session, []],
        ['a key on request of an app on request', await world.issueKey({ operations: ['search'] }), []],
        ['a key that forbids', await world.issueKey({ operations: ['search'], clearPolicy: 'forbidden' }), ['key']],
        ['a key of an app that forbids', await world.issueKey({ operations: ['search'], appId: forbidding }), ['app']],
        ['a key that forbids, of an app that forbids', await world.issueKey({ operations: ['search'], appId: forbidding, clearPolicy: 'forbidden' }), ['key', 'app']],
    ] as const;
    const question = { question: 'What did Orsolya Thrennick sign?', spaces: [SPACE] };
    for (const [what, asker, levels] of askers) {
        const { result } = await asked(world, asker, question, { consent: { mode: 'clear' } });
        const told = result?.presentation as { degradedReason: string; families: Record<string, unknown> } | undefined;
        assert.equal(told?.degradedReason, levels.length === 0 ? undefined : 'POLICY_REQUIRES_MASKED', what);
        assert.deepEqual([told?.families.EMAIL, told?.families.PERSON], [{ exit: 'forbidden', by: ['project', ...levels] },
            levels.length === 0 ? { exit: 'on_request' } : { exit: 'forbidden', by: [...levels] }], what);
        // The rows the reader reads, masked as stored: the session's page; a key reads its app's namespace, which holds none of it.
        for (const row of result?.data ?? []) assert.match(String(row.text), /^\[PERSON_[0-9a-f]{16}\]/u, `${what}: the rows masked`);
        const masked = await asked(world, asker, question);
        assert.deepEqual(masked.result?.presentation, { requested: 'masked', effective: 'masked' }, `${what}, asked masked`);
    }
});

// @lesson -- red with the release left out of the search's first statement or of the policy the route hands the masker
// (services/core/src/repositories/spaceReadFacts.ts and exitSwitches.ts; sealedRead.ts): the question's call told no name released where
// the project's switches release one, under a session or a key.
test('@lesson the question\'s call carries the names the project\'s switches release, read in the search\'s first statement, in their order, under a session and a key alike; none where no switch releases one', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    const told: unknown[] = [];
    world.hooks.onQuestion = (request) => { told.push(request.context.policy.released); };
    const key = await world.issueKey({ operations: ['search'] });
    const question = { question: 'What did Orsolya Thrennick sign?', spaces: [SPACE] };
    for (const asker of [session, key]) assert.equal((await asked(world, asker, question, { consent: { mode: 'clear' } })).answer.status, 200);
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy, release_policy) VALUES (${PROJECT}, 'LOCATION', 'on_request', 'on_request'),
        (${PROJECT}, 'ORGANIZATION', 'forbidden', 'forbidden'), (${PROJECT}, 'PERSON', 'forbidden', 'on_request')`;
    for (const asker of [session, key]) assert.equal((await asked(world, asker, question, { consent: { mode: 'clear' } })).answer.status, 200);
    world.hooks.onQuestion = undefined;
    assert.deepEqual(told, [[], [], ['PERSON', 'LOCATION'], ['PERSON', 'LOCATION']], 'a session\'s and a key\'s, before the switches and after');
});

// @lesson -- red with the payload's `self` read as the asker's name (services/masker/src/calls/questionMask.ts): a person's search naming a
// name the registry knew had "my" masked as that name's tag, and the answer moved with what Spaces the reader cannot read hold.
test('@lesson a search naming `self` is refused before any masking, whoever asks -- a person\'s session, an agent\'s key --: 400 envelope_invalid, the model never reading it; without it "Where is my lease?" keeps "my"', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    const masked: string[] = [];
    world.hooks.onQuestion = (_request, answer) => { masked.push(answer.masked); };
    const agent = await world.issueKey({ operations: ['search'] });
    for (const asker of [session, agent]) {
        const read = world.ner.calls.length;
        const { answer } = await asked(world, asker, { question: 'Where is my lease?', spaces: [SPACE], self: 'Orsolya Thrennick' });
        assert.deepEqual([answer.status, answer.body.code, answer.outcome], [400, 'envelope_invalid', { refusal: 'payload_invalid' }], JSON.stringify(answer.body));
        assert.equal(world.ner.calls.length, read, 'the model never read the question');
        assert.equal((await asked(world, asker, { question: 'Where is my lease?', spaces: [SPACE] })).answer.status, 200, 'the control: the same search, no `self`');
    }
    assert.deepEqual(masked, ['Where is my lease?', 'Where is my lease?'], 'masked twice, "my" as written, whoever asked');
});

// @lesson -- red with a key's read decided as its holder's, who as the owner reads every Space, and with the key's Spaces left out of
// what the gate is handed: a key reads a Space it was never given.
test('@lesson a key reads its own Spaces alone, whoever holds it: one past them is 403 not_a_member by its position alone, the owner\'s own key included, where the owner\'s session reads it; a key of another project\'s app reads none of this one', WAITS, async (t) => {
    const { world } = await withThePage(t);
    await searchWorld(world.h.scratch).space(PROJECT, TWO);
    const question = (spaces: readonly string[]) => ({ question: 'What did Orsolya Thrennick sign?', spaces });
    const both = await world.issueKey({ operations: ['search'], spaceIds: [SPACE, TWO] });
    assert.equal((await asked(world, both, question([SPACE, TWO]))).answer.status, 200, 'the control: a key read in its two Spaces');
    assert.equal((await asked(world, await world.signIn('owner'), question([SPACE, TWO]))).answer.status, 200, 'the control: the owner reads both');
    const owners = await world.issueKey({ operations: ['search'], heldBy: 'owner', spaceIds: [SPACE] });
    const past = (await asked(world, owners, question([SPACE, TWO]))).answer;
    assert.deepEqual([past.status, past.body.code, (past.body as Record<string, unknown>).spacePositions], [403, 'not_a_member', [1]], JSON.stringify(past.body));
    const keys = apiKeyWorld(world.h.scratch);
    const otherProject = projectIdOf('other');
    await searchWorld(world.h.scratch).project(otherProject, 'owner-other');
    await searchWorld(world.h.scratch).space(otherProject, SPACE);
    const written = await keys.key({ projectId: otherProject, appId: await keys.app(otherProject), heldBy: 'owner-other', spaceIds: [SPACE], operations: ['search'], createdAt: new Date(world.h.clock.now()) });
    const other = (await asked(world, { bearer: written.bearer, key: await importClientKey(written.client.privateJwk) }, question([SPACE]))).answer;
    assert.deepEqual([other.status, other.body.code, (other.body as Record<string, unknown>).spacePositions], [403, 'not_a_member', [0]], JSON.stringify(other.body));
});

// @lesson -- red with a key no statement found answered as one that holds: the key's read must find a key in force, held by a holder
// who still may hold it, under the client's key it binds.
test('@lesson no key that holds reads anything, each 401 before any masking: its bearer under another client\'s key by its proof, and no_live_key a key ended, a holder whose grant is gone, a holder barred, each answered while it held', WAITS, async (t) => {
    const { world } = await withThePage(t);
    const question = { question: 'What did Orsolya Thrennick sign?', spaces: [SPACE] };
    const keys = apiKeyWorld(world.h.scratch);
    const noLiveKey = async (asker: Session, why: string) => {
        const masked = world.calls.question;
        const { answer } = await asked(world, asker, question);
        assert.deepEqual([answer.status, answer.body.code, answer.outcome], [401, 'unauthorized', { reason: 'no_live_key' }], `${why}: ${JSON.stringify(answer.body)}`);
        assert.equal(world.calls.question, masked, `${why}: refused before the masker`);
    };
    const held = await world.issueKey({ operations: ['search'] });
    const stolen = (await asked(world, { bearer: held.bearer, key: await importClientKey(newClientKey().privateJwk) }, question)).answer;
    assert.deepEqual([stolen.status, stolen.body.code, stolen.outcome], [401, 'unauthorized', { reason: 'client_proof_invalid' }], JSON.stringify(stolen.body));
    const ending = await world.issueKey({ operations: ['search'], expiresAt: new Date(world.h.clock.now() + 1_000) });
    assert.equal((await asked(world, ending, question)).answer.status, 200, 'the control: the key before its end');
    world.h.clock.advance(1_000);
    await noLiveKey(ending, 'a key ended');
    for (const [holder, kill] of [
        ['TEST-admin-leaving', (subject: string) => world.h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = 'owner' WHERE project_id = ${PROJECT} AND subject = ${subject}`],
        ['TEST-admin-barred', (subject: string) => world.h.scratch.sql`INSERT INTO core.authentication_barriers (subject, barred_at) VALUES (${subject}, ${new Date(world.h.clock.now())})`],
    ] as const) {
        await keys.admin(PROJECT, holder, 'owner');
        const theirs = await world.issueKey({ operations: ['search'], heldBy: holder });
        assert.equal((await asked(world, theirs, question)).answer.status, 200, `the control: ${holder}'s key while it holds`);
        await kill(holder);
        await noLiveKey(theirs, holder);
    }
    assert.equal((await asked(world, held, question)).answer.status, 200, 'the control: the honest key, in the same run');
});

test('@lesson the fields the payload asks are the rows\' members, and no other; a field the search does not serve is refused by the masker that opens the payload, before the core reads it: its name in no statement, line or answer', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    const { result } = await asked(world, session, { question: 'What did Orsolya Thrennick sign?', spaces: [SPACE], fields: ['documentId', 'score'], limit: 1 });
    assert.equal(result?.data.length, 1);
    assert.deepEqual(Object.keys(result!.data[0]!).sort(), ['alsoSaid', 'app', 'day', 'dayIs', 'displaced', 'documentId', 'host', 'mine', 'order', 'score', 'source', 'speaker', 'version',
        'writtenAt'], 'the fields asked, its writing and what stands beside its words');
    for (const field of ['memoryId', 'tessaCoppervale', 'amount12500']) {
        world.h.log.clear();
        const lines = world.h.lines.length;
        const { answer } = await asked(world, session, { question: 'What did Orsolya Thrennick sign?', spaces: [SPACE], fields: ['documentId', field] });
        const body = answer.body as Record<string, unknown>;
        assert.deepEqual([answer.status, body.code], [400, 'envelope_invalid'], JSON.stringify(world.h.answered.at(-1)));
        const sent = [...world.h.log.logged().map(({ statement, detail }) => `${statement}\n${detail}`), JSON.stringify(world.h.lines.slice(lines)), JSON.stringify(answer.body)].join('\n');
        assert.ok(!sent.includes(field), `${field}: in no statement, line or answer`);
    }
});

test('@lesson a Space past the envelope\'s own that the reader may not read refuses the search, not_a_member by its position: no row of the readable one goes back', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    await world.h.scratch.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SHUT}, 'A Space of others')`;
    const { answer } = await asked(world, session, { question: 'What did Orsolya Thrennick sign?', spaces: [SPACE, SHUT] });
    const body = answer.body as Record<string, unknown>;
    assert.deepEqual([answer.status, body.code, body.spacePositions, JSON.stringify(body).includes(SHUT)], [403, 'not_a_member', [1], false]);
});

/** The statements the server's log holds since its last clear, the driver's reads of the types aside. */
const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));

test('@lesson the search\'s round trips on the socket: one Space or several, the first statement and the search, 2 statements and 4 round trips and one masking, the view\'s summary kept; where none is kept for the view, its summary a statement more', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    await searchWorld(world.h.scratch).space(PROJECT, TWO);
    await searchWorld(world.h.scratch).member(PROJECT, TWO, SUBJECT);
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, 'TEST-second-reader');
    // A first search opens the connections the pool keeps, and keeps the reader's view's summary; the ones after are counted on them.
    assert.equal((await asked(world, session, { question: 'What did Orsolya Thrennick sign?', spaces: [SPACE] })).answer.status, 200);
    const relay = world.h.relay!;
    const counted = async (payload: unknown, by: Session = session) => {
        const before = relay.counts();
        world.h.log.clear();
        const masked = world.calls.question;
        const { answer } = await asked(world, by, payload);
        const after = relay.counts();
        return {
            status: answer.status, connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips,
            statements: statements(world).length, masked: world.calls.question - masked,
        };
    };
    assert.deepEqual(await counted({ question: 'What did Orsolya Thrennick sign?', spaces: [SPACE] }), { status: 200, connections: 0, roundTrips: 4, statements: 2, masked: 1 });
    assert.match(statements(world)[0]!, /"client_key_jwk"[\s\S]*"vocabulary_parts"/, 'the session, its keys, the facts and the view\'s generations in the statement there is anyway');
    assert.doesNotMatch(statements(world).join('\n'), /"vocabulary_counts"/, 'no summary read: the view\'s kept');
    assert.deepEqual(await counted({ question: 'What did Orsolya Thrennick sign?', spaces: [SPACE, TWO] }),
        { status: 200, connections: 0, roundTrips: 4, statements: 2, masked: 1 }, 'a Space past it, no statement more');
    const second = await world.signIn('TEST-second-reader');
    assert.deepEqual(await counted({ question: 'What did Orsolya Thrennick sign?', spaces: [SPACE] }, second), { status: 200, connections: 0, roundTrips: 6, statements: 3, masked: 1 });
    assert.match(statements(world)[1]!, /"vocabulary_counts"/, 'a view with no summary kept: its summary, once the gate admitted the read');
});

// @lesson -- red with a key's first statement costing more than a session's (services/core/src/repositories/spaceReadFacts.ts,
// readSearchFactsUnderApiKey): the search under a key pays a statement, a round trip or a lock a session's does not.
test('@lesson an agent\'s key pays a session\'s cost on the socket: the same statements, round trips and connections for one Space and for a Space past it, no lock in any', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    await searchWorld(world.h.scratch).space(PROJECT, TWO);
    await searchWorld(world.h.scratch).member(PROJECT, TWO, SUBJECT);
    const agent = await world.issueKey({ operations: ['search'], spaceIds: [SPACE, TWO] });
    const relay = world.h.relay!;
    const counted = async (asker: Session, spaces: readonly string[]) => {
        const before = relay.counts();
        world.h.log.clear();
        const { answer } = await asked(world, asker, { question: 'What did Orsolya Thrennick sign?', spaces });
        const after = relay.counts();
        const sent = statements(world).map((text) => text.trim().toLowerCase());
        return { status: answer.status, connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips, statements: sent };
    };
    // A first search of each opens the connections the pool keeps; the ones after are counted on them.
    for (const asker of [session, agent]) assert.equal((await counted(asker, [SPACE])).status, 200);
    for (const spaces of [[SPACE], [SPACE, TWO]]) {
        const [bySession, byKey] = [await counted(session, spaces), await counted(agent, spaces)];
        const shape = (c: typeof bySession) => [c.status, c.connections, c.roundTrips, c.statements.length];
        assert.deepEqual(shape(byKey), shape(bySession), `${spaces.join(',')}: the key's cost, the session's`);
        assert.ok(byKey.statements.some((text) => text.includes('"api_keys"')), 'the key read in the statements there are anyway');
        assert.deepEqual(byKey.statements.filter((text) => /\bfor (share|update|no key update|key share)\b/.test(text)), [], 'no lock');
    }
});

test('@lesson the search hands question.mask the reader\'s view\'s vocabulary summary: a word its stores show in clear stays clear in the question, which the model alone would read as an amount; a gate\'s refusal reads no summary', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: questionReadingPort() });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, 'Orsolya Thrennick paid the donations to Kelderwick Holdings.')).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    let handed: unknown = null;
    let masked = '';
    world.hooks.onQuestion = (request, answer) => { handed = request.vocabulary; masked = answer.masked; };
    const { answer } = await asked(world, session, { question: 'Who paid the donations?', spaces: [SPACE] });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.ok((handed as { entries: unknown[] }).entries.length > 0, JSON.stringify(handed));
    assert.match(masked, /\bdonations\b/u, `the word the stores show in clear: ${masked}`);
    const stranger = await world.signIn('TEST-stranger');
    world.h.log.clear();
    const shut = await asked(world, stranger, { question: 'Who paid the donations?', spaces: [SPACE] });
    assert.deepEqual([shut.answer.status, shut.answer.body.code], [403, 'not_a_member'], JSON.stringify(shut.answer.body));
    assert.ok(!statements(world).some((text) => /"vocabulary_counts"/.test(text)), 'no summary read for a read the gate refused');
});

// @lesson -- red with the summary's read and the search's statement failing past the route's mapping (searchRoute.ts): each answered as
// the route meets it, a line naming the driver's error and no code, so that a failure a retry may meet no more is never answered as one.
test('@lesson a statement of the search that fails is answered by its code, as every statement of the routes: the summary\'s read and the search\'s statement each a 500 naming its failure and its code', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    const sql = world.h.scratch.sql;
    const { index } = lexiconOfSpace(spaceKeyOf(PROJECT, SPACE));
    const failing = async (rename: string, back: string) => {
        await sql.unsafe(rename);
        try {
            const { answer } = await asked(world, session, { question: 'What did Orsolya Thrennick sign?', spaces: [SPACE] });
            return { status: answer.status, outcome: world.answers.at(-1)?.outcome };
        } finally {
            await sql.unsafe(back);
        }
    };
    const summary = await failing('ALTER TABLE core.vocabulary_counts RENAME TO vocabulary_counts_away', 'ALTER TABLE core.vocabulary_counts_away RENAME TO vocabulary_counts');
    assert.deepEqual(summary, { status: 500, outcome: { failure: 'VocabularySummaryFailure', code: '42P01' } });
    const search = await failing(`ALTER INDEX core."${index}" RENAME TO "${index}_away"`, `ALTER INDEX core."${index}_away" RENAME TO "${index}"`);
    assert.equal(search.status, 500, JSON.stringify(search));
    assert.equal((search.outcome as { failure?: unknown } | undefined)?.failure, 'PassageSearchFailure', JSON.stringify(search));
    assert.match(String((search.outcome as { code?: unknown }).code), /^[0-9A-Z]{5}$/, 'its SQLSTATE');
    const { answer } = await asked(world, session, { question: 'What did Orsolya Thrennick sign?', spaces: [SPACE] });
    assert.equal(answer.status, 200, 'the control: both back, the search served');
});

// @lesson -- red with a vector's failure answered by its name alone (answers.ts, thrown): a spent quota is 500 internal, and so is a
// project its gateway is about to learn of.
test('@lesson a sealed search whose vector\'s quota is spent is 503 unavailable, its detail saying who renews it; whose project the model\'s gateway does not take yet, the same with no detail', WAITS, async (t) => {
    let refusal: Error = new ModelCallDeferred({ status: 429, code: 'insufficient_quota' });
    const world = await sealedWorld(t, { ner: ner(), embed: () => Promise.reject(refusal) });
    const session = await world.signIn();
    const seen = async () => {
        const { answer } = await asked(world, session, { question: 'What did Orsolya Thrennick sign?', spaces: [SPACE] });
        return [answer.status, answer.body.code, answer.body.detail, answer.headers.get('retry-after'), world.answers.at(-1)?.outcome];
    };
    assert.deepEqual(await seen(), [503, 'unavailable', QUOTA_SPENT, String(RETRY_AFTER_SECONDS), { failure: 'ModelCallDeferred', provider: { outcome: 'deferred', status: 429, code: 'insufficient_quota' } }]);
    refusal = new ProjectNotAdmitted('active');
    assert.deepEqual(await seen(), [503, 'unavailable', undefined, String(RETRY_AFTER_SECONDS), { failure: 'ProjectNotAdmitted' }]);
});

// @lesson -- red with the masked question taken past the vector to the search's own check (searchRoute.ts): a NUL is 500 internal,
// InvalidCandidateQuery, on this lane, and 400 unstorable_text at the edge, whose body the server reads before its handler.
test('@lesson a question holding a NUL is the request\'s fault on this lane as at the edge: 400 unstorable_text once the masker masked it, no search statement', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    world.h.log.clear();
    const masked = world.calls.question;
    const { answer } = await asked(world, session, { question: 'Where is the harbour\u0000 depot?', spaces: [SPACE] });
    assert.deepEqual([answer.status, answer.body.code], [400, 'unstorable_text'], JSON.stringify(answer.body));
    assert.equal(world.calls.question - masked, 1);
    assert.deepEqual(statements(world).filter((text) => /passage_lexicon|bm25/i.test(text)), []);
});

// @lesson -- red with the contract at 50 rows (packages/surface, masker-wire's SEARCH_MOST_ROWS) where both routes answer ANSWER_K.
test('@lesson the most rows a search may ask is the most it answers: ANSWER_K in the sealed payload, the edge\'s request and the wire', () => {
    const served = JSON.parse(readFileSync(new URL('../../packages/surface/emitted/openapi-served.json', import.meta.url), 'utf8'));
    const edge = JSON.parse(readFileSync(new URL('../../packages/surface/emitted/openapi-edge-served.json', import.meta.url), 'utf8'));
    assert.deepEqual([served.components.schemas.SearchPayload.properties.limit.maximum, edge.components.schemas.EdgeSearchRequest.properties.limit.maximum,
        SEARCH_MOST_ROWS], [ANSWER_K, ANSWER_K, ANSWER_K]);
});
