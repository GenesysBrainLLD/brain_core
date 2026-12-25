// The TypeScript SDK on the real core: the agent's scenario -- a project, a Space, an app and a key under an administrator's session,
// then the agent's sealed ingest with the key and its job read to its end --; a search for rows, an answer or its reason, the reply
// whole, the chat model the masker's completions call its double, scripted per lesson; a secret the core answers comes back in a type
// that does not print -- its JSON, its string, Node's inspection, a template -- and leaves it through reveal() alone; the refusals the
// SDK makes before any request, each with its permission beside it, a gate's refusals and its permission both held; the clock corrected
// once by a stale answer's Date, the one request the correction adds; a retryable answer retried with the same Idempotency-Key, one job
// made; a page after another; a document's pages, one sealed request each. And an answer that does not hold its declared schema
// refused: the one place an answer is made by the suite, since the real core answers none such.

import { familyExits } from '../../packages/masker-wire/src/index.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { CLIENT_STEPS, GenesysBrain, GenesysBrainError, Secret, render, shownText, type ClientCause, type Credential, type SearchAnswer } from '../../packages/sdk/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { PERSON, clientsWorld, type ClientsWorld } from './testing/world.ts';
import { answerWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';

/** What a reply asked in clear says where no level forbids a family: each family on request; rows and an answer rendered and sealed for their reader. */
const OPEN_FAMILIES = familyExits({ forbidden: [], key: null, app: null, host: null });
const CLEAR_RENDERED = Object.freeze({ requested: 'app_encrypted.v1', effective: 'app_encrypted.v1', families: OPEN_FAMILIES });

/** A project, a Space and an app made through the SDK under an administrator's session, and a key of the app for `operations`. */
async function workspace(world: ClientsWorld, operations: ReadonlyArray<'ingest' | 'search'> = ['ingest']) {
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const project = await admin.createProject({ name: 'TEST-project' });
    const space = await admin.createSpace({ projectId: project.projectId, name: 'notes' });
    const app = await admin.createApp({ projectId: project.projectId, name: 'TEST-agent', kind: 'agent' });
    if (!('appId' in app)) throw new Error('a dry run where an app was asked');
    const agentKey = await generateClientKey();
    const appId = String(app.appId);
    const issued = await admin.createKey({ projectId: project.projectId, appId, spaces: [space.spaceId], operations: [...operations], clientKey: agentKey });
    if (!('apiKey' in issued) || !(issued.apiKey instanceof Secret)) throw new Error('no secret in the issue');
    const credential: Credential = { kind: 'apiKey', bearer: issued.apiKey, clientKey: agentKey };
    return { admin, adminSession: { bearer, key }, projectId: project.projectId, spaceId: space.spaceId, appId, issued, credential };
}

test('the agent\'s scenario through the SDK: a workspace and a key under an administrator\'s session, a sealed ingest with the key, its job to its end', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, credential } = await workspace(world);
    const worker = await world.worker(t);
    const agent = world.sdk(credential);
    const accepted = await agent.ingestMemory({ projectId, spaceId, content: 'Met Ada Lovelace in London about the TEST engine.' });
    assert.equal(accepted.status, 'Accepted');
    await worker.ended(1);
    assert.equal((await agent.getJob({ projectId, jobId: accepted.jobId })).state, 'succeeded');
    assert.deepEqual(await agent.getJob({ projectId, jobId: accepted.jobId, fields: 'state' }), { jobId: accepted.jobId, state: 'succeeded' });
    assert.equal(world.calls.mask, 1, 'sealed, and masked by the masker');
});

test('@lesson the sealed search through the SDK: a page found by the question that names its person, in the Space the key may search; the rows masked as stored, the fields asked, opened under the call\'s reply key; asked in clear, rendered by the masker and sealed for that key, the person\'s name beside its tag; a key of the ingest alone refused', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { admin, projectId, spaceId, appId, credential } = await workspace(world, ['ingest', 'search']);
    const worker = await world.worker(t);
    const agent = world.sdk(credential);
    await agent.ingestMemory({ projectId, spaceId, content: 'Orsolya Thrennick signed the lease of the TEST depot.' });
    await worker.ended(3);
    const found = await agent.search({ projectId, question: 'What did Orsolya Thrennick sign?', spaces: [spaceId], fields: ['spaceId', 'text'] });
    assert.ok(found.data.length >= 1, JSON.stringify(found));
    assert.deepEqual(Object.keys(found.data[0]!).sort(), ['alsoSaid', 'app', 'day', 'dayIs', 'displaced', 'host', 'mine', 'order', 'source', 'spaceId', 'speaker', 'text', 'version',
        'writtenAt'], 'the fields asked, its writing and what stands beside its words');
    assert.match(String(found.data[0]!.text), /^\[PERSON_[0-9a-f]{16}\] signed the lease of the TEST depot\.$/u);
    assert.deepEqual([found.data[0]!.spaceId, found.partial, found.presentation], [spaceId, false, { requested: 'masked', effective: 'masked' }]);
    assert.equal(world.calls.question, 1, 'the question masked by the masker, once');
    const clear = await agent.search({ projectId, question: 'What did Orsolya Thrennick sign?', spaces: [spaceId], consent: { mode: 'clear' } });
    assert.deepEqual(clear.presentation, CLEAR_RENDERED);
    const tag = /^\[PERSON_[0-9a-f]{16}\]/u.exec(String(clear.data[0]?.text))?.[0];
    assert.ok(tag !== undefined, JSON.stringify(clear.data[0]));
    assert.deepEqual(clear.data[0]?.values, [{ tag, value: 'Orsolya Thrennick' }], 'the rows masked as stored, the masker\'s rendering opened beside their tags');
    const ingestOnly = await generateClientKey();
    const issued = await admin.createKey({ projectId, appId, spaces: [spaceId], operations: ['ingest'], clientKey: ingestOnly });
    if (!('apiKey' in issued) || !(issued.apiKey instanceof Secret)) throw new Error('no secret in the issue');
    await assert.rejects(world.sdk({ kind: 'apiKey', bearer: issued.apiKey, clientKey: ingestOnly }).search({ projectId, question: 'What did Orsolya Thrennick sign?', spaces: [spaceId] }),
        (error: unknown) => error instanceof GenesysBrainError && error.code === 'operation_not_permitted', 'a key of the ingest alone');
});

