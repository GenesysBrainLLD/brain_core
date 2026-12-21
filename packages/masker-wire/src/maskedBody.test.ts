// The masked body both doors build from a masking (maskedIngestBody): a page's keys of names left in clear, its Tier 3 marks, its
// vocabulary's entries and its URL writings travel in its source, each list only when it holds something, so that an answer without them
// gives the body it always gave; a write's replacement beside it, and the word the masker reads of it in the core's 202 and in the job an
// admission names. Pure: TEST values.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VERSION_MOST, isReplaces } from './completion.ts';
import { isEdgeAdmitAnswer, isEdgeEnqueued, maskedIngestBody, type MaskedAnswer } from './edge.ts';
import { isIngestMaskAnswer } from './index.ts';

const NS = '0123456789abcdef';
const ANSWER: MaskedAnswer = {
    masked: `TEST paid [AMOUNT_${NS}_1].`, namespace: NS, anchors: [], mentionLookup: [], urlWritings: [], identities: [], dictionary: ['TESTpiece'], values: [],
    erasureKeys: [], pieceKeys: [], tier3Tags: [], epoch: 0, maskedBy: '{"schema":"gbtag/1"}', fingerprint: 'f'.repeat(64), redactedLarge: 0,
    request: { memoryId: '0'.repeat(32) }, vocabulary: { entries: [] }, uncountedEntries: [],
};

test('@lesson a masking\'s keys and marks reach the masked body\'s source, each mark rebuilt to its members, a fact\'s the value it copies among them; an answer without them gives the body without them, byte for byte', () => {
    const erasureKeys = [`ek1_${'e'.repeat(64)}`];
    const pieceKeys = [`ec1_${'d'.repeat(64)}`, `ec1_${'c'.repeat(64)}`];
    const mark = { tag: `[AMOUNT_${NS}_1]`, personal: false, extra: 'TEST' };
    const copy = { tag: `[DOB_${NS}_2]`, personal: true, copies: '[DOB_fedcba9876543210_7]', extra: 'TEST' };
    const body = maskedIngestBody({ ...ANSWER, erasureKeys, pieceKeys, tier3Tags: [mark, copy] });
    const source = body.source as Record<string, unknown>;
    assert.deepEqual(source.erasureKeys, erasureKeys);
    assert.deepEqual(source.pieceKeys, pieceKeys);
    assert.deepEqual(source.tier3Tags, [{ tag: mark.tag, personal: false }, { tag: copy.tag, personal: true, copies: copy.copies }],
        'a member the mark does not declare is not carried, the value a copy copies is');
    // The positive control of the shape below: the same answer, its lists empty.
    assert.equal(JSON.stringify(maskedIngestBody(ANSWER)), `{"source":{"type":"text","content":"TEST paid [AMOUNT_${NS}_1].","memoryId":"${'0'.repeat(32)}",`
        + `"entityAnchors":[],"epoch":0},"sealed":{"identities":[],"namespace":"${NS}","dictionary":["TESTpiece"],"values":[],"epoch":0,`
        + `"maskedBy":"{\\"schema\\":\\"gbtag/1\\"}","fingerprint":"${'f'.repeat(64)}","redactedLarge":0}}`);
    assert.deepEqual(Object.keys(maskedIngestBody({ ...ANSWER, pieceKeys }).source as object), ['type', 'content', 'memoryId', 'entityAnchors', 'epoch', 'pieceKeys'], 'one list, one member');
});

test('@lesson a masking\'s vocabulary reaches the masked body\'s source as its entries, in the answer\'s order, its ids left to the core; none, and no member', () => {
    const entries = ['1TESTaaaaaaaaaaaaaaaa', '2TESTbbbbbbbbbbbbbbbb', '3TESTcccccccccccccccc'];
    const answer = { ...ANSWER, vocabulary: { entries, ids: ['0123456789abcdef'] } };
    const source = maskedIngestBody(answer).source as Record<string, unknown>;
    assert.deepEqual(source.vocabulary, entries);
    assert.ok(!JSON.stringify(maskedIngestBody(answer)).includes('0123456789abcdef"]'), 'no id of the answer\'s is carried');
    assert.ok(!Object.hasOwn(maskedIngestBody(ANSWER).source as object, 'vocabulary'), 'an answer of no entry gives no member');
});

