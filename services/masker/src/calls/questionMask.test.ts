// The call question.mask (calls/questionMask.ts) on a sealed search envelope: the question masked under the default and answered with nothing
// for the registry -- no proposal, no canonical, no dictionary in the clear, no vocabulary --, its Tier 3 values and its tags' forms in the
// continuation alone, which opens under K_cont to what the call bound; the admission of a search in the ingest's order, its consent, its reply
// key in either mode and its payload, which names no asker; the content's bound and the epoch's before the model; a reading dropped only
// on an entry the masker made for the project. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { thumbprint } from '../../../../packages/anchor/src/index.ts';
import { ANSWER_REQUEST_MS, EXIT_FAMILIES, familyExits, isQuestionMaskAnswer, MAX_CONTENT_UNITS, type ExitFamily, type ExitPolicy } from '../../../../packages/masker-wire/src/index.ts';
import { CLEAR_NAMES_MOST, CLEAR_NAME_BYTES, CLEAR_WIDTH } from '../../../../packages/seal/src/index.ts';
import { spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { createHash } from 'node:crypto';
import { openContinuation } from '../custody/gbcap.ts';
import { nameOf, nerDouble, type NerDoubleCall } from '../ner/testing/nerDouble.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { entryOf } from '../tags/vocabulary.ts';
import { ingestMask } from './ingestMask.ts';
import { createSessions } from './sessions.ts';
import { MaskerRefused } from './refusal.ts';
import { questionMask } from './questionMask.ts';
import { CITY, MEMORY_ID, ORGANIZATION, PERSON, random, sealedWorld, SPACE, SUBJECT, WORKSPACE, type World } from './testing/world.ts';
import { createTurns } from './turns.ts';

const NAMES = [nameOf(PERSON, 'PERSON'), nameOf(ORGANIZATION, 'ORGANIZATION'), nameOf(CITY, 'LOCATION')];
const deps = (world: World, calls: NerDoubleCall[] = []) => {
    const ner = nerDouble({ names: NAMES });
    const counted = { ...ner, detect: (texts: readonly string[], signal: AbortSignal) => { calls.push({ kind: 'detect', texts }); return ner.detect(texts, signal); } };
    return { custody: world.custody, clock: world.clock, ner: counted, random, turns: createTurns(1, 8), releasing: true };
};
const codeOf = (promise: Promise<unknown>) => promise.then(() => 'answered', (e: unknown) => (e instanceof MaskerRefused ? e.code : String(e)));
const SPACE_TWO = spaceIdOf('two');
const SPACE_THREE = spaceIdOf('three');

test('@lesson a question through the call: masked, read-only, its answer the channel\'s shape and nothing for the registry; its values in the continuation alone', async () => {
    const world = await sealedWorld();
    const question = `Did ${PERSON} pay ${ORGANIZATION} $4,500 in ${CITY}?`;
    const call = world.questionCall({}, { payload: { question, spaces: [SPACE] } });
    const { answer, counts } = await questionMask(call, deps(world), new AbortController().signal);
    assert.ok(isQuestionMaskAnswer(answer), 'the channel\'s strict reader takes it');
    assert.deepEqual(Object.keys(answer).sort(), ['anchors', 'continuation', 'counts', 'epoch', 'marks', 'maskedBy', 'masked', 'nameKeys', 'options', 'presentation'].sort(), 'no vocabulary: a question shows the stores nothing');
    assert.match(answer.masked, /^Did \[PERSON_[0-9a-f]{16}\] pay \[ORGANIZATION_[0-9a-f]{16}\] \[AMOUNT_[0-9a-f]{16}_1\] in \[LOCATION_[0-9a-f]{16}\]\?$/u);
    assert.equal(answer.anchors.length, 3);
    for (const secret of [...PERSON.split(' '), ORGANIZATION.split(' ')[0]!, CITY, '4,500']) assert.ok(question.includes(secret) && !JSON.stringify(answer).includes(secret), secret);
    assert.equal(counts.readings, 4);
    assert.equal(answer.epoch, world.epoch.counter);
    const stamp = JSON.parse(answer.maskedBy);
    assert.deepEqual([stamp.profile, stamp.question.rules, stamp.registryGeneration], [{ version: 0, off: [] }, 'question/4', 0]);
    assert.match(stamp.question.summary, /^sha256:[0-9a-f]{64}$/u, 'the summary the core handed, named by its digest');
    // The continuation: opened under K_cont, bound to this envelope's scope, consent and epoch, holding the question's values and forms.
    const opened = openContinuation(answer.continuation, (kid) => world.custody.continuationKey(kid), world.clock(), { op: 'search', ph: 'rehydrate' });
    assert.ok(opened.ok);
    assert.deepEqual([opened.body.ws, opened.body.sp, opened.body.epoch, opened.body.sub, opened.body.consent], [WORKSPACE, [SPACE], world.epoch.counter, SUBJECT, { mode: 'masked' }]);
    assert.deepEqual(opened.body.material.dictionary.tier3.map((v) => v.value), ['$4,500']);
    assert.deepEqual(opened.body.material.dictionary.forms.map((f) => f.form).sort(), [PERSON, ORGANIZATION, CITY].sort());
});

test('@lesson the admission of a search: an ingest\'s envelope is no question, nor a question an ingest\'s; its consent and its payload read strictly', async () => {
    const world = await sealedWorld();
    const d = deps(world);
    const run = (call: Parameters<typeof questionMask>[0]) => codeOf(questionMask(call, d, new AbortController().signal));
    assert.equal(await run(world.questionCall({ envelope: world.envelope() })), 'operation_mismatch', 'an ingest\'s envelope');
    assert.equal(await run(world.questionCall({}, { header: { consent: { mode: 'clear' }, rpk: undefined } })), 'consent_invalid', 'the clear with no reply key');
    assert.equal(await run(world.questionCall({}, { header: { consent: undefined } })), 'consent_missing');
    assert.equal(await run(world.questionCall({}, { header: { sp: [SPACE, SPACE_TWO] } })), 'scope_malformed', 'one Space');
    const spaces = [SPACE];
    for (const payload of [{ question: '', spaces }, { question: 'q', spaces, extra: 1 }, { question: 'q' }, { memoryId: '0'.repeat(32), content: 'x' }]) {
        assert.equal(await run(world.questionCall({}, { payload })), 'payload_invalid', JSON.stringify(payload));
    }
});

test('@lesson a search\'s envelope names its reply key in either mode: a masked one with none is refused consent_invalid, after the scope and the consent\'s presence and before the payload; a masked one with it is answered, its continuation binding the key\'s thumbprint', async () => {
    const world = await sealedWorld();
    const d = deps(world);
    const run = (call: Parameters<typeof questionMask>[0]) => codeOf(questionMask(call, d, new AbortController().signal));
    const none = { rpk: undefined };
    assert.equal(await run(world.questionCall({}, { header: none })), 'consent_invalid', 'masked, no reply key');
    assert.equal(await run(world.questionCall({}, { header: { ...none, consent: { mode: 'clear' } } })), 'consent_invalid', 'clear, no reply key');
    // In order: the scope and the consent's presence before the reply key, the reply key before the payload.
    const elsewhere = world.questionCall({}, { header: none });
    assert.equal(await run({ ...elsewhere, context: { ...elsewhere.context, workspace: 'prj_other' } }), 'scope_mismatch', 'the scope before the reply key');
    assert.equal(await run(world.questionCall({}, { header: { ...none, consent: undefined } })), 'consent_missing', 'the consent\'s presence before the reply key');
    assert.equal(await run(world.questionCall({}, { header: none, payload: { question: '' } })), 'consent_invalid', 'the reply key before the payload');
    // The permission: masked, with its reply key, answered; the continuation binds the masked consent and the key's thumbprint.
    const { answer } = await questionMask(world.questionCall({}, { header: { consent: { mode: 'masked' }, rpk: world.reply.jwk } }), d, new AbortController().signal);
    const opened = openContinuation(answer.continuation, (kid) => world.custody.continuationKey(kid), world.clock(), { op: 'search', ph: 'rehydrate' });
    assert.ok(opened.ok);
    assert.deepEqual([opened.body.consent, opened.body.rpk_fp], [{ mode: 'masked' }, thumbprint(world.reply.jwk)]);
});

test('@lesson a clear request\'s families answered by its call\'s policy: the continuation binds the families let out, or masked with its reason, and the reply says each family\'s exit; a masked request stays masked whatever the levels', async () => {
    const world = await sealedWorld();
    const rpk = world.reply.jwk;
    const ask = async (mode: 'masked' | 'clear', policy: ExitPolicy) => {
        const base = world.questionCall({}, { header: { consent: { mode }, rpk } });
        const { answer } = await questionMask({ ...base, context: { ...base.context, policy } }, deps(world), new AbortController().signal);
        const opened = openContinuation(answer.continuation, (kid) => world.custody.continuationKey(kid), world.clock(), { op: 'search', ph: 'rehydrate' });
        assert.ok(opened.ok);
        return { bound: [opened.body.consent, opened.body.reason, opened.body.rpk_fp], presentation: answer.presentation };
    };
    const open: ExitPolicy = { forbidden: [], released: [], key: null, app: null, host: null };
    const allOn = (await ask('clear', open));
    assert.deepEqual(allOn.bound, [{ mode: 'clear', families: [...EXIT_FAMILIES] }, undefined, thumbprint(rpk)]);
    assert.deepEqual(allOn.presentation, { requested: 'app_encrypted.v1', effective: 'app_encrypted.v1', families: familyExits(open) }, 'rows asked in clear, rendered and sealed for their reader');
    const switched = await ask('clear', { ...open, forbidden: ['PERSON', 'AMOUNT'] });
    assert.deepEqual(switched.bound[0], { mode: 'clear', families: EXIT_FAMILIES.filter((f) => f !== 'PERSON' && f !== 'AMOUNT') }, 'the families the switches let out');
    assert.deepEqual(switched.presentation.requested === 'app_encrypted.v1' ? [switched.presentation.families.PERSON, switched.presentation.families.EMAIL] : null,
        [{ exit: 'forbidden', by: ['project'] }, { exit: 'on_request' }]);
    for (const [policy, by] of [[{ ...open, key: 'forbidden' }, ['key']], [{ ...open, app: 'forbidden' }, ['app']], [{ ...open, forbidden: ['PERSON'], key: 'forbidden', app: 'forbidden' }, ['key', 'app']]] as const) {
        const shut = await ask('clear', policy);
        assert.deepEqual(shut.bound, [{ mode: 'masked' }, 'POLICY_REQUIRES_MASKED', thumbprint(rpk)], JSON.stringify(policy));
        assert.equal('degradedReason' in shut.presentation ? shut.presentation.degradedReason : null, 'POLICY_REQUIRES_MASKED');
        assert.deepEqual(shut.presentation.requested === 'app_encrypted.v1' ? shut.presentation.families.EMAIL : null, { exit: 'forbidden', by });
    }
    const unverified = await ask('clear', { ...open, host: 'unverified' });
    assert.deepEqual([unverified.bound[0], unverified.bound[1]], [{ mode: 'masked' }, 'HOST_UNVERIFIED']);
    // No level makes a consent: asked masked, masked whatever they say.
    for (const policy of [open, { ...open, host: 'approved' as const }, { ...open, key: 'on_request' as const, app: 'on_request' as const }]) {
        const masked = await ask('masked', policy);
        assert.deepEqual([masked.bound, masked.presentation], [[{ mode: 'masked' }, undefined, thumbprint(rpk)], { requested: 'masked', effective: 'masked' }], JSON.stringify(policy));
    }
});

// @lesson -- red with question.mask deciding a clear request's exits more than once (questionMask.ts): the presentation and the
// continuation's consent each walking the families, three walks a request.
test('@lesson a clear question\'s exits decided once: for rows, an answer and its reason, the families walked once, the continuation binding the families the reply lets out', async () => {
    const world = await sealedWorld();
    for (const [want, phase] of [['rows', 'rehydrate'], ['answer', 'answer'], ['reason', 'answer']] as const) {
        let reads = 0;
        const policy: ExitPolicy = { get forbidden() { reads += 1; return ['EMAIL' as const]; }, released: [], key: null, app: null, host: null };
        const base = world.questionCall({}, { header: { consent: { mode: 'clear' }, rpk: world.reply.jwk }, payload: { question: 'Who paid?', spaces: [SPACE], want } });
        const { answer } = await questionMask({ ...base, context: { ...base.context, policy } }, deps(world), new AbortController().signal);
        assert.equal(reads, EXIT_FAMILIES.length, `${want}: the families walked once`);
        const opened = openContinuation(answer.continuation, (kid) => world.custody.continuationKey(kid), world.clock(), { op: 'search', ph: phase });
        assert.ok(opened.ok);
        const told = answer.presentation.requested === 'app_encrypted.v1' ? answer.presentation.families : null;
        assert.ok(told !== null);
        assert.deepEqual(opened.body.consent, { mode: 'clear', families: EXIT_FAMILIES.filter((family) => told[family].exit === 'on_request') }, `${want}: what the reply lets out`);
    }
});

test('@lesson a question past the content\'s bound and a context with no epoch are refused before the model reads a word', async () => {
    const world = await sealedWorld();
    const calls: NerDoubleCall[] = [];
    const d = deps(world, calls);
    assert.equal(await codeOf(questionMask(world.questionCall({}, { payload: { question: 'a'.repeat(MAX_CONTENT_UNITS + 1), spaces: [SPACE] } }), d, new AbortController().signal)), 'content_too_long');
    const base = world.questionCall();
    assert.equal(await codeOf(questionMask({ ...base, context: { ...base.context, currentEpoch: undefined } }, d, new AbortController().signal)), 'epoch_context_missing');
    assert.equal(calls.length, 0, 'the model never asked');
    assert.equal(await codeOf(questionMask(world.questionCall(), d, AbortSignal.abort())), 'deadline_passed', 'the budget run out before its turn');
});

// @lesson -- red with the payload's `self` read as the asker's name (calls/questionMask.ts): a name the asker wrote, which the
// registry knew, turned "my" into that person's tag, and nothing tied the name to the subject the core authenticated.
test('@lesson a question\'s payload naming `self` is refused, payload_invalid, before the model reads a word, whatever name it holds; without it the first person stays as written', async () => {
    const world = await sealedWorld();
    const id = identify(world.custody.openRoot(WORKSPACE, world.root), 'PERSON', canonicalName(PERSON, 'PERSON')).id;
    const known = [{ id, type: 'PERSON' as const }];
    const calls: NerDoubleCall[] = [];
    for (const self of [PERSON, 'Brannoch Ellery', '', null]) {
        const payload = { question: 'Where is my lease?', spaces: [SPACE], self };
        assert.equal(await codeOf(questionMask(world.questionCall({ knownIdentities: known }, { payload }), deps(world, calls), new AbortController().signal)), 'payload_invalid', String(self));
    }
    assert.equal(calls.length, 0, 'the model never asked');
    const { answer } = await questionMask(world.questionCall({ knownIdentities: known }, { payload: { question: 'Where is my lease?', spaces: [SPACE] } }), deps(world, calls), new AbortController().signal);
    assert.deepEqual([answer.masked, answer.anchors, answer.nameKeys], ['Where is my lease?', [], []]);
});

// @lesson -- red with the question masked under no profile but the default (calls/questionMask.ts): a question's person masked where the
// project leaves persons in clear, and its stamp naming no version.
test('@lesson the question is masked under the profile the core hands with it, and its stamp names that profile\'s version and categories; the registry the core names decides as at an ingest', async () => {
    const world = await sealedWorld();
    const { answer } = await questionMask(world.questionCall({ registryGeneration: 7 }), deps(world), new AbortController().signal);
    assert.match(answer.masked, /^Did \[PERSON_[0-9a-f]{16}\] pay \[ORGANIZATION_[0-9a-f]{16}\] in \[LOCATION_[0-9a-f]{16}\]\?$/u);
    const stamp = JSON.parse(answer.maskedBy);
    assert.deepEqual([stamp.profile, stamp.registryGeneration], [{ version: 0, off: [] }, 7]);
    // A profile that switches the persons and the cities off: the person and the city in clear, the organization masked, the version stamped.
    const off = await questionMask(world.questionCall({ registryGeneration: 7, profile: { version: 3, off: ['person', 'city'] } }), deps(world), new AbortController().signal);
    assert.match(off.answer.masked, new RegExp(`^Did ${PERSON.split(' ')[0]} \\S+ pay \\[ORGANIZATION_[0-9a-f]{16}\\] in [^[]+\\?$`, 'u'));
    assert.deepEqual(JSON.parse(off.answer.maskedBy).profile, { version: 3, off: ['person', 'city'] });
});

test('@lesson an entry the masker did not make for this project finds nothing: one envelope, presented with summaries the core made itself or made under another root, keeps the name masked; the entries an ingest answered drop it', async () => {
    const world = await sealedWorld();
    const question = 'Which file names Velma Ardquist?';
    const call = world.questionCall({}, { payload: { question, spaces: [SPACE] } });
    const reads = { ...deps(world), ner: nerDouble({ names: [nameOf('Velma Ardquist', 'PERSON')] }) };
    const ask = async (entries: Iterable<string>) => (await questionMask({ ...call, vocabulary: { entries: new Set(entries), keys: new Set(), ids: new Set() } }, reads, new AbortController().signal)).answer.masked;
    // The core's own entries, without the masker's key: a digest of the phrase in the entry's form.
    const coreEntry = (phrase: string) => `${phrase.split(' ').length}${createHash('sha256').update(phrase).digest().subarray(0, 15).toString('base64url')}`;
    for (const summary of [[], ['riven quenfeld'], ['velma ardquist']]) assert.match(await ask(summary.map(coreEntry)), /^Which file names \[PERSON_[0-9a-f]{16}\]\?$/u, JSON.stringify(summary));
    assert.match(await ask([entryOf(TEST_KEYS, 'velma ardquist')]), /\[PERSON_/u, 'an entry made under another project\'s root');
    // The entries the masker answered for a text the project stores, which shows the name in clear: the name is dropped, the stores show it.
    const ingest = { ...deps(world), ner: nerDouble({ names: [] }), sessions: createSessions(world.clock) };
    const stored = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content: 'Notes for velma ardquist, filed.' } }) }), ingest, new AbortController().signal);
    assert.equal(stored.answer.masked, 'Notes for velma ardquist, filed.');
    assert.equal(await ask(stored.answer.vocabulary.entries), question);
});

