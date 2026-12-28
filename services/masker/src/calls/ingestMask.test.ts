// The call ingest.mask on the NER's double: what it answers is exactly IngestMaskAnswer, nothing in clear but what is masked; the
// dictionary and the values open under the epoch the context says is current and rehydrate the masked text; the envelope of one workspace
// with the wrap of another, in two forms; the epoch's refusals; which kid it opens; the mask's failures as the channel's refusals;
// WINDOW_PLAN and detectWindowed with no hook of a measure; the known identities keeping the registry's saved type; a dictionary
// past its most pieces refused before any job; a value past 1,024 bytes redacted and counted; and the canary, in a scan with its positive
// control. A page's URL writings in clear, the pairs its dictionary keeps of two identities it proposes, within their bound.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { DEFAULT_CAP_BYTES, FIXED_BYTES, MAX_PIECES, NONCE_BYTES, blobEpoch, openFamilyDictionary, openRegistryValue, sealFamilyDictionary, shapeOf, type Random } from '../codec/gbc1.ts';
import { freshSymmetricKey } from '../custody/keyring.ts';
import { WRAP_KID_LABEL, sealSelfWrap } from '../custody/gbwrap.ts';
import { rotateEpochByHand } from '../custody/testing/rotation.ts';
import { createHash, randomBytes } from 'node:crypto';
import { decodeMasked, isVocabularyEntry, parseTags, type ParsedTag } from '../../../../packages/gbtag/src/index.ts';
import { contractStretches, escapedLines, renderRecords, unescapedLines, type TypedField } from '../../../../packages/masker-wire/src/index.ts';
import { stampText, maskedBy } from '../maskedBy.ts';
import { NER_MODEL, WINDOW_PLAN } from '../ner/model.ts';
import { NerTimedOut, NerUnavailable, type NerPort, type NerSpan } from '../ner/port.ts';
import { letters, nameOf, nerDouble, type DoubleName, type NerDoubleOptions } from '../ner/testing/nerDouble.ts';
import { modelView, windowsOf } from '../ner/windows.ts';
import { heldRecords, ingestMask, maskWithoutEnvelope, sealDictionary, type IngestCallDeps } from './ingestMask.ts';
import { TAG_TYPE, type Reading } from '../categories.ts';
import type { FamilyDictionary, Tier12Type } from '../entities.ts';
import { MaskerRefused } from './refusal.ts';
import { callTime, createRuntimeGate, createTurns, gatedPort } from './turns.ts';
import { createSessions, type Sessions } from './sessions.ts';
import type { SecondaryCache } from '../pipeline/secondaryCache.ts';
import { CITY, CONTENT, IDEMPOTENCY_KEY, MEMORY_ID, ORGANIZATION, PERSON, SPACE, WORKSPACE, random, sealedWorld, type World } from './testing/world.ts';
import { productMaskDeps } from '../pipeline/product.ts';
import { identify } from '../tags/identity.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { PHRASE_MOST_UNITS, entryOf, maskedTextEntries } from '../tags/vocabulary.ts';
import { MAX_CONTENT_UNITS, MAX_ENTITY_ANCHORS, MAX_MENTION_LOOKUP_PAIRS, MAX_URL_WRITINGS, type IngestMaskAnswer, type MaskerRefusal } from '../../../../packages/masker-wire/src/index.ts';
import { mask } from '../pipeline/mask.ts';
import { urlWritingCanonical } from '../pipeline/urls.ts';
import { contentTokens, MAX_MODEL_TOKENS, modelTokens } from '../ner/tokens.ts';
import { UNSET_PROFILE, type MaskingProfile } from '../../../../packages/masker-wire/src/index.ts';
import { DEFAULT_PROFILE } from '../categories.ts';

const NAMES = [{ surface: PERSON, category: 'person' }, { surface: ORGANIZATION, category: 'organization' }, { surface: CITY, category: 'city' }] as const;
const honestNer = (options: NerDoubleOptions = {}) => nerDouble({ names: NAMES, ...options });
const signal = () => new AbortController().signal;
const depsOf = (world: World, ner: NerPort = honestNer(), r: Random = random): IngestCallDeps => ({ custody: world.custody, clock: world.clock, ner, random: r, turns: createTurns(1, 8), sessions: createSessions(world.clock) });

async function refusalOf(run: () => Promise<unknown>): Promise<MaskerRefusal | 'answered'> {
    try {
        await run();
        return 'answered';
    } catch (error) {
        if (error instanceof MaskerRefused) return error.code;
        throw error;
    }
}

const bytes = (text: string) => decodeBase64url(text) as Uint8Array;

/** The Space's epoch key as a test reads it: decrypting is the core's never, the client's who holds it, a suite's here. */
const epochKeyOf = (world: World, wrap = world.epoch) => world.custody.openEpochKey(WORKSPACE, SPACE, wrap, 'decrypt');

test('the answer is exactly what the channel declares; the dictionary and each value open under the epoch it says, and rehydrate the masked text', async () => {
    const world = await sealedWorld();
    const { answer, counts } = await ingestMask(world.maskCall(), depsOf(world), signal());
    assert.deepEqual(Object.keys(answer).sort(), ['anchors', 'dictionary', 'epoch', 'erasureKeys', 'fingerprint', 'idempotencyKeyDigest', 'identities', 'masked', 'maskedBy', 'mentionLookup',
        'namespace', 'pieceKeys', 'redactedLarge', 'request', 'tier3Tags', 'uncountedEntries', 'urlWritings', 'values', 'vocabulary']);
    // The masked text's vocabulary, as the masker makes it under the workspace's root: the entries of the phrases it shows, its tags' ids;
    // and apart, of a word past a phrase's bound, which the content holds none of.
    const keys = world.custody.openRoot(WORKSPACE, world.root);
    assert.deepEqual(answer.vocabulary, maskedTextEntries(keys, answer.masked).vocabulary);
    assert.deepEqual(answer.uncountedEntries, []);
    assert.deepEqual(answer.vocabulary.ids, answer.anchors.map((a) => a.slice(-17, -1)).sort());
    assert.ok(answer.vocabulary.entries.length > 0 && answer.vocabulary.entries.every(isVocabularyEntry));
    assert.deepEqual([counts.vocabularyEntries, counts.vocabularyIds], [answer.vocabulary.entries.length, 3]);
    // The amount the content holds, its one Tier 3 value: an amount's reading does not say whose it is.
    assert.deepEqual(answer.tier3Tags, [{ tag: `[AMOUNT_${answer.namespace}_1]`, personal: false }]);
    // No profile set, every category masked: no name is left in clear, so no name takes a key.
    assert.deepEqual([answer.erasureKeys, answer.pieceKeys], [[], []]);
    // The content writes no URL: no writing takes an identity of its own.
    assert.deepEqual(answer.urlWritings, []);
    assert.equal(answer.epoch, world.epoch.counter);
    assert.equal(answer.request.memoryId, MEMORY_ID);
    assert.equal(answer.request.metadata, undefined);
    assert.equal(answer.idempotencyKeyDigest, createHash('sha256').update(IDEMPOTENCY_KEY, 'utf8').digest('hex'));
    assert.match(answer.fingerprint, /^[0-9a-f]{64}$/);
    assert.match(answer.namespace, /^[0-9a-f]{16}$/);
    assert.deepEqual(answer.identities.map((i) => Object.keys(i).sort().join()),
        answer.identities.map((i) => (i.type === 'PERSON' ? 'class,commitment,id,type,words' : 'class,commitment,id,type')), 'no canonical among them, a person\'s name\'s word keys');
    // The forms' piece, then the values' (docs/architecture/formats/codec.md): the content holds an amount.
    assert.deepEqual(counts.pieces, 2);
    assert.deepEqual([counts.identities, counts.tier3], [3, 1]);
    const key = epochKeyOf(world);
    const dictionary = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: answer.namespace }, answer.dictionary.map(bytes));
    const decoded = decodeMasked(answer.masked, (tag: ParsedTag) => {
        if (tag.kind === 'tier12') return dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined;
        return tag.kind === 'tier3' && tag.namespace === answer.namespace ? dictionary.tier3.find((v) => v.type === tag.type && v.counter === tag.counter)?.value ?? undefined : undefined;
    });
    assert.equal(decoded, CONTENT, 'the masked text comes back whole, from what was sealed alone');
    // A page's write keeps its registry: an occurrence for each Tier 1 or 2 tag of its masked text, its surface one of its entity's.
    const tags = parseTags(answer.masked).filter((t) => t.kind === 'tier12');
    assert.deepEqual(dictionary.occurrences?.map((o) => o.id), [...tags.map((t) => (t as { readonly id: string }).id)].sort());
    for (const value of answer.values) {
        assert.equal(blobEpoch(bytes(value.blob)), answer.epoch);
        assert.ok([PERSON, ORGANIZATION, CITY].map((name) => name.toLowerCase()).includes(openRegistryValue(key, { workspace: WORKSPACE, space: SPACE, entity: value.id }, bytes(value.blob))));
    }
    assert.deepEqual(answer.values.map((v) => v.id).sort(), answer.identities.map((i) => i.id).sort());
    // A page's provenance is handed back as it came.
    const provenance = { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '2', docType: 'pdf' };
    const withProvenance = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content: CONTENT, provenance } }) }), depsOf(world), signal());
    assert.deepEqual(withProvenance.answer.request, { memoryId: MEMORY_ID, metadata: provenance });
});

