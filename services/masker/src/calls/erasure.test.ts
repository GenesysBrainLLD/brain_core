// The calls of a person's erasure (calls/erasure.ts), on invented material sealed by the masker's own test custody: a keeping seals each
// name's canonical past its Space, as long whatever the name; a confirmation answers a name's keys, as the module that makes them makes
// them, as many whatever its words, from its value or from the kept canonical alike, and none of another class, each refusal of both with its
// code; a rewrite writes her names in clear [REDACTED] and nothing else, within its bounds, inside a word of a script that writes no space
// between words too, answers the same asked again, and never makes a text longer by the schema's measure; a reseal takes her ids, forms,
// pairs and values out of a write's dictionary, each entry of hers a room, and leaves the others' as they opened, each refusal
// epoch.reseal's; a forgetting ends every session of its workspace and no other's. Every name here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { decodeBase64url, encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { Units } from '../../../../packages/identity-classes/src/paced.ts';
import { whole } from '../../../../packages/identity-classes/src/testing/whole.ts';
import {
    KEPT_CANONICAL_BYTES, MASKER_CALL_MAX_BYTES, MAX_CONTENT_UNITS, MAX_ERASURE_IDENTITIES, MOST_STRETCH_UNITS, MOST_STRETCH_WORDS, NAME_ERASURE_KEYS, alone, firstWords,
    isErasureKeepAnswer, lastWords,
    type TextInPlace,
} from '../../../../packages/masker-wire/src/index.ts';
import { OBJECT_KIND, blobEpoch, openContent, openFamilyDictionary, sealFamilyDictionary, sealRegistryValue, shapeOf, type WriteShape } from '../codec/gbc1.ts';
import { rotateEpochByHand } from '../custody/testing/rotation.ts';
import type { MintedWrap } from '../custody/types.ts';
import { NAME_TYPES, type FamilyDictionary, type HeldForm, type Tier12Type } from '../entities.ts';
import { sealArchive, sealCanonical } from '../identity/archives.ts';
import { MOST_PIECES, erasureKey, erasurePaddingKey, paddingKey, pieceKey } from '../tags/erasure.ts';
import { identify } from '../tags/identity.ts';
import { forgetTagKeys, type TagKeys } from '../tags/keys.ts';
import { canonicalName } from '../tags/normalize.ts';
import { entryOf } from '../tags/vocabulary.ts';
import { YIELD_MS } from '../identity/pace.ts';
import { clearNameKeys, othersRead, rewriteClearNames } from '../pipeline/clearNames.ts';
import { assertLinear } from '../testing/cost.ts';
import {
    erasableLength, erasureForget, erasureHandles, erasureKeep, erasureKeepPart, erasureOthers, erasureReseal, erasureRewrite, rewrittenText, type ErasureHandlesCall,
    type ErasureIdentityCall, type ErasureKeepPartCall, type ErasureResealCall, type ErasureRewriteCall, type ErasureValueCall,
} from './erasure.ts';
import { createBooks } from './erasureBook.ts';
import { authenticated } from './derivedMask.ts';
import { MaskerRefused } from './refusal.ts';
import { createSessions } from './sessions.ts';
import { MEMORY_ID, SPACE, WORKSPACE, random, sealedWorld, told, type World } from './testing/world.ts';

/** The keys of the world's root, for a suite to mint and check with as the masker does; the call zeroes its own copy. */
function rootKeys(world: World): TagKeys {
    return world.custody.openRoot(WORKSPACE, world.root);
}

/** An identity of hers as the registry holds it: its commitment under K_tag, its canonical sealed under the wrap's epoch key in its Space. */
function registered(world: World, keys: TagKeys, type: Tier12Type, canonical: string, wrap: MintedWrap): ErasureValueCall {
    const identity = identify(keys, type, canonical);
    const key = world.custody.openEpochKey(WORKSPACE, wrap.space as string, wrap, 'decrypt');
    const value = sealRegistryValue(key, wrap.counter, { workspace: WORKSPACE, space: wrap.space as string, entity: identity.id }, canonical, random);
    return { id: identity.id, type, commitment: identity.commitment, space: wrap.space as string, value: encodeBase64url(value), wraps: [wrap] };
}

const codeOf = (run: () => unknown): string => {
    try {
        run();
        return 'answered';
    } catch (error) {
        if (error instanceof MaskerRefused) return error.code;
        throw error;
    }
};

/** A call's refusal as codeOf reads it, of a call that answers in a later turn. */
const codeOfLater = async (run: () => Promise<unknown>): Promise<string> => {
    try {
        await run();
        return 'answered';
    } catch (error) {
        if (error instanceof MaskerRefused) return error.code;
        throw error;
    }
};

const live = () => new AbortController().signal;

/** A keeping's dependencies at rest: its custody, the suite's random, a clock that never asks it to yield, and books of its own. */
const keeping = (custody: World['custody']) => ({ custody, random, clock: () => 0, yieldToQuestions: async () => {}, books: createBooks(() => 0) });

/** A keeping as one call carried it: its names and roots, and the keys and the administrators' texts its parts carry. */
type KeepingOf = Omit<ErasureKeepPartCall, 'operation' | 'part'>;

/**
 * A keeping as the core sends it, under an operation of its own: its names registered (part 0), its keys and texts in `parts`, one by default, and its answer the
 * last call's, once.
 */
async function keepOperation(call: KeepingOf, deps: ReturnType<typeof keeping>, parts: ReadonlyArray<Pick<KeepingOf, 'keys' | 'texts'>> = [call]) {
    const operation = randomUUID();
    await erasureKeepPart({ ...call, operation, part: 0, keys: [], texts: [] }, deps, live());
    for (const [i, part] of parts.entries()) await erasureKeepPart({ workspace: call.workspace, operation, part: i + 1, roots: [], identities: [], ...part }, deps, live());
    return erasureKeep({ workspace: call.workspace, operation, parts: parts.length }, deps);
}

test('a confirmation answers each identity in order: a name\'s erasure key and MOST_PIECES pieces\' keys in the order of their values, its canonical\'s words\' each once in the call and padding keys, as the keys\' module makes them; an e-mail neither; across Spaces and epochs, a retired one among them', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const hr = world.custody.mintSpaceEpochKey(WORKSPACE, 'space_hr');
    const rotated = rotateEpochByHand(world.material.wrapKeys[0]!, hr);
    const identities = [
        registered(world, keys, 'PERSON', 'avery quill', world.epoch),
        registered(world, keys, 'ORGANIZATION', 'ardent quill co', rotated.current),
        registered(world, keys, 'EMAIL', 'avery@quill.example', world.epoch),
        registered(world, keys, 'PERSON', 'avery avery quill', rotated.retired),
        registered(world, keys, 'LOCATION', 'bo', world.epoch),
    ];
    const call: ErasureHandlesCall = { workspace: WORKSPACE, roots: [world.root], identities };
    // A name's words' keys not answered before it in the call, then its identity's padding keys from place 0, all sorted.
    const pieces = (identity: ErasureIdentityCall, ...words: string[]) => [...words.map((word) => pieceKey(keys, word)),
        ...Array.from({ length: MOST_PIECES - words.length }, (_, place) => paddingKey(keys, identity.id, place))].sort();
    // A name's erasure key and, its canonical holding no space between two letters of a script that writes none, its identity's padding key, sorted.
    const named = (identity: ErasureIdentityCall, canonical: string) => [erasureKey(keys, canonical), erasurePaddingKey(keys, identity.id)].sort();
    const { answer, counts } = erasureHandles(call, { custody: world.custody });
    assert.deepEqual(answer.identities, [
        { id: identities[0]!.id, erasureKeys: named(identities[0]!, 'avery quill'), pieceKeys: pieces(identities[0]!, 'avery', 'quill') },
        { id: identities[1]!.id, erasureKeys: named(identities[1]!, 'ardent quill co'), pieceKeys: pieces(identities[1]!, 'ardent') },
        { id: identities[2]!.id, erasureKeys: [], pieceKeys: [] },
        { id: identities[3]!.id, erasureKeys: named(identities[3]!, 'avery avery quill'), pieceKeys: pieces(identities[3]!) },
        { id: identities[4]!.id, erasureKeys: named(identities[4]!, 'bo'), pieceKeys: pieces(identities[4]!) },
    ]);
    assert.deepEqual(counts, { identities: 5, erasureKeys: 4 * NAME_ERASURE_KEYS, pieceKeys: 4 * MOST_PIECES });
    assert.equal(new Set(answer.identities.flatMap((i) => i.pieceKeys)).size, 4 * MOST_PIECES, 'no key twice in the answer, as the core keeps them each once');
    // A name's type is the registry's to save, one class among the three: the commitment is the class's, and the keys the canonical's.
    const asPlace = erasureHandles({ ...call, identities: [{ ...identities[0]!, type: 'LOCATION' }] }, { custody: world.custody });
    assert.deepEqual(asPlace.answer.identities, [answer.identities[0]]);
    assert.deepEqual(erasureHandles({ ...call, identities: [] }, { custody: world.custody }).answer, { identities: [] }, 'none asked, none answered');
    forgetTagKeys(keys);
});

// @lesson -- red with a name's pieces' keys one for each piece of its words (tags/erasure.ts, erasurePieceKeys, no padding key), or in
// their words' order: the answer's count and bytes, and its line's count, follow her words, and a key of hers says by its place how many
// come before it.
test('@lesson a confirmation answers a name of three words and one of nine with MOST_PIECES pieces\' keys each, in the order of their values: the answers\' bytes and their lines\' counts the same, every word\'s key among them, the rest the key of no word of hers nor of another\'s', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const names = ['ines marguerite varga', 'ines marguerite alexandrina ostrowska dunmore von kelmarsh hallerstein varga'];
    const answered = names.map((canonical) => erasureHandles({ workspace: WORKSPACE, roots: [world.root], identities: [registered(world, keys, 'PERSON', canonical, world.epoch)] },
        { custody: world.custody }));
    const listed = answered.map(({ answer }) => answer.identities[0]!.pieceKeys);
    assert.deepEqual(listed.map((list) => list.length), [MOST_PIECES, MOST_PIECES]);
    assert.deepEqual(answered.map(({ answer }) => Buffer.byteLength(JSON.stringify(answer))), Array(2).fill(Buffer.byteLength(JSON.stringify(answered[0]!.answer))));
    assert.deepEqual(answered.map(({ counts }) => counts), Array(2).fill({ identities: 1, erasureKeys: NAME_ERASURE_KEYS, pieceKeys: MOST_PIECES }));
    const others = ['brannoc', 'velt', 'odalys', 'quenfeld'].map((word) => pieceKey(keys, word));
    names.forEach((canonical, i) => {
        const words = canonical.split(' ').map((word) => pieceKey(keys, word));
        assert.deepEqual(listed[i]!.filter((key) => words.includes(key)).sort(), [...words].sort(), `every word's key, ${words.length} words`);
        assert.deepEqual(listed[i], [...listed[i]!].sort(), 'in the order of their values');
        assert.ok(listed[i]!.every((key) => words.includes(key) || !others.includes(key)), 'the rest no word\'s key of another\'s');
    });
    forgetTagKeys(keys);
});

// @lesson -- red with a padding key that is not its identity's (tags/erasure.ts, paddingKey, its id left out): two names of hers in one call,
// the later's every word the earlier's, share their padding keys, and the keys the core keeps once each count MOST_PIECES and her pieces.
test('@lesson two identities of hers in one call, the later\'s every word the earlier\'s, answer MOST_PIECES keys each and no key twice: the union the core keeps holds all of them; one canonical as a person and as a company is one identity', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const person = registered(world, keys, 'PERSON', 'ines varga', world.epoch);
    assert.equal(registered(world, keys, 'ORGANIZATION', 'ines varga', world.epoch).id, person.id, 'a name\'s identity is its class\'s, whatever its type');
    const company = registered(world, keys, 'ORGANIZATION', 'varga ines', world.epoch);
    const { answer, counts } = erasureHandles({ workspace: WORKSPACE, roots: [world.root], identities: [person, company] }, { custody: world.custody });
    const [hers, its] = answer.identities.map((identity) => identity.pieceKeys);
    assert.deepEqual([hers!.length, its!.length, counts.pieceKeys], [MOST_PIECES, MOST_PIECES, 2 * MOST_PIECES]);
    assert.ok(['ines', 'varga'].every((word) => hers!.includes(pieceKey(keys, word)) && !its!.includes(pieceKey(keys, word))), 'each word once in the call');
    assert.equal(new Set(answer.identities.flatMap((identity) => identity.pieceKeys)).size, 2 * MOST_PIECES, 'the union the core keeps');
    forgetTagKeys(keys);
});

test('a confirmation of MAX_ERASURE_IDENTITIES names answers MOST_PIECES pieces\' keys for each, no key twice, its answer within a call\'s MASKER_CALL_MAX_BYTES', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const identities = Array.from({ length: MAX_ERASURE_IDENTITIES }, (_, i) => registered(world, keys, 'PERSON', `avery quill ${i.toString(36)}`, world.epoch));
    forgetTagKeys(keys);
    const { answer, counts } = erasureHandles({ workspace: WORKSPACE, roots: [world.root], identities }, { custody: world.custody });
    assert.deepEqual([counts.pieceKeys, new Set(answer.identities.flatMap((i) => i.pieceKeys)).size], Array(2).fill(MAX_ERASURE_IDENTITIES * MOST_PIECES));
    assert.ok(Buffer.byteLength(JSON.stringify(answer)) <= MASKER_CALL_MAX_BYTES, `${Buffer.byteLength(JSON.stringify(answer))} bytes`);
});

test('a confirmation opens the root once and each Space\'s key of an epoch once, whatever the identities under it; no model is handed in', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const identities = ['avery quill', 'bo quill', 'ardent quill'].map((canonical) => registered(world, keys, 'PERSON', canonical, world.epoch));
    forgetTagKeys(keys);
    const opened: string[] = [];
    erasureHandles({ workspace: WORKSPACE, roots: [world.root], identities }, { custody: told(world.custody, opened) });
    assert.deepEqual(opened, ['root', 'epoch']);
    assert.equal(erasureHandles.length, 2, 'its call and its custody: there is no model in what it takes');
});

test('each refusal of a confirmation, and of a keeping alike, by its code: the scope before any key, the root, the wraps, the material, the identity', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const person = registered(world, keys, 'PERSON', 'avery quill', world.epoch);
    const other = registered(world, keys, 'PERSON', 'bo quill', world.epoch);
    const later = registered(world, keys, 'PERSON', 'avery quill', rotateEpochByHand(world.material.wrapKeys[0]!, world.epoch).current);
    const hr = world.custody.mintSpaceEpochKey(WORKSPACE, 'space_hr');
    const inHr = registered(world, keys, 'PERSON', 'avery quill', hr);
    forgetTagKeys(keys);
    const call = { workspace: WORKSPACE, roots: [world.root], identities: [person] };
    const bytes = Buffer.from(person.value, 'base64url');
    const cases: ReadonlyArray<readonly [string, string, typeof call]> = [
        ['a wrap whose row names another Space than its identity\'s', 'material_scope_mismatch', { ...call, identities: [{ ...person, wraps: [hr] }] }],
        ['no root the masker holds', 'wrap_key_unknown', { ...call, roots: [] }],
        ['a root of another workspace', 'wrap_unopenable', { ...call, roots: [world.custody.mintWorkspaceRoot('prj_b')] }],
        ['this workspace\'s root under another workspace', 'wrap_unopenable', { ...call, workspace: 'prj_b' }],
        ['an epoch key brought as the root', 'wrap_malformed', { ...call, roots: [{ ...world.epoch, space: null }] }],
        ['no wrap of the value\'s Space and epoch', 'wrap_key_unknown', { ...call, identities: [{ ...person, wraps: [] }] }],
        ['a value of an epoch none of its wraps is of', 'wrap_key_unknown', { ...call, identities: [{ ...later, wraps: [world.epoch] }] }],
        ['a wrap of another Space, relabelled to this one', 'wrap_unopenable', { ...call, identities: [{ ...person, wraps: [{ ...hr, space: SPACE }] }] }],
        ['a value of this Space read as another\'s', 'material_unauthentic', { ...call, identities: [{ ...person, space: 'space_hr', wraps: [hr] }] }],
        ['another identity\'s value under this id', 'material_unauthentic', { ...call, identities: [{ ...person, value: other.value }] }],
        ['a commitment of another canonical', 'material_unauthentic', { ...call, identities: [{ ...person, commitment: other.commitment }] }],
        ['an id that is not the commitment\'s', 'material_unauthentic', { ...call, identities: [{ ...person, id: other.id }] }],
        ['a type of another class than its commitment\'s', 'material_unauthentic', { ...call, identities: [{ ...person, type: 'EMAIL' }] }],
        ['a value of no base64url', 'material_unauthentic', { ...call, identities: [{ ...person, value: '***' }] }],
        ['a value cut short', 'material_unauthentic', { ...call, identities: [{ ...person, value: encodeBase64url(bytes.subarray(0, 40)) }] }],
        ['a bit changed', 'material_unauthentic', { ...call, identities: [{ ...person, value: encodeBase64url(bytes.map((b, i) => (i === 40 ? b ^ 1 : b))) }] }],
        ['a wrap the masker did not write', 'wrap_unopenable', { ...call, identities: [{ ...person, wraps: [{ ...world.epoch, blob: new Uint8Array(randomBytes(60)) }] }] }],
    ];
    const keep = (asked: typeof call, custody = world.custody) => codeOfLater(() => keepOperation({ ...asked, keys: [], texts: [] }, keeping(custody)));
    for (const [name, code, wrong] of cases) assert.deepEqual([codeOf(() => erasureHandles(wrong, { custody: world.custody })), await keep(wrong)], [code, code], name);
    assert.deepEqual([codeOf(() => erasureHandles(call, { custody: world.custody })), await keep(call)], ['answered', 'answered'], 'the control: the call they all change');
    assert.equal(codeOf(() => erasureHandles({ ...call, identities: [inHr] }, { custody: world.custody })), 'answered', 'the control: another Space with its own wrap');
    // The scope is read from the columns: no key is opened for a wrap of another Space, nor the root.
    const opened: string[] = [];
    codeOf(() => erasureHandles(cases[0]![2], { custody: told(world.custody, opened) }));
    await keep(cases[0]![2], told(world.custody, opened));
    assert.deepEqual(opened, []);
});