// @lesson -- red with the mapper that carries no uncounted entry (edge.ts, maskedIngestBody): a page's long word reaches its held job with
// no entry, and its unit, read as a later call's source, vouches for none of it.
test('@lesson a masking\'s entries of the words past a phrase\'s bound reach the masked body\'s source apart, as `uncounted`, beside its vocabulary; none, and no member', () => {
    const entries = ['1TESTaaaaaaaaaaaaaaaa', '2TESTbbbbbbbbbbbbbbbb'];
    const uncounted = ['1TESTdddddddddddddddd'];
    const source = maskedIngestBody({ ...ANSWER, vocabulary: { entries }, uncountedEntries: uncounted }).source as Record<string, unknown>;
    assert.deepEqual([source.vocabulary, source.uncounted], [entries, uncounted], 'each list as the answer holds it, apart');
    assert.ok(!Object.hasOwn(maskedIngestBody({ ...ANSWER, vocabulary: { entries } }).source as object, 'uncounted'), 'an answer of none gives no member');
});

// @lesson -- red with the mapper that carries no URL writing (edge.ts, maskedIngestBody): a page's pairs never reach its held job, and an
// erasure of a person has no way to the writing her URL took.
test('@lesson a masking\'s URL writings reach the masked body\'s source as `urlWritingsV1`, after its lookup pairs, each pair rebuilt to its two ids in the answer\'s order; none, and no member', () => {
    const writings = [{ writing: '0123456789abcdef', inPlaceOf: 'fedcba9876543210' }, { writing: '0123456789abcdef', inPlaceOf: 'ffffffffffffffff', canonical: 'TEST' }];
    const pair = { key: `ml1_${'a'.repeat(64)}`, id: 'fedcba9876543210', component: 'first', version: 1 };
    const source = maskedIngestBody({ ...ANSWER, mentionLookup: [pair], urlWritings: writings }).source as Record<string, unknown>;
    assert.deepEqual(source.urlWritingsV1, [writings[0], { writing: '0123456789abcdef', inPlaceOf: 'ffffffffffffffff' }], 'a member the pair does not declare is not carried');
    assert.deepEqual(Object.keys(source), ['type', 'content', 'memoryId', 'entityAnchors', 'epoch', 'mentionLookupV1', 'urlWritingsV1']);
    assert.ok(!Object.hasOwn(maskedIngestBody(ANSWER).source as object, 'urlWritingsV1'), 'an answer of none gives no member');
});

// @lesson -- red with the mapper that carries no replacement (edge.ts, maskedIngestBody), or a reader of the request that takes one of no
// form or one beside a page's metadata (index.ts, isWireRequest; completion.ts, isReplaces): the core bound nothing, or read a page as a memory.
test('@lesson a write\'s replacement reaches the masked body beside its source, as its request names it; none, and no member; the request\'s reader takes it of its form alone, never beside a page', () => {
    const replaces = { document: `doc_${'a'.repeat(32)}`, because: 'wrong' as const, version: 2 };
    const body = maskedIngestBody({ ...ANSWER, request: { memoryId: '0'.repeat(32), replaces } });
    assert.deepEqual(body.replaces, replaces);
    assert.ok(!Object.hasOwn(maskedIngestBody(ANSWER), 'replaces'), 'an answer of none gives no member');
    const formed = [
        replaces, { document: replaces.document, because: 'changed' }, { ...replaces, version: VERSION_MOST },
    ];
    const unformed = [
        null, [], { document: replaces.document }, { because: 'changed' }, { ...replaces, document: `doc_${'A'.repeat(32)}` }, { ...replaces, document: `mem_${'a'.repeat(32)}` },
        { ...replaces, document: [replaces.document] }, { ...replaces, because: 'outdated' }, { ...replaces, version: 0 }, { ...replaces, version: 1.5 },
        { ...replaces, version: VERSION_MOST + 1 }, { ...replaces, version: '2' }, { ...replaces, reason: 'TEST' },
    ];
    assert.deepEqual([formed.map(isReplaces), unformed.map(isReplaces)], [formed.map(() => true), unformed.map(() => false)]);
    const request = (r: Readonly<Record<string, unknown>>) => isIngestMaskAnswer({ ...ANSWER, vocabulary: { entries: [], ids: [] }, idempotencyKeyDigest: 'd'.repeat(64), request: r });
    assert.equal(request({ memoryId: '0'.repeat(32) }), true, 'the control: the answer read whole');
    assert.deepEqual([request({ memoryId: '0'.repeat(32), replaces }), request({ memoryId: '0'.repeat(32), replaces, metadata: { sourceDoc: 'pdf_0123456789abcdef' } }),
        request({ memoryId: '0'.repeat(32), replaces: { ...replaces, version: 0 } })], [true, false, false]);
});