test('@lesson a canary in the envelope leaves the masker in no member of the answer; a sentinel the recognition does not see, left visible, fails the same scan', async () => {
    const CANARY = 'Zebulon Quixtar';
    const SENTINEL = 'visible sentinel of the scan';
    const content = `${CANARY} wrote ${SENTINEL} from ${CITY}, and ${CANARY.split(' ')[0]} paid $4,711.13.`;
    const world = await sealedWorld();
    const ner = nerDouble({ names: [{ surface: CANARY, category: 'person' }, { surface: CITY, category: 'city' }] });
    const { answer } = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content } }) }), depsOf(world, ner), signal());
    const scanned = JSON.stringify(answer);
    const holds = (what: string) => scanned.toLowerCase().includes(what.toLowerCase());
    for (const secret of [CANARY, CANARY.split(' ')[0]!, CANARY.split(' ')[1]!, '$4,711.13', '4,711.13', CITY]) assert.ok(!holds(secret), `the answer holds ${secret}`);
    assert.ok(holds(SENTINEL), 'the positive control: the scan finds what is left visible');
    assert.ok(answer.masked.includes(SENTINEL));
});

test('the envelope of A with the wrap of B, in two forms: the core saying A, wrap_unopenable; the core saying B, scope_mismatch', async () => {
    const world = await sealedWorld();
    const rootOfB = world.custody.mintWorkspaceRoot('prj_b');
    const epochOfB = world.custody.mintSpaceEpochKey('prj_b', SPACE);
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ roots: [rootOfB] }), depsOf(world), signal())), 'wrap_unopenable', 'the AAD from the envelope\'s ws');
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ context: world.context({ workspace: 'prj_b' }), roots: [rootOfB], epochKeys: [epochOfB] }), depsOf(world), signal())), 'scope_mismatch');
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ epochKeys: [epochOfB] }), depsOf(world), signal())), 'wrap_unopenable', 'the epoch key of B, under A');
    const otherSpace = world.custody.mintSpaceEpochKey(WORKSPACE, 'space_hr');
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ epochKeys: [otherSpace] }), depsOf(world), signal())), 'wrap_unopenable', 'an epoch key of another Space');
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ epochKeys: [{ ...otherSpace, space: SPACE }] }), depsOf(world), signal())), 'wrap_unopenable', 'relabelled: its row says this Space');
});

test('the epoch at the call: none in the context, a wrap of another counter, a retired one; the current one seals', async () => {
    const world = await sealedWorld();
    const wrapKey = world.material.wrapKeys[0]!;
    const rotated = rotateEpochByHand(wrapKey, world.epoch);
    const call = (over: Parameters<World['maskCall']>[0]) => ingestMask(world.maskCall(over), depsOf(world), signal());
    assert.equal(await refusalOf(() => call({ context: world.context({ currentEpoch: undefined }) })), 'epoch_context_missing');
    // The old wrap in flight, the new epoch in the context.
    assert.equal(await refusalOf(() => call({ context: world.context({ currentEpoch: 1 }), epochKeys: [world.epoch] })), 'epoch_not_current');
    // A retired wrap brought to write, whatever the context says of it.
    assert.equal(await refusalOf(() => call({ context: world.context({ currentEpoch: 0 }), epochKeys: [rotated.retired] })), 'epoch_retired');
    assert.equal(await refusalOf(() => call({ context: world.context({ currentEpoch: 1 }), epochKeys: [rotated.retired] })), 'epoch_retired');
    // The current wrap, with the context behind it: another counter.
    assert.equal(await refusalOf(() => call({ context: world.context({ currentEpoch: 0 }), epochKeys: [rotated.current] })), 'epoch_not_current');
    // A wrap the masker did not write is its forgery's refusal, whatever it claims: the use is read once it is authentic.
    const forged = { ...rotated.current, blob: new Uint8Array(randomBytes(60)) };
    assert.equal(await refusalOf(() => call({ context: world.context({ currentEpoch: 9 }), epochKeys: [forged] })), 'wrap_unopenable');
    const { answer } = await call({ context: world.context({ currentEpoch: 1 }), epochKeys: [rotated.current] });
    assert.equal(answer.epoch, 1);
    const newKey = world.custody.openEpochKey(WORKSPACE, SPACE, rotated.current, 'decrypt');
    const context = { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: answer.namespace };
    assert.equal(openFamilyDictionary(newKey, context, answer.dictionary.map(bytes)).forms.length, 3, 'the new key opens it');
    assert.throws(() => openFamilyDictionary(epochKeyOf(world), context, answer.dictionary.map(bytes)), /material_unauthentic/, 'the old key, which the member removed holds, does not');
});

test('which kid: the core carries every wrap in service, one per kid, and the masker opens the one it holds, its current first; none it holds is wrap_key_unknown', async () => {
    const [first, second] = [freshSymmetricKey(WRAP_KID_LABEL, random), freshSymmetricKey(WRAP_KID_LABEL, random)];
    const world = await sealedWorld({ wrapKeys: [first, second] });
    assert.equal(world.custody.wrapKid(), first.kid);
    const absent = freshSymmetricKey(WRAP_KID_LABEL, random);
    const sealedUnder = (key: typeof first, purpose: 1 | 2, space: string | null) => ({
        workspace: WORKSPACE, purpose, space, counter: 0, kid: key.kid,
        blob: sealSelfWrap(key.key, { purpose, workspace: WORKSPACE, space, recipient: key.kid, counter: 0 }, new Uint8Array(randomBytes(32))),
    });
    const rootAbsent = sealedUnder(absent, 1, null);
    const rootSecond = sealedUnder(second, 1, null);
    const epochAbsent = sealedUnder(absent, 2, SPACE);
    const epochSecond = sealedUnder(second, 2, SPACE);
    // Another replica's rows first: a kid this masker does not hold is passed over, and the one it holds is opened.
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ roots: [rootAbsent, rootSecond], epochKeys: [epochAbsent, epochSecond] }), depsOf(world), signal())), 'answered');
    // Its current kid before another it holds, whatever their order.
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ roots: [rootSecond, world.root], epochKeys: [epochSecond, world.epoch] }), depsOf(world), signal())), 'answered');
    const a = await ingestMask(world.maskCall({ roots: [rootSecond, world.root] }), depsOf(world), signal());
    const b = await ingestMask(world.maskCall({ roots: [world.root] }), depsOf(world), signal());
    assert.deepEqual(a.answer.anchors, b.answer.anchors, 'the tags of its current root, not the other\'s');
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ roots: [rootAbsent] }), depsOf(world), signal())), 'wrap_key_unknown');
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ roots: [] }), depsOf(world), signal())), 'wrap_key_unknown');
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ epochKeys: [epochAbsent] }), depsOf(world), signal())), 'wrap_key_unknown');
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ epochKeys: [] }), depsOf(world), signal())), 'wrap_key_unknown');
});

test('the root\'s generation in masked_by is the wrap\'s counter: a stamp of generation 2 from a root of generation 2', async () => {
    const world = await sealedWorld();
    const key = world.material.wrapKeys[0]!;
    const secondGeneration = { workspace: WORKSPACE, purpose: 1 as const, space: null, counter: 2, kid: key.kid, blob: sealSelfWrap(key.key, { purpose: 1, workspace: WORKSPACE, space: null, recipient: key.kid, counter: 2 }, new Uint8Array(randomBytes(32))) };
    const at2 = await ingestMask(world.maskCall({ roots: [secondGeneration] }), depsOf(world), signal());
    const at0 = await ingestMask(world.maskCall(), depsOf(world), signal());
    assert.equal(JSON.parse(at2.answer.maskedBy).rootGeneration, 2);
    assert.equal(JSON.parse(at0.answer.maskedBy).rootGeneration, 0);
    assert.notEqual(at2.answer.anchors[0], at0.answer.anchors[0], 'another generation, other tags');
});

test('mask()\'s failures, each the channel\'s refusal: the model unavailable, the call\'s budget run out, the model\'s own timeout, refusing, and an input of no UTF-16; never a word of them', async () => {
    const world = await sealedWorld();
    const call = (ner: NerPort, over: Parameters<World['maskCall']>[0] = {}, s = signal()) => ingestMask(world.maskCall(over), depsOf(world, ner), s);
    assert.equal(await refusalOf(() => call(honestNer({ fail: 'unavailable' }))), 'ner_unavailable');
    const hanging = new AbortController();
    const hung = refusalOf(() => call(honestNer({ fail: 'hang' }), {}, hanging.signal));
    await new Promise((resolve) => setImmediate(resolve));
    hanging.abort();
    assert.equal(await hung, 'deadline_passed', 'the call\'s budget run out while the model read');
    const gone = new AbortController();
    gone.abort();
    const unasked = honestNer();
    assert.equal(await refusalOf(() => call(unasked, {}, gone.signal)), 'deadline_passed', 'a signal aborted before the model was asked');
    assert.deepEqual(unasked.calls, [], 'and the model never asked');
    // The adapter's own bound on a request, the call's budget still running: the model's timeout, told apart from the call's.
    const slow: NerPort = { ...honestNer(), detect: async () => { throw new NerTimedOut(); } };
    assert.equal(await refusalOf(() => call(slow)), 'ner_timeout');
    const refusing: NerPort = { ...honestNer({ maxChars: 3 }), maxChars: NER_MODEL.limits.maxChars };
    assert.equal(await refusalOf(() => call(refusing)), 'ner_refused');
    const lone = world.envelope({ raw: Buffer.from(`{"memoryId":"${MEMORY_ID}","content":"a \\ud800 b"}`, 'utf8') });
    assert.equal(await refusalOf(() => call(honestNer(), { envelope: lone })), 'mask_input_refused');
    // A throw of no code of mask()'s own stays what it is: the server's 500, never a refusal said in its place.
    const broken: NerPort = { ...honestNer(), detect: async () => { throw new RangeError(`the model's text: ${PERSON}`); } };
    await assert.rejects(() => call(broken), RangeError);
    // What the engine says of a stack that ran out is the one that lasts: the sealed route's suite reads it from a pattern, on a text of 7.8 million characters.
    const exhausted: NerPort = { ...honestNer(), detect: async () => { throw new RangeError('Maximum call stack size exceeded'); } };
    assert.equal(await refusalOf(() => call(exhausted)), 'content_too_complex');
    const answerWrong: NerPort = { ...honestNer(), detect: async () => [] };
    assert.equal(await refusalOf(() => call(answerWrong)), 'ner_unavailable', 'an answer of another shape');
    const unavailable: NerPort = { ...honestNer(), detect: async () => { throw new NerUnavailable(); } };
    assert.equal(await refusalOf(() => call(unavailable)), 'ner_unavailable');
});

