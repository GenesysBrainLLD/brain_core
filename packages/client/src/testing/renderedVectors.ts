// TEST MATERIAL ONLY. The group `rendered` of packages/client/vectors.json (docs/architecture/formats/client.md, "The rendered reply,
// gbreply/1"), written by vectors.ts with neither client nor the masker's writer: node:crypto, the canonical JSON both take, and a
// frame laid out by the few lines below, so that a mistake in a reader or in packages/seal/src/frame.ts is not cancelled here. Each
// honest rendering is written byte for byte but its signature, ES256 and randomized, kept from the file while it verifies; each refused
// case is a check of the client's, in its order, built on an honest one. Its keys are the file's, minted once.

import { createCipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, sign, verify } from 'node:crypto';
import { canonicalJson } from '../../../anchor/src/canonicalJson.ts';
import { ANSWER_MOST_DEPTH, RENDERED_MEMBERS } from '../../../seal/src/formats.ts';
import { ReleasedSearchAnswer, SearchAnswer } from '../../../surface/src/schemas/content.ts';

export type RenderKey = { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string; readonly d: string; readonly thumbprint: string };

const b64 = (bytes: Uint8Array | string): string => Buffer.from(bytes).toString('base64url');
/** Objects `levels` deep, a text at the bottom: a member nested to a depth, of the form a canonical JSON writes. */
const deepObject = (levels: number): unknown => (levels === 0 ? 'TEST' : { a: deepObject(levels - 1) });
const sha = (bytes: Uint8Array | string): Buffer => createHash('sha256').update(bytes).digest();
const u32 = (n: number) => Buffer.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
const concatKdf = (shared: Uint8Array) => sha(Buffer.concat([u32(1), shared, u32(7), Buffer.from('A256GCM'), u32(0), u32(0), u32(256)]));
const publicOf = ({ kty, crv, x, y }: RenderKey) => ({ kty, crv, x, y });
const privateOf = (key: RenderKey) => createPrivateKey({ key: { kty: key.kty, crv: key.crv, x: key.x, y: key.y, d: key.d }, format: 'jwk' });
const publicKeyOf = (key: RenderKey) => createPublicKey({ key: publicOf(key), format: 'jwk' });

/** The caps of the client format's table, by family; a handle's width, by kind and size. */
export const CAPS: Readonly<Record<string, number>> = {
    PERSON: 64, ORGANIZATION: 128, LOCATION: 64, EMAIL: 256, PHONE: 128, IDENTIFIER: 128, DOMAIN: 256, AMOUNT: 64, ADDRESS: 128, DOB: 64, CARD: 9,
};
const width = (kind: string | null, of: number): number => (kind === null ? 0 : kind === 'number' ? 25 : kind === 'boolean' ? 10 : 9 + 20 * of);
const PLACES = ['text', 'brief', 'answer', 'steps', 'released', 'part', 'form', 'pair', 'now', 'beside'];
const FROM = ['memory', 'knowledge'];
/** A released answer's text's bytes, as docs/architecture/formats/client.md fixes them. */
const RELEASED_TEXT = 8192;
const CODES = ['value', 'not_output', 'not_held', 'undefined', 'too_long'];
const KINDS = [null, 'number', 'boolean', 'rows'];

type Branch = 'yes' | 'no' | null;
/** A handle's result as docs/architecture/formats/client.md lays it out: its counts, then a number and its unit, a yes or no, or its rows; then a choice's branch. */
type Result =
    | { kind: 'number'; unread: number; all: number; value: number; unit: string; branch: Branch }
    | { kind: 'boolean'; unread: number; all: number; answer: 'yes' | 'no'; branch: Branch }
    | { kind: 'rows'; unread: number; all: number; rows: Array<{ rank: number; value: number; unit: string }>; branch: Branch };
/** A result not defined: its counts and its branch, every field between them zero. */
type Undefined = { kind: 'number' | 'boolean'; unread: number; all: number; branch: Branch };
type Slot = { tag: string; value?: string; reason?: string; result?: Result | Undefined; handle?: { kind: string | null; of: number } };

const branchByte = (branch: Branch): Buffer => Buffer.of(branch === null ? 0 : branch === 'yes' ? 1 : 2);
const countsOf = (result: { unread: number; all: number }): Buffer => {
    const counts = Buffer.alloc(8);
    counts.writeUInt32BE(result.unread, 0);
    counts.writeUInt32BE(result.all, 4);
    return counts;
};

/** A result's bytes, laid out as docs/architecture/formats/client.md says: the counts, then its kind's fields, a unit's UTF-8 and zeros to 8 bytes, then its branch. */
function resultBytes(result: Result): Buffer {
    const unit = (text: string) => { const out = Buffer.alloc(8); Buffer.from(text, 'utf8').copy(out); return out; };
    const number = (value: number) => { const out = Buffer.alloc(8); out.writeDoubleBE(value); return out; };
    if (result.kind === 'number') return Buffer.concat([countsOf(result), number(result.value), unit(result.unit), branchByte(result.branch)]);
    if (result.kind === 'boolean') return Buffer.concat([countsOf(result), Buffer.of(result.answer === 'yes' ? 1 : 0), branchByte(result.branch)]);
    const rows = result.rows.map((row) => { const rank = Buffer.alloc(4); rank.writeUInt32BE(row.rank); return Buffer.concat([rank, number(row.value), unit(row.unit)]); });
    return Buffer.concat([countsOf(result), ...rows, branchByte(result.branch)]);
}

/** A result not defined, laid out as docs/architecture/formats/client.md says: its counts, zeros where its kind's fields stand, its branch. */
const undefinedBytes = (result: Undefined): Buffer => Buffer.concat([countsOf(result), Buffer.alloc(width(result.kind, 0) - 9), branchByte(result.branch)]);

/** A result as docs/architecture/formats/client.md says a client shows it: a number by ECMAScript's shortest form and its unit, rows by their ranks; its notes. */
function shownOf(result: Result): string {
    const notes = [...(result.unread === 0 ? [] : [`${result.all - result.unread} of ${result.all} read`]), ...(result.branch === null ? [] : [`the condition's ${result.branch}`])];
    const after = notes.length === 0 ? '' : ` (${notes.join(', ')})`;
    const number = (value: number, unit: string) => (unit === '' ? `${value}` : unit === '%' ? `${value}%` : `${value} ${unit}`);
    if (result.kind === 'number') return `${number(result.value, result.unit)}${after}`;
    if (result.kind === 'boolean') return `${result.answer}${after}`;
    const chosen = result.rows.filter((row) => row.rank > 0).sort((a, b) => a.rank - b.rank);
    return `${chosen.length === 0 ? 'none' : chosen.map((row) => number(row.value, row.unit)).join('; ')} (${[`${chosen.length} of ${result.rows.length} rows`, ...notes].join(', ')})`;
}
/** A released answer's part after its slots, as docs/architecture/formats/client.md lays it out. */
type Released = { from: string; complete: boolean; total: number; text: string; picks: { rows: boolean[]; reads: boolean[]; units: boolean[]; handles: boolean[] } };
/** A release's part after its slots, as docs/architecture/formats/client.md lays it out: where it comes from, its text, empty where it found nothing. */
type Part = { from: string; text: string };
/** A side of a pair, as a frame reads it: its identity's id, its type, its code, and its value where its code is `value`. */
type Side = { id: string; type: string; code: string; value?: string };
/** A record of a pair the judge is unsure of, or none past them, as a frame reads it. */
type Pair = { held: false } | { held: true; of: number; threshold: number; score: number; a: Side; b: Side };
type Section = { place: string; index: number; slots: Slot[]; released?: Released; part?: Part; pair?: Pair };

/** The types a pair's side names, by their byte from 1; a side's value at 128 bytes, the widest cap of a name's family, whatever its type. */
const PAIR_TYPES = ['PERSON', 'ORGANIZATION', 'LOCATION'];
const SIDE_VALUE = 128;
const SIDE = 16 + 1 + 1 + 2 + SIDE_VALUE;
/** A pair's record: whether held, how many, the threshold, the score, its two sides. */
const PAIR = 1 + 4 + 8 + 8 + 2 * SIDE;

/** A pair's record, laid out as docs/architecture/formats/client.md says: none every byte zero; else held, its counts and numbers, each side at its width. */
function pairBytes(pair: Pair): Buffer {
    const out = Buffer.alloc(PAIR);
    if (!pair.held) return out;
    out[0] = 1;
    out.writeUInt32BE(pair.of, 1);
    out.writeDoubleBE(pair.threshold, 5);
    out.writeDoubleBE(pair.score, 13);
    [pair.a, pair.b].forEach((side, k) => {
        const at = 21 + k * SIDE;
        out.write(side.id, at, 'latin1');
        out[at + 16] = PAIR_TYPES.indexOf(side.type) + 1;
        out[at + 17] = CODES.indexOf(side.code);
        const value = Buffer.from(side.value ?? '', 'utf8');
        out.writeUInt16BE(value.length, at + 18);
        value.copy(out, at + 20);
    });
    return out;
}

/** A release's part's bytes, laid out as docs/architecture/formats/client.md says: its from, its text's length, its text at its width. */
function partBytes(part: Part): Buffer {
    const head = Buffer.alloc(3);
    head[0] = FROM.indexOf(part.from);
    const text = Buffer.from(part.text, 'utf8');
    head.writeUInt16BE(text.length, 1);
    const padded = Buffer.alloc(RELEASED_TEXT);
    text.copy(padded);
    return Buffer.concat([head, padded]);
}

/** A released answer's bytes, laid out as docs/architecture/formats/client.md says: its from, completeness and total, its text at its width, its counts, its picks. */
function releasedBytes(released: Released): Buffer {
    const head = Buffer.alloc(8);
    head[0] = FROM.indexOf(released.from);
    head[1] = released.complete ? 1 : 0;
    head.writeUInt32BE(released.total, 2);
    const text = Buffer.from(released.text, 'utf8');
    head.writeUInt16BE(text.length, 6);
    const padded = Buffer.alloc(RELEASED_TEXT);
    text.copy(padded);
    const lists = [released.picks.rows, released.picks.reads, released.picks.units, released.picks.handles];
    const counts = Buffer.alloc(8);
    lists.forEach((list, at) => counts.writeUInt16BE(list.length, 2 * at));
    return Buffer.concat([head, padded, counts, Buffer.from(lists.flat().map((pick) => (pick ? 1 : 0)))]);
}

