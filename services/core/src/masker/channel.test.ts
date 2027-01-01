// The channel core -> masker, on mTLS, against a server of the suite's: what it hands on is an answer of the wire's shape or one of its two errors.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import {
    BUDGET_HEADER, ERASURE_KEY as WIRE_ERASURE_KEY, FULL_BUDGET_HEADER, KEPT_CANONICAL_BYTES, MASKER_PATHS, MAX_DICTIONARY_PIECES, MAX_ERASURE_IDENTITIES, PAYLOAD_ISSUES, PIECE_KEY as WIRE_PIECE_KEY, RECORD_ISSUES, SERVICE_IDENTITY, type CompletionRequest, type CompletionStep,
    type ComputeAnswer, type ComputeRequest, type DerivedMaskAnswer, type DerivedMaskRequest, type EpochResealRequest,
    type ErasureForgetRequest, type ErasureHandlesAnswer, type ErasureHandlesRequest, type ErasureKeepAnswer, type ErasureKeepPartRequest, type ErasureKeepRequest, type ErasureResealRequest, type ErasureRewriteAnswer,
    type ErasureOthersRequest, type ErasureRewriteRequest, type IngestFingerprintRequest, type IngestMaskAnswer, type IngestMaskRequest, type KeyMintRequest, type QuestionMaskAnswer, type QuestionMaskRequest,
    type ReleaseRequest, type RememberedFact, TYPE_READINGS_MOST, type TypeMaskRequest,
} from '../../../../packages/masker-wire/src/index.ts';
import { testAuthority } from '../../../../packages/masker-wire/src/testing/certificates.ts';
import { CLASS_IDENTITIES_MOST } from '../repositories/identityGenerations.ts';
import { ERASURE_KEY, PIECE_KEY, type ElementGrammar } from '../schema/columns.ts';
import { MaskerRefused, MaskerUnavailable, createMaskerChannel } from './channel.ts';
import { refusalAnswer } from './refusals.ts';
import { PROBLEMS } from '../../../../packages/surface/src/problems.ts';
import type { PayloadName } from '../../../../packages/surface/src/payloadForms.ts';

const WAITS = { timeout: 20_000 };

/** A server under the masker's identity, answering each call as `answer` says. */
async function channelTo(t: { after(fn: () => unknown): void }, answer: (path: string) => { readonly status: number; readonly body: unknown }) {
    const authority = testAuthority('TEST channel authority');
    const server = https.createServer({ ...authority.issue(SERVICE_IDENTITY.masker), ca: authority.ca, requestCert: true, rejectUnauthorized: true }, (req, res) => {
        req.resume();
        req.on('end', () => {
            const { status, body } = answer(req.url ?? '');
            res.writeHead(status, { 'content-type': 'application/json' });
            res.end(JSON.stringify(body));
        });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
    const { port } = server.address() as { port: number };
    return createMaskerChannel({ origin: `https://127.0.0.1:${port}`, tls: { ...authority.issue(SERVICE_IDENTITY.core), ca: authority.ca } });
}

const NOTHING = {} as IngestMaskRequest & IngestFingerprintRequest & EpochResealRequest;
const FINGERPRINT = { fingerprint: 'f'.repeat(64), idempotencyKeyDigest: 'd'.repeat(64) };
const RESEAL = { epoch: 1, dictionary: ['a'], values: [{ id: 'x', blob: 'b' }] };
const MINTED = { purpose: 1, space: null, counter: 0, kid: 'k'.repeat(43), blob: 'b'.repeat(80) };
const MINT: KeyMintRequest = { workspace: 'prj_0123456789abcdef01234567', space: null };

test('a 200 of another shape is the channel\'s failure on each of the three calls, never a value a route reads; the control, the shape declared, is handed on', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const surprised = await channelTo(t, () => ({ status: 200, body: { surprise: true } }));
    for (const call of [() => surprised.ingestMask(NOTHING, signal), () => surprised.ingestFingerprint(NOTHING, signal), () => surprised.epochReseal(NOTHING, signal)]) {
        await assert.rejects(call(), MaskerUnavailable);
    }
    // One member of a reseal's list of another shape is another shape.
    const lost = await channelTo(t, () => ({ status: 200, body: { ...RESEAL, values: [{ id: 'x' }] } }));
    await assert.rejects(lost.epochReseal(NOTHING, signal), MaskerUnavailable);
    const honest = await channelTo(t, (path) => ({ status: 200, body: path === MASKER_PATHS.ingestFingerprint ? FINGERPRINT : RESEAL }));
    assert.deepEqual(await honest.ingestFingerprint(NOTHING, signal), FINGERPRINT);
    assert.deepEqual(await honest.epochReseal(NOTHING, signal), RESEAL);
});

// @lesson -- red with a record's place read beside a field's path, or dropped (packages/masker-wire, refusalIssues): a member its contract does
// not hold is named by its record's path and its place alone, and an answer naming one both ways is no refusal the channel takes.
test('@lesson a typed write\'s refusal keeps each issue\'s place beside its record\'s path; a place beside a field\'s path, or of no count, is no issue the channel takes', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const refusedWith = async (issues: unknown): Promise<unknown> => {
        const channel = await channelTo(t, () => ({ status: 422, body: { refusal: 'records_invalid', issues } }));
        return channel.ingestMask(NOTHING, signal).then(() => 'answered', (error: unknown) => (error instanceof MaskerRefused ? error.issues : 'failed'));
    };
    const place = { path: '/records/1', code: 'unknown_field', position: 2 };
    assert.deepEqual(await refusedWith([{ path: '/records/0/berth', code: 'kind' }, place]), [{ path: '/records/0/berth', code: 'kind' }, place]);
    for (const off of [{ ...place, path: '/records/1/berth' }, { ...place, position: -1 }, { ...place, position: 1.5 }, { ...place, position: '2' }]) {
        assert.equal(await refusedWith([off]), null, JSON.stringify(off));
    }
});

// @lesson -- red with what the masker says of a payload handed on as it came (packages/masker-wire, refusalIssues, isPayloadRefusal): a path of no
// form, or a word of the payload beside it, would be read by whoever asked.
test('@lesson a payload\'s refusal keeps its place, a path of names and places, its code and the member\'s position; one of another form, or with a word more, is none the channel takes', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const refusedWith = async (issues: unknown, refusal = 'payload_invalid'): Promise<unknown> => {
        const channel = await channelTo(t, () => ({ status: 422, body: { refusal, issues } }));
        return channel.questionMask({} as QuestionMaskRequest, signal).then(() => 'answered', (error: unknown) => (error instanceof MaskerRefused ? error.issues : 'failed'));
    };
    const place = { path: '/where/doc/1', code: 'payload_invalid' };
    for (const held of [place, { path: '', code: 'unrecognized_keys', position: 3 }, { path: '/where', code: 'mask_input_refused', position: 0 }]) assert.deepEqual(await refusedWith([held]), [held], JSON.stringify(held));
    for (const off of [{ ...place, path: '/where/Corvina Haldane' }, { ...place, path: 'where' }, { ...place, code: 'Corvina' }, { ...place, position: -1 }, { ...place, position: '1' }, { ...place, said: 'Corvina Haldane' }]) {
        assert.equal(await refusedWith([off]), null, JSON.stringify(off));
    }
    // Told from a record's by its code, whatever it is refused as: no code is both.
    assert.deepEqual(PAYLOAD_ISSUES.filter((code) => (RECORD_ISSUES as readonly string[]).includes(code)), []);
    for (const refusal of ['fields_invalid', 'consent_missing', 'consent_not_given', 'mask_input_refused']) assert.deepEqual(await refusedWith([place], refusal), [place], refusal);
    assert.equal(await refusedWith([place, { path: '/records/0/berth', code: 'kind' }]), null, 'a payload\'s place beside a record\'s');
});

test('a refusal of the closed set is its error, one of no set the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const refusing = await channelTo(t, () => ({ status: 422, body: { refusal: 'payload_invalid' } }));
    await assert.rejects(refusing.ingestFingerprint(NOTHING, signal), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'payload_invalid');
    const stranger = await channelTo(t, () => ({ status: 422, body: { refusal: 'no such code' } }));
    await assert.rejects(stranger.ingestFingerprint(NOTHING, signal), MaskerUnavailable);
});