test('@lesson a search\'s options come back as its sealed payload asked them, the unsaid at their defaults; its Spaces missing, one of another grammar or bound, or a first Space not the envelope\'s, its writers or its source off their grammars, is payload_invalid; its fields off their list fields_invalid, which the core names by the member', async () => {
    const world = await sealedWorld();
    const answered = async (payload: unknown) => (await questionMask(world.questionCall({}, { payload }), deps(world), new AbortController().signal)).answer.options;
    assert.deepEqual(await answered({ question: `Did ${PERSON} sign?`, spaces: [SPACE] }), { spaces: [SPACE], want: 'rows', limit: null, fields: null, writers: null, source: null });
    const app = `app_${'d'.repeat(24)}`;
    assert.deepEqual(await answered({ question: `Did ${PERSON} sign?`, spaces: [SPACE, SPACE_TWO], want: 'answer', limit: 5, fields: ['text', 'score'], writers: ['mine', app], source: 'said' }),
        { spaces: [SPACE, SPACE_TWO], want: 'answer', limit: 5, fields: ['text', 'score'], writers: ['mine', app], source: 'said' });
    const odd: unknown[] = [
        { spaces: [] }, { spaces: [SPACE_TWO, SPACE] }, { spaces: [SPACE, SPACE] }, { spaces: [SPACE, 'a/b'] }, { spaces: Array.from({ length: 51 }, (_, n) => (n === 0 ? SPACE : spaceIdOf(`s${n}`))) },
        { want: 'everything' }, { want: null }, { limit: 0 }, { limit: 51 }, { limit: 2.5 }, { limit: '5' }, { fields: [] }, { fields: ['Text'] }, { fields: ['text', 'text'] },
        { fields: 'text' }, { spaces: SPACE }, { spaces: undefined }, { writers: [] }, { writers: ['mine', 'mine'] }, { writers: [PERSON] }, { writers: 'mine' },
        { source: 'person' }, { source: ['said'] },
    ];
    for (const over of odd) {
        assert.equal(await codeOf(questionMask(world.questionCall({}, { payload: { question: `Did ${PERSON} sign?`, spaces: [SPACE], ...over as object } }), deps(world),
            new AbortController().signal)), 'fields' in (over as object) ? 'fields_invalid' : 'payload_invalid', JSON.stringify(over).slice(0, 80));
    }
});

