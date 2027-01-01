// @lesson The envelope's protected header and its proof's, as the one reader holds them before any statement (gbenv.ts, envelopeProof.ts):
// every member the header may carry passes, at each operation; each one it may not -- a consent's member beside its mode, another phase,
// a conversation's member on an operation of none, a member no format names -- is malformed; a segment that is not the canonical JSON of
// what it parses to is refused, the header's and the proof's; and, read for the core, a kid of no ingress key it serves is its own refusal.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { canonicalHeaderJson } from '../../anchor/src/canonicalJson.ts';
import { canonicalJson, encodeBase64url, thumbprint, type EcPublicJwk } from '../../anchor/src/index.ts';
import { ENVELOPE_OPERATIONS, readEnvelope, type EnvelopeOperation } from './gbenv.ts';
import { readEnvelopeProof } from './envelopeProof.ts';

const jwk = (): EcPublicJwk => {
    const j = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'jwk' });
    return { kty: 'EC', crv: 'P-256', x: j.x as string, y: j.y as string };
};
const INGRESS = thumbprint(jwk());
const EPK = jwk();
const RPK = jwk();
const TAIL = `${encodeBase64url(new Uint8Array(12))}.${encodeBase64url(new Uint8Array(8))}.${encodeBase64url(new Uint8Array(16))}`;
/** The operations of a conversation, as the format names them, and the members each carries, of their forms. */
const CONVERSATIONS: readonly string[] = ['chat', 'history'];
const TURN = { conv: `conv_${'d'.repeat(24)}`, csp: `space_${'b'.repeat(24)}`, msg: `0${'e'.repeat(31)}`, want: 'answer' };
const HISTORY = { conv: TURN.conv, csp: TURN.csp };

/** An honest header of `op`: an ingest's key on an ingest, a reply key elsewhere, a conversation's members on a conversation's operations. */
function honest(op: EnvelopeOperation): Record<string, unknown> {
    return {
        typ: 'gb-sealed+jwe', cty: 'application/json', alg: 'ECDH-ES', enc: 'A256GCM', v: 1, epk: EPK, kid: INGRESS, ws: `prj_${'a'.repeat(24)}`,
        sp: [`space_${'b'.repeat(24)}`], sid: 'c'.repeat(64), op, ph: 'create', consent: { mode: 'masked' }, mid: '00112233-4455-4677-8899-aabbccddeeff', iat: 1_800_000_000, exp: 1_800_000_060,
        ...(op === 'ingest' ? { idk: '00000000-0000-4000-8000-000000000001' } : { rpk: RPK }),
        ...(op === 'chat' ? TURN : op === 'history' ? HISTORY : {}),
    };
}

const compact = (header: Readonly<Record<string, unknown>>, spell: (h: Readonly<Record<string, unknown>>) => string = canonicalHeaderJson) =>
    `${encodeBase64url(Buffer.from(spell(header), 'utf8'))}..${TAIL}`;
const codeOf = (text: string, ingress?: ReadonlySet<string>) => { const read = readEnvelope(text, ingress); return read.ok ? 'ok' : read.code; };

test('every member the header may carry passes at each operation: its consent masked, clear or none; a reply key, an ingest\'s key, a conversation\'s members where each is the operation\'s', () => {
    for (const op of ENVELOPE_OPERATIONS) {
        assert.equal(codeOf(compact(honest(op))), 'ok', op);
        assert.equal(codeOf(compact({ ...honest(op), consent: { mode: 'clear' } })), 'ok', `${op}: clear`);
        assert.equal(codeOf(compact({ ...honest(op), consent: undefined })), 'ok', `${op}: no consent, the masker's consent_missing`);
        const read = readEnvelope(compact({ ...honest(op), consent: { mode: 'clear' } }));
        assert.ok(read.ok && read.header.consent?.mode === 'clear' && Object.keys(read.header.consent).join() === 'mode', `${op}: the consent as read, its mode alone`);
    }
});

test('each member the header may not carry is refused at each operation: another phase and a member no format names malformed; a consent that is no mode alone by its own code, where nothing else of the header is off', () => {
    for (const op of ENVELOPE_OPERATIONS) {
        for (const [why, consent] of [
            ['a model beside the mode', { mode: 'clear', model: 'tessa-coppervale' }], ['a model beside masked', { mode: 'masked', model: 'm' }], ['another mode', { mode: 'open' }], ['no mode', {}], ['a consent of no object', 'clear'], ['a list', ['clear']],
        ] as const) {
            assert.equal(codeOf(compact({ ...honest(op), consent })), 'consent_invalid', `${op}: ${why}`);
            assert.equal(codeOf(compact({ ...honest(op), consent, ws: 'prj acme' })), 'envelope_malformed', `${op}: ${why}, and its project of no form`);
        }
        for (const [why, over] of [
            ['another phase', { ph: 'rehydrate' }], ['a phase in capitals', { ph: 'CREATE' }], ['no phase', { ph: undefined }],
            ['a member no format names', { name: 'Tessa Coppervale' }],
        ] as const) assert.equal(codeOf(compact({ ...honest(op), ...over })), 'envelope_malformed', `${op}: ${why}`);
    }
});