test('the mint\'s answer is handed on in its shape, a root\'s or an epoch key\'s wrap; another shape, a purpose of no mint, or a member besides, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const root = await channelTo(t, (path) => ({ status: path === MASKER_PATHS.keyMint ? 200 : 404, body: MINTED }));
    assert.deepEqual(await root.keyMint(MINT, signal), MINTED);
    const epoch = await channelTo(t, () => ({ status: 200, body: { ...MINTED, purpose: 2, space: 'space_0123456789abcdef01234567' } }));
    assert.deepEqual(await epoch.keyMint({ ...MINT, space: 'space_0123456789abcdef01234567' }, signal), { ...MINTED, purpose: 2, space: 'space_0123456789abcdef01234567' });
    for (const body of [{ ...MINTED, purpose: 4 }, { ...MINTED, purpose: 3 }, { ...MINTED, counter: -1 }, { ...MINTED, space: 7 }, { ...MINTED, kid: undefined }, { ...MINTED, extra: true }, [MINTED]]) {
        const odd = await channelTo(t, () => ({ status: 200, body }));
        await assert.rejects(odd.keyMint(MINT, signal), MaskerUnavailable, JSON.stringify(body));
    }
    const refusing = await channelTo(t, () => ({ status: 422, body: { refusal: 'scope_malformed' } }));
    await assert.rejects(refusing.keyMint(MINT, signal), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'scope_malformed');
});

/** A derived text's members with no key of a name in clear and no vocabulary entry. */
const BARE = { erasureKeys: [], pieceKeys: [], vocabulary: { entries: [], ids: [] }, keptEntries: [] };
/** An entry and an id of the vocabulary's grammar: the channel reads their form, never what they stand for. */
const ENTRY = '2AbCdEfGhIjKlMnOpQrS_';
const VOCABULARY = { entries: [ENTRY], ids: ['0123456789abcdef'] };
const DERIVED: DerivedMaskAnswer = {
    derived: [{ masked: 'A [PERSON_0123456789abcdef] text.', ...BARE }, { identifiers: [{ holdsMasked: false, holdsClear: false }, { holdsMasked: true, holdsClear: true }], ...BARE }],
    namespace: '0123456789abcdef', anchors: ['[PERSON_0123456789abcdef]'], identities: [], tier3Tags: [], dictionary: ['a'], values: [], epoch: 0, maskedBy: '{}',
    provenance: { call: 'brief:1', sources: [{ memoryId: '0'.repeat(32), namespace: '0123456789abcdef' }] }, redactedLarge: 0,
};

// @lesson -- red with the words read in a type taken of any form, or however many (packages/masker-wire, isTypeMaskAnswer): a place that is none is told.
test('@lesson the type\'s masking\'s answer is handed on with the words it read, each by a place in a text or in the list of names, as many as an answer holds; of another form, or one more, it is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const asked = async (read: unknown): Promise<unknown> => {
        const channel = await channelTo(t, () => ({ status: 200, body: { derived: DERIVED.derived, read } }));
        return channel.typeMask({} as TypeMaskRequest, signal).then((answer) => answer.read, (error: unknown) => (error instanceof MaskerUnavailable ? 'failed' : error));
    };
    const [inText, ofName] = [{ at: 0, as: 'PERSON', start: 2, end: 9 }, { at: 1, as: 'CARD', item: 1 }];
    for (const read of [[], [inText, ofName], Array.from({ length: TYPE_READINGS_MOST }, () => inText)]) assert.deepEqual(await asked(read), read);
    for (const read of [Array.from({ length: TYPE_READINGS_MOST + 1 }, () => inText), [{ ...inText, end: 2 }], [{ ...inText, item: 0 }], [{ ...inText, as: 'Corvina' }], [{ ...ofName, start: 0 }], [{ ...inText, words: 'Corvina Haldane' }], undefined]) {
        assert.equal(await asked(read), 'failed', JSON.stringify(read)?.slice(0, 80));
    }
});

test('the derived masking\'s answer is handed on in its shape on its own path; a text of another shape, an identifier\'s verdict of another, no provenance, are the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const asked = {} as DerivedMaskRequest;
    const paths: string[] = [];
    const honest = await channelTo(t, (path) => { paths.push(path); return { status: 200, body: DERIVED }; });
    assert.deepEqual(await honest.derivedMask(asked, signal), DERIVED);
    assert.deepEqual(paths, [MASKER_PATHS.derivedMask]);
    for (const wrong of [{ ...DERIVED, derived: [{ masked: 1, ...BARE }] }, { ...DERIVED, derived: [{ identifiers: [{ holdsMasked: 'yes', holdsClear: false }], ...BARE }] },
        { ...DERIVED, derived: [{ identifiers: [{ changed: true, holdsClear: false }], ...BARE }] }, { ...DERIVED, derived: [{ masked: 'a', identifiers: [], ...BARE }] },
        { ...DERIVED, provenance: undefined }, { ...DERIVED, provenance: { call: 'x', sources: [{ memoryId: 'm' }] } }, { ...DERIVED, values: [{ id: 'x' }] }]) {
        const surprised = await channelTo(t, () => ({ status: 200, body: wrong }));
        await assert.rejects(surprised.derivedMask(asked, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 80));
    }
    const refusing = await channelTo(t, () => ({ status: 422, body: { refusal: 'material_scope_mismatch' } }));
    await assert.rejects(refusing.derivedMask(asked, signal), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'material_scope_mismatch');
});

const EK = `ek1_${'a'.repeat(64)}`;
const EC = `ec1_${'b'.repeat(64)}`;
const MASKED: IngestMaskAnswer = {
    masked: 'Signed by Odalys Quenfeld.', vocabulary: VOCABULARY, uncountedEntries: [], namespace: '0123456789abcdef', anchors: [], mentionLookup: [],
    urlWritings: [{ writing: '0123456789abcdef', inPlaceOf: 'fedcba9876543210' }], identities: [], dictionary: ['a'], values: [],
    erasureKeys: [EK], pieceKeys: [EC, `ec1_${'c'.repeat(64)}`], tier3Tags: [{ tag: '[DOB_0123456789abcdef_1]', personal: true }, { tag: '[AMOUNT_0123456789abcdef_1]', personal: false }],
    epoch: 0, maskedBy: '{}', fingerprint: 'f'.repeat(64), idempotencyKeyDigest: 'd'.repeat(64),
    request: { memoryId: '0'.repeat(32) }, redactedLarge: 0,
};

test('@lesson an ingest\'s answer is handed on with the keys of its names in clear; a key missing, of another grammar or kind, or twice, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const honest = await channelTo(t, () => ({ status: 200, body: MASKED }));
    assert.deepEqual(await honest.ingestMask(NOTHING, signal), MASKED);
    const none = await channelTo(t, () => ({ status: 200, body: { ...MASKED, erasureKeys: [], pieceKeys: [] } }));
    assert.deepEqual((await none.ingestMask(NOTHING, signal)).erasureKeys, [], 'no name in clear, no key: the default profile\'s answer');
    const { erasureKeys: _e, ...noErasureKeys } = MASKED;
    const { pieceKeys: _p, ...noPieceKeys } = MASKED;
    for (const wrong of [noErasureKeys, noPieceKeys, { ...MASKED, erasureKeys: [EC] }, { ...MASKED, pieceKeys: [EK] }, { ...MASKED, erasureKeys: [EK, EK] },
        { ...MASKED, erasureKeys: [`ek1_${'A'.repeat(64)}`] }, { ...MASKED, erasureKeys: [`ek1_${'a'.repeat(63)}`] }, { ...MASKED, pieceKeys: [`ml1_${'b'.repeat(64)}`] },
        { ...MASKED, erasureKeys: '[]' }, { ...MASKED, pieceKeys: [7] }]) {
        const surprised = await channelTo(t, () => ({ status: 200, body: wrong }));
        await assert.rejects(surprised.ingestMask(NOTHING, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 120));
    }
});