// @lesson -- red with the continuation bound to the envelope's one Space and to no request (calls/questionMask.ts): a search the client
// signed over two Spaces left its later calls one Space, an answer's continuation died at 21 s in the phase of the rows' rehydration, and
// nothing tied a later call to the question it masked or to the results its computations make.
test('@lesson a search\'s continuation binds its request: the phase its want asks for, the Spaces its payload signed, the masked question\'s digest, a results namespace fresh from the masker\'s random source', async () => {
    const world = await sealedWorld();
    const answerSeconds = ANSWER_REQUEST_MS / 1000 + 1;
    const open = (continuation: string, ph: string) => openContinuation(continuation, (kid) => world.custody.continuationKey(kid), world.clock(), { op: 'search', ph });
    const ask = async (payload: Record<string, unknown>, d = deps(world)) => (await questionMask(world.questionCall({}, { payload: { question: `Did ${PERSON} pay ${ORGANIZATION}?`, ...payload } }), d,
        new AbortController().signal)).answer;
    for (const want of ['answer', 'reason'] as const) {
        const answer = await ask({ spaces: [SPACE, SPACE_TWO, SPACE_THREE], want });
        const opened = open(answer.continuation, 'answer');
        assert.ok(opened.ok, `${want}: the phase answer`);
        assert.equal(opened.header.exp, opened.body.iat + answerSeconds, `${want}: alive for the answer's deadline and its grace`);
        assert.equal(open(answer.continuation, 'rehydrate').ok, false, `${want}: no rehydration of rows`);
        assert.deepEqual(opened.body.sp, [SPACE, SPACE_TWO, SPACE_THREE], `${want}: the Spaces the client signed, the envelope's first`);
        assert.equal(opened.body.qd, createHash('sha256').update(answer.masked, 'utf8').digest('hex'), `${want}: the masked question's digest`);
        assert.match(opened.body.rn, /^[0-9a-f]{16}$/u);
    }
    const rows = await ask({ spaces: [SPACE, SPACE_TWO] });
    const opened = open(rows.continuation, 'rehydrate');
    assert.ok(opened.ok, 'rows: the phase of their rehydration');
    assert.deepEqual([opened.header.exp - opened.body.iat, opened.body.sp], [21, [SPACE, SPACE_TWO]]);
    assert.equal(open(rows.continuation, 'answer').ok, false, 'rows: no answer');
    // The results namespace: drawn at each call from the masker's source, whatever the question.
    const namespaces = new Set<string>();
    for (let i = 0; i < 3; i++) {
        const o = open((await ask({ spaces: [SPACE], want: 'answer' })).continuation, 'answer');
        assert.ok(o.ok);
        namespaces.add(o.body.rn);
    }
    assert.equal(namespaces.size, 3, 'a fresh namespace each call');
    const drawn: number[] = [];
    const fixed = { ...deps(world), random: (n: number) => { drawn.push(n); return new Uint8Array(n).fill(0x5e); } };
    const fromSource = open((await ask({ spaces: [SPACE], want: 'answer' }, fixed)).continuation, 'answer');
    assert.ok(fromSource.ok);
    assert.equal(fromSource.body.rn, '5e'.repeat(8), 'the masker\'s own source');
});

