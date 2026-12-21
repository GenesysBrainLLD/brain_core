// The call ingest.fingerprint and what it proves: the same content resealed past the envelope's life gives the same F, whatever the sealing; another
// content another F, a Tier 3 value alone different another F, where the masked text is one; no NER and no epoch key touched, the double's calls counted and the custody's opens;
// a dump of the core holding the key's digest and F confirms no guessed content, where K_idem, which the masker alone derives, does (the control); and ingest.mask's F is this one's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { canonicalJson } from '../canonicalJson.ts';
import { idempotencyFingerprint, idempotencyKeyDigest, FINGERPRINT_FORM } from '../envelope/fingerprint.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { ingestFingerprint } from './ingestFingerprint.ts';
import { ingestMask } from './ingestMask.ts';
import { createTurns } from './turns.ts';
import { createSessions } from './sessions.ts';
import { MaskerRefused } from './refusal.ts';
import { CONTENT, IDEMPOTENCY_KEY, MEMORY_ID, PERSON, SPACE, WORKSPACE, random, sealedWorld, type World } from './testing/world.ts';

const fingerprint = (world: World, over: Parameters<World['envelope']>[0] = {}) => ingestFingerprint(world.fingerprintCall({ envelope: world.envelope(over) }), { custody: world.custody, clock: world.clock });
const payload = (content: string, more: object = {}) => ({ memoryId: MEMORY_ID, content, ...more });

test('resealed past the envelope\'s life with the same key, the same content gives the same F; each sealing another envelope; ingest.mask\'s F is this one', async () => {
    const world = await sealedWorld();
    const first = world.envelope();
    const before = ingestFingerprint(world.fingerprintCall({ envelope: first }), { custody: world.custody, clock: world.clock });
    assert.match(before.fingerprint, /^[0-9a-f]{64}$/);
    assert.equal(before.idempotencyKeyDigest, createHash('sha256').update(IDEMPOTENCY_KEY, 'utf8').digest('hex'));
    // Past the first's 60 s and its tolerance, which the clock moved: the first is refused, a resealing passes.
    world.clock.advance(66_000);
    assert.throws(() => ingestFingerprint(world.fingerprintCall({ envelope: first }), { custody: world.custody, clock: world.clock }), (e: unknown) => e instanceof MaskerRefused && e.code === 'envelope_expired');
    const resealed = world.envelope();
    assert.notEqual(resealed, first);
    const after = ingestFingerprint(world.fingerprintCall({ envelope: resealed }), { custody: world.custody, clock: world.clock });
    assert.deepEqual(after, before);
    const ner = nerDouble({ names: [{ surface: PERSON, category: 'person' }] });
    const masked = await ingestMask(world.maskCall({ envelope: world.envelope() }), { custody: world.custody, clock: world.clock, ner, random, turns: createTurns(1, 8), sessions: createSessions(world.clock) }, new AbortController().signal);
    assert.equal(masked.answer.fingerprint, before.fingerprint);
    assert.equal(masked.answer.idempotencyKeyDigest, before.idempotencyKeyDigest);
    // The members' order is no request's: the payload's canonical JSON is what is bound.
    const reordered = world.envelope({ raw: Buffer.from(`{"content":${JSON.stringify(CONTENT)},"memoryId":"${MEMORY_ID}"}`, 'utf8') });
    assert.equal(ingestFingerprint(world.fingerprintCall({ envelope: reordered }), { custody: world.custody, clock: world.clock }).fingerprint, before.fingerprint);
});

