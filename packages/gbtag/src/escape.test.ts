// The reversible escape and the decoding, and their proofs: the 17 texts masked and decoded byte
// for byte, the minted tags resolved; seven regular expressions that read a masked text for tags -- four of other shapes written out
// below, the core's ENTITY_ANCHOR and PENDING read as text from services/core/src/ingest/contract.ts (never imported: gate 2), and
// the strict grammar --, none finding a literal a user wrote, each with its positive control on the clear texts; decode(escape(x)) = x
// on 20,000 strings dense in tag pieces; decode(mask(escape(x))) = x with spans over an escape, on a masking written here; the seven forms
// a model normalises, escaped on the normalised view, against a recognition on the raw text, and what the view costs in
// brackets escaped; and the brackets a model copies as `[`, each with its own escape: three literals stay three, each decodes back, and
// the properties hold on strings dense in all six brackets.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cardTag, parseTags, tier12Tag, tier3Tag, type ParsedTag } from './grammar.ts';
import { BRACKET_ESCAPE_PAIRS, ESCAPE, decodeMasked, escapeAt, escapeLiterals, unescapeLiterals } from './escape.ts';

const NS = '051bdf696870ec9e';
const PERSON_TAG = '[PERSON_c3178abc5bb4c827]';
/** The suite's invented person, address and citation. */
const PERSON = 'Mirelle Fenwold';
const ADDRESS = '27 Thistlewick Lane';
const CITATION = '[Quarrendel 2020]';
const ZWSP = String.fromCodePoint(0x200b);
const ACUTE = String.fromCodePoint(0x301);
const FULLWIDTH_OPEN = String.fromCodePoint(0xff3b);
const FULLWIDTH_CLOSE = String.fromCodePoint(0xff3d);

/** A parsed tag written back, so that a resolver can key its values by the tag as the masked text holds it. */
function written(tag: ParsedTag): string {
    switch (tag.kind) {
        case 'tier12': return tier12Tag(tag.type, tag.id);
        case 'tier3': return tier3Tag(tag.type, tag.namespace, tag.counter);
        case 'card': return cardTag(tag.last4);
        case 'pending': return `[PERSON_PENDING_${tag.counter}]`;
    }
}
const resolverOf = (values: ReadonlyMap<string, string>) => (tag: ParsedTag) => values.get(written(tag));

/** Where the escaped text may be cut: between its units, an escape of two one unit, a surrogate pair one, the rest one. */
function cuts(escaped: string): number[] {
    const at: number[] = [];
    for (let i = 0; i < escaped.length;) {
        at.push(i);
        const code = escaped.charCodeAt(i);
        i += escapeAt(escaped, i)?.length === 2 || (code >= 0xd800 && code <= 0xdbff) ? 2 : 1;
    }
    at.push(escaped.length);
    return at;
}

/**
 * The masking of this suite: each span of the escaped text, in order and apart, replaced by a tag of its own, the
 * tag's value the span's text with its escapes undone. Spans begin and end between units of the escaped text.
 */
function mask(escaped: string, spans: readonly (readonly [number, number])[], kind: 'ADDRESS' | 'PERSON' = 'ADDRESS') {
    let masked = '';
    let from = 0;
    const values = new Map<string, string>();
    spans.forEach(([start, end], i) => {
        const tag = kind === 'ADDRESS' ? tier3Tag('ADDRESS', NS, i + 1) : tier12Tag('PERSON', (i + 1).toString(16).padStart(16, '0'));
        masked += escaped.slice(from, start) + tag;
        values.set(tag, unescapeLiterals(escaped.slice(start, end)));
        from = end;
    });
    return { masked: masked + escaped.slice(from), values };
}

/** The spans of the values this suite's masking is told of, in the escaped text. */
function spansOf(escaped: string, ...values: string[]): Array<[number, number]> {
    const spans: Array<[number, number]> = [];
    for (const value of values) {
        for (let i = escaped.indexOf(value); i >= 0; i = escaped.indexOf(value, i + value.length)) spans.push([i, i + value.length]);
    }
    return spans.sort((a, b) => a[0] - b[0]);
}