// @lesson -- red with the SDK sealing a search's mark bare (packages/sdk/src/client.ts, padded): the names' bytes move the payload's length,
// and its class with it past a power of two, so that what the core relays tells their length.
test('@lesson a search\'s mark sealed one width: marks of other names and counts give envelopes of one length; a name past its bytes refused before anything is sealed, and one of a control character or half a surrogate pair', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, credential } = await workspace(world, ['ingest', 'search']);
    const sealed: number[] = [];
    const caught: typeof globalThis.fetch = async (input, init) => {
        if (String(input).endsWith(`/v1/projects/${projectId}/search`)) {
            sealed.push(String(init?.body).length);
            return new Response(JSON.stringify({ type: 'about:blank', title: 'TEST', status: 400, code: 'invalid_request', action: 'fix_request', retryable: false }),
                { status: 400, headers: { 'content-type': 'application/problem+json' } });
        }
        return globalThis.fetch(input, init);
    };
    const agent = world.sdk(credential, { fetch: caught });
    const ask = (clear: readonly string[]) => agent.search({ projectId, question: 'Did Orsolya Thrennick sign the lease?', spaces: [spaceId], want: 'answer', consent: { mode: 'clear' }, clear: [...clear] })
        .then(() => 'answered', (error: unknown) => (error instanceof GenesysBrainError ? error.code : String(error)));
    const widest = Array.from({ length: 8 }, (_, i) => `${'Ω'.repeat(63)}${i}`);
    for (const clear of [['Qxv'], ['Orsolya Thrennick', 'TEST depot Ltd'], widest]) assert.equal(await ask(clear), 'invalid_request', JSON.stringify(clear.length));
    assert.equal(sealed.length, 3);
    assert.equal(new Set(sealed).size, 1, `one length: ${sealed.join(', ')}`);
    // Refused here by the code the core refuses a mark with, clear_refused, as every surface reads it, and by its cause's step: the mark's own
    // for a name past its bytes or of a character JSON writes long, its schema's for one off the published schema.
    const stepOf = (clear: readonly string[]) => agent.search({ projectId, question: 'Did Orsolya Thrennick sign the lease?', spaces: [spaceId], want: 'answer', consent: { mode: 'clear' }, clear: [...clear] })
        .then(() => null, (error: unknown) => (error instanceof GenesysBrainError ? error.nextStep : String(error)));
    for (const [clear, cause, what] of [
        [[`${'é'.repeat(64)}e`], 'mark_past_width', 'a name of 129 bytes'], [['Orsolya\u0007Thrennick'], 'mark_past_width', 'a control character'],
        [['Orsolya \ud800'], 'mark_past_width', 'half a surrogate pair'], [Array.from({ length: 9 }, (_, i) => `N${i}`), 'input_off_schema', 'past the most names, held to the published schema'],
        [['Qxv', 'Qxv'], 'input_off_schema', 'one name twice'], [[''], 'input_off_schema', 'an empty name'],
    ] as ReadonlyArray<readonly [readonly string[], ClientCause, string]>) {
        assert.equal(await ask(clear), 'clear_refused', what);
        assert.equal(await stepOf(clear), CLIENT_STEPS[cause], what);
    }
    assert.equal(sealed.length, 3, 'refused before anything is sealed');
});

// @lesson -- red with an envelope's member left to the sealer, whose refusal came after the certificates' read and named the header's member,
// conversation.zone for a turn's zone (packages/sdk/src/client.ts, inputsOf): a consent with a model beside its mode, refused by the
// input's name and the place of the member more, never its name or value, before any request, the certificates' read among them.
test('@lesson an envelope\'s member off its schema is refused by its name before any request, never the member\'s name nor the value; nothing reaches the core', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, credential } = await workspace(world, ['search']);
    const agent = world.sdk(credential);
    const answered = world.h.answered.length;
    await assert.rejects(agent.search({ projectId, question: 'What did I sign?', spaces: [spaceId], consent: { mode: 'clear', model: 'tessa-coppervale' } } as never), (error: unknown) =>
        error instanceof GenesysBrainError && error.code === 'invalid_request' && error.action === 'fix_request' && error.nextStep === CLIENT_STEPS.input_off_schema
        && error.detail === "search's consent: $.consent: the member at place 1, from 0, is not allowed" && !/coppervale|model/.test(`${error.message} ${JSON.stringify(error)}`));
    assert.equal(world.h.answered.length, answered, 'no request reaches the core, the certificates\' read among them');
});

