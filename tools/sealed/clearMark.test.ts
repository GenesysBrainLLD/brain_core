// A search's mark (the selective clear) on the real path, the sealed door: a page ingested and committed; a question sealed with a name
// marked, in clear, for an answer or its reason; the masker's real server shows that name to the release's destination, a double, at
// the direct answer or at the agent's last answer, once a request, and seals what it wrote for the reader. The core reads no byte of the
// name nor of what the model wrote: not its statements, its lines, the exchanges with the masker both ways, nor what it seals; the reader
// reads the answer as the model wrote it, one length whatever the release came to; its audit line is written before a value opens.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { generateReplyKey, envelopeProof, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { EXIT_FAMILIES, MASKER_PATHS, type ReleaseRequest } from '../../packages/masker-wire/src/index.ts';
import { CLEAR_WIDTH } from '../../packages/seal/src/index.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { answerWritten, callWritten, directWritten, releaseWritten, valuesWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import type { ReleasePort } from '../../services/masker/src/model/port.ts';
import { RELEASE_OPENING_BYTES, readRelease } from '../../services/masker/src/model/release.ts';
import { ANSWER_CALL_MS } from '../../services/core/src/answer/direct.ts';
import { ONE_THING_RULE, RELEASED_RULE } from '../../services/core/src/answer/prompts.ts';
import { chatAnswer, openaiDouble } from '../../packages/model-client/src/testing/openaiDouble.ts';
import { RELEASE_SETTINGS } from '../../packages/model-client/src/index.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { asOneClass } from './testing/toolRows.ts';
import { PROJECT, SEARCH_TARGET, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const ORG = 'Halvercombe Lettings';
const PAGE = `${ORG} signed the lease of the boathouse with Wendeline Okkerby on 3 March 2025.`;
const QUESTION = 'Who signed the lease of the boathouse?';
/** What the release's model writes beside the name, which the core must never read either: a model's own words after it saw it. */
const WRITTEN = 'TEST-quillwort-7f3e';
const markOf = (names: readonly string[]) => ({ clear: names, pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(names), 'utf8')) });

type Session = Awaited<ReturnType<SealedWorld['signIn']>>;