// @lesson -- red with the reader of an ingest's answer that names no URL writing (packages/masker-wire, isIngestMaskAnswer): the honest
// answer is the channel's failure; and red with one that reads none of their shape: a pair carrying a canonical is handed on.
test('@lesson an ingest\'s URL writings are handed on as answered, each pair exactly its two ids, each of an identity\'s grammar, and each pair once; missing, of another grammar, twice, a member more or one missing, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const honest = await channelTo(t, () => ({ status: 200, body: MASKED }));
    assert.deepEqual((await honest.ingestMask(NOTHING, signal)).urlWritings, MASKED.urlWritings);
    const none = await channelTo(t, () => ({ status: 200, body: { ...MASKED, urlWritings: [] } }));
    assert.deepEqual((await none.ingestMask(NOTHING, signal)).urlWritings, [], 'a page whose URLs write nothing otherwise');
    const { urlWritings: _w, ...missing } = MASKED;
    const pair = MASKED.urlWritings[0]!;
    for (const wrong of [missing, { ...MASKED, urlWritings: [pair, { ...pair }] }, { ...MASKED, urlWritings: [{ ...pair, writing: '0123456789ABCDEF' }] },
        { ...MASKED, urlWritings: [{ ...pair, inPlaceOf: '0123' }] }, { ...MASKED, urlWritings: [{ ...pair, inPlaceOf: 7 }] }, { ...MASKED, urlWritings: [{ writing: pair.writing }] },
        { ...MASKED, urlWritings: [{ ...pair, canonical: 'odalys quenfeld' }] }, { ...MASKED, urlWritings: pair }, { ...MASKED, urlWritings: null }]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).ingestMask(NOTHING, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 160));
    }
});

test('@lesson a write\'s vocabulary is read exactly, on an ingest\'s answer and on each derived text: an entry or an id of another form, twice, a phrase in its place, a member more or missing, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const asked = {} as DerivedMaskRequest;
    const derived = { ...DERIVED, derived: [{ ...DERIVED.derived[0]!, vocabulary: VOCABULARY }] };
    assert.deepEqual(await (await channelTo(t, () => ({ status: 200, body: MASKED }))).ingestMask(NOTHING, signal), MASKED);
    assert.deepEqual(await (await channelTo(t, () => ({ status: 200, body: derived }))).derivedMask(asked, signal), derived);
    const odd = [{ entries: [ENTRY, ENTRY], ids: [] }, { entries: [`4${ENTRY.slice(1)}`], ids: [] }, { entries: [ENTRY.slice(1)], ids: [] }, { entries: [`${ENTRY}=`], ids: [] },
        { entries: ['signed by'], ids: [] }, { entries: [], ids: ['0123456789ABCDEF'] }, { entries: [], ids: ['0123456789abcdef', '0123456789abcdef'] },
        { entries: [] }, { entries: [], ids: [], phrases: [] }, { phrases: ['signed'], ids: [] }, 'entries', null];
    for (const vocabulary of odd) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: { ...MASKED, vocabulary } }))).ingestMask(NOTHING, signal), MaskerUnavailable, JSON.stringify(vocabulary));
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: { ...derived, derived: [{ ...derived.derived[0], vocabulary }] } }))).derivedMask(asked, signal),
            MaskerUnavailable, JSON.stringify(vocabulary));
    }
    const { vocabulary: _v, ...none } = MASKED;
    await assert.rejects((await channelTo(t, () => ({ status: 200, body: none }))).ingestMask(NOTHING, signal), MaskerUnavailable, 'no vocabulary');
});

test('@lesson an ingest\'s entries of its words past a phrase\'s bound are read exactly, apart from its vocabulary: handed on as answered; missing, of another form, twice, a word in their place, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const long = { ...MASKED, uncountedEntries: [ENTRY.replace('2', '1')] };
    assert.deepEqual(await (await channelTo(t, () => ({ status: 200, body: long }))).ingestMask(NOTHING, signal), long);
    const { uncountedEntries: _u, ...missing } = MASKED;
    for (const wrong of [missing, { ...MASKED, uncountedEntries: [ENTRY, ENTRY] }, { ...MASKED, uncountedEntries: [`4${ENTRY.slice(1)}`] },
        { ...MASKED, uncountedEntries: ['quorvanthelmisbrook'] }, { ...MASKED, uncountedEntries: ENTRY }, { ...MASKED, uncountedEntries: null }]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).ingestMask(NOTHING, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 120));
    }
});

// @lesson -- red with a page its masker cannot read in its call's time answered as its budget run out (services/core/src/masker/refusals.ts):
// a 503 that the client sends again, five times, the same work each time.
test('@lesson a page its masker cannot read in its call\'s time is the client\'s to send smaller: content_too_long naming content_too_slow at its content, a refusal that lasts', WAITS, async (t) => {
    // The masker's answer read as its refusal, a code of the wire's.
    const refusing = await channelTo(t, () => ({ status: 422, body: { refusal: 'content_too_slow' } }));
    await assert.rejects(refusing.ingestMask(NOTHING, new AbortController().signal), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'content_too_slow');
    assert.deepEqual(refusalAnswer(new MaskerRefused('content_too_slow'), 'ingest'), { kind: 'problem', code: 'content_too_long', issues: [{ path: '/content', code: 'content_too_slow' }] });
    assert.deepEqual([PROBLEMS.content_too_long.status, PROBLEMS.content_too_long.retryable, PROBLEMS.content_too_long.action], [413, false, 'fix_request']);
    assert.deepEqual(refusalAnswer(new MaskerRefused('deadline_passed'), 'ingest'), { kind: 'deadline' }, 'the control: a budget run out behind other calls, sent again');
});