test('the product\'s composition reads WINDOW_PLAN with detectWindowed and no hook of a measure: every detector read, the stamp the windows the model got', async () => {
    const deps = productMaskDeps({ keys: TEST_KEYS, ner: honestNer(), random, rootGeneration: 0, knownTypes: new Map(), vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE });
    assert.deepEqual(Object.keys(deps).sort(), ['findNames', 'keys', 'knownTypes', 'ner', 'profile', 'random', 'rootGeneration', 'vetoes', 'windowPlan']);
    assert.deepEqual(deps.windowPlan, WINDOW_PLAN);
    const world = await sealedWorld();
    const words = Array.from({ length: 2_000 }, (_, i) => `word${i}`).join(' ');
    const ner = honestNer();
    const { answer } = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content: words } }) }), depsOf(world, ner), signal());
    const detected = ner.calls.filter((c) => c.kind === 'detect');
    assert.equal(detected.length, 1, 'one detect call');
    assert.deepEqual(detected[0]!.texts, windowsOf(words, WINDOW_PLAN).map((w) => modelView(words.slice(w.start, w.end))), 'the windows of the plan, in the model\'s view');
    assert.ok(detected[0]!.texts.length > 1, 'more than one window: the plan is read');
    assert.equal(answer.maskedBy, stampText(maskedBy(ner.identity, null, WINDOW_PLAN, 0, 0, DEFAULT_PROFILE)), 'the stamp names that plan');
    // Every detector read: the e-mail, the amount and the IBAN no model named.
    const detectors = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content: 'Write to jo@example.com about $5.00, or pay IBAN GB82 WEST 1234 5698 7654 32.' } }) }), depsOf(world), signal());
    assert.equal(parseTags(detectors.answer.masked).length, 3);
    // The product's modules name no measure's hook.
    const read = (path: string) => readFileSync(join(import.meta.dirname, path), 'utf8');
    for (const file of ['ingestMask.ts', '../pipeline/product.ts']) assert.ok(!/\bdetect\s*:/.test(read(file)), file);
});

test('the known identities keep their saved types and the new names their readings\' types; the model reads the text in one call and is asked nothing else', async () => {
    const world = await sealedWorld();
    const plain = honestNer();
    const first = await ingestMask(world.maskCall(), depsOf(world, plain), signal());
    assert.deepEqual(plain.calls.map((c) => c.kind), ['detect']);
    assert.equal(first.counts.proposed, 3);
    const city = first.answer.identities.find((i) => i.type === 'LOCATION')!;
    const known = honestNer();
    const second = await ingestMask(world.maskCall({ knownIdentities: [{ id: city.id, type: 'ORGANIZATION' }] }), depsOf(world, known), signal());
    assert.deepEqual(known.calls.map((c) => c.kind), ['detect']);
    assert.equal(second.answer.identities.find((i) => i.id === city.id)!.type, 'ORGANIZATION');
    assert.equal(second.counts.proposed, 2);
    assert.ok(second.answer.anchors.includes(`[ORGANIZATION_${city.id}]`));
});

test('the dictionary in pieces: past one blob, k of them, each bound to its number and its count; past the most pieces, dictionary_too_large, before any job', async () => {
    const world = await sealedWorld();
    // Distinct amounts on their lines, as many as the content's bounds hold, each a counter of its own and a slot at the amounts' cap: more
    // than one blob holds. Written with no thousands' separators, a few of the model's tokens each.
    const amount = (i: number) => `$${1_000_000_000_000 + i}.${String(i % 90 + 10)}`;
    const lines = Array.from({ length: Math.floor((MAX_CONTENT_UNITS + 1) / (amount(0).length + 1)) }, (_, i) => amount(i));
    // As many of them as the model's tokens hold, found by halves.
    let low = 0;
    let high = lines.length;
    while (low < high) {
        const mid = (low + high + 1) >> 1;
        if (contentTokens(lines.slice(0, mid).join('\n')) <= MAX_MODEL_TOKENS) low = mid;
        else high = mid - 1;
    }
    const many = low;
    const distinct = lines.slice(0, many).join('\n');
    assert.ok(distinct.length <= MAX_CONTENT_UNITS && contentTokens(distinct) <= MAX_MODEL_TOKENS, `${distinct.length} units, ${contentTokens(distinct)} tokens`);
    const { answer, counts } = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content: distinct } }) }), depsOf(world, nerDouble()), signal());
    assert.ok(answer.dictionary.length > 1 && answer.dictionary.length === counts.pieces, `${answer.dictionary.length} pieces`);
    for (const piece of answer.dictionary) assert.ok(bytes(piece).length <= DEFAULT_CAP_BYTES, 'each within the cap');
    const key = epochKeyOf(world);
    const context = { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: answer.namespace };
    assert.equal(openFamilyDictionary(key, context, answer.dictionary.map(bytes)).tier3.length, many);
    // A piece taken away opens nothing of the rest: its values come back unresolved, never wrong.
    assert.throws(() => openFamilyDictionary(key, context, answer.dictionary.slice(0, -1).map(bytes)), /material_unauthentic/);
    assert.throws(() => openFamilyDictionary(key, context, [...answer.dictionary].reverse().map(bytes)), /material_unauthentic/);
    // Past the most pieces: one more blob is refused, before the core has anything to enqueue, whatever the dictionary holds -- here no value
    // --: a masked text whose amounts' counters run from 1 to as many as the values' pieces hold, a slot each beside no name, and one more.
    const counters = Math.floor(((MAX_PIECES - 1) * (DEFAULT_CAP_BYTES - FIXED_BYTES) - 5) / (2 + 64));
    const page = await mask(CONTENT, productMaskDeps({ keys: TEST_KEYS, ner: honestNer(), random, rootGeneration: 0, knownTypes: new Map(), vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE }), signal());
    const counted = (last: number) => ({ ...page, masked: `[AMOUNT_${page.namespace}_1] to [AMOUNT_${page.namespace}_${last}]`, dictionary: { tier3: [], forms: [] } });
    const sealed = (last: number) => sealDictionary(counted(last), epochKeyOf(world), world.epoch.counter, { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID }, random);
    assert.equal(await refusalOf(async () => sealed(counters + 1)), 'dictionary_too_large');
    assert.equal(sealed(counters).length, MAX_PIECES, 'the control: at its last piece');
});