/** An identity of hers as its keeping leaves it: what the registry holds, and its kept canonical. */
const keptOf = ({ id, type, commitment }: ErasureValueCall, sealed: string): ErasureIdentityCall => ({ id, type, commitment, kept: sealed });

// @lesson -- red with a kept canonical that its confirmation does not open (calls/erasure.ts, withConfirmed, the kept form): a name whose last
// Space is gone has no key, and her name in clear in another Space stays.
test('@lesson a keeping answers each name\'s canonical sealed, in order, one length; confirmed from them, with no wrap of any Space, her names have the very keys their values give, some kept and some not in one call alike', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const rotated = rotateEpochByHand(world.material.wrapKeys[0]!, world.custody.mintSpaceEpochKey(WORKSPACE, 'space_hr'));
    const canonicals = ['avery quill', 'ardent quill co', 'bo', `ines ${'varga'.repeat(203)}`];
    const names = [registered(world, keys, 'PERSON', canonicals[0]!, world.epoch), registered(world, keys, 'ORGANIZATION', canonicals[1]!, rotated.retired),
        registered(world, keys, 'LOCATION', canonicals[2]!, rotated.current), registered(world, keys, 'PERSON', canonicals[3]!, world.epoch)];
    const held = canonicals.map((canonical) => erasureKey(keys, canonical));
    forgetTagKeys(keys);
    const call = { workspace: WORKSPACE, roots: [world.root], identities: names, keys: held, texts: [] };
    const { answer, counts } = await keepOperation(call, keeping(world.custody));
    assert.deepEqual([answer.identities.map(({ id }) => id), counts], [names.map(({ id }) => id), { identities: names.length, kept: names.length }]);
    assert.deepEqual(answer.identities.map(({ sealed }) => Buffer.from(sealed, 'base64url').byteLength), names.map(() => KEPT_CANONICAL_BYTES), 'one length, whatever the name');
    assert.ok(isErasureKeepAnswer(answer), 'the shape the channel hands on');
    const kept = names.map((name, i) => keptOf(name, answer.identities[i]!.sealed));
    const asked = (identities: readonly ErasureIdentityCall[]) => erasureHandles({ ...call, identities }, { custody: world.custody });
    assert.deepEqual(asked(kept), asked(names));
    assert.deepEqual(asked([kept[0]!, names[1]!, kept[2]!, names[3]!]), asked(names), 'some from their values, some kept');
    const opened: string[] = [];
    erasureHandles({ ...call, identities: kept }, { custody: told(world.custody, opened) });
    assert.deepEqual(opened, ['root'], 'no Space\'s key asked for: their Spaces are gone');
});

// @lesson -- red with a keeping that answers every name it confirms (calls/erasure.ts, erasureKeep, keysHolding): a name no text of its project holds a
// key of stays sealed past its Space; red with its pieces' keys not looked for (tags/erasure.ts, keysHolding): a name whose surname alone a text holds
// in clear goes; red with an e-mail taken for a name; and red with a kept canonical sealed anew: its row changes at each check for nothing.
test('@lesson a keeping answers, in order, the names a key of the project\'s texts holds -- their erasure key, or the key of a word of theirs --, a kept canonical as it came; no name none holds, no identity of another class, and every one is confirmed alike', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const [none, whole, word, mail] = [registered(world, keys, 'PERSON', 'bo varga', world.epoch), registered(world, keys, 'PERSON', 'avery quill', world.epoch),
        registered(world, keys, 'PERSON', 'odalys quenfeld', world.epoch), registered(world, keys, 'EMAIL', 'avery@quill.example', world.epoch)];
    const sealed = sealCanonical(keys, random, WORKSPACE, whole.id, 'avery quill');
    const held = [erasureKey(keys, 'avery quill'), pieceKey(keys, 'quenfeld'), erasureKey(keys, 'avery@quill.example'), erasureKey(keys, 'bo quill'), pieceKey(keys, 'bovarga')];
    forgetTagKeys(keys);
    const call = { workspace: WORKSPACE, roots: [world.root], identities: [none, keptOf(whole, sealed), word, mail], keys: held, texts: [] };
    const { answer, counts } = await keepOperation(call, keeping(world.custody));
    assert.deepEqual([answer.identities.map(({ id }) => id), counts], [[whole.id, word.id], { identities: 4, kept: 2 }]);
    assert.deepEqual([answer.identities[0]!.sealed, Buffer.from(answer.identities[1]!.sealed, 'base64url').byteLength], [sealed, KEPT_CANONICAL_BYTES], 'a kept one as it came, a value sealed');
    assert.ok(isErasureKeepAnswer(answer));
    assert.deepEqual((await keepOperation({ ...call, keys: [] }, keeping(world.custody))).answer, { identities: [] }, 'no key, none kept');
    assert.equal(await codeOfLater(() => keepOperation({ ...call, identities: [{ ...word, commitment: none.commitment }] }, keeping(world.custody))), 'material_unauthentic',
        'a name the texts hold confirmed first, as one they do not');
});

// @lesson -- red with a kept name's erasure key read off its canonical alone (tags/erasure.ts, keysHolding): a name of a script that writes no space between
// words, its canonical spaced as a form writes it, whose project's texts hold only the keys of its joined writing, as the masking keys prose, goes; red with
// a stretch read only as written (pipeline/clearNames.ts, stretchesOf): one whose canonical is joined goes, an administrator's text holding it spaced. Her
// erasure, whose handles answer the joined writing's key (erasureKeysOf) and whose rewrite reads a stretch joined, has no canonical left to find them by.
test('@lesson a keeping answers a name of a script that writes no space between words by either of its writings, as her erasure finds and rewrites it: its texts holding only its joined writing\'s keys, or an administrator\'s text holding it with a space', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const [spaced, joined] = ['\u7c7e\u5c71 \u6f84\u9999', '\u7c7e\u5c71\u6f84\u9999'];
    const [spacedOne, joinedOne] = [registered(world, keys, 'PERSON', spaced, world.epoch), registered(world, keys, 'PERSON', '\u949f\u5c9a\u6eaa', world.epoch)];
    const held = [erasureKey(keys, joined), pieceKey(keys, joined)];
    const form = '\u8054\u7cfb\u4eba\uff1a\u949f \u5c9a\u6eaa';
    const handles = erasureHandles({ workspace: WORKSPACE, roots: [world.root], identities: [spacedOne, joinedOne] }, { custody: world.custody }).answer.identities;
    const rewritten = whole(rewriteClearNames(alone(form), keys, new Set(handles[1]!.erasureKeys), new Set(), true)).text;
    forgetTagKeys(keys);
    const call = { workspace: WORKSPACE, roots: [world.root], identities: [spacedOne], keys: held, texts: [] };
    assert.deepEqual((await keepOperation(call, keeping(world.custody))).answer.identities.map(({ id }) => id), [spacedOne.id], 'kept by its joined writing\'s keys alone');
    assert.deepEqual((await keepOperation({ ...call, keys: [held[1]!] }, keeping(world.custody))).answer, { identities: [] }, 'not by the joined writing\'s piece key: no word of hers is a piece');
    assert.deepEqual((await keepOperation({ ...call, identities: [joinedOne], keys: [], texts: [form] }, keeping(world.custody))).answer.identities.map(({ id }) => id), [joinedOne.id],
        'kept by an administrator\'s text that holds it with a space');
    assert.deepEqual([handles[0]!.erasureKeys.includes(held[0]!), rewritten], [true, '\u8054\u7cfb\u4eba\uff1a[REDACTED]'], 'as her erasure finds the one and writes out the other');
});

// @lesson -- red with a keeping that reads no administrator's text (calls/erasure.ts, erasureKeep, namesInClear): a name that stands in clear in the
// project's name or a Space's alone goes, and her erasure, with no key of it, leaves it there; and red with a form in small letters read as a name
// (pipeline/clearNames.ts, namesInClear, asAName): a name that stands in one as words stays sealed, which her erasure's rewrite leaves as they are;
// red with a soft hyphen's other reading unread there: her name a soft hyphen breaks, which the rewrite writes out, goes, its one writing gone.
test('@lesson a keeping answers, in order, the names that stand in clear in an administrator\'s text, which holds no key, as her erasure\'s rewrite reads one alone and unkeyed: a name it writes [REDACTED] there, never one in small letters it leaves as words', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const canonicals = ['zelvian corvaux', 'odalys quenfeld', 'bo varga', 'avery quill', 'gal voro neris'];
    const names = canonicals.map((canonical) => registered(world, keys, 'PERSON', canonical, world.epoch));
    const texts = ['TEST The estate of Zelvian Corvaux', 'TEST kept by odalys quenfeld', 'TEST Ledger', 'TEST Kept by AVERY QUILL.', 'TEST Signed by Gal\u00ADvoro Neris.'];
    const rewritten = canonicals.map((canonical) => texts.some((text) => whole(rewriteClearNames(alone(text), keys, new Set([erasureKey(keys, canonical)]), new Set(), true)).redacted > 0));
    forgetTagKeys(keys);
    const call = { workspace: WORKSPACE, roots: [world.root], identities: names, keys: [], texts };
    const { answer, counts } = await keepOperation(call, keeping(world.custody));
    assert.deepEqual([answer.identities.map(({ id }) => id), counts], [[names[0]!.id, names[3]!.id, names[4]!.id], { identities: 5, kept: 3 }]);
    assert.deepEqual(names.map(({ id }) => answer.identities.some((kept) => kept.id === id)), rewritten, 'kept where her erasure\'s rewrite writes the name out of a text');
    assert.deepEqual((await keepOperation({ ...call, texts: [] }, keeping(world.custody))).answer, { identities: [] }, 'no text, none kept');
});

/** `run`, the lookups of a set's members it makes counted: what a part's work comes to, whatever the clock. Nothing else runs meanwhile in this suite. */
async function lookups<T>(run: () => Promise<T>): Promise<[T, number]> {
    const has = Set.prototype.has;
    let n = 0;
    Set.prototype.has = function counted(this: Set<unknown>, value: unknown) { n += 1; return has.call(this, value); };
    try {
        return [await run(), n];
    } finally {
        Set.prototype.has = has;
    }
}

// @lesson -- red with a part that reads no further once its operation's names are found, or a name's keys looked up only until one holds it (calls/erasure.ts,
// erasureKeepPart, erasureOthers): a part after the one that held a name costs less, which the core reads in its time; red with a part's answer that says what
// it found, or a part sent again read again (erasureBook.ts): its count of parts alone, the same.
test('@lesson a keeping\'s parts, and a reading\'s, answer the same and look up as many keys whether the first part, the last or none holds the name, one sent again read once: the masker answers once, at the last call', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const name = registered(world, keys, 'PERSON', 'avery quill', world.epoch);
    const [hers, another] = [erasureKey(keys, 'avery quill'), erasureKey(keys, 'avery quill harbor')];
    const filler = Array.from({ length: 150 }, (_, i) => erasureKey(keys, `nobody ${i.toString(36)}`));
    forgetTagKeys(keys);
    const PARTS = 3;
    const texts = ['TEST Ledger of the yard', 'TEST Lease kept by Avery Quill Harbor'];
    const run = async (holding: 'the first' | 'the last' | 'none') => {
        const keysOf = (part: number, held: string) => filler.slice((part - 1) * 50, part * 50).map((key, i) => (i === 25 && ((holding === 'the first' && part === 1) || (holding === 'the last' && part === PARTS)) ? held : key));
        const deps = keeping(world.custody);
        const [keep, reading] = [randomUUID(), randomUUID()];
        const answers: unknown[] = [];
        const costs: number[] = [];
        const sent = async (part: number, call: () => Promise<number>) => {
            const [held, cost] = await lookups(call);
            answers.push(held);
            if (part > 0) costs.push(cost);
        };
        await sent(0, () => erasureKeepPart({ workspace: WORKSPACE, operation: keep, part: 0, roots: [world.root], identities: [name], keys: [], texts: [] }, deps, live()));
        await sent(0, () => erasureOthers({ workspace: WORKSPACE, operation: reading, part: 0, roots: [world.root], texts: texts.map(alone), keys: [] }, deps, live()));
        for (let part = 1; part <= PARTS; part++) {
            await sent(part, () => erasureKeepPart({ workspace: WORKSPACE, operation: keep, part, roots: [], identities: [], keys: keysOf(part, hers), texts: [] }, deps, live()));
            await sent(part, () => erasureOthers({ workspace: WORKSPACE, operation: reading, part, roots: [], texts: [], keys: keysOf(part, another) }, deps, live()));
        }
        const again = await lookups(() => erasureKeepPart({ workspace: WORKSPACE, operation: keep, part: 2, roots: [], identities: [], keys: keysOf(2, hers), texts: [] }, deps, live()));
        const kept = erasureKeep({ workspace: WORKSPACE, operation: keep, parts: PARTS }, deps).answer.identities.map(({ id }) => id);
        const rewritten = (await erasureRewrite({ workspace: WORKSPACE, roots: [world.root], erasureKeys: [hers], names: 1, others: [], unkeyed: true, texts: [], staged: { operation: reading, parts: PARTS } },
            deps, live())).answer.texts.map(({ text }) => text);
        return { answers, costs, again, kept, rewritten };
    };
    const [first, last, none] = [await run('the first'), await run('the last'), await run('none')];
    assert.deepEqual([first.kept, last.kept, none.kept], [[name.id], [name.id], []], 'the control: kept where a part holds it, at the last call alone');
    assert.deepEqual([first.rewritten[1], none.rewritten[1]], ['TEST Lease kept by Avery Quill Harbor', 'TEST Lease kept by [REDACTED] Harbor'],
        'the control: another\'s whole name a part found keeps hers whole in the text, at the rewrite alone');
    assert.deepEqual([last.answers, none.answers], [first.answers, first.answers], 'each part answered how many parts are held, the same');
    assert.deepEqual(first.answers, [0, 0, 1, 1, 2, 2, 3, 3]);
    assert.deepEqual([last.costs, none.costs], [first.costs, first.costs], `each part as many lookups whatever an earlier one found: ${first.costs.join(', ')}`);
    assert.ok(first.costs.every((cost) => cost >= 4), 'the control: at each part, her name\'s four keys looked up, or the texts\' stretches');
    assert.deepEqual([first.again[0], last.again[0], none.again[0]], [3, 3, 3], 'a part sent again, held once');
    assert.ok(first.again[1] < first.costs[2]!, `and not read again: ${first.again[1]} lookups of ${first.costs[2]}`);
});