test('@lesson another content, and a Tier 3 value alone different, another F: the masked text, one with its namespace aside, could not tell them', async () => {
    const world = await sealedWorld();
    const honest = fingerprint(world, { payload: payload('Paid $10.00 to Bob Stone.') }).fingerprint;
    assert.notEqual(fingerprint(world, { payload: payload('Paid $10.00 to Bob Shaw.') }).fingerprint, honest, 'another name');
    assert.notEqual(fingerprint(world, { payload: payload('Paid $90.00 to Bob Stone.') }).fingerprint, honest, 'the Tier 3 value alone');
    // On the real mask(): those two masked the same but for their namespace.
    const maskOf = async (content: string) => (await ingestMask(world.maskCall({ envelope: world.envelope({ payload: payload(content) }) }), { custody: world.custody, clock: world.clock, ner: nerDouble({ names: [{ surface: 'Bob Stone', category: 'person' }] }), random, turns: createTurns(1, 8), sessions: createSessions(world.clock) }, new AbortController().signal)).answer;
    const [ten, ninety] = [await maskOf('Paid $10.00 to Bob Stone.'), await maskOf('Paid $90.00 to Bob Stone.')];
    assert.equal(ten.masked.replaceAll(ten.namespace, 'NS'), ninety.masked.replaceAll(ninety.namespace, 'NS'));
    assert.notEqual(ten.fingerprint, ninety.fingerprint);
    // Every other part it covers: the memory id, the provenance, the key, the Space, the workspace.
    assert.notEqual(fingerprint(world, { payload: { memoryId: `0${'f'.repeat(31)}`, content: 'Paid $10.00 to Bob Stone.' } }).fingerprint, honest);
    assert.notEqual(fingerprint(world, { payload: payload('Paid $10.00 to Bob Stone.', { provenance: { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '2' } }) }).fingerprint, honest);
    const other = '00000000-0000-4000-8000-000000000001';
    const otherKey = fingerprint(world, { header: { idk: other }, payload: payload('Paid $10.00 to Bob Stone.') });
    assert.notEqual(otherKey.fingerprint, honest, 'two operations of one content: the core cannot see they hold one');
    assert.equal(otherKey.idempotencyKeyDigest, idempotencyKeyDigest(other));
    const idem = new Uint8Array(32).fill(9);
    const input = { idempotencyKey: IDEMPOTENCY_KEY, workspace: WORKSPACE, space: SPACE, operation: 'ingest', payload: payload(CONTENT) };
    const base = idempotencyFingerprint(idem, input);
    for (const moved of [{ workspace: 'prj_other' }, { space: 'space_hr' }, { operation: 'search' }, { idempotencyKey: `${IDEMPOTENCY_KEY}x` }]) {
        assert.notEqual(idempotencyFingerprint(idem, { ...input, ...moved }), base, JSON.stringify(moved));
    }
    // Each part with its length before it: two splits of one text are two messages.
    assert.notEqual(idempotencyFingerprint(idem, { ...input, workspace: 'ab', space: 'c' }), idempotencyFingerprint(idem, { ...input, workspace: 'a', space: 'bc' }));
    assert.equal(FINGERPRINT_FORM, 'gbidem/1');
});

test('the publication is in F: asked for, another F; false, the F of none; and ingest.mask carries it back as the request\'s, under that F', async () => {
    const world = await sealedWorld();
    const none = fingerprint(world, { payload: payload(CONTENT) }).fingerprint;
    const published = fingerprint(world, { payload: payload(CONTENT, { publishToSpace: true }) }).fingerprint;
    assert.notEqual(published, none);
    assert.equal(fingerprint(world, { payload: payload(CONTENT, { publishToSpace: false }) }).fingerprint, none);
    const ner = nerDouble({ names: [{ surface: PERSON, category: 'person' }] });
    const mask = async (more: object) => (await ingestMask(world.maskCall({ envelope: world.envelope({ payload: payload(CONTENT, more) }) }), { custody: world.custody, clock: world.clock, ner, random, turns: createTurns(1, 8), sessions: createSessions(world.clock) }, new AbortController().signal)).answer;
    const asked = await mask({ publishToSpace: true });
    assert.deepEqual([asked.request, asked.fingerprint], [{ memoryId: MEMORY_ID, publishToSpace: true }, published]);
    const plain = await mask({ publishToSpace: false });
    assert.deepEqual([plain.request, plain.fingerprint], [{ memoryId: MEMORY_ID }, none]);
});