// @lesson -- red with the mapper that carries no zone (edge.ts, maskedIngestBody): the core read a write's zone as none; red with the request's
// reader taking a zone past its bounds (index.ts, isWireRequest): an answer the core reads with a zone no speaker is in.
test('@lesson a write\'s zone reaches the masked body\'s writing as its request names it, beside its speaker or alone; none, and no member; the request\'s reader takes it within its bounds alone', () => {
    const written = (request: Readonly<Record<string, unknown>>) => maskedIngestBody({ ...ANSWER, request: { memoryId: '0'.repeat(32), ...request } }).writing;
    assert.deepEqual([written({ zone: -480 }), written({ speaker: 'agent', zone: 840 }), written({ speaker: 'agent' })], [{ zone: -480 }, { speaker: 'agent', zone: 840 }, { speaker: 'agent' }]);
    assert.equal(written({}), undefined, 'an answer of none gives no member');
    const request = (r: Readonly<Record<string, unknown>>) => isIngestMaskAnswer({ ...ANSWER, vocabulary: { entries: [], ids: [] }, idempotencyKeyDigest: 'd'.repeat(64), request: r });
    assert.deepEqual([-720, 0, 540, 840].map((zone) => request({ memoryId: '0'.repeat(32), zone })), [true, true, true, true], 'within its bounds');
    assert.deepEqual([841, -721, 540.5, '540', null].map((zone) => request({ memoryId: '0'.repeat(32), zone })), [false, false, false, false, false], 'past them, a fraction or no number');
});

// @lesson -- red with the masker's reader of the core's 202, or of the job an admission names, taking another word of a replacement (edge.ts,
// isEdgeEnqueued, isEdgeAdmitAnswer): the edge answered its client, or a retry from the admission alone, with a word no write says.
test('@lesson the core\'s 202 and the job an admission names, as the masker reads them, say a replacement bound or unbound, or none; another word, or null, is no answer it reads', () => {
    const job = { jobId: `job_${'a'.repeat(32)}`, requestFingerprint: 'f'.repeat(64), state: 'queued', documentId: `doc_${'b'.repeat(32)}`, version: 1 };
    const enqueued = { status: 'Accepted', repeated: false, ...job };
    const admission = { subject: 'TEST-subject', ticket: 'TEST-ticket', ticketExpiresAt: 1, currentEpoch: 0, roots: [], epochKeys: [], knownIdentities: [],
        vetoes: { past: false, pairs: [] }, registryGeneration: 0, profile: { version: 0, off: [] }, limits: null, host: null };
    const said: ReadonlyArray<Readonly<Record<string, unknown>>> = [{}, { replacement: 'bound' }, { replacement: 'unbound' }];
    const unsaid = ['maybe', 'Bound', null, true].map((replacement) => ({ replacement }));
    const read = (reader: (value: Readonly<Record<string, unknown>>) => boolean) => [said.map(reader), unsaid.map(reader)];
    const readings = [[true, true, true], [false, false, false, false]];
    assert.deepEqual(read((r) => isEdgeEnqueued({ ...enqueued, ...r })), readings, 'the 202');
    assert.deepEqual(read((r) => isEdgeAdmitAnswer({ ...admission, job: { ...job, ...r } })), readings, 'the admission\'s job');
    assert.equal(isEdgeAdmitAnswer({ ...admission, job: null }), true, 'the control: an admission that names no job');
});

// @lesson -- red with an answer's identity read with word keys of no grammar or of another number, or with any on an identity no person's
// name is (index.ts, isIdentity; wordKeys.ts): the core kept them, a question read another word as the person's, or they told her words' count.
test('@lesson an answer\'s identity carries word keys as a person\'s name alone, eight of their grammar, each once; any other, no answer', () => {
    const key = (n: number) => `mw1_${n.toString(16).padStart(64, '0')}`;
    const keys = (n: number) => Array.from({ length: n }, (_, k) => key(k));
    const identity = { id: 'a'.repeat(16), class: 'name', type: 'PERSON', commitment: 'a'.repeat(64) };
    const answered = (i: unknown) => isIngestMaskAnswer({ ...ANSWER, vocabulary: { entries: [], ids: [] }, idempotencyKeyDigest: 'd'.repeat(64), identities: [i] });
    assert.deepEqual([answered(identity), answered({ ...identity, words: keys(8) })], [true, true]);
    const others = [{ ...identity, type: 'ORGANIZATION', words: keys(8) }, { ...identity, class: 'email', type: 'EMAIL', words: keys(8) }, { ...identity, words: [] },
        { ...identity, words: keys(2) }, { ...identity, words: [...keys(7), key(1)] }, { ...identity, words: keys(9) }, { ...identity, words: [...keys(7), `ml1_${'0'.repeat(64)}`] },
        { ...identity, words: key(1) }];
    assert.deepEqual(others.map(answered), others.map(() => false));
});