// @lesson -- red with a kept canonical read under any key but its identity's, or taken as it opens, its commitment not made again
// (calls/erasure.ts, withConfirmed): another's canonical stands for hers, and another's names are taken out of the project.
test('@lesson a kept canonical no key of the workspace vouches for as this identity\'s is material_unauthentic: another\'s, one of another workspace, another kind of row, a bit changed, no base64url, a commitment or a type that is not its own', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const [person, other] = [registered(world, keys, 'PERSON', 'avery quill', world.epoch), registered(world, keys, 'PERSON', 'bo quill', world.epoch)];
    const sealed = sealCanonical(keys, random, WORKSPACE, person.id, 'avery quill');
    const bytes = Buffer.from(sealed, 'base64url');
    const cases: ReadonlyArray<readonly [string, ErasureIdentityCall]> = [
        ['another identity\'s, under this id', keptOf(person, sealCanonical(keys, random, WORKSPACE, other.id, 'bo quill'))],
        ['another\'s canonical sealed for this id', keptOf(person, sealCanonical(keys, random, WORKSPACE, person.id, 'bo quill'))],
        ['this identity\'s in another workspace', keptOf(person, sealCanonical(keys, random, 'prj_b', person.id, 'avery quill'))],
        ['a row of the step\'s archives under this id', keptOf(person, sealArchive(keys, random, WORKSPACE, 'node', person.id, 'avery quill'))],
        ['a bit changed', keptOf(person, encodeBase64url(bytes.map((b, i) => (i === 40 ? b ^ 1 : b))))],
        ['no base64url', keptOf(person, '***')],
        ['a commitment of another canonical', { ...keptOf(person, sealed), commitment: other.commitment }],
        ['a type of another class than its commitment\'s', { ...keptOf(person, sealed), type: 'EMAIL' }],
    ];
    forgetTagKeys(keys);
    const asked = (identity: ErasureIdentityCall) => codeOf(() => erasureHandles({ workspace: WORKSPACE, roots: [world.root], identities: [identity] }, { custody: world.custody }));
    for (const [name, wrong] of cases) assert.equal(asked(wrong), 'material_unauthentic', name);
    assert.equal(asked(keptOf(person, sealed)), 'answered', 'the control: the one they all change');
});

// @lesson -- red with a commitment made again of any message but the one the format writes (docs/architecture/formats/tags.md): a name minted with a space between two
// letters of a script that writes none, or of a soft hyphen read as a space, whose material the registry kept, is refused at her erasure.
test('a name\'s material the registry kept confirms at her erasure, its commitment made of the format\'s message, a space of a script that writes none or a soft hyphen\'s in its canonical; one changed is refused', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const part = (text: string) => `${Buffer.byteLength(text, 'utf8')}:${text}`;
    const kept = ['\u738b \u6653\u6885', '\u5c71\u7530 \u592a\u90ce', '\ub0a8\uad81 \ubbfc', '\u0e2a\u0e21\u0e0a\u0e32\u0e22 \u0e43\u0e08\u0e14', 'gal voro neris', 'galvoro neris'];
    const key = world.custody.openEpochKey(WORKSPACE, SPACE, world.epoch, 'decrypt');
    const asked = (identity: ErasureIdentityCall) => codeOf(() => erasureHandles({ workspace: WORKSPACE, roots: [world.root], identities: [identity] }, { custody: world.custody }));
    for (const canonical of kept) {
        const commitment = createHmac('sha256', keys.tag).update(`${part('gbtag/1')}${part('name')}${part(canonical)}`, 'utf8').digest('hex');
        const id = commitment.slice(0, 16);
        const value = sealRegistryValue(key, world.epoch.counter, { workspace: WORKSPACE, space: SPACE, entity: id }, canonical, random);
        const raw: ErasureIdentityCall = { id, type: 'PERSON', commitment, space: SPACE, value: encodeBase64url(value), wraps: [world.epoch] };
        const sealed: ErasureIdentityCall = { id, type: 'PERSON', commitment, kept: sealCanonical(keys, random, WORKSPACE, id, canonical) };
        assert.deepEqual([asked(raw), asked(sealed)], ['answered', 'answered'], canonical);
        assert.deepEqual([asked({ ...raw, commitment: '0'.repeat(64) }), asked({ ...sealed, commitment: `${commitment.slice(0, 63)}${commitment.at(-1) === '0' ? '1' : '0'}` })],
            ['material_unauthentic', 'material_unauthentic'], `the control: ${canonical}, its commitment changed`);
    }
    forgetTagKeys(keys);
});

/** The schema's measure written apart from the module's: the characters of a text with each [REDACTED] replaced by one (columns.ts). */
const measured = (text: string): number => [...text.replaceAll('[REDACTED]', '_')].length;

/** What a rewrite yields to where a lesson does not read it: a clock that stands, and no question waiting; and the books a reading's parts are held in. */
const AT_REST = { clock: () => 0, yieldToQuestions: async () => {}, books: createBooks(() => 0) };

/** A rewrite under her names' keys, by the world's root, its members over the call's; a text given as it is stands alone. */
async function rewriting(names: readonly string[]) {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const call = (texts: ReadonlyArray<string | TextInPlace>, over: Partial<ErasureRewriteCall> = {}): ErasureRewriteCall => ({
        workspace: WORKSPACE, roots: [world.root], erasureKeys: names.map((canonical) => erasureKey(keys, canonical)), names: names.length, others: [], unkeyed: false,
        texts: texts.map((text) => (typeof text === 'string' ? alone(text) : text)), staged: null, ...over,
    });
    const deps = { custody: world.custody, ...AT_REST };
    return { world, keys, call, deps, rewrite: (texts: ReadonlyArray<string | TextInPlace>, over: Partial<ErasureRewriteCall> = {}) => erasureRewrite(call(texts, over), deps, live()) };
}

/** Each text and what the rewrite makes of it under her names 'avery quill', 'quill harbor works', 'person' and 'redacted', with the words left in clear. */
const REWRITES: ReadonlyArray<readonly [string, string, readonly string[]]> = [
    ['Avery Quill signed; AVERY  QUILL paid, and Quill, Avery left.', '[REDACTED] signed; [REDACTED] paid, and [REDACTED] left.', ['signed', 'paid', 'and', 'left']],
    ['Dr. Avery Quill chaired; Avery Quill\'s notes and (Avery Quill).', '[REDACTED] chaired; [REDACTED] notes and ([REDACTED]).', ['chaired', 'notes', 'and']],
    // A line's end and a cell's separator stay where they stand, her words on each side written apart.
    ['She met Avery\nQuill at Quill Harbor Works.', 'She met [REDACTED]\n[REDACTED] at [REDACTED].', ['she', 'met']],
    ['Lease | Avery | Quill | 12\nDr. Avery | Quill | - | 13', 'Lease | [REDACTED] | [REDACTED] | 12\n[REDACTED] | [REDACTED] | - | 13', ['lease']],
    // Two of her names over one word: both go, every word of either.
    ['Avery Quill Harbor Works', '[REDACTED]', []],
    // A tag and a placeholder are never read, whatever they spell.
    ['[PERSON_0123456789abcdef] and Person; [REDACTED] by Redacted.', '[PERSON_0123456789abcdef] and [REDACTED]; [REDACTED] by [REDACTED].', ['and']],
    ['Bo Ardent paid Quill Harborworks.', 'Bo Ardent paid Quill Harborworks.', ['ardent', 'paid', 'quill', 'harborworks']],
    // A lone surrogate, which no store holds, stands between two words as any other character of no word; a combining mark folds into its own.
    ['Avery\ud800Quill\u0301 paid.', '[REDACTED] paid.', ['paid']],
    ['', '', []],
];
const HERS = ['avery quill', 'quill harbor works', 'person', 'redacted'];

test('a rewrite writes [REDACTED] in the place of each stretch of her names in clear, whatever its surface, two that overlap as one, a line\'s end and a cell\'s separator left; nothing else of a text changes, and one of no name of hers comes back as it came', async () => {
    const { keys, rewrite } = await rewriting(HERS);
    const { answer, counts } = await rewrite(REWRITES.map(([text]) => text));
    assert.deepEqual(answer.texts.map((t) => t.text), REWRITES.map(([, out]) => out));
    assert.deepEqual(answer.texts.map((t) => t.pieceKeys), REWRITES.map(([, , words]) => words.map((word) => pieceKey(keys, word))), 'every word left in clear, each once, in order');
    assert.deepEqual(counts, { texts: REWRITES.length, erasureKeys: NAME_ERASURE_KEYS * HERS.length, redacted: 17, pieceKeys: MOST_PIECES * HERS.length });
    forgetTagKeys(keys);
});

// @lesson -- in a text that no key of hers says holds her, a form of hers in small letters is a word, and so is one that is an everyday word whatever its
// letters: red with either not looked at (pipeline/clearNames.ts, asAName): "the tenant will pay" lost its verb at the erasure of a person named Will,
// and "in May" its month. Under her key every writing of it goes.
test('in an unkeyed text a form of hers in small letters stays, as a word, and so does an everyday word with a capital; a name with one goes, and one of a script with no capitals; in a keyed text each goes', async () => {
    const { keys, rewrite } = await rewriting(['velrin', 'will', 'will grant', 'rosa grant', '\u05d3\u05e0\u05d4']);
    const cases: ReadonlyArray<readonly [string, string, string]> = [
        ['Velrin signed for the velrin lamps, and VELRIN left.', '[REDACTED] signed for the velrin lamps, and [REDACTED] left.', '[REDACTED] signed for the [REDACTED] lamps, and [REDACTED] left.'],
        ['Will the tenant pay? He will, says Will Grant.', 'Will the tenant pay? He will, says [REDACTED].', '[REDACTED] the tenant pay? He [REDACTED], says [REDACTED].'],
        ['Rosa Grant came, or Rosa grant; a rosa grant is a flower.', '[REDACTED] came, or [REDACTED]; a rosa grant is a flower.', '[REDACTED] came, or [REDACTED]; a [REDACTED] is a flower.'],
        ['\u05d3\u05e0\u05d4 signed.', '[REDACTED] signed.', '[REDACTED] signed.'],
    ];
    const texts = cases.map(([text]) => text);
    assert.deepEqual((await rewrite(texts, { unkeyed: true })).answer.texts.map((t) => t.text), cases.map(([, unkeyed]) => unkeyed));
    assert.deepEqual((await rewrite(texts)).answer.texts.map((t) => t.text), cases.map(([, , keyed]) => keyed));
    forgetTagKeys(keys);
});

// @lesson -- a rewrite answers what each new text shows as a page's masking answers its own, her name a stop like a tag: red with the
// vocabulary read off the text before the rewrite, her name's entries in it; and with the long word's entry left out, for which a later
// call refuses the text as a source.
test('a rewrite answers each new text\'s vocabulary as a page\'s: its phrases and its tags\' ids, a long word apart, no entry of her name\'s', async () => {
    const { keys, rewrite } = await rewriting(['avery quill']);
    const id = '0123456789abcdef';
    const long = 'thrennvale'.repeat(28);
    const text = `The lease Avery Quill signed for [PERSON_${id}]: ${long}.`;
    const [one] = (await rewrite([text])).answer.texts;
    const of = (...phrases: string[]) => phrases.map((phrase) => entryOf(keys, phrase)).sort();
    assert.deepEqual([one!.text, one!.vocabulary, one!.uncountedEntries], [`The lease [REDACTED] signed for [PERSON_${id}]: ${long}.`,
        { entries: of('the', 'lease', 'the lease', 'signed', 'for', 'signed for'), ids: [id] }, of(long)]);
    const source = (of: string) => ({ texts: [of], macs: [[...one!.vocabulary.entries, ...one!.uncountedEntries]], macOf: [0] });
    assert.equal(codeOf(() => authenticated(source(one!.text), keys)), 'answered', 'a later call\'s source, vouched for whole');
    assert.equal(codeOf(() => authenticated(source(text), keys)), 'source_unauthentic', 'the control: the text before it, her name\'s words vouched for by none');
    forgetTagKeys(keys);
});

test('the keys a rewrite answers hold every key an ingest gave another\'s name still in clear and none of hers, so that the row keeps the other\'s keys and loses hers', async () => {
    const { keys, rewrite } = await rewriting(['avery quill']);
    const text = 'Avery Quill met Corvin Ardent-Bo and Corvin\'s brother.';
    const names = [{ start: 0, end: 11, type: 'PERSON' as const }, { start: 16, end: 32, type: 'PERSON' as const }, { start: 37, end: 45, type: 'PERSON' as const }];
    const ingest = clearNameKeys(text, names, [], keys, (start, end) => text.slice(start, end));
    const hers = clearNameKeys(text, names.slice(0, 1), [], keys, (start, end) => text.slice(start, end)).pieceKeys;
    const { answer } = await rewrite([text]);
    const answered = new Set(answer.texts[0]!.pieceKeys);
    assert.equal(answer.texts[0]!.text, '[REDACTED] met Corvin Ardent-Bo and Corvin\'s brother.');
    assert.ok(ingest.pieceKeys.filter((key) => !hers.includes(key)).every((key) => answered.has(key)), 'the other\'s keys, each answered');
    assert.deepEqual(hers.filter((key) => answered.has(key)), [], 'hers, none');
    forgetTagKeys(keys);
});

// @lesson -- red with the pieces' keys a rewrite answers read off the units of a text rather than its words (pipeline/clearNames.ts, rewriteClearNames):
// another's name of a script that writes no space between words, whole in clear, lost its key on the row where hers was rewritten inside a word.
test('the keys a rewrite answers of a text of a script that writes no space between words are its words\', as an ingest keys them: another\'s name whole in clear keeps its key', async () => {
    const { keys, rewrite } = await rewriting(['\u949f\u5c9a\u6eaa']);
    const text = '\u949f\u5c9a\u6eaa\u89c1\u8fc7\u53f6\u660e\u534e\u3002\u53f6\u660e\u534e\uff0c\u5de5\u7a0b\u5e08\u3002';
    const ingest = clearNameKeys(text, [{ start: 9, end: 12, type: 'PERSON' }], [], keys, (start, end) => text.slice(start, end));
    const { answer } = await rewrite([text]);
    assert.equal(answer.texts[0]!.text, '[REDACTED]\u89c1\u8fc7\u53f6\u660e\u534e\u3002\u53f6\u660e\u534e\uff0c\u5de5\u7a0b\u5e08\u3002');
    assert.ok(ingest.pieceKeys.length === 1 && answer.texts[0]!.pieceKeys.includes(ingest.pieceKeys[0]!), 'the other\'s key, answered');
    forgetTagKeys(keys);
});

// @lesson -- a name of hers of one word inside another's whole name in clear, one the row's keys say stands there, is not hers: that name is
// left byte for byte, her word its first, its last or one between, and her name standing alone is rewritten; a longer name of hers takes
// another's shorter one inside it, and of two overlapping, another's is left whole, her word outside it written. Red with the keys unread.
test('a rewrite leaves another\'s whole name in clear as it is, a name of hers inside it at its first word, its last or between, and writes her name standing alone', async () => {
    const { keys, rewrite } = await rewriting(['velrin']);
    const others = ['velrin othmere', 'dara velrin', 'ama velrin toss'].map((canonical) => erasureKey(keys, canonical));
    const text = 'Velrin Othmere met Dara Velrin and Ama Velrin Toss; Velrin signed, as VELRIN did.';
    const kept = 'Velrin Othmere met Dara Velrin and Ama Velrin Toss; [REDACTED] signed, as [REDACTED] did.';
    assert.deepEqual((await rewrite([text], { others })).answer.texts.map((t) => t.text), [kept]);
    assert.deepEqual((await rewrite([text])).answer.texts.map((t) => t.text), ['[REDACTED] Othmere met Dara [REDACTED] and Ama [REDACTED] Toss; [REDACTED] signed, as [REDACTED] did.'],
        'the control: with no other name read on the row, every word of hers is written');
    const longer = await rewriting(['ama velrin']);
    const shorter = ['velrin', 'velrin tor'].map((canonical) => erasureKey(longer.keys, canonical));
    assert.deepEqual((await longer.rewrite(['Ama Velrin signed; Velrin paid; Ama Velrin Tor left.'], { others: shorter })).answer.texts.map((t) => t.text),
        ['[REDACTED] signed; Velrin paid; [REDACTED] Velrin Tor left.'], 'hers longer takes another\'s inside it; overlapping, another\'s is left whole');
    forgetTagKeys(keys);
    forgetTagKeys(longer.keys);
});

// @lesson -- another's name keeps hers inside it only where its words stand as a name's do, joined by spaces, a hyphen or an initial's point:
// a reading of another's across a list's comma or a sentence's stop is no name of theirs, and her name beside it goes; a reading of hers
// across one that would cut another's whole name is not hers; of hers overlapping another's, her words outside it go, and theirs stays.
test('a rewrite writes her name in a list or before a stop beside another\'s, and leaves whole another\'s name that a reading of hers across a comma or a stop would cut or that hers overlaps', async () => {
    const { keys, rewrite } = await rewriting(['velrin othmere']);
    const others = ['daskarion othmere', 'pell othmere', 'pell velrin', 'othmere dask', 'j velrin othmere'].map((canonical) => erasureKey(keys, canonical));
    const cases: ReadonlyArray<readonly [string, string]> = [
        ['Witnesses: Velrin Othmere, Daskarion Othmere.', 'Witnesses: [REDACTED], Daskarion Othmere.'],
        ['Heirs: Pell Othmere, Velrin Othmere, Daskarion Othmere.', 'Heirs: Pell Othmere, [REDACTED], Daskarion Othmere.'],
        ['Signed by Velrin Othmere. Dask witnessed it.', 'Signed by [REDACTED]. Dask witnessed it.'],
        ['Copies: Pell Othmere, Velrin Daskarion.', 'Copies: Pell Othmere, Velrin Daskarion.'],
        ['Thanks to Pell Velrin. Othmere replied.', 'Thanks to Pell Velrin. Othmere replied.'],
        ['Velrin Othmere Dask came.', '[REDACTED] Othmere Dask came.'],
        ['Seen by J. Velrin Othmere.', 'Seen by J. Velrin Othmere.'],
    ];
    assert.deepEqual((await rewrite(cases.map(([text]) => text), { others })).answer.texts.map((t) => t.text), cases.map(([, out]) => out));
    forgetTagKeys(keys);
});