/** A slot's family: a tag's type, a card's CARD, as docs/architecture/formats/client.md reads it off the tag. */
const familyOf = (tag: string): string => (tag.startsWith('[CARD_') ? 'CARD' : (/^\[([A-Z]+)_/.exec(tag) as RegExpExecArray)[1] as string);

/** The frame of `sections`, laid out as docs/architecture/formats/client.md says; `bend` changes one slot's bytes after it is laid out, for a refused frame. */
function frameOf(sections: readonly Section[]): Buffer {
    const parts: Buffer[] = [];
    for (const section of sections) {
        const head = Buffer.alloc(5);
        head[0] = PLACES.indexOf(section.place) + 1;
        head.writeUInt16BE(section.index, 1);
        head.writeUInt16BE(section.slots.length, 3);
        parts.push(head);
        for (const slot of section.slots) {
            const value = slot.value === undefined ? Buffer.alloc(0) : Buffer.from(slot.value, 'utf8');
            const code = slot.reason === undefined ? 0 : CODES.indexOf(slot.reason);
            parts.push(Buffer.of(slot.tag.length), Buffer.from(slot.tag, 'ascii'), Buffer.of(code));
            if (slot.handle === undefined) {
                const n = Buffer.alloc(2);
                n.writeUInt16BE(value.length);
                const padded = Buffer.alloc(CAPS[familyOf(slot.tag)] as number);
                value.copy(padded);
                parts.push(n, padded);
            } else {
                const kindOf = Buffer.alloc(5);
                kindOf[0] = KINDS.indexOf(slot.handle.kind);
                kindOf.writeUInt32BE(slot.handle.of, 1);
                const fields = slot.result === undefined ? Buffer.alloc(width(slot.handle.kind, slot.handle.of))
                    : slot.reason === 'undefined' ? undefinedBytes(slot.result as Undefined) : resultBytes(slot.result as Result);
                parts.push(kindOf, fields);
            }
        }
        if (section.released !== undefined) parts.push(releasedBytes(section.released));
        if (section.part !== undefined) parts.push(partBytes(section.part));
        if (section.pair !== undefined) parts.push(pairBytes(section.pair));
    }
    return Buffer.concat(parts);
}

/** What a client puts beside a slot's tag: a handle's result beside the text it shows; a result not defined, its counts beside its reason. */
function valueOf(slot: Slot) {
    if (slot.reason !== undefined) return slot.result === undefined ? { tag: slot.tag, reason: slot.reason } : { tag: slot.tag, reason: slot.reason, result: slot.result };
    return slot.result === undefined ? { tag: slot.tag, value: slot.value } : { tag: slot.tag, value: shownOf(slot.result as Result), result: slot.result };
}

// The tags of the vectors' masked results: invented ids and namespaces, a card's last digits, two results' namespaces.
const NS = 'a1b2c3d4e5f60718';
const QNS = 'f0e1d2c3b4a59687';
const RN = '0f1e2d3c4b5a6978';
const T = {
    person: '[PERSON_1a2b3c4d5e6f7081]', org: '[ORGANIZATION_2b3c4d5e6f708192]', place: '[LOCATION_3c4d5e6f708192a3]', mail: '[EMAIL_4d5e6f708192a3b4]',
    amount: `[AMOUNT_${NS}_1]`, address: `[ADDRESS_${NS}_2]`, dob: `[DOB_${QNS}_1]`, card: '[CARD_*4242]',
    sum: `[RESULT_${RN}_1]`, largest: `[RESULT_${RN}_2]`, test: `[RESULT_${RN}_3]`, lost: `[RESULT_${RN}_7]`,
};
/** A document's first page as the core's tool reads it: its brief and the days it covers, a passage and a table line by line, a tag of the brief in both. */
const PAGE = {
    document: `doc_${'0'.repeat(32)}`, page: 1, last_page: 3, complete: true, brief: { summary: `TEST: ${T.person} of ${T.org}.` }, period: { from: '2026-01-01', to: '2026-03-31', label: 'TEST first quarter' },
    passages: [{ passage: 1, text: `TEST: ${T.person} paid ${T.amount}, written to ${T.mail}.` }, { passage: 2, table: 1, lines: ['1: TEST payer | paid', `2: ${T.org} | ${T.amount} with ${T.card}`] }],
};
/** Who wrote a record's page and when, as another than its writer reads it. */
const WROTE = { written_at: '2026-12-10', order: 1, source: 'document', speaker: null, mine: false, app: 'app_test', host: null, version: 1 };
/** A type's records as the core's tool reads them: a unit, a tag its key alone holds, each value in front beside who said it, how many stood before. */
const RECORDS = {
    type: 'agreement', total: 1, returned: 1, complete: true, day: '2026-12-10', rows: [{
        unit: { agreement: `TEST lease of ${T.place}` },
        front: { party: [{ value: T.org, day: '2026-12-10', day_is: 'stated', said_by: [{ id: ['space', 'r2'], ...WROTE }] }], fee: [{ value: T.amount, day: '2026-12-10', day_is: 'stated', said_by: [{ id: ['space', 'r2'], ...WROTE }] }] },
        since: { party: '2026-12-10', fee: '2026-12-10' }, sources: 1, next_change: null, earlier: { count: 1, newest: [['space', 'r1']] },
    }],
};
/** The same unit's history: its statements, the later one's fee beside the earlier's, who closed it, one tag in two of them. */
const HISTORY_OF_UNIT = {
    unit: { agreement: `TEST lease of ${T.place}` }, day: '2026-12-10', total: 2, returned: 2, complete: true, rows: [
        { id: ['space', 'r2'], document: `doc_${'0'.repeat(32)}`, statement: `TEST: ${T.org} pays ${T.amount}.`, event_period: null, day: '2026-12-10', day_is: 'stated', standing: 'front', held: { from: '2026-12-10', to: null }, ...WROTE },
        { id: ['space', 'r1'], document: `doc_${'1'.repeat(32)}`, statement: `TEST: ${T.org}, for whom ${T.person} signs, pays with ${T.card}.`, event_period: { from: '2026-12-01', to: null, label: 'TEST December' }, day: '2026-12-01',
            day_is: 'stated', standing: 'earlier', held: { from: '2026-12-01', to: '2026-12-09' }, closed_by: { record: ['space', 'r2'], document: `doc_${'0'.repeat(32)}`, day: '2026-12-10' }, ...WROTE },
    ],
};
/** The tools whose reply one section renders whole. */
const WHOLE = ['toolRead', 'toolRecords', 'toolUnitHistory'];
const FAMILIES = ['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN', 'AMOUNT', 'ADDRESS', 'DOB', 'CARD'];
const presentation = (forbidden: readonly string[] = []) => ({
    requested: 'app_encrypted.v1', effective: 'app_encrypted.v1',
    families: Object.fromEntries(FAMILIES.map((f) => [f, forbidden.includes(f) ? { exit: 'forbidden', by: ['project'] } : { exit: 'on_request' }])),
});

/** The honest renderings: a search's rows, an answer with its handles, a plan's steps; each its masked result and its frame's sections. */
function honestCases(): Array<{ name: string; operationId: string; result: unknown; sections: Section[] }> {
    const row = (index: number, text: string, brief: unknown) => ({
        spaceId: `space_${'0'.repeat(23)}${index + 1}`, documentId: `doc_${String(index).repeat(32)}`, ordinal: index + 1, page: 1, score: 0.5, text, isTable: false, brief,
    });
    return [
        {
            name: 'a search\'s rows: a name by each row\'s own writing, an amount, a card\'s digits, a value past its cap, a family held back, a brief',
            operationId: 'search',
            result: {
                data: [
                    row(0, `TEST: ${T.person} paid ${T.amount} to ${T.org} with ${T.card}.`, { summary: `${T.person} lives at ${T.address}.` }),
                    row(1, `TEST: ${T.person} wrote from ${T.place} to ${T.mail}.`, null),
                ],
                partial: false, presentation: presentation(['EMAIL']),
            },
            sections: [
                { place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }, { tag: T.org, reason: 'not_held' }, { tag: T.card, value: '**** 4242' }] },
                { place: 'text', index: 1, slots: [{ tag: T.person, value: 'Z. Nuvvik' }, { tag: T.place, reason: 'too_long' }, { tag: T.mail, reason: 'not_output' }] },
                { place: 'brief', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.address, value: '12 Quay Lane, Café Row' }] },
            ],
        },
        {
            name: 'an answer: a name, the question\'s date, a number, rows chosen, a result not defined, a handle no result stands behind',
            operationId: 'search',
            result: {
                data: [row(0, `TEST: ${T.person} paid ${T.amount}.`, null)], partial: false, presentation: presentation(),
                answer: {
                    want: 'answer', text: `TEST: ${T.person}, born ${T.dob}, paid ${T.sum} in all; the largest is ${T.largest}; ${T.test}; ${T.lost}.`, stated: false, complete: false,
                    partialReads: [{ step: 0, tool: 'search', why: 'ranked' }], reasoned: true, steps: 2, restsOn: [{ documentId: `doc_${'0'.repeat(32)}`, ordinal: 1 }],
                    handles: [T.sum, T.largest, T.test, T.lost],
                },
            },
            sections: [
                { place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }] },
                {
                    place: 'answer', index: 0, slots: [
                        { tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.dob, value: '1970-01-02' },
                        { tag: T.sum, result: { kind: 'number', unread: 1, all: 3, value: 1550.75, unit: 'USD', branch: null }, handle: { kind: 'number', of: 3 } },
                        { tag: T.largest, result: { kind: 'rows', unread: 0, all: 3, rows: [{ rank: 0, value: 0, unit: '' }, { rank: 1, value: 1250.75, unit: 'USD' }, { rank: 0, value: 0, unit: '' }],
                            branch: null }, handle: { kind: 'rows', of: 3 } },
                        { tag: T.test, reason: 'undefined', result: { kind: 'boolean', unread: 1, all: 2, branch: null }, handle: { kind: 'boolean', of: 2 } },
                        { tag: T.lost, reason: 'not_held', handle: { kind: null, of: 0 } },
                    ],
                },
            ],
        },
        {
            name: 'a plan\'s steps: a number rendered, a public step past 2^53, a yes or no not defined',
            operationId: 'toolPrivate',
            result: {
                data: {
                    steps: [{ step: 1, result: T.sum, kind: 'number', of: 2 }, { step: 2, value: 1000000000000000128, public: true }, { step: 3, result: `[RESULT_${RN}_3]`, kind: 'boolean', of: 2 }],
                    note: 'TEST: a step\'s "result" is a handle',
                },
                presentation: presentation(),
            },
            sections: [{ place: 'steps', index: 0, slots: [{ tag: T.sum, result: { kind: 'number', unread: 0, all: 2, value: 1550.75, unit: 'USD', branch: null }, handle: { kind: 'number', of: 2 } },
                { tag: `[RESULT_${RN}_3]`, reason: 'undefined', result: { kind: 'boolean', unread: 0, all: 2, branch: null }, handle: { kind: 'boolean', of: 2 } }] }],
        },
        {
            name: 'a plan\'s results of every form: a percent, a yes with what it did not read, rows a choice chose with their ranks, none chosen, numbers past ECMAScript\'s exponent bounds',
            operationId: 'toolPrivate',
            result: {
                data: {
                    steps: [1, 2, 3, 4, 5, 6].map((step) => ({ step, result: `[RESULT_${RN}_${step}]`, kind: step === 2 ? 'boolean' : step === 3 || step === 4 ? 'rows' : 'number',
                        of: step === 3 ? 3 : step === 4 ? 2 : 2 })),
                    note: 'TEST: a step\'s "result" is a handle',
                },
                presentation: presentation(),
            },
            sections: [{
                place: 'steps', index: 0, slots: [
                    { tag: `[RESULT_${RN}_1]`, result: { kind: 'number', unread: 0, all: 2, value: -12.5, unit: '%', branch: null }, handle: { kind: 'number', of: 2 } },
                    { tag: `[RESULT_${RN}_2]`, result: { kind: 'boolean', unread: 1, all: 2, answer: 'yes', branch: null }, handle: { kind: 'boolean', of: 2 } },
                    { tag: `[RESULT_${RN}_3]`, result: { kind: 'rows', unread: 1, all: 3, rows: [{ rank: 2, value: 300, unit: '¥' }, { rank: 0, value: 0, unit: '' }, { rank: 1, value: 1250.75, unit: '¥' }],
                        branch: 'no' }, handle: { kind: 'rows', of: 3 } },
                    { tag: `[RESULT_${RN}_4]`, result: { kind: 'rows', unread: 0, all: 2, rows: [{ rank: 0, value: 0, unit: '' }, { rank: 0, value: 0, unit: '' }], branch: null }, handle: { kind: 'rows', of: 2 } },
                    { tag: `[RESULT_${RN}_5]`, result: { kind: 'number', unread: 0, all: 2, value: 1.5e21, unit: 'USD', branch: null }, handle: { kind: 'number', of: 2 } },
                    { tag: `[RESULT_${RN}_6]`, result: { kind: 'number', unread: 0, all: 2, value: 1.25e-7, unit: '', branch: null }, handle: { kind: 'number', of: 2 } },
                ],
            }],
        },
        {
            name: 'a plan\'s results held back at their kinds\' widths, and the forms left: a no, rows a choice\'s yes chose, numbers at and past ECMAScript\'s bounds, a choice of numbers its condition\'s yes chose and one of a yes or no its no chose, each resting on more than its size',
            operationId: 'toolPrivate',
            result: {
                data: {
                    steps: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((step) => ({ step, result: `[RESULT_${RN}_${step}]`, kind: step === 2 || step === 4 ? 'rows' : step === 3 || step === 9 ? 'boolean' : 'number', of: 2 })),
                    note: 'TEST: a step\'s "result" is a handle',
                },
                presentation: presentation(),
            },
            sections: [{
                place: 'steps', index: 0, slots: [
                    { tag: `[RESULT_${RN}_1]`, reason: 'not_output', handle: { kind: 'number', of: 2 } },
                    { tag: `[RESULT_${RN}_2]`, reason: 'not_held', handle: { kind: 'rows', of: 2 } },
                    { tag: `[RESULT_${RN}_3]`, result: { kind: 'boolean', unread: 0, all: 2, answer: 'no', branch: null }, handle: { kind: 'boolean', of: 2 } },
                    { tag: `[RESULT_${RN}_4]`, result: { kind: 'rows', unread: 0, all: 2, rows: [{ rank: 0, value: 0, unit: '' }, { rank: 1, value: 40, unit: '$' }], branch: 'yes' },
                        handle: { kind: 'rows', of: 2 } },
                    { tag: `[RESULT_${RN}_5]`, result: { kind: 'number', unread: 0, all: 2, value: 1e21, unit: '', branch: null }, handle: { kind: 'number', of: 2 } },
                    { tag: `[RESULT_${RN}_6]`, result: { kind: 'number', unread: 0, all: 2, value: 1e-6, unit: '', branch: null }, handle: { kind: 'number', of: 2 } },
                    { tag: `[RESULT_${RN}_7]`, result: { kind: 'number', unread: 0, all: 2, value: 123456789012345680000, unit: '', branch: null }, handle: { kind: 'number', of: 2 } },
                    { tag: `[RESULT_${RN}_8]`, result: { kind: 'number', unread: 1, all: 4, value: 1550.75, unit: 'USD', branch: 'yes' }, handle: { kind: 'number', of: 2 } },
                    { tag: `[RESULT_${RN}_9]`, result: { kind: 'boolean', unread: 0, all: 4, answer: 'yes', branch: 'no' }, handle: { kind: 'boolean', of: 2 } },
                ],
            }],
        },
        {
            name: 'a plan\'s choices and its results not defined: a number on a condition not defined, a number its branch did not define, a yes or no and a number not defined beside what they read, rows on a condition not defined',
            operationId: 'toolPrivate',
            result: {
                data: {
                    steps: [1, 2, 3, 4, 5].map((step) => ({ step, result: `[RESULT_${RN}_${step}]`, kind: step === 3 ? 'boolean' : step === 5 ? 'rows' : 'number', of: 2 })),
                    note: 'TEST: a step\'s "result" is a handle',
                },
                presentation: presentation(),
            },
            sections: [{
                place: 'steps', index: 0, slots: [
                    { tag: `[RESULT_${RN}_1]`, reason: 'undefined', result: { kind: 'number', unread: 1, all: 2, branch: null }, handle: { kind: 'number', of: 2 } },
                    { tag: `[RESULT_${RN}_2]`, reason: 'undefined', result: { kind: 'number', unread: 0, all: 4, branch: 'no' }, handle: { kind: 'number', of: 2 } },
                    { tag: `[RESULT_${RN}_3]`, reason: 'undefined', result: { kind: 'boolean', unread: 1, all: 2, branch: null }, handle: { kind: 'boolean', of: 2 } },
                    { tag: `[RESULT_${RN}_4]`, reason: 'undefined', result: { kind: 'number', unread: 0, all: 2, branch: null }, handle: { kind: 'number', of: 2 } },
                    { tag: `[RESULT_${RN}_5]`, result: { kind: 'rows', unread: 2, all: 2, rows: [{ rank: 0, value: 0, unit: '' }, { rank: 0, value: 0, unit: '' }], branch: null },
                        handle: { kind: 'rows', of: 2 } },
                ],
            }],
        },
        {
            name: 'a search\'s row whose text holds no tag: its place a section of no slot',
            operationId: 'search',
            result: { data: [row(0, 'TEST: the depot was let.', null)], partial: false, presentation: presentation() },
            sections: [{ place: 'text', index: 0, slots: [] }],
        },
        {
            name: 'a search released in clear that found no row: a frame of no section, a piece of no ciphertext',
            operationId: 'search',
            result: { data: [], partial: false, presentation: presentation() },
            sections: [],
        },
        {
            name: 'a reason resting on a computation, the call its partial read names holding its operands as values: the result\'s own, beside the values its places render',
            operationId: 'search',
            result: {
                data: [row(0, `TEST: ${T.person} paid ${T.amount}.`, null)], partial: false, presentation: presentation(),
                answer: {
                    want: 'reason', text: `TEST: ${T.person} paid ${T.sum} in all.`, stated: true, complete: false,
                    partialReads: [{ step: 0, tool: 'search', why: 'ranked' }, { step: 1, tool: 'private', why: 'cut', call: { op: 'sum', values: [T.amount, '2'] } }],
                    reasoned: true, steps: 2, restsOn: [{ step: 1 }], handles: [T.sum],
                },
            },
            sections: [
                { place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }] },
                { place: 'answer', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' },
                    { tag: T.sum, result: { kind: 'number', unread: 0, all: 2, value: 1252.75, unit: 'USD', branch: null }, handle: { kind: 'number', of: 2 } }] },
            ],
        },
        {
            name: 'a row\'s brief of an object and lists, a tag twice: its tags each once, in the order a walk of its values finds them',
            operationId: 'search',
            result: {
                data: [row(0, `TEST: ${T.person} signed.`, { summary: `TEST: ${T.amount} paid`, more: [{ summary: `${T.person} signed`, places: [T.place, `TEST: ${T.amount} again`] }] })],
                partial: false, presentation: presentation(),
            },
            sections: [
                { place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }] },
                { place: 'brief', index: 0, slots: [{ tag: T.amount, value: '$1,250.75' }, { tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.place, value: 'Kelmarsh' }] },
            ],
        },
        {
            name: 'a released direct answer of the memory: its text as its model wrote it, the marked name in clear, a tag it copied beside its value, its row and the first search picked',
            operationId: 'search',
            result: {
                data: [row(0, `TEST: ${T.person} paid ${T.amount} to ${T.org}.`, null)], partial: false, presentation: presentation(),
                answer: {
                    want: 'answer', reasoned: false, steps: 0, marksUnused: 0,
                    released: { tags: [T.person, T.amount, T.org], restsOn: [{ documentId: `doc_${'0'.repeat(32)}`, ordinal: 1 }],
                        partialReads: [{ step: 0, tool: 'search', why: 'ranked' }], unitsStatedTwice: [], handles: [] },
                },
            },
            sections: [
                { place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }, { tag: T.org, value: 'Kelmarsh Holdings' }] },
                {
                    place: 'released', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }, { tag: T.org, value: 'Kelmarsh Holdings' }],
                    released: { from: 'memory', complete: false, total: 0, text: `TEST: Kelmarsh Holdings took ${T.amount} from ${T.person} \u2014 \u652f\u6255\u3044.`,
                        picks: { rows: [true], reads: [true], units: [], handles: [] } },
                },
            ],
        },
        {
            name: 'a released reason from what its model knows: no row, a handle its text names beside its result, a family held back, the other candidates left',
            operationId: 'search',
            result: {
                data: [row(0, `TEST: ${T.person} signed.`, null)], partial: false, presentation: presentation(['LOCATION']),
                answer: {
                    want: 'reason', reasoned: true, steps: 3, marksUnused: 1,
                    released: {
                        tags: [T.person, T.place, T.sum],
                        restsOn: [{ documentId: `doc_${'0'.repeat(32)}`, ordinal: 1 }, { spaceId: `space_${'0'.repeat(23)}1`, recordId: `mem_${'7'.repeat(32)}` }],
                        partialReads: [{ step: 0, tool: 'search', why: 'ranked' }, { step: 2, tool: 'records', why: 'not_complete', call: { type: 'lease' } }],
                        unitsStatedTwice: [{ unit: 'TEST Lot 7', values: [{ documentId: `doc_${'1'.repeat(32)}`, table: 1, line: 2, value: T.amount, day: '2026-01-15' },
                            { documentId: `doc_${'2'.repeat(32)}`, table: 1, line: 4, value: null, day: null }] }],
                        handles: [T.sum],
                    },
                },
            },
            sections: [
                { place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }] },
                {
                    place: 'released', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.place, reason: 'not_output' },
                        { tag: T.sum, result: { kind: 'number', unread: 0, all: 2, value: 1550.75, unit: 'USD', branch: null }, handle: { kind: 'number', of: 2 } }],
                    released: { from: 'knowledge', complete: false, total: 0, text: `TEST: ${T.sum} is what such a lease costs in ${T.place}.`,
                        picks: { rows: [false, false], reads: [false, false], units: [false], handles: [true] } },
                },
            ],
        },
        {
            name: 'a released reason of the memory, complete, resting on a computation answered in clear whose units are stated twice, more counted than shown',
            operationId: 'search',
            result: {
                data: [], partial: false, presentation: presentation(),
                answer: {
                    want: 'reason', reasoned: true, steps: 4, marksUnused: 0,
                    released: {
                        tags: [T.org, T.sum], restsOn: [{ step: 3 }], partialReads: [],
                        unitsStatedTwice: [
                            { unit: 'TEST Lot 7', values: [{ documentId: `doc_${'1'.repeat(32)}`, table: 1, line: 2, value: T.amount, day: '2026-01-15' },
                                { documentId: `doc_${'2'.repeat(32)}`, table: 1, line: 4, value: null, day: null }] },
                            { unit: 'TEST Lot 9', values: [{ documentId: `doc_${'1'.repeat(32)}`, table: 1, line: 3, value: null, day: null },
                                { documentId: `doc_${'2'.repeat(32)}`, table: 1, line: 5, value: null, day: null }], valuesTotal: 3 },
                        ],
                        handles: [T.sum],
                    },
                },
            },
            sections: [{
                place: 'released', index: 0, slots: [{ tag: T.org, value: 'Kelmarsh Holdings' },
                    { tag: T.sum, result: { kind: 'number', unread: 0, all: 2, value: 1550.75, unit: 'USD', branch: null }, handle: { kind: 'number', of: 2 } }],
                released: { from: 'memory', complete: true, total: 5, text: `TEST: Kelmarsh Holdings owes ${T.sum}.`,
                    picks: { rows: [true], reads: [], units: [true, false], handles: [true] } },
            }],
        },
        {
            name: 'a released answer of the memory resting on a handle alone, another handle not picked, a unit picked counting none past it, a tag its text writes that no slot holds',
            operationId: 'search',
            result: {
                data: [], partial: false, presentation: presentation(),
                answer: {
                    want: 'reason', reasoned: true, steps: 2, marksUnused: 0,
                    released: {
                        tags: [T.org, T.sum, T.largest], restsOn: [{ step: 1 }], partialReads: [],
                        unitsStatedTwice: [{ unit: 'TEST Lot 7', values: [{ documentId: `doc_${'1'.repeat(32)}`, table: 1, line: 2, value: null, day: null },
                            { documentId: `doc_${'2'.repeat(32)}`, table: 1, line: 4, value: null, day: null }] }],
                        handles: [T.sum, T.largest],
                    },
                },
            },
            sections: [{
                place: 'released', index: 0, slots: [{ tag: T.org, value: 'Kelmarsh Holdings' },
                    { tag: T.sum, result: { kind: 'number', unread: 0, all: 2, value: 1550.75, unit: 'USD', branch: null }, handle: { kind: 'number', of: 2 } },
                    { tag: T.largest, reason: 'not_held', handle: { kind: null, of: 0 } }],
                released: { from: 'memory', complete: false, total: 0, text: `TEST: ${T.person} owes ${T.sum}.`,
                    picks: { rows: [false], reads: [], units: [true], handles: [true, false] } },
            }],
        },
        ...partCases(row),
        turnCase(row),
        ...listCases(),
        historyCase(),
        {
            name: 'a search\'s displaced row: its text by its own writing, then, past every other place, the words of what displaces it by that passage\'s own',
            operationId: 'search',
            result: {
                data: [{ ...row(0, `TEST: ${T.person} paid ${T.amount}.`, null), displaced: { by: `doc_${'9'.repeat(32)}`, day: '2026-11-30', writer: 'person',
                    now: `TEST: ${T.person} paid ${T.org} ${T.address}.` } }],
                partial: false, presentation: presentation(),
            },
            sections: [
                { place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }] },
                { place: 'now', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.org, value: 'Quay Hall' }, { tag: T.address, reason: 'not_held' }] },
            ],
        },
        {
            name: 'a search\'s rows beside the values of their units: after every other place, each row\'s values beside its statement, each distinct tag once, '
                + 'a value of no tag an empty place, a challenge of no value alone or nothing beside a row no place',
            operationId: 'search',
            result: {
                data: [
                    { ...row(0, `TEST: ${T.person} holds the lease.`, null), displaced: { by: `doc_${'9'.repeat(32)}`, day: '2026-11-30', writer: 'person', now: `TEST: ${T.org} holds it.` },
                        undecided: [{ field: 'holder', value: T.place, by: `doc_${'8'.repeat(32)}`, record: [`space_${'0'.repeat(23)}1`, 'r8'], day: '2026-12-01', writer: 'person' },
                            { field: 'holder', value: `${T.place} and ${T.amount}`, by: `doc_${'7'.repeat(32)}`, day: '2026-12-02', writer: 'person' }] },
                    { ...row(1, 'TEST: the berth is open.', null), challenged: [{ field: '_state', value: null, by: `doc_${'6'.repeat(32)}`, day: '2026-12-03', writer: 'person' }],
                        challenges: [{ field: 'status', value: `TEST open to ${T.person}`, by: `doc_${'5'.repeat(32)}`, day: '2026-12-01', writer: 'person' }] },
                    { ...row(2, 'TEST: the quay is shut.', null), challenged: [{ field: '_state', value: null, by: `doc_${'4'.repeat(32)}`, day: '2026-12-03', writer: 'person' }] },
                    { ...row(3, 'TEST: the slip is in bay 4.', null), not_compared: [{ field: 'bay', value: 'TEST bay 9', by: `doc_${'3'.repeat(32)}`, day: '2026-12-01', writer: 'person' }] },
                    row(4, 'TEST: the slip is free.', null),
                ],
                partial: false, presentation: presentation(),
            },
            sections: [
                { place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }] },
                { place: 'text', index: 1, slots: [] },
                { place: 'text', index: 2, slots: [] },
                { place: 'text', index: 3, slots: [] },
                { place: 'text', index: 4, slots: [] },
                { place: 'now', index: 0, slots: [{ tag: T.org, value: 'Quay Hall' }] },
                { place: 'beside', index: 0, slots: [{ tag: T.place, value: 'Saltmarsh' }, { tag: T.amount, reason: 'not_held' }] },
                { place: 'beside', index: 1, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }] },
                { place: 'beside', index: 3, slots: [] },
            ],
        },
        ...laterReleasedCases(row),
    ];
}

