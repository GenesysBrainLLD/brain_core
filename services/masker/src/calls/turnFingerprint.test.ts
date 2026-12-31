// A turn asked again, on the masker's side: turn.fingerprint's F (envelope/fingerprint.ts, turnFingerprintInput) is turn.mask's, and the
// same past the envelope's life; what the turn asks beside its text -- its speaker, its mark, what it wants, its consent, its gesture --
// another F each, its conversation and its id none, which its row holds; no NER and no epoch key; an ingest's envelope refused. And its
// reply rendered under its envelope (replyRender.ts), refused where its consent is masked, its reply key another, or its phase another;
// its body read as a turn's reply's alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_VETOES, RELEASE_FAMILIES, SEALED_CLEAR, exitsOf, isTurnFingerprintAnswer, UNSET_PROFILE, type KnownIdentity } from '../../../../packages/masker-wire/src/index.ts';
import { CLEAR_WIDTH } from '../../../../packages/seal/src/index.ts';
import { proofOf } from '../envelope/testing/seal.ts';
import { nerDouble, nameOf } from '../ner/testing/nerDouble.ts';
import { readReplyRender } from '../server/readers.ts';
import { MalformedCall, MaskerRefused } from './refusal.ts';
import { replyRender } from './replyRender.ts';
import { IDEMPOTENCY_KEY, SPACE, SUBJECT, WORKSPACE, random, sealedWorld, type World } from './testing/world.ts';
import { turnFingerprint } from './turnFingerprint.ts';
import { turnMask } from './turnMask.ts';
import { openRootHeld } from './wraps.ts';
import { modelValueCanonical } from '../pipeline/modelValues.ts';
import type { NameType } from '../entities.ts';
import { identify } from '../tags/identity.ts';
import { nameWordKeys } from '../tags/mentionLookup.ts';
import { canonicalName } from '../tags/normalize.ts';
import { heldNamesOf, maskedTextEntries } from '../tags/vocabulary.ts';
import { createTurns } from './turns.ts';

const CONVERSATION = `conv_${'a1'.repeat(12)}`;
const MESSAGE = `0${'b2'.repeat(15)}b`;
const TEXT = 'Did Alice Walker pay Acme Corp $4,500 in Paris?';
const POLICY = { locale: 'en', forbidden: [], released: [...RELEASE_FAMILIES], key: null, app: null, host: null } as const;

/** A turn's envelope of this world, its header and payload over the honest ones: what it wants, its consent, its reply key. */
const turnEnvelope = (world: World, header: Readonly<Record<string, unknown>> = {}, payload: Readonly<Record<string, unknown>> = { text: TEXT }) => world.envelope({
    header: { op: 'chat', conv: CONVERSATION, csp: SPACE, msg: MESSAGE, want: 'answer', rpk: world.reply.jwk, ...header }, payload,
});
const context = (world: World) => ({ ...world.context({ operation: 'chat' }), subject: SUBJECT, policy: POLICY });
const fingerprintOf = (world: World, envelope: string) => turnFingerprint({ envelope, proof: proofOf(envelope, world.client), context: context(world), roots: [world.root] },
    { custody: world.custody, clock: world.clock });
const codeOf = (run: () => unknown) => {
    try {
        run();
        return 'answered';
    } catch (error) {
        if (error instanceof MaskerRefused) return error.code;
        throw error;
    }
};

test('@lesson a turn sealed again past its envelope\'s life gives the same F, which turn.mask gave it, and its consent\'s exits; no NER and no epoch key', async () => {
    const world = await sealedWorld();
    const ner = nerDouble({ names: [nameOf('Alice Walker', 'PERSON'), nameOf('Acme Corp', 'ORGANIZATION'), nameOf('Paris', 'LOCATION')] });
    const opened = world.custody.counts().opened;
    const first = fingerprintOf(world, turnEnvelope(world));
    assert.equal(world.custody.counts().opened - opened, 1, 'the root alone, no epoch key');
    assert.ok(isTurnFingerprintAnswer(first), 'the channel\'s strict reader takes it');
    assert.deepEqual(first.presentation, exitsOf('masked', POLICY, SEALED_CLEAR, true).presentation);
    const sealed = turnEnvelope(world);
    const masked = await turnMask({
        envelope: sealed, proof: proofOf(sealed, world.client), context: context(world), roots: [world.root], epochKeys: [world.epoch], knownIdentities: [], vetoes: NO_VETOES,
        registryGeneration: 0, profile: UNSET_PROFILE, vocabulary: { entries: new Set(), keys: new Set(), ids: new Set() }, anchors: [],
    }, { custody: world.custody, clock: world.clock, ner, random, turns: createTurns(1, 8) }, new AbortController().signal);
    assert.equal(masked.answer.fingerprint, first.fingerprint, 'turn.mask\'s F, of one input');
    const detections = ner.calls.length;
    assert.ok(detections > 0, 'the control: turn.mask asks the NER');
    world.clock.advance(66_000);
    const again = fingerprintOf(world, turnEnvelope(world, { rpk: world.client.jwk }));
    assert.deepEqual(again, first, 'another sealing, another reply key and another instant: the same request');
    assert.equal(ner.calls.length, detections, 'no NER');
});

