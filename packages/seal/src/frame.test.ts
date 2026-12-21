// The frame's length is fixed by its places, tags and handles alone (frame.ts): a value of any length within its cap, one past it, a
// handle's result whatever it holds, and every reason a slot takes fill one slot's bytes; and a rendering sealed afresh (gbreply.ts) is new each time,
// of one length for frames of one length.

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { thumbprint, type EcPublicJwk } from '../../anchor/src/index.ts';
import { FAMILY_CAPS, FRAME_CODES } from './formats.ts';
import { PAIR_BYTES, decodeFrame, encodeFrame, frameBytes, handleShown, releasedBytes, slotOf, type FramePair, type FrameSection, type FrameSlot, type PairSide } from './frame.ts';
import { sealRendered } from './gbreply.ts';

const TAGS = { PERSON: '[PERSON_0123456789abcdef]', ADDRESS: '[ADDRESS_0123456789abcdef_1]', CARD: '[CARD_*1234]' } as const;

test('a value under its cap, at it, a byte past it and every reason a tag takes: one slot\'s length, the one past its cap too_long; a tag undefined refused', () => {
    for (const [family, tag] of Object.entries(TAGS)) {
        const cap = FAMILY_CAPS[family] as number;
        const worlds = [
            slotOf(tag, { value: 'é'.repeat(Math.floor((cap - 1) / 2)) }), slotOf(tag, { value: 'x'.repeat(cap) }), slotOf(tag, { value: 'x'.repeat(cap + 1) }),
            ...FRAME_CODES.filter((code) => code !== 'value' && code !== 'undefined').map((reason) => slotOf(tag, { reason })),
        ];
        assert.deepEqual(worlds.map((slot) => slot.code), ['value', 'value', 'too_long', 'not_output', 'not_held', 'too_long'], family);
        assert.throws(() => encodeFrame([{ place: 'text', index: 0, slots: [{ tag, code: 'undefined' }] }]), TypeError, `${family}: a tag is never undefined`);
        const frames = worlds.map((slot) => encodeFrame([{ place: 'text', index: 0, slots: [slot] }]));
        assert.equal(new Set(frames.map((f) => f.length)).size, 1, `${family}: one length in every world`);
        assert.equal(frames[0]!.length, frameBytes([{ slots: [{ tag }] }]), `${family}: the length its tag alone gives`);
        frames.forEach((f, at) => assert.deepEqual(decodeFrame(f), [{ place: 'text', index: 0, slots: [worlds[at]] }], `${family}: read back`));
    }
});

test('a handle\'s rows of one size, whatever they hold, and held back: one slot\'s length, its fields read back; rows never undefined', () => {
    const handle = { kind: 'rows' as const, of: 3 };
    const tag = '[RESULT_0123456789abcdef_2]';
    const results = [
        { kind: 'rows', unread: 0, all: 3, rows: [0, 0, 0].map(() => ({ rank: 0, value: 0, unit: '' })), branch: null },
        { kind: 'rows', unread: 2, all: 3, rows: [3, 1, 2].map((rank) => ({ rank, value: -1.2345678901234567e-300 * rank, unit: '¥' })), branch: 'yes' },
    ] as const;
    const worlds = [...results.map((result) => slotOf(tag, { result }, handle)), slotOf(tag, { reason: 'not_output' }, handle)];
    const frames = worlds.map((slot) => encodeFrame([{ place: 'answer', index: 0, slots: [slot] }]));
    assert.equal(new Set(frames.map((f) => f.length)).size, 1);
    frames.forEach((f, at) => assert.deepEqual(decodeFrame(f), [{ place: 'answer', index: 0, slots: [worlds[at]] }], `read back ${at}`));
    assert.deepEqual(results.map((result) => handleShown(result)), ['none (0 of 3 rows)', '-1.2345678901234568e-300 ¥; -2.4691357802469135e-300 ¥; -3.70370367037037e-300 ¥ (3 of 3 rows, 1 of 3 read, the condition\'s yes)']);
    assert.throws(() => slotOf(tag, { result: { ...results[1], rows: results[1].rows.map((row) => ({ ...row, rank: 1 })) } }, handle), TypeError, 'a rank twice');
    for (const unit of ['€', 'ABCDEFGH', 'eur', 'EUR ']) {
        assert.throws(() => slotOf(tag, { result: { ...results[1], rows: results[1].rows.map((row) => ({ ...row, unit })) } }, handle), TypeError, `${unit}: no unit of the layout`);
    }
    assert.throws(() => slotOf(tag, { value: 'TEST' }, handle), TypeError, 'a handle\'s value is its result');
    assert.throws(() => slotOf(tag, { reason: 'undefined', result: { kind: 'number', unread: 0, all: 3, branch: null } }, handle), TypeError, 'rows are never undefined');
});