const TAG_LITERALS = [
    `The template says [ADDRESS_1]; send to ${ADDRESS}.`,
    'The template says [AMOUNT_1]; the invoice was $1,250.75.',
    'The schema uses [EMAIL_deadbeefdeadbeef].',
    'The schema uses [AMOUNT_abcdef_1].',
    '[PERSON_PENDING_0]',
    `The template says [ADDRESS_1:comment]; send to ${ADDRESS}.`,
];
const ADVERSARIAL = [
    'A literal of our own grammar: [PERSON_c3178abc5bb4c827] and [AMOUNT_051bdf696870ec9e_1].',
    `The escape character itself: ${ESCAPE} and ${ESCAPE}${ESCAPE} and ${ESCAPE}A_1].`,
    `Before a tag shape: ${ESCAPE}[PERSON_0123456789abcdef]`,
    'Doubled brackets: [[PERSON_0123456789abcdef]] and [[]]',
    'Unterminated: [PERSON_0123456789abcdef and [ORGANIZATION_',
    `Lowercase and fullwidth: [person_0123456789abcdef] ${FULLWIDTH_OPEN}PERSON_0123456789abcdef${FULLWIDTH_CLOSE}`,
    `A long type: [${'A'.repeat(200)}_x]`,
    'Adjacent: [A_1][B_2][CARD_*1234]',
    `Not tag shaped: [1] ${CITATION} [sic] [Click here](https://example.com) [A] [AB]`,
    '',
    ESCAPE.repeat(3),
];
const TEXTS = [...TAG_LITERALS, ...ADVERSARIAL];

/** The core's contract as text, its two expressions read from it: with four of other shapes and the grammar, the seven readers of tags. */
const CONTRACT = readFileSync(join(import.meta.dirname, '..', '..', '..', 'services', 'core', 'src', 'ingest', 'contract.ts'), 'utf8');
function declared(name: string): RegExp {
    const m = new RegExp(`const ${name} = /(.+)/([a-z]*);`, 'u').exec(CONTRACT);
    assert.ok(m !== null, `${name} is declared in the core's contract`);
    return new RegExp(m[1].replace(/^\^/u, '').replace(/\$$/u, ''), 'g');
}
const SEVEN: ReadonlyArray<readonly [string, RegExp]> = [
    ['a hydrator of tags', /\[([A-Z]+(?:_[A-Z]+)*_(?:\*\d+|[a-f0-9]{8}_\d+|[0-9a-f]+))(?::[^\]]*)?\]/g],
    ['any anchor', /\[[A-Z]+_[A-Za-z0-9*]+\]/g],
    ['a pending person', /\[PERSON_PENDING_[0-9]+\]/g],
    ['a tier 3 tag', /\[(AMOUNT|ADDRESS)_(?:[a-f0-9]{8}_)?\d+\]/g],
    ['core ENTITY_ANCHOR', declared('ENTITY_ANCHOR')],
    ['core PENDING', declared('PENDING_PERSON_TAG')],
    ['the strict grammar', /(?:)/g],
];
/** What each of the seven finds in a text: the grammar through parseTags, the others as written. */
function found(name: string, re: RegExp, text: string): string[] {
    if (name === 'the strict grammar') return parseTags(text).map((t) => text.slice(t.start, t.end));
    return [...text.matchAll(new RegExp(re.source, 'g'))].map((m) => m[0]);
}

test('the core\'s two expressions are read as text from its contract, and are what it declares', () => {
    assert.equal(declared('ENTITY_ANCHOR').source, '\\[[A-Z]+_[a-zA-Z0-9*]+\\]');
    assert.equal(declared('PENDING_PERSON_TAG').source, '\\[PERSON_PENDING_[1-9][0-9]*\\]');
});

for (const clear of TEXTS) {
    test(`the text ${JSON.stringify(clear.slice(0, 60))} is masked and decoded byte for byte`, () => {
        const escaped = escapeLiterals(clear);
        const { masked, values } = mask(escaped, spansOf(escaped, ADDRESS, '$1,250.75'));
        assert.equal(decodeMasked(masked, resolverOf(values)), clear);
        assert.equal(decodeMasked(escaped, () => 'LEAKED'), clear);
        for (const [name, re] of SEVEN) {
            const literals = found(name, re, masked).filter((hit) => !values.has(hit));
            assert.deepEqual(literals, [], `${name} found a literal in ${JSON.stringify(masked)}`);
        }
    });
}