/** The identities of the vectors' lists: invented ids, the first two on one page, the third a pair's alone, the fourth on a page of its own. */
const ID = { first: '0a1b2c3d4e5f6071', place: '1b2c3d4e5f607182', paired: '2c3d4e5f60718293', firm: '3d4e5f6071829304', second: '4e5f607182930415' };

/** An identity of a list's page, as the core holds it: its counts -- documents, passages, writings, forms --, its class `members`, the first its root. */
const listed = (identity: string, type: string, [documents, passages, writings, forms]: readonly number[], members: readonly string[] = [identity]) => ({
    identity, type, tag: `[${type}_${identity}]`, root: members[0], members, documents, passages, writings, forms,
});

/** A side of a pair beside its value: an identity's id, its type, its value or the code of why it stays a tag. */
const sideOf = (id: string, type: string, value: string | { reason: string }): Side => (typeof value === 'string' ? { id, type, code: 'value', value } : { id, type, code: value.reason });

/**
 * An administrator's lists of identities rendered: a page of two identities' forms and three records of pairs, one held; one record asked
 * of the three pairs the judge is unsure of; a page of no identity asked for no pair; a page of pairs not read, no total beside it; and two
 * records read that hold no pair, a total of none.
 */
function listCases(): Array<{ name: string; operationId: string; result: unknown; sections: Section[] }> {
    const tag = (type: string, id: string) => `[${type}_${id}]`;
    return [
        {
            name: 'a list of identities in clear: an identity\'s forms, the most written first and a slot past them not_held, a family held back, and three records of the pairs the judge is unsure of, one held',
            operationId: 'listIdentities',
            result: {
                generation: 3, data: [listed(ID.first, 'PERSON', [3, 4, 3, 3], [ID.first, ID.second]), listed(ID.place, 'LOCATION', [1, 1, 1, 1])],
                nextCursor: null, pairs: 3, presentation: presentation(['LOCATION']),
            },
            sections: [
                { place: 'form', index: 0, slots: [{ tag: tag('PERSON', ID.first), value: 'Zorabel Nuvvik' }] },
                { place: 'form', index: 1, slots: [{ tag: tag('PERSON', ID.first), value: 'Z. Nuvvik' }] },
                { place: 'form', index: 2, slots: [{ tag: tag('PERSON', ID.first), reason: 'not_held' }] },
                { place: 'form', index: 3, slots: [{ tag: tag('LOCATION', ID.place), reason: 'not_output' }] },
                { place: 'pair', index: 0, slots: [], pair: { held: true, of: 1, threshold: 0.5, score: 0.45, a: sideOf(ID.first, 'PERSON', 'Zorabel Nuvvik'), b: sideOf(ID.paired, 'PERSON', 'Zora Nuvvik') } },
                { place: 'pair', index: 1, slots: [], pair: { held: false } },
                { place: 'pair', index: 2, slots: [], pair: { held: false } },
            ],
        },
        {
            name: 'a list asked for one record of the three pairs the judge is unsure of: an organization\'s name beside one past its cap, the next page\'s cursor',
            operationId: 'listIdentities',
            result: { generation: 1, data: [listed(ID.firm, 'ORGANIZATION', [1, 2, 1, 1])], nextCursor: ID.firm, pairs: 1, presentation: presentation() },
            sections: [
                { place: 'form', index: 0, slots: [{ tag: tag('ORGANIZATION', ID.firm), value: 'Kelmarsh Holdings' }] },
                { place: 'pair', index: 0, slots: [], pair: { held: true, of: 3, threshold: 0.5, score: 0.55, a: sideOf(ID.firm, 'ORGANIZATION', 'Kelmarsh Holdings'),
                    b: sideOf(ID.second, 'ORGANIZATION', { reason: 'too_long' }) } },
            ],
        },
        {
            name: 'a list in clear of no identity, asked for no pair: a frame of no section',
            operationId: 'listIdentities',
            result: { generation: 0, data: [], nextCursor: null, pairs: 0, presentation: presentation() },
            sections: [],
        },
        {
            name: 'a list in clear of pairs not read, none asked or past what the page leaves of its call\'s bound: an identity\'s form, an identity of no form, neither unsure nor unsureOf',
            operationId: 'listIdentities',
            result: { generation: 2, data: [listed(ID.first, 'PERSON', [2, 2, 2, 1]), listed(ID.place, 'LOCATION', [1, 1, 1, 0])], nextCursor: null, pairs: 0, presentation: presentation() },
            sections: [{ place: 'form', index: 0, slots: [{ tag: tag('PERSON', ID.first), value: 'Zorabel Nuvvik' }] }],
        },
        {
            name: 'a list in clear whose two records read hold no pair: none the judge is unsure of, of 0 in all',
            operationId: 'listIdentities',
            result: { generation: 4, data: [listed(ID.firm, 'ORGANIZATION', [1, 1, 1, 1])], nextCursor: null, pairs: 2, presentation: presentation() },
            sections: [
                { place: 'form', index: 0, slots: [{ tag: tag('ORGANIZATION', ID.firm), value: 'Kelmarsh Holdings' }] },
                { place: 'pair', index: 0, slots: [], pair: { held: false } },
                { place: 'pair', index: 1, slots: [], pair: { held: false } },
            ],
        },
        ...[1, 0].map((end) => ({
            name: `a list asked for one record of a pair the judge is unsure of at an end of 0 to 1: its threshold and its score ${end}`,
            operationId: 'listIdentities',
            result: { generation: 2, data: [listed(ID.first, 'PERSON', [1, 1, 1, 1])], nextCursor: null, pairs: 1, presentation: presentation() },
            sections: [
                { place: 'form', index: 0, slots: [{ tag: tag('PERSON', ID.first), value: 'Zorabel Nuvvik' }] },
                { place: 'pair', index: 0, slots: [], pair: { held: true, of: 1, threshold: end, score: end, a: sideOf(ID.first, 'PERSON', 'Zorabel Nuvvik'), b: sideOf(ID.paired, 'PERSON', 'Zora Nuvvik') } },
            ],
        })),
        {
            name: 'a page of a document whole: its brief, its passages and a table\'s lines one section, each tag once, one held back',
            operationId: 'toolRead',
            result: { data: PAGE, presentation: presentation(['EMAIL']) },
            sections: [{ place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.org, value: 'Kelmarsh Holdings' }, { tag: T.amount, value: '$1,250.75' },
                { tag: T.mail, reason: 'not_output' }, { tag: T.card, value: '**** 4242' }] }],
        },
        {
            name: 'the records of a type whole: a tag its unit\'s key alone holds, its values in front, one no writing the reply names holds',
            operationId: 'toolRecords',
            result: { data: RECORDS, presentation: presentation() },
            sections: [{ place: 'text', index: 0, slots: [{ tag: T.place, reason: 'not_held' }, { tag: T.org, value: 'Kelmarsh Holdings' }, { tag: T.amount, value: '$1,250.75' }] }],
        },
        {
            name: 'a unit\'s history whole: each tag of its statements once, whichever of them hold it',
            operationId: 'toolUnitHistory',
            result: { data: HISTORY_OF_UNIT, presentation: presentation() },
            sections: [{ place: 'text', index: 0, slots: [{ tag: T.place, value: 'Bristol' }, { tag: T.org, value: 'Kelmarsh Holdings' }, { tag: T.amount, value: '$1,250.75' },
                { tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.card, value: '**** 4242' }] }],
        },
    ];
}

/** The conversation and the turn's own id a turn's reply names (ChatResult): invented, of their forms. */
const TURN = Object.freeze({ conversationId: `conv_${'5c'.repeat(12)}`, message: '0123456789abcdef'.repeat(2) });

/** A turn's reply (sendMessage), whose places are a search's: each row's text, each row's brief, then the answer's text. */
function turnCase(row: (index: number, text: string, brief: unknown) => unknown): { name: string; operationId: string; result: unknown; sections: Section[] } {
    return {
        name: 'a turn\'s rows and its answer, each place as a search\'s: a name by its row\'s own writing, an amount, a tag not held, a brief, a family held back, the answer',
        operationId: 'sendMessage',
        result: {
            ...TURN, data: [row(0, `TEST: ${T.person} paid ${T.amount} to ${T.org}.`, { summary: `${T.person} wrote to ${T.mail}.` })], partial: false, presentation: presentation(['EMAIL']),
            answer: {
                want: 'answer', text: `TEST: ${T.person} paid ${T.amount}.`, stated: true, complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }],
                reasoned: false, steps: 0, restsOn: [{ documentId: `doc_${'0'.repeat(32)}`, ordinal: 1 }], handles: [], from: 'memory',
            },
        },
        sections: [
            { place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }, { tag: T.org, reason: 'not_held' }] },
            { place: 'brief', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.mail, reason: 'not_output' }] },
            { place: 'answer', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }] },
        ],
    };
}

/** A history's answer of the memory, and a released one's member, its candidates its own: what a history's page holds of each. */
const HISTORY_ANSWER = Object.freeze({
    want: 'answer', text: `TEST: ${T.person} paid ${T.amount}, ${T.sum} in all.`, stated: true, complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }],
    reasoned: false, steps: 0, restsOn: [{ documentId: `doc_${'0'.repeat(32)}`, ordinal: 1 }], handles: [T.sum], from: 'memory',
});
const HISTORY_RELEASED = Object.freeze({
    want: 'answer', reasoned: false, steps: 0, marksUnused: 0,
    released: { tags: [T.org], restsOn: [{ documentId: `doc_${'0'.repeat(32)}`, ordinal: 1 }], partialReads: [], unitsStatedTwice: [], handles: [] },
});

/**
 * A history's page in clear (readHistory): each message a text section at its place in the page -- a turn's by its write, an answer's by
 * what it rests on, a handle's result beside it, a released answer's note of no tag --, and the released answer it opens at its own place.
 */
function historyCase(): { name: string; operationId: string; result: unknown; sections: Section[] } {
    const at = (position: number) => `2026-12-10T09:3${position}:00.000000Z`;
    return {
        name: 'a history\'s page: a turn by its write, an answer by what it rests on and its handle\'s result, a turn whose name is not held, a released answer opened at its message\'s place',
        operationId: 'readHistory',
        result: {
            data: [
                { position: 1, role: 'turn', speaker: 'person', writtenAt: at(1), text: `TEST: did ${T.person} pay ${T.amount}?` },
                { position: 2, role: 'answer', writtenAt: at(2), text: HISTORY_ANSWER.text, answer: HISTORY_ANSWER, memory: { offered: true, remembered: [] } },
                { position: 3, role: 'turn', speaker: 'person', writtenAt: at(3), text: `TEST: who signed for ${T.org}?` },
                { position: 4, role: 'answer', writtenAt: at(4), text: 'TEST: an answer given with the names the asker marked.', answer: HISTORY_RELEASED,
                    memory: { offered: false, remembered: [] } },
            ],
            nextCursor: '4', presentation: presentation(),
        },
        sections: [
            { place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }] },
            { place: 'text', index: 1, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' },
                { tag: T.sum, result: { kind: 'number', unread: 0, all: 2, value: 1550.75, unit: 'USD', branch: null }, handle: { kind: 'number', of: 2 } }] },
            { place: 'text', index: 2, slots: [{ tag: T.org, reason: 'not_held' }] },
            { place: 'text', index: 3, slots: [] },
            { place: 'released', index: 3, slots: [{ tag: T.org, value: 'Kelmarsh Holdings' }],
                released: { from: 'memory', complete: false, total: 0, text: `TEST: ${T.org} signed it.`, picks: { rows: [true], reads: [], units: [], handles: [] } } },
        ],
    };
}

/** The members the declaration gives an answer and not a released one: what a released answer's rendering alone gives. */
const RENDERINGS_ALONE = Object.keys(SearchAnswer.shape).filter((name) => !Object.hasOwn(ReleasedSearchAnswer.shape, name));

/**
 * A released answer as a later release's core may write it, of a search, of a turn and of a history's message: members no answer of today has,
 * one a list, which a client hands on as they came; and, under each name its rendering alone gives but those whose presence refuses it
 * (RENDERED_MEMBERS), what its rendering does not say, which a client leaves out.
 */
function laterReleasedCases(row: (index: number, text: string, brief: unknown) => unknown): Array<{ name: string; operationId: string; result: unknown; sections: Section[] }> {
    const unlike: Readonly<Record<string, unknown>> = {
        stated: false, from: 'unknown', complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }], restsOn: [], unitsStatedTwiceTotal: 9,
        unitsStatedTwice: [{ unit: 'TEST Lot 7', values: [{ documentId: `doc_${'1'.repeat(32)}`, table: 1, line: 2, value: T.amount, day: '2026-01-15' },
            { documentId: `doc_${'2'.repeat(32)}`, table: 1, line: 4, value: null, day: null }] }],
        noAnswer: { cause: 'no_usable_step', action: 'retry' },
    };
    const answer = {
        want: 'answer', confidence: 'TEST high', reasoned: false, steps: 0, marksUnused: 0, sources: [{ kind: 'TEST ledger', read: 2 }, null],
        ...Object.fromEntries(RENDERINGS_ALONE.filter((name) => !RENDERED_MEMBERS.includes(name)).map((name) => [name, unlike[name] ?? ['TEST not the rendering\'s']])),
        released: { tags: [T.person], restsOn: [{ documentId: `doc_${'0'.repeat(32)}`, ordinal: 1 }], partialReads: [], unitsStatedTwice: [], handles: [] },
    };
    const text = `TEST: ${T.person} signed.`;
    const sections: Section[] = [
        { place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }] },
        { place: 'released', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }],
            released: { from: 'memory', complete: true, total: 0, text: `TEST: ${T.person} did.`, picks: { rows: [true], reads: [], units: [], handles: [] } } },
    ];
    const found = { data: [row(0, text, null)], partial: false, presentation: presentation(), answer };
    const page = {
        data: [{ position: 2, role: 'answer', writtenAt: '2026-12-10T09:32:00.000000Z', text, answer, memory: { offered: false, remembered: [] } }], nextCursor: null, presentation: presentation(),
    };
    return ([['a search\'s', 'search', found], ['a turn\'s', 'sendMessage', { ...TURN, ...found }], ['a history\'s', 'readHistory', page]] as const).map(([whose, operationId, result]) => ({
        name: `${whose} answer released by a later release: members no answer of today has as they came, one a list; what stands under each name its rendering alone gives left out, a unit stated twice and why no answer came among them`,
        operationId, result, sections,
    }));
}

/**
 * An answer the agent read on to, beside what the direct answer's release found of the question: its text as its model wrote it, the
 * marked name in clear, a tag it wrote beside its value, a tag of its prompt it does not write; and one beside a part that found nothing.
 */