// @lesson -- red with a row not chosen written as it was given (packages/seal/src/frame.ts, writeResult), or read back with a value or a unit
// (readResult): the frame would carry what the result did not choose.
test('@lesson a row not chosen is written with no value and no unit whatever it carries, the frame the one of a row given none; read back, a row not chosen holding either is refused', () => {
    const handle = { kind: 'rows' as const, of: 3 };
    const tag = '[RESULT_0123456789abcdef_2]';
    const rowsOf = (value: number, unit: string) => [{ rank: 1, value: 12.5, unit: 'EUR' }, { rank: 0, value, unit }, { rank: 0, value: -0.5, unit: '%' }];
    const frameOf = (value: number, unit: string) => encodeFrame([{ place: 'answer', index: 0, slots: [slotOf(tag, { result: { kind: 'rows', unread: 0, all: 3, rows: rowsOf(value, unit), branch: null } }, handle)] }]);
    const none = encodeFrame([{ place: 'answer', index: 0, slots: [slotOf(tag, { result: { kind: 'rows', unread: 0, all: 3, rows: rowsOf(0, '').map((r) => (r.rank === 0 ? { rank: 0, value: 0, unit: '' } : r)), branch: null } }, handle)] }]);
    assert.deepEqual(frameOf(-1234.75, 'USD'), none, 'a row not chosen carrying a value and a unit');
    assert.deepEqual(frameOf(0, ''), none, 'the control: one carrying none');
    const read = decodeFrame(none)?.[0]?.slots[0]?.result as { rows: unknown[] } | undefined;
    assert.deepEqual(read?.rows, [{ rank: 1, value: 12.5, unit: 'EUR' }, { rank: 0, value: 0, unit: '' }, { rank: 0, value: 0, unit: '' }]);
    // A frame whose row not chosen holds a value, or a unit: no frame of the layout. A row's place: the place's 5 bytes, the slot's tag, code
    // and handle, the counts' 8, 20 bytes a row -- its rank, its value, its unit.
    const rowAt = (n: number) => 5 + 1 + tag.length + 1 + 5 + 8 + 20 * n;
    for (const [what, at, byte] of [['a value', rowAt(1) + 4, 0x40], ['a unit', rowAt(2) + 12, 0x45]] as const) {
        const forged = Uint8Array.from(none);
        forged[at] = byte;
        assert.equal(decodeFrame(forged), null, what);
    }
});

/**
 * The slot of a rows result ranked `ranks`, or the error that refused it, its work counted: each row's reads of its rank, by its place,
 * and the checks of a count made (Number.isInteger's calls), the result's own two among them.
 */
function rankWork(ranks: readonly number[]): { readonly slot: unknown; readonly reads: number[]; readonly checks: number } {
    const reads = ranks.map(() => 0);
    const rows = ranks.map((rank, i) => new Proxy({ rank, value: 1.5, unit: 'EUR' }, {
        get: (row, key, receiver) => { if (key === 'rank') reads[i] = (reads[i] as number) + 1; return Reflect.get(row, key, receiver); },
    }));
    const checks = mock.method(Number, 'isInteger');
    const handle = { kind: 'rows' as const, of: ranks.length };
    try {
        return { slot: slotOf('[RESULT_0123456789abcdef_2]', { result: { kind: 'rows', unread: 0, all: ranks.length, rows, branch: null } }, handle), reads, checks: checks.mock.callCount() };
    } catch (error) {
        return { slot: error, reads, checks: checks.mock.callCount() };
    } finally {
        checks.mock.restore();
    }
}

