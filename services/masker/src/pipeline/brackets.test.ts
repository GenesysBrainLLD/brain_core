// The brackets' codes through mask() (the format's escape, docs/architecture/formats/tags.md): the pipeline's escape
// borders and its write-back read every escape of two units as one character, so a span never cuts a bracket's code,
// a value holds its bracket whole, and the masked text decodes to the clear text; the escape is written back as its
// bracket right before a tag alone. On the NER's double through the windows, as the composition's own suite runs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BRACKET_ESCAPE_PAIRS, ESCAPE, decodeMasked, escapeLiterals, parseTags, type ParsedTag } from '../../../../packages/gbtag/src/index.ts';
import { mask, type MaskDeps, type MaskResult } from './mask.ts';
import { escapePositions } from './spans.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort } from '../ner/port.ts';
import { nameOf, nerDouble, type NerDoubleOptions } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import type { NameType } from '../entities.ts';

const BRACKETS = BRACKET_ESCAPE_PAIRS.map(([bracket]) => bracket);
const FULLWIDTH = String.fromCodePoint(0xff3b);
const names = (...surfaces: readonly string[]) => surfaces.map((surface) => nameOf(surface, 'ORGANIZATION'));
const signal = () => new AbortController().signal;

function deps(options: NerDoubleOptions): MaskDeps {
    const findNames = (port: NerPort, text: string, s: AbortSignal) => detectWindowed(port, text, WINDOW_PLAN, s);
    return { keys: TEST_KEYS, ner: nerDouble(options), findNames, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7) };
}

function decodeWith(result: MaskResult): string {
    return decodeMasked(result.masked, (tag: ParsedTag) => {
        if (tag.kind === 'tier12') return result.dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined;
        if (tag.kind === 'tier3' && tag.namespace === result.namespace) {
            return result.dictionary.tier3.find((v) => v.type === tag.type && v.counter === tag.counter)?.value ?? undefined;
        }
        return undefined;
    });
}
const tagsOf = (masked: string) => parseTags(masked).map((t) => masked.slice(t.start, t.end));
/** A bracket's code, and one right before a tag. */
const CODE = new RegExp(`${ESCAPE}[!^~=?]`, 'u');
const CODE_BEFORE_TAG = new RegExp(`${ESCAPE}[!^~=?]\\[`, 'u');

test('the escape\'s borders: a bracket\'s code is one character, its second unit never a span\'s border, and a bracket\'s escape', () => {
    const escaped = escapeLiterals(`${FULLWIDTH}Acme_Corp] and [Bob_Stone] and ${ESCAPE}`);
    assert.equal(escaped, `${ESCAPE}!Acme_Corp] and ${ESCAPE}Bob_Stone] and ${ESCAPE}${ESCAPE}`);
    const { interior, brackets } = escapePositions(escaped);
    assert.deepEqual([...interior], [1, escaped.length - 1]);
    assert.deepEqual([...brackets], [[2, { at: 0, bracket: FULLWIDTH }], [escaped.indexOf('Bob'), { at: escaped.indexOf('Bob') - 1, bracket: '[' }]]);
});

test('a bracket a model copies as `[`, before a name the model gives: its code is written back as the bracket', async () => {
    // @lesson -- the escape of a bracket a model copies as `[` is ⟦ and its code, two units, and the write-back reads it
    // whole: no part of it is left right before the tag.
    for (const bracket of BRACKETS) {
        const clear = `Invoice from ${bracket}Acme_Corp] attached; see ${bracket}Acme_Corp].`;
        const result = await mask(clear, deps({ names: names('Acme_Corp') }), signal());
        assert.ok(!result.masked.includes(`${ESCAPE}[`) && !CODE_BEFORE_TAG.test(result.masked), result.masked);
        assert.equal(result.masked.split(`${bracket}[ORGANIZATION_`).length, 3, result.masked);
        assert.equal(decodeWith(result), clear, bracket);
        assert.equal(result.identities[0]!.canonical, 'acme corp');
    }
});