function partCases(row: (index: number, text: string, brief: unknown) => unknown): Array<{ name: string; operationId: string; result: unknown; sections: Section[] }> {
    const member = (tags: readonly string[]) => ({
        want: 'answer', text: `TEST: ${T.org} was paid ${T.amount}.`, stated: true, complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }],
        reasoned: true, steps: 2, restsOn: [{ documentId: `doc_${'0'.repeat(32)}`, ordinal: 1 }], handles: [], from: 'memory', marksUnused: 0, part: { tags },
    });
    const sections = (part: Part): Section[] => [
        { place: 'text', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }, { tag: T.org, value: 'Kelmarsh Holdings' }] },
        { place: 'answer', index: 0, slots: [{ tag: T.org, value: 'Kelmarsh Holdings' }, { tag: T.amount, value: '$1,250.75' }] },
        { place: 'part', index: 0, slots: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }, { tag: T.org, value: 'Kelmarsh Holdings' }], part },
    ];
    const result = { data: [row(0, `TEST: ${T.person} paid ${T.amount} to ${T.org}.`, null)], partial: false, presentation: presentation(), answer: member([T.person, T.amount, T.org]) };
    return [
        {
            name: 'an answer the agent read on to, beside what the direct answer\'s release found of the question: its text as its model wrote it, the marked name in clear, a tag it wrote beside its value, a tag of its prompt it does not write',
            operationId: 'search', result, sections: sections({ from: 'memory', text: `TEST: Zorabel Nuvvik paid ${T.amount} \u2014 \u652f\u6255\u3044.` }),
        },
        {
            name: 'an answer beside a release\'s part that found nothing: its place at its one width, nothing beside the answer',
            operationId: 'search', result, sections: sections({ from: 'memory', text: '' }),
        },
    ];
}

/**
 * Masked results each beside whether it holds what only a rendering gives (docs/architecture/formats/client.md, the ninth check): a member `values`, `briefValues`,
 * `nowValues` or `besideValues` where a reader reads a rendering, or holding an object with a member `tag`, at each depth a reply has; and what a true reply holds, which
 * it does not: members of those names deeper, a tag beside its role or what was found, a record's fields named `tag` and `value`.
 */
function memberCases(): Array<{ name: string; operationId: string; result: unknown; holds: boolean }> {
    const told = { requested: 'masked', effective: 'masked' };
    const beside = [{ tag: T.person, value: 'Zorabel Nuvvik' }];
    const row = { spaceId: `space_${'0'.repeat(23)}1`, documentId: `doc_${'0'.repeat(32)}`, ordinal: 1, text: `TEST: ${T.person} paid ${T.amount}.`, brief: null };
    const answer = (call: unknown) => ({
        want: 'reason', text: `TEST: ${T.person} paid.`, stated: true, complete: false, partialReads: [{ step: 1, tool: 'private', why: 'cut', call }],
        reasoned: true, steps: 2, restsOn: [{ step: 1 }], handles: [],
    });
    const record = (participant: unknown, fields: unknown) => ({ data: { type: 'agreement', rows: [{ id: ['space', 'r1'], document: null, fields,
        participants: [participant] }] }, presentation: told });
    const search = (more: Record<string, unknown>) => ({ data: [{ ...row, ...more }], partial: false, presentation: told });
    const message = { position: 1, role: 'turn', speaker: 'person', writtenAt: '2026-12-10T09:31:00.000000Z', text: `TEST: ${T.person} paid ${T.amount}.` };
    return [
        { name: 'values at a search\'s top', operationId: 'search', result: { ...search({}), values: beside }, holds: true },
        { name: 'values beside a row\'s text', operationId: 'search', result: search({ values: beside }), holds: true },
        { name: 'briefValues beside a row of no brief', operationId: 'search', result: search({ briefValues: [{ tag: T.person, reason: 'not_held' }] }), holds: true },
        { name: 'nowValues beside a row nothing displaces', operationId: 'search', result: search({ nowValues: beside }), holds: true },
        { name: 'besideValues beside a row nothing stands beside', operationId: 'search', result: search({ besideValues: beside }), holds: true },
        { name: 'values beside an answer\'s text', operationId: 'search', result: { ...search({}), answer: { ...answer({ op: 'sum', values: [T.amount] }), values: beside } }, holds: true },
        { name: 'what a release\'s part found, beside an answer', operationId: 'search', result: { ...search({}), answer: { ...answer({ op: 'sum', values: [T.amount] }),
            releasedPart: { from: 'memory', text: 'TEST', values: [] } } }, holds: true },
        { name: 'values beside a tag in the call a partial read names', operationId: 'search', result: { ...search({}), answer: answer({ op: 'sum', values: beside }) }, holds: true },
        { name: 'values in a row\'s brief', operationId: 'search', result: search({ brief: { summary: `TEST: ${T.person}.`, values: beside } }), holds: true },
        { name: 'values beside a plan\'s steps', operationId: 'toolPrivate', result: { data: { steps: [{ step: 1, value: 3, public: true }], note: 'TEST', values: beside }, presentation: told },
            holds: true },
        { name: 'values in a plan\'s step', operationId: 'toolPrivate', result: { data: { steps: [{ step: 1, value: 3, public: true, values: beside }], note: 'TEST' }, presentation: told },
            holds: true },
        { name: 'values in a row of a plan\'s public step', operationId: 'toolPrivate', result: { data: { steps: [{ step: 1, public: true,
            rows: [{ id: 'lease', label: 'TEST the lease', value: 3, values: beside }] }], note: 'TEST' }, presentation: told }, holds: true },
        { name: 'values beside a page\'s passages', operationId: 'toolRead', result: { data: { ...PAGE, values: beside }, presentation: told }, holds: true },
        { name: 'values in a page\'s passage', operationId: 'toolRead', result: { data: { ...PAGE, passages: [{ passage: 1, text: `TEST: ${T.person}.`, values: beside }] }, presentation: told },
            holds: true },
        { name: 'a page as the core writes it, masked', operationId: 'toolRead', result: { data: PAGE, presentation: told }, holds: false },
        { name: 'a page of no tag asked in clear, which no rendering is beside', operationId: 'toolRead',
            result: { data: { ...PAGE, brief: null, period: null, passages: [{ passage: 1, text: 'TEST: no tag here.' }] }, presentation: presentation() }, holds: false },
        { name: 'a page the tool refused, asked in clear, a tag in what it says', operationId: 'toolRead', result: { data: { error: `TEST: ${T.person}` }, presentation: presentation() }, holds: false },
        { name: 'values beside a type\'s records', operationId: 'toolRecords', result: { data: { ...RECORDS, values: beside }, presentation: told }, holds: true },
        { name: 'values beside a unit\'s statements', operationId: 'toolUnitHistory', result: { data: { ...HISTORY_OF_UNIT, values: beside }, presentation: told }, holds: true },
        { name: 'a type\'s records as the core writes them, masked', operationId: 'toolRecords', result: { data: RECORDS, presentation: told }, holds: false },
        { name: 'a unit\'s history as the core writes it, masked', operationId: 'toolUnitHistory', result: { data: HISTORY_OF_UNIT, presentation: told }, holds: false },
        { name: 'values beside a record\'s participant', operationId: 'toolRecords', result: record({ tag: T.person, role: 'party', values: beside }, {}), holds: true },
        { name: 'values in a record\'s field', operationId: 'toolRecords', result: record({ tag: T.person, role: 'party' }, { values: beside }), holds: true },
        { name: 'a tag beside its value deep inside values', operationId: 'toolRecords', result: record({ tag: T.person, role: 'party' }, { terms: { values: { first: [beside] } } }),
            holds: true },
        { name: 'the operands of a computation\'s call a partial read names, as values', operationId: 'search',
            result: { ...search({}), answer: answer({ op: 'sum', values: [T.amount, '2', { step: 1 }] }) }, holds: false },
        { name: 'a record\'s field named values, its texts', operationId: 'toolRecords', result: record({ tag: T.person, role: 'party' }, { values: [T.amount, 'TEST net'] }), holds: false },
        { name: 'a record\'s participant beside its role, a tag of no rendering member', operationId: 'toolRecords', result: record({ tag: T.person, role: 'party' }, { party: T.person }),
            holds: false },
        { name: 'a record whose type names its fields tag and value, an identifier\'s tag and an amount\'s', operationId: 'toolRecords',
            result: record({ tag: T.person, role: 'party' }, { tag: '[IDENTIFIER_0123456789abcdef]', value: T.amount, description: 'TEST forklift' }), holds: false },
        { name: 'a record whose type names its fields tag and value alone', operationId: 'toolRecordSearch', result: record({ tag: T.person, role: 'party' }, { tag: 'LBL-7', value: T.amount }),
            holds: false },
        { name: 'the call a partial read names, filtering by fields named tag and result', operationId: 'search',
            result: { ...search({}), answer: answer({ type: 'inspection', where: { field: { tag: 'LBL-7', result: 'pass' } } }) }, holds: false },
        { name: 'a party of a row\'s brief beside a member named value, the brief\'s own', operationId: 'search',
            result: search({ brief: { summary: `TEST: ${T.person}.`, parties: [{ tag: T.person, role: 'buyer', value: 'TEST net' }] } }), holds: false },
        { name: 'a party of a row\'s brief beside its role', operationId: 'search', result: search({ brief: { summary: `TEST: ${T.person}.`, parties: [{ tag: T.person, role: 'buyer' }] } }),
            holds: false },
        { name: 'an entity\'s reply, a tag beside what was found', operationId: 'toolEntity', result: { data: { tag: T.person, found: 2, list: [{ space: 'notes', count: 2 }] }, presentation: told },
            holds: false },
        { name: 'values of no object beside a row\'s text, where a reader reads a rendering', operationId: 'search', result: search({ values: [] }), holds: true },
        { name: 'values holding no object, in a public step\'s row', operationId: 'toolPrivate', result: { data: { steps: [{ step: 1, public: true,
            rows: [{ id: 'lease', label: 'TEST the lease', value: 3, values: [] }] }], note: 'TEST' }, presentation: told }, holds: false },
        { name: 'values beside a turn\'s row\'s text', operationId: 'sendMessage', result: { ...TURN, ...search({ values: beside }) }, holds: true },
        { name: 'values beside a turn\'s answer\'s text', operationId: 'sendMessage', result: { ...TURN, ...search({}), answer: { ...answer({ op: 'sum', values: [T.amount] }), values: beside } },
            holds: true },
        { name: 'values beside a listed identity', operationId: 'listIdentities',
            result: { generation: 1, data: [{ ...listed(ID.first, 'PERSON', [1, 1, 1, 0]), values: beside }], nextCursor: null, pairs: 0, presentation: told }, holds: true },
        { name: 'a list\'s identity beside its own tag, a member of the page and of no rendering', operationId: 'listIdentities',
            result: { generation: 1, data: [listed(ID.first, 'PERSON', [1, 1, 1, 0])], nextCursor: null, pairs: 0, presentation: told }, holds: false },
        { name: 'values beside a masked history\'s message', operationId: 'readMaskedHistory', result: { data: [{ ...message, values: beside }], nextCursor: null }, holds: true },
        { name: 'values beside the answer of a masked history\'s message', operationId: 'readMaskedHistory',
            result: { data: [{ ...message, answer: { ...HISTORY_ANSWER, values: beside } }], nextCursor: null }, holds: true },
        { name: 'what a release\'s part found, beside the answer of a history\'s message', operationId: 'readHistory',
            result: { data: [{ ...message, answer: { ...HISTORY_ANSWER, releasedPart: { from: 'memory', text: 'TEST', values: [] } } }], nextCursor: null, presentation: told }, holds: true },
        { name: 'a history\'s messages, a turn and its answer, as the core writes them', operationId: 'readHistory',
            result: { data: [{ ...message }, { ...message, position: 2, role: 'answer', answer: HISTORY_ANSWER }], nextCursor: null, presentation: told }, holds: false },
    ];
}

/**
 * Texts beside values, each with what a person reads of them (docs/architecture/formats/client.md, "The values beside the tags", shownText): written out by hand, the
 * words of not_held among them, so that no client's own text is the file's.
 */
function shownCases(): Array<{ name: string; text: string; values: unknown[]; shown: string }> {
    return [
        {
            name: 'each value in its tag\'s place: a name, an amount, an address and a card\'s digits',
            text: `TEST: ${T.person} paid ${T.amount} at ${T.address} with ${T.card}.`,
            values: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }, { tag: T.address, value: '12 Quillon Row' }, { tag: T.card, value: '**** 4242' }],
            shown: 'TEST: Zorabel Nuvvik paid $1,250.75 at 12 Quillon Row with **** 4242.',
        },
        {
            name: 'a tag no writing the search may read holds: the tag, then the words that say so',
            text: `TEST: ${T.person} met ${T.org}.`,
            values: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.org, reason: 'not_held' }],
            shown: `TEST: Zorabel Nuvvik met ${T.org} (not available in this search).`,
        },
        {
            name: 'a tag of any other reason as it stands: its family\'s exit off, a value past its cap, a result not defined',
            text: `TEST: ${T.mail} wrote from ${T.place}; ${T.test}.`,
            values: [{ tag: T.mail, reason: 'not_output' }, { tag: T.place, reason: 'too_long' }, { tag: T.test, reason: 'undefined', result: { kind: 'boolean', unread: 1, all: 2, branch: null } }],
            shown: `TEST: ${T.mail} wrote from ${T.place}; ${T.test}.`,
        },
        {
            name: 'a handle\'s text in its place, and a handle no result stands behind beside the words of not_held',
            text: `TEST: ${T.sum} in all, ${T.lost} at the most.`,
            values: [
                { tag: T.sum, value: '1550.75 USD (2 of 3 read)', result: { kind: 'number', unread: 1, all: 3, value: 1550.75, unit: 'USD', branch: null } },
                { tag: T.lost, reason: 'not_held' },
            ],
            shown: `TEST: 1550.75 USD (2 of 3 read) in all, ${T.lost} (not available in this search) at the most.`,
        },
        {
            name: 'a tag the text writes twice, its value in both places; a pending tag as written, though a value is given for it',
            text: `TEST: ${T.person} met [PERSON_PENDING_1]; ${T.person} signed.`,
            values: [{ tag: '[PERSON_PENDING_1]', value: 'Ilsa Morrow' }, { tag: T.person, value: 'Zorabel Nuvvik' }],
            shown: 'TEST: Zorabel Nuvvik met [PERSON_PENDING_1]; Zorabel Nuvvik signed.',
        },
        {
            name: 'a tag given twice: the later of two values or of a value and not_held, a reason of any other code beside a value giving nothing',
            text: `TEST: ${T.person}, ${T.place}, ${T.org}, ${T.mail}.`,
            values: [
                { tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.person, value: 'Z. Nuvvik' }, { tag: T.place, value: 'Kelmarsh' }, { tag: T.place, reason: 'too_long' },
                { tag: T.org, value: 'Halvern Docks' }, { tag: T.org, reason: 'not_held' }, { tag: T.mail, reason: 'not_held' }, { tag: T.mail, value: 'z.nuvvik@example.test' },
            ],
            shown: `TEST: Z. Nuvvik, Kelmarsh, ${T.org} (not available in this search), z.nuvvik@example.test.`,
        },
        {
            name: 'a tag no value names, and texts only like a tag or a handle, each as written whatever values are given for them',
            text: `TEST: ${T.dob}, [PERSON_1A2B3C4D5E6F7081], [AMOUNT_1] and [RESULT_${RN}_01].`,
            values: [{ tag: '[PERSON_1A2B3C4D5E6F7081]', value: 'Zorabel Nuvvik' }, { tag: '[AMOUNT_1]', value: '$5' }, { tag: `[RESULT_${RN}_01]`, value: '7' }],
            shown: `TEST: ${T.dob}, [PERSON_1A2B3C4D5E6F7081], [AMOUNT_1] and [RESULT_${RN}_01].`,
        },
        {
            name: 'values holding what a pattern\'s replacement would read, each written as it is',
            text: `TEST: ${T.person} wrote to ${T.org}.`,
            values: [{ tag: T.person, value: '$& $1 $$ $\' $`' }, { tag: T.org, value: '\\1 \\g<0> \\0' }],
            shown: 'TEST: $& $1 $$ $\' $` wrote to \\1 \\g<0> \\0.',
        },
        {
            name: 'a value that reads as a tag, left as it is: the text read once',
            text: `TEST: ${T.person} and ${T.org}.`,
            values: [{ tag: T.person, value: T.org }, { tag: T.org, value: 'Halvern Docks' }],
            shown: `TEST: ${T.org} and Halvern Docks.`,
        },
        {
            name: 'characters outside the BMP before a tag and in a value, each where it stands',
            text: `TEST: \u{1F600} ${T.person} \u{1D11E} ${T.amount}.`,
            values: [{ tag: T.person, value: 'Zorabel \u{1F600}' }, { tag: T.amount, value: '\u{20AC}1,250.75' }],
            shown: 'TEST: \u{1F600} Zorabel \u{1F600} \u{1D11E} \u{20AC}1,250.75.',
        },
        {
            name: 'an empty value in its tag\'s place as any value is, and a value of null none: its tag as written',
            text: `TEST: <${T.person}> and ${T.org}.`,
            values: [{ tag: T.person, value: '' }, { tag: T.org, value: null }],
            shown: `TEST: <> and ${T.org}.`,
        },
        { name: 'a text of no tag as it is, whatever values are given', text: 'TEST: no tag here.', values: [{ tag: T.person, value: 'Zorabel Nuvvik' }], shown: 'TEST: no tag here.' },
        { name: 'the empty text', text: '', values: [], shown: '' },
    ];
}

/** The tags of gbtag/1's grammar in a text, then its handles, each once, in the order they first stand: a vector's texts hold no pending tag. */
const tagsOf = (text: string): string[] => [...new Set([...text.matchAll(/\[(?:[A-Z]+_[0-9a-f]{16}(?:_[1-9][0-9]*)?|CARD_\*[0-9]{4}|RESULT_[0-9a-f]{16}_[1-9][0-9]{0,5})\]/gu)]
    .map((m) => m[0]))];

/**
 * The answer a released section opens to (docs/architecture/formats/client.md, "The released answer"): its text, its candidates picked, each
 * member of a name the declaration gives neither an answer nor a released one, beside its text's tags their slots.
 */