// @lesson -- red with a page's call sent with no full budget, or one it was not given (channel.ts, FULL_BUDGET_HEADER): the masker weighs a
// page's own work against its own deadline, or against a budget the time its request spent before the call shortened.
test('@lesson a page\'s call carries its budget and, where given, the full budget its route gives a call, each in its header, none where none is given; a full budget of no whole number is no call', WAITS, async (t) => {
    const authority = testAuthority('TEST channel authority');
    const seen: Array<readonly [unknown, unknown]> = [];
    const server = https.createServer({ ...authority.issue(SERVICE_IDENTITY.masker), ca: authority.ca, requestCert: true, rejectUnauthorized: true }, (req, res) => {
        seen.push([req.headers[BUDGET_HEADER], req.headers[FULL_BUDGET_HEADER]]);
        req.resume();
        req.on('end', () => { res.writeHead(422, { 'content-type': 'application/json' }); res.end(JSON.stringify({ refusal: 'deadline_passed' })); });
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
    const { port } = server.address() as { port: number };
    const channel = createMaskerChannel({ origin: `https://127.0.0.1:${port}`, tls: { ...authority.issue(SERVICE_IDENTITY.core), ca: authority.ca } });
    const signal = new AbortController().signal;
    for (const fullMs of [19_000, undefined]) await assert.rejects(channel.ingestMask(NOTHING, signal, undefined, 18_990, fullMs), MaskerRefused);
    assert.deepEqual(seen, [['18990', '19000'], ['18990', undefined]]);
    await assert.rejects(channel.ingestMask(NOTHING, signal, undefined, 18_990, 1.5), RangeError);
    assert.equal(seen.length, 2, 'no call');
});

test('the wire\'s grammars of the two keys are the shapes the core\'s columns hold, on keys and on near misses alike', () => {
    const holds = (grammar: ElementGrammar, text: string) => {
        const [low, high] = grammar.lengths.slice(1, -1).split(',').map(Number);
        return new RegExp(grammar.pattern, 'u').test(text) && text.length >= (low as number) && text.length <= (high as number);
    };
    const near = (prefix: string) => [`${prefix}${'0'.repeat(64)}`, `${prefix}${'f'.repeat(64)}`, `${prefix}${'f'.repeat(63)}`, `${prefix}${'f'.repeat(65)}`, `${prefix}${'F'.repeat(64)}`,
        `${prefix}${'g'.repeat(64)}`, `${prefix}`, `x${prefix}${'a'.repeat(64)}`, `${prefix}${'a'.repeat(64)}\n`, `${prefix.toUpperCase()}${'a'.repeat(64)}`];
    for (const text of [...near('ek1_'), ...near('ec1_'), ...near('ml1_')]) {
        assert.equal(WIRE_ERASURE_KEY.test(text), holds(ERASURE_KEY, text), `erasure ${JSON.stringify(text)}`);
        assert.equal(WIRE_PIECE_KEY.test(text), holds(PIECE_KEY, text), `piece ${JSON.stringify(text)}`);
    }
    assert.ok(WIRE_ERASURE_KEY.test(EK) && WIRE_PIECE_KEY.test(EC), 'the positive control');
});

test('@lesson an ingest\'s Tier 3 marks are handed on, each a tag of the write\'s own namespace once with its mark; another namespace, a loose tag, a mark missing or not a boolean, a tag twice, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const honest = await channelTo(t, () => ({ status: 200, body: MASKED }));
    assert.deepEqual((await honest.ingestMask(NOTHING, signal)).tier3Tags, MASKED.tier3Tags);
    const none = await channelTo(t, () => ({ status: 200, body: { ...MASKED, tier3Tags: [] } }));
    assert.deepEqual((await none.ingestMask(NOTHING, signal)).tier3Tags, [], 'a write with no Tier 3 value');
    const { tier3Tags: _t, ...noMarks } = MASKED;
    const mark = (tag: string, personal: unknown = true) => ({ ...MASKED, tier3Tags: [{ tag, personal }] });
    for (const wrong of [noMarks, mark('[DOB_fedcba9876543210_1]'), mark('[AMOUNT_1]'), mark('[PERSON_0123456789abcdef]'), mark('[DOB_0123456789abcdef_0]'),
        mark('[DOB_0123456789abcdef_1]', 'yes'), { ...MASKED, tier3Tags: [{ tag: '[DOB_0123456789abcdef_1]' }] }, { ...MASKED, tier3Tags: [{ tag: '[DOB_0123456789abcdef_1]', personal: true, category: 'dob' }] },
        { ...MASKED, tier3Tags: [{ tag: '[DOB_0123456789abcdef_1]', personal: true }, { tag: '[DOB_0123456789abcdef_1]', personal: false }] }]) {
        const surprised = await channelTo(t, () => ({ status: 200, body: wrong }));
        await assert.rejects(surprised.ingestMask(NOTHING, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 160));
    }
});

test('@lesson a derived answer carries, for each text, the keys of the names it keeps in clear, an identifier\'s two flags, each identity\'s mark and the write\'s Tier 3 marks; any of them missing or of another shape is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const asked = {} as DerivedMaskRequest;
    const keyed: DerivedMaskAnswer = {
        ...DERIVED,
        derived: [{ masked: 'Signed by Odalys Quenfeld.', erasureKeys: [`ek1_${'a'.repeat(64)}`], pieceKeys: [`ec1_${'b'.repeat(64)}`], vocabulary: VOCABULARY, keptEntries: [ENTRY.replace('2', '1')] },
            DERIVED.derived[1]!],
        identities: [{ id: '0123456789abcdef', class: 'name', type: 'ORGANIZATION', commitment: 'c'.repeat(64), partsOnly: true }],
        tier3Tags: [{ tag: '[AMOUNT_0123456789abcdef_1]', personal: false }],
    };
    assert.deepEqual(await (await channelTo(t, () => ({ status: 200, body: keyed }))).derivedMask(asked, signal), keyed);
    const prose = keyed.derived[0] as { readonly masked: string; readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[]; readonly vocabulary: typeof VOCABULARY;
        readonly keptEntries: readonly string[] };
    for (const wrong of [
        { ...keyed, derived: [{ masked: prose.masked, pieceKeys: [], vocabulary: VOCABULARY, keptEntries: [] }] },
        { ...keyed, derived: [{ masked: prose.masked, erasureKeys: [], vocabulary: VOCABULARY, keptEntries: [] }] },
        // The entries of what a text keeps on its source's word: missing, of another form, or twice.
        { ...keyed, derived: [{ ...prose, keptEntries: undefined }] }, { ...keyed, derived: [{ ...prose, keptEntries: ['kept'] }] },
        { ...keyed, derived: [{ ...prose, keptEntries: [ENTRY, ENTRY] }] },
        { ...keyed, derived: [{ ...prose, erasureKeys: [prose.pieceKeys[0]] }] }, { ...keyed, derived: [{ ...prose, pieceKeys: [prose.pieceKeys[0], prose.pieceKeys[0]] }] },
        { ...keyed, derived: [{ identifiers: [{ holdsMasked: true }], ...BARE }] }, { ...keyed, derived: [{ identifiers: [{ holdsMasked: true, holdsClear: 1 }], ...BARE }] },
        { ...keyed, identities: [{ ...keyed.identities[0], partsOnly: undefined }] }, { ...keyed, identities: [{ ...keyed.identities[0], partsOnly: 'no' }] },
        { ...keyed, tier3Tags: undefined }, { ...keyed, tier3Tags: [{ tag: '[AMOUNT_fedcba9876543210_1]', personal: false }] },
    ]) {
        const surprised = await channelTo(t, () => ({ status: 200, body: wrong }));
        await assert.rejects(surprised.derivedMask(asked, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 160));
    }
});

test('@lesson an answer of either masking is read exactly: a member more or one missing at its top, an identity carrying a canonical, a member more or of no shape, a page\'s mark of a name in part on a value or saying no, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const identity = { id: '0123456789abcdef', class: 'name', type: 'PERSON', commitment: 'c'.repeat(64) };
    const ingest = { ...MASKED, identities: [identity] };
    assert.deepEqual(await (await channelTo(t, () => ({ status: 200, body: ingest }))).ingestMask(NOTHING, signal), ingest);
    const inPart = { ...ingest, identities: [{ ...identity, partsOnly: true }] };
    assert.deepEqual(await (await channelTo(t, () => ({ status: 200, body: inPart }))).ingestMask(NOTHING, signal), inPart, 'a name whose type no context gave');
    const { redactedLarge: _r, ...short } = ingest;
    for (const wrong of [{ ...ingest, identities: [{ ...identity, partsOnly: false }] }, { ...ingest, identities: [{ ...identity, class: 'email', type: 'EMAIL', partsOnly: true }] }, { ...ingest, clearNames: [] }, short, { ...ingest, identities: [{ ...identity, canonical: 'odalys quenfeld' }] }, { ...ingest, identities: [{}] },
        { ...ingest, identities: [{ ...identity, id: '0123' }] }, { ...ingest, identities: [{ ...identity, class: 'person' }] }, { ...ingest, identities: [{ ...identity, commitment: 'C'.repeat(64) }] }]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).ingestMask(NOTHING, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 160));
    }
    const asked = {} as DerivedMaskRequest;
    const derived = { ...DERIVED, identities: [{ ...identity, partsOnly: false }] };
    assert.deepEqual(await (await channelTo(t, () => ({ status: 200, body: derived }))).derivedMask(asked, signal), derived);
    const { provenance: _p, ...noProvenance } = derived;
    for (const wrong of [{ ...derived, clearNames: [] }, noProvenance, { ...derived, identities: [{ partsOnly: true }] },
        { ...derived, identities: [{ ...identity, partsOnly: true, canonical: 'odalys quenfeld' }] }]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).derivedMask(asked, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 160));
    }
});

test('@lesson the channel reads the nested shapes exactly: a sealed value with a member more, a mention pair `{}` or with a member more, an ingest\'s request with a member more, are the channel\'s failure; the honest shapes pass (the row "The channel reads six nested shapes")', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const pair = { key: `ml1_${'a'.repeat(64)}`, id: '0123456789abcdef', component: 'first', version: 1 };
    const honest = { ...MASKED, mentionLookup: [pair], values: [{ id: '0123456789abcdef', blob: 'b' }], request: { memoryId: '0'.repeat(32), metadata: { sourceDoc: 'x' }, publishToSpace: true } };
    assert.deepEqual(await (await channelTo(t, () => ({ status: 200, body: honest }))).ingestMask(NOTHING, signal), honest);
    for (const wrong of [{ ...honest, values: [{ id: '0123456789abcdef', blob: 'b', clear: 'Odalys Quenfeld' }] }, { ...honest, mentionLookup: [{}] },
        { ...honest, mentionLookup: [{ ...pair, canonical: 'odalys' }] }, { ...honest, mentionLookup: [{ ...pair, key: 'ml1_x' }] },
        { ...honest, request: { memoryId: '0'.repeat(32), clear: 'Odalys Quenfeld' } }, { ...honest, request: { memoryId: '0'.repeat(32), publishToSpace: false } }]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).ingestMask(NOTHING, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 160));
    }
    const asked = {} as DerivedMaskRequest;
    for (const wrong of [{ ...DERIVED, values: [{ id: 'x', blob: 'b', clear: 'y' }] }, { ...DERIVED, mentionLookup: [] }, { ...DERIVED, nameKeys: [] }]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).derivedMask(asked, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 160));
    }
});