// @lesson -- red with a conversation's members read as any text, or a turn's read without one of them (gbenv.ts, conversationMemberHolds and
// the loop over CONVERSATION_HEADERS): a turn's conversation, Space, id and want are what the core reads before any statement.
test('a turn carries its conversation, its Space, its own id and its want, each of its form; a history its conversation and its Space; each missing or of another form is malformed', () => {
    assert.equal(codeOf(compact(honest('chat'))), 'ok', 'the turn\'s four');
    assert.equal(codeOf(compact(honest('history'))), 'ok', 'the history\'s two');
    for (const want of ['rows', 'answer', 'reason']) assert.equal(codeOf(compact({ ...honest('chat'), want })), 'ok', `want ${want}`);
    const read = readEnvelope(compact(honest('chat')));
    assert.ok(read.ok && read.header.want === 'answer' && read.header.msg === TURN.msg && read.header.conv === TURN.conv, 'the members as read');
    for (const [why, over] of [
        ['no conversation', { conv: undefined }], ['no Space', { csp: undefined }], ['no id', { msg: undefined }], ['no want', { want: undefined }],
        ['a conversation of another form', { conv: 'TEST-conversation' }], ['a conversation in capitals', { conv: `conv_${'D'.repeat(24)}` }],
        ['a Space of another form', { csp: 'TEST-space' }], ['an id of the core\'s reserved form', { msg: `8${'e'.repeat(31)}` }],
        ['an id too short', { msg: 'e'.repeat(31) }], ['another want', { want: 'everything' }], ['a want of no text', { want: 1 }], ['a member of no text', { conv: 12_500 }],
    ] as const) assert.equal(codeOf(compact({ ...honest('chat'), ...over })), 'envelope_malformed', `chat: ${why}`);
    for (const [why, over] of [['an id', { msg: TURN.msg }], ['a want', { want: 'rows' }], ['no conversation', { conv: undefined }], ['no Space', { csp: undefined }]] as const) {
        assert.equal(codeOf(compact({ ...honest('history'), ...over })), 'envelope_malformed', `history: ${why}`);
    }
});

// @lesson -- red with a turn's gesture read loosely (gbenv.ts, CONVERSATION_OPTIONS and conversationMemberHolds' pub): a fact's id of a
// client's form, of no text, on a history, read as a gesture the core publishes by.
test('a turn may carry its asker\'s gesture, the id of a fact of the reserved form it publishes, and need not; another form, or on a history, is malformed', () => {
    const FACT = `8${'f'.repeat(31)}`;
    const read = readEnvelope(compact({ ...honest('chat'), pub: FACT }));
    assert.ok(read.ok && read.header.pub === FACT, 'the gesture as read');
    assert.ok(readEnvelope(compact(honest('chat'))).ok, 'the control: none');
    for (const [why, pub] of [['a client\'s form', `0${'f'.repeat(31)}`], ['too short', 'f'.repeat(31)], ['in capitals', `8${'F'.repeat(31)}`], ['of no text', 8]] as const) {
        assert.equal(codeOf(compact({ ...honest('chat'), pub })), 'envelope_malformed', `chat: ${why}`);
    }
    assert.equal(codeOf(compact({ ...honest('history'), pub: FACT })), 'envelope_malformed', 'history: a gesture');
});

// @lesson -- red with a turn's zone read loosely (gbenv.ts, the zone's check, and conversationMemberHolds' zone): one past UTC-12 or UTC+14,
// a fraction or no number read as the zone the core writes a turn's facts with; red with its own code taken out: a turn's zone off its
// bounds envelope_malformed; red with the header's canonical JSON refusing a negative integer (canonicalHeaderJson): a zone west of UTC malformed.
test('a turn may carry its speaker\'s zone, from -720 to 840 minutes in its one spelling, and need not; past them, a fraction or no number is zone_invalid; on a history or an ingest, malformed', () => {
    // The header spelled with its zone as a client writes it, whatever the canonical writer holds: the reader's spelling is what is read.
    const spelled = (zone: string) => `${encodeBase64url(Buffer.from(canonicalHeaderJson({ ...honest('chat'), zone: 7 }).replace('"zone":7', `"zone":${zone}`), 'utf8'))}..${TAIL}`;
    for (const zone of [540, -480, 345, 0, -720, 840]) {
        const read = readEnvelope(spelled(String(zone)));
        assert.ok(read.ok && read.header.zone === zone, `the zone as read: ${zone}`);
    }
    assert.ok(readEnvelope(compact(honest('chat'))).ok && !Object.hasOwn((readEnvelope(compact(honest('chat'))) as { header: object }).header, 'zone'), 'the control: none');
    for (const zone of ['841', '-721', '540.5', '"540"', 'null', 'true', '[540]', '1e3']) assert.equal(codeOf(spelled(zone)), 'zone_invalid', `chat: ${zone}`);
    for (const zone of ['540.0', '5.4e2', '-0', '0540']) assert.notEqual(codeOf(spelled(zone)), 'ok', `chat: ${zone}, a second spelling`);
    assert.equal(codeOf(compact({ ...honest('history'), zone: 540 })), 'envelope_malformed', 'history: a zone');
    assert.equal(codeOf(compact({ ...honest('ingest'), zone: 540 })), 'envelope_malformed', 'ingest: a zone, its payload\'s');
});