/** A world with the page committed and the release on `release`, the names' families released; `firms`, others its masker's model reads. */
async function pagedWorld(t: TestContext, release: ReleasePort, firms: readonly string[] = []) {
    const world = await sealedWorld(t, {
        ner: nerDouble({ names: [...[ORG, ...firms].map((surface) => ({ surface, category: 'organization' as const })), { surface: 'Wendeline Okkerby', category: 'person' }] }), release, relays: true,
    });
    const session = await world.signIn();
    await releaseNames(world.h.scratch, PROJECT);
    assert.equal((await world.ingest(session, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const org = /\[ORGANIZATION_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    return { world, session, org, worker };
}

/** A world with the page committed, a release double answering `answered`, and the chat model's script by purpose. */
async function markedWorld(t: TestContext, answered: Parameters<typeof releaseDouble>[0], retentionDays = 30) {
    const release = releaseDouble(answered, retentionDays);
    return { ...await pagedWorld(t, release), release };
}

/** A question sealed with `payload`, in clear: the core's answer, and the masked result it sealed, unopened beside the rendering. */
async function asked(world: SealedWorld, session: Session, payload: Record<string, unknown>) {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(session.bearer, payload, { operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk as never, consent: { mode: 'clear' } });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
    const answer = await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
    if (answer.status !== 200) return { answer, result: null };
    const reply = await openReply(JSON.stringify(answer.body), { replyKey, operationId: 'search', proof, rendering: { signingKey: world.signingKey } });
    assert.ok(reply.ok, JSON.stringify(reply));
    return { answer, result: JSON.parse(new TextDecoder().decode(reply.plaintext)) as { answer: Record<string, unknown> } };
}

/** Every byte the core read or wrote of the request: its statements, its lines, its answer, and each exchange with the masker both ways. */
function coreBytes(world: SealedWorld): string {
    const exchanges = world.relays!.masker.exchanges.map((e) => `${e.target} ${e.requestBody.toString('latin1')} ${e.responseBody.toString('latin1')}`);
    return [...world.h.log.statements(), ...world.h.log.details(), ...world.h.lines.map((line) => JSON.stringify(line)), JSON.stringify(world.answers), ...exchanges].join('\n');
}

/** Whether `bytes` hold `name` in any spelling the core could keep it in: as written, lower case, its UTF-8 in hex, base64 or base64url. */
function holds(bytes: string, name: string): boolean {
    const utf8 = Buffer.from(name, 'utf8');
    return [name, name.toLowerCase(), utf8.toString('hex'), utf8.toString('base64'), utf8.toString('base64url')].some((form) => bytes.includes(form) || bytes.toLowerCase().includes(form.toLowerCase()));
}

/** The release's answers on the channel, as the core received them: a rendering it relays and cannot open, or that it could not answer. */
const releaseAnswers = (world: SealedWorld) => world.relays!.masker.exchanges.filter((e) => e.target === MASKER_PATHS.release).map((e) => e.responseBody.toString('utf8'));

// @lesson -- red with the released answer handed the core (services/masker/src/calls/releaseCall.ts, release; services/core/src/answer/
// serve.ts, releaseAt): the core reads what the model wrote after it saw the name, or the reader never reads it as written; and red with the
// direct prompt released as the masked one (prompts.ts, RELEASED_RULE): its rules tell the model every name is a tag, which it withholds.
test('@lesson a name marked in clear for an answer: shown at the direct answer to the release\'s destination alone, once; the reader reads what its model wrote as it wrote it, the memory\'s on its row, a tag it copied beside its value; no byte the core reads holds the name or what the model wrote', WAITS, async (t) => {
    const personIn = (prompt: string) => /^\[1\] [^\n]*?(\[PERSON_[0-9a-f]{16}\])/mu.exec(prompt)?.[1] ?? '[PERSON_absent]';
    const { world, session, release, org } = await markedWorld(t, (call) => ({ answer: directWritten(`${ORG} signed it with ${personIn(call.prompt)}, ${WRITTEN}.`, [1]), json: true }));
    world.model.script = () => undefined;
    const { result: found } = await world.searched(session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
    const result = found as { readonly answer: Record<string, unknown> };
    const person = personIn(release.calls[0]!.prompt);
    assert.equal(release.calls.length, 1, 'shown once');
    assert.ok(release.calls[0]!.prompt.includes(ORG) && !release.calls[0]!.prompt.includes(org), 'the tag shown as the name');
    assert.ok(release.calls[0]!.prompt.includes(RELEASED_RULE), 'its rules say the names marked stand in clear, written as they stand');
    assert.deepEqual([world.model.attempts.length, world.calls.completion, world.calls.admit, world.calls.release, world.calls.render], [0, 0, 1, 1, 0],
        'no chat model; an admission and the release, which renders the reply');
    assert.deepEqual([result.answer.text, result.answer.values, result.answer.stated, result.answer.from, result.answer.complete, result.answer.marksUnused],
        [`${ORG} signed it with ${person}, ${WRITTEN}.`, [{ tag: person, value: 'Wendeline Okkerby' }], true, 'memory', false, 0], 'as its model wrote it, a tag it copied beside its value');
    assert.equal((result.answer.restsOn as unknown[]).length, 1, 'its row');
    assert.equal(holds(coreBytes(world), ORG), false, 'no byte the core reads holds the name');
    assert.equal(holds(coreBytes(world), WRITTEN), false, 'nor what the model wrote');
    assert.deepEqual([...await world.holding(ORG), ...await world.holding(WRITTEN)], [], 'nor any row, line or answer');
});

// @lesson -- red with a release's one message opening with the prompt the core composed, or with one value for every release
// (services/masker/src/model/release.ts, releaseOn): a core someone has broken into composes a text that shares the release's first bytes,
// which a provider's cache recognizes from its start on the chat's account.
test('@lesson a release on a provider\'s account opens its one message with a value drawn for it alone: two releases of one question open with two values, the prompt whole after each; no byte the core reads holds either, and no text the core composes shares a release\'s first bytes', WAITS, async (t) => {
    const provider = await openaiDouble(() => chatAnswer(JSON.stringify(directWritten(`${ORG} signed it, ${WRITTEN}.`, [1]))));
    t.after(() => provider.close());
    const release = readRelease({
        [RELEASE_SETTINGS.destination]: 'test-destination', [RELEASE_SETTINGS.baseUrl]: provider.url, [RELEASE_SETTINGS.model]: 'test-release-model',
        [RELEASE_SETTINGS.cache]: 'kept_by_terms', [RELEASE_SETTINGS.retentionDays]: '30',
    }, 'sk-TEST-release-0123456789abcdefghij', 'GENESYSBRAIN_MASKER_SECRET_RELEASE_KEY_FILE')!;
    const { world, session, org } = await pagedWorld(t, release);
    world.model.script = () => undefined;
    for (let at = 0; at < 2; at++) await world.searched(session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
    const sent = provider.requests.map((r) => (r.body as { readonly messages: ReadonlyArray<{ readonly content: string }> }).messages[0]!.content);
    assert.equal(sent.length, 2, 'one release a request');
    const width = Math.ceil(RELEASE_OPENING_BYTES * 4 / 3);
    const opened = sent.map((content) => new RegExp(`^([A-Za-z0-9_-]{${width}})\\n([^]*)$`).exec(content) ?? assert.fail(content));
    assert.notEqual(opened[0]![1], opened[1]![1], 'two releases of one question: two values');
    // What the core composed: the prompt each release request handed the masker, the marked name shown in its tag's place after the value.
    const composed = world.relays!.masker.exchanges.filter((e) => e.target === MASKER_PATHS.release)
        .map((e) => (JSON.parse(e.requestBody.toString('utf8')) as { readonly model: { readonly prompt: string } }).model.prompt);
    assert.deepEqual(opened.map((o) => o[2]), composed.map((prompt) => prompt.split(org).join(ORG)), 'the prompt whole after the value');
    const shared = (a: string, b: string) => { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n += 1; return n; };
    for (const [content, opening] of opened.map((o) => [o[0], o[1]!] as const)) {
        assert.equal(holds(coreBytes(world), opening), false, 'no byte the core reads holds the value');
        assert.deepEqual(await world.holding(opening), [], 'nor any row, line or answer');
        for (const text of [...composed, ...world.model.attempts.map((a) => a.prompt)]) assert.ok(shared(content, text) < width, 'no text the core composes shares its first bytes');
    }
});

// @lesson -- red with the release's line written after the model, or tied to its request's line (services/core/src/repositories/
// releaseAudits.ts; clearMaterial.ts, releaseLineOf): a release unrecorded where the core leaves the call, or its line ended early.
test('@lesson each release its own line, written in the statement that reads what its reply renders by, before a value opens, beside its request\'s: who, when, the tags, the destination, never a name nor what it came to; kept exactly as long as the destination may keep it and an access request past that, a year at the least; the core\'s line names the request\'s, the masker\'s the tags, the destination and its model', WAITS, async (t) => {
    for (const [days, term] of [[400, "interval '400 days' + interval '3 months'"], [30, "interval '365 days'"]] as const) {
        const { world, session, org } = await markedWorld(t, () => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }), days);
        world.model.script = () => undefined;
        let before = -1;
        world.hooks.onAdmitted = () => { before = world.h.log.statements().length; };
        let written = -1;
        world.hooks.onReleased = () => {
            written = world.h.log.statements().slice(before).filter((text) => /INSERT INTO core\.audit_logs/u.test(text) && /INSERT INTO core\.release_audits/u.test(text)).length;
        };
        await world.searched(session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
        assert.equal(written, 1, `${days}: both written before the release's answer came, after its admission, in one statement`);
        const releases = await world.h.scratch.sql<Array<{ actor_id: string; released_to: string; tags: string[]; destination: string; exact: boolean }>>`SELECT actor_id,
            released_to, tags, destination, expires_at = occurred_at + ${world.h.scratch.sql.unsafe(term)} AS exact FROM core.release_audits WHERE project_ref = ${PROJECT}`;
        assert.deepEqual(releases.map((r) => [r.actor_id, r.tags, r.destination, r.exact]), [['member', [org], 'test-destination', true]], `${days}: its line, its term exactly`);
        const lines = await world.h.scratch.sql<Array<{ id: string; after_state: string; year: boolean }>>`SELECT id::pg_catalog.text, after_state,
            expires_at = occurred_at + interval '365 days' AS year FROM core.audit_logs WHERE action = 'served_in_clear'`;
        assert.equal(lines.length, 1, `${days}: one line a request`);
        const [line] = lines;
        assert.match(line!.after_state, /^rows [0-9]+ writings [0-9]+ results 0$/u, 'the request\'s counts alone');
        assert.equal(line!.year, true, 'the request\'s line, a year');
        assert.equal((world.answers.at(-1)!.outcome as Record<string, unknown>).released, line!.id, 'the core\'s line names the request\'s line');
        const masker = world.maskerLines.filter((text) => text.includes('"call":"release"') && text.includes('"released"'));
        assert.equal(masker.length, 1);
        assert.ok(masker[0]!.includes(`"releasedTags":"${org}"`) && masker[0]!.includes('"destination":"test-destination"') && masker[0]!.includes('"model":"test-release-model"'), masker[0]);
        assert.equal(holds([JSON.stringify(lines), JSON.stringify(releases), ...world.maskerLines].join('\n'), ORG), false, 'never the name');
    }
});

// @lesson -- red with a release told which of its tags are one thing, or a masked step of a request that marks a name told it (services/core/src/
// answer/serve.ts, `classes`): the name stands in clear where its tag did, so that whoever reads the prompt, or both, holds another tag of its
// thing beside the name, which its asker marked nowhere.
test('@lesson a request that marks a name is told at no prompt which of its tags are one thing, neither a masked step\'s nor its release\'s, by the direct answer or by the agent; the same request that marks none is told', WAITS, async (t) => {
    const OTHER = 'Lettings of Halvercombe';
    let asks: 'answer' | 'reason' = 'answer';
    const release = releaseDouble(() => ({ answer: (asks === 'answer' ? directWritten : releaseWritten)(`${ORG} signed it.`, [1]), json: true }));
    const { world, session, org, worker } = await pagedWorld(t, release, [OTHER]);
    assert.equal((await world.ingest(session, `${OTHER} keeps the key of the boathouse and its lease.`)).status, 202);
    await worker.ended(6);
    const [row] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE text LIKE '%keeps the key%'`;
    const other = /\[ORGANIZATION_[0-9a-f]{16}\]/u.exec(row!.text)![0];
    await asOneClass(world, PROJECT, [org, other]);
    const ask = async (want: 'answer' | 'reason', marks: Record<string, unknown>) => {
        const before = [world.model.attempts.length, release.calls.length] as const;
        let steps = 0;
        asks = want;
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten(`${org} signed it.`, [1])) }
            : { text: JSON.stringify((steps += 1) === 1 ? callWritten('records', { type: 'event' }) : Object.keys(marks).length === 0 ? answerWritten(`${org} signed it.`, [1]) : valuesWritten()) });
        await world.searched(session, { question: QUESTION, spaces: [SPACE], want, ...marks });
        return { masked: world.model.attempts.slice(before[0]).map((a) => a.prompt), released: release.calls.slice(before[1]).map((c) => c.prompt) };
    };
    for (const [want, masked] of [['answer', 0], ['reason', 2]] as const) {
        const marked = await ask(want, markOf([ORG]));
        assert.deepEqual([marked.masked.length, marked.released.length], [masked, 1], `${want}: the control, its masked steps and its release`);
        assert.ok(marked.released[0]!.includes(ORG) && marked.released[0]!.includes(other) && !marked.released[0]!.includes(org), `${want}: the control, the name shown, and its other tag in its own row`);
        for (const prompt of [...marked.masked, ...marked.released]) assert.ok(!prompt.includes(ONE_THING_RULE), want);
        const unmarked = await ask(want, {});
        assert.ok(unmarked.masked.length > 0 && unmarked.released.length === 0 && unmarked.masked.every((prompt) => prompt.includes(ONE_THING_RULE) && prompt.includes(org) && prompt.includes(other)), `${want}: none marked, told`);
    }
});

// @lesson -- red with a release handed its agent's steps as they were (services/core/src/answer/agent.ts, stepsReleased), or with its names' classes not read
// beside its line (services/core/src/repositories/storeReads.ts, readAnswerMaterial, `releasedNames`): beside the name in clear, the reply to the step that asked
// who it is names the tag of its other writing, which the asker marked nowhere.
test('@lesson an agent\'s release, its steps having asked who the marked name is and what the memory holds of it: no step ties the name in clear to the tag of its other writing, whose rows stand; with no such class, its steps as they were', WAITS, async (t) => {
    const OTHER = 'Lettings of Halvercombe';
    const release = releaseDouble(() => ({ answer: releaseWritten(`${ORG} signed it.`, [1]), json: true }));
    const { world, session, org, worker } = await pagedWorld(t, release, [OTHER]);
    assert.equal((await world.ingest(session, `${OTHER} keeps the key of the boathouse and its lease.`)).status, 202);
    await worker.ended(6);
    const [row] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE text LIKE '%keeps the key%'`;
    const other = /\[ORGANIZATION_[0-9a-f]{16}\]/u.exec(row!.text)![0];
    const calls = [callWritten('entity', { tag: org }), callWritten('entity', { tag: org, list: 'passages' }), callWritten('read', { doc: 'doc_none', page: 1 })];
    const asked = async () => {
        let steps = 0;
        world.model.script = () => ({ text: JSON.stringify(calls[(steps += 1) - 1] ?? valuesWritten()) });
        await world.searched(session, { question: QUESTION, spaces: [SPACE], want: 'reason', ...markOf([ORG]) });
        const [masked, shown] = [world.model.attempts.at(-1)!.prompt, release.calls.at(-1)!.prompt];
        const stepsOf = (prompt: string) => prompt.slice(prompt.indexOf('\nThe steps so far:') + 1).split('\n').filter((line) => /^(?:Step \d|Its reply)/u.test(line));
        return { masked: stepsOf(masked), shown: stepsOf(shown), prompt: shown };
    };
    const apart = await asked();
    assert.deepEqual(apart.shown, apart.masked.map((line) => line.split(org).join(ORG)), 'of no class: each step as it was, the name in its tag\'s place');
    await asOneClass(world, PROJECT, [org, other]);
    const { masked, shown, prompt } = await asked();
    assert.ok(masked.some((line) => line.startsWith('Its reply: {"tag"') && line.includes(org) && line.includes(other)), 'the control: a masked step\'s reply ties the two');
    assert.ok(prompt.includes(other) && prompt.includes(ORG) && !prompt.includes(org), 'the name shown, its other tag in its own row');
    assert.deepEqual(shown.map((line) => line.slice(0, 20)), ['Step 1. Your call: {', 'Its reply: {"tag":"H', 'Step 2. Your call, l', 'Its reply, to the wh', 'Step 3. Your call: {', 'Its reply: {"error":'], JSON.stringify(shown));
    const { places, places_total: placesTotal } = JSON.parse(shown[1]!.slice('Its reply: '.length)) as { readonly places: readonly unknown[]; readonly places_total: number };
    assert.ok(!shown[1]!.includes(other) && places.length === 1 && placesTotal === 2, `who it is, without its other writing nor the document that writes it so, how many there are said: ${shown[1]}`);
    const { passages, total } = JSON.parse(shown[3]!.slice('Its reply, to the whole call: '.length)) as { readonly passages: ReadonlyArray<{ readonly text: string }>; readonly total: number };
    assert.equal(total, passages.length);
    assert.deepEqual(passages.map(({ text }) => [text.includes(ORG), text.includes(other)]).sort(), [[false, true], [true, false]], 'the rows of both, no word of whose they are');
});

test('@lesson a name marked for a reason: the agent offered answer_with_values, its last answer the release, no tool after it, read as its model wrote it; a mark of no tag of the request unused and counted', WAITS, async (t) => {
    const { world, session, release } = await markedWorld(t, () => ({ answer: releaseWritten(`${ORG} signed it.`, [1]), json: true }));
    let steps = 0;
    world.model.script = (attempt) => {
        steps += 1;
        if (steps === 1) assert.match(attempt.prompt, /answer_with_values/u, 'offered');
        return { text: JSON.stringify(steps === 1 ? valuesWritten() : answerWritten('TEST', [1])) };
    };
    const { result } = await world.searched(session, { question: QUESTION, spaces: [SPACE], want: 'reason', ...markOf([ORG, 'Nobody Holdings']) });
    const answer = (result as { readonly answer: Record<string, unknown> }).answer;
    assert.deepEqual([steps, release.calls.length], [1, 1], 'one step, then the release, no tool after it');
    assert.deepEqual([answer.text, answer.marksUnused, answer.steps, answer.stated], [`${ORG} signed it.`, 1, 2, true]);
    assert.equal(holds(coreBytes(world), ORG), false);
    assert.equal(holds(coreBytes(world), 'Nobody Holdings'), false, 'a name used or not, never the core\'s');
});

// @lesson -- red with a release's body held to the nesting of the other calls (services/masker/src/server/server.ts, RELEASE_MAX_DEPTH):
// an agent that computed over lines of tables two documents state otherwise has its release refused before it is read, the request failing.
// Red with the computation's lines read on another clock than the request's (services/core/src/answer/serve.ts, the computation's now).
test('@lesson an agent\'s release after a computation over lines of tables that two documents state otherwise, read on the request\'s day: its read ledger naming the units stated twice, shown once to the destination, read as its model wrote it', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: releaseWritten(`${ORG} counted them.`, [1]), json: true }));
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: ORG, category: 'organization' }] }), release, relays: true });
    const session = await world.signIn();
    await releaseNames(world.h.scratch, PROJECT);
    const worker = await world.worker(t);
    assert.equal((await world.ingest(session, `${ORG} counted the stock of the boathouse.\n\nUnit | Count\nA1 | 1\nB1 | 11\nB2 | 12\n`)).status, 202);
    await worker.ended(3);
    assert.equal((await world.ingest(session, `${ORG} signed the lease of the boathouse for USD 1,250.75.\n\nUnit | Count\nB1 | 21\nB2 | 22\n`)).status, 202);
    await worker.ended(6);
    const [counted] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.passages WHERE text LIKE ${'%counted the stock%'}`;
    const [lease] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE text LIKE ${'%signed the lease%'}`;
    const amount = /\[AMOUNT_[0-9a-f]{16}_[0-9]+\]/u.exec(lease!.text)![0];
    let steps = 0;
    let computed = '';
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'reason') return undefined;
        steps += 1;
        if (steps === 3) computed = attempt.prompt;
        return { text: JSON.stringify(steps === 1 ? callWritten('records', { type: 'table_line', where: { doc: counted!.document_id } })
            : steps === 2 ? callWritten('private', { op: 'filter', rows: { value: 'Count', distinct: 'Unit' }, cmp: 'lt', threshold: amount }) : valuesWritten()) };
    };
    const { result } = await world.searched(session, { question: 'How many units does the boathouse count, and who counted them?', spaces: [SPACE], want: 'reason', ...markOf([ORG]) });
    const answer = (result as { readonly answer: Record<string, unknown> }).answer;
    assert.deepEqual([steps, release.calls.length, answer.text], [3, 1, `${ORG} counted them.`], 'a read, a computation, then the release, shown once');
    const sent = world.relays!.masker.exchanges.filter((e) => e.target === MASKER_PATHS.release).map((e) => JSON.parse(e.requestBody.toString('utf8')) as { readonly release: { readonly ledger: { readonly computations: ReadonlyArray<{ readonly twice: { readonly units: readonly unknown[] } }> } } });
    assert.ok(sent.length === 1 && sent[0]!.release.ledger.computations.some((c) => c.twice.units.length > 0), 'the ledger names the units stated twice');
    assert.ok(computed.includes(`"day":"${new Date(world.h.clock.now()).toISOString().slice(0, 10)}"`), 'its lines read on the request\'s day, the route\'s clock\'s');
    assert.equal(holds(coreBytes(world), ORG), false);
});