const QUESTION: QuestionMaskAnswer = {
    masked: 'Did [PERSON_0123456789abcdef] pay [AMOUNT_fedcba9876543210_1] for the donations?', anchors: ['[PERSON_0123456789abcdef]'],
    nameKeys: [{ id: '0123456789abcdef', key: `nk1_${'a'.repeat(64)}` }],
    continuation: 'eyJ2IjoxfQ.bm9uY2U.c2VhbGVk.dGFn', epoch: 0, maskedBy: '{}',
    counts: { readings: 3, masked: 2, droppedValueWords: 1, droppedSurface: 0, keptHeld: 1, keptSplit: 0, keptNested: 0, takenHeld: 0, vocabularyEntries: 12, vocabularyKeys: 2, vocabularyIds: 1 },
    options: { spaces: ['space-1'], want: 'rows', limit: null, fields: null, writers: null, source: null },
    presentation: { requested: 'masked', effective: 'masked' }, marks: 0,
};
const ASKED = {} as QuestionMaskRequest;

test('@lesson the question\'s answer is handed on in its shape, strict at every level; a proposal, a dictionary, a key or a count more is another shape, the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const honest = await channelTo(t, (path) => ({ status: path === MASKER_PATHS.questionMask ? 200 : 404, body: QUESTION }));
    assert.deepEqual(await honest.questionMask(ASKED, signal), QUESTION);
    const key = QUESTION.nameKeys[0]!;
    for (const body of [
        { ...QUESTION, identities: [] }, { ...QUESTION, dictionary: ['a'] }, { ...QUESTION, values: [] }, { ...QUESTION, erasureKeys: [] },
        { ...QUESTION, anchors: ['[AMOUNT_fedcba9876543210_1]'] }, { ...QUESTION, anchors: [...QUESTION.anchors, ...QUESTION.anchors] },
        { ...QUESTION, nameKeys: [{ ...key, canonical: 'x' }] }, { ...QUESTION, nameKeys: [{}] }, { ...QUESTION, nameKeys: [key, key] },
        { ...QUESTION, continuation: 'not a capability' },
        { ...QUESTION, counts: { ...QUESTION.counts, names: 1 } }, { ...QUESTION, counts: { ...QUESTION.counts, asker: 'no_forms' } },
        { ...QUESTION, counts: { ...QUESTION.counts, firstPersonForms: 0, firstPersonResolved: 0 } },
        { ...QUESTION, epoch: -1 }, (({ continuation: _c, ...rest }) => rest)(QUESTION),
    ]) {
        const odd = await channelTo(t, () => ({ status: 200, body }));
        await assert.rejects(odd.questionMask(ASKED, signal), MaskerUnavailable, JSON.stringify(body).slice(0, 120));
    }
});

test('@lesson the masker down at a question: the channel\'s failure, MaskerUnavailable, and nothing else -- no fallback the route could answer with', WAITS, async () => {
    const authority = testAuthority('TEST channel authority');
    // A listener that took the port and is gone: nothing answers there.
    const gone = https.createServer();
    await new Promise<void>((resolve) => { gone.listen(0, '127.0.0.1', resolve); });
    const { port } = gone.address() as { port: number };
    await new Promise<void>((resolve) => { gone.close(() => resolve()); });
    const down = createMaskerChannel({ origin: `https://127.0.0.1:${port}`, tls: { ...authority.issue(SERVICE_IDENTITY.core), ca: authority.ca } });
    await assert.rejects(down.questionMask(ASKED, new AbortController().signal), (error: unknown) => error instanceof MaskerUnavailable && !(error instanceof MaskerRefused));
});

test('@lesson a question\'s options are read exactly at the channel: a member more or missing, a Space or a field of another form, a want of no set, a limit out of bounds, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    assert.deepEqual((await (await channelTo(t, () => ({ status: 200, body: QUESTION }))).questionMask(ASKED, signal)).options, QUESTION.options, 'the control');
    for (const options of [
        { ...QUESTION.options, extra: 1 }, { spaces: ['space-1'], want: 'rows', limit: null }, { ...QUESTION.options, spaces: [] }, { ...QUESTION.options, spaces: ['a b'] },
        { ...QUESTION.options, spaces: ['s', 's'] }, { ...QUESTION.options, want: 'all' }, { ...QUESTION.options, limit: 0 }, { ...QUESTION.options, limit: 51 },
        { ...QUESTION.options, fields: [] }, { ...QUESTION.options, fields: ['Text'] }, null, 'rows',
    ]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: { ...QUESTION, options } }))).questionMask(ASKED, signal), MaskerUnavailable, JSON.stringify(options));
    }
});

const COMPUTED: ComputeAnswer = { handle: '[RESULT_0123456789abcdef_1]', kind: 'rows', of: 3, families: ['AMOUNT'], sealed: 'AQAAAAC0tbYAAAAB' };

test('@lesson a computation\'s answer is handed on in its shape on its own path, exactly its handle, kind, size, the families it read and sealed result; a member more or missing, a handle of another grammar, a kind of no set, a size of no count, families of no list or out of their order, a sealed text of no base64url, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const asked = {} as ComputeRequest;
    const paths: string[] = [];
    const honest = await channelTo(t, (path) => { paths.push(path); return { status: 200, body: COMPUTED }; });
    assert.deepEqual(await honest.compute(asked, signal), COMPUTED);
    assert.deepEqual(paths, [MASKER_PATHS.compute]);
    const { sealed: _sealed, ...unsealed } = COMPUTED;
    for (const wrong of [{ ...COMPUTED, selected: 1 }, unsealed, { ...COMPUTED, handle: '[RESULT_1]' }, { ...COMPUTED, handle: '[AMOUNT_0123456789abcdef_1]' },
        { ...COMPUTED, handle: '[RESULT_0123456789abcdef_0]' }, { ...COMPUTED, kind: 'table' }, { ...COMPUTED, of: -1 }, { ...COMPUTED, of: 1.5 }, { ...COMPUTED, sealed: 'not+base64' },
        { ...COMPUTED, sealed: '' }, { ...COMPUTED, families: ['MONEY'] }, { ...COMPUTED, families: ['DOB', 'AMOUNT'] }, { ...COMPUTED, families: ['AMOUNT', 'AMOUNT'] },
        { ...COMPUTED, families: 'AMOUNT' }, [COMPUTED], null]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).compute(asked, signal), MaskerUnavailable, JSON.stringify(wrong));
    }
    const refusing = await channelTo(t, () => ({ status: 422, body: { refusal: 'plan_malformed' } }));
    await assert.rejects(refusing.compute(asked, signal), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'plan_malformed');
});

type StepOf<K extends CompletionStep['kind']> = Extract<CompletionStep, { readonly kind: K }>;
const NO_FAULTS = { handles: [], tags: [], forms: 0 };
const DOCUMENT = `doc_${'0'.repeat(31)}1`;
/** A step of each kind, as the masker hands it back masked: two answers, the direct one's and an agent's the masker found faults in. */
const ANSWERED: StepOf<'answer'> = {
    kind: 'answer', text: 'The lease of [PERSON_0123456789abcdef].', from: 'memory', faults: NO_FAULTS, sourced: ['[PERSON_0123456789abcdef]'],
    rows: [1, { document: DOCUMENT, passage: 2 }, { space: 'space-1', record: '0'.repeat(32) }, { document: DOCUMENT, table: 1, line: 3 }, { step: 2 }],
};
const FAULTED: StepOf<'answer'> = { kind: 'answer', text: '[REDACTED] paid.', rows: [], from: 'unknown', faults: { handles: ['[RESULT_0123456789abcdef_1]'], tags: ['[PERSON_fedcba9876543210]'], forms: 1 } };
const CALLED: StepOf<'call'> = { kind: 'call', tool: 'records', call: { type: 'payment', where: { participant: '[PERSON_0123456789abcdef]' } }, nameKeys: [] };
/** A search's call, with the key of a name its words write. */
const SOUGHT: StepOf<'call'> = { kind: 'call', tool: 'search', call: { query: 'what [PERSON_0123456789abcdef] signed' }, nameKeys: [`nk1_${'a'.repeat(64)}`] };
const HELD: StepOf<'held'> = { kind: 'held', tool: 'graph', strays: ['[PERSON_0123456789abcdef]'], malformed: ['depth'], uncatalogued: [] };
/** A fact a chat turn remembered, its members of their types: the reader holds no more. */
const FACT = {
    place: 3, memoryId: `8${'0'.repeat(31)}`, masked: 'I grow herbs.', kept: [{ id: '0123456789abcdef', type: 'PERSON' }], vocabulary: {}, uncountedEntries: [], namespace: 'n',
    anchors: [], mentionLookup: [], urlWritings: [],
    identities: [], dictionary: [], values: [], erasureKeys: [], pieceKeys: [], tier3Tags: [], epoch: 0, maskedBy: 'm', fingerprint: 'f', redactedLarge: 0, replaces: null,
} as unknown as RememberedFact;
/** A chat turn's answer: a fact remembered, three not kept, one offered with its text, one its masking refused. */
const CHAT_ANSWERED: CompletionStep = { ...ANSWERED, remembered: [FACT], forget: [], notKept: [{ place: 1, why: 'not_said', text: 'The sum is fourteen.' }, { place: 2, why: 'not_said' },
    { place: 4, why: 'tag_not_held' }] };