/** A mark as a client seals it: its names and the zeros that bring their JSON to CLEAR_WIDTH. */
const markOf = (names: readonly string[]) => ({ clear: names, pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(names), 'utf8')) });

test('@lesson a search\'s mark: its names sealed in the continuation alone, one width whatever they are and however many, the core told how many and none of them', async () => {
    const world = await sealedWorld();
    const rpk = world.reply.jwk;
    const ask = async (names: readonly string[]) => {
        const call = world.questionCall({}, { header: { consent: { mode: 'clear' }, rpk }, payload: { question: `Did ${PERSON} pay ${ORGANIZATION}?`, spaces: [SPACE], want: 'answer', ...markOf(names) } });
        return (await questionMask(call, deps(world), new AbortController().signal)).answer;
    };
    const lengths = new Set<number>();
    // A short name of letters alone, long enough that the continuation's base64url, new at each call, holds it by chance at about one call in
    // 10^18: a name of three letters would stand in it about once in 76 calls.
    for (const names of [[ORGANIZATION], [PERSON, ORGANIZATION], ['Velmorandine'], Array.from({ length: CLEAR_NAMES_MOST }, (_, i) => `${'Ω'.repeat(CLEAR_NAME_BYTES / 2 - 1)}${i}`)]) {
        const answer = await ask(names);
        assert.ok(isQuestionMaskAnswer(answer), 'the channel\'s strict reader takes it');
        for (const marks of [-1, 1.5, CLEAR_NAMES_MOST + 1]) assert.equal(isQuestionMaskAnswer({ ...answer, marks }), false, `marks ${marks}: refused by the core's reader`);
        assert.equal(answer.marks, names.length, 'how many names, never one');
        for (const name of names) assert.ok(!JSON.stringify(answer).includes(name), `${name}: in no member the core reads`);
        const opened = openContinuation(answer.continuation, (kid) => world.custody.continuationKey(kid), world.clock(), { op: 'search', ph: 'answer' });
        assert.ok(opened.ok);
        assert.deepEqual(opened.body.cl, names, 'sealed as written');
        lengths.add(answer.continuation.length);
    }
    assert.equal(lengths.size, 1, 'the continuation as long whatever names are marked');
    const none = await questionMask(world.questionCall({}, { header: { consent: { mode: 'clear' }, rpk }, payload: { question: `Did ${PERSON} pay ${ORGANIZATION}?`, spaces: [SPACE], want: 'answer' } }),
        deps(world), new AbortController().signal);
    assert.equal(none.answer.marks, 0, 'no mark, none');
    const unmarked = openContinuation(none.answer.continuation, (kid) => world.custody.continuationKey(kid), world.clock(), { op: 'search', ph: 'answer' });
    assert.ok(unmarked.ok);
    assert.equal(unmarked.body.cl, undefined);
});