test('the 17 texts: the minted tags resolve, and every one of the seven finds a tag form in the clear texts', () => {
    assert.equal(TEXTS.length, 17);
    const control = mask(escapeLiterals(`Send it to ${ADDRESS}.`), [[11, 11 + ADDRESS.length]]);
    assert.equal(control.masked, `Send it to [ADDRESS_${NS}_1].`);
    assert.equal(decodeMasked(control.masked, resolverOf(control.values)), `Send it to ${ADDRESS}.`);
    const clearWithPending = [...TEXTS, 'The draft names [PERSON_PENDING_1].'];
    for (const [name, re] of SEVEN) {
        assert.ok(clearWithPending.some((text) => found(name, re, text).length > 0), `${name} finds a tag form somewhere`);
        assert.equal(found(name, re, escapeLiterals(clearWithPending.join('\n'))).length, 0, `${name} after the escape`);
    }
});

test('a text without a tag form is not changed: citations, links, a bracket alone, our own escape aside', () => {
    for (const plain of [`Plain text, [1], ${CITATION}.`, '[Click here](https://example.com)', '[sic] [A] [AB] [_x] [1_2]', 'a [ b', ']']) {
        assert.equal(escapeLiterals(plain), plain, plain);
        assert.equal(decodeMasked(plain, () => 'LEAKED'), plain, plain);
    }
});

/**
 * Strings dense in tag pieces: a tag's letters and marks, the characters the normalised view reads, and whole tag forms --
 * this grammar's and the other shapes' -- since characters alone almost never make a tag one of the seven finds.
 */
function denseStrings(count: number, seed: number): string[] {
    const alphabet = ['[', ']', ESCAPE, 'A', 'P', 'E', 'R', 'S', 'O', 'N', 'D', '_', 'a', 'f', '0', '1', '9', ':', '*', ' ',
        FULLWIDTH_OPEN, 'p', 'e', ZWSP, ACUTE, String.fromCodePoint(0xff30),
        PERSON_TAG, `[AMOUNT_${NS}_1]`, '[ADDRESS_1:comment]', '[AMOUNT_1]', '[PERSON_PENDING_0]', '[PERSON_PENDING_7]', '[CARD_*1234]',
        '[EMAIL_deadbeefdeadbeef]', '[AMOUNT_abcdef_1]', 'PERSON_', '0123456789abcdef'];
    let state = seed;
    const random = () => {
        state = (state * 1103515245 + 12345) & 0x7fffffff;
        return state / 0x80000000;
    };
    const out: string[] = [];
    for (let k = 0; k < count; k += 1) {
        let s = '';
        const length = Math.floor(random() * 41);
        for (let j = 0; j < length; j += 1) s += alphabet[Math.floor(random() * alphabet.length)];
        out.push(s);
    }
    return out;
}

test('decode(escape(x)) = x byte for byte on 20,000 strings, and none of the seven finds anything in escape(x)', () => {
    let failures = 0;
    let hits = 0;
    let withTagForms = 0;
    for (const s of denseStrings(20_000, 20261023)) {
        const escaped = escapeLiterals(s);
        if (decodeMasked(escaped, () => 'LEAKED') !== s || unescapeLiterals(escaped) !== s) failures += 1;
        for (const [name, re] of SEVEN) hits += found(name, re, escaped).length;
        if (SEVEN.some(([name, re]) => found(name, re, s).length > 0)) withTagForms += 1;
    }
    assert.deepEqual({ failures, hits }, { failures: 0, hits: 0 });
    assert.ok(withTagForms > 10_000, `the strings held tag forms before the escape: ${withTagForms}`);
});

test('decode(mask(escape(x))) = x with a span over an escape: the company "[OSTREL_1] Holdings"', () => {
    const clear = 'We signed with [OSTREL_1] Holdings yesterday.';
    const escaped = escapeLiterals(clear);
    assert.equal(escaped, `We signed with ${ESCAPE}OSTREL_1] Holdings yesterday.`);
    const start = escaped.indexOf(ESCAPE);
    const { masked, values } = mask(escaped, [[start, escaped.indexOf(' yesterday')]], 'PERSON');
    assert.equal(masked, 'We signed with [PERSON_0000000000000001] yesterday.');
    assert.deepEqual([...values.values()], ['[OSTREL_1] Holdings']);
    assert.equal(decodeMasked(masked, resolverOf(values)), clear);
    // A value kept with its escape shows the escape character instead.
    assert.notEqual(decodeMasked(masked, () => escaped.slice(start, escaped.indexOf(' yesterday'))), clear);
});