test('@lesson the densest pages the content\'s bounds let in -- a tag a token, a name a line, 512 names each in its sixteen cases, an entity past 16 surfaces, a pair for each name a URL writes otherwise -- seal their dictionary in the pieces their tags make, within MAX_PIECES, whatever it holds; a line more past the content\'s units, content_too_long', async () => {
    const world = await sealedWorld();
    // The longest run of `words` within the content's units and the model's tokens.
    const fill = (words: readonly string[]): string => {
        let [low, high] = [0, words.length];
        while (low < high) {
            const mid = (low + high + 1) >> 1;
            const text = words.slice(0, mid).join(' ');
            if (text.length <= MAX_CONTENT_UNITS && contentTokens(text) <= MAX_MODEL_TOKENS) low = mid;
            else high = mid - 1;
        }
        return words.slice(0, low).join(' ');
    };
    const caseOf = (word: string, k: number) => [...word].map((c, i) => ((k >> i) & 1 ? c.toUpperCase() : c)).join('');
    const space = PERSON.indexOf(' ');
    const letter = (n: number) => String.fromCharCode(97 + (n % 26));
    const four = Array.from({ length: 512 }, (_, i) => `${letter(i)}${letter(i / 26)}${letter(i / 676 + 7)}q`);
    // 255 people, each two identities, and the URLs' host the 511th.
    const people = Array.from({ length: 255 }, (_, i) => [`Quill${letter(i)}${letter(i / 26)}`, `Vendar${letter(i / 26)}${letter(i)}`] as const);
    // Each page and how dense its masking is: every one fits within the most pieces.
    const lines = Array.from({ length: Math.floor((MAX_CONTENT_UNITS + 1) / 3) }, () => 'Li').join('\n');
    const pages: ReadonlyArray<readonly [string, string, readonly DoubleName[], boolean, (d: FamilyDictionary) => boolean]> = [
        ['a tag a token', fill(Array.from({ length: MAX_CONTENT_UNITS }, () => 'Li')), [nameOf('Li', 'PERSON')], true, (d) => d.occurrences!.length > 6_000],
        ['a name a line', lines, [nameOf('Li', 'PERSON')], true, (d) => d.occurrences!.length === 6_667],
        ['512 names, each in its sixteen cases', fill(Array.from({ length: MAX_CONTENT_UNITS }, (_, k) => caseOf(four[k % 512]!, Math.floor(k / 512)))),
            four.map((n) => nameOf(`${n[0]!.toUpperCase()}${n.slice(1)}`, 'PERSON')), true, (d) => d.forms.length > 3_000 && new Set(d.forms.map((f) => f.id)).size === 512],
        ['an entity past 16 surfaces', fill(Array.from({ length: MAX_CONTENT_UNITS }, (_, k) => { const w = caseOf(PERSON.toLowerCase().replace(' ', ''), k); return `${w.slice(0, space)} ${w.slice(space)}`; })),
            [nameOf(PERSON, 'PERSON')], true, (d) => d.occurrences!.filter((o) => o.place >= 16).length > 1_000],
        ['a pair for each name a URL writes otherwise', fill(people.map(([first, last]) => `${first} ${last} https://ex.io/${first.toLowerCase()}-${last.toLowerCase()}`)),
            people.map(([first, last]) => nameOf(`${first} ${last}`, 'PERSON')), true, (d) => (d.urlWritings ?? []).length === 255],
    ];
    const key = epochKeyOf(world);
    for (const [what, content, names, fits, dense] of pages) {
        const masking = await mask(content, productMaskDeps({ keys: TEST_KEYS, ner: nerDouble({ names }), random, rootGeneration: 0, knownTypes: new Map(), vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE }), signal());
        assert.ok(dense(masking.dictionary), `${what}: as dense as it says`);
        const call = () => ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content } }) }), depsOf(world, nerDouble({ names })), signal());
        assert.ok(fits, what);
        const { answer } = await call();
        assert.ok(answer.dictionary.length <= MAX_PIECES, `${what}: ${answer.dictionary.length} pieces`);
        const context = { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: answer.namespace };
        const dictionary = openFamilyDictionary(key, context, answer.dictionary.map(bytes));
        assert.ok(dense(dictionary), `${what}: sealed as dense`);
        // Its pieces are its masked text's alone: each as long as a dictionary of no value of that text's shape takes.
        const none = sealFamilyDictionary(key, world.epoch.counter, context, { tier3: [], forms: [] }, shapeOf([answer.masked], answer.namespace, true), random);
        assert.deepEqual(answer.dictionary.map((piece) => bytes(piece).length), none.map((piece) => piece.length), `${what}: ${answer.dictionary.length} pieces`);
        // In clear, each pair the dictionary keeps whose identity in the writing's place the answer proposes: a person the prose names, here.
        const proposed = new Set(answer.identities.map((i) => i.id));
        assert.deepEqual(answer.urlWritings, (dictionary.urlWritings ?? []).filter((p) => proposed.has(p.inPlaceOf)), `${what}: the pairs in clear`);
        assert.equal(answer.urlWritings.length, (dictionary.urlWritings ?? []).length, `${what}: every pair in clear`);
    }
    // A line more, past the content's units: refused before the model reads a word.
    const ner = nerDouble({ names: [nameOf('Li', 'PERSON')] });
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content: `${lines}\nLi` } }) }), depsOf(world, ner), signal())), 'content_too_long');
    assert.equal(ner.calls.length, 0, 'the model never asked');
});

test('a value past 1,024 bytes is redacted and counted, in the answer and in no blob', async () => {
    const world = await sealedWorld();
    const long = `${'Longname '.repeat(200)}Smith`;
    const ner = nerDouble({ names: [{ surface: long, category: 'organization' }] });
    const { answer } = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content: `Paid ${long} today.` } }) }), depsOf(world, ner), signal());
    assert.equal(answer.redactedLarge, 1);
    assert.ok(answer.masked.includes('[REDACTED]'));
    assert.ok(!JSON.stringify(answer).includes('Longname'));
    assert.equal(answer.values.length, 0);
});

// @lesson -- red with a Tier 3 value redacted past 1,024 bytes as a name is (pipeline/mask.ts, planMask): its tag gone, and a count the
// core reads in the answer, its stage's outcome and its line.
test('@lesson a Tier 3 value past 1,024 bytes keeps its tag, held too_long and uncounted: the answer and its pieces those of an address within its cap', async () => {
    const world = await sealedWorld();
    const key = world.custody.openEpochKey(WORKSPACE, SPACE, world.epoch, 'decrypt');
    const words = (n: number) => Array.from({ length: n }, (_, i) => `Wordsworth${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + (Math.floor(i / 26) % 26))}`).join(' ');
    const answerOf = async (address: string) => {
        const ner = nerDouble({ names: [{ surface: address, category: 'address' }], maxChars: 100_000 });
        const { answer } = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content: `Paid at ${address} today.` } }) }), depsOf(world, ner), signal());
        const opened = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: answer.namespace }, answer.dictionary.map(bytes));
        return { answer, values: opened.tier3.map((v) => v.value) };
    };
    const [within, past] = [`12 ${words(9)} Road`, `12 ${words(84)} Road`];
    assert.deepEqual([Buffer.byteLength(within), Buffer.byteLength(past)], [124, 1099], 'within an address\'s 128 bytes, and past 1,024');
    const [a, b] = [await answerOf(within), await answerOf(past)];
    const shown = (masked: string, namespace: string) => masked.replaceAll(namespace, 'NS');
    assert.deepEqual([shown(b.answer.masked, b.answer.namespace), b.answer.redactedLarge], ['Paid at [ADDRESS_NS_1] today.', 0]);
    assert.deepEqual([shown(a.answer.masked, a.answer.namespace), a.answer.redactedLarge], ['Paid at [ADDRESS_NS_1] today.', 0], 'the control');
    assert.deepEqual([a.values, b.values], [[within], [null]], 'held, and held too_long');
    assert.deepEqual(b.answer.dictionary.map((piece) => bytes(piece).length), a.answer.dictionary.map((piece) => bytes(piece).length), 'pieces of one length');
});

// ---------------------------------------------------------------- the bounds the masker holds before the model's work

/** A line of the world's names, a few of the model's tokens. */
const MET = `Met ${PERSON} in ${CITY}. `;
/** A content of exactly `units` UTF-16 units, its last character outside the BMP: two units, as the model's windows count them. */
const ofUnits = (units: number) => `${MET.repeat(Math.ceil(units / MET.length)).slice(0, units - 2)}\u{1F600}`;
/** `n` persons on their lines, each a full name, then its initial with its surname: 2n canonicals, n identities once the initial is read a person's. */
function pairs(n: number, initials: 'PERSON' | 'LOCATION' = 'PERSON'): { readonly text: string; readonly names: DoubleName[] } {
    const names: DoubleName[] = [];
    const lines: string[] = [];
    for (let i = 0; i < n; i++) {
        const full = `Adam Qzx${letters(i)}`;
        const initial = `A Qzx${letters(i)}`;
        names.push({ surface: full, category: 'person' }, { surface: initial, category: initials === 'PERSON' ? 'person' : 'city' });
        lines.push(`${full} signed. ${initial} replied.`);
    }
    return { text: lines.join('\n'), names };
}
const maskOf = (world: World, content: string, ner: NerPort, deps: Partial<IngestCallDeps> = {}) =>
    ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content } }) }), { ...depsOf(world, ner), ...deps }, signal());

// @lesson -- red with the content's bound checked once the model's turn is taken, or not before the model reads it (calls/ingestMask.ts): a
// content past it waits for a turn another call holds, or is read by the model.
test('@lesson a content past its bound is refused once its envelope is open, before it waits for the model\'s turn and before the model reads a word; at its bound, in UTF-16 units, it is read', async () => {
    const world = await sealedWorld();
    const at = ofUnits(MAX_CONTENT_UNITS);
    assert.equal(at.length, MAX_CONTENT_UNITS);
    assert.ok(contentTokens(at) <= MAX_MODEL_TOKENS, `the control: at its units, within the model's tokens: ${contentTokens(at)}`);
    const read = honestNer();
    const { answer } = await maskOf(world, at, read);
    assert.ok(read.calls.some((c) => c.kind === 'detect') && answer.anchors.length > 0, 'the model read it');
    // The only turn held by another call, its queue of none: a refusal that waited for a turn would be masker_busy.
    const turns = createTurns(1, 0);
    const held = await turns.take(signal());
    for (const past of [`${at}x`, ofUnits(MAX_CONTENT_UNITS + 1), `${at.slice(0, -2)}xyz`]) {
        assert.equal(past.length, MAX_CONTENT_UNITS + 1);
        const unasked = honestNer();
        assert.equal(await refusalOf(() => maskOf(world, past, unasked, { turns })), 'content_too_long');
        assert.deepEqual(unasked.calls, [], 'no call to the model');
    }
    held();
    // A turn free: the refusal comes before the model reads a word, not from a turn it could not take.
    const free = honestNer();
    assert.equal(await refusalOf(() => maskOf(world, `${at}x`, free)), 'content_too_long');
    assert.deepEqual(free.calls, [], 'a turn free: no call to the model');
});