// @lesson -- red with a turn's words read otherwise than a question's (turnMask.ts, questionDeps): a first name of a person the project
// masked, read by no model in a chat's turn, sent on in clear; red with it bound to that person past its conversation, as the chat binds none.
test('@lesson a turn is a question: its word a known person\'s name writes is masked, read by the model or not, as a person of its own, its conversation alone binding it', async () => {
    const world = await sealedWorld();
    const { keys } = openRootHeld(world.custody, WORKSPACE, [world.root]);
    const person = (name: string): KnownIdentity => {
        const canonical = canonicalName(name, 'PERSON');
        const { id } = identify(keys, 'PERSON', canonical);
        return { id, type: 'PERSON', words: nameWordKeys(keys, { id, canonical }) };
    };
    const asked = async (known: readonly KnownIdentity[]) => {
        const sealed = turnEnvelope(world, {}, { text: 'Did Konni pay the invoice?' });
        return (await turnMask({
            envelope: sealed, proof: proofOf(sealed, world.client), context: context(world), roots: [world.root], epochKeys: [world.epoch], knownIdentities: known,
            vetoes: NO_VETOES, registryGeneration: 0, profile: UNSET_PROFILE, vocabulary: { entries: new Set(), keys: new Set(), ids: new Set() }, anchors: [],
        }, { custody: world.custody, clock: world.clock, ner: nerDouble(), random, turns: createTurns(1, 8) }, new AbortController().signal)).answer.question.masked;
    };
    const own = `Did [PERSON_${identify(keys, 'PERSON', canonicalName('Konni', 'PERSON')).id}] pay the invoice?`;
    assert.equal(await asked([person('Konni Bauer')]), own);
    assert.equal(await asked([person('Konni Bauer'), person('Konni Weiss')]), own, 'two persons write it');
    assert.equal(await asked([]), 'Did Konni pay the invoice?', 'the control: no known person');
});

// @lesson -- red with the tag that the stores hold of a turn's word taken by its question alone (turnMask.ts): the thread keeps in clear what it asked
// under a tag, or two tags of one word, and an erasure of the one it names never reaches the turn.
test('@lesson a turn\'s word that the stores hold under a tag is that tag in the turn\'s write and in its question, an identity of the write, its writing in its dictionary', async () => {
    const world = await sealedWorld();
    const { keys } = openRootHeld(world.custody, WORKSPACE, [world.root]);
    const { id } = identify(keys, 'IDENTIFIER', modelValueCanonical('driving_licence', 'zhf-52'));
    const turn = async (ids: readonly string[]) => {
        const sealed = turnEnvelope(world, {}, { text: 'Who paid for zhf-52 in Paris?' });
        const { write, question } = (await turnMask({
            envelope: sealed, proof: proofOf(sealed, world.client), context: context(world), roots: [world.root], epochKeys: [world.epoch], knownIdentities: [],
            vetoes: NO_VETOES, registryGeneration: 0, profile: UNSET_PROFILE, vocabulary: { entries: new Set(), keys: new Set(), ids: new Set(ids) }, anchors: [],
        }, { custody: world.custody, clock: world.clock, ner: nerDouble({ names: [nameOf('Paris', 'LOCATION')] }), random, turns: createTurns(1, 8) }, new AbortController().signal)).answer;
        return { write, question };
    };
    const held = await turn([id]), alone = await turn([]);
    const [asked] = held.question.masked.match(/^Who paid for \[IDENTIFIER_[0-9a-f]{16}\] in \[LOCATION_[0-9a-f]{16}\]\?$/u) ?? [];
    assert.ok(asked?.includes(`[IDENTIFIER_${id}]`), held.question.masked);
    assert.deepEqual([held.write.masked, held.write.anchors, held.question.counts.takenHeld], [asked, held.question.anchors, 1]);
    assert.deepEqual(held.write.identities.map((i) => i.id).filter((one) => !alone.write.identities.some((i) => i.id === one)), [id]);
    assert.ok(held.write.vocabulary.ids.includes(id));
    assert.match(alone.write.masked, /^Who paid for zhf-52 in /u, 'the control: held nowhere');
});