// @lesson -- red with a search's fields sealed as given: a name off the search's closed list, or one twice, reaches the masker, whose
// refusal is the envelope's, naming no member. Held to the published schema, the refusal names the argument and its form, never the name.
test('@lesson a search\'s fields off their closed list, or one twice, are the SDK\'s invalid_request naming fields, never the name; nothing sealed reaches the core', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, credential } = await workspace(world, ['search']);
    const agent = world.sdk(credential);
    for (const fields of [['text', 'tessaCoppervale'], ['amount12500'], ['text', 'text']]) {
        await assert.rejects(agent.search({ projectId, question: 'What did I sign?', spaces: [spaceId], fields } as never), (error: unknown) =>
            error instanceof GenesysBrainError && error.code === 'invalid_request' && error.action === 'fix_request' && error.message.includes('fields')
            && !/Coppervale|amount12500/.test(`${error.message} ${JSON.stringify(error)}`), JSON.stringify(fields));
    }
    assert.deepEqual(world.h.answered.filter((a) => a.path?.endsWith('/search')), [], 'nothing sealed reaches the core');
});

// @lesson -- red with an ingest's writing or publication, or a search's writers or source, sealed as given (packages/sdk/src/client.ts,
// SEALED_MEMBERS_HELD): a value off its form reaches the masker, whose refusal is the envelope's, naming no member.
// @lesson -- red without the SDK's ingest taking replaces (packages/surface's IngestPayload, the SDK's generated table), naming its document in
// GB-Replaces (packages/sdk/src/client.ts) or the masker reading it (services/masker/src/envelope/payload.ts): a memory that replaces another
// refused, or written as though it replaced none.
test('@lesson a memory that replaces another through the SDK: bound, which its 202 says and its job keeps; a memory none holds not bound', async (t) => {
    const world = await clientsWorld(t);
    // A key that may search, which reads the memory it replaces: one given ingest alone reads nothing (sealedIngest.test.ts).
    const { projectId, spaceId, credential } = await workspace(world, ['ingest', 'search']);
    const worker = await world.worker(t);
    const agent = world.sdk(credential);
    const first = await agent.ingestMemory({ projectId, spaceId, content: 'TEST The Harnby weir closes in May.' });
    await worker.ended(3);
    const replaces = { document: String(first.documentId), because: 'changed' as const };
    // Its outcome read as a value, a refusal among them: what the core answered, to the assertion.
    const replacing = await agent.ingestMemory({ projectId, spaceId, content: 'TEST The Harnby weir closes in June.', replaces }).then((v) => v, (e: unknown) => ({ refused: String(e) }));
    assert.ok('jobId' in replacing, JSON.stringify(replacing));
    assert.deepEqual([replacing.status, replacing.replacement], ['Accepted', 'bound']);
    const none = await agent.ingestMemory({ projectId, spaceId, content: 'TEST The Harnby lock opens at noon.', replaces: { document: `doc_${'0'.repeat(32)}`, because: 'wrong' } });
    assert.equal(none.replacement, 'unbound');
    const [job] = await world.h.scratch.sql<Array<{ replaces_document: string; replaces_because: string }>>`SELECT replaces_document, replaces_because FROM core.ingest_jobs WHERE job_id = ${replacing.jobId}`;
    assert.deepEqual([job?.replaces_document, job?.replaces_because], [replaces.document, 'changed']);
});

test('@lesson an ingest\'s speaker, source, publication or replacement, or a search\'s writers or source, off its form is the SDK\'s invalid_request naming the member and its form, never the value; nothing sealed reaches the core', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, credential } = await workspace(world, ['ingest', 'search']);
    const agent = world.sdk(credential);
    const asked = { projectId, question: 'What did I sign?', spaces: [spaceId] };
    const cases: ReadonlyArray<readonly [string, () => Promise<unknown>]> = [
        ['speaker', () => agent.ingestMemory({ projectId, spaceId, content: 'TEST', speaker: 'Tessa Coppervale' } as never)],
        ['source', () => agent.ingestMemory({ projectId, spaceId, content: 'TEST', source: 'Coppervale' } as never)],
        ['publishToSpace', () => agent.ingestMemory({ projectId, spaceId, content: 'TEST', publishToSpace: 'Coppervale' } as never)],
        ['replaces', () => agent.ingestMemory({ projectId, spaceId, content: 'TEST', replaces: { document: 'Coppervale', because: 'changed' } } as never)],
        ['replaces', () => agent.ingestMemory({ projectId, spaceId, content: 'TEST', replaces: { document: `doc_${'0'.repeat(32)}`, because: 'Coppervale' } } as never)],
        ['writers', () => agent.search({ ...asked, writers: ['Tessa Coppervale'] } as never)],
        ['writers', () => agent.search({ ...asked, writers: ['mine', 'mine'] } as never)],
        ['source', () => agent.search({ ...asked, source: 'Coppervale' } as never)],
    ];
    for (const [member, call] of cases) {
        await assert.rejects(call(), (error: unknown) => error instanceof GenesysBrainError && error.code === 'invalid_request' && error.action === 'fix_request'
            && error.message.includes(`'s ${member}: $.${member}`) && !/Coppervale/.test(`${error.message} ${JSON.stringify(error)}`), member);
    }
    assert.deepEqual(world.h.answered.filter((a) => /\/(search|memories)$/u.test(a.path ?? '')), [], 'nothing sealed reaches the core');
});