// @lesson -- red with a row's rank read or checked a second time (packages/seal/src/frame.ts, rowsHold), as a pass of its own over the
// rows does: the work of a frame's rows doubled for the verdict one pass gives.
test('@lesson a rows result\'s slot reads each row\'s rank once and checks it once: some, all or none chosen, held, a row more, chosen or not, one check more; a rank twice, past those chosen, past the rows or of no count, or the last place chosen left empty, refused, each rank read once there too', () => {
    for (const ranks of [[2, 0, 1], [3, 1, 2], [0, 0, 0]]) {
        const { slot, reads, checks } = rankWork(ranks);
        assert.equal((slot as FrameSlot).code, 'value', `${ranks}: held`);
        assert.deepEqual(reads, [1, 1, 1], `${ranks}: each rank read once`);
        assert.equal(rankWork([...ranks, 0]).checks - checks, 1, `${ranks}: a row not chosen more, one check more`);
        assert.equal(rankWork([...ranks, ranks.filter((rank) => rank !== 0).length + 1]).checks - checks, 1, `${ranks}: a row chosen more, one check more`);
    }
    for (const [ranks, what] of [[[1, 1, 0], 'a rank twice'], [[1, 3, 0], 'a rank past those chosen'], [[1, 4, 0], 'a rank past the rows'],
        [[1, 1.5, 0], 'a rank of no count'], [[1, -1, 0], 'a rank below none'], [[1, 2, 4], 'the last place chosen left empty']] as const) {
        const { slot, reads } = rankWork(ranks);
        assert.ok(slot instanceof TypeError, `${what}: refused`);
        assert.deepEqual(reads, [1, 1, 1], `${what}: each rank read once`);
    }
});

// @lesson -- red with a choice of a number or a yes or no laid out with no branch (packages/seal/src/frame.ts, writeResult and readResult),
// or a result not defined laid out as zeros (readUndefined): the client could not tell which side a choice took, nor what a result not
// defined had read.
test('@lesson a number\'s and a yes or no\'s results, a choice\'s branch named, and each not defined beside what it read and its branch: one slot\'s length for its kind, its fields read back, its text naming the branch', () => {
    const tag = '[RESULT_0123456789abcdef_3]';
    for (const [handle, results, shown] of [
        [{ kind: 'number', of: 2 }, [
            { kind: 'number', unread: 0, all: 2, value: 1250.75, unit: 'USD', branch: null }, { kind: 'number', unread: 1, all: 4, value: -0.5, unit: '%', branch: 'yes' },
            { kind: 'number', unread: 0, all: 4, value: 3, unit: '', branch: 'no' },
        ], ['1250.75 USD', '-0.5% (3 of 4 read, the condition\'s yes)', '3 (the condition\'s no)']],
        [{ kind: 'boolean', of: 2 }, [
            { kind: 'boolean', unread: 0, all: 2, answer: 'yes', branch: null }, { kind: 'boolean', unread: 2, all: 4, answer: 'no', branch: 'no' },
        ], ['yes', 'no (2 of 4 read, the condition\'s no)']],
    ] as const) {
        const undefinedOnes = [
            { kind: handle.kind, unread: 1, all: 2, branch: null }, { kind: handle.kind, unread: 0, all: 4, branch: 'yes' }, { kind: handle.kind, unread: 4, all: 4, branch: 'no' },
        ] as const;
        const worlds = [...results.map((result) => slotOf(tag, { result }, handle)), ...undefinedOnes.map((result) => slotOf(tag, { reason: 'undefined', result }, handle)),
            slotOf(tag, { reason: 'not_held' }, handle)];
        const frames = worlds.map((slot) => encodeFrame([{ place: 'steps', index: 0, slots: [slot] }]));
        assert.equal(new Set(frames.map((f) => f.length)).size, 1, `${handle.kind}: one length in every world`);
        assert.equal(frames[0]!.length, frameBytes([{ slots: [{ tag, handle }] }]), `${handle.kind}: the length its kind alone gives`);
        frames.forEach((f, at) => assert.deepEqual(decodeFrame(f), [{ place: 'steps', index: 0, slots: [worlds[at]] }], `${handle.kind}: read back ${at}`));
        assert.deepEqual(results.map((result) => handleShown(result)), shown, `${handle.kind}: the text`);
        assert.throws(() => slotOf(tag, { reason: 'undefined', result: { kind: handle.kind, unread: 3, all: 2, branch: null } }, handle), TypeError, `${handle.kind}: unread past all`);
        assert.throws(() => slotOf(tag, { reason: 'undefined', result: { ...results[0], kind: handle.kind } } as never, handle), TypeError, `${handle.kind}: a value not defined`);
    }
});