/** A mark's terms: what the request wants and the mode it asks, the mark's pad, whether the masker has a destination, the families released. */
type MarkTerms = { readonly want?: string; readonly mode?: 'masked' | 'clear'; readonly pad?: string; readonly releasing?: boolean; readonly released?: readonly ExitFamily[] };

/** What question.mask comes to on `world` for a search marking `names` under `terms`: its refusal's code or answered, and the texts its model read. */
async function markedOn(world: World, names: readonly string[] | null, terms: MarkTerms = {}) {
    const calls: NerDoubleCall[] = [];
    const mark = names === null ? {} : { ...markOf(names), ...(terms.pad === undefined ? {} : { pad: terms.pad }) };
    const asked = world.questionCall({}, { header: { consent: { mode: terms.mode ?? 'clear' }, rpk: world.reply.jwk }, payload: { question: `Did ${PERSON} pay ${ORGANIZATION}?`, spaces: [SPACE], want: terms.want ?? 'answer', ...mark } });
    const call = terms.released === undefined ? asked : { ...asked, context: { ...asked.context, policy: { ...asked.context.policy, released: terms.released } } };
    const code = await codeOf(questionMask(call, { ...deps(world, calls), releasing: terms.releasing ?? true }, new AbortController().signal));
    return { code, read: calls.length };
}

