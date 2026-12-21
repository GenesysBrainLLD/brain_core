// gbcap/1, the continuation (gbcap.ts): sealed under K_cont and opened back whole; each check of an opening in openContinuation's order,
// each with its own code; the copy of the key an opening is handed, zeroed on every return; the header read by anyone and changed by no
// one; each phase its own life; the request it binds read strictly.
// Invented values throughout.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeBase64url, encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { CONTINUATION_KID_LABEL, symmetricKid } from './keyring.ts';
import { ANSWER_REQUEST_MS } from '../../../../packages/masker-wire/src/index.ts';
import { CLEAR_NAMES_MOST, CLEAR_NAME_BYTES } from '../../../../packages/seal/src/index.ts';
import { CONTINUATION_SEARCH_SECONDS, openContinuation, sealContinuation, type ContinuationBody } from './gbcap.ts';

const KEY = new Uint8Array(32).fill(0x2a);
const KID = symmetricKid(KEY, CONTINUATION_KID_LABEL);
const OTHER = new Uint8Array(32).fill(0x2b);
let counter = 0;
const random = (n: number) => { counter += 1; return new Uint8Array(n).fill(counter % 251); };
const NOW = 1_800_000_000_000;
/** A copy of the ring's key, as the custody's continuationKey hands one: the opening zeroes what it is handed. */
const keyOf = (kid: string) => (kid === KID ? Uint8Array.from(KEY) : null);
const SEARCH = { op: 'search', ph: 'rehydrate' } as const;
const BODY: Omit<ContinuationBody, 'iat' | 'jti'> = {
    mid: '0f0e0d0c-0b0a-4908-8706-050403020100', ws: 'quenfeld-works', sp: ['space-1'],
    consent: { mode: 'clear', families: ['PERSON', 'AMOUNT'] }, rpk_fp: 'rpk-thumbprint', sid: 'b'.repeat(64), sub: 'subject-1', epoch: 3,
    qd: 'd'.repeat(64), rn: '5ee1d0c0ffee0042',
    material: { namespace: '051bdf696870ec9e', dictionary: { tier3: [{ type: 'AMOUNT', counter: 1, value: '£1,200' }], forms: [{ id: 'c3178abc5bb4c827', form: 'Odalys Quenfeld' }] } },
};

test('@lesson a continuation sealed under K_cont opens back whole, its header in the clear, its body nowhere else', () => {
    const text = sealContinuation({ kid: KID, key: KEY }, BODY, NOW, random, 'rehydrate');
    const opened = openContinuation(text, keyOf, NOW, SEARCH);
    assert.ok(opened.ok);
    assert.deepEqual(opened.header, { v: 1, kid: KID, op: 'search', ph: 'rehydrate', exp: NOW / 1000 + CONTINUATION_SEARCH_SECONDS });
    const { iat, jti, ...rest } = opened.body;
    assert.deepEqual(rest, BODY);
    assert.equal(iat, NOW / 1000);
    assert.match(jti, /^[0-9a-f]{32}$/u);
    for (const secret of ['Odalys', '1,200', 'subject-1', 'quenfeld-works']) assert.ok(!text.includes(secret) && !Buffer.from(text.split('.')[2]!, 'base64url').toString('latin1').includes(secret), secret);
});