function opened(member: Record<string, unknown>, section: Section): Record<string, unknown> {
    const released = section.released as Released;
    const added = Object.fromEntries(Object.entries(member).filter(([name]) => ![SearchAnswer.shape, ReleasedSearchAnswer.shape].some((shape) => Object.hasOwn(shape, name))));
    const candidates = member.released as Record<string, unknown[]>;
    const picked = (list: unknown[], picks: boolean[]) => list.filter((_, at) => picks[at] === true);
    const units = picked(candidates.unitsStatedTwice as unknown[], released.picks.units);
    const slots = new Map(section.slots.map((slot) => [slot.tag, valueOf(slot)]));
    return {
        want: member.want, text: released.text, stated: released.from === 'memory', complete: released.complete,
        partialReads: picked(candidates.partialReads as unknown[], released.picks.reads), reasoned: member.reasoned, steps: member.steps,
        restsOn: picked(candidates.restsOn as unknown[], released.picks.rows), handles: picked(candidates.handles as unknown[], released.picks.handles),
        from: released.from,
        ...(units.length === 0 ? {} : { unitsStatedTwice: units, ...(released.total === 0 ? {} : { unitsStatedTwiceTotal: released.total }) }),
        marksUnused: member.marksUnused, ...added,
        values: tagsOf(released.text).map((tag) => slots.get(tag) ?? { tag, reason: 'not_held' }),
    };
}

/**
 * A list as a client hands it on: each identity's forms' values beside it, `forms` of them in their order; of records read, the held ones as
 * `unsure`, each its ids, its score and threshold and its sides beside their tags, and how many the judge is unsure of, 0 where none is
 * held; neither where no record is.
 */
function listBeside(result: Record<string, unknown>, sections: readonly Section[]): unknown {
    const forms = sections.filter((s) => s.place === 'form');
    let at = 0;
    const data = (result.data as Array<Record<string, unknown>>).map((row) => {
        const taken = forms.slice(at, at + (row.forms as number));
        at += taken.length;
        return { ...row, values: taken.map((s) => valueOf(s.slots[0] as Slot)) };
    });
    const records = sections.flatMap((s) => (s.pair === undefined ? [] : [s.pair]));
    const held = records.flatMap((pair) => (pair.held ? [pair] : []));
    const side = (s: Side) => (s.code === 'value' ? { tag: `[${s.type}_${s.id}]`, value: s.value } : { tag: `[${s.type}_${s.id}]`, reason: s.code });
    const unsure = held.map((pair) => ({ identity: pair.a.id, other: pair.b.id, score: pair.score, threshold: pair.threshold, values: [side(pair.a), side(pair.b)] }));
    return { ...result, data, ...(records.length === 0 ? {} : { unsure, unsureOf: held[0]?.of ?? 0 }) };
}

/** The rendered result a client hands on: the masked result with each place's values beside it, a released answer opened. */
function beside(operationId: string, result: Record<string, unknown>, sections: readonly Section[]): unknown {
    const at = (place: string, index: number) => sections.find((s) => s.place === place && s.index === index)?.slots.map(valueOf);
    if (operationId === 'listIdentities') return listBeside(result, sections);
    if (operationId === 'readHistory') {
        // Each message its text's values; a released answer opened at its own place.
        return { ...result, data: (result.data as Array<Record<string, unknown>>).map((message, index) => {
            const released = sections.find((s) => s.place === 'released' && s.index === index);
            return { ...message, values: at('text', index) ?? [], ...(released === undefined ? {} : { answer: opened(message.answer as Record<string, unknown>, released) }) };
        }) };
    }
    if (operationId === 'toolPrivate') return { ...result, data: { ...(result.data as object), values: at('steps', 0) ?? [] } };
    if (WHOLE.includes(operationId)) return { ...result, data: { ...(result.data as object), values: at('text', 0) ?? [] } };
    const data = (result.data as Array<Record<string, unknown>>).map((row, index) => ({
        ...row, ...(at('text', index) === undefined ? {} : { values: at('text', index) }), ...(at('brief', index) === undefined ? {} : { briefValues: at('brief', index) }),
        ...(at('now', index) === undefined ? {} : { nowValues: at('now', index) }), ...(at('beside', index) === undefined ? {} : { besideValues: at('beside', index) }),
    }));
    const released = sections.find((s) => s.place === 'released');
    if (released !== undefined) return { ...result, data, answer: opened(result.answer as Record<string, unknown>, released) };
    const part = sections.find((s) => s.place === 'part');
    if (part === undefined) return { ...result, data, ...(at('answer', 0) === undefined ? {} : { answer: { ...(result.answer as object), values: at('answer', 0) } }) };
    // A release's part: the core's member gives way to what it found, beside the answer, nothing where it found none.
    const { part: _place, ...answer } = result.answer as Record<string, unknown>;
    const found = part.part as Part;
    const slots = new Map(part.slots.map((slot) => [slot.tag, valueOf(slot)]));
    return {
        ...result, data, answer: {
            ...answer, ...(at('answer', 0) === undefined ? {} : { values: at('answer', 0) }),
            ...(found.text === '' ? {} : { releasedPart: { from: found.from, text: found.text, values: tagsOf(found.text).map((tag) => slots.get(tag) ?? { tag, reason: 'not_held' }) } }),
        },
    };
}

type Old = { readonly honest?: ReadonlyArray<{ name: string; head?: string }>; readonly refused?: ReadonlyArray<{ name: string; body?: string }> };

/**
 * The group: its keys, the honest renderings, the refused cases in the client's order, the frame -- its caps, its widths, frames alone --,
 * texts of the client's own, and what a person reads.
 */