test('@lesson a mark refused before any model reads a word, by why and never by a name: a search for its rows alone, one asked masked, a masker with no destination, a project that releases no name\'s family, then a name of a kind never shown; its form, clear_invalid', async () => {
    const world = await sealedWorld();
    const run = (names: readonly string[] | null, terms: MarkTerms = {}) => markedOn(world, names, terms);
    for (const [names, code] of [[['4111 1111 1111 1111'], 'clear_card'], [['EUR 1,200.00'], 'clear_amount'], [['o.vantry@example.org'], 'clear_identifier'], [['+44 20 7946 0958'], 'clear_unnamed']] as const) {
        assert.deepEqual(await run([ORGANIZATION, ...names]), { code, read: 0 }, code);
    }
    assert.deepEqual(await run([ORGANIZATION], { want: 'rows' }), { code: 'clear_rows', read: 0 }, 'rows: no model to show it to');
    assert.deepEqual(await run([ORGANIZATION], { mode: 'masked' }), { code: 'clear_masked', read: 0 }, 'asked masked: the clear exit not asked');
    assert.deepEqual(await run([ORGANIZATION], { releasing: false }), { code: 'clear_unconfigured', read: 0 }, 'no destination: none to show it to');
    assert.deepEqual(await run([ORGANIZATION], { released: [] }), { code: 'clear_unreleased', read: 0 }, 'no name\'s family released: none may be shown');
    assert.deepEqual(await run([ORGANIZATION], { released: ['ORGANIZATION'] }), { code: 'answered', read: 1 }, 'one released: the mark held');
    // Where no release could be, a name of a kind never shown is refused by the request's condition: nothing told of what the names are.
    for (const [terms, code] of [[{ want: 'rows' }, 'clear_rows'], [{ mode: 'masked' }, 'clear_masked'], [{ releasing: false }, 'clear_unconfigured'], [{ released: [] }, 'clear_unreleased']] as const) {
        assert.deepEqual(await run(['4111 1111 1111 1111'], terms), { code, read: 0 }, `a card's number, ${code}`);
    }
    assert.deepEqual(await run([ORGANIZATION], { pad: '0' }), { code: 'clear_invalid', read: 0 }, 'a pad off its width');
    assert.deepEqual(await run(null, { want: 'rows', mode: 'masked' }), { code: 'answered', read: 1 }, 'the control: no mark, masked rows');
});

// @lesson -- red with two of a mark's refusals checked in another order (calls/questionMask.ts, heldMark): a request that meets both told
// the later's code -- a search for rows asked masked told it was asked masked --, another order than the one the credential's view and
// the edge give a client.
test('@lesson a mark whose request meets two refusals at once is refused by the first in their order, each pair of the next: rows before asked masked, asked masked before no destination, no destination before no name\'s family released, none released before a name of a kind never shown; all at once, rows; no model reads a word', async () => {
    const world = await sealedWorld();
    const card = '4111 1111 1111 1111';
    for (const [names, terms, code] of [
        [[ORGANIZATION], { want: 'rows', mode: 'masked' }, 'clear_rows'],
        [[ORGANIZATION], { mode: 'masked', releasing: false }, 'clear_masked'],
        [[ORGANIZATION], { releasing: false, released: [] }, 'clear_unconfigured'],
        [[card], { released: [] }, 'clear_unreleased'],
        [[card], { want: 'rows', mode: 'masked', releasing: false, released: [] }, 'clear_rows'],
    ] as const) {
        assert.deepEqual(await markedOn(world, names, terms), { code, read: 0 }, `${JSON.stringify(terms)}, ${names.join()}`);
    }
});
