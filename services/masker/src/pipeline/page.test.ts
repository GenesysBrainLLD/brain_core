// A page past the model's tokens is masked as one page (pipeline/mask.ts, plan): the rules, the readings resolved with the propagation,
// the copies, the canonicals, the types, the coreference and the tags read the page whole, and the model reads it in its windows
// (ner/windows.ts). Each case is written on a short page, within the bound, and on long ones at the places a cut could take it apart --
// a line's end before a line longer than any window, the lines where the tokens pass the bound --: a long page masks it as the short one
// does. Invented cases, in English, Spanish, French and German and in other scripts, across every line's end the rules read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CONTENT_UNITS, UNSET_PROFILE, type MaskingCategory, type Vetoes } from '../../../../packages/masker-wire/src/index.ts';
import { contentTokens, MAX_MODEL_TOKENS, modelTokens } from '../ner/tokens.ts';
import { nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import type { NerPort } from '../ner/port.ts';
import { canonicalName } from '../tags/normalize.ts';
import { identify } from '../tags/identity.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { maskDetailed, maskInStretches, type CopiedValue } from './mask.ts';
import { productMaskDeps } from './product.ts';

const signal = new AbortController().signal;
const random = (n: number) => new Uint8Array(n).fill(5);

/** Every line's end the rules read (detectors/separators.ts, BREAK): LF, CR LF, CR, the next-line control, the line and paragraph separators. */
const ENDS: ReadonlyArray<readonly [string, string]> = [['LF', '\n'], ['CRLF', '\r\n'], ['CR', '\r'], ['NEL', String.fromCharCode(0x85)],
    ['LS', String.fromCharCode(0x2028)], ['PS', String.fromCharCode(0x2029)]];

/** Marks no rule and no reading takes, a word each. */
const FILLER = (units: number) => '~'.repeat(units);
/** Lines of filler whose tokens stop short of the bound by `short`. */
function fillerLines(short: number): string[] {
    const lines: string[] = [];
    while (contentTokens(lines.join('\n')) <= MAX_MODEL_TOKENS - short) lines.push(FILLER(57));
    return lines;
}

const deps = (ner: NerPort, vetoes: Vetoes = { pairs: [], past: false }) =>
    productMaskDeps({ keys: TEST_KEYS, ner, random, rootGeneration: 0, knownTypes: new Map(), vetoes, profile: UNSET_PROFILE });

const longOnes = (pages: string[]): string[] => {
    for (const page of pages) assert.ok(page.length <= MAX_CONTENT_UNITS && contentTokens(page) > MAX_MODEL_TOKENS, 'the control: within the units, past the tokens');
    return pages;
};

/**
 * A case of one stretch at the places a cut could take it apart: first, its last line running on into a line longer than any window; and
 * on the line where the tokens pass the bound, or on one of the two lines before it.
 */
function placesOf(stretch: string): string[] {
    const lines = fillerLines(40);
    return longOnes([`${stretch} ${FILLER(9_000)}`, ...[0, 1, 2].map((back) => [...lines.slice(0, lines.length - back), stretch, ...lines.slice(0, back + 6)].join('\n'))]);
}

/** A case of two stretches far apart: the first at the page's head and the second past the bound, or the two either side of it. */
function apartOn(first: string, second: string): string[] {
    const lines = fillerLines(-100);
    const half = Math.floor(lines.length / 2);
    return longOnes([[first, ...lines, second].join('\n'), [...lines.slice(0, half), first, ...lines.slice(half), second].join('\n')]);
}

/** What a page masks of a case: each of its stretches with its tags, a tag by the order it first stands in, so that two pages compare. */
async function caseOf(page: string, stretches: readonly string[], ner: NerPort, vetoes?: Vetoes): Promise<string[]> {
    const { spans } = await maskDetailed(page, deps(ner, vetoes), signal);
    const order = new Map<string, number>();
    let from = 0;
    return stretches.map((stretch) => {
        const at = page.indexOf(stretch, from);
        assert.ok(at >= 0, `the case's stretch stands on the page: ${stretch}`);
        from = at + stretch.length;
        let out = '';
        let i = at;
        for (const s of spans.filter((x) => x.end > at && x.start < at + stretch.length)) {
            out += page.slice(i, Math.max(i, s.start));
            if (!order.has(s.tag)) order.set(s.tag, order.size);
            out += `<${s.type} ${order.get(s.tag)}${s.start < at || s.end > at + stretch.length ? ' across' : ''}>`;
            i = Math.max(i, s.end);
        }
        return out + page.slice(i, at + stretch.length);
    });
}

// @lesson -- red with a page past the tokens cut by the masker, each piece read by the rules alone (the masker's own cut): a value of the
// floor written across a line's end stands in clear in two halves where the cut falls between them.
test('@lesson a value of the floor is masked on a page past the model\'s tokens as on a short page wherever it falls: an IBAN across every line\'s end the rules read, and a card inside a line longer than any window', async () => {
    const ner = nerDouble({ names: [] });
    // Invented: an IBAN of the registry's length with its check digits right, written on two lines.
    for (const [label, end] of ENDS) {
        const stretch = `Überweisung an DE92 7654 3210${end}1029 3847 56 bis Freitag.`;
        const short = await caseOf(stretch, [stretch], ner);
        assert.equal(short[0], 'Überweisung an <IDENTIFIER 0> bis Freitag.', `the control, across ${label}: masked whole on a short page`);
        for (const page of placesOf(stretch)) assert.deepEqual(await caseOf(page, [stretch], ner), short, `the IBAN across ${label}`);
    }
    // Invented: a card number of a good Luhn sum, its groups spaced, at the places of a line of spaced marks where the tokens pass the bound.
    const stretch = 'Pagado con la tarjeta 4929 1357 0246 8137 el lunes.';
    const short = await caseOf(stretch, [stretch], ner);
    assert.equal(short[0], 'Pagado con la tarjeta <CARD 0> el lunes.', 'the control: the card masked whole on a short page');
    // Middle dots spaced, two tokens each: the bound falls near the 4,096th.
    const marks = (n: number) => String.fromCharCode(0xb7, 0x20).repeat(n);
    for (const before of [4_060, 4_075, 4_090, 4_105]) {
        const page = `${marks(before)}${stretch} ${marks(5_000 - before)}`;
        assert.ok(page.length <= MAX_CONTENT_UNITS && contentTokens(page) > MAX_MODEL_TOKENS, 'the control: within the units, past the tokens');
        assert.deepEqual(await caseOf(page, [stretch], ner), short, `the card after ${before} marks`);
    }
});

/** A model that reads a name only after a colon, as at the head of a list, and never where the page names it bare. */
function afterAColon(names: readonly DoubleName[]): NerPort {
    const double = nerDouble({ names });
    return { ...double, detect: async (texts, s) => (await double.detect(texts, s)).map((spans, i) => spans.filter((r) => texts[i]!.slice(0, r.start).trimEnd().endsWith(':'))) };
}

// @lesson -- red with the propagation run on each piece of a page apart (the masker's own cut): a name the model reads once, at the head of
// a list, stands in clear where a later piece names it bare.
test('@lesson a name the model reads once is masked wherever the page names it, on a page past the model\'s tokens as on a short one: in four languages and in other scripts', async () => {
    const cases: ReadonlyArray<readonly [string, string, string]> = [
        ['Attendees: Wendeline Corrbrook.', 'Wendeline Corrbrook', 'Minutes signed by Wendeline Corrbrook.'],
        ['Asistentes: Ximena Valdorrega.', 'Ximena Valdorrega', 'Acta firmada por Ximena Valdorrega.'],
        ['Présents : Aurélien Bastignac.', 'Aurélien Bastignac', 'Compte rendu signé par Aurélien Bastignac.'],
        ['Anwesend: Gesine Fallerstedt.', 'Gesine Fallerstedt', 'Protokoll unterzeichnet von Gesine Fallerstedt.'],
        ['الحضور: سلمى القرطاني.', 'سلمى القرطاني', 'وقّعت سلمى القرطاني المحضر.'],
        ['出席者: 早瀬 未央', '早瀬 未央', '議事録 署名 早瀬 未央'],
        ['참석자: 한 서윤', '한 서윤', '회의록 서명 한 서윤'],
        ['Присутствуют: Ольга Ветлугина.', 'Ольга Ветлугина', 'Протокол подписала Ольга Ветлугина.'],
    ];
    for (const [first, name, second] of cases) {
        const ner = afterAColon([{ surface: name, category: 'person' }]);
        const short = await caseOf(`${first}\n${second}`, [first, second], ner);
        assert.ok(short[1]!.includes('<PERSON 0>') && !short[1]!.includes(name), `the control: on a short page the bare name masked as the first: ${short[1]}`);
        for (const page of apartOn(first, second)) assert.deepEqual(await caseOf(page, [first, second], ner), short, name);
    }
});

// @lesson -- red with the coreference run on each piece of a page apart (the masker's own cut): a surname alone in a later piece is a person
// of its own, or is linked to a full name the page names only after it, or to one of the two full names of one surname the page names.
test('@lesson a full name and its surname are one person across a page past the model\'s tokens as on a short one; a full name after its surname, two full names of one surname and a veto kept as the page keeps them', async () => {
    const names: DoubleName[] = ['Wendeline Corrbrook', 'Ilse Corrbrook', 'Corrbrook', 'Gesine Fallerstedt', 'Fallerstedt', 'Ximena Valdorrega', 'Valdorrega']
        .map((surface) => ({ surface, category: 'person' }));
    const ner = nerDouble({ names });
    const id = (name: string) => identify(TEST_KEYS, 'PERSON', canonicalName(name, 'PERSON')).id;
    const veto = (a: string, b: string): Vetoes => ({ pairs: [id(a) < id(b) ? [id(a), id(b)] : [id(b), id(a)]], past: false });
    const cases: ReadonlyArray<{ readonly name: string; readonly first: string; readonly second: string; readonly vetoes?: Vetoes; readonly expected: readonly string[] }> = [
        { name: 'the full name before its surname', first: 'Report by Wendeline Corrbrook.', second: 'Corrbrook signed it.', expected: ['Report by <PERSON 0>.', '<PERSON 0> signed it.'] },
        { name: 'the surname before its full name', first: 'Fallerstedt called.', second: 'Gesine Fallerstedt called back; Fallerstedt left.',
            expected: ['<PERSON 0> called.', '<PERSON 1> called back; <PERSON 0> left.'] },
        { name: 'two full names of one surname', first: 'Wendeline Corrbrook met Ilse Corrbrook.', second: 'Corrbrook signed.',
            expected: ['<PERSON 0> met <PERSON 1>.', '<PERSON 2> signed.'] },
        { name: 'a veto between the full name and its surname', first: 'Informe de Ximena Valdorrega.', second: 'Valdorrega firmó.', vetoes: veto('Ximena Valdorrega', 'Valdorrega'),
            expected: ['Informe de <PERSON 0>.', '<PERSON 1> firmó.'] },
    ];
    for (const c of cases) {
        assert.deepEqual(await caseOf(`${c.first}\n${c.second}`, [c.first, c.second], ner, c.vetoes), c.expected, `the control, on a short page: ${c.name}`);
        for (const page of apartOn(c.first, c.second)) assert.deepEqual(await caseOf(page, [c.first, c.second], ner, c.vetoes), c.expected, c.name);
    }
});

// @lesson -- red with the spans a piece kept taken as copied values only where their type has a copy's category (the masker's own cut): a
// card a piece kept, then the next piece's reading that starts in its last digits dropped whole, with the name it holds past them.
test('@lesson a copied card stays one span on a page past the model\'s tokens as on a short one, and a name the model reads from its last digits on is still masked past them, wherever the card falls', async () => {
    const card = '4929 1357 0246 8137';
    const stretch = `Paid with ${card} Larchmere Yard took the order.`;
    const ner = nerDouble({ names: [{ surface: '8137 Larchmere Yard', category: 'organization' }] });
    const run = async (page: string) => {
        const from = page.indexOf(stretch);
        const at = page.indexOf(card);
        const copies: CopiedValue[] = [{ start: at, end: at + card.length, type: 'CARD' }];
        const { result, masked } = await maskInStretches(page, [{ start: from, end: from + stretch.length }], deps(ner), signal, copies);
        return { stretch: masked[0], clear: result.masked.includes('Larchmere') };
    };
    const short = await run(stretch);
    assert.ok(short.stretch !== null && /^Paid with \[CARD[^\]]*\] \[ORGANIZATION_[0-9a-f]+\] took/.test(short.stretch!) && !short.clear, `the control: ${JSON.stringify(short)}`);
    // The card at every third unit of the band before the tokens pass the bound, where a cut and its overlap fall.
    const lines = fillerLines(260);
    for (let pad = 0; pad < 420; pad += 3) {
        const page = [...lines, `${FILLER(pad)} ${stretch}`, ...lines.slice(0, 8)].join('\n');
        assert.ok(page.length <= MAX_CONTENT_UNITS && contentTokens(page) > MAX_MODEL_TOKENS, 'the control: within the units, past the tokens');
        assert.deepEqual(await run(page), short, `the card ${pad} units into its line`);
    }
});