test('a rendering sealed afresh: a new ephemeral key and IV each time, one length for frames of one length', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const signer = { kid: thumbprint(publicKey.export({ format: 'jwk' }) as EcPublicJwk), sign: (bytes: Uint8Array) => sign('sha256', bytes, { key: privateKey, dsaEncoding: 'ieee-p1363' }) };
    const replyKey = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'jwk' }) as EcPublicJwk;
    const frameOf = (value: string): Uint8Array => encodeFrame([{ place: 'text', index: 0, slots: [slotOf(TAGS.PERSON, { value })] }] satisfies FrameSection[]);
    const request = { replyKey, operationId: 'search', proof: 'TEST.proof', result: '{"data":[]}' };
    const one = sealRendered({ ...request, frame: frameOf('A') }, signer);
    const two = sealRendered({ ...request, frame: frameOf('A much longer name than the first') }, signer);
    assert.notEqual(one.head.split('.')[1], two.head.split('.')[1], 'another ephemeral key');
    assert.notEqual(one.piece.split('.')[0], two.piece.split('.')[0], 'another IV');
    assert.equal(one.head.length, two.head.length);
    assert.equal(one.piece.length, two.piece.length);
});

// @lesson -- red with a released answer's text written at its own length, or its picks at their number of picks (frame.ts,
// writeReleased): the frame's length would say how long its model wrote or what its answer rests on. Red too with a release's answer
// held to no list of where it comes from (RELEASED_FROM): a model that does not know, sealed for the reader as though it answered.
test('@lesson a released answer is one length whatever it holds: an answer of the memory or of what its model knows, a text of one byte or of 8,192, picks set or not; read back as written; a text past its width, and one from no list of where a released answer comes from, refused both ways', () => {
    const slots = [slotOf('[ORGANIZATION_0123456789abcdef]', { value: 'TEST Kelmarsh Holdings' })];
    const none = { rows: [false, false], reads: [false], units: [false], handles: [false] };
    const worlds = [
        { from: 'memory', complete: false, total: 0, text: 'T', picks: { ...none, rows: [true, true], reads: [true] } },
        { from: 'memory', complete: true, total: 4, text: 'é'.repeat(4_096), picks: { rows: [false, true], reads: [false], units: [true], handles: [true] } },
        { from: 'knowledge', complete: false, total: 0, text: 'x'.repeat(8_192), picks: { ...none, handles: [true] } },
        { from: 'knowledge', complete: false, total: 0, text: 'TEST from what I know.', picks: none },
    ] as const;
    const frames = worlds.map((released) => encodeFrame([{ place: 'released', index: 0, slots, released }]));
    assert.equal(new Set(frames.map((f) => f.length)).size, 1, 'one length in every world');
    assert.equal(frames[0]!.length, frameBytes([{ slots: [{ tag: slots[0]!.tag }], released: { picks: none } }]), 'the length its slots and its candidates alone give');
    frames.forEach((f, at) => assert.deepEqual(decodeFrame(f), [{ place: 'released', index: 0, slots, released: worlds[at] }], `read back ${at}`));
    assert.throws(() => encodeFrame([{ place: 'released', index: 0, slots, released: { ...worlds[2], text: 'x'.repeat(8_193) } }]), TypeError, 'a text past its width');
    for (const from of ['unknown', null, 'answered']) {
        assert.throws(() => encodeFrame([{ place: 'released', index: 0, slots, released: { ...worlds[3], from } as never }]), TypeError, `written from ${String(from)}`);
    }
    // Its first byte, where it comes from, read back of each value but RELEASED_FROM's: a handle picked, which either may rest on.
    const at = frames[2]!.length - releasedBytes(none);
    for (const byte of [0, 1, 2, 3, 255]) {
        const bytes = Uint8Array.from(frames[2]!);
        bytes[at] = byte;
        assert.equal(decodeFrame(bytes)?.[0]?.released?.from ?? null, (['memory', 'knowledge'] as const)[byte] ?? null, `its byte ${byte}`);
    }
    assert.throws(() => encodeFrame([{ place: 'answer', index: 0, slots, released: worlds[0] }]), TypeError, 'a released part on another place');
    assert.throws(() => encodeFrame([{ place: 'released', index: 0, slots }]), TypeError, 'a released place with no part');
});