// @lesson -- red with a page bounded by the model's tokens as well as its units (calls/ingestMask.ts, maskWithoutEnvelope): a page within its
// units and past the tokens refused, content_too_long, where the model reads it in its windows (ner/windows.ts) and it is answered as one page.
test('@lesson a page one token past the model\'s tokens is read as one at the bound is, the model reading it in its windows, each text within the tokens of one; and shapes of several tokens a character, within the page\'s units, are read so too', async () => {
    const world = await sealedWorld();
    // At the bound and one token past it: words of one token, "1", and a full stop, two (the word start and the mark).
    const at = `${'1 '.repeat(MAX_MODEL_TOKENS - 2)}.`;
    const past = `${'1 '.repeat(MAX_MODEL_TOKENS - 1)}.`;
    assert.deepEqual([contentTokens(at), contentTokens(past), past.length <= MAX_CONTENT_UNITS], [MAX_MODEL_TOKENS, MAX_MODEL_TOKENS + 1, true]);
    // Within the page's units, each far past the model's tokens: marks, a word each and two tokens; a run of U+FB2D, one word and three
    // tokens a unit; U+2ADC, three tokens a word; emoji, two; and literals the escape doubles, each of them two tokens in the clear text
    // and four in the text the model reads.
    const shapes: Array<[string, string]> = [['at the bound', at], ['one token past the bound', past], ['marks', '!'.repeat(6_000)],
        ['a run of U+FB2D', String.fromCharCode(0xfb2d).repeat(3_000)], ['U+2ADC', String.fromCharCode(0x2adc).repeat(3_000)],
        ['emoji', String.fromCodePoint(0x1f600).repeat(4_100)], ['escaped literals', String.fromCharCode(0x27e6).repeat(3_000)]];
    for (const [name, text] of shapes) {
        assert.ok(text.length <= MAX_CONTENT_UNITS, name);
        const read = honestNer();
        const { answer } = await maskOf(world, text, read);
        const texts = read.calls.flatMap((c) => c.texts);
        assert.ok(texts.length > 0 && answer.masked.length >= text.length && answer.namespace !== '', `${name}: read and answered as one page`);
        assert.ok(texts.every((t) => t.length <= NER_MODEL.limits.maxChars && modelTokens(t) <= WINDOW_PLAN.widthTokens), `${name}: each text the model read in its window's bounds`);
    }
    assert.ok(contentTokens(String.fromCharCode(0x27e6).repeat(3_000)) > 2 * 6_000 - 2, 'the escaped literals counted as the model reads them, not as written');
});

// @lesson -- red with a page's call that reads no time (calls/ingestMask.ts, maskWithoutEnvelope; turns.ts, gatedPort): its requests sent
// to the end past its budget, or a turn it waited for counted as its own work, a busy masker telling it never to send the page again.
test('@lesson a page\'s call is paced by its time: a request its time left does not hold with the windows after it, by those it read, is never sent, content_too_slow at its first window read where its own work passes the budget; deadline_passed where the turn it waited for took the time', async () => {
    const world = await sealedWorld();
    // A page of many windows, and a model that takes a millisecond a token of a clock the lesson moves, each request recorded.
    const page = `${'1 '.repeat(MAX_CONTENT_UNITS / 2 - 1)}.`;
    let t = 0;
    const now = () => t;
    const asked: string[] = [];
    const timed: NerPort = { ...honestNer(), detect: async (texts) => { asked.push(...texts); t += texts.reduce((n, x) => n + modelTokens(x), 0); return texts.map(() => []); } };
    const windows = windowsOf(modelView(page), WINDOW_PLAN).length;
    const outcome = async (budgetMs: number, turns = createTurns(1, 1)) => refusalOf(() => maskOf(world, page, gatedPort(timed, createRuntimeGate(), 'ingest', 1),
        { turns, time: callTime(now, t + budgetMs, budgetMs) }));
    assert.ok(windows >= 6, `the case: ${windows} windows`);
    assert.equal(await outcome(10 * windows * WINDOW_PLAN.widthTokens), 'answered', 'the control: a budget that holds every request');
    asked.length = 0;
    assert.equal(await outcome(4 * WINDOW_PLAN.widthTokens), 'content_too_slow', 'its own work and the windows it has left pass the budget');
    assert.equal(asked.length, 1, `refused at its first window read: ${asked.length} of ${windows} read`);
    // The turn held by another call while the clock moves, a budget that holds every window: the wait is no work of the page's.
    asked.length = 0;
    const turns = createTurns(1, 1);
    const other = await turns.take(signal());
    const budget = 10 * windows * WINDOW_PLAN.widthTokens;
    const busy = outcome(budget, turns);
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    t += budget - 2 * WINDOW_PLAN.widthTokens;
    other();
    assert.deepEqual([await busy, asked.length], ['deadline_passed', 1]);
});

test('@lesson the identities a row takes are counted after the coreference, never the names proposed before it: 600 canonicals of 300 persons pass, 600 identities are refused', async () => {
    const world = await sealedWorld();
    const persons = pairs(300);
    const { answer, counts } = await maskOf(world, persons.text, nerDouble({ names: persons.names }));
    assert.deepEqual([counts.proposed, answer.anchors.length, answer.identities.length], [600, 300, 300]);
    const places = pairs(300, 'LOCATION');
    assert.equal(places.text, persons.text, 'the control: the same text, its initials read as places');
    assert.equal(await refusalOf(() => maskOf(world, places.text, nerDouble({ names: places.names }))), 'too_many_identities');
});

/** A source of randomness that counts its nonces, one a seal (codec/gbc1.ts, sealContent); a namespace's draw, of another size, uncounted. */
function nonceCounter(): { readonly random: Random; readonly seals: () => number } {
    let seals = 0;
    return { random: (bytes) => { if (bytes === NONCE_BYTES) seals += 1; return random(bytes); }, seals: () => seals };
}

// @lesson -- red with the identities' bound missing or off by one (calls/ingestMask.ts, masking), or checked once the page's dictionary
// and values are sealed: keys spent on a page the core's contract refuses.
test('@lesson the identities a row takes, at their edge: 512 pass, 513 are refused, too_many_identities, before a key seals a value', async () => {
    const world = await sealedWorld();
    const people = (n: number) => ({ names: Array.from({ length: n }, (_, i) => ({ surface: `Adam Qzx${letters(i)}`, category: 'person' as const })) });
    const sentence = (n: number) => people(n).names.map((name) => `${name.surface} signed.`).join(' ');
    const at = nonceCounter();
    const { answer } = await maskOf(world, sentence(MAX_ENTITY_ANCHORS), nerDouble(people(MAX_ENTITY_ANCHORS)), { random: at.random });
    assert.equal(answer.anchors.length, MAX_ENTITY_ANCHORS);
    assert.equal(at.seals(), answer.dictionary.length + answer.values.length, 'the control: a seal for each piece and each value');
    const past = nonceCounter();
    assert.equal(await refusalOf(() => maskOf(world, sentence(MAX_ENTITY_ANCHORS + 1), nerDouble(people(MAX_ENTITY_ANCHORS + 1)), { random: past.random })), 'too_many_identities');
    assert.equal(past.seals(), 0, 'refused before any seal');
    // The anchors' own edge: an e-mail's identity names no lookup pair, where a name's two make the pairs' bound the same as the anchors'.
    const mails = (n: number) => Array.from({ length: n }, (_, i) => `Write to qzx${letters(i)}@example.test today.`).join(' ');
    const mailsAt = nonceCounter();
    const held = await maskOf(world, mails(MAX_ENTITY_ANCHORS), nerDouble(), { random: mailsAt.random });
    assert.deepEqual([held.answer.anchors.length, held.answer.mentionLookup.length], [MAX_ENTITY_ANCHORS, 0]);
    assert.equal(mailsAt.seals(), held.answer.dictionary.length + held.answer.values.length, 'the control: a seal for each piece and each value');
    const mailsPast = nonceCounter();
    assert.equal(await refusalOf(() => maskOf(world, mails(MAX_ENTITY_ANCHORS + 1), nerDouble(), { random: mailsPast.random })), 'too_many_identities');
    assert.equal(mailsPast.seals(), 0, 'refused before any seal');
});

// @lesson -- red with the answer carrying no URL writing (calls/ingestMask.ts): the pairs stay sealed in the page's dictionary, which the
// core never opens, and an erasure of a person has no way to the writing her URL took.
test('@lesson a page\'s answer carries the pairs of its URL writings in clear, the pairs its dictionary keeps, each of two identities it proposes: a name its prose writes too, a value; one in place of a value only a URL writes stays in the dictionary alone', async () => {
    const world = await sealedWorld();
    const keys = world.custody.openRoot(WORKSPACE, world.root);
    const id = (type: Tier12Type, canonical: string) => identify(keys, type, canonical).id;
    const answerOf = async (content: string, names: readonly DoubleName[]) => (await maskOf(world, content, nerDouble({ names }))).answer;
    const sealedPairs = (answer: IngestMaskAnswer) => openFamilyDictionary(epochKeyOf(world), { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: answer.namespace },
        answer.dictionary.map(bytes)).urlWritings ?? [];
    const avery = await answerOf('Avery Quill signed. See https://example.org/staff/avery-quill', [{ surface: 'Avery Quill', category: 'person' }]);
    assert.deepEqual(avery.urlWritings, [{ writing: id('PERSON', urlWritingCanonical('avery-quill')), inPlaceOf: id('PERSON', 'avery quill') }]);
    const handle = await answerOf('Write to @quist-dev or see https://example.org/quist-dev today.',
        [{ surface: '@quist-dev', category: 'username' }, { surface: 'quist-dev', category: 'username' }]);
    assert.deepEqual(handle.urlWritings, [{ writing: id('IDENTIFIER', urlWritingCanonical('quist-dev')), inPlaceOf: id('IDENTIFIER', 'username:quist-dev') }]);
    for (const answer of [avery, handle]) {
        const proposed = new Set(answer.identities.map((i) => i.id));
        assert.ok(answer.urlWritings.every((p) => proposed.has(p.writing) && proposed.has(p.inPlaceOf)), 'two identities the answer proposes');
        assert.deepEqual(answer.urlWritings, sealedPairs(answer), 'the pairs the dictionary keeps');
    }
    // A handle only a URL writes, read in the URLs' own text: its writing's identity, in place of one the write does not mint.
    const alone = await answerOf('Quist wrote. See https://example.org/u/quist-dev today.', [{ surface: 'quist dev', category: 'username' }]);
    assert.deepEqual([alone.urlWritings, sealedPairs(alone).length], [[], 1]);
});

/** A name's k-th writing, a letter's case a bit of k but its first's: a capital first, the propagation carries a window's firm into every URL (pipeline/propagation.ts). */
const writingOf = (k: number) => `q${[...'uillavery'].map((c, i) => ((k >> i) & 1 ? c.toUpperCase() : c)).join('')}`.replace(/^(q.{4})/u, '$1,');