// @lesson -- a stretch that is itself a form of hers is hers, whatever another reads it as; one inside another's whole name is not, the words
// of an identifier joined by underscores as a name's by spaces. Red with another's reading taken first: "Dr Ama Velrin", the person and a
// practice's name, left whole; red with the underscore no joint: another's name cut in a type's.
test('a rewrite writes a stretch read as hers under one type and as another\'s under another, and leaves another\'s whole name in an identifier', async () => {
    const { keys, rewrite } = await rewriting(['ama velrin']);
    const others = ['dr ama velrin', 'dr ama velrin works', 'ama velrin othmere'].map((canonical) => erasureKey(keys, canonical));
    const texts = ['Dr Ama Velrin signed; Dr Ama Velrin Works paid.', 'ama_velrin_othmere_lease', 'ama_velrin_lease'];
    assert.deepEqual((await rewrite(texts, { others })).answer.texts.map((t) => t.text), ['[REDACTED] signed; Dr Ama Velrin Works paid.', 'ama_velrin_othmere_lease', '[REDACTED]_lease']);
    assert.deepEqual((await rewrite(texts)).answer.texts.map((t) => t.text), ['[REDACTED] signed; [REDACTED] Works paid.', '[REDACTED]_othmere_lease', '[REDACTED]_lease'],
        'the control: with no other name read on the row, every form of hers is written');
    forgetTagKeys(keys);
});

// @lesson -- red with another's name a stretch of a text reads found whatever joins its words, or a key found that no stretch reads or the part did not hand
// (pipeline/clearNames.ts, othersRead; calls/erasure.ts, erasureOthers): each text rewritten beside the names its reading's parts found differs from it rewritten
// beside every name of the project, another's whole name holding hers written [REDACTED] or hers left whole; red with a part's answer saying what it found.
test('of a project\'s names handed in the parts of a reading, each text rewritten once beside what they found is the same as beside all of them; a part answers how many parts are held, no name, and reads no key past its own', async () => {
    const { world, keys, call, rewrite, deps } = await rewriting(['velrin', 'velrin othmere', 'ama velrin']);
    const names = ['dara velrin', 'ama velrin toss', 'daskarion othmere', 'pell othmere', 'pell velrin', 'othmere dask', 'j velrin othmere', 'dr ama velrin', 'dr ama velrin works',
        'ama velrin othmere', 'nobody here'].map((canonical) => erasureKey(keys, canonical));
    const texts = ['Velrin Othmere met Dara Velrin and Ama Velrin Toss; Velrin signed.', 'Witnesses: Velrin Othmere, Daskarion Othmere.',
        'Heirs: Pell Othmere, Velrin Othmere, Daskarion Othmere.', 'Thanks to Pell Velrin. Othmere replied.', 'Seen by J. Velrin Othmere.',
        'Dr Ama Velrin signed; Dr Ama Velrin Works paid.', 'ama_velrin_othmere_lease', 'Signed by Velrin Othmere. Dask witnessed it.'];
    // A part that carries a key of hers too: the rewrite writes hers whatever others it overlaps (pipeline/clearNames.ts, rewriteClearNames).
    const parts = [names.slice(0, 4), names.slice(4, 8), names.slice(8), [erasureKey(keys, 'velrin'), erasureKey(keys, 'ama velrin')]];
    const operation = randomUUID();
    const others = (part: number, over: Partial<Parameters<typeof erasureOthers>[0]>) => erasureOthers({ workspace: WORKSPACE, operation, part, roots: [], texts: [], keys: [], ...over }, deps, live());
    assert.equal(await others(0, { roots: [world.root], texts: call(texts).texts }), 0, 'its texts registered');
    for (const [i, part] of parts.entries()) assert.equal(await others(i + 1, { keys: part }), i + 1, 'how many of its parts are held, and no more');
    const staged = await erasureRewrite(call([], { staged: { operation, parts: parts.length } }), deps, live());
    assert.deepEqual(staged.answer, (await rewrite(texts, { others: names })).answer, 'each text rewritten beside what its parts found, as beside every name');
    assert.notDeepEqual(staged.answer, (await rewrite(texts)).answer, 'the control: beside none, another\'s whole name holding hers is written [REDACTED]');
    // What a part reads of a text: the keys of that part alone a stretch of it reads, none across a stop.
    const read = texts.map((text) => parts.slice(0, 3).map((part) => whole(othersRead(alone(text), keys, new Set(part), new Units()))));
    assert.ok(read.every((ofText) => ofText.every((theirs, i) => theirs.every((key) => parts[i]!.includes(key)))), 'no key past the part it was handed');
    assert.ok(!read.some((ofText) => ofText.flat().includes(names.at(-1)!)), 'the control: a name no stretch reads is found by none');
    assert.deepEqual([read[3]!.flat(), read[7]!.flat()], [[erasureKey(keys, 'pell velrin')], []], 'across a stop none: a stretch whose words no plain joint holds reads no other\'s name');
    const past = { workspace: WORKSPACE, operation: randomUUID(), part: 0, roots: [world.root], keys: [], texts: [alone('Velrin signed.'), alone('x'.repeat(MAX_CONTENT_UNITS + 1))] };
    const opened: string[] = [];
    assert.deepEqual([await codeOfLater(() => erasureOthers(past, { ...deps, custody: told(world.custody, opened) }, live())), opened], ['content_too_long', []],
        'a text past its bound refused before any key');
    forgetTagKeys(keys);
});

test('a rewrite asked again over what it rewrote answers the same text and the same keys, writing nothing: [REDACTED] is left as it is', async () => {
    const { keys, rewrite } = await rewriting(HERS);
    const first = await rewrite(REWRITES.map(([text]) => text));
    const again = await rewrite(first.answer.texts.map((t) => t.text));
    assert.deepEqual(again.answer, first.answer);
    assert.equal(again.counts.redacted, 0);
    forgetTagKeys(keys);
});

test('a rewrite never makes a text longer by the schema\'s measure, each [REDACTED] one character: a name of one character keeps its length, one of two code units too', async () => {
    const { keys, rewrite } = await rewriting([...HERS, 'x']);
    const texts = [...REWRITES.map(([text]) => text), 'X and \u{1d4b3} paid X.', 'X'];
    const { answer } = await rewrite(texts);
    answer.texts.forEach(({ text }, i) => assert.ok(measured(text) <= measured(texts[i]!), `${JSON.stringify(texts[i])}: ${measured(texts[i]!)} to ${measured(text)}`));
    assert.deepEqual(answer.texts.slice(-2).map((t) => t.text), ['[REDACTED] and [REDACTED] paid [REDACTED].', '[REDACTED]']);
    assert.deepEqual(texts.slice(-2).map(measured), answer.texts.slice(-2).map((t) => measured(t.text)), 'one character each, written one');
    assert.ok(answer.texts.at(-2)!.text.length > texts.at(-2)!.length, 'the control: longer in code units, which the schema does not count');
    assert.deepEqual(texts.map(erasableLength), texts.map(measured), 'the module\'s measure is the schema\'s');
    forgetTagKeys(keys);
});

test('a rewrite\'s bounds: a stretch of MOST_STRETCH_WORDS words is read and one more is not; a text at MAX_CONTENT_UNITS by the schema\'s measure is read, past it, or with more beside it, content_too_long, before any key', async () => {
    const words = Array.from({ length: MOST_STRETCH_WORDS + 1 }, (_, i) => `Quill${String.fromCharCode(97 + i)}`);
    const name = (n: number) => words.slice(0, n).join(' ');
    const at = await rewriting([name(MOST_STRETCH_WORDS).toLowerCase()]);
    assert.equal((await at.rewrite([name(MOST_STRETCH_WORDS)])).answer.texts[0]!.text, '[REDACTED]', 'at the bound, found');
    const past = await rewriting([name(MOST_STRETCH_WORDS + 1).toLowerCase()]);
    assert.equal((await past.rewrite([name(MOST_STRETCH_WORDS + 1)])).answer.texts[0]!.text, name(MOST_STRETCH_WORDS + 1), 'past it, read no further: the declared limit');
    // The placeholders count one each: a text past MAX_CONTENT_UNITS in code units is within the bound.
    const atBound = `${'[REDACTED] '.repeat(100)}${'a'.repeat(MAX_CONTENT_UNITS - 200)}`;
    assert.ok(atBound.length > MAX_CONTENT_UNITS && measured(atBound) === MAX_CONTENT_UNITS);
    assert.equal((await at.rewrite([atBound])).answer.texts[0]!.text, atBound, 'read, and nothing of hers in it');
    const opened: string[] = [];
    for (const past of [alone(`${atBound}a`), { before: `${atBound}a`, text: 'Avery', after: '' }, { before: '', text: 'Avery', after: `${atBound}a` }]) {
        assert.equal(await codeOfLater(() => erasureRewrite(at.call(['Avery Quill', past]), { ...at.deps, custody: told(at.world.custody, opened) }, live())), 'content_too_long');
    }
    assert.deepEqual(opened, [], 'no key opened');
    forgetTagKeys(at.keys);
    forgetTagKeys(past.keys);
});

// @lesson -- red with a stretch read past MOST_STRETCH_UNITS code points (pipeline/clearNames.ts, rewriteClearNames): her name written with a run its canonical drops, between
// two of its words or inside one, longer than the core cuts beside a text, is read in a text alone and in none of the places the core cuts around it; and so with its
// edges inside a word of a script that writes no space between words, the units a rewrite reads there.
test('a rewrite reads a stretch of MOST_STRETCH_UNITS code points, her name written with a run its canonical drops between two words or inside one, signs of two code units among them, inside a word of a script that writes no space between words too, and not one longer', async () => {
    const { keys, rewrite } = await rewriting(['avery quill', '\u949f\u5c9a\u6eaa']);
    const between = (units: number) => `Avery${' '.repeat(units - 10)}Quill`;
    const inside = (units: number) => `Ave${'\u0301'.repeat(units - 11)}ry Quill`;
    const wide = (units: number) => `Avery${'\u{1f600}'.repeat(units - 10)}Quill`;
    for (const name of [between, inside, wide]) {
        assert.equal([...name(MOST_STRETCH_UNITS)].length, MOST_STRETCH_UNITS, 'the control: at the bound');
        assert.deepEqual((await rewrite([name(MOST_STRETCH_UNITS), name(MOST_STRETCH_UNITS + 1)])).answer.texts.map((t) => t.text), ['[REDACTED]', name(MOST_STRETCH_UNITS + 1)]);
    }
    // Her name of three units inside a word, the first unit's marks as many as the bound leaves.
    const unspaced = (units: number) => `\u949f${'\u0301'.repeat(units - 3)}\u5c9a\u6eaa`;
    const word = (units: number) => `\u524d${unspaced(units)}\u5f8c`;
    assert.deepEqual((await rewrite([word(MOST_STRETCH_UNITS), word(MOST_STRETCH_UNITS + 1)])).answer.texts.map((t) => t.text), ['\u524d[REDACTED]\u5f8c', word(MOST_STRETCH_UNITS + 1)],
        'its edges inside a word of a script that writes no space between words');
    forgetTagKeys(keys);
});

// @lesson -- red with a rewrite's line counting what its texts or her keys write (calls/erasure.ts, erasureRewrite, its counts): the vocabulary's entries of a text
// that keeps her name whole inside another's, 18 for a name of three words where one of two is 15; her erasure keys as the call holds them, 3 for her name's two
// writings in a script that writes no space where two names hold 4; the pieces' keys it answered, one a word.
test('@lesson a rewrite\'s line counts NAME_ERASURE_KEYS erasure keys and MOST_PIECES pieces\' keys for each of her names, as her handles\' line does, and nothing of what its texts or her keys write: a name of two words and one of three, each left whole inside another\'s whole name, are one line, every count of it; so are her name\'s two writings and two names', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    // Her erasure keys each once, as her runner keeps them (services/core/src/worker/erasureRunner.ts, its handles).
    const handled = (...canonicals: string[]) => [...new Set(erasureHandles({ workspace: WORKSPACE, roots: [world.root],
        identities: canonicals.map((canonical) => registered(world, keys, 'PERSON', canonical, world.epoch)) }, { custody: world.custody }).answer.identities.flatMap((identity) => identity.erasureKeys))];
    const rewrite = async (canonicals: readonly string[], text: string) => erasureRewrite({ workspace: WORKSPACE, roots: [world.root], erasureKeys: handled(...canonicals),
        names: canonicals.length, others: [erasureKey(keys, `${canonicals[0]!} harbor works`)], unkeyed: false, texts: [alone(text)], staged: null }, { custody: world.custody, ...AT_REST }, live());
    const two = await rewrite(['avery quill'], 'Signed by Avery Quill Harbor Works.');
    const three = await rewrite(['avery ruth quill'], 'Signed by Avery Ruth Quill Harbor Works.');
    assert.deepEqual([two, three].map(({ answer }) => answer.texts[0]!.text), ['Signed by Avery Quill Harbor Works.', 'Signed by Avery Ruth Quill Harbor Works.'],
        'the control: her name left whole inside another\'s');
    const [ofTwo, ofThree] = [two.answer.texts[0]!, three.answer.texts[0]!];
    assert.deepEqual([ofThree.pieceKeys.length - ofTwo.pieceKeys.length, ofThree.vocabulary.entries.length > ofTwo.vocabulary.entries.length], [1, true],
        'the control: the pieces\' keys and the entries it answers, the core\'s to keep, follow the words the text keeps in clear');
    assert.deepEqual(three.counts, two.counts, 'one line, every count of it');
    assert.deepEqual(two.counts, { texts: 1, erasureKeys: NAME_ERASURE_KEYS, redacted: 0, pieceKeys: MOST_PIECES });
    // Her name's two writings in a script that writes no space between words, with a space and with none, share a key (tags/erasure.ts, erasureKeysOf).
    const writings = ['\u949f \u5c9a\u6eaa', '\u949f\u5c9a\u6eaa'];
    assert.equal(handled(...writings).length, 2 * NAME_ERASURE_KEYS - 1, 'the control: her keys one fewer than two names\'');
    const [shared, apart] = [await rewrite(writings, 'Signed by \u949f\u5c9a\u6eaa.'), await rewrite(['avery quill', 'bo varga'], 'Signed by Bo Varga.')];
    assert.deepEqual(shared.counts, apart.counts, 'one line, every count of it');
    assert.deepEqual(apart.counts, { texts: 1, erasureKeys: 2 * NAME_ERASURE_KEYS, redacted: 1, pieceKeys: 2 * MOST_PIECES });
    forgetTagKeys(keys);
});

test('each refusal of a rewrite, by its code; its keys are the workspace\'s root\'s, under another\'s her keys find nothing; no model is handed in', async () => {
    const { world, keys, call, deps, rewrite } = await rewriting(['avery quill']);
    const other = world.custody.mintWorkspaceRoot('prj_b');
    assert.equal(await codeOfLater(() => rewrite(['Avery Quill'], { roots: [] })), 'wrap_key_unknown');
    assert.equal(await codeOfLater(() => rewrite(['Avery Quill'], { roots: [other] })), 'wrap_unopenable');
    assert.equal(await codeOfLater(() => rewrite(['Avery Quill'], { workspace: 'prj_b' })), 'wrap_unopenable');
    assert.equal(await codeOfLater(() => rewrite(['Avery Quill'], { roots: [{ ...world.epoch, space: null }] })), 'wrap_malformed');
    assert.deepEqual((await rewrite(['Avery Quill'], { workspace: 'prj_b', roots: [other] })).answer.texts.map((t) => t.text), ['Avery Quill'], 'another root, other keys');
    assert.deepEqual((await erasureRewrite(call(['Avery Quill']), deps, live())).answer.texts.map((t) => t.text), ['[REDACTED]'], 'the control');
    assert.deepEqual([erasureRewrite.length, Object.keys(deps)], [3, ['custody', 'clock', 'yieldToQuestions', 'books']], 'there is no model in what it takes');
    forgetTagKeys(keys);
});