// @lesson -- red with the names that a turn's view alone shows left unread, or read as the project's own (heldTags.ts, storesOf): a shop that a
// statement's line alone names is asked in clear, and the statement not found; or the turn settles a type that no context gave.
test('@lesson a turn\'s word that the stores hold as a name of its asker\'s view alone is that tag in its write and in its question, proposed as one of no context; without the view\'s names it stays', async () => {
    const world = await sealedWorld();
    const { keys } = openRootHeld(world.custody, WORKSPACE, [world.root]);
    const { id } = identify(keys, 'LOCATION', canonicalName('Zorvane', 'LOCATION'));
    const turn = async (types: ReadonlyMap<string, NameType>) => {
        const sealed = turnEnvelope(world, {}, { text: 'Who sold for Zorvane in Paris?' });
        const vocabulary = { entries: new Set(maskedTextEntries(keys, 'sold for').vocabulary.entries), keys: new Set<string>(), ids: new Set([id]), names: heldNamesOf(types) };
        const { write, question } = (await turnMask({
            envelope: sealed, proof: proofOf(sealed, world.client), context: context(world), roots: [world.root], epochKeys: [world.epoch], knownIdentities: [],
            vetoes: NO_VETOES, registryGeneration: 0, profile: UNSET_PROFILE, vocabulary, anchors: [],
        }, { custody: world.custody, clock: world.clock, ner: nerDouble({ names: [nameOf('Paris', 'LOCATION')] }), random, turns: createTurns(1, 8) }, new AbortController().signal)).answer;
        return [write.masked, question.masked, write.identities.flatMap((i) => (i.id === id ? [i.partsOnly] : []))] as const;
    };
    const [written, asked, marks] = await turn(new Map([[id, 'LOCATION']]));
    assert.ok(written.startsWith(`Who sold for [LOCATION_${id}] in `), written);
    assert.deepEqual([asked, marks], [written, [true]]);
    const without = await turn(new Map());
    assert.ok(without.slice(0, 2).every((text) => String(text).startsWith('Who sold for Zorvane in ')), 'the control');
});

test('@lesson what a turn asks beside its text is in its F, another each: its text, its speaker, its mark, what it wants, its consent, its gesture, its key; its conversation and its id are its row\'s, not F\'s', async () => {
    const world = await sealedWorld();
    const honest = fingerprintOf(world, turnEnvelope(world)).fingerprint;
    const names = ['Alice Walker'];
    const mark = { clear: names, pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(names), 'utf8')) };
    const others: ReadonlyArray<readonly [string, Readonly<Record<string, unknown>>, Readonly<Record<string, unknown>>]> = [
        ['its text', {}, { text: 'Did Alice Walker pay Acme Corp $4,600 in Paris?' }],
        ['its speaker', {}, { text: TEXT, speaker: 'agent' }],
        ['its mark', {}, { text: TEXT, ...mark }],
        ['what it wants', { want: 'reason' }, { text: TEXT }],
        ['its consent', { consent: { mode: 'clear' } }, { text: TEXT }],
        ['its gesture', { pub: '9'.repeat(32) }, { text: TEXT }],
        ['its key', { idk: '01234567-89ab-4cde-8f01-23456789abce' }, { text: TEXT }],
    ];
    const seen = new Set([honest]);
    for (const [what, header, payload] of others) {
        const other = fingerprintOf(world, turnEnvelope(world, header, payload)).fingerprint;
        assert.ok(!seen.has(other), what);
        seen.add(other);
    }
    assert.equal(IDEMPOTENCY_KEY, '01234567-89ab-4cde-8f01-23456789abcd', 'the control: the honest key is another');
    assert.equal(fingerprintOf(world, turnEnvelope(world, { conv: `conv_${'c3'.repeat(12)}`, msg: `0${'d4'.repeat(15)}d` })).fingerprint, honest,
        'another conversation and another id: the core compares them with the row its key names');
});