/** The same answer with each place's mark of its words: four places, the last its list's. */
const MARKS = ['a', 'b', 'c', 'd'].map((d) => d.repeat(32));
const STEPS: readonly CompletionStep[] = [ANSWERED, { ...ANSWERED, rows: [{ type: `typ_${'a'.repeat(24)}`, version: 2 }] }, { ...ANSWERED, unanswered: ['when [PERSON_0123456789abcdef] signed'] }, { ...ANSWERED, unanswered: [] },
    { ...ANSWERED, text: 'The lease.', unanswered: ['when [PERSON_0123456789abcdef] signed'] }, FAULTED, CALLED, SOUGHT, { ...SOUGHT, nameKeys: [...SOUGHT.nameKeys, ...SOUGHT.nameKeys] },
    HELD, { kind: 'unknown_tool', tool: '[PERSON_0123456789abcdef]' },
    { kind: 'unusable', why: 'form' }, { kind: 'unusable', why: 'length' }, { kind: 'unusable', why: 'text' }, CHAT_ANSWERED, { ...CHAT_ANSWERED, sameAs: MARKS },
    { ...CHAT_ANSWERED, remembered: [{ ...FACT, replaces: { document: `doc_${'a'.repeat(32)}`, because: 'wrong' } }] } as CompletionStep,
    { ...CHAT_ANSWERED, remembered: [{ ...FACT, replaces: { document: `9${'a'.repeat(31)}`, because: 'changed' } }] } as CompletionStep];

// @lesson -- red with a completion's answer read loosely (packages/masker-wire, isCompletionAnswer): a member the masker never writes -- the
// model's word on an answer, what it wrote of no form, a held call's values, a tag neither its text nor a part it leaves writes named the
// sources' -- rides along; or with a tag a part writes named the sources', a fact naming what it replaces by a fact's id, or a search's key
// two names of one text each send (packages/masker-wire, isNameKeyList), refused, failing its request.
test('@lesson a completion\'s answer is handed on in its shape on its own path: its step exactly the members of its kind, and the model\'s requests, one at least; a member more or missing, a kind of no set, a tool of none of the agent\'s, a row of no form, a call held back for nothing, a key of no form, a key of another tool\'s call than a search\'s, a tag named the sources\' that neither its text nor a part it leaves writes, twice, or of no name\'s or value\'s grammar, a list of none, no request, is the channel\'s failure; a refusal by its model\'s outcome carries its requests, another none', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const asked = {} as CompletionRequest;
    const paths: string[] = [];
    for (const step of STEPS) {
        const honest = await channelTo(t, (path) => { paths.push(path); return { status: 200, body: { step, asks: 2 } }; });
        assert.deepEqual(await honest.completion(asked, signal).catch((error: unknown) => error), { step, asks: 2 }, step.kind);
    }
    assert.deepEqual([...new Set(paths)], [MASKER_PATHS.completion]);
    for (const wrong of [
        { step: ANSWERED, asks: 0 }, { step: ANSWERED }, { step: ANSWERED, asks: 1, extra: 1 }, { step: ANSWERED, asks: 1.5 }, { step: { ...ANSWERED, complete: true }, asks: 1 },
        { step: { ...ANSWERED, from: 'yes' }, asks: 1 }, { step: { ...ANSWERED, stated: true }, asks: 1 }, { step: { ...ANSWERED, text: 7 }, asks: 1 }, { step: { ...ANSWERED, rows: [0] }, asks: 1 },
        { step: { ...ANSWERED, rows: [{ step: 1, document: DOCUMENT }] }, asks: 1 }, { step: { ...ANSWERED, rows: [{ passage: 2 }] }, asks: 1 },
        { step: { ...ANSWERED, rows: [{ type: `typ_${'a'.repeat(24)}`, version: 0 }] }, asks: 1 }, { step: { ...ANSWERED, rows: [{ type: `typ_${'a'.repeat(24)}` }] }, asks: 1 },
        { step: { ...ANSWERED, faults: { handles: [], tags: [] } }, asks: 1 }, { step: { ...FAULTED, faults: { ...FAULTED.faults, forms: -1 } }, asks: 1 },
        { step: { ...ANSWERED, unanswered: [7] }, asks: 1 }, { step: { ...ANSWERED, unanswered: 'the date' }, asks: 1 }, { step: { ...ANSWERED, unanswered: null }, asks: 1 },
        { step: { ...ANSWERED, sourced: ['[PERSON_fedcba9876543210]'] }, asks: 1 }, { step: { ...ANSWERED, sourced: ['[PERSON_0123456789abcdef]', '[PERSON_0123456789abcdef]'] }, asks: 1 },
        { step: { ...ANSWERED, text: 'The lease.' }, asks: 1 }, { step: { ...ANSWERED, text: 'The lease.', unanswered: ['when it was signed'] }, asks: 1 },
        { step: { ...ANSWERED, text: 'The lease of [PERSON_0123456789abcdef] for [RESULT_0123456789abcdef_1].', sourced: ['[RESULT_0123456789abcdef_1]'] }, asks: 1 },
        { step: { ...ANSWERED, text: 'The lease of [PERSON_0123456789abcdef] by [CARD_*1234].', sourced: ['[CARD_*1234]'] }, asks: 1 },
        { step: { ...ANSWERED, sourced: ['The lease'] }, asks: 1 }, { step: { ...ANSWERED, sourced: '[PERSON_0123456789abcdef]' }, asks: 1 }, { step: { ...ANSWERED, sourced: [] }, asks: 1 },
        { step: { ...CALLED, tool: 'answer' }, asks: 1 }, { step: { ...CALLED, tool: 'nowhere' }, asks: 1 }, { step: { ...CALLED, call: [] }, asks: 1 },
        { step: { kind: 'call', tool: 'records' }, asks: 1 }, { step: { kind: 'call', tool: 'records', call: CALLED.call }, asks: 1 },
        { step: { ...CALLED, nameKeys: SOUGHT.nameKeys }, asks: 1 }, { step: { ...SOUGHT, nameKeys: ['nk1_x'] }, asks: 1 },
        { step: { ...HELD, strays: [], malformed: [] }, asks: 1 }, { step: { ...HELD, strays: [7] }, asks: 1 },
        { step: { ...HELD, call: { depth: 'two' } }, asks: 1 }, { step: { kind: 'unknown_tool' }, asks: 1 }, { step: { kind: 'unusable', written: 'the model\'s prose' }, asks: 1 }, { step: { kind: 'unusable' }, asks: 1 }, { step: { kind: 'unusable', why: 'prose' }, asks: 1 },
        { step: { kind: 'unusable', why: 'step' }, asks: 1 }, { step: { kind: 'unusable', why: 'model' }, asks: 1 }, { step: ANSWERED, asks: 1, written: 'not sealed' },
        { step: ANSWERED, asks: 1, release: { tags: ['[ORGANIZATION_0123456789abcdef]'] }, pad: '' },
        { step: { kind: 'refused' }, asks: 1 }, [{ step: ANSWERED, asks: 1 }], null,
        { step: { ...CHAT_ANSWERED, notKept: [] }, asks: 1 }, { step: { ...ANSWERED, notKept: CHAT_ANSWERED.notKept }, asks: 1 },
        { step: { ...CHAT_ANSWERED, notKept: [{ place: 0, why: 'not_said' }] }, asks: 1 }, { step: { ...CHAT_ANSWERED, notKept: [{ place: 1, why: 'unsaid' }] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, notKept: [{ place: 1, why: 'not_said', text: 7 }] }, asks: 1 }, { step: { ...CHAT_ANSWERED, notKept: [{ place: 1, why: 'not_said', fact: 'x' }] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, remembered: [{ ...FACT, place: 0 }] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, notKept: [{ place: 4, why: 'tag_not_held', text: 'I grow [PERSON_fedcba9876543210].' }] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, remembered: [{ ...FACT, kept: [{ id: '0123456789abcdef' }] }] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, remembered: [{ ...FACT, kept: [{ id: '0123456789abcdef', type: 'PERSON', form: 'Odalys' }] }] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, remembered: [{ ...FACT, kept: undefined }] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, remembered: [{ ...FACT, memoryId: `0${FACT.memoryId.slice(1)}` }] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, sameAs: MARKS.slice(0, 3) }, asks: 1 }, { step: { ...CHAT_ANSWERED, sameAs: [...MARKS.slice(0, 3), 'e'.repeat(31)] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, sameAs: [...MARKS.slice(0, 3), 'E'.repeat(32)] }, asks: 1 }, { step: { ...ANSWERED, sameAs: MARKS }, asks: 1 }, { step: { ...CHAT_ANSWERED, sameAs: 'a' }, asks: 1 },
        { step: { ...CHAT_ANSWERED, remembered: [{ ...FACT, replaces: undefined }] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, remembered: [{ ...FACT, replaces: { document: 'doc_123', because: 'wrong' } }] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, remembered: [{ ...FACT, replaces: { document: `doc_${'a'.repeat(32)}`, because: 'wrong', version: 1 } }] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, remembered: [{ ...FACT, replaces: { document: `7${'a'.repeat(31)}`, because: 'wrong' } }] }, asks: 1 },
        { step: { ...CHAT_ANSWERED, remembered: [{ ...FACT, replaces: { document: `9${'a'.repeat(31)}`, because: 'wrong', version: 1 } }] }, asks: 1 },
    ]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).completion(asked, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 160));
    }
    const declined = await channelTo(t, () => ({ status: 422, body: { refusal: 'model_refused', asks: 2 } }));
    await assert.rejects(declined.completion(asked, signal), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'model_refused' && error.asks === 2);
    const other = await channelTo(t, () => ({ status: 422, body: { refusal: 'source_too_large' } }));
    await assert.rejects(other.completion(asked, signal), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'source_too_large' && error.asks === null);
});