// @lesson -- red with a text rewritten in one stretch of the event loop, no pace between two parts of its work (pipeline/clearNames.ts, rewriteClearNames, its yield), or with none
// in a short one (calls/erasure.ts, rewrittenText, its yield): a question that comes as a project is read waits a page's rewriting, a third of a second, and a call whose client is gone reads on to its end.
test('a rewrite yields to the questions inside a text as between two, every YIELD_MS of its work, and ends where its signal does, answering nothing', async () => {
    const { keys, call, world } = await rewriting(['avery quill']);
    const words = Array.from({ length: 400 }, (_, i) => `Lease${i.toString(36)}`).join(' ');
    let yields = 0;
    // A clock that passes YIELD_MS at each reading: every pace yields.
    const ticking = (onYield: (n: number) => void = () => {}) => {
        let t = 0;
        yields = 0;
        return { custody: world.custody, clock: () => (t += YIELD_MS), yieldToQuestions: async () => { onYield(++yields); }, books: AT_REST.books };
    };
    const whole = await erasureRewrite(call([`${words} Avery Quill`]), { custody: world.custody, ...AT_REST }, live());
    assert.deepEqual((await erasureRewrite(call([`${words} Avery Quill`]), ticking(), live())).answer, whole.answer, 'the same paced or not');
    const inOne = yields;
    assert.ok(inOne >= 10, `${inOne} yields in one text of ${words.length} characters`);
    await erasureRewrite(call([`${words} Avery Quill`, 'Avery Quill', 'Avery Quill']), ticking(), live());
    assert.ok(yields >= inOne + 2, 'and one at least in each text');
    const inside = new AbortController();
    await assert.rejects(erasureRewrite(call([`${words} Avery Quill`]), ticking((n) => { if (n === 3) inside.abort(); }), inside.signal), { name: 'AbortError' });
    assert.ok(yields <= 4, `ended inside its one text: ${yields} yields of ${inOne}`);
    const ended = new AbortController();
    ended.abort();
    await assert.rejects(erasureRewrite(call(['Avery Quill']), { custody: world.custody, ...AT_REST }, ended.signal), { name: 'AbortError' }, 'ended before its first');
    forgetTagKeys(keys);
});

// @lesson -- red with the rewrite's work counted by its stretches whatever their lengths (pipeline/clearNames.ts, rewriteClearNames, units.spent): a checkpoint every 341
// stretches, some 600,000 code points read between two in a text of words of 60 characters, 6 ms of the mini's, and as long as the stretches between two take to read.
test('a rewrite counts its work by the code points its canonicals read, a checkpoint every PACE_UNITS of them whatever its words\' lengths, each a yield: from words of 6 characters to words past MOST_STRETCH_UNITS', async () => {
    const { keys, call, world } = await rewriting(['avery quill']);
    // Measured on the mini, medians of five over 8,000 code points: 9 to 42 microseconds of the process a 1,000 code points read, 0.6 ms at the most between two checkpoints and
    // 2.3 ms after the last, the pieces' keys of the words left in clear.
    const word = (length: number, seed: number) => Array.from({ length }, (_, i) => String.fromCharCode(97 + ((i * 7 + seed) % 26))).join('');
    for (const length of [6, 60, 250, 400, MOST_STRETCH_UNITS + 1]) {
        const count = Math.ceil(8_000 / (length + 1));
        const text = Array.from({ length: count }, (_, i) => word(length, i)).join(' ');
        // What it reads: from each word, each stretch of up to MOST_STRETCH_WORDS words that holds MOST_STRETCH_UNITS code points at the most, once a type.
        const units = new Units();
        let checkpoints = 0;
        for (let i = 0; i < count; i++) {
            for (let k = 1; k <= Math.min(MOST_STRETCH_WORDS, count - i) && k * (length + 1) - 1 <= MOST_STRETCH_UNITS; k++) {
                if (units.spent(NAME_TYPES.length * (k * (length + 1) - 1))) checkpoints += 1;
            }
        }
        let [t, yields] = [0, 0];
        await erasureRewrite(call([text]), { custody: world.custody, clock: () => (t += YIELD_MS), yieldToQuestions: async () => { yields += 1; }, books: AT_REST.books }, live());
        // And one between the rewrite and its text's vocabulary (rewrittenText).
        assert.equal(yields, checkpoints + 1, `words of ${length}: ${yields} yields in ${text.length} code points, ${((1_000 * yields) / text.length).toFixed(1)} a 1,000`);
    }
    forgetTagKeys(keys);
});

/** Names of hers of two words or more in scripts that write words apart, each as a text writes it, and its canonical. */
const SCRIPTS: ReadonlyArray<readonly [string, string]> = [
    ['Zelvian Corvaux', 'zelvian corvaux'], ['Zelvi\u00e1n d\u2019Orsay-Corvaux', 'zelvian dorsay corvaux'], ['Corvaux, Zelvian', 'zelvian corvaux'], ['Dr. Zelvian Corvaux', 'zelvian corvaux'],
    ['\u0410\u043b\u0435\u0432\u0442\u0438\u043d\u0430 \u041f\u0435\u0442\u0440\u043e\u0432\u0430', '\u0430\u043b\u0435\u0432\u0442\u0438\u043d\u0430 \u043f\u0435\u0442\u0440\u043e\u0432\u0430'],
    ['\u0395\u03bb\u03ad\u03bd\u03b7 \u039c\u03b1\u03c1\u03ba\u03ac\u03ba\u03b7', '\u03b5\u03bb\u03b5\u03bd\u03b7 \u03bc\u03b1\u03c1\u03ba\u03b1\u03ba\u03b7'],
    ['\u05d3\u05e0\u05d4 \u05d1\u05df \u05e2\u05de\u05d9', '\u05d3\u05e0\u05d4 \u05d1\u05df \u05e2\u05de\u05d9'], ['\u0633\u0644\u0645\u0649 \u0639\u0644\u064a', '\u0633\u0644\u0645\u0649 \u0639\u0644\u064a'],
    ['\uae40 \ubbfc\uc11c', '\uae40 \ubbfc\uc11c'], ['\u0905\u0928\u0940\u0924\u093e \u0930\u093e\u0935', '\u0905\u0928\u0924 \u0930\u0935'],
];

// @lesson -- red with a text read without what stands beside it (pipeline/clearNames.ts, rewriteClearNames, the place): each half of a name the core's cut left in two texts stays
// readable, its key on both rows and then on neither; red with its vocabulary read of the name's other half: a source's check finds a word no text shows vouched for, or one it shows not.
test('a name cut between two texts goes from both, wherever the cut falls and in any script: each text as it was but for its own words of the name, its entries a later call\'s source', async () => {
    for (const [surface, canonical] of SCRIPTS) {
        const { keys, rewrite } = await rewriting([canonical]);
        const borders = [...surface.matchAll(/[ -]/gu)].map((m) => m.index);
        assert.ok(borders.length > 0, surface);
        for (const at of borders) {
            for (const seam of [' ', '\n', '']) {
                const head = `The 12 of May was signed by ${surface.slice(0, at + (seam === '' ? 1 : 0))}`.trimEnd();
                const tail = `${surface.slice(at + 1)} and the lease stands.`;
                // A cut where no space stood leaves the mark between the two words on one side, as the core's does: a hyphen, never a space.
                if (seam === '' && surface[at] === ' ') continue;
                const [beside, room] = [MOST_STRETCH_WORDS - 1, MOST_STRETCH_UNITS - 1 - seam.length];
                const { answer } = await rewrite([{ before: '', text: head, after: `${seam}${firstWords(tail, beside, room).text}` }, { before: `${lastWords(head, beside, room).text}${seam}`, text: tail, after: '' }]);
                const [first, second] = answer.texts;
                const where = `${surface} cut at ${at}, ${JSON.stringify(seam)} between`;
                // What of the cut name's marks stands at a text's edge stays: a comma, a hyphen, a title's point.
                assert.match(first!.text, /^The 12 of May was signed by \[REDACTED\][,.-]?$/u, where);
                assert.equal(second!.text, '[REDACTED] and the lease stands.', where);
                for (const rewritten of [first!, second!]) {
                    const source = { texts: [rewritten.text], macs: [[...rewritten.vocabulary.entries, ...rewritten.uncountedEntries]], macOf: [0] };
                    assert.equal(codeOf(() => authenticated(source, keys)), 'answered', `${where}: its entries vouch for it whole`);
                    const hers = canonical.split(' ').map((word) => entryOf(keys, word));
                    assert.deepEqual(rewritten.vocabulary.entries.filter((entry) => hers.includes(entry)), [], `${where}: none of her name's`);
                }
            }
        }
        assert.deepEqual((await rewrite([surface.split(' ')[0]!])).answer.texts.map((t) => t.text), [surface.split(' ')[0]!], 'the control: a word of her name alone is no name of hers');
        forgetTagKeys(keys);
    }
});

// @lesson -- red with another's whole name read in the text alone, not in its place: a name of hers of one word at a cut, the first of another's whole name that the cut left in two, is
// written there, and the other's name loses it; red with what stands across a line's end read as joined: her own name at a line's end kept as the start of another's.
test('another\'s whole name a cut left in two stays whole on both sides, a name of hers inside it; across a line\'s end, which joins no name, hers goes', async () => {
    const { keys, rewrite } = await rewriting(['velrin']);
    const others = [erasureKey(keys, 'velrin othmere')];
    const cut = (seam: string) => [{ before: '', text: 'Signed by Velrin', after: `${seam}Othmere on the 12 of May` }, { before: `Signed by Velrin${seam}`, text: 'Othmere on the 12 of May.', after: '' }];
    assert.deepEqual((await rewrite(cut(' '), { others })).answer.texts.map((t) => t.text), ['Signed by Velrin', 'Othmere on the 12 of May.']);
    assert.deepEqual((await rewrite(cut('\n'), { others })).answer.texts.map((t) => t.text), ['Signed by [REDACTED]', 'Othmere on the 12 of May.']);
    assert.deepEqual((await rewrite(cut(' '))).answer.texts.map((t) => t.text), ['Signed by [REDACTED]', 'Othmere on the 12 of May.'], 'the control: no other name read on the rows');
    forgetTagKeys(keys);
});

// @lesson -- red with fewer words cut beside a text than a stretch holds (packages/masker-wire, erasureText.ts, firstWords, lastWords): a name of MOST_STRETCH_WORDS words, spelled
// with what the core and the masker may count apart, cut after its first word or before its last, is read by neither side.
test('the longest name a rewrite reads, cut at any of its words, is read whole from each side with the words the core cuts beside it, whatever its spelling', async () => {
    const spelled = ['O\u2019Quill', '\uff21\uff22\u2122', 'Corv\u0301aux', 'x\u00b2', '\ufb01nn', 'Brannoc\u2019s', 'E\u0301va', 'N\u00ba7'];
    const words = Array.from({ length: MOST_STRETCH_WORDS }, (_, i) => `${spelled[i % spelled.length]!}${String.fromCharCode(97 + i)}`);
    for (const gap of [' ', ' \u2014 ', ' $ ', ' \u2122\u20ac ', '-']) {
        const surface = words.join(gap);
        const { keys, rewrite } = await rewriting([canonicalName(surface, 'PERSON')]);
        const read = words.length * (gap === ' \u2122\u20ac ' ? 2 : 1);
        for (let at = 1; at < words.length; at++) {
            const [head, tail, room] = [words.slice(0, at).join(gap), words.slice(at).join(gap), MOST_STRETCH_UNITS - 1 - gap.length];
            const texts = [{ before: '', text: head, after: `${gap}${firstWords(tail, MOST_STRETCH_WORDS - 1, room).text}` }, { before: `${lastWords(head, MOST_STRETCH_WORDS - 1, room).text}${gap}`, text: tail, after: '' }];
            // A sign NFKC writes as letters is a word of the name's own: with one between each two, the name is past the bound, and read by neither.
            assert.deepEqual((await rewrite(texts)).answer.texts.map((t) => t.text), read <= MOST_STRETCH_WORDS ? ['[REDACTED]', '[REDACTED]'] : [head, tail], `${JSON.stringify(gap)} cut after ${at} words`);
        }
        forgetTagKeys(keys);
    }
});

/**
 * Names of hers in scripts that write no space between words, each as a text writes it, its canonical, and texts that hold it inside a word: at its
 * start, in it and at its end. Han; kanji, hiragana and katakana; Thai, Lao, Khmer and Myanmar; Javanese.
 */
const UNSPACED: ReadonlyArray<readonly [string, string, readonly string[]]> = [
    ['\u949f\u5c9a\u6eaa', '\u949f\u5c9a\u6eaa', ['\u949f\u5c9a\u6eaa\u5728\u5317\u4eac\u5de5\u4f5c\u3002', '\u6211\u4eec\u7684\u540c\u4e8b\u949f\u5c9a\u6eaa\u5f88\u5fd9\u3002', '\u4eca\u5929\u6765\u7684\u662f\u949f\u5c9a\u6eaa\u3002']],
    ['\u7c7e\u5c71\u6f84\u9999', '\u7c7e\u5c71\u6f84\u9999', ['\u7c7e\u5c71\u6f84\u9999\u3055\u3093\u306f\u6771\u4eac\u306b\u4f4f\u3093\u3067\u3044\u307e\u3059\u3002', '\u55b6\u696d\u90e8\u306e\u7c7e\u5c71\u6f84\u9999\u3055\u3093\u304c\u6765\u305f\u3002', '\u62c5\u5f53\u306f\u7c7e\u5c71\u6f84\u9999\u3002']],
    ['\u3075\u3086\u306e', '\u3075\u3086\u306e', ['\u3075\u3086\u306e\u3061\u3083\u3093\u306f\u306d\u3053\u304c\u3059\u304d\u3002', '\u304d\u306e\u3046\u3075\u3086\u306e\u3068\u3042\u3063\u305f\u3002', '\u308f\u305f\u3057\u306f\u3075\u3086\u306e\u3002']],
    ['\u30e8\u30eb\u30c6\u30ca', '\u30e8\u30eb\u30c6\u30ca', ['\u30e8\u30eb\u30c6\u30ca\u3055\u3093\u304c\u6765\u305f\u3002', '\u793e\u9577\u306e\u30e8\u30eb\u30c6\u30ca\u3055\u3093\u3002', '\u62c5\u5f53\u306f\u30e8\u30eb\u30c6\u30ca\u3002']],
    ['\u0e27\u0e34\u0e20\u0e32\u0e27\u0e23\u0e34\u0e19\u0e17\u0e4c', '\u0e27\u0e20\u0e32\u0e27\u0e23\u0e19\u0e17', ['\u0e27\u0e34\u0e20\u0e32\u0e27\u0e23\u0e34\u0e19\u0e17\u0e4c\u0e17\u0e33\u0e07\u0e32\u0e19\u0e17\u0e35\u0e48\u0e1a\u0e49\u0e32\u0e19', '\u0e04\u0e38\u0e13\u0e27\u0e34\u0e20\u0e32\u0e27\u0e23\u0e34\u0e19\u0e17\u0e4c\u0e17\u0e33\u0e07\u0e32\u0e19', '\u0e1c\u0e39\u0e49\u0e08\u0e31\u0e14\u0e01\u0e32\u0e23\u0e04\u0e37\u0e2d\u0e27\u0e34\u0e20\u0e32\u0e27\u0e23\u0e34\u0e19\u0e17\u0e4c']],
    ['\u0ea7\u0eb4\u0ea5\u0eb0\u0ea7\u0eb1\u0e99', '\u0ea7\u0ea5\u0eb0\u0ea7\u0e99', ['\u0ea7\u0eb4\u0ea5\u0eb0\u0ea7\u0eb1\u0e99\u0ea1\u0eb2\u0ec1\u0ea5\u0ec9\u0ea7', '\u0ec0\u0e88\u0ebb\u0ec9\u0eb2\u0ea7\u0eb4\u0ea5\u0eb0\u0ea7\u0eb1\u0e99\u0ea1\u0eb2', '\u0e99\u0eb5\u0ec9\u0ec1\u0ea1\u0ec8\u0e99\u0ea7\u0eb4\u0ea5\u0eb0\u0ea7\u0eb1\u0e99']],
    ['\u179f\u17bb\u1797\u17b6\u179a\u17b7\u1791\u17d2\u1792', '\u179f\u1797\u179a\u1791\u1792', ['\u179f\u17bb\u1797\u17b6\u179a\u17b7\u1791\u17d2\u1792\u1792\u17d2\u179c\u17be\u1780\u17b6\u179a', '\u179b\u17c4\u1780\u179f\u17bb\u1797\u17b6\u179a\u17b7\u1791\u17d2\u1792\u1792\u17d2\u179c\u17be\u1780\u17b6\u179a', '\u1793\u17c1\u17c7\u1782\u17ba\u179f\u17bb\u1797\u17b6\u179a\u17b7\u1791\u17d2\u1792']],
    ['\u1019\u1031\u102c\u1004\u103a\u101e\u102d\u1014\u103a\u1038', '\u1019\u1004\u101e\u1014', ['\u1019\u1031\u102c\u1004\u103a\u101e\u102d\u1014\u103a\u1038\u101c\u102c\u101e\u100a\u103a', '\u1026\u1038\u1019\u1031\u102c\u1004\u103a\u101e\u102d\u1014\u103a\u1038\u101c\u102c\u101e\u100a\u103a', '\u101e\u1030\u1000\u1019\u1031\u102c\u1004\u103a\u101e\u102d\u1014\u103a\u1038']],
    ['\ua9b1\ua9b8\ua9ab\ua9a0\ua9b6', '\ua9b1\ua9ab\ua9a0', ['\ua9b1\ua9b8\ua9ab\ua9a0\ua9b6\ua9a9\ua9ad\ua98f\ua9b8', '\ua9b2\ua9b6\ua981\ua9b1\ua9b8\ua9ab\ua9a0\ua9b6\ua9a9\ua9ad\ua98f\ua9b8', '\ua9b2\ua9b6\ua981\ua9b1\ua9b8\ua9ab\ua9a0\ua9b6']],
];