test('@lesson an envelope of another operation is refused by the call, as turn.mask refuses it', async () => {
    const world = await sealedWorld();
    const ingest = world.envelope();
    assert.equal(codeOf(() => turnFingerprint({ envelope: ingest, proof: proofOf(ingest, world.client), context: context(world), roots: [world.root] },
        { custody: world.custody, clock: world.clock })), 'operation_mismatch');
    assert.equal(codeOf(() => fingerprintOf(world, turnEnvelope(world))), 'answered', 'the control');
});

test('@lesson a turn asked again is rendered under its envelope: its consent in clear, its reply key and what it wants bind the rendering; a masked consent, another reply key or another phase is refused before any value opens', async () => {
    const world = await sealedWorld();
    const presentation = exitsOf('clear', POLICY, SEALED_CLEAR, true).presentation;
    const rows = JSON.stringify({ conversationId: CONVERSATION, message: MESSAGE, data: [], partial: false, presentation, memory: { offered: false, remembered: [] } });
    const render = (header: Readonly<Record<string, unknown>>, over: { readonly replyKey?: typeof world.reply.jwk; readonly answer?: boolean } = {}) => {
        const envelope = turnEnvelope(world, { consent: { mode: 'clear' }, want: 'rows', ...header });
        const answer = { want: 'answer', text: 'None.', stated: false, complete: true, partialReads: [], reasoned: false, steps: 0, restsOn: [], handles: [] };
        return replyRender({
            envelope, context: context(world), replyKey: over.replyKey ?? world.reply.jwk, proof: proofOf(envelope, world.client), operationId: 'sendMessage',
            result: over.answer === true ? JSON.stringify({ ...JSON.parse(rows), answer }) : rows,
            read: over.answer === true ? { data: [], answer: answer as never } : { data: [] },
            rendering: { policy: POLICY, rows: [], writings: [], wraps: [], names: [], released: null, ...(over.answer === true ? { answer: { cited: [], results: [], cards: [] } } : {}) },
            handles: [],
        }, { custody: world.custody, clock: world.clock, releases: { part: () => null } });
    };
    const sealed = render({});
    assert.match(sealed.answer.head, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u, 'sealed for its reply key');
    assert.equal(codeOf(() => render({}, { answer: true })), 'operation_mismatch', 'an answer under a turn of rows');
    assert.equal(codeOf(() => render({ want: 'answer' })), 'operation_mismatch', 'rows under a turn its model answers');
    assert.equal(codeOf(() => render({ want: 'answer' }, { answer: true })), 'answered', 'the control: an answer under a turn its model answers');
    assert.equal(codeOf(() => render({ consent: { mode: 'masked' } })), 'capability_scope_mismatch', 'a masked consent');
    assert.equal(codeOf(() => render({}, { replyKey: world.client.jwk })), 'reply_key_mismatch', 'another reply key than its envelope names');
    world.clock.advance(66_000);
    assert.equal(codeOf(() => render({})), 'answered', 'sealed again, past the first\'s life');
});

test('@lesson a rendering\'s body under a turn\'s envelope is read with its context a question\'s, of a turn\'s reply alone: another operation, a continuation beside it or no context, a malformed call', async () => {
    const world = await sealedWorld();
    const presentation = exitsOf('clear', POLICY, SEALED_CLEAR, true).presentation;
    const { locale: _locale, ...policy } = POLICY;
    const body = {
        envelope: turnEnvelope(world, { consent: { mode: 'clear' }, want: 'rows' }), context: context(world), replyKey: world.reply.jwk, proof: 'p', operationId: 'sendMessage',
        result: JSON.stringify({ conversationId: CONVERSATION, message: MESSAGE, data: [], partial: false, presentation, memory: { offered: false, remembered: [] } }),
        rendering: { policy, rows: [], writings: [], wraps: [], names: [], released: null },
    };
    const read = readReplyRender(body);
    assert.ok('envelope' in read && read.operationId === 'sendMessage', 'the control: read');
    assert.throws(() => readReplyRender({ ...body, operationId: 'search' }), MalformedCall, 'a search\'s reply under a turn\'s envelope');
    assert.throws(() => readReplyRender({ ...body, continuation: 'a.b.c.d' }), MalformedCall, 'a continuation beside it');
    const { context: _context, ...bare } = body;
    assert.throws(() => readReplyRender(bare), MalformedCall, 'no context');
});