test('@lesson a mark the masker refuses is the client\'s problem clear_refused, by why, before any model reads a word; with no release configured, unconfigured', WAITS, async (t) => {
    const { world, session } = await markedWorld(t, () => assert.fail('no release'));
    const refused = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf(['4111 1111 1111 1111']) });
    assert.deepEqual([refused.answer.status, (refused.answer.body as { code: string }).code, (refused.answer.body as { issues: unknown }).issues], [400, 'clear_refused', [{ path: '/clear', code: 'card' }]]);
    const none = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const noneSession = await none.signIn();
    const unconfigured = await asked(none, noneSession, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
    assert.deepEqual([unconfigured.answer.status, (unconfigured.answer.body as { issues: unknown }).issues], [400, [{ path: '/clear', code: 'unconfigured' }]]);
    assert.equal(none.model.attempts.length + world.model.attempts.length, 0, 'no model read a word');
});

// @lesson -- red with the masker's refusal of a project that releases no name's family answered by another reason (services/core/src/
// masker/refusals.ts, refusalAnswer): its client is told the deployment configures no model, where an administrator is to switch a
// family's release on.
test('@lesson a mark in a project whose switches release no name\'s family is the client\'s problem clear_refused, unreleased, before any model reads a word', WAITS, async (t) => {
    const { world, session, release } = await markedWorld(t, () => assert.fail('no release'));
    await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'forbidden' WHERE project_id = ${PROJECT}`;
    const refused = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
    assert.deepEqual([refused.answer.status, (refused.answer.body as { code: string }).code, (refused.answer.body as { issues: unknown }).issues],
        [400, 'clear_refused', [{ path: '/clear', code: 'unreleased' }]]);
    assert.equal(world.model.attempts.length + release.calls.length, 0, 'no model read a word');
});

// @lesson -- red with the release sent whatever the levels read before it say (services/core/src/answer/serve.ts, releaseAt; services/core/
// src/repositories/clearMaterial.ts, servedInClear): a name shown to the destination after every family was switched off.
test('@lesson every family switched off once the question was masked, before the release\'s statement: no release, no line of it, the direct answer asked as any, masked', WAITS, async (t) => {
    const { world, session, release } = await markedWorld(t, () => assert.fail('no release'));
    world.model.script = () => ({ text: JSON.stringify(directWritten('TEST it was signed.', [1])) });
    world.hooks.onQuestion = async () => {
        await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) SELECT ${PROJECT}, f, 'forbidden' FROM pg_catalog.unnest(${[...EXIT_FAMILIES]}::pg_catalog.text[]) f
            ON CONFLICT (project_id, family) DO UPDATE SET clear_policy = 'forbidden'`;
    };
    const { result } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
    world.hooks.onQuestion = undefined;
    assert.deepEqual([release.calls.length, world.calls.release, world.model.attempts.length], [0, 0, 1], 'no release sent; the direct answer of the chat model');
    assert.ok(!world.model.attempts[0]!.prompt.includes(RELEASED_RULE), 'its prompt the masked one: no name stands in clear');
    assert.deepEqual([result!.answer.text, result!.answer.marksUnused], ['TEST it was signed.', 1], 'its mark unused: no name shown');
    const lines = await world.h.scratch.sql<Array<{ after_state: string }>>`SELECT after_state FROM core.audit_logs WHERE action = 'served_in_clear'`;
    assert.equal(lines.length, 0, 'no line: nothing let out');
});