// @lesson -- red with a word of a script that writes no space between words read whole (packages/masker-wire, erasureText.ts, unitsOf; pipeline/
// clearNames.ts, rewriteClearNames): her name written against other letters of such a script, at a word's start, in it or at its end, stayed in
// clear, under her key and in a text no key of hers is on alike, and the rewrite counted nothing written.
test('a name of hers inside a word of a script that writes no space between words goes, at its start, in it or at its end, keyed or not, in every such script', async () => {
    for (const [name, canonical, texts] of UNSPACED) {
        const { keys, rewrite } = await rewriting([canonical]);
        for (const unkeyed of [false, true]) {
            const { answer, counts } = await rewrite(texts, { unkeyed });
            assert.deepEqual(answer.texts.map((t) => t.text), texts.map((text) => text.replace(name, '[REDACTED]')), `${canonical}${unkeyed ? ', no key of hers on the texts' : ''}`);
            assert.equal(counts.redacted, texts.length);
        }
        forgetTagKeys(keys);
    }
});

// @lesson -- red with a mark read as a unit of its own, or a word of such a script read on into the digits or the Latin letters written against it
// (erasureText.ts, unitsOf): the tone mark of the Thai word before her name went with it; her name before a year, after a code of letters and
// digits, or ending in a mark or the prolonged sound mark before a year, stayed whole in clear.
test('a name of hers written against digits, Latin letters or another word\'s marks goes alone, every mark of the other word kept', async () => {
    const { keys, rewrite } = await rewriting(['\u0e27\u0e20\u0e32\u0e27\u0e23\u0e19\u0e17', '\u949f\u5c9a\u6eaa', '\u30bd\u30d5\u30a3\u30fc']);
    const cases: ReadonlyArray<readonly [string, string]> = [
        ['\u0e2d\u0e22\u0e39\u0e48\u0e17\u0e35\u0e48\u0e27\u0e34\u0e20\u0e32\u0e27\u0e23\u0e34\u0e19\u0e17\u0e4c', '\u0e2d\u0e22\u0e39\u0e48\u0e17\u0e35\u0e48[REDACTED]'],
        ['\u0e27\u0e34\u0e20\u0e32\u0e27\u0e23\u0e34\u0e19\u0e17\u0e4c2024', '[REDACTED]2024'],
        ['\u949f\u5c9a\u6eaa2024\u5e74\u5165\u804c\u3002', '[REDACTED]2024\u5e74\u5165\u804c\u3002'],
        ['\u7f16\u53f7A12\u949f\u5c9a\u6eaa\u5165\u804c\u3002', '\u7f16\u53f7A12[REDACTED]\u5165\u804c\u3002'],
        ['\u30bd\u30d5\u30a3\u30fc2024\u5e74\u5165\u793e\u3002', '[REDACTED]2024\u5e74\u5165\u793e\u3002'],
    ];
    assert.deepEqual((await rewrite(cases.map(([text]) => text))).answer.texts.map((t) => t.text), cases.map(([, out]) => out));
    forgetTagKeys(keys);
});

// @lesson -- red with two units of one word read as joined by nothing plain (pipeline/clearNames.ts, rewriteClearNames, plain): another's whole name
// in a word of such a script, its key on the row, lost the name of hers inside it. Beside it, her name goes and his stays, as in a spaced script.
test('another\'s whole name inside a word of a script that writes no space between words stays whole, a name of hers inside it; written against it, hers goes', async () => {
    const { keys, rewrite } = await rewriting(['\u949f\u5c9a', '\u7c7e\u5c71']);
    const others = ['\u949f\u5c9a\u6eaa', '\u53f6\u660e', '\u7c7e\u5c71\u6f84\u9999'].map((canonical) => erasureKey(keys, canonical));
    const texts = ['\u949f\u5c9a\u6eaa\u5728\u5317\u4eac\uff0c\u949f\u5c9a\u5728\u4e0a\u6d77\u3002', '\u949f\u5c9a\u53f6\u660e\u5728\u5317\u4eac\u3002', '\u7c7e\u5c71\u6f84\u9999\u3055\u3093\u3068\u7c7e\u5c71\u3055\u3093\u3002'];
    assert.deepEqual((await rewrite(texts, { others })).answer.texts.map((t) => t.text), ['\u949f\u5c9a\u6eaa\u5728\u5317\u4eac\uff0c[REDACTED]\u5728\u4e0a\u6d77\u3002', '[REDACTED]\u53f6\u660e\u5728\u5317\u4eac\u3002', '\u7c7e\u5c71\u6f84\u9999\u3055\u3093\u3068[REDACTED]\u3055\u3093\u3002']);
    assert.deepEqual((await rewrite(texts)).answer.texts.map((t) => t.text), ['[REDACTED]\u6eaa\u5728\u5317\u4eac\uff0c[REDACTED]\u5728\u4e0a\u6d77\u3002', '[REDACTED]\u53f6\u660e\u5728\u5317\u4eac\u3002', '[REDACTED]\u6f84\u9999\u3055\u3093\u3068[REDACTED]\u3055\u3093\u3002'],
        'the control: no other name read on the row');
    forgetTagKeys(keys);
});

// @lesson -- red with a word of such a script read whole (erasureText.ts, unitsOf): a name of hers of two words that the core's cut left in two texts,
// each word written against a word of a script that writes no space between words, stayed in both, at a space or a line's end alike. Red with the
// words beside a text cut at a word's edge (erasureText.ts, firstWords, lastWords): written against such a word past MOST_STRETCH_UNITS, it stayed.
test('a name of hers of two words cut between two texts goes from both, each word written against other letters of a script that writes no space between words, however long the word', async () => {
    const cases: ReadonlyArray<readonly [string, string, string, string, string]> = [
        ['\u62c5\u5f53\u306f', '\u7c7e\u5c71', '\u6f84\u9999', '\u3055\u3093\u3067\u3059\u3002', '\u7c7e\u5c71 \u6f84\u9999'],
        ['\u0e04\u0e38\u0e13', '\u0e27\u0e34\u0e20\u0e32', '\u0e27\u0e23\u0e34\u0e19\u0e17\u0e4c', '\u0e17\u0e33\u0e07\u0e32\u0e19\u0e17\u0e35\u0e48\u0e1a\u0e49\u0e32\u0e19', '\u0e27\u0e20\u0e32 \u0e27\u0e23\u0e19\u0e17'],
        ['\u8054\u7cfb\u4eba', '\u949f', '\u5c9a\u6eaa', '\u5728\u5317\u4eac\u5de5\u4f5c\u3002', '\u949f \u5c9a\u6eaa'],
    ];
    // What its words are written against, as it stands and run on past what the core cuts beside a text.
    const past = (word: string) => word.repeat(Math.ceil(MOST_STRETCH_UNITS / [...word].length));
    for (const [lead, given, rest, tail, canonical] of cases) {
        const { keys, rewrite } = await rewriting([canonical]);
        for (const [first, last] of [[lead, tail], [past(lead), past(tail)]]) {
            const [head, next] = [`${first}${given}`, `${rest}${last}`];
            for (const seam of [' ', '\n']) {
                const [beside, room] = [MOST_STRETCH_WORDS - 1, MOST_STRETCH_UNITS - 1 - seam.length];
                const { answer } = await rewrite([{ before: '', text: head, after: `${seam}${firstWords(next, beside, room).text}` }, { before: `${lastWords(head, beside, room).text}${seam}`, text: next, after: '' }]);
                assert.deepEqual(answer.texts.map((t) => t.text), [`${first}[REDACTED]`, `[REDACTED]${last}`], `${canonical}, ${JSON.stringify(seam)} between, ${[...head].length} code points before it`);
            }
        }
        forgetTagKeys(keys);
    }
});

// @lesson -- red with any edge of the bound inside a word of such a script taken away (pipeline/clearNames.ts, rewriteClearNames): a name of hers of
// MOST_STRETCH_WORDS units inside a word is read, and one of a unit more is not -- edged inside the word at either end or at both, the declared limit --;
// and a word of more units, which the model reads whole as one name (a clause), is read whole, as a word of a spaced script is.
test('inside a word of a script that writes no space between words a stretch of MOST_STRETCH_WORDS units is read and one more is not; a whole word of more is read', async () => {
    let next = 0x5000;
    const name = (units: number) => Array.from({ length: units }, () => String.fromCodePoint(next++)).join('');
    const [at, past, toEnd, fromStart, wholeWord] = [name(MOST_STRETCH_WORDS), name(MOST_STRETCH_WORDS + 1), name(MOST_STRETCH_WORDS + 1), name(MOST_STRETCH_WORDS + 1), name(MOST_STRETCH_WORDS + 2)];
    const { keys, rewrite } = await rewriting([at, past, toEnd, fromStart, wholeWord]);
    const texts = [`\u524d${at}\u5f8c`, `\u524d${past}\u5f8c`, `\u524d${toEnd}\u3002`, `${fromStart}\u5f8c`, `${wholeWord}\u3002`];
    assert.deepEqual((await rewrite(texts)).answer.texts.map((t) => t.text), ['\u524d[REDACTED]\u5f8c', `\u524d${past}\u5f8c`, `\u524d${toEnd}\u3002`, `${fromStart}\u5f8c`, '[REDACTED]\u3002']);
    forgetTagKeys(keys);
});

// @lesson -- red with no bound on a stretch's units inside a word of such a script (pipeline/clearNames.ts, rewriteClearNames): its stretches grow with
// the square of the word. A thousand characters of it yield to the questions some four hundred times, each every YIELD_MS of its work, as prose does.
test('a rewrite reads a script that writes no space between words in time linear in its length, and a thousand characters of it yield to the questions all along', async () => {
    const { keys, call, world } = await rewriting(['\u949f\u5c9a\u6eaa']);
    const hers = new Set([erasureKey(keys, '\u949f\u5c9a\u6eaa')]);
    const run = (text: string) => whole(rewrittenText(alone(text), keys, hers, new Set(), true));
    const ideographs = (length: number) => Array.from({ length }, (_, i) => String.fromCodePoint(0x4e00 + ((i * 7919) % 20_000))).join('');
    assertLinear('one word of ideographs', run, ideographs, 4_000, 4_000);
    let yields = 0;
    let t = 0;
    const deps = { custody: world.custody, clock: () => (t += YIELD_MS), yieldToQuestions: async () => { yields += 1; }, books: AT_REST.books };
    const text = `${ideographs(1_000)}\u949f\u5c9a\u6eaa`;
    const paced = await erasureRewrite(call([text], { unkeyed: true }), deps, live());
    assert.deepEqual(paced.answer, (await erasureRewrite(call([text], { unkeyed: true }), { custody: world.custody, ...AT_REST }, live())).answer, 'the same paced or not');
    assert.equal(paced.answer.texts[0]!.text, `${ideographs(1_000)}[REDACTED]`);
    assert.ok(yields >= 40, `${yields} yields in a thousand characters`);
    forgetTagKeys(keys);
});

/** Names of hers, each its canonical, and texts that write it against an elided article or a case ending through an apostrophe, as each is rewritten. */
const ELIDED: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string]>]> = [
    ['elvire sornac', [['Le dossier d\'Elvire Sornac est clos.', 'Le dossier d\'[REDACTED] est clos.'], ['Il a dit qu\u2019Elvire Sornac signera.', 'Il a dit qu\u2019[REDACTED] signera.']]],
    ['arnau vilaprim', [['He parlat amb l\'Arnau Vilaprim ahir.', 'He parlat amb l\'[REDACTED] ahir.']]],
    ['ilaria fennoli', [['La firma dell\'Ilaria Fennoli \u00e8 arrivata.', 'La firma dell\'[REDACTED] \u00e8 arrivata.']]],
    ['selin karavet', [['Selin Karavet\'in dosyas\u0131 kapand\u0131.', '[REDACTED]in dosyas\u0131 kapand\u0131.'], ['D\u00fcn Selin Karavet\u2019e yazd\u0131m.', 'D\u00fcn [REDACTED]e yazd\u0131m.']]],
];

// @lesson -- red with an apostrophe inside a word read as no edge of its units (packages/masker-wire, erasureText.ts, unitsOf): her name after an elided
// article or before a case ending, which the masker's model reads apart from it and its masking keys, stayed in clear, keyed and unkeyed alike.
test('a name of hers written against an elided article or a case ending through an apostrophe goes, keyed or not; one whose canonical runs across an apostrophe is read whole, and another\'s whole name so written stays', async () => {
    for (const [canonical, texts] of ELIDED) {
        const { keys, rewrite } = await rewriting([canonical]);
        for (const unkeyed of [false, true]) {
            const { answer } = await rewrite(texts.map(([text]) => text), { unkeyed });
            assert.deepEqual(answer.texts.map((t) => t.text), texts.map(([, out]) => out), `${canonical}${unkeyed ? ', no key of hers on the texts' : ''}`);
        }
        forgetTagKeys(keys);
    }
    const { keys, rewrite } = await rewriting(['ama ovarra', 'varra']);
    const texts = ['Ama O\'Varra signed; O\u2019Varra paid, and Varra left.'];
    assert.deepEqual((await rewrite(texts, { others: [erasureKey(keys, 'ovarra')] })).answer.texts.map((t) => t.text), ['[REDACTED] signed; O\u2019Varra paid, and [REDACTED] left.']);
    assert.deepEqual((await rewrite(texts)).answer.texts.map((t) => t.text), ['[REDACTED] signed; O\u2019[REDACTED] paid, and [REDACTED] left.'], 'the control: no other name read on the row');
    forgetTagKeys(keys);
});

// @lesson -- red with a Hangul syllable read as no unit (packages/masker-wire, erasureText.ts, UNSPACED): her name written against its particle, the
// ordinary writing of a name in Korean, stayed in clear, keyed and unkeyed alike, and only her name standing alone went.
test('a name of hers written against a Korean particle goes, keyed or not, as standing alone does; another\'s whole name so written stays whole, a name of hers inside it', async () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
        ['\uad89\uc11c\ud558\uac00 \uacc4\uc57d\uc11c\uc5d0 \uc11c\uba85\ud588\ub2e4.', '[REDACTED]\uac00 \uacc4\uc57d\uc11c\uc5d0 \uc11c\uba85\ud588\ub2e4.'],
        ['\uad89\uc11c\ud558\ub294 \uc11c\uc6b8\uc5d0 \uc0b0\ub2e4.', '[REDACTED]\ub294 \uc11c\uc6b8\uc5d0 \uc0b0\ub2e4.'],
        ['\uc5b4\uc81c \uad89\uc11c\ud558\ub97c \ub9cc\ub0ac\ub2e4.', '\uc5b4\uc81c [REDACTED]\ub97c \ub9cc\ub0ac\ub2e4.'],
        ['\uacc4\uc57d\uc740 \uad89\uc11c\ud558\uc758 \uac83\uc774\ub2e4.', '\uacc4\uc57d\uc740 [REDACTED]\uc758 \uac83\uc774\ub2e4.'],
        ['\uad89\uc11c\ud558 \uc528\uac00 \uc654\ub2e4.', '[REDACTED] \uc528\uac00 \uc654\ub2e4.'],
    ];
    {
        const { keys, rewrite } = await rewriting(['\uad89\uc11c\ud558']);
        for (const unkeyed of [false, true]) {
            const { answer } = await rewrite(cases.map(([text]) => text), { unkeyed });
            assert.deepEqual(answer.texts.map((t) => t.text), cases.map(([, out]) => out), unkeyed ? 'no key of hers on the texts' : 'her key on the texts');
        }
        forgetTagKeys(keys);
    }
    const { keys, rewrite } = await rewriting(['\uc11c\ud558']);
    const texts = ['\uad89\uc11c\ud558\uac00 \uc654\uace0 \uc11c\ud558\ub294 \uac14\ub2e4.'];
    assert.deepEqual((await rewrite(texts, { others: [erasureKey(keys, '\uad89\uc11c\ud558')] })).answer.texts.map((t) => t.text), ['\uad89\uc11c\ud558\uac00 \uc654\uace0 [REDACTED]\ub294 \uac14\ub2e4.']);
    assert.deepEqual((await rewrite(texts)).answer.texts.map((t) => t.text), ['\uad89[REDACTED]\uac00 \uc654\uace0 [REDACTED]\ub294 \uac14\ub2e4.'], 'the control: no other name read on the row');
    forgetTagKeys(keys);
});