// @lesson -- red with a release's answer read loosely (packages/masker-wire, isReleaseAnswer): a word beside the one bit, a bit that says it
// answered with nothing sealed, or documents or the catalog's versions of no id's form, twice or none, ride to the route, which reads it as no
// answer or as one.
test('@lesson a release\'s answer is handed on in its shape on its own path: a rendering, with what a thread keeps of it or not, the part sealed for the edge, beside either the listed documents it rests on or names and the catalog\'s versions it rests on, each an id once, or that it could not answer, false and nothing beside it; a bit of true or of no boolean, a member beside it, a sealed text of no form, a keeping of another shape, documents or versions of another, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const asked = {} as ReleaseRequest;
    const sealed = 'AAAA.BBBB.CCCC.DDDD';
    const rendered = { head: 'AAAA.BBBB.CCCC', piece: 'AAAA.BBBB.CCCC' };
    const paths: string[] = [];
    const kept = { blob: 'AAAA', erasureKeys: [`ek1_${'a'.repeat(64)}`] };
    const listed = [`doc_${'a'.repeat(32)}`, `doc_${'b'.repeat(32)}`];
    const versions = [`typ_${'a'.repeat(24)}:1`, `typ_${'a'.repeat(24)}:2`];
    for (const answer of [{ answered: false }, { sealed }, { rendered }, { rendered, kept }, { sealed, listed }, { rendered, listed: listed.slice(1) }, { rendered, kept, listed },
        { sealed, versions }, { rendered, listed, versions: versions.slice(1) }]) {
        const honest = await channelTo(t, (path) => { paths.push(path); return { status: 200, body: answer }; });
        assert.deepEqual(await honest.release(asked, signal), answer, JSON.stringify(answer));
    }
    assert.deepEqual([...new Set(paths)], [MASKER_PATHS.release]);
    for (const wrong of [{ answered: true }, { answered: 'false' }, { answered: 0 }, { answered: false, sealed }, { answered: false, cause: 'model_declined' }, { sealed: 'AAAA.BBBB' },
        { rendered, sealed }, {}, null, { sealed, kept }, { answered: false, kept }, { rendered, kept: { ...kept, pieceKeys: [] } }, { rendered, kept: { blob: 'AA AA', erasureKeys: [] } },
        { rendered, kept: { ...kept, erasureKeys: [...kept.erasureKeys, ...kept.erasureKeys] } }, { rendered, kept: { ...kept, erasureKeys: ['ek1_x'] } },
        { answered: false, listed }, { sealed, listed: [] }, { sealed, listed: [listed[0], listed[0]] }, { sealed, listed: ['doc_x'] }, { rendered, listed: listed[0] }, { listed },
        { answered: false, versions }, { sealed, versions: [] }, { sealed, versions: [versions[0], versions[0]] }, { sealed, versions: [`typ_${'a'.repeat(24)}:0`] },
        { sealed, versions: [`typ_${'a'.repeat(24)}`] }, { rendered, versions: listed }, { versions }]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).release(asked, signal), MaskerUnavailable, JSON.stringify(wrong));
    }
});

test('a forgetting\'s answer is handed on in its shape on its own path, exactly its count of sessions; a member more or missing, a count of no count, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const asked: ErasureForgetRequest = { workspace: 'prj_0123456789abcdef01234567' };
    const paths: string[] = [];
    const honest = await channelTo(t, (path) => { paths.push(path); return { status: 200, body: { sessions: 2 } }; });
    assert.deepEqual(await honest.erasureForget(asked, signal), { sessions: 2 });
    assert.deepEqual(paths, [MASKER_PATHS.erasureForget]);
    for (const wrong of [{}, { sessions: -1 }, { sessions: 1.5 }, { sessions: '2' }, { sessions: 2, workspace: asked.workspace }, [2], null]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).erasureForget(asked, signal), MaskerUnavailable, JSON.stringify(wrong));
    }
});

test('a keeping\'s answer is handed on in its shape on its own path: each identity its id and its canonical sealed, every one as wide; a member more or missing, a width of its own, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const asked = {} as ErasureKeepRequest;
    const named = { id: '0123456789abcdef', sealed: Buffer.alloc(KEPT_CANONICAL_BYTES, 7).toString('base64url') };
    const sealed: ErasureKeepAnswer = { identities: [named, { ...named, id: 'fedcba9876543210' }] };
    const paths: string[] = [];
    const honest = await channelTo(t, (path) => { paths.push(path); return { status: 200, body: sealed }; });
    assert.deepEqual(await honest.erasureKeep(asked, signal), sealed);
    assert.deepEqual(paths, [MASKER_PATHS.erasureKeep]);
    for (const wrong of [{}, { identities: [named], extra: 1 }, { identities: [{ id: named.id }] }, { identities: [{ ...named, canonical: 'odalys quenfeld' }] }, { identities: [{ ...named, id: '0123' }] },
        { identities: [{ ...named, sealed: Buffer.alloc(KEPT_CANONICAL_BYTES - 1, 7).toString('base64url') }] }, { identities: [{ ...named, sealed: `${named.sealed}A` }] },
        { identities: [{ ...named, sealed: named.sealed.replace('B', '+') }] }, { identities: Array.from({ length: MAX_ERASURE_IDENTITIES + 1 }, () => named) }, { identities: named }, [sealed], null]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).erasureKeep(asked, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 120));
    }
    const refusing = await channelTo(t, () => ({ status: 422, body: { refusal: 'wrap_key_unknown' } }));
    await assert.rejects(refusing.erasureKeep(asked, signal), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'wrap_key_unknown');
});

const HANDLED: ErasureHandlesAnswer = {
    identities: [{ id: '0123456789abcdef', erasureKeys: [EK, `ek1_${'e'.repeat(64)}`], pieceKeys: [EC, `ec1_${'c'.repeat(64)}`] }, { id: 'fedcba9876543210', erasureKeys: [], pieceKeys: [] },
        { id: '00112233445566aa', erasureKeys: [`ek1_${'d'.repeat(64)}`, `ek1_${'f'.repeat(64)}`], pieceKeys: [] }],
};