test('decode(mask(escape(x))) = x on 5,000 strings, with random spans between the units of the escaped text', () => {
    let state = 7;
    const random = () => {
        state = (state * 1103515245 + 12345) & 0x7fffffff;
        return state / 0x80000000;
    };
    let failures = 0;
    let overEscapes = 0;
    for (const s of denseStrings(5_000, 20261027)) {
        const escaped = escapeLiterals(s);
        const at = cuts(escaped);
        const spans: Array<[number, number]> = [];
        for (let i = 0; i + 1 < at.length;) {
            const start = i + Math.floor(random() * 4);
            const end = start + 1 + Math.floor(random() * 5);
            if (end >= at.length) break;
            spans.push([at[start], at[end]]);
            i = end + 1;
        }
        const { masked, values } = mask(escaped, spans, random() < 0.5 ? 'PERSON' : 'ADDRESS');
        if (decodeMasked(masked, resolverOf(values)) !== s) failures += 1;
        if (spans.some(([a, b]) => escaped.slice(a, b).includes(ESCAPE))) overEscapes += 1;
    }
    assert.equal(failures, 0);
    assert.ok(overEscapes > 1_000, `spans covered an escape: ${overEscapes}`);
});

test('unescapeLiterals undoes the escape and nothing else: a tag stays a tag', () => {
    for (const s of TEXTS) assert.equal(unescapeLiterals(escapeLiterals(s)), s);
    assert.equal(unescapeLiterals(`${PERSON_TAG} ${ESCAPE}${ESCAPE} ${ESCAPE}X_`), `${PERSON_TAG} ${ESCAPE} [X_`);
});

/** A recognition of a tag form on the raw text, no form normalised: the comparison. */
function rawEscape(clear: string): string {
    let out = '';
    for (let i = 0; i < clear.length; i += 1) {
        if (clear[i] === ESCAPE) out += ESCAPE + ESCAPE;
        else if (clear[i] === '[' && /^[A-Z][A-Z0-9]*_/u.test(clear.slice(i + 1))) out += ESCAPE;
        else out += clear[i];
    }
    return out;
}