test('no NER and no epoch key touched: the double\'s calls counted, no wrap of an epoch in the call, one open for the root alone', async () => {
    const world = await sealedWorld();
    const ner = nerDouble();
    const before = world.custody.counts();
    const once = ingestFingerprint(world.fingerprintCall(), { custody: world.custody, clock: world.clock });
    assert.match(once.fingerprint, /^[0-9a-f]{64}$/);
    assert.deepEqual(ner.calls, []);
    assert.equal(world.custody.counts().opened - before.opened, 1, 'the root\'s, and no other');
    // The control: the call that masks does ask the model, and opens the epoch key too.
    const masked = world.custody.counts();
    await ingestMask(world.maskCall(), { custody: world.custody, clock: world.clock, ner, random, turns: createTurns(1, 8), sessions: createSessions(world.clock) }, new AbortController().signal);
    assert.ok(ner.calls.length > 0);
    assert.equal(world.custody.counts().opened - masked.opened, 1, 'the epoch key\'s; the root, in the cache');
    assert.equal('epochKeys' in world.fingerprintCall(), false);
});

test('the same checks as the masking, each with its code: the envelope of one workspace with the wrap of another in its two forms, the proof, the expiry, the consent', async () => {
    const world = await sealedWorld();
    const code = (over: Parameters<World['fingerprintCall']>[0]) => {
        try {
            ingestFingerprint(world.fingerprintCall(over), { custody: world.custody, clock: world.clock });
            return 'answered';
        } catch (error) {
            if (error instanceof MaskerRefused) return error.code;
            throw error;
        }
    };
    const rootOfB = world.custody.mintWorkspaceRoot('prj_b');
    assert.equal(code({ roots: [rootOfB] }), 'wrap_unopenable');
    assert.equal(code({ roots: [rootOfB], context: world.context({ workspace: 'prj_b' }) }), 'scope_mismatch');
    assert.equal(code({ proof: 'x' }), 'client_proof_invalid');
    assert.equal(code({ envelope: world.envelope({ header: { consent: { mode: 'clear' } } }) }), 'consent_not_given');
    assert.equal(code({ envelope: world.envelope({ header: { iat: 0, exp: 1 } }) }), 'envelope_expired');
    assert.equal(code({ roots: [] }), 'wrap_key_unknown');
    assert.equal(code({}), 'answered');
});

test('@lesson a dump of the core holding the key, its digest and F confirms no guessed content; K_idem, which it does not hold, does (the control)', async () => {
    const world = await sealedWorld();
    const secret = 'yes';
    const dump = fingerprint(world, { payload: payload(secret) });
    const guesses = ['no', 'maybe', secret];
    // What a core can compute with what it holds: the digest it stores, the key, plain and keyed digests of each guess under any of them, in the form of the core's own ingest fingerprint and in this one's.
    const message = (content: string, key: string) => [FINGERPRINT_FORM, key, WORKSPACE, SPACE, 'ingest', canonicalJson(payload(content))].map((part) => `${Buffer.byteLength(part)}:${part}`).join('');
    const attempts = (content: string): string[] => {
        const text = message(content, IDEMPOTENCY_KEY);
        const keys = [IDEMPOTENCY_KEY, dump.idempotencyKeyDigest, Buffer.from(dump.idempotencyKeyDigest, 'hex').toString('latin1'), ''];
        return [
            createHash('sha256').update(content).digest('hex'),
            createHash('sha256').update(text).digest('hex'),
            ...keys.flatMap((k) => [createHmac('sha256', k).update(text).digest('hex'), createHmac('sha256', k).update(content).digest('hex')]),
        ];
    };
    for (const guess of guesses) assert.ok(!attempts(guess).includes(dump.fingerprint), `the core confirms ${guess}`);
    // With K_idem the content is confirmed, and the others are not: F does bind the content, and what stands between is the key.
    const { keys } = { keys: world.custody.openRoot(WORKSPACE, world.root) };
    const under = (content: string) => idempotencyFingerprint(keys.idem, { idempotencyKey: IDEMPOTENCY_KEY, workspace: WORKSPACE, space: SPACE, operation: 'ingest', payload: payload(content) });
    assert.equal(under(secret), dump.fingerprint);
    assert.notEqual(under('no'), dump.fingerprint);
    assert.notEqual(under('maybe'), dump.fingerprint);
});