// @lesson -- red with the SDK sealing an opened tool's call as an ingest (packages/sdk/src/client.ts, #prepare): it holds that a tool's
// envelope binds the first Space its payload names and carries the call's reply key, as the core requires before any call of the masker.
test('@lesson an opened tool through the SDK: entity from a name in clear, its passages, a page read by the passage they name; each sealed in the Space its payload names first, opened under the call\'s reply key, masked; a refusal of the tool by name in its data', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { projectId, spaceId, credential } = await workspace(world, ['ingest', 'search']);
    const worker = await world.worker(t);
    const agent = world.sdk(credential);
    await agent.ingestMemory({ projectId, spaceId, content: 'Orsolya Thrennick signed the lease of the TEST depot.' });
    await worker.ended(3);
    const found = await agent.toolEntity({ projectId, spaces: [spaceId], tag: 'Orsolya Thrennick' });
    assert.match(String(found.data.tag), /^\[PERSON_[0-9a-f]{16}\]$/u, JSON.stringify(found));
    assert.deepEqual([found.data.found, found.presentation], [true, { requested: 'masked', effective: 'masked' }]);
    const passages = await agent.toolEntity({ projectId, spaces: [spaceId], tag: 'Orsolya Thrennick', list: 'passages' });
    const [first] = passages.data.passages as Array<{ document: string; passage: number }>;
    const page = await agent.toolRead({ projectId, spaces: [spaceId], doc: first!.document, passage: first!.passage });
    const [text] = page.data.passages as Array<{ text: string }>;
    assert.match(text!.text, /^\[PERSON_[0-9a-f]{16}\] signed the lease of the TEST depot\.$/u);
    assert.equal(world.calls.tool, 3, 'each call opened by the masker');
    assert.ok(!JSON.stringify([found, passages, page]).includes('Orsolya'), 'no clear name in a reply');
    // Asked in clear: the page masked as before, its tag once beside its value, opened by the masker's rendering.
    const clear = await agent.toolRead({ projectId, spaces: [spaceId], doc: first!.document, passage: first!.passage, consent: { mode: 'clear' } });
    const { values, ...masked } = clear.data;
    assert.deepEqual([clear.presentation, masked, values], [CLEAR_RENDERED, page.data, [{ tag: found.data.tag, value: 'Orsolya Thrennick' }]]);
    // A cursor of the replies' form that no key holds: the tool's refusal by name.
    const refused = await agent.toolRecords({ projectId, spaces: [spaceId], type: 'agreement', cursor: [spaceId] });
    assert.deepEqual(refused.data, { error: '"cursor" takes the value a reply gave as "next_cursor", as it gave it' });
    // A tool's call that names no Space is refused before any key is used, as a search's.
    await assert.rejects(agent.toolRead({ projectId, spaces: [], doc: first!.document, page: 1 }), (error: unknown) => error instanceof GenesysBrainError && error.code === 'invalid_request');
});

// @lesson -- red with the SDK's search returning the rows alone (packages/sdk/src/client.ts, #accepted): an answer the core wrote never
// reaches the agent that asked for it.
test('@lesson an answer and its reason through the SDK: search(want) returns the reply whole, opened under the call\'s reply key, its answer member as the core wrote it beside the rows, masked, each chat call a completion of the masker\'s; rows asked, no member, no completion and no chat call; an answer beyond the memory handed whole, false as stated, on no row', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { projectId, spaceId, credential } = await workspace(world, ['ingest', 'search']);
    const worker = await world.worker(t);
    const agent = world.sdk(credential);
    await agent.ingestMemory({ projectId, spaceId, content: 'Orsolya Thrennick signed the lease of the TEST depot.' });
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ document_id: string; ordinal: number; text: string }>>`SELECT document_id, ordinal, text FROM core.passages`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    const text = `${person} signed the lease.`;
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten(text, [1]) : answerWritten(text, [1])) });
    const question = 'What did Orsolya Thrennick sign?';
    const restsOn = [{ documentId: passage!.document_id, ordinal: passage!.ordinal }];
    const answered = await agent.search({ projectId, question, spaces: [spaceId], want: 'answer' });
    assert.deepEqual(Object.keys(answered).sort(), ['answer', 'data', 'partial', 'presentation']);
    const first = [{ step: 0, tool: 'search', why: 'ranked' }];
    assert.deepEqual(answered.answer, { want: 'answer', text, stated: true, from: 'memory', complete: false, partialReads: first, reasoned: false, steps: 0, restsOn, handles: [] });
    assert.match(String(answered.data[0]?.text), /^\[PERSON_[0-9a-f]{16}\] signed the lease of the TEST depot\.$/u, 'the rows beside it, masked');
    assert.deepEqual(answered.presentation, { requested: 'masked', effective: 'masked' });
    const reasoned = await agent.search({ projectId, question, spaces: [spaceId], want: 'reason' });
    assert.deepEqual(reasoned.answer, { want: 'reason', text, stated: true, from: 'memory', complete: false, partialReads: first, reasoned: true, steps: 2, restsOn, handles: [] });
    assert.deepEqual(world.model.attempts.map((a) => a.purpose), ['answer', 'reason', 'reason'], 'the direct answer\'s call, then the agent\'s two steps: its answer before any read goes back once');
    assert.equal(world.calls.completion, 3, 'each the masker\'s completion');
    // Asked in clear, the answer masked as the model wrote it, the masker's rendering opened beside its tags as beside the rows'.
    const clear = await agent.search({ projectId, question, spaces: [spaceId], want: 'answer', consent: { mode: 'clear' } });
    assert.deepEqual([(clear.answer as SearchAnswer | undefined)?.text, (clear.answer as SearchAnswer | undefined)?.values, clear.presentation], [text, [{ tag: person, value: 'Orsolya Thrennick' }], CLEAR_RENDERED]);
    const [calls, completed] = [world.model.attempts.length, world.calls.completion];
    const rows = await agent.search({ projectId, question, spaces: [spaceId] });
    assert.deepEqual([Object.keys(rows).sort(), world.model.attempts.length - calls, world.calls.completion - completed], [['data', 'partial', 'presentation'], 0, 0],
        'rows: no member, no completion, no chat call (the control)');
    // An answer beyond the memory, from what the model knows, her name in it the user's data: handed whole, false as stated, on no row.
    const known = (name: string) => `From what I know, ${name} signs the leases of the TEST depot; the memory does not hold it.`;
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten('', [], 'knowledge')
        : answerWritten(known('Orsolya Thrennick'), [], 'knowledge')) });
    const beyond = await agent.search({ projectId, question, spaces: [spaceId], want: 'reason' });
    assert.deepEqual(beyond.answer, { want: 'reason', text: known(person), stated: false, from: 'knowledge', complete: false, partialReads: [], reasoned: true, steps: 10, restsOn: [], handles: [] });
});