test('@lesson an opening checks in its order, each its code: the format, the key, the tag, the expiry, the phase', () => {
    const text = sealContinuation({ kid: KID, key: KEY }, BODY, NOW, random, 'rehydrate');
    const [h, n, c, t] = text.split('.') as [string, string, string, string];
    const code = (x: unknown, now = NOW, keys = keyOf, expected: { op: string; ph: string } = SEARCH) => { const o = openContinuation(x, keys, now, expected); return o.ok ? 'ok' : o.code; };
    assert.equal(code(42), 'capability_malformed');
    assert.equal(code(`${h}.${n}.${c}`), 'capability_malformed');
    assert.equal(code(`${h}.${n}.${c}.${t}.x`), 'capability_malformed');
    const header = JSON.parse(Buffer.from(decodeBase64url(h)!).toString('utf8'));
    const reheader = (o: unknown) => encodeBase64url(new TextEncoder().encode(JSON.stringify(o)));
    assert.equal(code(`${reheader({ ...header, extra: 1 })}.${n}.${c}.${t}`), 'capability_malformed', 'a member more');
    assert.equal(code(`${reheader({ exp: header.exp, v: 1, kid: header.kid, op: 'search', ph: 'rehydrate' })}.${n}.${c}.${t}`), 'capability_malformed', 'another spelling of the header');
    assert.equal(code(text, NOW, () => null), 'capability_key_unknown');
    assert.equal(code(text, NOW, () => Uint8Array.from(OTHER)), 'capability_unauthentic');
    const longer = encodeBase64url(new TextEncoder().encode(`{"exp":${header.exp + 600},"kid":"${header.kid}","op":"search","ph":"rehydrate","v":1}`));
    assert.equal(code(`${longer}.${n}.${c}.${t}`), 'capability_unauthentic', 'its expiry moved: the tag fails');
    const flipped = Buffer.from(decodeBase64url(c)!);
    flipped[0] ^= 1;
    assert.equal(code(`${h}.${n}.${encodeBase64url(new Uint8Array(flipped))}.${t}`), 'capability_unauthentic');
    assert.equal(code(text, NOW + (CONTINUATION_SEARCH_SECONDS + 1) * 1000), 'capability_expired');
    assert.equal(code(text, NOW, keyOf, { op: 'chat', ph: 'generate' }), 'capability_phase_mismatch');
    assert.equal(code(text), 'ok');
});

test('@lesson an opening zeroes the copy of K_cont that keyOf hands it, on every return past the key: opened, or refused by the tag, the expiry, the phase or the body', () => {
    const text = sealContinuation({ kid: KID, key: KEY }, BODY, NOW, random, 'rehydrate');
    const [h, n, c, t] = text.split('.') as [string, string, string, string];
    const flipped = Buffer.from(decodeBase64url(c)!);
    flipped[0] ^= 1;
    const outOfGrammar = sealContinuation({ kid: KID, key: KEY }, { qd: 'not a digest' } as unknown as Omit<ContinuationBody, 'iat' | 'jti'>, NOW, random, 'rehydrate');
    const openings: ReadonlyArray<readonly [string, string, number, { readonly op: string; readonly ph: string }]> = [
        ['ok', text, NOW, SEARCH],
        ['capability_unauthentic', `${h}.${n}.${encodeBase64url(new Uint8Array(flipped))}.${t}`, NOW, SEARCH],
        ['capability_expired', text, NOW + (CONTINUATION_SEARCH_SECONDS + 1) * 1000, SEARCH],
        ['capability_phase_mismatch', text, NOW, { op: 'chat', ph: 'generate' }],
        ['capability_malformed', outOfGrammar, NOW, SEARCH],
    ];
    for (const [code, capability, now, expected] of openings) {
        const handed: Uint8Array[] = [];
        const opened = openContinuation(capability, (kid) => { const key = keyOf(kid); if (key !== null) handed.push(key); return key; }, now, expected);
        assert.equal(opened.ok ? 'ok' : opened.code, code);
        assert.equal(handed.length, 1, `${code}: one copy handed in`);
        assert.ok(handed[0]!.every((byte) => byte === 0), `${code}: the copy keyOf handed in is zeroed`);
    }
    assert.ok(KEY.every((byte) => byte === 0x2a), 'the ring\'s own key untouched: what the opening zeroes is a copy');
});

// @lesson -- red with a mark's families padded to fewer than the three a mark may tie to (gbcap.ts, sealContinuation): a mark of eight
// names at their bound, its material at its widest, is past the width its padding allows, and its question's masking fails.
test('@lesson a mark\'s families are padded to the three a mark may tie to: eight names at their bound, the material at its widest, any of the families, one length', () => {
    const names = Array.from({ length: CLEAR_NAMES_MOST }, (_, i) => `${i}`.padEnd(CLEAR_NAME_BYTES, 'n'));
    const lengths = new Set<number | string>();
    for (const cf of [[], ['PERSON'], ['PERSON', 'ORGANIZATION', 'LOCATION']] as ReadonlyArray<NonNullable<ContinuationBody['cf']>>) {
        try {
            lengths.add(sealContinuation({ kid: KID, key: KEY }, { ...BODY, cl: names, cf, ei: NOW / 1000 }, NOW, random, 'answer', 'search', BODY.material).length);
        } catch (error) {
            lengths.add(`${cf.join()}: ${String(error)}`);
        }
    }
    assert.deepEqual([...lengths].filter((length) => typeof length === 'string'), [], 'each sealed');
    assert.equal(lengths.size, 1, 'one length whatever the families');
});