/** Her name's canonical, with a space between its words or without, and texts that write it the other way and the same, as each is rewritten. */
const WRITINGS: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string]>]> = [
    ['\u7c7e\u5c71 \u6f84\u9999', [['\u7c7e\u5c71\u6f84\u9999\u3055\u3093\u306f\u6771\u4eac\u306b\u4f4f\u3093\u3067\u3044\u307e\u3059\u3002', '[REDACTED]\u3055\u3093\u306f\u6771\u4eac\u306b\u4f4f\u3093\u3067\u3044\u307e\u3059\u3002'], ['\u6c0f\u540d\uff1a\u7c7e\u5c71\u3000\u6f84\u9999', '\u6c0f\u540d\uff1a[REDACTED]'], ['\u62c5\u5f53 \u7c7e\u5c71 \u6f84\u9999', '\u62c5\u5f53 [REDACTED]']]],
    ['\u949f\u5c9a\u6eaa', [['\u8054\u7cfb\u4eba\uff1a\u949f \u5c9a\u6eaa', '\u8054\u7cfb\u4eba\uff1a[REDACTED]'], ['\u8d1f\u8d23\u4eba\u662f\u949f\u3000\u5c9a\u6eaa\u3002', '\u8d1f\u8d23\u4eba\u662f[REDACTED]\u3002'], ['\u949f\u5c9a\u6eaa\u5728\u5317\u4eac\u5de5\u4f5c\u3002', '[REDACTED]\u5728\u5317\u4eac\u5de5\u4f5c\u3002']]],
];

// @lesson -- red with a stretch's canonical or hers read only as written (pipeline/clearNames.ts, rewriteClearNames; tags/erasure.ts, erasureKeysOf): a
// name of a script that writes no space between words, written with a space in a form and without one in prose, is two canonicals, and her erasure
// leaves the writing her canonical does not hold, keyed and unkeyed alike.
test('a name of hers of a script that writes no space between words goes written with a space between its words, the ideographic one too, or without, whichever her canonical holds, keyed or not', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    for (const [canonical, texts] of WRITINGS) {
        const her = registered(world, keys, 'PERSON', canonical, world.epoch);
        const erasureKeys = erasureHandles({ workspace: WORKSPACE, roots: [world.root], identities: [her] }, { custody: world.custody }).answer.identities[0]!.erasureKeys;
        for (const unkeyed of [false, true]) {
            const call: ErasureRewriteCall = { workspace: WORKSPACE, roots: [world.root], erasureKeys, names: 1, others: [], unkeyed, texts: texts.map(([text]) => alone(text)), staged: null };
            const { answer } = await erasureRewrite(call, { custody: world.custody, ...AT_REST }, live());
            assert.deepEqual(answer.texts.map((t) => t.text), texts.map(([, out]) => out), `${canonical}${unkeyed ? ', no key of hers on the texts' : ''}`);
        }
    }
    // A space beside a letter of a spaced script joins nothing: such a name's keys are its canonical's and its padding key, as any name's.
    for (const canonical of ['avery \u949f\u5c9a\u6eaa', '\u949f\u5c9a\u6eaa avery', '\u949f\u5c9a\u6eaa 12']) {
        const her = registered(world, keys, 'PERSON', canonical, world.epoch);
        assert.deepEqual(erasureHandles({ workspace: WORKSPACE, roots: [world.root], identities: [her] }, { custody: world.custody }).answer.identities[0]!.erasureKeys,
            [erasureKey(keys, canonical), erasurePaddingKey(keys, her.id)].sort(), canonical);
    }
    forgetTagKeys(keys);
});

/**
 * Her name's canonical, and texts that write it with a soft hyphen or a hyphen at a line's end, of any script, as each is rewritten: a soft hyphen's writing hers,
 * her name written out on each line, also where her canonical reads the soft hyphen as a space, "Last, First" unturned as pipeline/8 read it, left where hers is turned;
 * a hyphen at a line's end read as written, a compound's: hers where her canonical is the compound, else left.
 */
const BROKEN: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string]>]> = [
    ['zelvian okoro', [['Signed: Zel-\nvian Okoro.', 'Signed: Zel-\nvian Okoro.'], ['Signed: Zel\u00ADvian Okoro.', 'Signed: [REDACTED].'],
        ['Signed: Zelvian Okoro.', 'Signed: [REDACTED].'], ['Signed: Zel\u00AD\nvian Okoro.', 'Signed: [REDACTED]\u00AD\n[REDACTED].'],
        ['Signed: Zel\u058A\nvian Okoro.', 'Signed: Zel\u058A\nvian Okoro.'], ['SIGNED: ZEL-\nVIAN OKORO.', 'SIGNED: ZEL-\nVIAN OKORO.']]],
    ['kessel marr', [['Signed: Kessel-\nMarr.', 'Signed: [REDACTED]-\n[REDACTED].'], ['Signed: Kessel-Marr.', 'Signed: [REDACTED].']]],
    ['zel vian okoro', [['Signed: Zel\u00ADvian Okoro.', 'Signed: [REDACTED].'], ['Signed: Zel-\nvian Okoro.', 'Signed: [REDACTED]-\n[REDACTED].']]],
    ['annamaria rossi', [['Signed: Annamaria Rossi.', 'Signed: [REDACTED].'], ['Signed: Anna-\nMaria Rossi.', 'Signed: Anna-\nMaria Rossi.']]],
    ['neris gal voro', [['Signed: Neris, Gal\u00ADvoro.', 'Signed: [REDACTED].']]],
    ['gal voro neris', [['Signed: Neris, Gal\u00ADvoro.', 'Signed: Neris, Gal\u00ADvoro.'], ['Signed: Neris, Gal voro.', 'Signed: [REDACTED].']]],
];

// @lesson -- red with a soft hyphen read only as taken out (pipeline/clearNames.ts, stretchesOf): an identity whose canonical reads one as a
// space keeps her name in clear; red with a hyphen at a line's end read as hyphenation (tags/normalize.ts, joinedAtLineEnds): "Zel-" before
// "vian Okoro", a compound's as written, goes at Zelvian Okoro's erasure, keyed and unkeyed alike; red with a soft hyphen read as a plain space
// (softHyphensApart): "Neris, Gal voro" turned, another's name goes at Gal Voro Neris's erasure.
test('a name of hers a soft hyphen breaks goes, whichever writing her canonical holds, the joined one or one reading it as a space; one a hyphen at a line\'s end breaks goes as written alone, where her canonical writes the compound', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    for (const [canonical, texts] of BROKEN) {
        const her = registered(world, keys, 'PERSON', canonical, world.epoch);
        const erasureKeys = erasureHandles({ workspace: WORKSPACE, roots: [world.root], identities: [her] }, { custody: world.custody }).answer.identities[0]!.erasureKeys;
        for (const unkeyed of [false, true]) {
            const call: ErasureRewriteCall = { workspace: WORKSPACE, roots: [world.root], erasureKeys, names: 1, others: [], unkeyed, texts: texts.map(([text]) => alone(text)), staged: null };
            const { answer } = await erasureRewrite(call, { custody: world.custody, ...AT_REST }, live());
            assert.deepEqual(answer.texts.map((t) => t.text), texts.map(([, out]) => out), `${canonical}${unkeyed ? ', no key of hers on the texts' : ''}`);
        }
    }
    forgetTagKeys(keys);
});

/**
 * Her canonical, the canonicals of the project's other names the erasure is handed, a text and what her erasure writes of it: a stretch a line's end
 * breaks at a hyphen, another's compound as written, stays, whatever names the erasure is handed; read as hers as written, it goes; one a soft hyphen
 * breaks goes read as hers with the soft hyphen a space, another's joined name handed or not, and as written where so it is no name handed.
 */
const CROSSED: ReadonlyArray<readonly [string, readonly string[], string, string]> = [
    ['annamaria neris', ['anna maria neris'], 'Signed: ANNA-\nMARIA NERIS.', 'Signed: ANNA-\nMARIA NERIS.'],
    ['anna maria neris', ['annamaria neris'], 'Signed: ANNA-\nMARIA NERIS.', 'Signed: [REDACTED]-\n[REDACTED].'],
    ['annamaria neris', [], 'Signed: ANNA-\nMARIA NERIS.', 'Signed: ANNA-\nMARIA NERIS.'],
    ['zelvian okoro', ['zel vian okoro'], 'Signed: Zel-\nvian Okoro.', 'Signed: Zel-\nvian Okoro.'],
    ['zel vian okoro', ['zelvian okoro'], 'Signed: Zel-\nvian Okoro.', 'Signed: [REDACTED]-\n[REDACTED].'],
    ['annamaria neris', ['anna maria neris'], 'Signed: ANNA\u00AD\nMARIA NERIS.', 'Signed: ANNA\u00AD\nMARIA NERIS.'],
    ['annamaria neris', [], 'Signed: ANNA\u00AD\nMARIA NERIS.', 'Signed: [REDACTED]\u00AD\n[REDACTED].'],
    ['anna maria neris', ['annamaria neris'], 'Signed: ANNA\u00AD\nMARIA NERIS.', 'Signed: [REDACTED]\u00AD\n[REDACTED].'],
    ['\u738b\u6653\u6885', ['\u738b \u6653\u6885'], 'Signed: \u738b\u00AD\u6653\u6885.', 'Signed: [REDACTED].'],
];

// @lesson -- red with a hyphen at a line's end read as hyphenation (pipeline/clearNames.ts, stretchesOf): Annamaria Neris's erasure writes
// [REDACTED] over Anna-Maria Neris's name in capitals broken at her own hyphen, which the masking gives Anna-Maria, and over one of no one's;
// red with a soft hyphen's writing read as written over another's name read as a space, or that reading unread by a part (othersRead): Annamaria's
// erasure, direct or staged, takes a writing the masking gives Anna Maria; red with that reading's keys but those as written: Wang Xiaomei's leaves
// her name so broken, one with its spaced writing; red with it read as written alone: Anna Maria's leaves hers.
test('her erasure leaves whole a stretch a line\'s end breaks at a hyphen, another\'s compound as written, keyed and unkeyed, the other names handed to it or staged; read as hers as written, it goes, and one a soft hyphen breaks read as hers with a space, or as written where so it is none of theirs', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const deps = { custody: world.custody, clock: () => 0, yieldToQuestions: async () => {}, books: createBooks(() => 0) };
    for (const [canonical, theirs, text, out] of CROSSED) {
        const her = registered(world, keys, 'PERSON', canonical, world.epoch);
        const erasureKeys = erasureHandles({ workspace: WORKSPACE, roots: [world.root], identities: [her] }, { custody: world.custody }).answer.identities[0]!.erasureKeys;
        const others = theirs.map((c) => erasureKey(keys, c));
        for (const unkeyed of [false, true]) {
            const call: ErasureRewriteCall = { workspace: WORKSPACE, roots: [world.root], erasureKeys, names: 1, others, unkeyed, texts: [alone(text)], staged: null };
            const { answer } = await erasureRewrite(call, deps, live());
            const operation = randomUUID();
            await erasureOthers({ workspace: WORKSPACE, operation, part: 0, roots: [world.root], texts: [alone(text)], keys: [] }, deps, live());
            await erasureOthers({ workspace: WORKSPACE, operation, part: 1, roots: [], texts: [], keys: others }, deps, live());
            const staged = await erasureRewrite({ ...call, others: [], texts: [], staged: { operation, parts: 1 } }, deps, live());
            const said = `${canonical} beside ${theirs.join(', ') || 'no other'}: ${JSON.stringify(text)}${unkeyed ? ', unkeyed' : ''}`;
            assert.deepEqual([answer.texts[0]!.text, staged.answer.texts[0]!.text], [out, out], said);
        }
    }
    forgetTagKeys(keys);
});

// @lesson -- red with a soft hyphen read only as taken out (pipeline/clearNames.ts): a name minted with one read as a space, "Last, First",
// stays in clear written with its sign or with a space; and with every writing read as hers: "Okoro, Zelvian", another canonical, goes.
test('a name minted with a soft hyphen read as a space, written "Last, First", goes where a text writes it with the sign or with a space, keyed and unkeyed, and not without the sign', async () => {
    const world = await sealedWorld();
    const keys = rootKeys(world);
    const her = registered(world, keys, 'PERSON', 'ok oro zelvian', world.epoch);
    const erasureKeys = erasureHandles({ workspace: WORKSPACE, roots: [world.root], identities: [her] }, { custody: world.custody }).answer.identities[0]!.erasureKeys;
    const texts = [['Signed: Ok\u00ADoro, Zelvian.', 'Signed: [REDACTED].'], ['Signed: Ok oro, Zelvian.', 'Signed: [REDACTED].'], ['Signed: Okoro, Zelvian.', 'Signed: Okoro, Zelvian.']] as const;
    for (const unkeyed of [false, true]) {
        const call: ErasureRewriteCall = { workspace: WORKSPACE, roots: [world.root], erasureKeys, names: 1, others: [], unkeyed, texts: texts.map(([text]) => alone(text)), staged: null };
        const { answer } = await erasureRewrite(call, { custody: world.custody, ...AT_REST }, live());
        assert.deepEqual(answer.texts.map((t) => t.text), texts.map(([, out]) => out), unkeyed ? 'unkeyed' : 'keyed');
    }
    forgetTagKeys(keys);
});

const NAMESPACE = 'a1b2c3d4e5f60718';
const FAMILY = { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: NAMESPACE };
/** Her identities, a name, a value and a URL's writing of hers; two others'; another's writing in place of hers, and one in place of another's. */
const [HER, HER_EMAIL, HER_WRITING, OTHER, OTHER_PLACE] = ['a1a1a1a1a1a1a1a1', 'a2a2a2a2a2a2a2a2', 'a3a3a3a3a3a3a3a3', 'b1b1b1b1b1b1b1b1', 'c1c1c1c1c1c1c1c1'];
const [WRITING_FOR_HER, WRITING_OTHERS] = ['0b0b0b0b0b0b0b0b', '0c0c0c0c0c0c0c0c'];
const bytes = (text: string) => decodeBase64url(text) as Uint8Array;

/**
 * A page's dictionary: her tag standing so often that her slots take a forms piece of their own, the others' few; each standing's occurrence,
 * with the type read there, another's name read two ways; three pairs; amounts and a date of birth and an address, hers among them, the same
 * counter of two types one hers and one not.
 */
const PAGE: FamilyDictionary = {
    tier3: [
        { type: 'AMOUNT', counter: 1, value: '$1,250.75' }, { type: 'AMOUNT', counter: 2, value: '$310.00' }, { type: 'AMOUNT', counter: 3, value: '$99.00' },
        { type: 'ADDRESS', counter: 1, value: '12 Quill Lane' }, { type: 'DOB', counter: 1, value: '1980-04-02' },
    ],
    forms: [
        ...Array.from({ length: 60 }, (_, k) => ({ id: HER, form: `Avery Quill of the ward ${k}` })), { id: HER_EMAIL, form: 'avery@quill.example' },
        { id: OTHER, form: 'Brannoc Velt' }, { id: OTHER, form: 'B. Velt' }, { id: OTHER_PLACE, form: 'Ashby Mills' }, { id: HER_WRITING, form: 'avery-quill' },
        { id: WRITING_FOR_HER, form: 'aquill' }, { id: WRITING_OTHERS, form: 'brannoc-velt' },
    ],
    occurrences: [
        ...Array.from({ length: 240 }, (_, k) => ({ id: HER, place: k % 60, linked: k >= 60, detected: 'PERSON' as const })), { id: HER_EMAIL, place: 0, linked: false, detected: null },
        { id: OTHER, place: 1, linked: true, detected: 'PERSON' }, { id: OTHER, place: 0, linked: false, detected: 'ORGANIZATION' },
        { id: OTHER_PLACE, place: 0, linked: false, detected: 'LOCATION' }, { id: HER_WRITING, place: 0, linked: false, detected: 'PERSON' },
        { id: WRITING_FOR_HER, place: 0, linked: false, detected: 'PERSON' }, { id: WRITING_OTHERS, place: 0, linked: false, detected: 'PERSON' },
    ],
    urlWritings: [{ writing: HER_WRITING, inPlaceOf: OTHER }, { writing: WRITING_FOR_HER, inPlaceOf: HER }, { writing: WRITING_OTHERS, inPlaceOf: OTHER }],
};
/** The type of each id's tag on the page. */
const TYPE_OF: Readonly<Record<string, Tier12Type>> = {
    [HER]: 'PERSON', [HER_EMAIL]: 'EMAIL', [HER_WRITING]: 'PERSON', [OTHER]: 'PERSON', [OTHER_PLACE]: 'LOCATION', [WRITING_FOR_HER]: 'PERSON', [WRITING_OTHERS]: 'PERSON',
};
/** The page's shape, as its masked text shows it: a tag where each occurrence stands, then each Tier 3 value's. */
const PAGE_SHAPE = shapeOf([[...PAGE.occurrences!.map((o) => `[${TYPE_OF[o.id]}_${o.id}]`), ...PAGE.tier3.map((v) => `[${v.type}_${NAMESPACE}_${v.counter}]`)].join(' ')], NAMESPACE, true);