// @lesson -- red with a reply in clear opened without its values (packages/sdk/src/client.ts, the rendering opened beside the reply), or a
// render that reads anything but what the replies received carry (packages/client/src/rendering.ts, render).
test('@lesson who asks reads through the SDK: a question with a name and an amount asked in clear, its rows, its answer, its reason and a plan\'s handles each beside their values; render on a text of the client\'s own beside the values its replies carry, a tag none carries not_held, no request made', async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const { projectId, spaceId, credential } = await workspace(world, ['ingest', 'search']);
    const worker = await world.worker(t);
    const agent = world.sdk(credential);
    await agent.ingestMemory({ projectId, spaceId, content: 'Orsolya Thrennick signed the lease of the TEST depot for USD 1,250.75.' });
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    const amount = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(passage!.text)![0];
    const text = `${person} paid ${amount}.`;
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten(text, [1]) : answerWritten(text, [1])) });
    const clear = { mode: 'clear' } as const;
    const question = 'What did Orsolya Thrennick pay?';
    const values = [{ tag: person, value: 'Orsolya Thrennick' }, { tag: amount, value: 'USD 1,250.75' }];
    const rows = await agent.search({ projectId, question, spaces: [spaceId], consent: clear });
    assert.deepEqual([rows.data[0]?.values, rows.presentation], [values, CLEAR_RENDERED], 'the rows');
    for (const want of ['answer', 'reason'] as const) {
        const found = await agent.search({ projectId, question, spaces: [spaceId], want, consent: clear });
        assert.deepEqual([(found.answer as SearchAnswer | undefined)?.text, (found.answer as SearchAnswer | undefined)?.values, found.data[0]?.values], [text, values, values], want);
    }
    const plan = await agent.toolPrivate({
        projectId, spaces: [spaceId], consent: clear,
        steps: [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: amount }], cmp: 'gt', threshold: '1' }, { op: 'max', rows: { step: 1 } }],
    });
    const data = plan.data as { readonly steps: ReadonlyArray<{ readonly result: string }>; readonly values?: unknown };
    const [filtered, most] = data.steps.map((step) => step.result);
    assert.deepEqual(data.values, [{ tag: filtered, value: '1250.75 USD (1 of 1 rows)', result: { kind: 'rows', unread: 0, all: 1, rows: [{ rank: 1, value: 1250.75, unit: 'USD' }], branch: null } }, { tag: most, value: '1250.75 USD', result: { kind: 'number', unread: 0, all: 1, value: 1250.75, unit: 'USD', branch: null } }], 'a plan\'s handles, their results beside their texts');
    // The client's own text beside the values the replies it received carry: no request.
    const statements = world.h.log.statements().length;
    const unknown = `[PERSON_${'0'.repeat(16)}]`;
    const mine = `${amount} was paid by ${person}, ${most} at the most; ${unknown} signed nothing.`;
    const beside = render(mine, [rows, plan]);
    assert.deepEqual(beside, [{ tag: amount, value: 'USD 1,250.75' }, { tag: person, value: 'Orsolya Thrennick' }, { tag: most!, value: '1250.75 USD', result: { kind: 'number', unread: 0, all: 1, value: 1250.75, unit: 'USD', branch: null } }, { tag: unknown, reason: 'not_held' }]);
    assert.equal(shownText(mine, beside), `USD 1,250.75 was paid by Orsolya Thrennick, 1250.75 USD at the most; ${unknown} (not available in this search) signed nothing.`);
    assert.equal(world.h.log.statements().length, statements, 'no request');
});