// @lesson -- red with a name's family's release read nowhere (services/masker/src/calls/questionMask.ts, markFamilies; services/core/src/
// repositories/clearMaterial.ts, releasedTags): a name is shown a model where its project releases none of its family, or once an
// administrator switched its release or its exit off.
test('@lesson a name is released only where the project\'s switches release its family, read at the question and again before a value opens: another family released alone, none shown and the mark unused; its own released, then its release or its exit switched off before the release\'s statement, none shown and no line of it', WAITS, async (t) => {
    const { world, session, release } = await markedWorld(t, () => assert.fail('no release'));
    world.model.script = () => ({ text: JSON.stringify(directWritten('TEST it was signed.', [1])) });
    // The request's lines and the release's, counted: a release its statement lets no tag out of leaves the one line its answer writes.
    const lines = async () => (await world.h.scratch.sql<Array<{ served: number; released: number }>>`SELECT
        (SELECT pg_catalog.count(*)::int FROM core.audit_logs WHERE action = 'served_in_clear') AS served,
        (SELECT pg_catalog.count(*)::int FROM core.release_audits WHERE project_ref = ${PROJECT}) AS released`)[0]!;
    // A person's and a place's released, not an organization's: the mark ties to none it may show, its admission naming no tag.
    await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'forbidden' WHERE project_id = ${PROJECT} AND family = 'ORGANIZATION'`;
    const admittedTags: string[][] = [];
    world.hooks.onAdmitted = (_request, answer) => { admittedTags.push([...answer.tags]); };
    const other = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
    world.hooks.onAdmitted = undefined;
    assert.deepEqual(admittedTags, [[]], 'the admission names no tag of a family the project does not release');
    assert.deepEqual([release.calls.length, world.calls.admit, other.result!.answer.marksUnused, other.result!.answer.text], [0, 1, 1, 'TEST it was signed.'], 'another family\'s release');
    await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'on_request' WHERE project_id = ${PROJECT} AND family = 'ORGANIZATION'`;
    for (const [what, change] of [
        ['its release switched off', world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'forbidden' WHERE project_id = ${PROJECT} AND family = 'ORGANIZATION'`],
        ['its exit switched off', world.h.scratch.sql`UPDATE core.exit_switches SET clear_policy = 'forbidden' WHERE project_id = ${PROJECT} AND family = 'ORGANIZATION'`],
    ] as const) {
        world.hooks.onQuestion = async () => { await change; };
        const before = await lines();
        const { result } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
        world.hooks.onQuestion = undefined;
        const after = await lines();
        assert.deepEqual([release.calls.length, world.calls.release, result!.answer.text, after.released - before.released, after.served - before.served],
            [0, 0, 'TEST it was signed.', 0, 1], `${what}: no release, no line of it, the request's one`);
        await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'on_request', clear_policy = 'on_request' WHERE project_id = ${PROJECT} AND family = 'ORGANIZATION'`;
    }
});

// @lesson -- red with a release that shows every tag its admission tied (services/masker/src/calls/releaseCall.ts, release; services/core/
// src/answer/serve.ts, releaseAt): a name whose family's release an administrator switched off once it was admitted is shown a model.
test('@lesson a release shows the tags its statement still lets out alone: two names admitted, one\'s family switched off before the release\'s statement, the other shown, it a tag, the line the one\'s', WAITS, async (t) => {
    const { world, session, release, org } = await markedWorld(t, () => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
    world.model.script = () => assert.fail('no chat model');
    let admitted: readonly string[] = [];
    world.hooks.onAdmitted = async (_request, answer) => {
        admitted = answer.tags;
        await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'forbidden' WHERE project_id = ${PROJECT} AND family = 'PERSON'`;
    };
    const { result } = await world.searched(session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG, 'Wendeline Okkerby']) });
    world.hooks.onAdmitted = undefined;
    assert.equal(admitted.length, 2, 'both names admitted');
    assert.equal((result as { readonly answer: Record<string, unknown> }).answer.marksUnused, 1, 'the name not shown counted unused');
    assert.equal(release.calls.length, 1, 'released once');
    const { prompt } = release.calls[0]!;
    assert.ok(prompt.includes(ORG) && !prompt.includes(org), 'the name its project still releases, shown');
    assert.ok(!prompt.includes('Wendeline Okkerby') && /\[PERSON_[0-9a-f]{16}\]/u.test(prompt), 'the other, a tag');
    const lines = await world.h.scratch.sql<Array<{ tags: string[] }>>`SELECT tags FROM core.release_audits WHERE project_ref = ${PROJECT}`;
    assert.deepEqual(lines.map((line) => line.tags), [[org]], 'its line, of the one shown');
});