test('a confirmation\'s answer is handed on in its shape on its own path: each identity its id, a name\'s two keys or none, its words\' keys; a member more or missing, a key of another grammar or twice, one name\'s key or three, words\' keys with no name\'s, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const asked = {} as ErasureHandlesRequest;
    const paths: string[] = [];
    const honest = await channelTo(t, (path) => { paths.push(path); return { status: 200, body: HANDLED }; });
    assert.deepEqual(await honest.erasureHandles(asked, signal), HANDLED);
    assert.deepEqual(paths, [MASKER_PATHS.erasureHandles]);
    const named = HANDLED.identities[0]!;
    const { pieceKeys: _p, ...keyless } = named;
    for (const wrong of [{}, { identities: [named], extra: 1 }, { identities: [keyless] }, { identities: [{ ...named, canonical: 'odalys quenfeld' }] },
        { identities: [{ ...named, id: '0123' }] }, { identities: [{ ...named, erasureKeys: [EK, EC] }] }, { identities: [{ ...named, erasureKeys: [EK, `ek1_${'A'.repeat(64)}`] }] },
        { identities: [{ ...named, erasureKeys: [EK] }] }, { identities: [{ ...named, erasureKeys: [EK, EK] }] }, { identities: [{ ...named, erasureKeys: [EK, `ek1_${'d'.repeat(64)}`, `ek1_${'e'.repeat(64)}`] }] },
        { identities: [{ ...named, pieceKeys: [EK] }] }, { identities: [{ ...named, pieceKeys: [EC, EC] }] }, { identities: [{ ...named, erasureKeys: [] }] },
        { identities: Array.from({ length: MAX_ERASURE_IDENTITIES + 1 }, () => named) }, { identities: named }, [HANDLED], null]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).erasureHandles(asked, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 120));
    }
    const refusing = await channelTo(t, () => ({ status: 422, body: { refusal: 'material_unauthentic' } }));
    await assert.rejects(refusing.erasureHandles(asked, signal), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'material_unauthentic');
});

test('the most identities a step of an erasure names is the most a class holds: the bound of the wire, which the masker reads by, is the registry\'s', () => {
    assert.equal(MAX_ERASURE_IDENTITIES, CLASS_IDENTITIES_MOST);
});

const REWRITTEN: ErasureRewriteAnswer = {
    texts: [{ text: 'Signed by [REDACTED].', pieceKeys: [EC], vocabulary: { entries: [ENTRY], ids: ['a1'.repeat(8)] }, uncountedEntries: [`1${'w'.repeat(20)}`] },
        { text: '', pieceKeys: [], vocabulary: { entries: [], ids: [] }, uncountedEntries: [] }],
};

test('a rewrite\'s answer is handed on in its shape on its own path: each text, the keys of its pieces in clear and its vocabulary; a member more or missing, a key or an entry of another grammar or twice, a text of no text, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const asked = {} as ErasureRewriteRequest;
    const paths: string[] = [];
    const honest = await channelTo(t, (path) => { paths.push(path); return { status: 200, body: REWRITTEN }; });
    assert.deepEqual(await honest.erasureRewrite(asked, signal), REWRITTEN);
    assert.deepEqual(paths, [MASKER_PATHS.erasureRewrite]);
    const text = REWRITTEN.texts[0]!;
    for (const wrong of [{}, { texts: [text], extra: 1 }, { texts: [{ text: text.text }] }, { texts: [{ text: text.text, pieceKeys: [EC] }] }, { texts: [{ ...text, erasureKeys: [] }] },
        { texts: [{ ...text, vocabulary: [ENTRY] }] }, { texts: [{ ...text, vocabulary: { entries: [ENTRY, ENTRY], ids: [] } }] }, { texts: [{ ...text, vocabulary: { entries: ['signed'], ids: [] } }] },
        { texts: [{ ...text, uncountedEntries: ['signed'] }] }, { texts: [{ ...text, uncountedEntries: [ENTRY, ENTRY] }] }, { texts: [{ ...text, text: 7 }] },
        { texts: [{ ...text, pieceKeys: [EK] }] }, { texts: [{ ...text, pieceKeys: [EC, EC] }] }, { texts: [{ ...text, pieceKeys: EC }] }, { texts: text }, [REWRITTEN], null]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).erasureRewrite(asked, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 120));
    }
    const refusing = await channelTo(t, () => ({ status: 422, body: { refusal: 'content_too_long' } }));
    await assert.rejects(refusing.erasureRewrite(asked, signal), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'content_too_long');
});

// @lesson -- red with a part's answer taken whatever it names (channel.ts, erasureKeepPart, erasureOthers, isErasurePartAnswer): a masker that answered what a
// part found, a name or a text that held one, would hand the core what its operation keeps from it, and the core would read it.
test('@lesson a part of an erasure\'s operation, a keeping\'s or a reading\'s, is answered on its own path with how many of its parts are held and nothing else: a member more -- what it found --, a count of no count, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const held = { held: 2 };
    for (const [call, path] of [['erasureKeepPart', MASKER_PATHS.erasureKeepPart], ['erasureOthers', MASKER_PATHS.erasureOthers]] as const) {
        const asked = {} as ErasureKeepPartRequest & ErasureOthersRequest;
        const paths: string[] = [];
        const honest = await channelTo(t, (at) => { paths.push(at); return { status: 200, body: held }; });
        assert.deepEqual([await honest[call](asked, signal), paths], [held, [path]], call);
        for (const wrong of [{}, { held: 2, identities: [] }, { held: 2, texts: [[EK]] }, { texts: [[EK], []] }, { held: -1 }, { held: 1.5 }, { held: '2' }, [held], null]) {
            await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong })))[call](asked, signal), MaskerUnavailable, `${call}: ${JSON.stringify(wrong)}`);
        }
        const refusing = await channelTo(t, () => ({ status: 422, body: { refusal: 'step_parts_missing' } }));
        await assert.rejects(refusing[call](asked, signal), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'step_parts_missing');
    }
});

test('an erasure\'s reseal\'s answer is handed on in its shape on its own path, exactly its epoch and its pieces; a registry value beside them, no piece or more than a dictionary holds, an epoch of no count, is the channel\'s failure', WAITS, async (t) => {
    const signal = new AbortController().signal;
    const asked = {} as ErasureResealRequest;
    const sealed = { epoch: 2, dictionary: ['a', 'b'], given: [] };
    const paths: string[] = [];
    const honest = await channelTo(t, (path) => { paths.push(path); return { status: 200, body: sealed }; });
    assert.deepEqual(await honest.erasureReseal(asked, signal), sealed);
    assert.deepEqual(paths, [MASKER_PATHS.erasureReseal]);
    for (const wrong of [{ ...sealed, values: [] }, { epoch: 2 }, { ...sealed, dictionary: [] }, { ...sealed, dictionary: Array.from({ length: MAX_DICTIONARY_PIECES + 1 }, () => 'a') }, { ...sealed, dictionary: [7] },
        { ...sealed, epoch: -1 }, { ...sealed, epoch: '2' }, RESEAL, [sealed], null]) {
        await assert.rejects((await channelTo(t, () => ({ status: 200, body: wrong }))).erasureReseal(asked, signal), MaskerUnavailable, JSON.stringify(wrong).slice(0, 120));
    }
    const refusing = await channelTo(t, () => ({ status: 422, body: { refusal: 'epoch_not_current' } }));
    await assert.rejects(refusing.erasureReseal(asked, signal), (error: unknown) => error instanceof MaskerRefused && error.refusal === 'epoch_not_current');
});

// @lesson -- red with what is past a bound told at a write's member whatever was asked (refusals.ts, CONTENT_OF): who says a turn, or asks a
// question, is told of a content they never wrote.
test('@lesson what the masking finds too much is told at the member that holds it: a write\'s content, a turn\'s text, a search\'s question; of a tool\'s call, whose texts are many, at the call whole', () => {
    const told = (of: PayloadName) => { const answer = refusalAnswer({ refusal: 'too_many_identities', issues: null }, of); return answer.kind === 'problem' ? [answer.code, answer.issues] : answer; };
    for (const [of, path] of [['ingest', '/content'], ['chat', '/text'], ['search', '/question']] as const) assert.deepEqual(told(of), ['content_too_long', [{ path, code: 'too_many_identities' }]], of);
    assert.deepEqual(told('records'), ['content_too_long', [{ path: '', code: 'too_many_identities' }]]);
});