// @lesson -- red with a release's part written at the length of what it found (frame.ts, writePart, PART_BYTES): the frame's length would
// tell the core whether the release found any part of its question, and how much; red too with one written of no layout, or on another place.
test('@lesson a release\'s part is one length whatever it found: of the memory or of what its model knows, a text of one byte or of 8,192, or none; read back as written; a text past its width, a from of no list, a text of none beyond the memory, a part on another place or a place of none, and one past index 0, refused', () => {
    const slots = [slotOf('[ORGANIZATION_0123456789abcdef]', { value: 'TEST Kelmarsh Holdings' })];
    const worlds = [
        { from: 'memory', text: 'T' }, { from: 'memory', text: 'é'.repeat(4_096) }, { from: 'knowledge', text: 'x'.repeat(8_192) }, { from: 'memory', text: '' },
    ] as const;
    const frames = worlds.map((part) => encodeFrame([{ place: 'answer', index: 0, slots }, { place: 'part', index: 0, slots, part }]));
    assert.equal(new Set(frames.map((f) => f.length)).size, 1, 'one length in every world');
    assert.equal(frames[0]!.length, frameBytes([{ slots: [{ tag: slots[0]!.tag }] }, { slots: [{ tag: slots[0]!.tag }], part: true }]), 'the length its slots alone give');
    frames.forEach((f, at) => assert.deepEqual(decodeFrame(f), [{ place: 'answer', index: 0, slots }, { place: 'part', index: 0, slots, part: worlds[at] }], `read back ${at}`));
    const write = (section: FrameSection) => () => encodeFrame([section]);
    assert.throws(write({ place: 'part', index: 0, slots, part: { from: 'memory', text: 'x'.repeat(8_193) } }), TypeError, 'a text past its width');
    for (const from of ['unknown', null]) assert.throws(write({ place: 'part', index: 0, slots, part: { from, text: 'T' } as never }), TypeError, `from ${String(from)}`);
    assert.throws(write({ place: 'part', index: 0, slots, part: { from: 'knowledge', text: '' } }), TypeError, 'none beyond the memory');
    assert.throws(write({ place: 'answer', index: 0, slots, part: worlds[0] }), TypeError, 'a part on another place');
    assert.throws(write({ place: 'part', index: 0, slots }), TypeError, 'a part\'s place with none');
    assert.throws(write({ place: 'part', index: 1, slots, part: worlds[0] }), TypeError, 'past index 0');
});

// @lesson -- red with a pair's side as wide as its own family's cap, or with any rule of its reader taken out (frame.ts, writePair, readPair,
// readSide): a side of another type or code, a length past its cap, a length beside a code that is no value, a value not UTF-8, a byte past it.
test('@lesson a pair the judge is unsure of is one length whatever it holds: none, a pair of persons or of organizations, a value at its family\'s cap or past it, a reason; read back as written; a pair breaking a rule refused both ways', () => {
    const [A, B] = ['0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b'];
    const side = (id: string, type: PairSide['type'], value?: string): PairSide => (value === undefined ? { id, type, code: 'not_held' } : { id, type, code: 'value', value });
    const held = (a = side(A, 'PERSON', 'Greta Lindqvist'), b = side(B, 'PERSON', 'G. Lindqvist')): FramePair => ({ held: true, of: 3, threshold: 0.5, score: 0.47, a, b });
    const worlds: FramePair[] = [
        { held: false }, held(), held(side(A, 'ORGANIZATION', 'x'.repeat(128)), side(B, 'LOCATION', 'é'.repeat(32))), held(side(A, 'PERSON'), { id: B, type: 'PERSON', code: 'too_long' }),
        held(side(A, 'PERSON', 'Greta'), { id: B, type: 'ORGANIZATION', code: 'not_output' }),
    ];
    const frames = worlds.map((pair, index) => encodeFrame([{ place: 'pair', index, slots: [], pair }]));
    assert.deepEqual([...new Set(frames.map((f) => f.length))], [5 + PAIR_BYTES], 'one length in every world');
    assert.equal(frames[0]!.length, frameBytes([{ slots: [], pair: worlds[0] }]));
    frames.forEach((f, index) => assert.deepEqual(decodeFrame(f), [{ place: 'pair', index, slots: [], pair: worlds[index] }], `world ${index} read back`));
    assert.ok(frames[0]!.subarray(5).every((b) => b === 0), 'none, every byte of its record zero');
    const refused: FramePair[] = [
        held(side(B, 'PERSON', 'Greta'), side(A, 'PERSON', 'Lindqvist')), held(side(A, 'PERSON', 'x'.repeat(65))), { ...held(), of: 0 } as FramePair, { ...held(), score: 1.5 } as FramePair,
        held(side(A, 'PERSON', ''), side(B, 'PERSON')), held({ id: 'A'.repeat(16), type: 'PERSON', code: 'not_held' }),
    ];
    for (const pair of refused) assert.throws(() => encodeFrame([{ place: 'pair', index: 0, slots: [], pair }]), TypeError, JSON.stringify(pair));
    assert.throws(() => encodeFrame([{ place: 'pair', index: 0, slots: [slotOf(TAGS.PERSON, { value: 'x' })], pair: held() }]), TypeError, 'a pair holds no slot');
    assert.throws(() => encodeFrame([{ place: 'text', index: 0, slots: [], pair: held() }]), TypeError, 'a pair on another place');
    const good = encodeFrame([{ place: 'pair', index: 0, slots: [], pair: held() }]);
    const broken = (at: number, value: number) => { const f = good.slice(); f[at] = value; return decodeFrame(f); };
    const sideAt = 5 + 21;
    assert.deepEqual([broken(5, 2), broken(sideAt + 16, 0), broken(sideAt + 16, 4), broken(sideAt + 17, 3), broken(sideAt + 17, 9), broken(sideAt + 20 + 64, 1)], [null, null, null, null, null, null]);
    // A side of a value's length coded as no value -- not output, not held, too long --, and a value whose first byte begins no UTF-8.
    assert.deepEqual([broken(sideAt + 17, 1), broken(sideAt + 17, 2), broken(sideAt + 17, 4), broken(sideAt + 20, 0xff)], [null, null, null, null]);
    // The record's last side, an organization's, 148 bytes past the first (an id, a type, a code, a length and 128 bytes of value), its
    // length past the widest value a side holds: no value read past its own bytes.
    const last = encodeFrame([{ place: 'pair', index: 0, slots: [], pair: held(side(A, 'PERSON', 'Greta'), side(B, 'ORGANIZATION', 'Acme')) }]);
    const past = last.slice();
    new DataView(past.buffer, past.byteOffset).setUint16(sideAt + 148 + 18, 200);
    assert.deepEqual([decodeFrame(last) === null, decodeFrame(past)], [false, null], 'a length past the cap');
    const none = encodeFrame([{ place: 'pair', index: 0, slots: [], pair: { held: false } }]);
    none[5 + PAIR_BYTES - 1] = 1;
    assert.equal(decodeFrame(none), null, 'none holding a byte');
    const counted = good.slice();
    counted[4] = 1;
    assert.equal(decodeFrame(counted), null, 'a pair\'s section of a slot');
});