// @lesson -- red with a job's fields sent off their closed list (packages/sdk/src/client.ts, fieldsRefused): the core refuses them, a
// request later, where the SDK knows the list.
test('@lesson a job\'s fields held to its closed list before any request: a name off it unknown_field, an empty one malformed_parameter, each the issue of an invalid_request the core would answer; the control, state', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, credential } = await workspace(world);
    const agent = world.sdk(credential);
    const { jobId } = await agent.ingestMemory({ projectId, spaceId, content: 'TEST: Ada met Charles in London.' }) as { jobId: string };
    const answered = world.h.answered.length;
    for (const [fields, code] of [['body', 'unknown_field'], ['state,,jobId', 'malformed_parameter']] as const) {
        const refused = await agent.getJob({ projectId, jobId, fields }).then(() => null, (error: unknown) => error);
        assert.ok(refused instanceof GenesysBrainError, fields);
        assert.deepEqual([refused.code, refused.toProblem().issues], ['invalid_request', [{ in: 'query', name: 'fields', code }]], fields);
    }
    assert.equal(world.h.answered.length, answered, 'no request');
    assert.deepEqual(Object.keys(await agent.getJob({ projectId, jobId, fields: 'state' }) as object).sort(), ['jobId', 'state'], 'the control');
});

test('a secret the core answers is a Secret: in no JSON, string, inspection or template of the answer; reveal() gives it', async (t) => {
    const world = await clientsWorld(t);
    const { issued } = await workspace(world);
    const canary = (issued.apiKey as Secret).reveal();
    assert.match(canary, /^gbk_[A-Za-z0-9_-]{43}$/, 'the control: reveal() gives the key');
    for (const [form, printed] of [['JSON', JSON.stringify(issued)], ['inspection', inspect(issued, { depth: 10 })], ['string', String(issued.apiKey)], ['template', `${issued.apiKey as Secret}`],
        ['inspection of the secret', inspect(issued.apiKey)], ['concatenation', '' + (issued.apiKey as Secret)]] as const) {
        assert.ok(!printed.includes(canary), `${form} prints the secret`);
    }
    assert.match(JSON.stringify(issued), /"apiKey":"\[redacted\]"/);
});

test('the SDK refuses before any request what the credential cannot call, and calls what it can: each refusal with its permission', async (t) => {
    const world = await clientsWorld(t);
    const { admin, adminSession, projectId, spaceId, credential } = await workspace(world);
    const data = await world.h.signIn(PERSON);
    const dataClient = world.sdk({ kind: 'session', bearer: data.bearer, clientKey: data.key, use: 'data' });
    const refused = async (call: () => Promise<unknown>, code: string) => {
        const answered = world.h.answered.length;
        const error = await call().then(() => null, (e: unknown) => e);
        assert.ok(error instanceof GenesysBrainError && error.code === code && error.status === null, `${code}: ${String(error)}`);
        assert.equal(world.h.answered.length, answered, `${code}: no request`);
    };
    await refused(() => world.sdk(null).getCurrentCredential({}), 'credential_missing');
    await refused(() => world.sdk(credential).createApp({ projectId, name: 'TEST-x', kind: 'agent' }), 'key_not_accepted');
    await refused(() => dataClient.createApp({ projectId, name: 'TEST-x', kind: 'agent' }), 'admin_session_required');
    await refused(() => admin.ingestMemory({ projectId, spaceId, content: 'TEST' }), 'data_session_required');
    // And a sealed search that names no Space, whose envelope binds the first: refused as an input is, never a request.
    await refused(() => dataClient.search({ projectId, spaces: [], question: 'What did I sign?' }), 'invalid_request');
    // The permissions: each credential calls what it may.
    assert.ok('appId' in await admin.createApp({ projectId, name: 'TEST-y', kind: 'agent' }));
    assert.equal((await world.sdk(credential).getCurrentCredential({})).kind, 'api_key');
    assert.equal((await dataClient.getCurrentCredential({})).sessionUse, 'data');
    assert.equal((await world.sdk({ kind: 'session', bearer: adminSession.bearer, clientKey: adminSession.key, use: 'admin' }).getCurrentCredential({})).sessionUse, 'admin');
});

test('a clock three minutes behind the core\'s is corrected once by the stale answer\'s Date: one request more, then every request in time', async (t) => {
    const world = await clientsWorld(t);
    const { credential } = await workspace(world);
    const behind = world.sdk(credential, { now: () => world.h.clock.now() - 180_000 });
    const answered = world.h.answered.length;
    assert.equal((await behind.getCurrentCredential({})).kind, 'api_key');
    assert.equal(world.h.answered.length - answered, 2, 'the stale answer and the corrected request');
    assert.equal(behind.clockOffsetMs, 180_000);
    assert.equal((await behind.getCurrentCredential({})).kind, 'api_key');
    assert.equal(world.h.answered.length - answered, 3, 'corrected, one request a call');
});