// @lesson -- red with a release's tie reading every source the request read (services/core/src/answer/source.ts, request): a name a key's
// reading cone alone holds is shown a model whatever the level its issuer gave the key.
test('@lesson a name a key\'s reading cone alone holds is released only at the level its issuer gave that key: under the default none, the mark unused; on request shown; held as well by the key\'s own page, shown at the default', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: ORG, category: 'organization' }, { surface: 'Wendeline Okkerby', category: 'person' }] }), release, relays: true });
    await releaseNames(world.h.scratch, PROJECT);
    const session = await world.signIn();
    assert.equal((await world.ingest(session, PAGE, { publishToSpace: true })).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    world.model.script = () => ({ text: JSON.stringify(directWritten('TEST it was signed.', [1])) });
    const elsewhere = spaceIdOf('elsewhere');
    const ask = async (asker: { readonly bearer: string; readonly key: KeyHeld }) => (await world.searched(asker, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) }, 'clear'))
        .result as { readonly answer: Record<string, unknown> };
    const forbidden = await world.issueKey({ appId: await world.newApp(), spaceIds: [elsewhere], readSpaceIds: [SPACE], operations: ['search'] });
    const held = await ask(forbidden);
    assert.deepEqual([release.calls.length, held.answer.marksUnused], [0, 1], 'the read cone under its default level: none shown, the mark unused');
    const onRequest = await world.issueKey({ appId: await world.newApp(), spaceIds: [elsewhere], readSpaceIds: [SPACE], readClearPolicy: 'on_request', operations: ['search'] });
    const shown = await ask(onRequest);
    assert.deepEqual([release.calls.length, shown.answer.text], [1, `${ORG} signed it.`], 'on request: shown');
    const own = await world.issueKey({ appId: await world.newApp(), spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['ingest', 'search'] });
    assert.equal((await world.ingest(own, `${ORG} signed the boathouse's inventory.`)).status, 202);
    await worker.ended(6);
    const ours = await ask(own);
    assert.deepEqual([release.calls.length, ours.answer.text], [2, `${ORG} signed it.`], 'its own page holds it: shown at the default');
});