export function renderedVectors(keys: Record<string, RenderKey>, encryptedReply: (operationId: string, proof: string, plaintext: string) => string, proof: string, old: Old | undefined) {
    const reply = keys.reply as RenderKey;
    const signer = keys.replySign as RenderKey;
    const other = keys.otherSign as RenderKey;
    const ephemeral = keys.renderEphemeral as RenderKey;
    const iv = b64(Buffer.from('c0c1c2c3c4c5c6c7c8c9cacb', 'hex'));
    /** A signature over `input`, the file's own while it verifies under `key`. */
    const signatureOf = (key: RenderKey, input: string, kept: string | undefined) => {
        const bytes = Buffer.from(input, 'ascii');
        if (kept !== undefined && verify('sha256', bytes, { key: publicKeyOf(key), dsaEncoding: 'ieee-p1363' }, Buffer.from(kept, 'base64url'))) return kept;
        return sign('sha256', bytes, { key: privateOf(key), dsaEncoding: 'ieee-p1363' }).toString('base64url');
    };
    const keptSignature = (group: 'honest' | 'refused', name: string) => {
        const found = group === 'honest' ? old?.honest?.find((c) => c.name === name)?.head : (() => {
            const body = old?.refused?.find((c) => c.name === name)?.body;
            try {
                return body === undefined ? undefined : (JSON.parse(body) as { rendered?: { head?: string } }).rendered?.head;
            } catch {
                return undefined;
            }
        })();
        return typeof found === 'string' ? found.split('.')[2] : undefined;
    };
    /** A head of `payload`, signed by `key` under `kid`; the protected and payload segments written as given, or their canonical JSON. */
    const headOf = (payload: Record<string, unknown> | string, opts: { key?: RenderKey; kid?: string; protectedJson?: string; group: 'honest' | 'refused'; name: string }) => {
        const protectedSegment = b64(opts.protectedJson ?? canonicalJson({ alg: 'ES256', kid: opts.kid ?? signer.thumbprint, typ: 'gbreply+jws' }));
        const payloadSegment = b64(typeof payload === 'string' ? payload : canonicalJson(payload));
        const input = `${protectedSegment}.${payloadSegment}`;
        return { protectedSegment, payloadSegment, input, head: `${input}.${signatureOf(opts.key ?? signer, input, keptSignature(opts.group, opts.name))}` };
    };
    /** The piece of `frame` under `key`'s agreement with the reply key, `input` its associated data. */
    const pieceOf = (frame: Buffer, input: string, key: RenderKey = ephemeral, ivText: string = iv) => {
        const shared = diffieHellman({ privateKey: privateOf(key), publicKey: publicKeyOf(reply) });
        const contentKey = concatKdf(shared);
        const cipher = createCipheriv('aes-256-gcm', contentKey, Buffer.from(ivText, 'base64url'));
        cipher.setAAD(Buffer.from(input, 'ascii'));
        const ciphertext = Buffer.concat([cipher.update(frame), cipher.final()]);
        return { shared: shared.toString('hex'), contentKey: contentKey.toString('hex'), piece: `${ivText}.${b64(ciphertext)}.${b64(cipher.getAuthTag())}` };
    };
    const payloadOf = (operationId: string, plaintext: string, epk: RenderKey = ephemeral) => ({
        epk: publicOf(epk), gbr: 'gbreply/1', op: operationId, rd: b64(sha(plaintext)), rk: reply.thumbprint, rqh: b64(sha(proof)),
    });

    const honest = honestCases().map((c) => {
        const plaintext = JSON.stringify(c.result);
        const frame = frameOf(c.sections);
        const { head, input } = headOf(payloadOf(c.operationId, plaintext), { group: 'honest', name: c.name });
        const sealed = pieceOf(frame, input);
        const compact = encryptedReply(c.operationId, proof, plaintext);
        return {
            name: c.name, operationId: c.operationId, proof, replyKey: 'reply', signer: 'replySign', plaintext, reply: compact, frame: frame.toString('hex'), sections: c.sections,
            iv, shared: sealed.shared, contentKey: sealed.contentKey, head, piece: sealed.piece,
            body: JSON.stringify({ reply: compact, rendered: { head, piece: sealed.piece } }),
            rendered: beside(c.operationId, c.result as Record<string, unknown>, c.sections),
        };
    });
    const first = honest[0] as (typeof honest)[number];
    const empty = honest.find((c) => c.name.startsWith('a search released in clear that found no row')) as (typeof honest)[number];
    const plan = honest[2] as (typeof honest)[number];
    const firstCase = honestCases()[0] as ReturnType<typeof honestCases>[number];
    const firstPayload = payloadOf(first.operationId, first.plaintext);
    const firstFrame = Buffer.from(first.frame, 'hex');
    const body = (reply: string, rendered: unknown) => JSON.stringify({ reply, rendered });
    /** A rendering of the first case whose head is written from `payload` and `opts`, its piece sealed for that head, `frame` its plaintext. */
    const resealed = (name: string, payload: Record<string, unknown> | string, opts: Partial<Parameters<typeof headOf>[1]> = {}, frame: Buffer = firstFrame, pieceKey?: RenderKey) => {
        const made = headOf(payload, { group: 'refused', name, ...opts });
        return body(first.reply, { head: made.head, piece: pieceOf(frame, made.input, pieceKey).piece });
    };
    const [h1, h2, h3] = first.head.split('.') as [string, string, string];
    const [p1, p2, p3] = first.piece.split('.') as [string, string, string];
    const touched = (segment: string): string => `${segment.startsWith('A') ? 'B' : 'A'}${segment.slice(1)}`;
    const otherFrameReply = encryptedReply(first.operationId, proof, JSON.stringify({ ...(firstCase.result as object), partial: true }));
    const withoutRow = (sections: Section[]) => sections.filter((s) => !(s.place === 'text' && s.index === 1));
    const moved = firstCase.sections.map((s) => (s.place === 'text' && s.index === 1 ? { ...s, slots: [...s.slots.slice(0, 2), { tag: T.amount, value: '$1,250.75' }] } : s));
    const planSections = (honestCases()[2] as ReturnType<typeof honestCases>[number]).sections;
    const otherKind = planSections.map((s) => ({ ...s, slots: s.slots.map((slot, at) => (at === 0 ? { ...slot, handle: { kind: 'rows', of: 2 },
        result: { kind: 'rows' as const, unread: 0, all: 2, rows: [{ rank: 1, value: 1550.75, unit: 'USD' }, { rank: 0, value: 0, unit: '' }], branch: null } } : slot)) }));
    const planPayload = payloadOf(plan.operationId, plan.plaintext);
    const planResealed = (name: string, frame: Buffer) => {
        const made = headOf(planPayload, { group: 'refused', name });
        return body(plan.reply, { head: made.head, piece: pieceOf(frame, made.input).piece });
    };
    const frameBent = (bend: (frame: Buffer) => Buffer) => bend(Buffer.from(firstFrame));
    // The first case's masked result told masked, a rendering sealed for it all the same: rd its digest, the first case's frame.
    const maskedPlaintext = JSON.stringify({ ...(firstCase.result as object), presentation: { requested: 'masked', effective: 'masked' } });
    const maskedHead = headOf(payloadOf(first.operationId, maskedPlaintext), { group: 'refused', name: 'a rendering beside a reply of another presentation' });
    const maskedRendered = body(encryptedReply(first.operationId, proof, maskedPlaintext), { head: maskedHead.head, piece: pieceOf(firstFrame, maskedHead.input).piece });
    // A masked result holding what a rendering gives: told masked with no rendering, or rendered, rd its digest and the frame its own.
    const holding = (name: string, base: (typeof honest)[number], change: (result: Record<string, unknown>) => Record<string, unknown>, rendering: boolean) => {
        const plaintext = JSON.stringify(change(JSON.parse(base.plaintext) as Record<string, unknown>));
        const reply = encryptedReply(base.operationId, proof, plaintext);
        if (!rendering) return { operationId: base.operationId, body: JSON.stringify({ reply }) };
        const made = headOf(payloadOf(base.operationId, plaintext), { group: 'refused', name });
        return { operationId: base.operationId, body: body(reply, { head: made.head, piece: pieceOf(Buffer.from(base.frame, 'hex'), made.input).piece }) };
    };
    const told = { requested: 'masked', effective: 'masked' };
    // A plan's handle that a step writes with neither kind nor size: alone, before the step that writes its form, or after it.
    const stepsOf = (result: Record<string, unknown>) => (result.data as { steps: Array<Record<string, unknown>> }).steps;
    const formless: ReadonlyArray<readonly [string, (steps: Array<Record<string, unknown>>) => unknown[]]> = [
        ['a plan whose step writes its handle with neither kind nor size, a rendering beside it', (steps) => steps.map((step) => (step.result === T.sum ? { step: step.step, result: T.sum } : step))],
        ['a plan whose handle a step writes with neither kind nor size before the step that writes its form, a rendering beside it', (steps) => [{ step: 1, result: T.sum }, ...steps]],
        ['a plan whose handle a step writes with neither kind nor size after the step that writes its form, a rendering beside it', (steps) => [...steps, { step: 4, result: T.sum }]],
    ];
    const rowsOf = (result: Record<string, unknown>) => result.data as Array<Record<string, unknown>>;
    const answerCase = honest[1] as (typeof honest)[number];
    const turn = honest.find((c) => c.operationId === 'sendMessage') as (typeof honest)[number];
    const holdingCases: ReadonlyArray<readonly [string, (typeof honest)[number], (result: Record<string, unknown>) => Record<string, unknown>, boolean]> = [
        ['a masked reply whose row holds values beside its text', first, (r) => ({
            ...r, presentation: told, data: rowsOf(r).map((row, at) => (at === 0 ? { ...row, values: [{ tag: T.person, value: 'Zorabel Nuvvik' }] } : row)) }), false],
        ['a rendered reply whose row of no brief holds briefValues, rd its digest', first, (r) => ({
            ...r, data: rowsOf(r).map((row, at) => (at === 1 ? { ...row, briefValues: [{ tag: T.person, value: 'Zorabel Nuvvik' }] } : row)) }), true],
        ['a rendered answer holding values, rd its digest', answerCase, (r) => ({
            ...r, answer: { ...(r.answer as object), values: [{ tag: T.person, value: 'Zorabel Nuvvik' }] } }), true],
        ['a masked plan holding values beside its steps', plan, (r) => ({
            ...r, presentation: told, data: { ...(r.data as object), values: [{ tag: T.sum, value: '1550.75 USD' }] } }), false],
        ['a masked plan whose step holds values', plan, (r) => ({ ...r, presentation: told, data: { ...(r.data as object),
            steps: ((r.data as { steps: Array<Record<string, unknown>> }).steps).map((step, at) => (at === 0 ? { ...step, values: [{ tag: T.sum, value: '1550.75 USD' }] } : step)) } }), false],
        ['a masked plan holding an answer of values', plan, (r) => ({
            ...r, presentation: told, answer: { text: `TEST: ${T.sum}`, values: [{ tag: T.sum, value: '1550.75 USD' }] } }), false],
        ['a masked search holding values at its top', first, (r) => ({ ...r, presentation: told, values: [{ tag: T.person, value: 'Zorabel Nuvvik' }] }), false],
        ['a masked turn whose row holds values beside its text', turn, (r) => ({
            ...r, presentation: told, data: rowsOf(r).map((row) => ({ ...row, values: [{ tag: T.person, value: 'Zorabel Nuvvik' }] })) }), false],
        ['a rendered turn whose answer holds a release\'s part found, rd its digest', turn, (r) => ({
            ...r, answer: { ...(r.answer as object), releasedPart: { from: 'memory', text: `TEST: ${T.person}.`, values: [{ tag: T.person, value: 'Zorabel Nuvvik' }] } } }), true],
    ];
    // What only a rendering gives deeper than a row or a plan's data: in a public step's row, in the call a rendered reason's partial read names.
    const reason = honest.find((c) => c.name.startsWith('a reason resting on a computation')) as (typeof honest)[number];
    const deepCases: ReadonlyArray<readonly [string, (typeof honest)[number], (result: Record<string, unknown>) => Record<string, unknown>, boolean]> = [
        ['a masked plan whose public step\'s row holds values', plan, (r) => ({ ...r, presentation: told, data: { ...(r.data as object), steps: [{ step: 1, public: true,
            rows: [{ id: 'lease', label: 'TEST the lease', value: 3, values: [{ tag: T.sum, value: '1550.75 USD' }] }] }] } }), false],
        ['a rendered reason whose partial read\'s call holds values beside a tag, rd its digest', reason, (r) => ({ ...r, answer: { ...(r.answer as object),
            partialReads: [{ step: 1, tool: 'private', why: 'cut', call: { op: 'sum', values: [{ tag: T.amount, value: '$1,250.75' }] } }] } }), true],
    ];
    // A list's cases: its masked page holding what only a rendering gives, its page in clear with no rendering, its frame of other places.
    const list = honest.find((c) => c.operationId === 'listIdentities') as (typeof honest)[number];
    const listNone = honest.find((c) => c.name.startsWith('a list in clear of no identity')) as (typeof honest)[number];
    const listSections = (honestCases().find((c) => c.name === list.name) as ReturnType<typeof honestCases>[number]).sections;
    /** A rendering of the list over `plaintext`, the list's own unless given, its frame of `sections`. */
    const listResealed = (name: string, sections: readonly Section[], plaintext: string = list.plaintext) => {
        const made = headOf(payloadOf(list.operationId, plaintext), { group: 'refused', name });
        return body(encryptedReply(list.operationId, proof, plaintext), { head: made.head, piece: pieceOf(frameOf(sections), made.input).piece });
    };
    const withValues = (r: Record<string, unknown>) => rowsOf(r).map((row, at) => (at === 0 ? { ...row, values: [{ tag: row.tag, value: 'Zorabel Nuvvik' }] } : row));
    // A row of no type, its tag written of the text a language writes for none.
    const untyped = ({ type: _, ...row }: Record<string, unknown>, none: string) => ({ ...row, tag: `[${none}_${String(row.identity)}]` });
    const listHolding: ReadonlyArray<readonly [string, (typeof honest)[number], (result: Record<string, unknown>) => Record<string, unknown>, boolean]> = [
        ['a masked list whose identity holds values beside its tag', list, (r) => ({ ...r, presentation: told, data: withValues(r) }), false],
        ['a rendered list whose identity holds values beside its tag, rd its digest', list, (r) => ({ ...r, data: withValues(r) }), true],
        ['a masked list holding the pairs the judge is unsure of', list, (r) => ({ ...r, presentation: told, unsure: [{ identity: ID.first, other: ID.paired, score: 0.45, threshold: 0.5 }] }), false],
        ['a masked list holding how many pairs the judge is unsure of', list, (r) => ({ ...r, presentation: told, unsureOf: 1 }), false],
        ['a masked list whose identity\'s tag is another identity\'s', list, (r) => ({ ...r, presentation: told,
            data: rowsOf(r).map((row, at) => (at === 1 ? { ...row, tag: `[LOCATION_${ID.paired}]` } : row)) }), false],
        ['a rendered list whose one identity holds no form and another identity\'s tag, rd its digest', listNone, (r) => ({ ...r,
            data: [{ ...listed(ID.first, 'PERSON', [1, 1, 1, 0]), tag: `[ORGANIZATION_${ID.firm}]` }] }), true],
        ['a rendered list whose identity of no form, among identities of forms and records, holds another identity\'s tag, rd its digest', list, (r) => ({ ...r,
            data: [...rowsOf(r), { ...listed(ID.paired, 'PERSON', [1, 1, 1, 0]), tag: `[PERSON_${ID.first}]` }] }), true],
        ['a masked list whose identity holds no type, its tag of the text JavaScript writes for none', list, (r) => ({ ...r, presentation: told,
            data: rowsOf(r).map((row, at) => (at === 1 ? untyped(row, 'undefined') : row)) }), false],
        ['a masked list whose identity holds no type, its tag of the text Python writes for none', list, (r) => ({ ...r, presentation: told,
            data: rowsOf(r).map((row, at) => (at === 1 ? untyped(row, 'None') : row)) }), false],
    ];
    const pairAt = (index: number, pair: Pair): Section => ({ place: 'pair', index, slots: [], pair });
    const forms = listSections.filter((s) => s.place === 'form');
    const [heldFirst] = listSections.filter((s) => s.place === 'pair').map((s) => s.pair as Extract<Pair, { held: true }>);
    const another = (of: number): Pair => ({ held: true, of, threshold: 0.5, score: 0.55, a: sideOf(ID.place, 'LOCATION', { reason: 'not_output' }), b: sideOf(ID.second, 'LOCATION', { reason: 'not_output' }) });
    // A list whose identity's tag is another identity's, its form beside that tag: no page of the core's, whatever frame is beside it.
    const otherTag = JSON.stringify({ ...JSON.parse(list.plaintext) as object, data: rowsOf(JSON.parse(list.plaintext) as Record<string, unknown>)
        .map((row, at) => (at === 1 ? { ...row, tag: `[LOCATION_${ID.paired}]` } : row)) });
    const otherForm = listSections.map((s) => (s.place === 'form' && s.index === 3 ? { ...s, slots: [{ tag: `[LOCATION_${ID.paired}]`, reason: 'not_output' }] } : s));
    const listPlaces: ReadonlyArray<readonly [string, readonly Section[]]> = [
        ['a list\'s frame of a search\'s places', firstCase.sections],
        ['a list\'s frame without its identity\'s last form', listSections.filter((s) => !(s.place === 'form' && s.index === 2))],
        ['a list\'s frame of a record fewer than the pairs asked', listSections.filter((s) => !(s.place === 'pair' && s.index === 2))],
        ['a list\'s form beside another identity\'s tag', listSections.map((s) => (s.place === 'form' && s.index === 3 ? { ...s, slots: [{ tag: `[PERSON_${ID.first}]`, reason: 'not_output' }] } : s))],
        ['a list\'s record held after a record of none', [...forms, pairAt(0, { held: false }), pairAt(1, heldFirst as Pair), pairAt(2, { held: false })]],
        ['a list\'s two records held, of one pair the judge is unsure of in all', [...forms, pairAt(0, { ...heldFirst as Extract<Pair, { held: true }>, of: 1 }), pairAt(1, another(1)), pairAt(2, { held: false })]],
        ['a list\'s two records held, each of its own count', [...forms, pairAt(0, { ...heldFirst as Extract<Pair, { held: true }>, of: 2 }), pairAt(1, another(3)), pairAt(2, { held: false })]],
    ];
    // A number's slot alone: its kind's byte at 5 + 1 + its tag's length + 1, its code's before it; its counts, value, unit and branch after its size.
    const handleFrame = frameOf([{ place: 'answer', index: 0, slots: [{ tag: T.sum, result: { kind: 'number', unread: 1, all: 3, value: 1550.75, unit: 'USD', branch: null },
        handle: { kind: 'number', of: 3 } }] }]);
    const kindAt = 5 + 1 + T.sum.length + 1;
    const [unreadAt, valueAt, unitAt, branchAt] = [kindAt + 5, kindAt + 13, kindAt + 21, kindAt + 29];
    const bent = (bend: (frame: Buffer) => void) => { const f = Buffer.from(handleFrame); bend(f); return f.toString('hex'); };
    // The same slot not defined, and a yes or no's: its answer's byte after its counts, its branch after it.
    const notDefined = (kind: 'number' | 'boolean', bend: (frame: Buffer) => void) => {
        const f = frameOf([{ place: 'answer', index: 0, slots: [{ tag: T.sum, reason: 'undefined', result: { kind, unread: 1, all: 3, branch: 'yes' }, handle: { kind, of: 3 } }] }]);
        bend(f);
        return f.toString('hex');
    };
    const yesOrNo = (bend: (frame: Buffer) => void) => {
        const f = frameOf([{ place: 'answer', index: 0, slots: [{ tag: T.sum, result: { kind: 'boolean', unread: 0, all: 2, answer: 'yes', branch: 'no' }, handle: { kind: 'boolean', of: 2 } }] }]);
        bend(f);
        return f.toString('hex');
    };
    const chose = (ranks: readonly number[], over: Partial<Extract<Result, { kind: 'rows' }>> = {}): string => frameOf([{ place: 'answer', index: 0, slots: [{
        tag: T.largest, handle: { kind: 'rows', of: ranks.length },
        result: { kind: 'rows', unread: 0, all: ranks.length, rows: ranks.map((rank) => ({ rank, value: rank === 0 ? 0 : 100 * rank, unit: rank === 0 ? '' : 'USD' })), branch: null, ...over },
    }] }]).toString('hex');
    // The first slot of the first section: its code's byte at 5 + 1 + its tag's length, its length's two bytes after it.
    const codeAt = 5 + 1 + T.person.length;
    // A step that writes its handle's size as true, beside a handle of size 1: no size, as JavaScript compares a boolean and a number.
    const sizeTrue = (() => {
        const name = 'a plan whose step writes its handle\'s size as true, a handle of size 1 beside it';
        const read = JSON.parse(plan.plaintext) as Record<string, unknown>;
        const plaintext = JSON.stringify({ ...read, data: { ...(read.data as object), steps: stepsOf(read).map((step) => (step.result === T.sum ? { ...step, of: true } : step)) } });
        const sections = planSections.map((s) => ({ ...s, slots: s.slots.map((slot) => (slot.tag === T.sum ? { ...slot, handle: { kind: 'number', of: 1 } } : slot)) }));
        const made = headOf(payloadOf(plan.operationId, plaintext), { group: 'refused', name });
        return { name, check: 'places', code: 'reply_not_for_result', base: plan.name, body: body(encryptedReply(plan.operationId, proof, plaintext), {
            head: made.head, piece: pieceOf(frameOf(sections), made.input).piece }) };
    })();
    // A released answer's places: its frame's slots or its counts not its candidates', or a frame of a released answer beside an answer masked.
    const releasedCase = honest.find((c) => c.name.startsWith('a released direct answer')) as (typeof honest)[number];
    const besideCase = honest.find((c) => c.name.startsWith('a search\'s rows beside the values of their units')) as (typeof honest)[number];
    const releasedSections = (honestCases().find((c) => c.name === releasedCase.name) as ReturnType<typeof honestCases>[number]).sections;
    const releasedResealed = (name: string, plaintext: string, sections: Section[]) => {
        const made = headOf(payloadOf(releasedCase.operationId, plaintext), { group: 'refused', name });
        return body(encryptedReply(releasedCase.operationId, proof, plaintext), { head: made.head, piece: pieceOf(frameOf(sections), made.input).piece });
    };
    const bentReleased = (bend: (section: Section) => Section) => releasedSections.map((section) => (section.place === 'released' ? bend(section) : section));
    const releasedPlaces = [
        ['a released answer whose slots are not its tags', releasedCase.plaintext, bentReleased((section) => ({ ...section, slots: section.slots.slice(1) }))],
        ...(['rows', 'reads', 'units', 'handles'] as const).map((list) => [`a released answer that counts other ${list} than its member`, releasedCase.plaintext,
            bentReleased((section) => ({ ...section, released: { ...section.released as Released,
                picks: { ...(section.released as Released).picks, [list]: [...(section.released as Released).picks[list], false] } } }))]),
        ['a released answer\'s frame beside an answer masked', JSON.stringify({ ...JSON.parse(releasedCase.plaintext) as object,
            answer: { want: 'answer', text: `TEST: ${T.org} took ${T.amount}.`, stated: true, complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }], reasoned: false,
                steps: 0, restsOn: [{ documentId: `doc_${'0'.repeat(32)}`, ordinal: 1 }], handles: [], from: 'memory' } }), releasedSections],
    ].map(([name, plaintext, sections]) => ({ name: name as string, check: 'places', code: 'reply_not_for_result', base: releasedCase.name, operationId: releasedCase.operationId,
        body: releasedResealed(name as string, plaintext as string, sections as Section[]) }));
    // A history's cases: its page in clear with no rendering, a message of a rendered page holding values, its frame of other places; and a
    // search's released answer at its second row's place, a frame its reader reads, the search's places none of it.
    const history = honest.find((c) => c.operationId === 'readHistory') as (typeof honest)[number];
    const historySections = (honestCases().find((c) => c.name === history.name) as ReturnType<typeof honestCases>[number]).sections;
    const historyResealed = (name: string, sections: readonly Section[]) => {
        const made = headOf(payloadOf(history.operationId, history.plaintext), { group: 'refused', name });
        return body(history.reply, { head: made.head, piece: pieceOf(frameOf(sections), made.input).piece });
    };
    const historyPlaces = ([
        ['a history\'s message\'s place missing', historySections.filter((s) => !(s.place === 'text' && s.index === 2))],
        ['a history\'s released answer at another message\'s place', historySections.map((s) => (s.place === 'released' ? { ...s, index: 1 } : s))],
        ['a history\'s frame of a search\'s places', firstCase.sections],
    ] as const).map(([name, sections]) => ({ name, check: 'places', code: 'reply_not_for_result', base: history.name, operationId: history.operationId,
        body: historyResealed(name, sections) }));
    // A page's cases: its reply in clear with no rendering, holding values, its frame of other places.
    const page = honest.find((c) => c.operationId === 'toolRead') as (typeof honest)[number];
    const pageSections = (honestCases().find((c) => c.name === page.name) as ReturnType<typeof honestCases>[number]).sections;
    const pagePlaces = ([
        ['a page\'s frame without a tag of its brief', pageSections.map((s) => ({ ...s, slots: s.slots.filter((slot) => slot.tag !== T.org) }))],
        ['a page\'s frame of a tag its reply does not hold', pageSections.map((s) => ({ ...s, slots: s.slots.map((slot) => (slot.tag === T.org ? { tag: T.place, value: 'Bristol' } : slot)) }))],
        ['a page\'s frame of a search\'s places', firstCase.sections],
    ] as const).map(([name, sections]) => {
        const made = headOf(payloadOf(page.operationId, page.plaintext), { group: 'refused', name });
        return { name, check: 'places', code: 'reply_not_for_result', base: page.name, operationId: page.operationId,
            body: body(page.reply, { head: made.head, piece: pieceOf(frameOf(sections), made.input).piece }) };
    });
    const records = honest.find((c) => c.operationId === 'toolRecords') as (typeof honest)[number];
    const keyless = 'a records\' frame without the tag their unit\'s key alone holds';
    const recordsHead = headOf(payloadOf(records.operationId, records.plaintext), { group: 'refused', name: keyless });
    const recordsPlaces = { name: keyless, check: 'places', code: 'reply_not_for_result', base: records.name, operationId: records.operationId, body: body(records.reply, {
        head: recordsHead.head, piece: pieceOf(frameOf((honestCases().find((c) => c.name === records.name) as ReturnType<typeof honestCases>[number]).sections
            .map((s) => ({ ...s, slots: s.slots.filter((slot) => slot.tag !== T.place) }))), recordsHead.input).piece }) };
    const pageHolding: ReadonlyArray<readonly [string, (typeof honest)[number], (result: Record<string, unknown>) => Record<string, unknown>, boolean]> = [
        ['a masked page holding values beside its passages', page, (r) => ({ ...r, presentation: told, data: { ...(r.data as object), values: [{ tag: T.person, value: 'Zorabel Nuvvik' }] } }), false],
        ['a rendered page holding values beside its passages, rd its digest', page, (r) => ({ ...r, data: { ...(r.data as object), values: [{ tag: T.person, value: 'Zorabel Nuvvik' }] } }), true],
    ];
    const pastFirst = 'a search\'s released answer at its second row\'s place';
    const refused: Array<{ name: string; check: string; code: string; body: string; base?: string; operationId?: string }> = [
        { name: 'a member beside the reply and the rendering', check: 'form', code: 'reply_malformed', body: JSON.stringify({ reply: first.reply, rendered: { head: first.head, piece: first.piece }, x: 1 }) },
        { name: 'a rendering that is a text', check: 'form', code: 'reply_malformed', body: body(first.reply, first.head) },
        { name: 'a member beside the head and the piece', check: 'form', code: 'reply_malformed', body: body(first.reply, { head: first.head, piece: first.piece, chunks: [] }) },
        { name: 'a head of two segments', check: 'form', code: 'reply_malformed', body: body(first.reply, { head: `${h1}.${h2}`, piece: first.piece }) },
        { name: 'a payload past 1 KiB decoded', check: 'form', code: 'reply_malformed', body: resealed('a payload past 1 KiB decoded', { ...firstPayload, op: `${first.operationId}${'x'.repeat(1100)}` }) },
        { name: 'a signature of 63 bytes', check: 'form', code: 'reply_malformed', body: body(first.reply, { head: `${h1}.${h2}.${b64(Buffer.from(h3, 'base64url').subarray(0, 63))}`, piece: first.piece }) },
        { name: 'a piece of two segments', check: 'form', code: 'reply_malformed', body: body(first.reply, { head: first.head, piece: `${p1}.${p2}` }) },
        { name: 'an IV of eleven bytes', check: 'form', code: 'reply_malformed', body: body(first.reply, { head: first.head, piece: `${b64(Buffer.from(p1, 'base64url').subarray(0, 11))}.${p2}.${p3}` }) },
        { name: 'a tag of fifteen bytes', check: 'form', code: 'reply_malformed', body: body(first.reply, { head: first.head, piece: `${p1}.${p2}.${b64(Buffer.from(p3, 'base64url').subarray(0, 15))}` }) },
        { name: 'a payload that is no JSON', check: 'form', code: 'reply_malformed', body: resealed('a payload that is no JSON', 'TEST: no JSON') },
        { name: 'a member more in the payload', check: 'form', code: 'reply_malformed', body: resealed('a member more in the payload', { ...firstPayload, x: 'TEST' }) },
        { name: 'a protected header without its typ', check: 'form', code: 'reply_malformed', body: resealed('a protected header without its typ', firstPayload, { protectedJson: canonicalJson({ alg: 'ES256', kid: signer.thumbprint }) }) },
        { name: 'a payload in another spelling than its canonical JSON, the signer\'s signature over it', check: 'form', code: 'reply_malformed',
            body: resealed('a payload in another spelling than its canonical JSON, the signer\'s signature over it', JSON.stringify({
                rqh: firstPayload.rqh, rk: firstPayload.rk, rd: firstPayload.rd, op: firstPayload.op, gbr: firstPayload.gbr, epk: firstPayload.epk })) },
        { name: 'a body whose reply is written twice, the first nested a level past ANSWER_MOST_DEPTH', check: 'form', code: 'reply_malformed',
            body: `{"reply":${'['.repeat(ANSWER_MOST_DEPTH + 1)}${']'.repeat(ANSWER_MOST_DEPTH + 1)},"reply":${JSON.stringify(first.reply)},"rendered":${JSON.stringify({ head: first.head, piece: first.piece })}}` },
        // A member of the reply's header, of the head's protected header and of its payload nested a level past ANSWER_MOST_DEPTH, refused as
        // a text that does not parse, and to ANSWER_MOST_DEPTH, the next check's to refuse.
        ...[ANSWER_MOST_DEPTH + 1, ANSWER_MOST_DEPTH].flatMap((depth) => {
            const past = depth > ANSWER_MOST_DEPTH;
            const [check, code] = past ? ['form', 'reply_malformed'] : ['algorithms', 'reply_alg_unsupported'];
            const [h, k, iv, c, tg] = first.reply.split('.') as [string, string, string, string, string];
            const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8')) as Record<string, unknown>;
            const name = (what: string) => `${what} ${past ? 'a level past ANSWER_MOST_DEPTH' : 'ANSWER_MOST_DEPTH deep'}`;
            return [
                { name: name('a member of the reply\'s header nested'), check, code,
                    body: body([b64(JSON.stringify({ ...header, alg: deepObject(depth - 1) })), k, iv, c, tg].join('.'), { head: first.head, piece: first.piece }) },
                { name: name('a member of the head\'s protected header nested'), check, code, body: resealed(name('a member of the head\'s protected header nested'), firstPayload,
                    { protectedJson: canonicalJson({ alg: deepObject(depth - 1), kid: signer.thumbprint, typ: 'gbreply+jws' }) }) },
                { name: name('a member of the head\'s payload nested'), check, code,
                    body: resealed(name('a member of the head\'s payload nested'), { ...firstPayload, gbr: deepObject(depth - 1) }) },
            ];
        }),
        { name: 'another alg', check: 'algorithms', code: 'reply_alg_unsupported', body: resealed('another alg', firstPayload, { protectedJson: canonicalJson({ alg: 'ES384', kid: signer.thumbprint, typ: 'gbreply+jws' }) }) },
        { name: 'another typ', check: 'algorithms', code: 'reply_alg_unsupported', body: resealed('another typ', firstPayload, { protectedJson: canonicalJson({ alg: 'ES256', kid: signer.thumbprint, typ: 'gbcrep+jwe' }) }) },
        { name: 'another profile', check: 'algorithms', code: 'reply_alg_unsupported', body: resealed('another profile', { ...firstPayload, gbr: 'gbreply/2' }) },
        { name: 'a kid of 31 bytes', check: 'algorithms', code: 'reply_alg_unsupported', body: resealed('a kid of 31 bytes', firstPayload, { kid: b64(Buffer.alloc(31, 7)) }) },
        { name: 'an ephemeral key of another curve', check: 'algorithms', code: 'reply_alg_unsupported', body: resealed('an ephemeral key of another curve', { ...firstPayload, epk: { ...publicOf(ephemeral), crv: 'P-384' } }) },
        { name: 'a rendering for another reply key', check: 'request', code: 'reply_not_for_request', body: resealed('a rendering for another reply key', { ...firstPayload, rk: (keys.client as RenderKey).thumbprint }) },
        { name: 'a rendering of another operation', check: 'request', code: 'reply_not_for_request', body: resealed('a rendering of another operation', { ...firstPayload, op: 'toolPrivate' }) },
        { name: 'a rendering of another request', check: 'request', code: 'reply_not_for_request', body: resealed('a rendering of another request', { ...firstPayload, rqh: b64(sha('TEST: another proof')) }) },
        { name: 'rd taken out: the digest of other bytes', check: 'result', code: 'reply_not_for_result', body: resealed('rd taken out: the digest of other bytes', { ...firstPayload, rd: b64(sha('')) }) },
        { name: 'the masked result changed beside the rendering', check: 'result', code: 'reply_not_for_result', body: body(otherFrameReply, { head: first.head, piece: first.piece }) },
        { name: 'a kid no key resolves', check: 'key', code: 'reply_signing_key_unknown', body: resealed('a kid no key resolves', firstPayload, { kid: (keys.client as RenderKey).thumbprint, key: keys.client as RenderKey }) },
        { name: 'another key signed, under the reply-signing key\'s kid', check: 'signature', code: 'reply_signature_invalid', body: resealed('another key signed, under the reply-signing key\'s kid', firstPayload, { key: other }) },
        { name: 'the signature touched', check: 'signature', code: 'reply_signature_invalid', body: body(first.reply, { head: `${h1}.${h2}.${touched(h3)}`, piece: first.piece }) },
        { name: 'the head changed after it was signed: another ephemeral key', check: 'signature', code: 'reply_signature_invalid', body: body(first.reply, {
            head: `${h1}.${b64(canonicalJson({ ...firstPayload, epk: publicOf(other) }))}.${h3}`, piece: first.piece }) },
        { name: 'the ciphertext touched', check: 'piece', code: 'reply_unauthentic', body: body(first.reply, { head: first.head, piece: `${p1}.${touched(p2)}.${p3}` }) },
        { name: 'the tag touched', check: 'piece', code: 'reply_unauthentic', body: body(first.reply, { head: first.head, piece: `${p1}.${p2}.${touched(p3)}` }) },
        { name: 'the IV touched', check: 'piece', code: 'reply_unauthentic', body: body(first.reply, { head: first.head, piece: `${touched(p1)}.${p2}.${p3}` }) },
        { name: 'a piece sealed under another ephemeral key than the head names', check: 'piece', code: 'reply_unauthentic',
            body: resealed('a piece sealed under another ephemeral key than the head names', firstPayload, {}, firstFrame, other) },
        { name: 'a code of no meaning', check: 'frame', code: 'reply_malformed', body: resealed('a code of no meaning', firstPayload, {}, frameBent((f) => { f[codeAt] = 5; return f; })) },
        { name: 'a value where the code says none', check: 'frame', code: 'reply_malformed', body: resealed('a value where the code says none', firstPayload, {}, frameBent((f) => { f[codeAt] = 2; return f; })) },
        { name: 'a byte after a value that is not zero', check: 'frame', code: 'reply_malformed', body: resealed('a byte after a value that is not zero', firstPayload, {}, frameBent((f) => { f[codeAt + 3 + 63] = 1; return f; })) },
        { name: 'a place of no meaning', check: 'frame', code: 'reply_malformed', body: resealed('a place of no meaning', firstPayload, {}, frameBent((f) => { f[0] = 6; return f; })) },
        { name: 'a byte past the last section', check: 'frame', code: 'reply_malformed', body: resealed('a byte past the last section', firstPayload, {}, Buffer.concat([firstFrame, Buffer.of(0)])) },
        { name: 'the places out of their order', check: 'frame', code: 'reply_malformed', body: resealed('the places out of their order', firstPayload, {}, frameOf([...firstCase.sections].reverse())) },
        ...[...holdingCases, ...pageHolding].map(([name, base, change, rendering]) => ({ name, check: 'masked', code: 'reply_malformed', base: base.name, ...holding(name, base, change, rendering) })),
        { name: 'a tool\'s reply told masked, its data holding values', check: 'masked', code: 'reply_malformed', base: plan.name, operationId: 'toolRecords',
            body: JSON.stringify({ reply: encryptedReply('toolRecords', proof, JSON.stringify({ data: { rows: [{ text: `TEST: ${T.person} signed.` }], values: [{ tag: T.person, value: 'Zorabel Nuvvik' }] }, presentation: told })) }) },
        { name: 'a tool\'s reply told masked, a row of its data holding values', check: 'masked', code: 'reply_malformed', base: plan.name, operationId: 'toolRecords',
            body: JSON.stringify({ reply: encryptedReply('toolRecords', proof, JSON.stringify({ data: { rows: [{ text: `TEST: ${T.person} signed.`, values: [{ tag: T.person, value: 'Zorabel Nuvvik' }] }] }, presentation: told })) }) },
        { name: 'a tool\'s reply told masked, a participant of a record of its data holding values', check: 'masked', code: 'reply_malformed', base: plan.name,
            operationId: 'toolRecords', body: JSON.stringify({ reply: encryptedReply('toolRecords', proof, JSON.stringify({ data: { type: 'agreement', rows: [{ id: ['space', 'r1'],
                document: null, fields: {}, participants: [{ tag: T.person, role: 'party', values: [{ tag: T.person, value: 'Zorabel Nuvvik' }] }] }] }, presentation: told })) }) },
        ...deepCases.map(([name, base, change, rendering]) => ({ name, check: 'masked', code: 'reply_malformed', base: base.name, ...holding(name, base, change, rendering) })),
        ...listHolding.map(([name, base, change, rendering]) => ({ name, check: 'masked', code: 'reply_malformed', base: base.name, ...holding(name, base, change, rendering) })),
        { name: 'a list whose identity\'s tag is another identity\'s, its form beside that tag', check: 'masked', code: 'reply_malformed', base: list.name, operationId: list.operationId,
            body: listResealed('a list whose identity\'s tag is another identity\'s, its form beside that tag', otherForm, otherTag) },
        { name: 'a rendered history whose message holds values, rd its digest', check: 'masked', code: 'reply_malformed', base: history.name,
            ...holding('a rendered history whose message holds values, rd its digest', history, (r) => ({
                ...r, data: rowsOf(r).map((message, at) => (at === 0 ? { ...message, values: [{ tag: T.person, value: 'Zorabel Nuvvik' }] } : message)) }), true) },
        { name: 'a reply rendered with no rendering beside it', check: 'presentation', code: 'reply_malformed', body: JSON.stringify({ reply: first.reply }) },
        { name: 'a search released in clear that found no row, with no rendering beside it', check: 'presentation', code: 'reply_malformed', base: empty.name, operationId: empty.operationId,
            body: JSON.stringify({ reply: empty.reply }) },
        { name: 'a plan released in clear whose step holds a handle with neither kind nor size, with no rendering beside it', check: 'presentation', code: 'reply_malformed', base: plan.name,
            body: JSON.stringify({ reply: encryptedReply(plan.operationId, proof, JSON.stringify({ data: { steps: [{ step: 1, result: T.sum }], note: 'TEST: a step\'s "result" is a handle' }, presentation: presentation() })) }) },
        { name: 'a turn released in clear with no rendering beside it', check: 'presentation', code: 'reply_malformed', base: turn.name, operationId: turn.operationId,
            body: JSON.stringify({ reply: turn.reply }) },
        { name: 'a turn released in clear that found no row, with no rendering beside it', check: 'presentation', code: 'reply_malformed', base: turn.name, operationId: turn.operationId,
            body: JSON.stringify({ reply: encryptedReply(turn.operationId, proof, JSON.stringify({ ...TURN, data: [], partial: false, presentation: presentation() })) }) },
        { name: 'a rendering beside a reply of another presentation', check: 'presentation', code: 'reply_malformed', body: maskedRendered },
        { name: 'a list rendered with no rendering beside it', check: 'presentation', code: 'reply_malformed', base: list.name, operationId: list.operationId, body: JSON.stringify({ reply: list.reply }) },
        { name: 'a list in clear of no identity, with no rendering beside it', check: 'presentation', code: 'reply_malformed', base: listNone.name, operationId: listNone.operationId,
            body: JSON.stringify({ reply: listNone.reply }) },
        { name: 'a page in clear with no rendering beside it', check: 'presentation', code: 'reply_malformed', base: page.name, operationId: page.operationId, body: JSON.stringify({ reply: page.reply }) },
        ...(['toolRecords', 'toolUnitHistory'] as const).map((operationId) => {
            const of = honest.find((c) => c.operationId === operationId) as (typeof honest)[number];
            return { name: `${operationId === 'toolRecords' ? 'the records of a type' : 'a unit\'s history'} in clear with no rendering beside it`, check: 'presentation', code: 'reply_malformed', base: of.name, operationId,
                body: JSON.stringify({ reply: of.reply }) };
        }),
        { name: 'a history in clear with no rendering beside it', check: 'presentation', code: 'reply_malformed', base: history.name, operationId: history.operationId,
            body: JSON.stringify({ reply: history.reply }) },
        { name: 'a history in clear of no message, with no rendering beside it', check: 'presentation', code: 'reply_malformed', base: history.name, operationId: history.operationId,
            body: JSON.stringify({ reply: encryptedReply(history.operationId, proof, JSON.stringify({ data: [], nextCursor: null, presentation: presentation() })) }) },
        { name: 'a row\'s place missing', check: 'places', code: 'reply_not_for_result', body: resealed('a row\'s place missing', firstPayload, {}, frameOf(withoutRow(firstCase.sections))) },
        { name: 'a second tag rendered from the wrong side: another row\'s amount in a row\'s place', check: 'places', code: 'reply_not_for_result',
            body: resealed('a second tag rendered from the wrong side: another row\'s amount in a row\'s place', firstPayload, {}, frameOf(moved)) },
        { name: 'a plan\'s handle of another kind than its step\'s', check: 'places', code: 'reply_not_for_result', base: plan.name, body: planResealed('a plan\'s handle of another kind than its step\'s', frameOf(otherKind)) },
        ...releasedPlaces,
        sizeTrue,
        ...formless.map(([name, steps]) => ({ name, check: 'places', code: 'reply_not_for_result', base: plan.name, ...holding(name, plan, (r) => ({ ...r, data: { ...(r.data as object), steps: steps(stepsOf(r)) } }), true) })),
        ...listPlaces.map(([name, sections]) => ({ name, check: 'places', code: 'reply_not_for_result', base: list.name, operationId: list.operationId,
            body: listResealed(name, sections) })),
        ...historyPlaces,
        ...pagePlaces,
        recordsPlaces,
        { name: pastFirst, check: 'places', code: 'reply_not_for_result', base: releasedCase.name, operationId: releasedCase.operationId,
            body: releasedResealed(pastFirst, releasedCase.plaintext, releasedSections.map((s) => (s.place === 'released' ? { ...s, index: 1 } : s))) },
    ];

    // A released answer's part, alone in its place after one slot: its from at `tailAt`, its completeness, its total, its text's length
    // and its text, its counts after the text's width, its picks after them.
    const releasedSlot: Slot = { tag: T.org, value: 'Kelmarsh Holdings' };
    const tailAt = 5 + 1 + T.org.length + 1 + 2 + (CAPS.ORGANIZATION as number);
    const answeredTail: Released = { from: 'memory', complete: false, total: 0, text: 'TEST: Kelmarsh Holdings signed.',
        picks: { rows: [true], reads: [false], units: [false], handles: [false] } };
    const none = { rows: [false], reads: [false], units: [false], handles: [false] };
    const releasedFrame = (over: Partial<Released> = {}, bend?: (f: Buffer) => void, index = 0) => {
        const f = frameOf([{ place: 'released', index, slots: [releasedSlot], released: { ...answeredTail, ...over } }]);
        bend?.(f);
        return f.toString('hex');
    };
    const releasedRefused = [
        { name: 'a released answer of a from of no meaning', hex: releasedFrame({}, (f) => { f[tailAt] = 2; }) },
        { name: 'a released answer\'s completeness of no meaning', hex: releasedFrame({}, (f) => { f[tailAt + 1] = 2; }) },
        { name: 'complete, an answer beyond the memory', hex: releasedFrame({ from: 'knowledge', complete: true, picks: none }) },
        { name: 'complete, resting on a read not whole', hex: releasedFrame({ complete: true, picks: { ...none, rows: [true], reads: [true] } }) },
        { name: 'a released text of no byte', hex: releasedFrame({ text: '' }) },
        { name: 'a released text past its width', hex: releasedFrame({}, (f) => { f.writeUInt16BE(RELEASED_TEXT + 1, tailAt + 6); }) },
        { name: 'a released text of no UTF-8', hex: releasedFrame({}, (f) => { f[tailAt + 8] = 0xff; }) },
        { name: 'a byte after a released text that is not zero', hex: releasedFrame({}, (f) => { f[tailAt + 8 + answeredTail.text.length] = 0x41; }) },
        { name: 'a pick of no meaning, on a read not picked', hex: releasedFrame({}, (f) => { f[tailAt + 8 + RELEASED_TEXT + 8 + 1] = 2; }) },
        { name: 'a row picked by an answer beyond the memory', hex: releasedFrame({ from: 'knowledge' }) },
        { name: 'a read picked by an answer beyond the memory', hex: releasedFrame({ from: 'knowledge', picks: { ...none, reads: [true] } }) },
        { name: 'a unit picked by an answer beyond the memory', hex: releasedFrame({ from: 'knowledge', picks: { ...none, units: [true] } }) },
        { name: 'an answer of the memory resting on no row and no handle', hex: releasedFrame({ picks: none }) },
        { name: 'a total no larger than the units picked', hex: releasedFrame({ total: 1, picks: { ...none, rows: [true], units: [true] } }) },
        { name: 'a total with no unit picked', hex: releasedFrame({ total: 3 }) },
        { name: 'a released answer cut short', hex: releasedFrame().slice(0, -2) },
        { name: 'a released answer cut inside its text\'s width', hex: releasedFrame().slice(0, 2 * (tailAt + 8 + 100)) },
    ];
    // A release's part, alone in its place after one slot: its from at `tailAt`, its text's length, its text at its width.
    const partFrame = (part: Part, bend?: (f: Buffer) => void, index = 0) => {
        const f = frameOf([{ place: 'part', index, slots: [releasedSlot], part }]);
        bend?.(f);
        return f.toString('hex');
    };
    const foundPart: Part = { from: 'memory', text: 'TEST: Kelmarsh Holdings signed.' };
    const partRefused = [
        { name: 'a release\'s part of a from of no meaning', hex: partFrame(foundPart, (f) => { f[tailAt] = 2; }) },
        { name: 'a release\'s part whose text is past its width', hex: partFrame(foundPart, (f) => { f.writeUInt16BE(RELEASED_TEXT + 1, tailAt + 1); }) },
        { name: 'a byte after a release\'s part\'s text that is not zero', hex: partFrame(foundPart, (f) => { f[tailAt + 3 + foundPart.text.length] = 0x41; }) },
        { name: 'a release\'s part of no text beyond the memory', hex: partFrame({ from: 'knowledge', text: '' }) },
        { name: 'a release\'s part\'s text of no UTF-8', hex: partFrame(foundPart, (f) => { f[tailAt + 3] = 0xff; }) },
        { name: 'a release\'s part cut short', hex: partFrame(foundPart).slice(0, -2) },
        { name: 'a release\'s part of an index past 0', hex: partFrame(foundPart, undefined, 1) },
    ];
    // A pair's record alone in its place: its held byte at 5, its count at 6, its threshold at 10, its score at 18, its sides at 26 and at
    // 26 + SIDE -- each its id, then its type's byte, its code's, its value's length and its value.
    const heldPair: Extract<Pair, { held: true }> = { held: true, of: 2, threshold: 0.5, score: 0.45, a: sideOf(ID.first, 'PERSON', 'Zorabel Nuvvik'),
        b: sideOf(ID.paired, 'PERSON', { reason: 'not_held' }) };
    const pairFrame = (pair: Pair, bend?: (f: Buffer) => void, place = 'pair', slots: Slot[] = []) => {
        const f = frameOf([{ place, index: 0, slots, pair }]);
        bend?.(f);
        return f.toString('hex');
    };
    const [aAt, bAt] = [5 + 21, 5 + 21 + SIDE];
    const noRecord: Section = { place: 'pair', index: 0, slots: [], pair: { held: false } };
    const form: Section = { place: 'form', index: 0, slots: [{ tag: `[PERSON_${ID.first}]`, value: 'Zorabel Nuvvik' }] };
    const pairRefused = [
        { name: 'a record of no pair holding a byte that is not zero', hex: pairFrame({ held: false }, (f) => { f[5 + 4] = 1; }) },
        { name: 'a record held by a byte of no meaning', hex: pairFrame(heldPair, (f) => { f[5] = 2; }) },
        { name: 'a pair held of no pair the judge is unsure of in all, of 0', hex: pairFrame({ ...heldPair, of: 0 }) },
        { name: 'a threshold past 1', hex: pairFrame({ ...heldPair, threshold: 1.5 }) },
        { name: 'a threshold that is no number, NaN', hex: pairFrame({ ...heldPair, threshold: Number.NaN }) },
        { name: 'a score below 0', hex: pairFrame({ ...heldPair, score: -0.25 }) },
        { name: 'a score past 1', hex: pairFrame({ ...heldPair, score: 1.25 }) },
        { name: 'a score that is no number, NaN', hex: pairFrame({ ...heldPair, score: Number.NaN }) },
        { name: 'a score of -0', hex: pairFrame({ ...heldPair, score: -0 }) },
        { name: 'a threshold below 0 by the least step, -Number.MIN_VALUE', hex: pairFrame({ ...heldPair, threshold: -Number.MIN_VALUE }) },
        { name: 'a threshold past 1 by the least step, 1 + Number.EPSILON', hex: pairFrame({ ...heldPair, threshold: 1 + Number.EPSILON }) },
        { name: 'a score below 0 by the least step, -Number.MIN_VALUE', hex: pairFrame({ ...heldPair, score: -Number.MIN_VALUE }) },
        { name: 'a score past 1 by the least step, 1 + Number.EPSILON', hex: pairFrame({ ...heldPair, score: 1 + Number.EPSILON }) },
        { name: 'a side\'s id in uppercase hex', hex: pairFrame({ ...heldPair, a: { ...heldPair.a, id: ID.first.toUpperCase() } }) },
        { name: 'a side\'s id holding a letter past f', hex: pairFrame({ ...heldPair, a: { ...heldPair.a, id: `${ID.first.slice(0, 15)}g` } }) },
        { name: 'two sides, the larger id first', hex: pairFrame({ ...heldPair, a: { ...heldPair.a, id: ID.paired }, b: { ...heldPair.b, id: ID.first } }) },
        { name: 'two sides of one identity', hex: pairFrame({ ...heldPair, b: { ...heldPair.b, id: ID.first } }) },
        { name: 'a side of no type', hex: pairFrame(heldPair, (f) => { f[aAt + 16] = 0; }) },
        { name: 'a side of a type that is no name\'s', hex: pairFrame(heldPair, (f) => { f[aAt + 16] = 4; }) },
        { name: 'a second side of a type that is no name\'s', hex: pairFrame(heldPair, (f) => { f[bAt + 16] = 4; }) },
        { name: 'a side coded undefined', hex: pairFrame(heldPair, (f) => { f[bAt + 17] = 3; }) },
        { name: 'a side\'s code of no meaning', hex: pairFrame(heldPair, (f) => { f[bAt + 17] = 5; }) },
        { name: 'a value where a side\'s code says none', hex: pairFrame(heldPair, (f) => { f[aAt + 17] = 2; }) },
        { name: 'a side coded value with no value', hex: pairFrame(heldPair, (f) => { f[bAt + 17] = 0; }) },
        { name: 'a person\'s side whose value is past its family\'s cap, within the record\'s width', hex: pairFrame({ ...heldPair, a: { ...heldPair.a, value: 'Z'.repeat(65) } }) },
        { name: 'a side whose value is past the record\'s width', hex: pairFrame(heldPair, (f) => { f.writeUInt16BE(SIDE_VALUE + 1, aAt + 18); }) },
        { name: 'a side\'s value of no UTF-8', hex: pairFrame(heldPair, (f) => { f[aAt + 20] = 0xff; }) },
        { name: 'a byte after a side\'s value that is not zero', hex: pairFrame(heldPair, (f) => { f[aAt + 20 + Buffer.byteLength('Zorabel Nuvvik')] = 0x41; }) },
        { name: 'a pair\'s section holding a slot', hex: pairFrame(heldPair, undefined, 'pair', [{ tag: `[PERSON_${ID.first}]`, value: 'Zorabel Nuvvik' }]) },
        { name: 'a pair\'s record on a form\'s place', hex: pairFrame(heldPair, undefined, 'form') },
        { name: 'a pair\'s record cut short', hex: pairFrame(heldPair).slice(0, -2) },
        { name: 'two records of one index', hex: frameOf([noRecord, noRecord]).toString('hex') },
        { name: 'a form after a pair', hex: frameOf([noRecord, form]).toString('hex') },
        { name: 'a form\'s place twice', hex: frameOf([form, form]).toString('hex') },
    ];
    const frames = {
        caps: CAPS,
        widths: [[null, 0], ['number', 2], ['boolean', 2], ['rows', 0], ['rows', 1], ['rows', 3], ['rows', 10], ['rows', 2000]].map(([kind, of]) => ({ kind, of, width: width(kind as string | null, of as number) })),
        read: honest.map((c) => ({ name: c.name, hex: c.frame, sections: c.sections })),
        refused: [
            { name: 'a slot cut short', hex: firstFrame.subarray(0, firstFrame.length - 1).toString('hex') },
            { name: 'a tag of no grammar', hex: frameBent((f) => { f[6] = 0x7b; return f; }).toString('hex') },
            { name: 'a value of no UTF-8', hex: frameBent((f) => { f[codeAt + 3] = 0xff; return f; }).toString('hex') },
            { name: 'a value past its width', hex: frameBent((f) => { f.writeUInt16BE(65, codeAt + 1); return f; }).toString('hex') },
            { name: 'one tag twice in a place', hex: frameOf([{ place: 'text', index: 0, slots: [{ tag: T.person, value: 'A' }, { tag: T.person, value: 'B' }] }]).toString('hex') },
            { name: 'a place twice', hex: frameOf([{ place: 'text', index: 0, slots: [] }, { place: 'text', index: 0, slots: [] }]).toString('hex') },
            { name: 'a handle of no result rendered', hex: frameOf([{ place: 'answer', index: 0, slots: [{ tag: T.lost, value: 'x', handle: { kind: null, of: 0 } }] }]).toString('hex') },
            { name: 'a pending tag', hex: Buffer.concat([Buffer.of(1, 0, 0, 0, 1, 18), Buffer.from('[PERSON_PENDING_1]', 'ascii'), Buffer.of(2, 0, 0), Buffer.alloc(64)]).toString('hex') },
            { name: 'a handle of a kind of no meaning', hex: (() => { const f = Buffer.from(handleFrame); f[kindAt] = 4; return f; })().toString('hex') },
            { name: 'a handle too_long', hex: bent((f) => { f[kindAt - 1] = 4; }) },
            { name: 'a handle\'s result where its code says none', hex: bent((f) => { f[kindAt - 1] = 2; }) },
            { name: 'a handle\'s count unread past all', hex: bent((f) => { f.writeUInt32BE(4, unreadAt); }) },
            { name: 'a handle\'s number not finite', hex: bent((f) => { f.writeDoubleBE(Infinity, valueAt); }) },
            { name: 'a handle\'s number -0', hex: bent((f) => { f.writeDoubleBE(-0, valueAt); }) },
            { name: 'a handle\'s unit with a byte after its end', hex: bent((f) => { f[unitAt + 4] = 0x41; }) },
            { name: 'a handle\'s unit of no UTF-8', hex: bent((f) => { f[unitAt] = 0xff; }) },
            { name: 'a yes or no of no meaning', hex: yesOrNo((f) => { f[kindAt + 5 + 8] = 2; }) },
            { name: 'a number\'s branch of no meaning', hex: bent((f) => { f[branchAt] = 3; }) },
            { name: 'a yes or no\'s branch of no meaning', hex: yesOrNo((f) => { f[kindAt + 5 + 9] = 3; }) },
            { name: 'a number not defined holding a value', hex: notDefined('number', (f) => { f.writeDoubleBE(1550.75, valueAt); }) },
            { name: 'a number not defined holding a unit', hex: notDefined('number', (f) => { f[unitAt] = 0x55; }) },
            { name: 'a yes or no not defined holding an answer', hex: notDefined('boolean', (f) => { f[kindAt + 5 + 8] = 1; }) },
            { name: 'a result not defined whose unread passes all', hex: notDefined('number', (f) => { f.writeUInt32BE(4, unreadAt); }) },
            { name: 'a result not defined of a branch of no meaning', hex: notDefined('boolean', (f) => { f[kindAt + 5 + 9] = 3; }) },
            { name: 'rows not defined', hex: (() => { const f = Buffer.from(chose([0, 0]), 'hex'); f[kindAt - 1] = 3; return f.toString('hex'); })() },
            { name: 'two rows of one rank', hex: chose([1, 1, 0]) },
            { name: 'a rank past the rows chosen', hex: chose([0, 3, 1]) },
            { name: 'a row not chosen holding a value', hex: frameOf([{ place: 'answer', index: 0, slots: [{ tag: T.largest, handle: { kind: 'rows', of: 2 },
                result: { kind: 'rows', unread: 0, all: 2, rows: [{ rank: 1, value: 5, unit: 'USD' }, { rank: 0, value: 7, unit: '' }], branch: null } }] }]).toString('hex') },
            { name: 'a branch of no meaning', hex: (() => { const f = Buffer.from(chose([1, 0]), 'hex'); f[f.length - 1] = 3; return f.toString('hex'); })() },
            { name: 'rows read past the size of their input', hex: chose([1, 0], { all: 3 }) },
            // A rows result's first row's value: past its tag, its code, its kind and size and its counts, then its rank.
            { name: 'a row not chosen whose value is -0', hex: (() => {
                const f = Buffer.from(chose([0, 1]), 'hex');
                f.writeDoubleBE(-0, 5 + 1 + T.largest.length + 1 + 5 + 8 + 4);
                return f.toString('hex');
            })() },
            { name: 'a handle numbered with a leading zero', hex: (() => {
                const f = Buffer.from(handleFrame);
                const tag = Buffer.from(`[RESULT_${RN}_01]`, 'ascii');
                return Buffer.concat([f.subarray(0, 5), Buffer.of(tag.length), tag, f.subarray(6 + T.sum.length)]).toString('hex');
            })() },
            { name: 'a tag in fullwidth brackets', hex: (() => {
                const tag = Buffer.from('\uff3bPERSON_1a2b3c4d5e6f7081\uff3d', 'utf8');
                return Buffer.concat([Buffer.of(1, 0, 0, 0, 1, tag.length), tag, Buffer.of(2, 0, 0), Buffer.alloc(64)]).toString('hex');
            })() },
            { name: 'rows whose size runs past the frame', hex: (() => { const f = Buffer.from(chose([1, 0]), 'hex'); f.writeUInt32BE(0xffffffff, 5 + 1 + T.largest.length + 2); return f.toString('hex'); })() },
            { name: 'a tag coded value with no value', hex: (() => {
                const f = frameOf([{ place: 'text', index: 0, slots: [{ tag: T.person, reason: 'not_held' }] }]);
                f[5 + 1 + T.person.length] = 0;
                return f.toString('hex');
            })() },
            { name: 'a handle of no result whose size is not 0', hex: (() => {
                const f = frameOf([{ place: 'answer', index: 0, slots: [{ tag: T.lost, reason: 'not_held', handle: { kind: null, of: 0 } }] }]);
                f.writeUInt32BE(1, 5 + 1 + T.lost.length + 1 + 1);
                return f.toString('hex');
            })() },
            // A rows result's row n: past its tag, its code, its kind and size and its counts, then 20 bytes a row -- its rank, value and unit.
            { name: 'a row not chosen holding a unit', hex: (() => { const f = Buffer.from(chose([1, 0]), 'hex'); f[5 + 1 + T.largest.length + 1 + 5 + 8 + 20 + 12] = 0x55; return f.toString('hex'); })() },
            { name: 'a chosen row whose value is -0', hex: (() => { const f = Buffer.from(chose([1, 0]), 'hex'); f.writeDoubleBE(-0, 5 + 1 + T.largest.length + 1 + 5 + 8 + 4); return f.toString('hex'); })() },
            { name: 'a chosen row whose value is not finite', hex: (() => { const f = Buffer.from(chose([1, 0]), 'hex'); f.writeDoubleBE(Infinity, 5 + 1 + T.largest.length + 1 + 5 + 8 + 4); return f.toString('hex'); })() },
            { name: 'a tag coded undefined', hex: (() => {
                const f = frameOf([{ place: 'text', index: 0, slots: [{ tag: T.person, reason: 'not_held' }] }]);
                f[5 + 1 + T.person.length] = 3;
                return f.toString('hex');
            })() },
            ...releasedRefused,
            ...partRefused,
            ...pairRefused,
        ],
    };
    const renders = [
        { name: 'an agent\'s own answer: a name the rows carry, a tag none of them holds, a value held back', text: `TEST: ${T.person} paid ${T.amount} to ${T.org}; ask ${T.dob}.`, received: [0],
            values: [{ tag: T.person, value: 'Zorabel Nuvvik' }, { tag: T.amount, value: '$1,250.75' }, { tag: T.org, reason: 'not_held' }, { tag: T.dob, reason: 'not_held' }] },
        { name: 'the first reason of the results in their order, where none gives a value', text: `TEST: ${T.place} then ${T.test}.`, received: [0, 1],
            values: [{ tag: T.place, reason: 'too_long' }, { tag: T.test, reason: 'undefined', result: { kind: 'boolean', unread: 1, all: 2, branch: null } }] },
        {
            name: 'a value a later result gives, over a reason an earlier one gives', text: `TEST: ${T.place}.`,
            received: [0, { data: [{ text: `TEST: at ${T.place}.`, values: [{ tag: T.place, value: 'Kelmarsh' }], brief: null }], partial: false, presentation: presentation() }],
            values: [{ tag: T.place, value: 'Kelmarsh' }],
        },
        { name: 'a pending tag left out, the tag beside it given its value', text: `TEST: [PERSON_PENDING_1] met ${T.person}.`, received: [0],
            values: [{ tag: T.person, value: 'Zorabel Nuvvik' }] },
        { name: 'a handle beside its result and its text', text: `TEST: ${T.sum} in all.`, received: [1],
            values: [{ tag: T.sum, value: '1550.75 USD (2 of 3 read)', result: { kind: 'number', unread: 1, all: 3, value: 1550.75, unit: 'USD', branch: null } }] },
        {
            name: 'the places in their order: every row\'s text before any brief, the second row\'s text before the first row\'s brief', text: `TEST: ${T.person} signed.`,
            received: [{
                data: [
                    { text: `TEST: ${T.amount} paid.`, values: [{ tag: T.amount, value: '$1,250.75' }], brief: { summary: `TEST: ${T.person} lives here.` }, briefValues: [{ tag: T.person, value: 'Zorabel Nuvvik' }] },
                    { text: `TEST: ${T.person} wrote.`, values: [{ tag: T.person, value: 'Z. Nuvvik' }], brief: null },
                ],
                partial: false, presentation: presentation(),
            }],
            values: [{ tag: T.person, value: 'Z. Nuvvik' }],
        },
        {
            name: 'a text of the client\'s own beside a released answer\'s values: the tag its text writes given its value, a handle the release did not name not held',
            text: `TEST: ${T.amount} and ${T.lost}.`, received: [honest.indexOf(releasedCase)],
            values: [{ tag: T.amount, value: '$1,250.75' }, { tag: T.lost, reason: 'not_held' }],
        },
        {
            name: 'a text of the client\'s own beside the values beside a row: a tag only a value beside a row writes given its value',
            text: `TEST: the fee is ${T.place}\'s.`, received: [honest.indexOf(besideCase)], values: [{ tag: T.place, value: 'Saltmarsh' }],
        },
        {
            name: 'an administrator\'s own note beside a list\'s values: an identity\'s first form, and a pair\'s side the page does not list beside its value',
            text: `TEST: [PERSON_${ID.first}] and [PERSON_${ID.paired}] may be one person.`, received: [honest.indexOf(list)],
            values: [{ tag: `[PERSON_${ID.first}]`, value: 'Zorabel Nuvvik' }, { tag: `[PERSON_${ID.paired}]`, value: 'Zora Nuvvik' }],
        },
    ].map((c) => ({ ...c, received: c.received.map((r: unknown) => (typeof r === 'number' ? (honest[r] as (typeof honest)[number]).rendered : r)) }));
    return {
        signers: { replySign: { kid: signer.thumbprint, jwk: publicOf(signer) }, otherSign: { kid: other.thumbprint, jwk: publicOf(other) } },
        honest,
        refused: refused.map((c) => ({ replyKey: 'reply', operationId: (c.base === undefined ? first : plan).operationId, proof, base: c.base ?? first.name, ...c })),
        frames,
        renders,
        shown: shownCases(),
        members: memberCases(),
    };
}