test('a sealed ingest of a clock 10 s ahead, and of one 180 s behind, corrected once by the envelope\'s refusal\'s Date: accepted, one request more', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, credential } = await workspace(world);
    // Each on a fresh client, as the CLI makes one a run and the MCP server one a call: no earlier correction carries over.
    for (const [skew, refused] of [[10_000, 'envelope_not_yet_valid'], [-180_000, 'envelope_expired']] as const) {
        const skewed = world.sdk(credential, { now: () => world.h.clock.now() + skew });
        const answered = world.h.answered.length;
        const accepted = await skewed.ingestMemory({ projectId, spaceId, content: `TEST: a clock ${skew} ms off the core's.` });
        assert.equal(accepted.status, 'Accepted', `${refused}: accepted`);
        const posts = world.h.answered.slice(answered).filter((a) => a.method === 'POST' && a.path?.endsWith('/memories') === true);
        assert.deepEqual(posts.map((a) => a.status), [400, 202], `${refused}: refused once for the clock, then accepted`);
        assert.ok(Math.abs(skewed.clockOffsetMs + skew) < 1_000, `${refused}: the clock corrected by the core's Date, ${skewed.clockOffsetMs}`);
    }
    // The control: a clock on the core's seals at once.
    const answered = world.h.answered.length;
    await world.sdk(credential).ingestMemory({ projectId, spaceId, content: 'TEST: a clock on the core\'s.' });
    assert.deepEqual(world.h.answered.slice(answered).filter((a) => a.method === 'POST').map((a) => a.status), [202]);
});

test('a retryable answer retried with the same Idempotency-Key and the same memory: one job made', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, credential } = await workspace(world);
    world.down = true;
    const waits: number[] = [];
    const client = world.sdk(credential, { sleep: async (ms) => { waits.push(ms); world.down = false; } });
    const answered = world.h.answered.length;
    const accepted = await client.ingestMemory({ projectId, spaceId, content: 'TEST: Ada met Charles in London.' });
    assert.equal(accepted.repeated, false);
    assert.deepEqual(waits, [5_000], 'the core\'s Retry-After');
    const sent = world.h.answered.slice(answered).filter((a) => a.method === 'POST' && a.path?.endsWith('/memories') === true);
    assert.deepEqual(sent.map((a) => a.status), [503, 202]);
    // The write's page, held, and its version's first stage beside it -- a write of no source a version of its own, complete at once
    // (the ingest by document) --: one of each.
    const jobs = await world.h.scratch.sql<Array<{ kind: string; n: string }>>`SELECT kind, count(*)::text AS n FROM core.ingest_jobs WHERE project_id = ${projectId} GROUP BY 1 ORDER BY 1`;
    assert.deepEqual(jobs.map((r) => [r.kind, r.n]), [['page', '1'], ['stage', '1']]);
});

// @lesson -- red with a page's 202 read for its job alone (packages/client/src/document.ts, nextOf): a document's pages name no document and no
// version received, where a single write's 202 names both.
test('@lesson a page after another, and a document\'s pages one sealed request each, each page the document and the version its 202 named', async (t) => {
    const world = await clientsWorld(t);
    const { admin, projectId, spaceId, appId, credential } = await workspace(world);
    for (let i = 0; i < 2; i++) await admin.createKey({ projectId, appId, spaces: [spaceId], operations: ['ingest'], clientKey: await generateClientKey() });
    const keys: string[] = [];
    for await (const key of admin.paginate('listKeys', { projectId, limit: 1 })) keys.push(String(key.keyId));
    assert.equal(keys.length, 3);
    assert.equal(new Set(keys).size, 3);
    const document = await world.sdk(credential).ingestDocument({ projectId, spaceId, pages: ['TEST page one.', 'TEST page two.', 'TEST page three.'] });
    assert.deepEqual(document.pages.map((p) => p.number), [1, 2, 3]);
    assert.equal(new Set(document.pages.map((p) => p.jobId)).size, 3);
    assert.ok(document.pages.every((p) => /^doc_[a-f0-9]{32}$/u.test(String(p.documentId)) && p.documentId === document.pages[0]!.documentId), JSON.stringify(document.pages));
    assert.deepEqual(document.pages.map((p) => p.version), [1, 2, 3], 'each page a version of its own, received');
});

test('an answer that lacks what its declared schema requires, or holds it in another form, is refused, response_invalid; what a later release adds is handed back as it came: a member of an outcome, a member more, a state', async () => {
    const job = (body: unknown) => new GenesysBrain({
        endpoint: ORIGIN, now: () => 0,
        credential: { kind: 'apiKey', bearer: 'gbk_TEST', clientKey: await_key },
        fetch: async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }),
    }).getJob({ projectId: 'prj_000000000000000000000000', jobId: `job_${'0'.repeat(32)}` });
    const await_key = await generateClientKey();
    const id = `job_${'0'.repeat(32)}`;
    for (const [what, body] of [
        ['an outcome of the worker\'s', { jobId: id, state: 'refused', outcome: { reason: 'invalid_request', paths: ['/content'] } }],
        ['issues beside its reason', { jobId: id, state: 'refused', outcome: { reason: 'invalid_request', issues: [{ path: '/content', code: 'x' }] } }],
        ['a member more', { jobId: id, state: 'succeeded', outcome: { written: 1 }, body: 'the job\'s body' }],
        ['a state more', { jobId: id, state: 'paused' }],
    ] as const) assert.deepEqual(await job(body), body, what);
    for (const [what, body] of [
        ['no state', { jobId: id }],
        ['a state of another type', { jobId: id, state: 7 }],
        ['an outcome of another type', { jobId: id, state: 'refused', outcome: 'invalid_request' }],
        ['a version of another type', { jobId: id, state: 'succeeded', version: '1' }],
        ['a job\'s id of another form', { jobId: 'job_TEST', state: 'queued' }],
    ] as const) {
        const error = await job(body).then(() => null, (e: unknown) => e);
        assert.ok(error instanceof GenesysBrainError && error.code === 'response_invalid', `${what}: ${String(error)}`);
    }
});