// @lesson -- red with answer_with_values offered whatever its reply's rendering (services/core/src/answer/serve.ts, runAgent's `values`): a
// step of a request whose levels mask its reply is offered the names' answer, which no release can follow, and its agent is cut short.
test('@lesson a request whose key\'s levels mask its reply offers its agent no answer_with_values: its steps asked as any, its mark unused, no admission, the answer the chat model\'s', WAITS, async (t) => {
    const release = releaseDouble(() => assert.fail('no release'));
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: ORG, category: 'organization' }, { surface: 'Wendeline Okkerby', category: 'person' }] }), release, relays: true });
    await releaseNames(world.h.scratch, PROJECT);
    const appId = await world.newApp();
    await world.h.scratch.sql`UPDATE core.apps SET clear_policy = 'forbidden' WHERE app_id = ${appId}`;
    const key = await world.issueKey({ appId, spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['ingest', 'search'] });
    assert.equal((await world.ingest(key, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    world.model.script = (attempt) => (attempt.purpose === 'reason' ? { text: JSON.stringify(answerWritten('TEST it was signed.', [1])) } : undefined);
    const { result } = await world.searched(key, { question: QUESTION, spaces: [SPACE], want: 'reason', ...markOf([ORG]) }, 'clear');
    const steps = world.model.attempts.filter((attempt) => attempt.purpose === 'reason').map((attempt) => attempt.prompt);
    assert.ok(steps.length > 0 && steps.every((prompt) => !prompt.includes('answer_with_values')), 'no step offered it');
    const answer = (result as { readonly answer: Record<string, unknown> }).answer;
    assert.deepEqual([answer.text, answer.marksUnused, world.calls.admit, release.calls.length], ['TEST it was signed.', 1, 0, 0]);
});

// @lesson -- red with the release's line written whatever a key's levels read again say (services/core/src/repositories/clearMaterial.ts,
// releaseLineOf and stillOut): a name is shown a model after the key's app was set to forbid the clear.
test('@lesson a key\'s levels of the clear read again before a value opens: its app set to forbid the clear once the masker admitted the name, no release and no line of it, the answer the chat model\'s', WAITS, async (t) => {
    const release = releaseDouble(() => assert.fail('no release'));
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: ORG, category: 'organization' }, { surface: 'Wendeline Okkerby', category: 'person' }] }), release, relays: true });
    await releaseNames(world.h.scratch, PROJECT);
    const appId = await world.newApp();
    const key = await world.issueKey({ appId, spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['ingest', 'search'] });
    assert.equal((await world.ingest(key, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    world.model.script = () => ({ text: JSON.stringify(directWritten('TEST it was signed.', [1])) });
    world.hooks.onAdmitted = async () => { await world.h.scratch.sql`UPDATE core.apps SET clear_policy = 'forbidden' WHERE app_id = ${appId}`; };
    const { result } = await world.searched(key, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) }, 'clear');
    world.hooks.onAdmitted = undefined;
    assert.deepEqual([world.calls.admit, release.calls.length, world.calls.release], [1, 0, 0], 'admitted, then no release');
    const answer = (result as { readonly answer: Record<string, unknown> }).answer;
    assert.deepEqual([answer.text, answer.marksUnused], ['TEST it was signed.', 1], 'the chat model\'s answer, its mark unused: no name shown');
    assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.release_audits WHERE project_ref = ${PROJECT}`).length, 0, 'no line of a release');
});

// @lesson -- red with a released answer sealed for a key the continuation does not bind (services/masker/src/calls/releaseCall.ts, sealing,
// rpk_fp): a core that holds a key of its own reads what the destination's model wrote once it was shown the name.
test('@lesson the masker seals a released answer for the reply key the continuation binds alone: a core that hands it another is refused before the name is shown a model, nothing relayed', WAITS, async (t) => {
    const { world, session, release } = await markedWorld(t, () => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
    world.model.script = () => assert.fail('no chat model');
    const other = (await generateReplyKey()).publicJwk;
    world.hooks.beforeRelease = (request) => ('replyKey' in request.release.reply
        ? { ...request, release: { ...request.release, reply: { ...request.release.reply, replyKey: other } } } as ReleaseRequest : request);
    const { answer } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
    world.hooks.beforeRelease = undefined;
    assert.ok(answer.status >= 500, `${answer.status} ${JSON.stringify(answer.body)}`);
    assert.equal((world.answers.at(-1)!.outcome as Record<string, unknown>).maskerRefusal, 'reply_key_mismatch');
    assert.deepEqual([release.calls.length, world.model.attempts.length], [0, 0], 'the name shown no model');
});

// @lesson -- red with a release's body read loosely (services/masker/src/server/readers.ts, readRelease): a core that hands it a tag of no
// name's, or candidates its reply's member does not list, has the name shown a model all the same.
test('@lesson a release\'s body is read exactly before a name is shown: a tag of no name\'s, or candidates other than its reply\'s member lists, the core\'s defect, the destination never called', WAITS, async (t) => {
    const changes: ReadonlyArray<readonly [string, (request: ReleaseRequest) => ReleaseRequest]> = [
        ['a tag of no name\'s', (request) => ({ ...request, release: { ...request.release, tags: [...request.release.tags, '[EMAIL_0123456789abcdef]'] } })],
        ['other candidates', (request) => ({ ...request, release: { ...request.release, candidates: { ...request.release.candidates, restsOn: [] } } })],
    ];
    for (const [what, changed] of changes) {
        const { world, session, release } = await markedWorld(t, () => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
        world.model.script = () => assert.fail('no chat model');
        world.hooks.beforeRelease = changed;
        const { answer } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
        world.hooks.beforeRelease = undefined;
        assert.ok(answer.status >= 500, `${what}: ${answer.status} ${JSON.stringify(answer.body)}`);
        assert.equal(release.calls.length, 0, `${what}: the name shown no model`);
    }
});

// @lesson -- red with the release's line written once its answer comes (services/core/src/answer/serve.ts, releaseAt): a call its client
// left, the names shown to the destination, leaves no line of the release.
test('@lesson a release whose call the core leaves once the names were sent: its audit line, written before, stays; the masker\'s line of the call unanswered names its tags, its destination and its model', WAITS, async (t) => {
    const left = new AbortController();
    const made = await markedWorld(t, (call) => {
        left.abort();
        return new Promise((_resolve, reject) => { call.signal.addEventListener('abort', () => reject(new Error('TEST the masker\'s call left')), { once: true }); });
    });
    const { world } = made;
    world.hooks.releaseSignal = (signal) => AbortSignal.any([signal, left.signal]);
    world.model.script = () => assert.fail('no chat model after the names were sent');
    const { answer } = await asked(world, made.session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
    assert.notEqual(answer.status, 200, 'the request fails with its call');
    for (let i = 0; i < 20_000 && !world.maskerLines.some((text) => text.includes('masker_call_unanswered')); i++) await new Promise((resolve) => setImmediate(resolve));
    const unanswered = world.maskerLines.filter((text) => text.includes('masker_call_unanswered'));
    assert.equal(unanswered.length, 1, 'the masker\'s line of the call its client left');
    for (const field of [`"releasedTags":"${made.org}"`, '"released":1', '"destination":"test-destination"', '"model":"test-release-model"']) assert.ok(unanswered[0]!.includes(field), field);
    assert.ok(!holds(unanswered[0]!, ORG), 'never the name');
    const releases = await world.h.scratch.sql<Array<{ tags: string[] }>>`SELECT tags FROM core.release_audits WHERE project_ref = ${PROJECT}`;
    assert.deepEqual(releases.map((r) => r.tags), [[made.org]], 'its line, written before the names were sent');
});

/** The chat model where the request reads on, masked: each step of its agent answers from the first search's row, taken once sent back. */
const readsOn = (attempt: { readonly purpose: string; readonly prompt: string }) => {
    assert.notEqual(attempt.purpose, 'answer', 'no direct answer asked again, masked');
    return { text: JSON.stringify(attempt.prompt.includes('answer_with_values') ? valuesWritten() : answerWritten(READ_ON, [1])) };
};
/** What the masked agent answers once a release could not: its own words, which name no marked name. */
const READ_ON = 'TEST-the-agent-read-on';

// @lesson -- red with a release that cannot answer sealed for its reader, or told the core by more than one bit (services/masker/src/
// calls/releaseCall.ts, release); and red with the request ended there, or its direct answer asked again masked (services/core/src/answer/
// serve.ts, releaseAt and serveAnswer): the agent reads no further, or pays a model's call the release already made. Red too with an answer
// from what its model knows of the marked name taken for none (releaseCall.ts, tailOf): the reader loses what the mark was asked for. Red
// with a part of its question lost (releaseCall.ts, keepPart; replyRender.ts; serve.ts, part), or its place there only where it found one.
test('@lesson a release that answers -- from the memory, or from what its model knows -- is sealed for its reader, one length whatever it holds, no call more, no agent run; one that cannot -- a model that does not know, a part of its question, a refusal, an error, no JSON, an answer past its width -- tells the core that alone, the same bytes, and the request reads on masked: the agent to its end, the direct answer not asked again, the name shown no step after, the agent\'s answer rendered for the reader by its key, beside it the part its release found, at one length whatever it found', WAITS, async (t) => {
    type Sealed = { readonly text: string | number; readonly from: 'memory' | 'knowledge' };
    const worlds: ReadonlyArray<readonly [string, Parameters<typeof releaseDouble>[0], Sealed | typeof READ_ON]> = [
        ['short', () => ({ answer: directWritten(`${ORG}.`, [1]), json: true }), { text: `${ORG}.`, from: 'memory' }],
        ['at its width', () => ({ answer: directWritten(`${ORG} ${'x'.repeat(8_192 - ORG.length - 1)}`, [1]), json: true }), { text: 8_192, from: 'memory' }],
        ['from what its model knows', () => ({ answer: directWritten(`From what I know, ${ORG} lets boathouses.`, [], 'knowledge'), json: true }),
            { text: `From what I know, ${ORG} lets boathouses.`, from: 'knowledge' }],
        ['not known', () => ({ answer: directWritten(`I do not know who signed it with ${ORG}.`, [], 'unknown'), json: true }), READ_ON],
        ['a part of its question', () => ({ answer: directWritten(`${ORG} signed it.`, [1], 'memory', ['when it was signed']), json: true }), READ_ON],
        ['a refusal', () => ({ failed: 'refused' }), READ_ON],
        ['an error', () => ({ failed: 'unavailable' }), READ_ON],
        ['no JSON', () => ({ answer: null, json: false }), READ_ON],
        ['past its width', () => ({ answer: directWritten('x'.repeat(8_193), [1]), json: true }), READ_ON],
    ];
    const lengths = new Set<number>();
    const bits = new Set<string>();
    const readOn = new Set<number>();
    for (const [what, answered, read] of worlds) {
        const { world, session, release } = await markedWorld(t, answered);
        world.model.script = readsOn;
        const { result, body } = await world.searched(session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
        const answer = (result as { readonly answer: Record<string, unknown> }).answer;
        const [sent] = releaseAnswers(world);
        assert.deepEqual([release.calls.length, release.calls[0]!.timeoutMs], [1, ANSWER_CALL_MS - 2_000], `${what}: the name shown once, within the direct answer's time less the sealing's`);
        if (read === READ_ON) {
            bits.add(sent!);
            assert.deepEqual([answer.text, answer.reasoned, answer.steps, answer.marksUnused], [READ_ON, true, 2, 1], `${what}: the agent's answer, its model shown no name: the mark unused`);
            assert.deepEqual([world.calls.admit, world.calls.release, world.calls.completion, world.calls.render], [1, 1, 2, 1], `${what}: the agent's steps and the rendering`);
            // The release's request line beside its own, written before its names were shown; then the rendering's of the agent's answer, which the core's line names.
            const lines = await world.h.scratch.sql<Array<{ id: string }>>`SELECT id::pg_catalog.text FROM core.audit_logs WHERE action = 'served_in_clear' ORDER BY occurred_at, id`;
            assert.deepEqual([lines.length, (world.answers.at(-1)!.outcome as Record<string, unknown>).released], [2, lines[1]!.id], `${what}: two lines, the core's naming the last`);
            assert.ok(world.model.attempts.every((a) => !a.prompt.includes('answer_with_values') && !a.prompt.includes(ORG)), `${what}: no step after offers the name`);
            // Beside the agent's answer, what the release found of its question, as its model wrote it; nothing where it found none.
            const part = what === 'a part of its question' ? { from: 'memory', text: `${ORG} signed it.`, values: [] } : undefined;
            assert.deepEqual([answer.part, answer.releasedPart], [undefined, part], `${what}: the part beside the answer`);
            readOn.add((JSON.parse(body) as { readonly rendered: { readonly piece: string } }).rendered.piece.length);
        } else {
            lengths.add((JSON.parse(sent!) as { readonly rendered: { readonly piece: string } }).rendered.piece.length);
            assert.deepEqual([world.model.attempts.length, world.calls.completion, world.calls.render], [0, 0, 0], `${what}: no call more`);
            const text = typeof read.text === 'number' ? Buffer.byteLength(answer.text as string, 'utf8') : answer.text;
            assert.deepEqual([text, answer.from, answer.stated], [read.text, read.from, read.from === 'memory'], `${what}: as its model wrote it`);
        }
        assert.equal(holds(coreBytes(world), ORG), false, what);
    }
    assert.equal(lengths.size, 1, 'an answer, one length whatever it holds');
    assert.deepEqual([...bits], ['{"answered":false}'], 'every release that cannot answer, the same bytes');
    assert.equal(readOn.size, 1, 'the agent\'s answer beside its release\'s part, one length whatever the release found');
});