/** A model that copies what it reads and normalises it: NFKC, the invisible characters and marks gone, a tag's type upper-cased. */
function normalisingModel(text: string): string {
    return text.normalize('NFKC').replace(/[\p{Default_Ignorable_Code_Point}\p{M}]/gu, '')
        .replace(/([[⟦])([a-z][a-z0-9]*)_/gu, (_, bracket: string, type: string) => `${bracket}${type.toUpperCase()}_`);
}

const SEVEN_FORMS: ReadonlyArray<readonly [string, string]> = [
    ['the ASCII literal', PERSON_TAG],
    ['full-width brackets', `${FULLWIDTH_OPEN}PERSON_c3178abc5bb4c827${FULLWIDTH_CLOSE}`],
    ['a lowercase type', '[person_c3178abc5bb4c827]'],
    ['a zero-width space after the bracket', `[${ZWSP}PERSON_c3178abc5bb4c827]`],
    ['a combining mark after the bracket', `[${ACUTE}PERSON_c3178abc5bb4c827]`],
    ['an upper-case id', '[PERSON_C3178ABC5BB4C827]'],
    ['tortoise-shell brackets', `${String.fromCodePoint(0x3014)}PERSON_c3178abc5bb4c827${String.fromCodePoint(0x3015)}`],
];

/** One of the seven forms through a masking and a model: is it escaped, and does the reader see the person's name in its place? */
function throughAModel(literal: string, escape: (s: string) => string, model: (masked: string) => string) {
    const clear = `${PERSON} wrote the note "${literal}" herself.`;
    const escaped = escape(clear);
    const { masked } = { masked: escaped.split(PERSON).join(PERSON_TAG) };
    const shown = decodeMasked(model(masked), (t) => (written(t) === PERSON_TAG ? PERSON : undefined));
    return { escaped: !escaped.includes(literal), becameTheValue: shown.includes(`note "${PERSON}"`) };
}

test('the forms a model normalises, the verification\'s seven: escaped on the normalised view and the brackets\' codes, all seven, against two', () => {
    assert.equal(SEVEN_FORMS.length, 7);
    const escapedHere = SEVEN_FORMS.filter(([, literal]) => throughAModel(literal, escapeLiterals, (m) => m).escaped).map(([label]) => label);
    const escapedRaw = SEVEN_FORMS.filter(([, literal]) => throughAModel(literal, rawEscape, (m) => m).escaped).map(([label]) => label);
    assert.deepEqual(escapedRaw, ['the ASCII literal', 'an upper-case id']);
    assert.deepEqual(escapedHere, SEVEN_FORMS.map(([label]) => label));
});

test('a model that normalises what it copies turns no literal of seven into the value, against four on the raw view', () => {
    // @lesson -- the full-width bracket, which the escape's alphabet did not hold, stayed in the masked text, and a model
    // copying it as `[` wrote a strict tag of the write: the reader saw the person's name where the user wrote the literal.
    const value = (escape: (s: string) => string) => SEVEN_FORMS
        .filter(([, literal]) => throughAModel(literal, escape, normalisingModel).becameTheValue).map(([label]) => label);
    assert.deepEqual(value(rawEscape), ['full-width brackets', 'a lowercase type', 'a zero-width space after the bracket',
        'a combining mark after the bracket']);
    assert.deepEqual(value(escapeLiterals), []);
});

const BRACKET_ESCAPES = new Map(BRACKET_ESCAPE_PAIRS);
const BRACKETS = [...BRACKET_ESCAPES.keys()];

test('each bracket a model copies as one has its own escape: three literals stay three, and each decodes back as written', () => {
    // @lesson -- one escape for `[`, the full-width and the tortoise-shell brackets would make three literals one masked
    // text, and the decoding could give back only one of them.
    assert.deepEqual(BRACKETS.map((b) => b.codePointAt(0)!.toString(16)), ['5b', 'ff3b', '3014', 'fe47', 'fe5d', 'fe39']);
    assert.deepEqual([...BRACKET_ESCAPES.values()], [ESCAPE, `${ESCAPE}!`, `${ESCAPE}^`, `${ESCAPE}~`, `${ESCAPE}=`, `${ESCAPE}?`]);
    const literals = BRACKETS.map((b) => `${b}PERSON_1]`);
    const escaped = literals.map(escapeLiterals);
    assert.equal(new Set(escaped).size, literals.length);
    for (const [i, e] of escaped.entries()) {
        assert.equal(e, `${[...BRACKET_ESCAPES.values()][i]}PERSON_1]`);
        assert.ok(!e.includes(BRACKETS[i]), 'the bracket is gone from the masked text');
        assert.equal(decodeMasked(e, () => 'LEAKED'), literals[i]);
        assert.equal(unescapeLiterals(e), literals[i]);
    }
    // No form after the bracket, no escape; and the user's own escape before a code stays the user's.
    for (const plain of BRACKETS.map((b) => `${b}1] ${b}note ${b}`)) assert.equal(escapeLiterals(plain), plain);
    assert.equal(escapeLiterals(`${ESCAPE}!PERSON_1]`), `${ESCAPE}${ESCAPE}!PERSON_1]`);
    assert.equal(decodeMasked(`${ESCAPE}${ESCAPE}!PERSON_1]`, () => 'LEAKED'), `${ESCAPE}!PERSON_1]`);
});

/** Strings dense in the six brackets, the escape, its codes and tag pieces: the codes' properties. */
function bracketStrings(count: number, seed: number): string[] {
    const alphabet = [...BRACKETS, ESCAPE, '!', '^', '~', '=', '?', '1', 'P', 'E', 'R', 'S', 'O', 'N', '_', 'a', ' ', ']',
        String.fromCodePoint(0xff3d), String.fromCodePoint(0x3015), ZWSP, ACUTE, 'PERSON_', PERSON_TAG, `[AMOUNT_${NS}_1]`];
    let state = seed;
    const random = () => {
        state = (state * 1103515245 + 12345) & 0x7fffffff;
        return state / 0x80000000;
    };
    const out: string[] = [];
    for (let k = 0; k < count; k += 1) {
        let s = '';
        const length = Math.floor(random() * 33);
        for (let j = 0; j < length; j += 1) s += alphabet[Math.floor(random() * alphabet.length)];
        out.push(s);
    }
    return out;
}

test('decode(escape(x)) = x on 20,000 strings dense in the six brackets and the codes, and no strict tag is left in escape(x)', () => {
    let failures = 0;
    let coded = 0;
    let tagsLeft = 0;
    for (const s of bracketStrings(20_000, 20261027)) {
        const escaped = escapeLiterals(s);
        if (decodeMasked(escaped, () => 'LEAKED') !== s || unescapeLiterals(escaped) !== s) failures += 1;
        if (BRACKETS.slice(1).some((b) => escaped.includes(BRACKET_ESCAPES.get(b)!))) coded += 1;
        tagsLeft += parseTags(escaped).filter((t) => !s.includes(escaped.slice(t.start, t.end))).length;
    }
    assert.deepEqual({ failures, tagsLeft }, { failures: 0, tagsLeft: 0 });
    assert.ok(coded > 3_000, `strings with a coded escape: ${coded}`);
});

test('decode(mask(escape(x))) = x on 5,000 strings dense in the six brackets, with random spans between the escaped text\'s units', () => {
    let state = 11;
    const random = () => {
        state = (state * 1103515245 + 12345) & 0x7fffffff;
        return state / 0x80000000;
    };
    let failures = 0;
    let overCodes = 0;
    for (const s of bracketStrings(5_000, 7)) {
        const escaped = escapeLiterals(s);
        const at = cuts(escaped);
        const spans: Array<[number, number]> = [];
        for (let i = 0; i + 1 < at.length;) {
            const start = i + Math.floor(random() * 4);
            const end = start + 1 + Math.floor(random() * 5);
            if (end >= at.length) break;
            spans.push([at[start], at[end]]);
            i = end + 1;
        }
        const { masked, values } = mask(escaped, spans, random() < 0.5 ? 'PERSON' : 'ADDRESS');
        if (decodeMasked(masked, resolverOf(values)) !== s) failures += 1;
        if (spans.some(([a, b]) => BRACKETS.slice(1).some((x) => escaped.slice(a, b).includes(BRACKET_ESCAPES.get(x)!)))) overCodes += 1;
    }
    assert.equal(failures, 0);
    assert.ok(overCodes > 300, `spans covered a coded escape: ${overCodes}`);
});

test('declared limit: a model that writes the strict tag itself, dropping the escape, still turns every literal into the value', () => {
    const repairing = (masked: string) => masked.replace(/"[^"]*"/u, `"${PERSON_TAG}"`);
    for (const escape of [rawEscape, escapeLiterals]) {
        assert.equal(SEVEN_FORMS.filter(([, literal]) => throughAModel(literal, escape, repairing).becameTheValue).length, 7);
    }
});

test('what the normalised view costs: more brackets escaped, a word in lowercase or a mark after them, all decoded back', () => {
    const texts = ['see [the_docs](https://example.com)', 'x = row[col_name]', '[draft_v2] notes', '[1_2] [_x] [a b_]',
        `[${ZWSP}x_1]`, 'array[index_0][j_1]'];
    const raw = texts.map(rawEscape);
    const here = texts.map(escapeLiterals);
    assert.deepEqual(raw, texts);
    assert.deepEqual(here, [`see ${ESCAPE}the_docs](https://example.com)`, `x = row${ESCAPE}col_name]`, `${ESCAPE}draft_v2] notes`,
        '[1_2] [_x] [a b_]', `${ESCAPE}${ZWSP}x_1]`, `array${ESCAPE}index_0]${ESCAPE}j_1]`]);
    for (const [i, text] of texts.entries()) assert.equal(decodeMasked(here[i], () => 'LEAKED'), text);
    const count = (s: string, c: string) => [...s].filter((x) => x === c).length;
    const strings = denseStrings(20_000, 20261023);
    const sum = (f: (s: string) => number) => strings.reduce((n, s) => n + f(s), 0);
    /** The escapes of an escaped text that stand for one of the given brackets. */
    const escapesOf = (escaped: string, brackets: readonly string[]) => {
        let n = 0;
        for (let i = 0; i < escaped.length;) {
            const e = escapeAt(escaped, i);
            if (e !== null && brackets.includes(e.clear)) n += 1;
            i += e?.length ?? 1;
        }
        return n;
    };
    const escaped = (escape: (s: string) => string, brackets: readonly string[]) => sum((s) => escapesOf(escape(s), brackets));
    assert.deepEqual({
        brackets: sum((s) => count(s, '[')), raw: escaped(rawEscape, ['[']), here: escaped(escapeLiterals, ['[']),
        fullWidth: escaped(escapeLiterals, [FULLWIDTH_OPEN]),
    }, { brackets: 106_221, raw: 94_089, here: 94_330, fullWidth: 832 });
});