test('a span over a bracket\'s code holds it whole: the value is the clear text, the bracket and all', async () => {
    const clear = `We signed with ${FULLWIDTH}ACME_1] Holdings yesterday.`;
    const result = await mask(clear, deps({ names: names(`${ESCAPE}!ACME_1] Holdings`) }), signal());
    assert.equal(result.masked, `We signed with ${tagsOf(result.masked)[0]} yesterday.`);
    assert.deepEqual(result.dictionary.forms.map((f) => f.form), [`${FULLWIDTH}ACME_1] Holdings`]);
    assert.equal(decodeWith(result), clear);
});

test('on texts dense in the six brackets, the escape and its codes: the decode is the clear', async () => {
    let seed = 20261028;
    const next = (n: number) => { seed = (Math.imul(seed ^ (seed >>> 13), 0x5bd1e995) + 0x6d2b79f5) >>> 0; return seed % n; };
    const pool = ['Acme_Corp', 'Zorabel', 'Quayside Ltd', 'Harrow Mills', 'Velta_Group'];
    const pieces = [...BRACKETS, ']', ESCAPE, `${ESCAPE}${ESCAPE}`, `${ESCAPE}!`, '^', ...BRACKETS.map((b) => `${b}X_`), `${FULLWIDTH}NOTE_1]`, ' ', ' paid ', ', ', '_', 'A_'];
    let coded = 0;
    for (let n = 0; n < 400; n++) {
        const used = pool.filter(() => next(2) === 0);
        let clear = '';
        for (let k = 0; k < 12; k++) clear += next(3) === 0 && used.length > 0 ? used[next(used.length)]! : pieces[next(pieces.length)]!;
        const result = await mask(clear, deps({ names: names(...used) }), signal());
        assert.equal(decodeWith(result), clear, JSON.stringify(clear));
        if (CODE.test(escapeLiterals(clear)) && result.anchors.length > 0) coded++;
    }
    assert.ok(coded > 50, `${coded} texts with a bracket's code beside a tag: the property is not vacuous`);
});

test('@lesson a bracket, a soft hyphen and a bracketed e-mail: the masker\'s escape stays before the tag a span cut its form with, the bracket written back only right before a tag', async () => {
    const clear = 'Mail [\u00adjohn_doe@acme.example] now.';
    const result = await mask(clear, deps({}), signal());
    assert.equal(result.masked, `Mail ${ESCAPE}\u00ad${result.anchors[0]}] now.`);
    assert.equal(decodeWith(result), clear);
    // The control: with nothing between the bracket and the address, the bracket is written back.
    const plain = await mask('Mail [john_doe@acme.example] now.', deps({}), signal());
    assert.equal(plain.masked, `Mail [${plain.anchors[0]}] now.`);
    assert.equal(decodeWith(plain), 'Mail [john_doe@acme.example] now.');
});

test('@lesson every bracket, what may stand between it and a span, and every kind of span that cuts a tag form: the masker\'s escape is left before the span\'s place, [REDACTED] and a card\'s among them', async () => {
    const SHORT = `Q_${'q'.repeat(100)}`;
    const LONG = `Q_${'q'.repeat(1_100)}`;
    const spans: Record<string, string> = { email: 'john_doe@acme.example', name: SHORT, redacted: LONG, card: '4111111111111111_' };
    const left = new Set<string>();
    const escapeBeforeAPlace = new RegExp(`${ESCAPE}[!^~=?]?[^${ESCAPE}[]+\\[`, 'u');
    for (const bracket of BRACKETS) {
        for (const between of ['', 'X', 'AB', 'q', '\u00ad', '\u200b', '\u0301', '\u3392', '1']) {
            for (const [kind, span] of Object.entries(spans)) {
                const result = await mask(`See ${bracket}${between}${span}] now.`, deps({ names: names(SHORT, LONG) }), signal());
                if (escapeBeforeAPlace.test(result.masked.replaceAll(`${ESCAPE}${ESCAPE}`, ''))) left.add(`${kind} ${bracket}`);
            }
        }
    }
    assert.equal(left.size, 4 * 6, JSON.stringify([...left]));
});