/** Every byte the core read or wrote of a world's requests: its statements, their parameters, its lines, each exchange with the masker both ways. */
function coreBytes(world: ClientsWorld): string {
    const exchanges = world.relays!.masker.exchanges.map((e) => `${e.target} ${e.requestBody.toString('latin1')} ${e.responseBody.toString('latin1')}`);
    return [...world.h.log.statements(), ...world.h.log.details(), ...world.h.lines.map((line) => JSON.stringify(line)), ...exchanges].join('\n');
}

// @lesson -- red with the SDK's mark sealed for no one or handed to the core (packages/sdk/src/client.ts; services/masker/src/calls/mark.ts),
// or the released answer masked again or opened by the core (services/masker/src/calls/releaseCall.ts; packages/client, the released place):
// the destination is never shown the name, a byte the core reads holds it or a word the model wrote, or the reader reads not what it wrote;
// or with the key's view, or the list of Spaces, silent on its project's release (services/core/src/http/credentialRoute.ts, spacesRoute.ts):
// the agent, or a person whose session names no project, learns it only after.
test('@lesson the SDK\'s mark on the real core: the key reads in its view, and the key and a person\'s data session in the list of Spaces, before they ask, which names\' families the project releases; the name shown to the release\'s destination alone, once; its answer read as the model wrote it, the tag of a name it was shown masked beside its value, where it comes from and the row it rests on; no byte the core reads holds the name or a word the model wrote; a name of a refused kind clear_refused, by why', async (t) => {
    const ORG = 'Halvercombe Lettings';
    const personIn = (prompt: string) => /^\[1\] [^\n]*?(\[PERSON_[0-9a-f]{16}\])/mu.exec(prompt)?.[1] ?? '[PERSON_absent]';
    const release = releaseDouble((call) => ({ answer: directWritten(`${ORG} leased it to ${personIn(call.prompt)}, TESTWROTE.`, [1]), json: true }));
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }, { surface: ORG, category: 'organization' }] }, release, relays: true });
    const { projectId, spaceId, credential } = await workspace(world, ['ingest', 'search']);
    await releaseNames(world.h.scratch, projectId);
    const worker = await world.worker(t);
    const agent = world.sdk(credential);
    await agent.ingestMemory({ projectId, spaceId, content: `Orsolya Thrennick signed the lease of the TEST depot with ${ORG}.` });
    await worker.ended(3);
    world.model.script = () => undefined;
    const view = await agent.getCurrentCredential({}) as { readonly kind: string; readonly release?: unknown };
    const every = { PERSON: 'on_request', ORGANIZATION: 'on_request', LOCATION: 'on_request' };
    assert.deepEqual([view.kind, view.release], ['api_key', every], 'known before it asks');
    assert.deepEqual(await agent.listSpaces({ projectId }), { data: [{ spaceId, name: 'notes', release: every }] }, 'beside each Space of the key\'s list');
    const signedIn = await world.h.signIn(PERSON);
    const own = await world.sdk({ kind: 'session', bearer: signedIn.bearer, clientKey: signedIn.key, use: 'data' }).listSpaces({ projectId });
    assert.deepEqual(own, { data: [{ spaceId, name: 'notes', release: every }] }, 'and of a person\'s data session, whose view names no project');
    const answered = await agent.search({ projectId, question: 'Who signed the lease of the TEST depot?', spaces: [spaceId], want: 'answer', consent: { mode: 'clear' }, clear: [ORG] });
    assert.deepEqual([release.calls.length, release.calls[0]?.prompt.includes(ORG), world.model.attempts.length], [1, true, 0], 'shown once, to the destination alone');
    const person = personIn(release.calls[0]!.prompt);
    const answer = answered.answer as SearchAnswer;
    assert.deepEqual([answer.text, answer.values, answer.from, answer.stated, answer.restsOn.length, answer.marksUnused],
        [`${ORG} leased it to ${person}, TESTWROTE.`, [{ tag: person, value: 'Orsolya Thrennick' }], 'memory', true, 1, 0], JSON.stringify(answer));
    const core = coreBytes(world).toLowerCase();
    assert.deepEqual([core.includes(ORG.toLowerCase()), core.includes('testwrote')], [false, false], 'no byte the core reads holds the name or a word the model wrote');
    await assert.rejects(agent.search({ projectId, question: 'Who signed?', spaces: [spaceId], want: 'answer', consent: { mode: 'clear' }, clear: ['4111 1111 1111 1111'] }),
        (error: unknown) => error instanceof GenesysBrainError && error.code === 'clear_refused' && JSON.stringify(error.toProblem()).includes('"card"'), 'a card, by why');
    assert.equal(release.calls.length, 1, 'none more');
});