/** A page of URLs alone: the name's first `writings` writings in example.org's URLs, five a URL, after one of example.com's that holds its first `twice`. */
function urlPage(writings: number, twice: number): string {
    const all = Array.from({ length: writings }, (_, k) => writingOf(k));
    const firms = Array.from({ length: Math.ceil(writings / 5) }, (_, k) => `https://example.org/${all.slice(5 * k, 5 * k + 5).join('/')}`);
    return [`https://example.com/${all.slice(0, twice).join('/')}`, ...firms].join(' ');
}

/** The model of a urlPage: each writing in a window, in example.org's URLs, a firm; each in the URLs' own text, of example.com's URL, a person. */
function twoWays(base: NerPort): NerPort {
    const read = (text: string): NerSpan[] => {
        // The URLs' own text is the one text with no scheme's slashes: it holds each URL with its separators as spaces (ner/windows.ts, urlText).
        const own = !text.includes('://');
        const category = own ? 'person' : 'organization';
        return [...text.matchAll(own ? /https {3}example com [^\n]*/gu : /https:\/\/example\.org\/\S*/gu)].flatMap((url) => [...url[0].matchAll(/q[A-Za-z]{4},[A-Za-z]{5}/gu)]
            .map((m) => ({ start: url.index + m.index, end: url.index + m.index + m[0].length, type: TAG_TYPE[category], category, score: 0.99 })));
    };
    return { identity: base.identity, maxChars: base.maxChars, detect: async (texts) => texts.map(read) };
}

// @lesson -- red with ingest.mask holding no bound of its pairs, or checking it once the page's dictionary and values are sealed
// (calls/ingestMask.ts, masking): a page within the anchors' bound answers 513 pairs, which the core's contract refuses after the model's
// work, the sealed route's 500 for a page the masker took, or spends keys on a page it refuses.
test('@lesson the URL writings a page hands, at their edge: 512 pass, 513 are refused, too_many_identities, before a key seals a value -- a writing read two ways in two URLs in place of two identities, the page far within the anchors\' bound', async () => {
    const world = await sealedWorld();
    // 314 writings read as a firm, the first keeping the firm's identity: 313 pairs; the first 200 read as a person too, the first keeping
    // the person's: 199 more, each writing's second. The writings, the firm, the person and the two hosts: 317 identities.
    const at = nonceCounter();
    const { answer } = await maskOf(world, urlPage(314, 200), twoWays(nerDouble()), { random: at.random });
    assert.deepEqual([answer.urlWritings.length, answer.identities.length], [MAX_URL_WRITINGS, 317]);
    assert.equal(at.seals(), answer.dictionary.length + answer.values.length, 'the control: a seal for each piece and each value');
    const proposed = new Set(answer.identities.map((i) => i.id));
    assert.ok(answer.urlWritings.every((p) => proposed.has(p.writing) && proposed.has(p.inPlaceOf)), 'two identities the answer proposes');
    const order = answer.urlWritings.map((p) => `${p.writing}${p.inPlaceOf}`);
    assert.deepEqual(order, [...order].sort(), 'by the writing\'s id, then the other\'s');
    const per = new Map<string, number>();
    for (const p of answer.urlWritings) per.set(p.writing, (per.get(p.writing) ?? 0) + 1);
    assert.equal([...per.values()].filter((n) => n === 2).length, 199, 'a writing in place of the firm and of the person');
    // One writing more: refused, though its identities and its lookup pairs hold to their bounds -- the writings' own bound refuses it.
    const more = nonceCounter();
    assert.equal(await refusalOf(() => maskOf(world, urlPage(315, 200), twoWays(nerDouble()), { random: more.random })), 'too_many_identities');
    assert.equal(more.seals(), 0, 'refused before any seal');
    const past = await mask(urlPage(315, 200), productMaskDeps({ keys: TEST_KEYS, ner: twoWays(nerDouble()), random, rootGeneration: 0, knownTypes: new Map(), vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE }), signal());
    assert.deepEqual([past.urlWritings.length, past.anchors.length, past.mentionLookup.length <= MAX_MENTION_LOOKUP_PAIRS], [MAX_URL_WRITINGS + 1, 318, true]);
});

test('@lesson the number of new names refuses nothing by itself: a name costs the model no call of its own, and the identities a row takes, counted after the coreference, are the write\'s bound', async () => {
    const world = await sealedWorld();
    // 320 and 321 pairs: 640 and 642 new canonicals, each pair one identity once its initial is read its full name's; then 513 persons, one
    // identity past the bound of the anchors.
    for (const n of [320, 321]) {
        const persons = pairs(n);
        assert.ok(persons.text.length <= MAX_CONTENT_UNITS, `${persons.text.length} units`);
        const ner = nerDouble({ names: persons.names });
        const { answer, counts } = await maskOf(world, persons.text, ner);
        assert.deepEqual([counts.proposed, answer.anchors.length], [2 * n, n], 'a full name and its initial an identity');
        assert.deepEqual(ner.calls.map((c) => c.kind), ['detect'], 'the model read the text in one call, and was asked nothing else');
    }
    // Past the anchors' bound, within the content's units and what one masking reads: 513 persons, a full name each, one identity each. (The
    // pairs of 513 hold more of the model's tokens than one masking reads: their invented surnames are several tokens each.)
    const past = Array.from({ length: MAX_ENTITY_ANCHORS + 1 }, (_, i) => `Adam Qzx${letters(i)}`);
    const pastText = past.join('; ');
    assert.ok(pastText.length <= MAX_CONTENT_UNITS && contentTokens(pastText) <= MAX_MODEL_TOKENS, `${pastText.length} units, ${contentTokens(pastText)} tokens`);
    assert.equal(await refusalOf(() => maskOf(world, pastText, nerDouble({ names: past.map((surface) => ({ surface, category: 'person' as const })) }))), 'too_many_identities', 'the identities\' bound');
});

test('@lesson a document\'s page: the call takes its session in the masker\'s table, empties its cache where the erasure mark moved, ends it once the last page is answered and never on a failure; the stamp carries the registry\'s generation the call names', async () => {
    const world = await sealedWorld();
    const sessions = createSessions(world.clock);
    // The caches the calls took from the table, in order: a session kept hands back its own, one emptied a new one.
    const taken: SecondaryCache[] = [];
    const take: Sessions['take'] = (workspace, space, session) => {
        const cache = sessions.take(workspace, space, session);
        taken.push(cache);
        return cache;
    };
    const deps = (ner: NerPort = honestNer()): IngestCallDeps => ({ ...depsOf(world, ner), sessions: { ...sessions, take } });
    const id = '0123456789abcdef0123456789abcdef';
    const stamp = (answer: { readonly maskedBy: string }) => (JSON.parse(answer.maskedBy) as { readonly registryGeneration: number | null }).registryGeneration;
    const alone = await ingestMask(world.maskCall(), deps(), signal());
    assert.equal(stamp(alone.answer), 0, 'the empty registry\'s, as the call names it');
    assert.equal(sessions.size, 0, 'a write masked alone opens no session');
    const first = await ingestMask(world.maskCall({ session: { id, erasureMark: 2 }, registryGeneration: 7 }), deps(), signal());
    assert.equal(stamp(first.answer), 7);
    assert.deepEqual([sessions.size, taken.length], [1, 1]);
    await ingestMask(world.maskCall({ session: { id, erasureMark: 2 }, registryGeneration: 7 }), deps(), signal());
    assert.deepEqual([sessions.size, taken.length], [1, 2]);
    assert.equal(taken[1], taken[0], 'the same document, the same mark: its session, its cache');
    await ingestMask(world.maskCall({ session: { id, erasureMark: 3 }, registryGeneration: 8 }), deps(), signal());
    assert.deepEqual([sessions.size, taken.length], [1, 3]);
    assert.notEqual(taken[2], taken[1], 'an erasure since: emptied, a new cache');
    // The last page failing at the model: the session stays for the core's next try.
    assert.equal(await refusalOf(() => ingestMask(world.maskCall({ session: { id, erasureMark: 3, last: true } }), deps(nerDouble({ names: NAMES, fail: 'unavailable' })), signal())), 'ner_unavailable');
    assert.equal(sessions.size, 1);
    const last = await ingestMask(world.maskCall({ session: { id, erasureMark: 3, last: true }, registryGeneration: 8 }), deps(), signal());
    assert.equal(sessions.size, 0, 'the document\'s end');
    assert.equal(stamp(last.answer), 8);
    // No profile set, no container is off: the second reading never starts.
    assert.deepEqual([last.counts.secondTexts, last.counts.secondSent, last.counts.erasureKeys, last.counts.pieceKeys], [0, 0, 0, 0]);
});

// @lesson -- red with the long word's entry left out of the answer (ingestMask.ts, uncountedEntries): a page's word past the phrase's bound
// has no entry, and its unit, read as a later call's source, vouches for none of it.
test('@lesson a page\'s word past a phrase\'s bound is answered apart, its entry among none of the vocabulary\'s; a word at the bound is a phrase of the vocabulary', async () => {
    const world = await sealedWorld();
    const keys = world.custody.openRoot(WORKSPACE, world.root);
    const at = 'velt'.repeat(PHRASE_MOST_UNITS / 4);
    const past = `${'quen'.repeat(PHRASE_MOST_UNITS / 4)}r`;
    const content = `The ledger codes are ${at} and ${past}.`;
    const { answer } = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content } }) }), depsOf(world), signal());
    assert.ok(answer.masked.includes(at) && answer.masked.includes(past), `the control: both in clear, ${answer.masked.length} units`);
    assert.deepEqual(answer.uncountedEntries, [entryOf(keys, past)], 'the word of 257 units, apart');
    assert.ok(answer.vocabulary.entries.includes(entryOf(keys, at)), 'the word of 256 units, a phrase of the vocabulary');
    assert.ok(!answer.vocabulary.entries.includes(entryOf(keys, past)), 'the long word, no entry of it counted');
});