// @lesson -- red with one life for every continuation (gbcap.ts, sealContinuation): a search that asks for an answer runs for the answer's
// deadline, and its continuation, alive 21 s and of the phase `rehydrate`, is refused to every call the answer makes past its 21st second.
test('@lesson each phase its own life: a continuation of the phase `answer` lives the answer\'s deadline and its grace, one of `rehydrate` 21 s; each opens for its own phase alone', () => {
    const answerSeconds = ANSWER_REQUEST_MS / 1000 + 1;
    const ANSWER = { op: 'search', ph: 'answer' } as const;
    const code = (text: string, now: number, expected: { op: string; ph: string }) => { const o = openContinuation(text, keyOf, now, expected); return o.ok ? 'ok' : o.code; };
    const answer = sealContinuation({ kid: KID, key: KEY }, BODY, NOW, random, 'answer');
    const opened = openContinuation(answer, keyOf, NOW, ANSWER);
    assert.ok(opened.ok, 'an answer\'s continuation opens for the phase `answer`');
    assert.deepEqual(opened.header, { v: 1, kid: KID, op: 'search', ph: 'answer', exp: NOW / 1000 + answerSeconds });
    assert.equal(code(answer, NOW, SEARCH), 'capability_phase_mismatch', 'and for no other');
    assert.equal(code(answer, NOW + answerSeconds * 1000, ANSWER), 'ok', 'alive at its last second');
    assert.equal(code(answer, NOW + (answerSeconds + 1) * 1000, ANSWER), 'capability_expired');
    const rows = sealContinuation({ kid: KID, key: KEY }, BODY, NOW, random, 'rehydrate');
    assert.equal(code(rows, NOW, ANSWER), 'capability_phase_mismatch', 'a search for rows opens for no answer');
    assert.equal(code(rows, NOW + CONTINUATION_SEARCH_SECONDS * 1000, SEARCH), 'ok');
    assert.equal(code(rows, NOW + (CONTINUATION_SEARCH_SECONDS + 1) * 1000, SEARCH), 'capability_expired', 'the search\'s 21 s');
});

