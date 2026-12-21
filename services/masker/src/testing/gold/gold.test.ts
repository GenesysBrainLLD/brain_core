// The gold set held well formed without the model, and its scorer and runner proved on made-up maskings: the cases
// (each surface at its offsets, ids unique, each shape a case lists in its text and each shape of its text listed,
// every shape and form present), the pinned outcomes (every case pinned, each residue with its reason, Leeds' LOCATION
// tag pinned), the scorer against the gold itself, an empty masking and a control masked, and the runner's comparison:
// one outcome changed is exit 1 and names its case. The real model's run is the runner's, in CI (run.ts).
//
// @lesson the corpus holds no CRLF, tab, P.O. box or typographic apostrophe; this set holds them, written apart from
// the code, so that the addresses, amounts and cities they can break are measured.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EntityType } from '../../entities.ts';
import { NerUnavailable } from '../../ner/port.ts';
import {
    checkCases, checkPinned, FORMS, readGold, readSet, readSetOrRefusal, SHAPE_NAMES, shapesOf, UNREVIEWED, type GoldCase, type Pinned, type PinnedCase,
} from './gold.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { tier12Tag, tier3Tag } from '../../../../../packages/gbtag/src/index.ts';
import { goldSet } from '../../../../../tools/gold/sets.ts';
import { changedFrom, classesOf, GoldUnscorable, outcomeOf, rebuild, spansOverNoEntity, type Masking, type MaskedSpan } from './score.ts';
import { parseArgs, pinnedText, runGold, type Measured } from './runner.ts';
import { WINDOW_PLAN } from '../../ner/model.ts';

const gold = readGold();
const cases = gold.raw as GoldCase[];
const pinned = gold.pinnedRaw as Pinned;

const ID = '0123456789abcdef';
const NS = 'fedcba9876543210';

function tagOf(type: EntityType, k: number): string {
    if (type === 'AMOUNT' || type === 'ADDRESS' || type === 'DOB') return tier3Tag(type, NS, k + 1);
    if (type === 'CARD') return '[CARD_*1234]';
    return tier12Tag(type, ID);
}