// @lesson -- red with a page cut by the masker at a line's end that leaves the next piece no progress past its overlap (the masker's own
// cut): a name written across a line's end, before a line longer than any window, read in two halves and left in clear.
test('@lesson a name written across a line\'s end is read whole once on a page past the model\'s tokens as on a short one, across every line\'s end the rules read, in four languages and in other scripts', async () => {
    const names = ['Wendeline Corrbrook', 'Ximena Valdorrega', 'Aurélien Bastignac', 'Gesine Fallerstedt', 'سلمى القرطاني', '早瀬 未央'];
    for (const [label, end] of ENDS) {
        for (const name of names) {
            const written = name.replace(' ', end);
            const ner = nerDouble({ names: [{ surface: written, category: 'person' }] });
            const stretch = `Contact ${written} will attend.`;
            const short = await caseOf(stretch, [stretch], ner);
            assert.equal(short[0], 'Contact <PERSON 0> will attend.', `the control: on a short page the name read whole, across ${label}`);
            for (const page of placesOf(stretch)) assert.deepEqual(await caseOf(page, [stretch], ner), short, `${name} across ${label}`);
        }
    }
});

// @lesson -- red with a text the model is sent past the tokens of one (pipeline/mask.ts: the sums a free label asks, a switched-off
// container read again; ner/tokens.ts, MAX_MODEL_TOKENS): on a page past the tokens, a text the model reads cut at its own bound.
test('@lesson every text a page sends the model holds the tokens of one: on a page past them, a free label\'s sum and a switched-off organization read again past them are not sent; within them, both are', async () => {
    const dense = String.fromCodePoint(0xfb2d);
    const sent = async (page: string, names: DoubleName[], off: readonly MaskingCategory[] = []) => {
        const ner = nerDouble({ names, overlapping: true });
        await maskDetailed(page, productMaskDeps({ keys: TEST_KEYS, ner, random, rootGeneration: 0, knownTypes: new Map(), vetoes: { pairs: [], past: false },
            profile: off.length === 0 ? UNSET_PROFILE : { version: 1, off: [...off] } }), signal);
        return ner.calls.flatMap((c) => c.texts);
    };
    // A table's free label and its number, asked of the model alone: a label of 2,800 dense units, and a short one.
    for (const [units, past] of [[2_800, true], [400, false]] as const) {
        const page = `${dense.repeat(units)}\tNote\n12345\tx\n67890\ty\n`;
        const texts = await sent(page, []);
        assert.equal(contentTokens(page) > MAX_MODEL_TOKENS, past, `${units}: the control`);
        assert.ok(texts.every((t) => modelTokens(t) <= MAX_MODEL_TOKENS), `${units}: no text past the tokens of one`);
        assert.equal(texts.some((t) => t.startsWith(dense.repeat(units)) && t.includes('12345') && !t.includes('Note')), !past, `${units}: the label's sum ${past ? 'not asked' : 'asked'}`);
    }
    // An organization the names read alone widen over a run of sixteen dense words, organizations switched off: read again, alone.
    for (const [first, past] of [[170, true], [10, false]] as const) {
        const words = Array.from({ length: 16 }, (_, i) => dense.repeat(first + i));
        const run = (from: number, to: number) => words.slice(from, to).join(' ');
        const page = `Notes.\n${run(0, 16)}\nEnd of notes.`;
        const names = [[0, 2], [0, 8], [4, 12], [8, 16]].map(([from, to]) => ({ surface: run(from!, to!), category: 'organization' as const }));
        const texts = await sent(page, names, ['organization']);
        assert.equal(contentTokens(page) > MAX_MODEL_TOKENS, past, `${first}: the control`);
        assert.ok(texts.every((t) => modelTokens(t) <= MAX_MODEL_TOKENS), `${first}: no text past the tokens of one`);
        assert.equal(texts.some((t) => t === run(0, 16)), !past, `${first}: the container ${past ? 'not read again' : 'read again'}`);
    }
});