// @lesson -- red with a pair's threshold or score held only inside 0 to 1, or past it (packages/seal/src/frame.ts, isScore): a record at an
// end refused both ways, or one a binary64 past an end written and read.
test('@lesson a pair\'s threshold and score at 0 and at 1 are written and read back byte for byte; the nearest binary64 past each end, -Number.MIN_VALUE and 1 + Number.EPSILON, refused both ways, the threshold\'s and the score\'s', () => {
    const [A, B] = ['0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b'];
    const held = (threshold: number, score: number): FramePair => ({ held: true, of: 1, threshold, score, a: { id: A, type: 'PERSON', code: 'not_held' }, b: { id: B, type: 'PERSON', code: 'not_held' } });
    const good = encodeFrame([{ place: 'pair', index: 0, slots: [], pair: held(0.5, 0.45) }]);
    // The record from byte 5, its held byte and its count first: its threshold at byte 10, its score at 18.
    const bent = (threshold: number, score: number) => {
        const f = good.slice();
        const view = new DataView(f.buffer, f.byteOffset);
        view.setFloat64(10, threshold);
        view.setFloat64(18, score);
        return f;
    };
    for (const [threshold, score] of [[0, 0.45], [1, 0.45], [0.5, 0], [0.5, 1], [0, 0], [1, 1]] as const) {
        const frame = bent(threshold, score);
        assert.deepEqual(decodeFrame(frame), [{ place: 'pair', index: 0, slots: [], pair: held(threshold, score) }], `${threshold} and ${score} read back`);
        let written: Uint8Array | null = null;
        assert.doesNotThrow(() => { written = encodeFrame([{ place: 'pair', index: 0, slots: [], pair: held(threshold, score) }]); }, `${threshold} and ${score} written`);
        assert.deepEqual(written, frame, `${threshold} and ${score} written byte for byte`);
    }
    for (const past of [-Number.MIN_VALUE, 1 + Number.EPSILON]) {
        for (const [threshold, score] of [[past, 0.45], [0.5, past]] as const) {
            assert.equal(decodeFrame(bent(threshold, score)), null, `${threshold} and ${score} read`);
            assert.throws(() => encodeFrame([{ place: 'pair', index: 0, slots: [], pair: held(threshold, score) }]), TypeError, `${threshold} and ${score} written`);
        }
    }
});