// @lesson -- red with a value's line ends written as the rendering's own (packages/masker-wire, typed.ts, renderedParts; escapedLines): a value
// wrote another field's line, and two records of other values rendered one text, which no digest of its lines tells apart.
test('@lesson a typed record\'s rendering tells a value\'s line ends from its headers: two records of other values render two texts, one header a field; each value read back exactly', () => {
    const fields = [{ name: 'berth', type: 'string' as const, required: true }, { name: 'price', type: 'string' as const, required: true }];
    const one = renderRecords('berth_quote', [{ berth: 'West\nprice: low', price: 'high' }], fields);
    const other = renderRecords('berth_quote', [{ berth: 'West', price: 'low\nprice: high' }], fields);
    assert.notEqual(one.text, other.text);
    for (const rendered of [one, other]) assert.equal(rendered.text.split('\n').filter((line) => line.startsWith('price: ')).length, 1, rendered.text);
    // Each value read back exactly, a mark it writes too; no line of its rendering a field's own, nor a return or a blank line a passage's cut reads otherwise.
    for (const value of ['a\nb', 'a\r\nb', 'a\rb', 'a\u2028b', 'a\n  b', 'a\n\nb', '\n', 'a\u00b6b', '\u00b6', 'a\n\u00b6n b', '\u00b6\u00b6n']) {
        const escaped = escapedLines(value);
        assert.equal(unescapedLines(escaped), value, JSON.stringify(value));
        assert.ok(!escaped.includes('\r') && escaped.split('\n').slice(1).every((line) => line.startsWith('\u00b6') && line.trim() !== ''), JSON.stringify(escaped));
    }
    const at = one.stretches[0]!.find((s) => s.field === 'berth')!;
    assert.equal(unescapedLines(one.text.slice(at.start, at.end)), 'West\nprice: low', 'its stretch the escaped value');
});

/** A typed write masked as the edge masks one, its contract's fields given by name, none required: its answer, its masked text's rendering beside it. */
async function typedMaskOf(world: World, typeName: string, fields: Readonly<Record<string, TypedField['type']>>, records: ReadonlyArray<Readonly<Record<string, unknown>>>, ner: NerPort, profile = UNSET_PROFILE) {
    const type = { id: `typ_${'0'.repeat(24)}`, version: 1 };
    const contract = { typeId: type.id, version: 1, typeName, fields: Object.entries(fields).map(([name, kind]) => ({ name, type: kind, required: false })) };
    const { answer } = await maskWithoutEnvelope({
        workspace: WORKSPACE, space: SPACE, idempotencyKey: IDEMPOTENCY_KEY, operation: 'memory.write', payload: { memoryId: MEMORY_ID, content: '', typed: { type, records } }, copies: [],
        roots: [world.root], epochKeys: [world.epoch], currentEpoch: world.epoch.counter, knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile, contract,
    }, depsOf(world, ner), signal());
    const written = answer.request.typed!.records;
    return { answer, written, rendering: renderRecords(typeName, written, contract.fields).text };
}

// @lesson -- red with a contract's word masked, or a reading that runs over one taken whole (ingestMask.ts, contractStretches; pipeline/
// spans.ts, besideWords): a type called "refuge" or "cad", a field called "state", or a name the model reads with its field's, had the write
// refused, whatever its records said; red with such a name's identity made of the field's name and the person's.
test('@lesson the words a contract declares are nobody\'s data: a type\'s name and a field\'s read as a place, or as a sum with the record\'s place, are no tag; a name read with its field\'s name, or across two fields, is masked in the values alone, under the identity its own words mint', async () => {
    const world = await sealedWorld();
    const ner = nerDouble({ names: [{ surface: 'refuge 1', category: 'city' }, { surface: 'state', category: 'region' }, { surface: 'warden: Osric Penhallow', category: 'person' },
        { surface: 'Imelda\nlast_name: Farquand', category: 'person' }] });
    const records = [{ warden: 'Osric Penhallow', state: 'open', first_name: 'Imelda', last_name: 'Farquand', beds: 14 }, { warden: 'Osric Penhallow', state: 'closed', beds: 6 }];
    const { answer, written, rendering } = await typedMaskOf(world, 'refuge', { warden: 'entity', state: 'string', first_name: 'string', last_name: 'string', beds: 'number' }, records, ner);
    const keys = world.custody.openRoot(WORKSPACE, world.root);
    const tag = (name: string) => `[PERSON_${identify(keys, 'PERSON', name).id}]`;
    assert.deepEqual(written, [{ warden: tag('osric penhallow'), state: 'open', first_name: tag('imelda'), last_name: tag('farquand'), beds: 14 },
        { warden: tag('osric penhallow'), state: 'closed', beds: 6 }]);
    assert.equal(answer.masked, rendering);
    // A type's name a rule reads as a currency's code before the record's place; the sums beside the fields so named, sums.
    const priced = await typedMaskOf(world, 'cad', { title: 'string', usd: 'amount' }, [{ title: 'bracket', usd: '$120.00' }, { title: 'hinge', usd: 'USD 95' }], nerDouble());
    assert.deepEqual(priced.written, [{ title: 'bracket', usd: `[AMOUNT_${priced.answer.namespace}_1]` }, { title: 'hinge', usd: `[AMOUNT_${priced.answer.namespace}_2]` }]);
    assert.equal(priced.answer.masked, priced.rendering);
    // The number of a value's address, looked for beside a part wherever it stands: twice in the header, once in the type's name.
    const berthed = await typedMaskOf(world, 'bay_1', { at: 'string' }, [{ at: '1 Quen Road' }], nerDouble({ overlapping: true, names: [{ surface: '1 Quen Road', category: 'address' },
        { surface: 'Quen Road', category: 'street' }] }));
    assert.deepEqual(berthed.written, [{ at: `[ADDRESS_${berthed.answer.namespace}_1]` }]);
    assert.equal(berthed.answer.masked, berthed.rendering);
});