// @lesson -- red with a history's page read loosely (gbenv.ts, CONVERSATION_OPTIONS and conversationMemberHolds' lim and cur): a page
// past PAGE_MOST or of none, a cursor no page wrote, or a page on a turn, read as the page the core reads its history by.
test('a history may carry its page, its size from 1 to PAGE_MOST and its cursor as a page wrote it, and need not; another form, or on a turn, is malformed', () => {
    const read = readEnvelope(compact({ ...honest('history'), lim: 100, cur: '2147483647' }));
    assert.ok(read.ok && read.header.lim === 100 && read.header.cur === '2147483647', 'the page as read');
    assert.ok(readEnvelope(compact({ ...honest('history'), lim: 1 })).ok && readEnvelope(compact({ ...honest('history'), cur: '1' })).ok, 'each alone');
    assert.ok(readEnvelope(compact(honest('history'))).ok, 'the control: none');
    for (const [why, over] of [
        ['a size of none', { lim: 0 }], ['a size past PAGE_MOST', { lim: 101 }], ['a size as text', { lim: '2' }], ['a size of no number', { lim: null }],
        ['a cursor of none', { cur: '0' }], ['a cursor led by a zero', { cur: '01' }], ['a cursor past a thread\'s places', { cur: '2147483648' }],
        ['a cursor of a sign', { cur: '-1' }], ['a cursor as a number', { cur: 2 }],
    ] as const) assert.equal(codeOf(compact({ ...honest('history'), ...over })), 'envelope_malformed', `history: ${why}`);
    for (const over of [{ lim: 2 }, { cur: '2' }] as const) assert.equal(codeOf(compact({ ...honest('chat'), ...over })), 'envelope_malformed', `chat: ${Object.keys(over)[0]}`);
});

test('a conversation\'s members are malformed on every operation but chat and history', () => {
    for (const op of ENVELOPE_OPERATIONS) {
        if (CONVERSATIONS.includes(op)) continue;
        for (const [member, value] of Object.entries({ ...TURN, pub: `8${'f'.repeat(31)}`, lim: 2, cur: '2' })) {
            assert.equal(codeOf(compact({ ...honest(op), [member]: value })), 'envelope_malformed', `${op}: ${member}`);
        }
    }
});

test('a header that is not the canonical JSON of what it parses to is malformed: a space, another order, a member twice, an escape of a plain character', () => {
    const header = honest('search');
    const canonical = canonicalHeaderJson(header);
    assert.equal(codeOf(compact(header)), 'ok', 'the control');
    for (const [why, text] of [
        ['spaced', JSON.stringify(JSON.parse(canonical), null, 1)], ['in the order written', JSON.stringify(header)], ['a member twice', `${canonical.slice(0, -1)},"v":1}`],
        ['an escape', canonical.replace('"search"', '"\\u0073earch"')], ['a space after a colon', canonical.replace('"op":', '"op": ')],
    ] as const) assert.equal(codeOf(compact(header, () => text)), 'envelope_malformed', why);
});

test('read for the core, a kid of no ingress key it serves is ingress_key_unknown, after the header\'s form; the masker, reading with none, its custody\'s', () => {
    const header = honest('ingest');
    assert.equal(codeOf(compact(header), new Set([INGRESS])), 'ok');
    assert.equal(codeOf(compact(header), new Set([thumbprint(jwk())])), 'ingress_key_unknown');
    assert.equal(codeOf(compact(header), new Set()), 'ingress_key_unknown');
    assert.equal(codeOf(compact(header)), 'ok', 'with none');
    assert.equal(codeOf(compact({ ...header, ph: 'x' }), new Set()), 'envelope_malformed', 'the form first');
});

test('a proof\'s protected header that is not the canonical JSON of what it parses to reads as no proof, one that parses to a string no canonical JSON writes among them', () => {
    const members = { alg: 'ES256', typ: 'gbenv-proof+jws', kid: INGRESS, htu: 'https://api.example.test/v1/projects/x/search' };
    const proof = (text: string) => `${encodeBase64url(Buffer.from(text, 'utf8'))}..${encodeBase64url(new Uint8Array(64))}`;
    assert.equal(readEnvelopeProof(proof(canonicalJson(members))).ok, true, 'the control');
    for (const text of [
        JSON.stringify(members), JSON.stringify(members, null, 1), `${canonicalJson(members).slice(0, -1)},"alg":"ES256"}`,
        canonicalJson(members).replace('/search"', '/search\\ud800"'), canonicalJson(members).replace('/search"', '/search\\udc00"'),
    ]) assert.equal(readEnvelopeProof(proof(text)).ok, false, text);
});