// @lesson -- red with a release's answer read whatever door it is sealed for (services/core/src/answer/serve.ts, releaseAt): a masker that
// seals the sealed door's reply for its own edge has the core hand its reader a released member no frame opens.
test('@lesson a release the masker answers in the other door\'s form -- at the sealed door the part sealed for its edge -- is the masker\'s failure: the request 503, nothing rendered, its lines written before and the core\'s line naming its request\'s', WAITS, async (t) => {
    const { world, session, org } = await markedWorld(t, () => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
    world.model.script = () => assert.fail('no chat model');
    world.hooks.releaseAnswered = (answer) => ('rendered' in answer ? { sealed: 'AAAA.BBBB.CCCC.DDDD' } : answer);
    const { answer } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
    assert.deepEqual([answer.status, world.calls.release, world.calls.render], [503, 1, 0]);
    const releases = await world.h.scratch.sql<Array<{ tags: string[] }>>`SELECT tags FROM core.release_audits WHERE project_ref = ${PROJECT}`;
    assert.deepEqual(releases.map((r) => r.tags), [[org]], 'its line, written before');
    const [line] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT id::pg_catalog.text FROM core.audit_logs WHERE action = 'served_in_clear'`;
    assert.equal((world.answers.at(-1)!.outcome as Record<string, unknown>).released, line!.id, 'the core\'s line names its request\'s');
});

// @lesson -- red with a release's answer read whatever its request asked of it (services/core/src/answer/serve.ts, releaseAt): a kept
// answer no thread asked for rides on a search's reply.
test('@lesson a search\'s release the masker answers with a thread\'s keeping it never asked for is the masker\'s failure: the request 503, nothing rendered', WAITS, async (t) => {
    const { world, session } = await markedWorld(t, () => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
    world.model.script = () => assert.fail('no chat model');
    world.hooks.releaseAnswered = (answer) => ('rendered' in answer ? { ...answer, kept: { blob: 'AAAA', erasureKeys: [] } } : answer);
    const { answer } = await asked(world, session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...markOf([ORG]) });
    assert.deepEqual([answer.status, world.calls.release, world.calls.render], [503, 1, 0]);
});

// @lesson -- red with a deadline passed during a release answered as the deadline's refusal (services/masker/src/server/server.ts, a call's
// last word; services/masker/src/calls/releaseCall.ts, release): the request fails where it could read on, masked.
test('@lesson a release whose call\'s deadline passes once its names were sent: the masker answers that it could not answer, and the request reads on masked -- at the direct answer the agent to its end, its answer the place of a part beside it that found none; at the agent\'s last answer its next step the last, no such place --; its line written, the masker\'s line naming its tags', WAITS, async (t) => {
    for (const [want, steps] of [['answer', 2], ['reason', 2]] as const) {
        let world: SealedWorld | null = null;
        const made = await markedWorld(t, () => { world!.maskerTimer.fireNewest(); return { answer: directWritten(`${ORG} signed it.`, [1]), json: true }; });
        world = made.world;
        world.model.script = readsOn;
        const { result, plaintext } = await world.searched(made.session, { question: QUESTION, spaces: [SPACE], want, ...markOf([ORG]) });
        const answer = (result as { readonly answer: Record<string, unknown> }).answer;
        assert.deepEqual([made.release.calls.length, releaseAnswers(world), answer.text, answer.steps, answer.marksUnused], [1, ['{"answered":false}'], READ_ON, steps, 1], want);
        // The direct answer's release alone leaves a part's place, its tags the prompt's; what it found none, its deadline passed.
        const part = (JSON.parse(plaintext) as { readonly answer: { readonly part?: { readonly tags: readonly string[] } } }).answer.part;
        assert.deepEqual([part?.tags.includes(made.org) ?? false, answer.part, answer.releasedPart], [want === 'answer', undefined, undefined], `${want}: the part's place`);
        const releases = await world.h.scratch.sql<Array<{ tags: string[] }>>`SELECT tags FROM core.release_audits WHERE project_ref = ${PROJECT}`;
        assert.deepEqual(releases.map((r) => r.tags), [[made.org]], `${want}: its line`);
        assert.ok(world.maskerLines.some((text) => text.includes('"call":"release"') && text.includes(`"releasedTags":"${made.org}"`)), `${want}: the masker's line`);
    }
});