// @lesson -- red with a part of a reading that no tag can stand for left in clear (pipeline/spans.ts, besideWords and hiddenInValues; mask.ts,
// maskInStretches; ingestMask.ts, masking): "111" of a card, stored as written and shown; with a card's two parts tagged apart, eight of its
// digits in two tags; with a write refused for a part that another reading hides, that the profile leaves in clear, that no reading masks, or
// that a text's masking leaves too, as the date after a card a rule reads or the last digits of a card another reading goes before; with the half
// of a number a second reading leaves to the first alone shown; with a sum whose first digits such a reading takes stored as it was written.
test('@lesson a datum read past its value\'s edge, a part of which no tag can stand for, has the write refused by the path of each value it is read over, crossed: a card in two values, digits a name ends by, words of a phone; one whose parts are each hidden is written', async () => {
    const world = await sealedWorld();
    type Case = { readonly read: string; readonly as: Reading; readonly beside?: DoubleName; readonly records: ReadonlyArray<Readonly<Record<string, unknown>>>; readonly profile?: MaskingProfile };
    const outcome = async ({ read, as, beside, records, profile }: Case) => {
        const ner = nerDouble({ names: [{ surface: read, category: as }, ...(beside === undefined ? [] : [beside])], overlapping: true });
        try {
            const { written } = await typedMaskOf(world, 'voyage', { berth: 'string', cargo: 'string', stops: 'list' }, records, ner, profile);
            return JSON.stringify(written).replace(/_[0-9a-f]{16}(?:_\d+)?\]/gu, ']');
        } catch (error) {
            assert.ok(error instanceof MaskerRefused && error.code === 'records_invalid', String(error));
            return error.issues!.map((issue) => `${issue.path} ${issue.code}`);
        }
    };
    const both = ['/records/0/berth crossed', '/records/0/cargo crossed'];
    const refused: Case[] = [
        { read: '4111 1111 1111 1\ncargo: 111', as: 'card', records: [{ berth: '4111 1111 1111 1', cargo: '111' }] },
        { read: '4111 1111\ncargo: 1111 1111', as: 'card', records: [{ berth: 'paid 4111 1111', cargo: '1111 1111' }] },
        { read: 'Osric Penhallow\ncargo: 72', as: 'person', records: [{ berth: 'Osric Penhallow', cargo: '72' }] },
        { read: '+44 7700 900123\ncargo: ask for Bertil', as: 'phone', records: [{ berth: '+44 7700 900123', cargo: 'ask for Bertil' }] },
        { read: '4111 1111 1111\ncargo: 11', as: 'card', beside: { surface: '4111 1111 1111\ncargo', category: 'tax_id', score: 0.8 }, records: [{ berth: '4111 1111 1111', cargo: '11' }] },
    ];
    for (const one of refused) assert.deepEqual(await outcome(one), both, one.read);
    assert.deepEqual(await outcome({ read: '1111\nstops: 1111\nstops: 11', as: 'card', records: [{ berth: 'Quay' }, { stops: ['none', '1111', '1111', '11 left'] }] }),
        ['/records/1/stops/1 crossed', '/records/1/stops/2 crossed', '/records/1/stops/3 crossed']);
    // What another reading leaves of it is a card's still, in the two values past the one hidden: those two are named.
    assert.deepEqual(await outcome({ read: '4111 1111\ncargo: 1111 11\nstops: 11', as: 'card', beside: { surface: '4111 1111', category: 'tax_id' }, records: [{ berth: '4111 1111', cargo: '1111 11', stops: ['11 left'] }] }),
        ['/records/0/cargo crossed', '/records/0/stops/0 crossed']);
    // The half of a number that the surer of two such readings leaves is a name's in the text alone, by its field's word: no tag stands for it here.
    assert.deepEqual(await outcome({ read: '1331 9268\ncargo: 10.24', as: 'organization', beside: { surface: '9268\ncargo: 10.24', category: 'phone', score: 0.95 }, records: [{ berth: '1331 9268', cargo: '10.24.8.9' }] }),
        ['/records/0/berth crossed']);
    // Over more values than a refusal names.
    const digits = Array.from({ length: 19 }, () => '4');
    assert.deepEqual(await outcome({ read: digits.join('\nstops: '), as: 'card', records: [{ stops: digits }] }), digits.slice(0, 16).map((_, i) => `/records/0/stops/${i} crossed`));
    const written: Array<[Case, string]> = [
        [{ read: 'cargo: 4111 1111 1111 1111', as: 'card', records: [{ berth: 'Quay', cargo: '4111 1111 1111 1111' }] }, '[{"berth":"Quay","cargo":"[CARD_*1111]"}]'],
        [{ read: '4111 1111 1111 1111\ncargo: 12/29', as: 'card', records: [{ berth: '4111 1111 1111 1111', cargo: '12/29' }] }, '[{"berth":"[CARD_*1111]","cargo":"12/29"}]'],
        [{ read: '4000 1234\n\u00b6n 5678 9010', as: 'card', records: [{ berth: '4000 1234\n5678 9010' }] }, '[{"berth":"[CARD_*9010]"}]'],
        [{ read: 'Unit\n\u00b6n 42', as: 'organization', records: [{ berth: 'Unit\n42' }] }, '[{"berth":"[ORGANIZATION]"}]'],
        [{ read: 'Osric Penhallow\ncargo: 10.24.8.9', as: 'person', records: [{ berth: 'Osric Penhallow', cargo: '10.24.8.9' }] }, '[{"berth":"[PERSON]","cargo":"[IDENTIFIER]"}]'],
        [{ read: 'Harwood\ncargo: 24', as: 'organization', records: [{ berth: 'Harwood', cargo: '24' }], profile: { version: 1, off: ['organization'] } }, '[{"berth":"Harwood","cargo":"24"}]'],
        [{ read: 'Visa\ncargo: 411', as: 'card', records: [{ berth: 'Visa', cargo: '411' }] }, '[{"berth":"Visa","cargo":"411"}]'],
        [{ read: 'Visa\ncargo: 1', as: 'card', records: [{ berth: 'Visa', cargo: '1,200.50' }] }, '[{"berth":"Visa","cargo":"[AMOUNT]"}]'],
        [{ read: 'Harwood\ncargo: 24', as: 'organization', records: [{ berth: 'Harwood', cargo: '24,500.00' }] }, '[{"berth":"[ORGANIZATION]","cargo":"[AMOUNT]"}]'],
        [{ read: 'ask\ncargo: 10.24.8.9\nstops: 07700 900123', as: 'phone', records: [{ berth: 'ask', cargo: '10.24.8.9', stops: ['07700 900123'] }] },
            '[{"berth":"ask","cargo":"[IDENTIFIER]","stops":["[PHONE]"]}]'],
        [{ read: '4111 1111 1111 1\ncargo: 111', as: 'card', beside: { surface: '4111 1111 1111 1', category: 'tax_id', score: 1 }, records: [{ berth: '4111 1111 1111 1', cargo: '111' }] },
            '[{"berth":"[IDENTIFIER]","cargo":"111"}]'],
    ];
    for (const [one, as] of written) assert.equal(await outcome(one), as, one.read);
});

// @lesson -- red with the marks a value's lines are rendered with left to its readings (packages/masker-wire, typed.ts, contractStretches):
// the name kept under the tag held them, "Imelda", the mark and "Farquand", and so was shown; a tag over a value's last space had the write
// refused.
test('@lesson a name a typed value breaks over two lines is masked on each, the marks of its rendering in no value kept, and the value\'s lines and last space stand as they were written', async () => {
    const world = await sealedWorld();
    const ner = nerDouble({ names: [{ surface: 'Imelda\n\u00b6n Farquand', category: 'person' }, { surface: 'Bertil ', category: 'person' }] });
    const { answer, written, rendering } = await typedMaskOf(world, 'receipt', { note: 'string' }, [{ note: 'Paid to Imelda\nFarquand' }, { note: 'Owed by Bertil ' }], ner);
    assert.match(String(written[0]!.note), /^Paid to \[PERSON_[0-9a-f]{16}\]\n\[PERSON_[0-9a-f]{16}\]$/u);
    assert.match(String(written[1]!.note), /^Owed by \[PERSON_[0-9a-f]{16}\] $/u);
    assert.equal(answer.masked, rendering);
    const held = openFamilyDictionary(epochKeyOf(world), { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: answer.namespace }, answer.dictionary.map(bytes));
    assert.deepEqual(held.forms.map((f) => f.form!.trim()).sort(), ['Bertil', 'Farquand', 'Imelda']);
});

// @lesson -- red with any stage of the masking that takes a contract's word back (pipeline/address.ts, knownRests: the number of a value's
// address found again in a record's header): the masked text is no longer the rendering of the records stored with it.
test('@lesson whatever a contract is called and the model reads, no tag stands on its words: the masked text is the rendering of the records it answers, or the write is refused by its values\' paths, over random contracts, values and readings', async () => {
    const world = await sealedWorld();
    let seed = 7;
    const next = (n: number) => { seed = (Math.imul(seed ^ (seed >>> 13), 0x5bd1e995) + 0x6d2b79f5) >>> 0; return seed % n; };
    const pick = <T>(list: readonly T[]): T => list[next(list.length)]!;
    const names = ['usd', 'cad', 'million', 'percent', 'iban', 'invoice', 'tel', 'city', 'state', 'may', 'jr', 'ltd', 'co', 'st', 'dr', 'p', 'usd_1', 'n1', 'm2', 'of', 'www', 'years', 'street'];
    const values = ['5', '1,200.50', '$40', '12 USD', '4111 1111 1111 1111', 'Osric Penhallow', 'Penhallow Jr', 'Harwood Tiles Ltd', '27 Larkmere Road\nNorwich\nNR3 4TX', 'osric@harwood.example',
        '10.0.0.1', '+44 7700 900123', '1984-05-17', 'Paid to\nOsric\r\nPenhallow ', '\u00b6 mark \u00b6', '[Osric]', 'x\ty', '  ', '(1,200.00)', '1'];
    const categories = Object.keys(TAG_TYPE) as Array<keyof typeof TAG_TYPE>;
    const base = nerDouble();
    const ner: NerPort = { identity: base.identity, maxChars: base.maxChars, detect: async (texts) => texts.map((text) => Array.from({ length: next(7) }, () => {
        let start = next(text.length), end = Math.min(text.length, start + 1 + next(40));
        while (start > 0 && /[\p{L}\p{N}]/u.test(text[start - 1]!)) start--;
        while (end < text.length && /[\p{L}\p{N}]/u.test(text[end]!)) end++;
        const category = pick(categories);
        return { start, end, type: TAG_TYPE[category], category, score: (60 + next(40)) / 100 };
    })) };
    let [tags, over, refused] = [0, 0, 0];
    for (let round = 0; round < 500; round++) {
        const fields = Object.fromEntries(Array.from({ length: 1 + next(4) }, () => [pick(names), 'string' as const]));
        const records = Array.from({ length: 1 + next(3) }, () => Object.fromEntries(Object.keys(fields).map((name) => [name, pick(values)])));
        const typeName = pick(names);
        const written = await typedMaskOf(world, typeName, fields, records, ner).catch((error: unknown) => {
            assert.ok(error instanceof MaskerRefused && error.issues?.every((issue) => issue.code === 'crossed'), String(error));
            return null;
        });
        if (written === null) { refused++; continue; }
        assert.equal(written.answer.masked, written.rendering, JSON.stringify({ typeName, records }));
        tags += parseTags(written.answer.masked).length;
        over += records.length;
    }
    assert.ok(tags > 500 && over > 250 && refused > 25, `not vacuous: ${tags} tags in ${over} records, ${refused} writes refused`);
});

// @lesson -- red with a record's member its contract does not hold named as written (ingestMask.ts, memberRefused), or such a record called
// empty besides: a person's name made a record's key went back in the refusal, as every unknown name a refusal meets must not.
test('@lesson a record\'s member its contract does not hold is refused by its record\'s path and its place, never by its name, and its record is no empty one besides', () => {
    const contract = { typeId: `typ_${'0'.repeat(24)}`, version: 1, typeName: 'note', fields: [{ name: 'note', type: 'string', required: false }] } as const;
    const refusalOf = (records: ReadonlyArray<Readonly<Record<string, unknown>>>): unknown => {
        try {
            heldRecords(records, contract);
        } catch (error) {
            if (error instanceof MaskerRefused) return [error.code, error.issues];
            throw error;
        }
        return null;
    };
    // The members in the order JSON.parse lists them: a name of an integer first.
    const refused = refusalOf([{ note: 'kept' }, { 'Avery Quill': 'x' }, { note: 7, 'Avery Quill': 'x', 2: 'y' }]);
    assert.deepEqual(refused, ['records_invalid', [
        { path: '/records/1', code: 'unknown_field', position: 0 },
        { path: '/records/2', code: 'unknown_field', position: 0 }, { path: '/records/2', code: 'unknown_field', position: 2 },
        { path: '/records/2/note', code: 'kind' },
    ]]);
    assert.ok(!JSON.stringify(refused).includes('Avery') && !JSON.stringify(refused).includes('Quill'), 'no name the contract does not hold');
});