/** A write's page sealed under the Space's epoch 0, that epoch rotated by hand, and the erasure's reseal of it: her ids, her amount, her date of birth. */
function written(world: World, page: FamilyDictionary = PAGE, shape: WriteShape = PAGE_SHAPE) {
    const key = world.custody.openEpochKey(WORKSPACE, SPACE, world.epoch, 'decrypt');
    const pieces = sealFamilyDictionary(key, 0, FAMILY, page, shape, random);
    const rotated = rotateEpochByHand(world.material.wrapKeys[0]!, world.epoch);
    const call: ErasureResealCall = {
        workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: NAMESPACE, currentEpoch: 1, from: [rotated.retired], to: [rotated.current],
        dictionary: pieces.map((piece) => encodeBase64url(piece)), identities: [HER, HER_EMAIL, HER_WRITING], tier3: [{ type: 'AMOUNT', counter: 2 }, { type: 'DOB', counter: 1 }],
        again: [],
    };
    return { key, pieces, rotated, call, reopen: (dictionary: readonly string[]) => openFamilyDictionary(world.custody.openEpochKey(WORKSPACE, SPACE, rotated.current, 'decrypt'), FAMILY, dictionary.map(bytes)) };
}

/** Her entries' rooms on the page: her writing's and her name's, of a person, by their standings, then her e-mail's. */
const ROOMS = [{ type: 'PERSON', stands: 1 }, { type: 'PERSON', stands: 240 }, { type: 'EMAIL', stands: 1 }] as const;

test('a reseal takes her surfaces, her occurrences, every pair either id of which is hers and her values out of a write\'s dictionary, each entry of hers a room and each value a hole, and leaves the others\' as they opened, under the current epoch', async () => {
    const world = await sealedWorld();
    const { key, pieces, call, reopen } = written(world);
    const { answer, counts } = erasureReseal(call, { custody: world.custody, random });
    assert.equal(answer.epoch, 1);
    answer.dictionary.forEach((piece) => assert.equal(blobEpoch(bytes(piece)), 1));
    const opened = reopen(answer.dictionary);
    const mine = new Set(call.identities);
    assert.deepEqual([...new Set([...opened.forms.map((f) => f.id), ...(opened.occurrences ?? []).map((o) => o.id), ...(opened.urlWritings ?? []).flatMap((u) => [u.writing, u.inPlaceOf]),
        ...opened.shape.names.map((n) => n.id)])].filter((id) => mine.has(id)), [], 'her ids in no run and in no entry');
    const before = openFamilyDictionary(key, FAMILY, pieces);
    assert.deepEqual(opened, {
        tier3: before.tier3.filter((v) => !(v.type === 'AMOUNT' && v.counter === 2) && v.type !== 'DOB'),
        forms: before.forms.filter((f) => !mine.has(f.id)),
        occurrences: before.occurrences!.filter((o) => !mine.has(o.id)),
        urlWritings: [{ writing: WRITING_OTHERS, inPlaceOf: OTHER }],
        shape: { ...before.shape, names: before.shape.names.filter((n) => !mine.has(n.id)), rooms: ROOMS },
    }, 'the others\' surfaces, occurrences, pairs and values, as they opened, her entries rooms of their types and standings');
    assert.deepEqual(opened.occurrences!.map((o) => [o.id, o.detected]), [[WRITING_FOR_HER, 'PERSON'], [WRITING_OTHERS, 'PERSON'], [OTHER, 'PERSON'], [OTHER, 'ORGANIZATION'],
        [OTHER_PLACE, 'LOCATION']], 'the type each of the others\' occurrences was read as, kept');
    assert.deepEqual(opened.tier3.map((v) => `${v.type} ${v.counter}`), ['AMOUNT 1', 'AMOUNT 3', 'ADDRESS 1'], 'a hole where her amount stood; the same counter of another type kept');
    // Her slots left none, the dictionary as wide as its masked text makes it: no length tells her share of it.
    assert.ok(pieces.length > 2, `her slots, a forms piece of their own: ${pieces.length}`);
    assert.deepEqual(answer.dictionary.map((piece) => bytes(piece).length), pieces.map((piece) => piece.length), 'the same pieces, each of the same length');
    assert.deepEqual(counts, { identities: 3, forms: 62, tier3: 2, pieces: answer.dictionary.length });
    assert.throws(() => openFamilyDictionary(key, FAMILY, answer.dictionary.map(bytes)), /material_unauthentic/, 'the old key opens none of it');
});

// @lesson -- red with a value given again under a counter of the shape (erasure.ts, givenAgain, past its last), or not given again, or its old
// counter kept: another person's value that a tag of hers shares would stand under her tag, or under a counter a client may hold of another value.
test('a reseal gives each value asked again under a new counter of its type past the shape\'s last, in the order asked, its old counter a hole', async () => {
    const world = await sealedWorld();
    const { call, reopen } = written(world);
    const amounts = PAGE.tier3.filter((v) => v.type === 'AMOUNT');
    const last = PAGE_SHAPE.tier3.find((run) => run.type === 'AMOUNT')!.last;
    const asked = [{ type: 'AMOUNT', counter: amounts[1]!.counter }, { type: 'AMOUNT', counter: amounts[0]!.counter }] as const;
    const { answer } = erasureReseal({ ...call, identities: [], tier3: [...asked], again: [...asked] }, { custody: world.custody, random });
    assert.deepEqual(answer.given, [`[AMOUNT_${NAMESPACE}_${last + 1}]`, `[AMOUNT_${NAMESPACE}_${last + 2}]`]);
    const opened = reopen(answer.dictionary);
    const valueAt = (counter: number) => opened.tier3.find((v) => v.type === 'AMOUNT' && v.counter === counter)?.value;
    assert.deepEqual([valueAt(last + 1), valueAt(last + 2)], [amounts[1]!.value, amounts[0]!.value], 'each value under its new counter');
    assert.deepEqual([valueAt(amounts[0]!.counter), valueAt(amounts[1]!.counter)], [undefined, undefined], 'its old counters holes');
    assert.equal(opened.shape.tier3.find((run) => run.type === 'AMOUNT')!.last, last + 2);
    assert.equal(codeOf(() => erasureReseal({ ...call, again: [{ type: 'AMOUNT', counter: last + 7 }] }, { custody: world.custody, random })), 'payload_invalid',
        'a value it does not hold');
});

test('a reseal asked again on its own answer answers a dictionary that opens to the same content; one that names nothing of the write keeps it whole', async () => {
    const world = await sealedWorld();
    const { call, rotated, reopen, key, pieces } = written(world);
    const first = erasureReseal(call, { custody: world.custody, random }).answer;
    const again = erasureReseal({ ...call, from: [rotated.current], dictionary: first.dictionary }, { custody: world.custody, random });
    assert.deepEqual(reopen(again.answer.dictionary), reopen(first.dictionary));
    assert.deepEqual([again.counts.forms, again.counts.tier3], [0, 0], 'nothing of hers left to take');
    const nothing = erasureReseal({ ...call, identities: ['d1d1d1d1d1d1d1d1'], tier3: [{ type: 'ADDRESS', counter: 9 }] }, { custody: world.custody, random });
    assert.deepEqual(reopen(nothing.answer.dictionary), openFamilyDictionary(key, FAMILY, pieces), 'an id and a value the write does not hold: no change but the epoch');
    // A write with no registry and no value, as a derived write's: its forms alone, hers out.
    const shape = shapeOf([`[PERSON_${HER}] met [PERSON_${OTHER}].`], NAMESPACE, false);
    const derived = written(world, { tier3: [], forms: [{ id: HER, form: 'Avery Quill' }, { id: OTHER, form: 'Brannoc Velt' }] }, shape);
    assert.deepEqual(derived.reopen(erasureReseal(derived.call, { custody: world.custody, random }).answer.dictionary), {
        tier3: [], forms: [{ id: OTHER, form: 'Brannoc Velt' }], shape: { ...shape, names: [{ id: OTHER, type: 'PERSON', stands: 1 }], rooms: [{ type: 'PERSON', stands: 1 }] },
    });
});

/** Every byte of a write's contents under `key`, as its pieces hold them: its forms' pieces, then its values'. */
function contents(key: Uint8Array, blobs: readonly Uint8Array[]): Buffer {
    const count = blobs.length;
    const first = openContent(key, OBJECT_KIND.familyForms, FAMILY, blobs[0]!, { number: 1, count });
    return Buffer.concat(blobs.map((blob, i) => (i === 0 ? first
        : openContent(key, i < (first[1] as number) ? OBJECT_KIND.familyForms : OBJECT_KIND.familyDictionary, FAMILY, blob, { number: i + 1, count }))));
}

// @lesson -- red with a reseal that seals her entries again under her ids, or drops the rooms an erasure before it left (calls/erasure.ts,
// erasureReseal; codec/content.ts, withRooms), or that cannot seal another's form or value held too_long: her ids read again under the new
// key, a write shorter after a second person's erasure, or another's write lost to her erasure.
test('@lesson a reseal leaves none of her ids in the write opened whole under the new key, in a field or a byte: each entry of hers a room of its type and standings, in their order, her form past its cap and its marks gone; another\'s form, its marks, and amount at 4, 64, 65 and 350 bytes as they opened; one count and one length whatever they hold; another\'s erasure after hers, her rooms kept and his beside them in their order, every piece of its length', async () => {
    const seen: unknown[] = [];
    for (const n of [4, 64, 65, 350]) {
        const world = await sealedWorld();
        const other: HeldForm = { id: OTHER, form: `K. ${'V'.repeat(n - 3)}`, ...(n > 64 ? { short: [0] } : {}) };
        const page: FamilyDictionary = {
            ...PAGE,
            forms: PAGE.forms.map((f, k) => (f.id === OTHER && f.form === 'B. Velt' ? other : k === 0 ? { id: HER, form: `${'A. Quill of the ward '.repeat(4)}0`, short: [0] } : f)),
            tier3: PAGE.tier3.map((v) => (v.type === 'AMOUNT' && v.counter === 1 ? { ...v, value: '7'.repeat(n) } : v)),
        };
        const { key, pieces, rotated, call, reopen } = written(world, page);
        const { answer, counts } = erasureReseal(call, { custody: world.custody, random });
        const read = reopen(answer.dictionary);
        const before = contents(key, pieces);
        const after = contents(world.custody.openEpochKey(WORKSPACE, SPACE, rotated.current, 'decrypt'), answer.dictionary.map(bytes));
        for (const id of call.identities) {
            assert.ok(before.includes(Buffer.from(id, 'hex')), `the control: ${id} in a byte of the write as it opened`);
            assert.ok(!JSON.stringify(read).includes(id), `${id} in no field`);
            assert.ok(!after.includes(Buffer.from(id, 'hex')), `${id} in no byte`);
        }
        const opened = openFamilyDictionary(key, FAMILY, pieces);
        assert.deepEqual(read.shape, { ...opened.shape, names: opened.shape.names.filter((x) => !call.identities.includes(x.id)), rooms: ROOMS }, `${n}: her entries rooms`);
        assert.deepEqual(read.forms.filter((f) => f.id === OTHER), [{ id: OTHER, form: 'Brannoc Velt' }, n > 64 ? { id: OTHER, form: null, short: [0] } : other], `${n}: another's forms`);
        assert.equal(read.tier3.find((v) => v.type === 'AMOUNT' && v.counter === 1)?.value, n > 64 ? null : '7'.repeat(n), `${n}: another's amount`);
        assert.deepEqual(answer.dictionary.map((piece) => bytes(piece).length), pieces.map((piece) => piece.length), `${n}: every piece of its length`);
        const next = erasureReseal({ ...call, from: [rotated.current], dictionary: answer.dictionary, identities: [OTHER] }, { custody: world.custody, random }).answer;
        const again = reopen(next.dictionary);
        assert.deepEqual([again.shape.names.some((x) => x.id === OTHER), again.shape.rooms],
            [false, [{ type: 'PERSON', stands: 1 }, { type: 'PERSON', stands: 2 }, { type: 'PERSON', stands: 240 }, { type: 'EMAIL', stands: 1 }]], `${n}: her rooms and his`);
        assert.deepEqual(next.dictionary.map((piece) => bytes(piece).length), pieces.map((piece) => piece.length), `${n}: every piece of its length after his erasure`);
        seen.push({ counts, lengths: pieces.map((piece) => piece.length) });
    }
    for (const s of seen) assert.deepEqual(s, seen[0], 'one count and one length whatever another\'s form and amount hold');
});

test('each refusal of a reseal is epoch.reseal\'s, by its code and in its order: the scope and the epoch before any key, the wraps, the epoch, the material', async () => {
    const world = await sealedWorld();
    const { call, rotated, pieces } = written(world);
    const otherSpace = world.custody.mintSpaceEpochKey(WORKSPACE, 'space_hr');
    const cases: ReadonlyArray<readonly [string, string, ErasureResealCall]> = [
        ['a material of another Space than its wraps\'', 'material_scope_mismatch', { ...call, space: 'space_hr' }],
        ['`to` a wrap whose row names another Space', 'material_scope_mismatch', { ...call, to: [otherSpace] }],
        ['no epoch in the core\'s hand', 'epoch_context_missing', { ...call, currentEpoch: undefined }],
        ['no wrap of `from` the masker holds', 'wrap_key_unknown', { ...call, from: [] }],
        ['a wrap of another Space, relabelled to this one', 'wrap_unopenable', { ...call, from: [{ ...otherSpace, space: SPACE }] }],
        ['a wrap of this Space under a workspace not its own', 'wrap_unopenable', { ...call, workspace: 'prj_b' }],
        ['a root brought as an epoch key', 'wrap_malformed', { ...call, from: [{ ...world.root, space: SPACE }] }],
        ['towards a retired wrap', 'epoch_retired', { ...call, to: [rotated.retired] }],
        ['towards another epoch than the current', 'epoch_not_current', { ...call, currentEpoch: 2 }],
        ['backwards', 'epoch_rollback', { ...call, currentEpoch: 0, from: [rotated.current], to: [world.epoch] }],
        ['a piece of another epoch than the source', 'material_unauthentic', { ...call, from: [rotated.current], to: [rotated.current] }],
        ['a piece taken away', 'material_unauthentic', { ...call, dictionary: call.dictionary.slice(1) }],
        ['two pieces swapped', 'material_unauthentic', { ...call, dictionary: [...call.dictionary].reverse() }],
        ['another write\'s namespace', 'material_unauthentic', { ...call, namespace: 'f'.repeat(16) }],
        ['a piece of no base64url', 'material_unauthentic', { ...call, dictionary: ['***', ...call.dictionary.slice(1)] }],
        ['a piece cut short', 'material_unauthentic', { ...call, dictionary: [encodeBase64url(pieces[0]!.subarray(0, 40)), ...call.dictionary.slice(1)] }],
    ];
    for (const [name, code, wrong] of cases) assert.equal(codeOf(() => erasureReseal(wrong, { custody: world.custody, random })), code, name);
    assert.equal(codeOf(() => erasureReseal(call, { custody: world.custody, random })), 'answered', 'the control: the call they all change');
    for (const before of cases.slice(0, 3)) {
        const opened: string[] = [];
        codeOf(() => erasureReseal(before[2], { custody: told(world.custody, opened), random }));
        assert.deepEqual(opened, [], `${before[0]}: before any key`);
    }
    assert.equal(erasureReseal.length, 2, 'its call and its custody: there is no model in what it takes');
});

test('a forgetting ends every session of its workspace, their caches with them, and counts them; another workspace\'s sessions stay; asked again, none', () => {
    const sessions = createSessions(() => 0);
    const take = (workspace: string, space: string, id: string) => sessions.take(workspace, space, { id: id.repeat(32), erasureMark: 0 });
    const ended = take(WORKSPACE, SPACE, 'a');
    take(WORKSPACE, 'space_hr', 'b');
    const kept = take('prj_other', SPACE, 'a');
    assert.equal(sessions.size, 3);
    assert.deepEqual(erasureForget({ workspace: WORKSPACE }, { sessions }), { answer: { sessions: 2 }, counts: { sessions: 2 } });
    assert.equal(sessions.size, 1, 'the other workspace\'s session alone');
    assert.equal(take('prj_other', SPACE, 'a'), kept, 'its cache the one it held');
    assert.notEqual(take(WORKSPACE, SPACE, 'a'), ended, 'a page after it takes a new cache, never the one it ended');
    assert.deepEqual(erasureForget({ workspace: WORKSPACE }, { sessions }).answer, { sessions: 1 }, 'the session taken since, ended in its turn');
    assert.deepEqual(erasureForget({ workspace: WORKSPACE }, { sessions }).answer, { sessions: 0 }, 'none left: no failure');
});