// @lesson -- red with the body read loosely (gbcap.ts, isBody): a continuation that names no request -- no question's digest, no results
// namespace -- opens, and its material is read as lists of anything, a value of no Tier 3 type and a form of no id among them; a mark
// opens without its envelope's iat, which a masker started again reads it by.
test('@lesson the body binds the request, read strictly: the question\'s digest and the results namespace each of its grammar and present; the material read as the codec\'s types, each member checked; a mark\'s names, one at least, and its envelope\'s iat with a mark alone', () => {
    const code = (body: unknown) => {
        const o = openContinuation(sealContinuation({ kid: KID, key: KEY }, body as Omit<ContinuationBody, 'iat' | 'jti'>, NOW, random, 'answer'), keyOf, NOW, { op: 'search', ph: 'answer' });
        return o.ok ? 'ok' : o.code;
    };
    assert.equal(code(BODY), 'ok', 'the control: the honest body');
    const { qd: _qd, ...noDigest } = BODY;
    const { rn: _rn, ...noNamespace } = BODY;
    const dictionary = BODY.material.dictionary;
    const value = dictionary.tier3[0]!;
    const form = dictionary.forms[0]!;
    const withMaterial = (material: unknown) => ({ ...BODY, material });
    const withDictionary = (over: Record<string, unknown>) => withMaterial({ ...BODY.material, dictionary: { ...dictionary, ...over } });
    const wrong: ReadonlyArray<readonly [string, unknown]> = [
        ['no question\'s digest', noDigest], ['no results namespace', noNamespace],
        ['a digest in capitals', { ...BODY, qd: 'D'.repeat(64) }], ['a digest a digit short', { ...BODY, qd: 'd'.repeat(63) }], ['a digest of no text', { ...BODY, qd: 7 }],
        ['a namespace a digit past', { ...BODY, rn: `${BODY.rn}0` }], ['a namespace of another alphabet', { ...BODY, rn: 'ghijklmnopqrstuv' }],
        ['no Space', { ...BODY, sp: [] }], ['a Space twice', { ...BODY, sp: ['space-1', 'space-1'] }],
        ['a material member more', withMaterial({ ...BODY.material, clear: 'Odalys' })], ['a material namespace of no grammar', withMaterial({ ...BODY.material, namespace: 'ns' })],
        ['a dictionary member more', withDictionary({ canonicals: [] })], ['no forms', withMaterial({ ...BODY.material, dictionary: { tier3: dictionary.tier3 } })],
        ['a value of no Tier 3 type', withDictionary({ tier3: [{ ...value, type: 'PERSON' }] })], ['a counter of 0', withDictionary({ tier3: [{ ...value, counter: 0 }] })],
        ['a counter not whole', withDictionary({ tier3: [{ ...value, counter: 1.5 }] })], ['a counter past the tags\' grammar', withDictionary({ tier3: [{ ...value, counter: 1_000_000 }] })],
        ['an empty value', withDictionary({ tier3: [{ ...value, value: '' }] })], ['a value of no text', withDictionary({ tier3: [{ ...value, value: 1200 }] })],
        ['a value with a member more', withDictionary({ tier3: [{ ...value, category: 'amount' }] })], ['a value of no object', withDictionary({ tier3: ['£1,200'] })],
        ['a form of no id', withDictionary({ forms: [{ ...form, id: 'c3178abc' }] })], ['an empty form', withDictionary({ forms: [{ ...form, form: '' }] })],
        ['a form with a member more', withDictionary({ forms: [{ ...form, type: 'PERSON' }] })], ['a form of no object', withDictionary({ forms: [null] })],
        ['a mark of no name', { ...BODY, cl: [], ei: NOW / 1000 }], ['a mark with no iat', { ...BODY, cl: ['Kelmarsh'] }], ['an iat with no mark', { ...BODY, ei: NOW / 1000 }],
        ['a mark\'s iat of no count', { ...BODY, cl: ['Kelmarsh'], ei: -1 }], ['a mark\'s iat of no number', { ...BODY, cl: ['Kelmarsh'], ei: String(NOW / 1000) }],
        // @lesson -- red with a mark's families read loosely (gbcap.ts, isBody): a mark that may tie to a family of no name's, or families sealed
        // with no mark, opened.
        ['a mark\'s family of no name\'s', { ...BODY, cl: ['Kelmarsh'], cf: ['AMOUNT'], ei: NOW / 1000 }],
        ['a mark\'s families out of their order', { ...BODY, cl: ['Kelmarsh'], cf: ['LOCATION', 'PERSON'], ei: NOW / 1000 }],
        ['a mark\'s family twice', { ...BODY, cl: ['Kelmarsh'], cf: ['PERSON', 'PERSON'], ei: NOW / 1000 }], ['families with no mark', { ...BODY, cf: ['PERSON'] }],
        // @lesson -- red with a turn's conversation and own id read loosely (gbcap.ts, isBody): a kept answer bound to what no envelope named.
        ['a conversation with no turn', { ...BODY, cv: TURN.cv }], ['a turn with no conversation', { ...BODY, mg: TURN.mg }],
        ['a conversation of no grammar', { ...BODY, ...TURN, cv: 'conv_1' }], ['a turn id of the reserved form', { ...BODY, ...TURN, mg: `8${TURN.mg.slice(1)}` }],
        ['a turn id of no text', { ...BODY, ...TURN, mg: 7 }],
    ];
    for (const [what, body] of wrong) assert.equal(code(body), 'capability_malformed', what);
    assert.equal(code(withDictionary({ tier3: [], forms: [] })), 'ok', 'the control: an empty dictionary');
    assert.equal(code({ ...BODY, cl: ['Odalys Grünwald', 'Kelmarsh'], ei: NOW / 1000 }), 'ok', 'the control: a mark\'s names and its envelope\'s iat');
    assert.equal(code({ ...BODY, ...TURN }), 'ok', 'the control: a turn\'s conversation and its own id');
});

/** A turn's conversation and its own id, as its envelope names them. */
const TURN = { cv: `conv_${'c'.repeat(24)}`, mg: `0${'d'.repeat(31)}` };