function masking(text: string, spans: readonly { start: number; end: number; type: EntityType }[]): Masking {
    const tagged: MaskedSpan[] = [...spans].sort((a, b) => a.start - b.start).map((s, k) => ({ start: s.start, end: s.end, tag: tagOf(s.type, k) }));
    return { masked: rebuild(text, tagged), spans: tagged };
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const byId = (id: string) => cases.find((c) => c.id === id)!;

test('the cases are well formed: each surface at its offsets, ids unique, each shape listed held and each held listed', () => {
    assert.deepEqual(checkCases(gold.raw), []);
    // each refusal, on a copy: what the check would say of a gold set gone wrong
    const shifted = copy(cases);
    const first = shifted[0].entities[0];
    shifted[0] = { ...shifted[0], entities: [{ ...first, start: first.start + 1 }, ...shifted[0].entities.slice(1)] };
    assert.match(checkCases(shifted).join('\n'), /do not hold/);
    const twice = copy(cases);
    twice[1] = { ...twice[1], id: twice[0].id };
    assert.match(checkCases(twice).join('\n'), /not unique/);
    const lf = copy(cases);
    const crlf = lf.findIndex((c) => c.shapes.includes('crlf'));
    lf[crlf] = { ...lf[crlf], text: lf[crlf].text.replaceAll('\r\n', '\n ') };
    assert.match(checkCases(lf).join('\n'), /shapes/);
    const bracket = copy(cases);
    bracket[0] = { ...bracket[0], text: bracket[0].text + ' [PERSON_x' };
    assert.match(checkCases(bracket).join('\n'), /bracket/);
    const overlap = copy(cases);
    const two = overlap.findIndex((c) => c.entities.length >= 2);
    const { start, end, surface } = overlap[two].entities[0];
    overlap[two] = { ...overlap[two], controls: [...overlap[two].controls, { start, end, surface }] };
    assert.match(checkCases(overlap).join('\n'), /overlap/);
    const long = copy(cases);
    long[0] = { ...long[0], text: long[0].text + ' x'.repeat(WINDOW_PLAN.width / 2 + 1) };
    assert.match(checkCases(long).join('\n'), /longer than one window/);
});

test('the shapes: CR LF and a lone CR told apart, a blank line in either break, each Unicode form by its code point', () => {
    assert.deepEqual(shapesOf('a\r\nb\r\nc'), ['crlf']);
    assert.deepEqual(shapesOf('a\rb'), ['cr']);
    assert.deepEqual(shapesOf('a\r\n\r\nb'), ['crlf', 'blank-line']);
    assert.deepEqual(shapesOf('a\n \t\nb'), ['blank-line', 'tab']);
    assert.deepEqual(shapesOf('a\nb'), []);
    const one = (code: number) => shapesOf(`a${String.fromCodePoint(code)}b`);
    assert.deepEqual(one(0xa0), ['nbsp']);
    for (const code of [0x2007, 0x2009, 0x202f, 0x3000]) assert.deepEqual(one(code), ['unicode-space'], code.toString(16));
    assert.deepEqual(one(0x200b), ['zero-width']);
    assert.deepEqual(one(0x200f), ['direction-mark']);
    assert.deepEqual(one(0xfeff), ['bom']);
    assert.deepEqual(one(0x663), ['arabic-indic-digit']);
    assert.deepEqual(one(0xff13), ['fullwidth-digit']);
    assert.deepEqual(one(0x2028), ['line-separator']);
    assert.deepEqual(one(0x2029), ['paragraph-separator']);
    assert.deepEqual(one(0x1f600), ['emoji']);
    assert.deepEqual(one(0x2018), ['left-single-quote']);
    assert.deepEqual(one(0x2019), ['right-single-quote']);
    assert.deepEqual(shapesOf("O'Brien  paid"), ['space-run']);
});

test('every shape is in a case that holds an entity, every form has its cases, and the cases of the forms review and coordinator are whole', () => {
    for (const shape of SHAPE_NAMES) assert.ok(cases.some((c) => c.shapes.includes(shape) && c.entities.length > 0), shape);
    for (const form of FORMS) assert.ok(cases.some((c) => c.form === form), form);
    assert.equal(cases.filter((c) => c.form === 'review').length, 38);
    assert.equal(cases.filter((c) => c.form === 'coordinator').length, 20);
    assert.ok(cases.length >= 200 && cases.length <= 400, String(cases.length));
    // the case byte for byte: the phone's groups split by no-break spaces, a tab before the apartment
    const nbsp = String.fromCodePoint(0xa0);
    assert.equal(byId('separator-coordinator-b14').text, `Call me on 020${nbsp}7946${nbsp}0958, I am at 1234 Main St\tApt 5B.`);
    // the negative control, whole: words that are also towns' names, its every word a control, and no entity
    const nonplace = byId('review-ambiguous-nonplace');
    assert.equal(nonplace.text, 'Reading is useful. A warm bath is nice. Mobile phones are useful.');
    assert.deepEqual(nonplace.entities, []);
    assert.equal(nonplace.controls.length, 12);
});

test('every case is pinned, nothing else is, and every residue has its reason', () => {
    assert.deepEqual(checkPinned(cases, gold.pinnedRaw), []);
    const residue = Object.entries(pinned).find(([, p]) => p.entities.some((e) => e.outcome !== 'masked'));
    assert.ok(residue, 'a residue to mutate');
    const [rid, rp] = residue;
    const k = rp.entities.findIndex((e) => e.outcome !== 'masked');
    const without = copy(pinned) as Record<string, PinnedCase>;
    delete (without[rid].entities[k] as { residue?: string }).residue;
    assert.match(checkPinned(cases, without).join('\n'), /without its reason/);
    const unreviewed = copy(pinned) as unknown as Record<string, { entities: { residue?: string }[] }>;
    unreviewed[rid].entities[k].residue = `${UNREVIEWED}: measured`;
    assert.match(checkPinned(cases, unreviewed).join('\n'), /not written yet/);
    const unpinned = copy(pinned) as Record<string, PinnedCase>;
    delete unpinned[cases[0].id];
    assert.match(checkPinned(cases, unpinned).join('\n'), /not pinned/);
    const extra = { ...copy(pinned), 'no-such-case': pinned[cases[0].id] };
    assert.match(checkPinned(cases, extra).join('\n'), /no case/);
    const masked = Object.entries(pinned).find(([, p]) => p.entities.some((e) => e.outcome === 'masked'))!;
    const owed = copy(pinned) as unknown as Record<string, { entities: { outcome: string; residue?: string }[] }>;
    owed[masked[0]].entities[masked[1].entities.findIndex((e) => e.outcome === 'masked')].residue = 'none owed';
    assert.match(checkPinned(cases, owed).join('\n'), /outcome that is none/);
});

test('Leeds is pinned as the LOCATION tag it gets, its reading\'s type in its context: no classification types it a person', () => {
    for (const [id, k] of [['coordinator-01-leeds-manchester', 0], ['review-cities-prose', 3]] as const) {
        const c = byId(id);
        assert.equal(c.entities[k].surface, 'Leeds');
        assert.equal(c.entities[k].type, 'LOCATION');
        const p = pinned[id].entities[k];
        assert.deepEqual([p.outcome, p.types, p.typePinned], ['masked', ['LOCATION'], true]);
        assert.equal(p.typeNote, undefined, 'no note tells why a place would be a person');
    }
    const told = Object.entries(pinned).flatMap(([id, p]) => p.entities.filter((e) => /classifier/i.test(e.typeNote ?? '')).map(() => id));
    assert.deepEqual(told, [], 'a note kept with its type tells the reading that types it');
});

test('@lesson the controls read as data are entities of their cases: each a datum, its type its category\'s tag type, no control over it', () => {
    // The 27 values read as data -- 16 numbers of an invoice or an order, 3 of a case, 3 of a payment's reference, 3 other references,
    // 2 streets -- are entities of their cases, each the value proper, its label left out ("PO 88213" gives 88213), a unit of an
    // address with its word.
    const DATA: ReadonlyArray<readonly [string, string, string, EntityType]> = [
        ['gold', 'coordinator-20-house-number-postcode', '27', 'ADDRESS'],
        ['gold', 'number-apartment-floor-rent', 'Apartment 12B', 'ADDRESS'],
        ['gold', 'number-room-nights-invoice', '7781', 'IDENTIFIER'],
        ['gold', 'review-numbers-words', '12345', 'IDENTIFIER'],
        ['gold', 'separator-boundary-order-number', '12345678', 'IDENTIFIER'],
        ['detection-dev', 'cell-neg-serial-date-1', 'JD0146000062218374', 'IDENTIFIER'],
        ['detection-dev', 'cell-pos-account-ref-1', '100482', 'IDENTIFIER'],
        ['detection-dev', 'digit-neg-ar-invoice-year-1', '584170', 'IDENTIFIER'],
        ['detection-dev', 'digit-neg-ar-invoice-year-1', '\u0665\u0668\u0664\u0661\u0667\u0660', 'IDENTIFIER'],
        ['detection-dev', 'digit-neg-ar-order-qty-1', '7302 1185 4409', 'IDENTIFIER'],
        ['detection-dev', 'digit-neg-ar-order-qty-1', '\u0667\u0663\u0660\u0662 \u0661\u0661\u0668\u0665 \u0664\u0664\u0660\u0669', 'IDENTIFIER'],
        ['detection-dev', 'digit-neg-fw-order-qty-1', '558213', 'IDENTIFIER'],
        ['detection-dev', 'digit-neg-fw-order-qty-1', '\uFF15\uFF15\uFF18\uFF12\uFF11\uFF13', 'IDENTIFIER'],
        ['detection-dev', 'digit-neg-fw-reference-count-1', '706-215-389', 'IDENTIFIER'],
        ['detection-dev', 'digit-neg-fw-reference-count-1', '\uFF17\uFF10\uFF16\uFF0D\uFF12\uFF11\uFF15\uFF0D\uFF13\uFF18\uFF19', 'IDENTIFIER'],
        ['detection-dev', 'heuristic-neg-faster-ref-1', '004417', 'IDENTIFIER'],
        ['detection-dev', 'heuristic-neg-mixed-statement-1', '99120', 'IDENTIFIER'],
        ['detection-dev', 'label-neg-sameline-1', '8835-201', 'IDENTIFIER'],
        ['detection-dev', 'label-neg-ssn-shaped-lf-1', '334 21 9087', 'IDENTIFIER'],
    ];
    for (const [set, id, surface, type] of DATA) {
        const inSet = set === 'gold' ? cases : readSet(goldSet(set)).raw as GoldCase[];
        const c = inSet.find((x) => x.id === id);
        assert.ok(c !== undefined, `${set} ${id}`);
        const e = c.entities.find((x) => x.surface === surface);
        assert.ok(e !== undefined && e.type === type, `${set} ${id}: ${surface} is an entity of type ${type}`);
        assert.ok(!c.controls.some((k) => k.start < e.end && e.start < k.end), `${set} ${id}: no control over ${surface}`);
    }
    assert.equal(DATA.length, 19, 'the 27 but the held-out part\'s 8, which its own suite holds (detection/heldOut.test.ts)');
});

test('@lesson the controls a blind classification called data are entities of their cases, as the 27 are', () => {
    // The 12 values read as data beside the 27 -- ten more of the 27's classes, a number in Arabic-Indic digits whose ASCII copy is
    // one of the 27, a payment's reference -- are entities of their cases as the 27 are: the value proper, its label left out
    // ("Order 12345" gives 12345, "Ref 2024/118" 2024/118), its type IDENTIFIER.
    const DATA: ReadonlyArray<readonly [string, string, string]> = [
        ['gold', 'review-numbers-near-money', '12345'], ['gold', 'coordinator-17-order-elm-street', '55210'],
        ['gold', 'address-us-blank-line-spaces', '4471'], ['gold', 'number-order-space-runs', '55210'], ['gold', 'number-invoice-tab-year', '10422'],
        ['gold', 'number-ref-date-nbsp', '2024/118'], ['gold', 'number-order-code-after', '48213'], ['gold', 'number-invoice-code-dollar-space', 'INV-2024-0042'],
        ['detection-dev', 'label-pos-amount-total-blank-1', '4471'],
    ];
    for (const [set, id, surface] of DATA) {
        const inSet = set === 'gold' ? cases : readSet(goldSet(set)).raw as GoldCase[];
        const c = inSet.find((x) => x.id === id);
        assert.ok(c !== undefined, `${set} ${id}`);
        const e = c.entities.find((x) => x.surface === surface);
        assert.ok(e !== undefined && e.type === 'IDENTIFIER', `${set} ${id}: ${surface} is an entity of type IDENTIFIER`);
        assert.ok(!c.controls.some((k) => k.start < e.end && e.start < k.end), `${set} ${id}: no control over ${surface}`);
    }
    assert.equal(DATA.length, 9, 'the 12 but the held-out part\'s 3, which its own suite holds (detection/heldOut.test.ts)');
});

test('the scorer: the gold against itself leaks nothing and masks no control', () => {
    const scored = cases.map((c) => {
        const m = masking(c.text, c.entities);
        const outcome = outcomeOf(c, m);
        assert.deepEqual(outcome.entities, c.entities.map((e) => ({ outcome: 'masked', types: [e.type] })), c.id);
        assert.ok(outcome.controls.every((k) => k.outcome === 'clear'), c.id);
        return { case: c, outcome, overNoEntity: spansOverNoEntity(c, m) };
    });
    const { total, types } = classesOf(scored);
    assert.equal(total.leaked, 0);
    assert.equal(total.controlsMasked, 0);
    assert.deepEqual(total.spansOverNoEntity, {});
    assert.equal(total.entities, cases.reduce((n, c) => n + c.entities.length, 0));
    assert.deepEqual(types.LOCATION!.tags, { LOCATION: types.LOCATION!.entities });
});

test('the scorer: an empty masking leaves every entity in clear', () => {
    const scored = cases.map((c) => ({ case: c, outcome: outcomeOf(c, { masked: c.text, spans: [] }), overNoEntity: [] }));
    const { total, forms } = classesOf(scored);
    assert.equal(total.clear, total.entities);
    assert.equal(total.leaked, total.entities);
    assert.equal(total.masked + total.partial + total.controlsMasked, 0);
    assert.equal(forms.review!.clear, cases.filter((c) => c.form === 'review').reduce((n, c) => n + c.entities.length, 0));
});

test('the scorer: a control masked is counted, a span over part of an entity is partial, and the tags give the types', () => {
    const c = byId('coordinator-16-zip-named');
    const zip = c.controls[0];
    assert.equal(zip.surface, 'ZIP code');
    const m = masking(c.text, [...c.entities, { start: zip.start, end: zip.end, type: 'ADDRESS' }]);
    const outcome = outcomeOf(c, m);
    assert.deepEqual(outcome.controls, [{ outcome: 'masked' }]);
    const { forms, total } = classesOf([{ case: c, outcome, overNoEntity: spansOverNoEntity(c, m) }]);
    assert.equal(forms.coordinator!.controlsMasked, 1);
    assert.deepEqual(total.spansOverNoEntity, { ADDRESS: 1 });
    const address = byId('review-extra-crlf');
    const e = address.entities[0];
    const half = outcomeOf(address, masking(address.text, [{ start: e.start + 8, end: e.end, type: 'ADDRESS' }]));
    assert.deepEqual(half.entities, [{ outcome: 'partial', types: ['ADDRESS'] }]);
    // a span over the entity's punctuation alone covers nothing it owes
    const comma = address.text.indexOf(',');
    assert.deepEqual(outcomeOf(address, masking(address.text, [{ start: comma, end: comma + 1, type: 'LOCATION' }])).entities,
        [{ outcome: 'clear', types: [] }]);
});

test('the scorer refuses a masking it cannot read whole: spans that do not give the masked text, spans that overlap, a tag of no form', () => {
    const c = byId('review-money-usd-tab');
    const m = masking(c.text, c.entities);
    assert.throws(() => outcomeOf(c, { ...m, masked: m.masked + '.' }), GoldUnscorable);
    assert.throws(() => outcomeOf(c, { masked: m.masked, spans: [...m.spans, { start: 6, end: 8, tag: m.spans[0].tag }] }), GoldUnscorable);
    assert.throws(() => outcomeOf(c, { masked: rebuild(c.text, [{ start: 5, end: 9, tag: '[AMOUNT]' }]), spans: [{ start: 5, end: 9, tag: '[AMOUNT]' }] }), GoldUnscorable);
    assert.doesNotThrow(() => outcomeOf(c, m));
});

const MADE: GoldCase[] = [
    { id: 'made-city', form: 'city', text: 'I moved to Leeds.', shapes: [], entities: [{ start: 11, end: 16, type: 'LOCATION', surface: 'Leeds' }], controls: [{ start: 2, end: 7, surface: 'moved' }] },
    { id: 'made-amount', form: 'amount', text: 'Paid USD\t5.', shapes: ['tab'], entities: [{ start: 5, end: 10, type: 'AMOUNT', surface: 'USD\t5' }], controls: [] },
];

function madeMeasure(over: Record<string, readonly { start: number; end: number; type: EntityType }[]>) {
    return async (c: GoldCase): Promise<Measured> => ({ masking: masking(c.text, over[c.id] ?? c.entities), scores: [] });
}

const MADE_PINNED: Pinned = {
    'made-city': { entities: [{ outcome: 'masked', types: ['PERSON'], typePinned: true, typeNote: 'made up' }], controls: [{ outcome: 'clear' }] },
    'made-amount': { entities: [{ outcome: 'masked', types: ['AMOUNT'], typePinned: false }], controls: [] },
};

test('the runner: none changed is exit 0; one outcome changed is exit 1 and names its case', async () => {
    const clock = () => 0;
    const same = await runGold({ raw: MADE, pinnedRaw: MADE_PINNED, record: false }, madeMeasure({ 'made-city': [{ start: 11, end: 16, type: 'PERSON' }] }), null, clock);
    assert.equal(same.exitCode, 0);
    assert.deepEqual([same.report.cases, same.report.unchanged, same.report.changed], [2, 2, []]);
    const leak = await runGold({ raw: MADE, pinnedRaw: MADE_PINNED, record: false }, madeMeasure({ 'made-city': [{ start: 11, end: 16, type: 'PERSON' }], 'made-amount': [] }), null, clock);
    assert.equal(leak.exitCode, 1);
    assert.deepEqual(leak.report.changed.map((c) => c.id), ['made-amount']);
    assert.deepEqual(leak.report.changed[0].got.entities, [{ outcome: 'clear', types: [] }]);
    assert.equal(leak.report.classes.forms.amount!.clear, 1);
    const control = await runGold({ raw: MADE, pinnedRaw: MADE_PINNED, record: false },
        madeMeasure({ 'made-city': [{ start: 2, end: 7, type: 'PERSON' }, { start: 11, end: 16, type: 'PERSON' }] }), null, clock);
    assert.equal(control.exitCode, 1);
    assert.deepEqual(control.report.changed.map((c) => c.id), ['made-city']);
});

test('the runner: a type changed is a change where it is pinned, and only there', async () => {
    const clock = () => 0;
    const retyped = await runGold({ raw: MADE, pinnedRaw: MADE_PINNED, record: false }, madeMeasure({}), null, clock);
    assert.equal(retyped.exitCode, 1);
    assert.deepEqual(retyped.report.changed.map((c) => c.id), ['made-city']);
    const unpinned = await runGold({ raw: MADE, pinnedRaw: MADE_PINNED, record: false },
        madeMeasure({ 'made-city': [{ start: 11, end: 16, type: 'PERSON' }], 'made-amount': [{ start: 5, end: 10, type: 'ADDRESS' }] }), null, clock);
    assert.equal(unpinned.exitCode, 0);
});

test('the runner: what it cannot read is exit 2 -- a model that fails, a case malformed, a pinned file malformed or short', async () => {
    const clock = () => 0;
    const fails = await runGold({ raw: MADE, pinnedRaw: MADE_PINNED, record: false }, async () => { throw new NerUnavailable(); }, null, clock);
    assert.equal(fails.exitCode, 2);
    assert.match(fails.error, /made-city could not be measured: NerUnavailable/);
    const malformed = copy(MADE);
    malformed[1] = { ...malformed[1], entities: [{ ...malformed[1].entities[0], end: malformed[1].entities[0].end + 1 }] };
    assert.equal((await runGold({ raw: malformed, pinnedRaw: MADE_PINNED, record: false }, madeMeasure({}), null, clock)).exitCode, 2);
    assert.equal((await runGold({ raw: MADE, pinnedRaw: { 'made-city': MADE_PINNED['made-city'] }, record: false }, madeMeasure({}), null, clock)).exitCode, 2);
    assert.equal((await runGold({ raw: MADE, pinnedRaw: null, record: false }, madeMeasure({}), null, clock)).exitCode, 2);
});

test('the runner records what it measured: a reason kept where its outcome is, a new residue unreviewed until written', async () => {
    const pins: Pinned = { 'made-city': { entities: [{ outcome: 'clear', types: [], typePinned: true, residue: 'measured, kept' }], controls: [{ outcome: 'clear' }] } };
    const run = await runGold({ raw: MADE, pinnedRaw: pins, record: true }, madeMeasure({ 'made-city': [], 'made-amount': [] }), null, () => 0);
    assert.equal(run.exitCode, 1);
    assert.ok(run.recorded !== null);
    assert.deepEqual(run.report.changed.map((c) => c.id), ['made-amount']);
    assert.equal(run.recorded['made-city'].entities[0].residue, 'measured, kept');
    assert.match(run.recorded['made-amount'].entities[0].residue ?? '', new RegExp(`^${UNREVIEWED}`));
    assert.match(checkPinned(MADE, run.recorded).join('\n'), /not written yet/);
    assert.equal(pinnedText(MADE, run.recorded).split('\n').length, 5);
});

test("the runner's command line: --socket, --runtime and --report once each, --record at most once, --set once per set named", () => {
    assert.deepEqual(parseArgs(['--socket', '/s', '--runtime', 'r x', '--report', 'out.json']), { socket: '/s', runtime: 'r x', report: 'out.json', record: null, sets: [] });
    assert.deepEqual(parseArgs(['--report', 'o', '--record', 'p', '--socket', 's', '--runtime', 'r']), { socket: 's', runtime: 'r', report: 'o', record: 'p', sets: [] });
    assert.deepEqual(parseArgs(['--set', 'detection-dev', '--socket', 's', '--runtime', 'r', '--report', 'o', '--set', 'gold']),
        { socket: 's', runtime: 'r', report: 'o', record: null, sets: ['detection-dev', 'gold'] });
    for (const argv of [[], ['--socket', 's', '--runtime', 'r'], ['--socket', 's', '--runtime', 'r', '--report'], ['--socket', 's', '--socket', 't', '--runtime', 'r', '--report', 'o'],
        ['--sock', 's', '--runtime', 'r', '--report', 'o'], ['--socket', '', '--runtime', 'r', '--report', 'o'],
        ['--set', 'gold', '--set', 'gold', '--socket', 's', '--runtime', 'r', '--report', 'o'], ['--set', '', '--socket', 's', '--runtime', 'r', '--report', 'o']]) {
        assert.ok('error' in parseArgs(argv), JSON.stringify(argv));
    }
});

const ROW: GoldCase = {
    id: 'made-row', form: 'cell', text: 'Acct\t31926819\t4471 note', shapes: ['tab'],
    entities: [{ start: 5, end: 13, type: 'IDENTIFIER', surface: '31926819' }, { start: 14, end: 18, type: 'IDENTIFIER', surface: '4471' }],
    controls: [{ start: 19, end: 23, surface: 'note' }],
};

test('the scorer: a span over two entities joins them, each marked so, and a join is a change of the case', () => {
    const one = outcomeOf(ROW, masking(ROW.text, [{ start: 5, end: 18, type: 'IDENTIFIER' }]));
    assert.deepEqual(one.entities, [{ outcome: 'masked', types: ['IDENTIFIER'], joined: true }, { outcome: 'masked', types: ['IDENTIFIER'], joined: true }]);
    const two = outcomeOf(ROW, masking(ROW.text, ROW.entities));
    assert.deepEqual(two.entities, [{ outcome: 'masked', types: ['IDENTIFIER'] }, { outcome: 'masked', types: ['IDENTIFIER'] }]);
    // a span over one entity and its separator alone joins nothing
    assert.equal(outcomeOf(ROW, masking(ROW.text, [{ start: 5, end: 14, type: 'IDENTIFIER' }, { start: 14, end: 18, type: 'IDENTIFIER' }])).entities[0].joined, undefined);
    const pins: PinnedCase = { entities: [{ outcome: 'masked', types: ['IDENTIFIER'], typePinned: true }, { outcome: 'masked', types: ['IDENTIFIER'], typePinned: true }], controls: [{ outcome: 'clear' }] };
    assert.equal(changedFrom(pins, two), false);
    assert.equal(changedFrom(pins, one), true);
    const joinedPins: PinnedCase = { ...pins, entities: pins.entities.map((e) => ({ ...e, joined: true as const, residue: 'one span over the two cells' })) };
    assert.equal(changedFrom(joinedPins, one), false);
    assert.deepEqual(classesOf([{ case: ROW, outcome: one, overNoEntity: [] }], ['cell']).forms.cell!.joined, 2);
    // the pinned file says joined only as true, and a join owes its reason as a leak does
    assert.deepEqual(checkPinned([ROW], { 'made-row': joinedPins }), []);
    const unexplained = { 'made-row': { ...pins, entities: pins.entities.map((e) => ({ ...e, joined: true as const })) } };
    assert.match(checkPinned([ROW], unexplained).join('\n'), /without its reason/);
    const falsePin = { 'made-row': { ...pins, entities: [{ ...pins.entities[0], joined: false }, pins.entities[1]] } };
    assert.match(checkPinned([ROW], falsePin).join('\n'), /not an entity's outcome/);
});

test('the scorer: in a set that pins them, a span over no entity is a change of the case, and its pins must hold them', async () => {
    const noted = outcomeOf(ROW, masking(ROW.text, [...ROW.entities, { start: 0, end: 4, type: 'PERSON' }]));
    assert.deepEqual(noted.overNoEntity, ['PERSON']);
    const pins: PinnedCase = { entities: [{ outcome: 'masked', types: ['IDENTIFIER'], typePinned: true }, { outcome: 'masked', types: ['IDENTIFIER'], typePinned: true }], controls: [{ outcome: 'clear' }] };
    // the gold set pins none: a new span over a word that is neither entity nor control changes nothing there
    assert.equal(changedFrom(pins, noted), false);
    assert.equal(changedFrom({ ...pins, overNoEntity: [] }, noted), true);
    assert.equal(changedFrom({ ...pins, overNoEntity: ['PERSON'] }, noted), false);
    assert.deepEqual(checkPinned([ROW], { 'made-row': { ...pins, overNoEntity: [] } }, false, true), []);
    assert.match(checkPinned([ROW], { 'made-row': pins }, false, true).join('\n'), /and the spans over no entity/);
    assert.match(checkPinned([ROW], { 'made-row': { ...pins, overNoEntity: [] } }).join('\n'), /not one outcome per entity/);
    assert.match(checkPinned([ROW], { 'made-row': { ...pins, overNoEntity: ['PERSON', 'ADDRESS'] } }, false, true).join('\n'), /sorted/);
    // the runner records them in such a set, and reads a change of them
    const set = { name: 'made', forms: ['cell'], pinsSpurious: true };
    const measure = async (): Promise<Measured> => ({ masking: masking(ROW.text, [...ROW.entities, { start: 0, end: 4, type: 'PERSON' }]), scores: [] });
    const recorded = await runGold({ raw: [ROW], pinnedRaw: null, record: true, set }, measure, null, () => 0);
    assert.ok(recorded.exitCode === 1 && recorded.recorded !== null);
    assert.deepEqual(recorded.recorded['made-row'].overNoEntity, ['PERSON']);
    const same = await runGold({ raw: [ROW], pinnedRaw: recorded.recorded, record: false, set }, measure, null, () => 0);
    assert.equal(same.exitCode, 0);
    const quieter = await runGold({ raw: [ROW], pinnedRaw: recorded.recorded, record: false, set },
        async () => ({ masking: masking(ROW.text, ROW.entities), scores: [] }), null, () => 0);
    assert.equal(quieter.exitCode, 1);
    // a case of a form its set does not have is refused
    assert.equal((await runGold({ raw: [ROW], pinnedRaw: recorded.recorded, record: false }, measure, null, () => 0)).exitCode, 2);
});

test('@lesson a set\'s file that is no JSON, or missing, is a refusal, as a malformed case is: exit 2, never an uncaught error', () => {
    const root = mkdtempSync(join(tmpdir(), 'gold-refusal-'));
    try {
        const set = goldSet('detection-held-out');
        const write = (path: string, text: string) => {
            mkdirSync(dirname(join(root, path)), { recursive: true });
            writeFileSync(join(root, path), text);
        };
        assert.ok('refused' in readSetOrRefusal(set, root), 'no cases file');
        write(set.cases, '[ not json');
        assert.ok('refused' in readSetOrRefusal(set, root), 'a cases file that is no JSON');
        write(set.cases, '[]');
        write(set.pinned, '{ not json');
        assert.ok('refused' in readSetOrRefusal(set, root), 'a pinned file that is no JSON');
        write(set.pinned, '{}');
        const files = readSetOrRefusal(set, root);
        assert.ok(!('refused' in files) && Array.isArray(files.raw), 'both files JSON');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
