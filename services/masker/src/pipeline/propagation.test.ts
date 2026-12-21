import { test } from 'node:test';
import assert from 'node:assert/strict';
import { components, definedAcronym, foldedKey, foldedPoint, propagateNames } from './propagation.ts';
import type { Candidate, NameCandidate } from './candidate.ts';
import { Prng } from '../testing/corpus/prng.ts';
import { COMMON_WORDS, FUNCTION_WORDS } from '../detectors/words.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { mask } from './mask.ts';

/** The model's spans, as the real model gives them: the first occurrence of each surface alone. */
function firstOnly(text: string, surfaces: ReadonlyArray<[string, 'PERSON' | 'ORGANIZATION' | 'LOCATION']>): Candidate[] {
    return surfaces.map(([surface, type]) => {
        const start = text.indexOf(surface);
        assert.ok(start >= 0, surface);
        return { start, end: start + surface.length, type, source: 'ner', score: 0.9 } as Candidate;
    });
}
const propagated = (text: string, spans: Candidate[]) => propagateNames(text, spans).map((s) => [text.slice(s.start, s.end), s.type]);

test('@lesson a name the model gave once is masked at its other occurrences, its partial mentions too', () => {
    // Red with one span per surface: the other occurrences in clear without the propagation.
    const text = 'Alice Walker met Bob Stone. Later Alice called Bob, and Alice thanked Bob.';
    assert.deepEqual(propagated(text, firstOnly(text, [['Alice Walker', 'PERSON'], ['Bob Stone', 'PERSON']])), [
        ['Alice', 'PERSON'], ['Bob', 'PERSON'], ['Alice', 'PERSON'], ['Bob', 'PERSON']]);
});

test('@lesson a full name repeated is one span with the name\'s type, never its first and last tokens apart', () => {
    const text = 'Morgan Vale signed. Later Morgan Vale called, and Vale paid.';
    assert.deepEqual(propagated(text, firstOnly(text, [['Morgan Vale', 'ORGANIZATION']])), [['Morgan Vale', 'ORGANIZATION']]);
    const person = 'Morgan Vale signed. Later Morgan Vale called, and Vale paid.';
    assert.deepEqual(propagated(person, firstOnly(person, [['Morgan Vale', 'PERSON']])), [['Morgan Vale', 'PERSON'], ['Vale', 'PERSON']]);
});

test('a surface given capitalized goes to capitalized occurrences alone; one given in lower case alone goes nowhere', () => {
    const text = 'Rachel Green said the green door. RACHEL GREEN agreed; Green left.';
    assert.deepEqual(propagated(text, firstOnly(text, [['Rachel Green', 'PERSON']])), [
        ['RACHEL GREEN', 'PERSON'], ['Green', 'PERSON']]);
    // The model reads lower case and marks every occurrence it takes for a name: on the dev split with the real model,
    // the lower-case surfaces it gave, carried, would go to 169 occurrences that are no name ("team", "lease"), for 3 that are.
    const chat = '[10:01] alice: hi Bob\n[10:02] Bob: hi alice, the team is here; Bob and the team, ALICE too';
    assert.deepEqual(propagated(chat, firstOnly(chat, [['alice', 'PERSON'], ['Bob', 'PERSON'], ['team', 'ORGANIZATION']])), [
        ['Bob', 'PERSON'], ['Bob', 'PERSON']]);
    // The permission: a surface the model gave once with a capital goes to the capitalized occurrences, whatever else
    // it gave.
    const both = 'alice: hi\nAlice: ok, alice and Alice';
    const spans = [...firstOnly(both, [['alice', 'PERSON']]), ...firstOnly(both.slice(0, 15), [['Alice', 'PERSON']])];
    assert.deepEqual(propagated(both, spans), [['Alice', 'PERSON']]);
});

// @lesson -- red with a word of a script that writes no capital read as one in lower case (propagation.ts, writtenAsAName): "نور" of
// "نور حسن" and "דנה" of "דנה לוי", given once by the model, stood in clear at their other occurrences, the name whole too.
test('@lesson a name in a script that writes no capital is carried as a capitalized one is: the name whole and its words; a Latin one given in lower case alone, never', () => {
    for (const [text, name, others] of [
        ['وقّعت نور حسن العقد. ثم اتصلت نور حسن، وقالت نور إنها دفعت.', 'نور حسن', ['نور حسن', 'نور']],
        ['דנה לוי חתמה. אחר כך דנה לוי התקשרה, ודנה שילמה. דנה הגיעה.', 'דנה לוי', ['דנה לוי', 'דנה']],
        ['प्रिया शर्मा ने हस्ताक्षर किए। फिर प्रिया ने भुगतान किया।', 'प्रिया शर्मा', ['प्रिया']],
    ] as const) {
        assert.deepEqual(propagated(text, firstOnly(text, [[name, 'PERSON']])).map(([written]) => written), others, name);
    }
    const lower = 'the green door. Later Green came, and green stayed.';
    assert.deepEqual(propagated(lower, firstOnly(lower, [['green door', 'ORGANIZATION']])), [], 'the control: a surface given in lower case alone goes nowhere');
});

// @lesson -- red with a list of first names that are also words the propagation does not carry (propagation.ts, components): "Mark" of
// "Mark Sharrow", the person's own name, in clear wherever the model reads it as no name.
test('@lesson a person\'s name that is also a word goes to its capitalized occurrences as every name does: a name in clear costs more than a word masked', () => {
    const text = 'Will Smith said we will see. Will agreed. May Chen paid in May.';
    assert.deepEqual(propagated(text, firstOnly(text, [['Will Smith', 'PERSON'], ['May Chen', 'PERSON']])), [['Will', 'PERSON'], ['May', 'PERSON']]);
    // The case rule as for every surface: a surface the model gave in lower case alone goes nowhere.
    const chat = '[10:01] will: we will go\n[10:02] Will: ok';
    assert.deepEqual(propagated(chat, firstOnly(chat, [['will', 'PERSON']])), []);
    // The whole name still goes to its occurrences.
    const again = 'May Chen paid. Later May Chen called.';
    assert.deepEqual(propagated(again, firstOnly(again, [['May Chen', 'PERSON']])), [['May Chen', 'PERSON']]);
});

// @lesson -- red with a person's first and last words alone carried (propagation.ts, components): "Joe" of "Captain Joe Furness" in clear on its page.
test('@lesson a word inside a person\'s name goes to its occurrences where that one name holds it; one two persons\' names hold inside is a rank, a role, and goes nowhere', () => {
    const text = 'Captain Joe Furness sailed. Joe has mentored cadets. Captain Joe Furness and Captain Martel Fursdon met; Martel spoke.';
    assert.deepEqual(propagated(text, firstOnly(text, [['Captain Joe Furness', 'PERSON'], ['Captain Martel Fursdon', 'PERSON']])).filter(([s]) => s !== 'Captain Joe Furness'),
        [['Joe', 'PERSON'], ['Martel', 'PERSON']]);
    const shared = 'Council Member Ann Lowe and Council Member Ian Pyke voted. The Member spoke.';
    assert.deepEqual(propagated(shared, firstOnly(shared, [['Council Member Ann Lowe', 'PERSON'], ['Council Member Ian Pyke', 'PERSON']])), []);
});

test('an organization or a place goes to its occurrences under the same case rule, never its first or last word', () => {
    const text = 'Apple announced a phone. I ate an apple. Apple shares rose; General Motors and General Electric fell.';
    assert.deepEqual(propagated(text, firstOnly(text, [['Apple', 'ORGANIZATION'], ['General Motors', 'ORGANIZATION']])), [['Apple', 'ORGANIZATION']]);
});

test('a PERSON\'s components: the title and the suffix out, three letters at least, no common or function word', () => {
    assert.deepEqual(components('Dr. Alice Walker Jr.'), ['Alice', 'Walker']);
    assert.deepEqual(components('Al Smith'), ['Smith']);
    assert.deepEqual(components('Mary De Luca'), ['Mary', 'Luca']);
    assert.deepEqual(components('Alice'), []);
    assert.deepEqual(components('Walker, Alice'), ['Walker', 'Alice']);
    assert.deepEqual(components('Captain Joe Furness'), ['Captain', 'Joe', 'Furness']);
});

test('an occurrence the model marked is not taken twice, and a surface is taken as whole words only', () => {
    const text = 'Ann Lee and Ann Leeds met Ann.';
    // "Ann Lee" is the model's span; "Ann Leeds" holds "Ann" whole and "Lee" as the head of a word, which is no
    // occurrence; the last "Ann" is one.
    assert.deepEqual(propagated(text, firstOnly(text, [['Ann Lee', 'PERSON']])), [['Ann', 'PERSON'], ['Ann', 'PERSON']]);
    const spans = propagateNames(text, firstOnly(text, [['Ann Lee', 'PERSON']]));
    assert.deepEqual(spans.map((s) => s.start), [12, 26]);
});

test('@lesson a surface is found as the model gave it: in a text written in NFD, and for a name whose lower case is longer', () => {
    // Built from the lower-cased NFC key, the pattern found no occurrence of a name in an NFD text, nor any of
    // "İstanbul", whose lower case holds one combining dot more; the model reads both.
    const nfd = 'Zo\u00eb Bront\u00eb signed. Later Bront\u00eb called, and Zo\u00eb Bront\u00eb paid.'.normalize('NFD');
    const name = 'Zo\u00eb Bront\u00eb'.normalize('NFD');
    assert.deepEqual(propagated(nfd, firstOnly(nfd, [[name, 'PERSON']])), [['Bront\u00eb'.normalize('NFD'), 'PERSON'], [name, 'PERSON']]);
    const mixed = `${name} signed. Later Bront\u00eb called.`;
    assert.deepEqual(propagated(mixed, firstOnly(mixed, [[name, 'PERSON']])), [['Bront\u00eb', 'PERSON']], 'the composed form of a decomposed surface');
    const turkish = '\u0130stanbul office, then the \u0130stanbul team.';
    assert.deepEqual(propagated(turkish, firstOnly(turkish, [['\u0130stanbul', 'LOCATION']])), [['\u0130stanbul', 'LOCATION']]);
});

// ---------------------------------------------------------------- the runs, held to the patterns they spare

test('a surface\'s pattern takes two code points for one only where their key is one: every cased code point, against the engine\'s own reading', () => {
    // foldedKey says where a pattern is tried. A spelling the pattern takes and the key parts from another would be an
    // occurrence never tried, in clear (U+1E9E and U+00DF, a single pass of the capital and the small letter). And what the
    // pattern takes for a letter it takes for a letter, or the run a key reads would end elsewhere than the pattern's word.
    const LETTER = /^[\p{L}\p{M}\p{N}]$/u;
    const OPENS = /^[\p{L}\p{N}\u0345]$/u;
    const cased: string[] = [];
    for (let code = 0; code <= 0x10ffff; code++) {
        if (code >= 0xd800 && code <= 0xdfff) continue;
        const point = String.fromCodePoint(code);
        if (point.toLowerCase() !== point || point.toUpperCase() !== point) cased.push(point);
    }
    assert.ok(cased.length > 2_500, `the cased code points: ${cased.length}`);
    const line = cased.join(' ');
    let pairs = 0;
    for (const point of cased) {
        const pattern = new RegExp(point.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
        for (const m of line.matchAll(pattern)) {
            pairs += 1;
            assert.equal(foldedKey(m[0]), foldedKey(point), `U+${point.codePointAt(0)!.toString(16)} and U+${m[0].codePointAt(0)!.toString(16)}`);
            assert.equal(LETTER.test(m[0]), LETTER.test(point), `U+${point.codePointAt(0)!.toString(16)} and U+${m[0].codePointAt(0)!.toString(16)}`);
            assert.equal(OPENS.test(m[0]), OPENS.test(point), `U+${point.codePointAt(0)!.toString(16)} and U+${m[0].codePointAt(0)!.toString(16)}`);
        }
    }
    assert.ok(pairs > cased.length, `the pairs read: ${pairs}`);
    // The control: the pair a pass through the capital parts, where its small letter joins them.
    const once = (s: string) => s.toUpperCase().toLowerCase();
    assert.notEqual(once('\u1e9e'), once('\u00df'));
    assert.equal(foldedKey('\u1e9e'), foldedKey('\u00df'));
    assert.ok(new RegExp('\u1e9e', 'iu').test('\u00df'), 'the engine takes them for one');
});

test('a point goes to what a pattern takes it for, and its key stands where it does, in a run or out of one: every code point, against the engine\'s own reading', () => {
    // foldedPoint says which surfaces are one language, the first read of which spares the rest: a point moved to what the pattern
    // does not take for it would drop a surface's occurrences. And a surface's key is cut into runs where the text is: what no run
    // holds must make a key that opens no run, for a place to be read at all, whichever of its forms stands there.
    const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
    const OPENS = /^[\p{L}\p{N}\u0345]$/u;
    const ANY_OPENS = /[\p{L}\p{N}\u0345]/u;
    const HOLDS = /^[\p{L}\p{M}\p{N}]+$/u;
    const MARK = /^\p{M}$/u;
    let moved = 0;
    for (let code = 0; code <= 0x10ffff; code++) {
        if (code >= 0xd800 && code <= 0xdfff) continue;
        const point = String.fromCodePoint(code);
        const name = `U+${code.toString(16)}`;
        if (foldedPoint(point) !== point) {
            moved += 1;
            assert.ok(new RegExp(`^${escape(point)}$`, 'iu').test(foldedPoint(point)), name);
        }
        const key = foldedKey(point);
        if (/^\s$/.test(point)) assert.ok(/^\s+$/.test(key), name);
        else if (OPENS.test(point)) assert.ok(OPENS.test(String.fromCodePoint(key.codePointAt(0)!)) && HOLDS.test(key), name);
        else if (MARK.test(point)) assert.ok(HOLDS.test(key) && !ANY_OPENS.test(key), name);
        else assert.ok(!ANY_OPENS.test(key) && !MARK.test(String.fromCodePoint(key.codePointAt(0)!)) && !/\s/.test(key), name);
    }
    assert.ok(moved > 1_400, `the points moved: ${moved}`);
    // The controls: what the capitals alone would take for one, a pattern does not; and what a pattern takes for one, the small letters alone would part.
    assert.ok(!new RegExp('\u0131', 'iu').test('i') && foldedKey('\u0131') !== foldedKey('i'));
    assert.ok(!new RegExp('\u00df', 'iu').test('ss') && foldedKey('\u00df') !== foldedKey('ss'));
    assert.ok(new RegExp('\ufb05', 'iu').test('\ufb06') && foldedKey('\ufb05') === foldedKey('\ufb06'));
    // And an iota subscript stands as the mark it decomposes into and the letter a pattern takes that for.
    assert.equal(foldedKey('\u1fb3'), foldedKey('\u0391\u0399'));
    assert.ok(new RegExp('\u0345', 'iu').test('\u03b9'));
});

test('@lesson an occurrence that starts inside another is read as a scan reads it: from where the one before ended, even one a span of the model holds', () => {
    // "Bob Bob" at 0 overlaps the model's "Bob", and a scan goes on from its end: at 4 it reads no "Bob Bob", a start the model's span
    // holds read as a scan reads it. The shorter surface takes the "Bob" at 4 and at 8; the second pass then takes "Bob Bob" at 0 over
    // the two shorter names inside it, and the precedence keeps the longer.
    const text = 'Bob Bob Bob and Bob Bob.';
    const spans: Candidate[] = [{ start: 0, end: 3, type: 'PERSON', source: 'ner', score: 0.9 }, { start: 16, end: 23, type: 'PERSON', source: 'ner', score: 0.9 }];
    assert.deepEqual(propagateNames(text, spans).map((s) => [s.start, s.end]), [[0, 7], [4, 7], [8, 11]]);
    assert.deepEqual(propagateNames(text, spans), firstForm(text, spans));
});

test('@lesson a surface that opens and closes with what is no run may start in another\'s end, past its runs: read as a scan reads it, even one a span of the model holds', () => {
    // The surface's second occurrence starts in the first one's last quotes. A scan reads the first, whatever a span holds of
    // it, and goes on from its end, past where the second starts: the second is no occurrence of its own.
    const surface = '""Bob""';
    const text = `""Bob"""Bob"" and ""Bob"".`;
    const spans: Candidate[] = [{ start: 0, end: 5, type: 'PERSON', source: 'ner', score: 0.9 }, { start: text.lastIndexOf(surface), end: text.lastIndexOf(surface) + surface.length, type: 'PERSON', source: 'ner', score: 0.9 }];
    assert.deepEqual(propagateNames(text, spans), firstForm(text, spans));
    // What the span's own surface takes there, never the second occurrence whole; and the longer surface is not taken over the model's
    // shorter span at the start in the second pass: the shorter surface's occurrence the first pass took crosses it.
    assert.deepEqual(propagateNames(text, spans).map((s) => [s.start, s.end, text.slice(s.start, s.end)]), [[6, 11, '""Bob']],
        'the shorter surface\'s occurrence, never the second occurrence whole');
});

test('a surface read past what a list of its places holds is scanned, and misses no place of it: in either form of a sign', () => {
    // "Xen =", a combining long solidus: a sign and a mark, which a word's other form composes, one key. A list stops once past
    // mostTries, which is all its length then says; read as whole, the places past it are never tried.
    const surface = 'Xen =\u0338';
    for (const count of [2, 4, 6, 8, 12, 40]) {
        const text = Array.from({ length: count }, () => surface).join('. ');
        const spans: Candidate[] = [{ start: 0, end: surface.length, type: 'PERSON', source: 'ner', score: 0.9 }];
        assert.deepEqual(propagateNames(text, spans), firstForm(text, spans), String(count));
        assert.equal(propagateNames(text, spans).length, count - 1, String(count));
    }
});

test('a surface tried where its runs stand compiles its words alone: the edges a pattern reads around them, 0.53 ms a surface, are read by one pattern', () => {
    // Read by what is compiled, never by what it costs: linear, it shows in no ratio. Every surface stands again where the model left it.
    const sources: string[] = [];
    const realRegExp = globalThis.RegExp;
    globalThis.RegExp = new Proxy(realRegExp, {
        construct(target, args, newTarget) {
            sources.push(String(args[0]));
            return Reflect.construct(target, args, newTarget);
        },
    });
    try {
        const text = 'Bede Hale and Cuthbert Ward. Then Bede Hale and Cuthbert Ward.';
        const got = propagateNames(text, firstOnly(text, [['Bede Hale', 'LOCATION'], ['Cuthbert Ward', 'LOCATION']]));
        assert.equal(got.length, 2, 'the control: each found again');
    } finally {
        globalThis.RegExp = realRegExp;
    }
    assert.ok(sources.some((source) => source.includes('Bede')), `the control: the patterns are read here: ${sources.length}`);
    assert.deepEqual(sources.filter((source) => source.includes('\\p{L}')), []);
});

test('a word\'s two forms never both stand at one place, so that its pattern reads a place one way: every character whose forms differ, against the engine\'s own reading', () => {
    const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let read = 0;
    for (let code = 0; code <= 0x10ffff; code++) {
        if (code >= 0xd800 && code <= 0xdfff) continue;
        const point = String.fromCodePoint(code);
        const composed = point.normalize('NFC');
        const decomposed = point.normalize('NFD');
        if (composed === decomposed) continue;
        read += 1;
        assert.ok(!new RegExp(`^${escape(composed)}`, 'iu').test(decomposed) && !new RegExp(`^${escape(decomposed)}`, 'iu').test(composed), `U+${code.toString(16)}`);
    }
    assert.ok(read > 12_000, `the characters read: ${read}`);
});

test('an occurrence read by its words and its edges apart is what the whole pattern reads: a word glued to its end or its start, either form of an accent, in any case', () => {
    for (const [text, surface, found] of [
        ['Bede Hale. Bede Halex and xBede Hale, BEDE HALE and Bede  Hale.', 'Bede Hale', ['BEDE HALE', 'Bede  Hale']],
        ['Zo\u00eb Hale. Zoe\u0308 Hale, Zo\u00ebx Hale, Zo\u00eb Halex, zo\u00cb hale.', 'Zo\u00eb Hale', ['Zoe\u0308 Hale']],
        ['Zoe\u0308 Hale. Zo\u00eb Hale, Zoe\u0308\u0301 Hale.', 'Zoe\u0308 Hale', ['Zo\u00eb Hale']],
        // A surface that opens with a mark: glued to the word before it, its edge refuses it; a word that holds no run stands a whitespace of any length from the next.
        ['(Bede Hale. x(Bede Hale, ((Bede Hale and (BEDE HALE.', '(Bede Hale', ['(Bede Hale', '(BEDE HALE']],
        ['& Bede Hale. x& Bede Hale, &  Bede Hale, &\tBEDE HALE and &Bede Hale.', '& Bede Hale', ['&  Bede Hale', '&\tBEDE HALE']],
        ['- & Bede. - &  Bede, -  &\nBEDE and x- & Bede, - &Bede.', '- & Bede', ['- &  Bede', '-  &\nBEDE']],
    ] as const) {
        const spans = firstOnly(text, [[surface, 'LOCATION']]);
        assert.deepEqual(propagateNames(text, spans).map((s) => text.slice(s.start, s.end)), found, text);
        assert.deepEqual(propagateNames(text, spans), firstForm(text, spans), text);
    }
});

const capitalized = (w: string) => /^\P{L}*[\p{Lu}\p{Lt}]/u.test(w);
const overlaps = (a: { readonly start: number; readonly end: number }, b: { readonly start: number; readonly end: number }) => a.start < b.end && b.start < a.end;

/**
 * The propagation as an oracle, written apart from pipeline/fold.ts a grapheme at a time: each surface's pattern over the whole text, each
 * occurrence asked of every span taken, over the shorter names the model read inside it, with an organization's acronym; over the text's
 * compatibility view -- each grapheme NFKC's, a format character apart, every apostrophe the straight one --, the case on its own letters.
 */
function firstForm(text: string, nerSpans: readonly Candidate[]): Candidate[] {
    const compatible = text.normalize('NFKC') !== text;
    if (!compatible && !/[’‘ʼ`]/u.test(text)) return firstFormIn(text, nerSpans, (start, end) => capitalized(text.slice(start, end)));
    let view = '';
    const from: number[] = [];
    const to: number[] = [];
    const into = new Array<number>(text.length + 1).fill(0);
    const pieces = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)].flatMap(({ segment, index }) => {
        // A format character a piece of its own, split from the grapheme it ends.
        const out: Array<{ piece: string; at: number }> = [];
        let at = index;
        for (const piece of segment.split(/(\p{Cf})/u)) {
            if (piece !== '') out.push({ piece, at });
            at += piece.length;
        }
        return out;
    });
    for (const { piece, at } of pieces) {
        let folded = piece.replace(/['’‘ʼ`]/gu, "'");
        if (compatible) {
            const nfkc = piece.normalize('NFKC').replace(/['’‘ʼ`]/gu, "'");
            folded = nfkc !== "'" && !/^[\p{Alphabetic}\p{N}]/u.test(piece) && /[\p{L}\p{M}\p{N}]/u.test(nfkc) ? piece : nfkc;
        }
        for (let i = at; i < at + piece.length; i++) into[i] = view.length;
        for (let k = 0; k < folded.length; k++) {
            from.push(at);
            to.push(at + piece.length);
        }
        view += folded;
    }
    into[text.length] = view.length;
    const back = (start: number, end: number) => ({ start: from[start] ?? text.length, end: end > start ? to[end - 1]! : from[start] ?? text.length });
    const spans = nerSpans.map((c) => ({ ...c, start: into[c.start]!, end: into[c.end]! }));
    return firstFormIn(view, spans, (start, end) => {
        const at = back(start, end);
        return capitalized(text.slice(at.start, at.end));
    }).map((c) => ({ ...c, ...back(c.start, c.end) }));
}

function firstFormIn(text: string, nerSpans: readonly Candidate[], capitalAt: (start: number, end: number) => boolean): Candidate[] {
    type Surface = { key: string; written: string; type: 'PERSON' | 'ORGANIZATION' | 'LOCATION'; score: number; capitalSeen: boolean; acronym?: true };
    const keyOf = (surface: string) => surface.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
    const names = nerSpans.filter((s): s is NameCandidate => s.source === 'ner');
    const surfaces = new Map<string, Surface>();
    const remember = (written: string, capitalSeen: boolean, type: Surface['type'], score: number, acronym = false) => {
        const key = keyOf(written);
        if (key === '') return;
        const seen = surfaces.get(key);
        surfaces.set(key, seen ? { ...seen, capitalSeen: seen.capitalSeen || capitalSeen } : { key, written, type, score, capitalSeen, ...(acronym ? { acronym: true as const } : {}) });
    };
    const ascending = [...names].sort((a, b) => a.start - b.start);
    for (const span of ascending) remember(text.slice(span.start, span.end), capitalAt(span.start, span.end), span.type, span.score);
    const middles = new Map<string, Set<string>>();
    for (const span of ascending) {
        if (span.type !== 'PERSON') continue;
        for (const w of components(text.slice(span.start, span.end)).slice(1, -1)) middles.set(keyOf(w), (middles.get(keyOf(w)) ?? new Set()).add(keyOf(text.slice(span.start, span.end))));
    }
    for (const span of ascending) {
        if (span.type !== 'PERSON') continue;
        const words = components(text.slice(span.start, span.end));
        words.forEach((component, i) => {
            if (i > 0 && i < words.length - 1 && (middles.get(keyOf(component))?.size ?? 0) > 1) return;
            if (!surfaces.has(keyOf(component))) remember(component, capitalized(component), 'PERSON', span.score);
        });
    }
    // An organization's acronym defined beside it (its rule's own lessons are above; the oracle reads the same definitions).
    for (const span of ascending) {
        if (span.type !== 'ORGANIZATION') continue;
        const at = definedAcronym(text, span);
        if (at !== undefined && !surfaces.has(keyOf(text.slice(at.start, at.end)))) remember(text.slice(at.start, at.end), capitalAt(at.start, at.end), 'ORGANIZATION', span.score, true);
    }
    const taken: Candidate[] = [...names];
    // First every occurrence nothing taken overlaps; then, longest first, one that holds only shorter names inside it, nothing crossing it
    // or being it.
    const blocks = (t: Candidate, span: { start: number; end: number }) => overlaps(t, span)
        && !(t.start >= span.start && t.end <= span.end && t.end - t.start < span.end - span.start);
    const waiting: Array<{ surface: Surface; span: { start: number; end: number } }> = [];
    const out: Candidate[] = [];
    const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const surface of [...surfaces.values()].sort((a, b) => b.key.length - a.key.length || (a.key < b.key ? -1 : 1))) {
        const words = surface.written.trim().split(/\s+/).map((w) => {
            const forms = [...new Set([w.normalize('NFC'), w.normalize('NFD')])].map(escape);
            return forms.length === 1 ? forms[0]! : `(?:${forms.join('|')})`;
        });
        const pattern = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${words.join('\\s+')}(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
        if (!surface.capitalSeen) continue;
        for (const m of text.matchAll(pattern)) {
            const span = { start: m.index, end: m.index + m[0].length };
            if (!capitalAt(span.start, span.end) || (surface.acronym === true && !text.startsWith(surface.written, span.start))) continue;
            if (taken.some((t) => overlaps(t, span))) {
                waiting.push({ surface, span });
                continue;
            }
            const candidate: Candidate = { ...span, type: surface.type, source: 'propagated', score: surface.score };
            taken.push(candidate);
            out.push(candidate);
        }
    }
    for (const { surface, span } of waiting) {
        if (taken.some((t) => blocks(t, span))) continue;
        const candidate: Candidate = { ...span, type: surface.type, source: 'propagated', score: surface.score };
        taken.push(candidate);
        out.push(candidate);
    }
    return out.sort((a, b) => a.start - b.start);
}

test('what is propagated is the first form\'s, byte for byte: random surfaces in any case and form, nested, repeated, opening with a mark, in long and short texts', () => {
    const prng = new Prng('the propagation against its first form');
    const pick = <T>(list: readonly T[]) => list[prng.next() % list.length]!;
    // Words a key could part or join: the case pairs a pattern folds (s and the long s, k and the Kelvin sign, the sharp s, final
    // sigma), the two forms of an accent, a word that opens with no letter, repeats that nest, and many of one first run.
    const words = ['Alice', 'ALICE', 'alice', 'Walker', 'Bob', 'Bob', 'Bob-Bob', 'A-A', 'A', 'Ann', 'Stra\u00dfe', 'STRA\u1e9eE', 'Strasse', '\u017fam', 'Sam', 'SAM',
        '\u212aim', 'Kim', 'Jos\u00e9', 'Jose\u0301', 'JOS\u00c9', '\u03a3\u03b1\u03c2', '\u03c3\u03b1\u03c3', '\u0130stanbul', 'istanbul', '(Acme', 'Acme)', "O'Neil", 'Inc.', 'May',
        '\u{1d41b}ob', '\u2160X', 'R2', '2R', 'and', 'the',
        // A first word that is no whole run, and one whose two forms read other runs: a mark before a word, a case pair of marks,
        // an astral symbol, a sign that decomposes into a sign and a mark, and a word that holds no run.
        'St.', 'Dr.', 'Mary-Jane', 'Smith,', '"Zed', '\u2018Zed', '((Zed', '\u24b6bc', '\u24d0bc', '\u{1f600}Zed', '\u2260Zed', '=\u0338Zed', 'Zed\u2260Zed', '&', '-', '...', 'University', 'of'];
    const gaps = [' ', ' ', ' ', '  ', '\n', '\t', ', ', '. ', '-', '', '\u00a0'];
    let propagated = 0;
    let compared = 0;
    for (let round = 0; round < 1_500; round++) {
        const parts: string[] = [];
        for (let i = 0, n = prng.next() % 2 === 0 ? 4 + prng.next() % 12 : 40 + prng.next() % 120; i < n; i++) parts.push(pick(words), pick(gaps));
        const text = parts.join('');
        // The model's spans: stretches between word boundaries, one to three words of the text, each surface's first or any.
        const boundaries = [...text.matchAll(/[^\s]+/gu)].map((m) => [m.index, m.index + m[0].length] as const);
        const spans: Candidate[] = [];
        let free = 0;
        for (let k = 0, n = 1 + prng.next() % 8; k < n && boundaries.length > 0; k++) {
            const from = prng.next() % boundaries.length;
            const to = Math.min(boundaries.length - 1, from + prng.next() % 3);
            const start = boundaries[from]![0];
            const end = boundaries[to]![1];
            if (start < free) continue;
            free = end;
            spans.push({ start, end, type: pick(['PERSON', 'ORGANIZATION', 'LOCATION'] as const), source: 'ner', score: 0.9 });
        }
        const got = propagateNames(text, spans);
        assert.deepEqual(got, firstForm(text, spans), JSON.stringify({ text, spans }));
        propagated += got.length;
        compared += 1;
    }
    assert.ok(compared === 1_500 && propagated > 2_000, `what the comparison read: ${propagated} occurrences over ${compared} texts`);
    assert.ok(COMMON_WORDS.size > 0 && FUNCTION_WORDS.size > 0, 'the gates\' lists are read');
});

test('@lesson surfaces a pattern takes for one are read once: the first takes what any of them would, its own type and all', () => {
    const text = 'Sasha met Sa\u017fha, then SASHA and SA\u017fHA, Sasha and Sa\u017fha.';
    const spans: Candidate[] = [{ start: 0, end: 5, type: 'LOCATION', source: 'ner', score: 0.7 }, { start: 10, end: 15, type: 'PERSON', source: 'ner', score: 0.9 }];
    const got = propagateNames(text, spans);
    assert.deepEqual(got, firstForm(text, spans));
    assert.deepEqual(got.map((s) => [text.slice(s.start, s.end), s.type]), [['SASHA', 'LOCATION'], ['SA\u017fHA', 'LOCATION'], ['Sasha', 'LOCATION'], ['Sa\u017fha', 'LOCATION']], 'the first by key, as a scan of each would have left them');
});

test('surfaces that part in what stands around their runs or in how a word is spelled: what is propagated is the first form\'s', () => {
    // What a key holds past the runs says where each is tried, on its own or on another's places: a mark between them, before or
    // after them, a word of marks, whitespace of any length in it; forms that hold the mark apart; spellings the case folding joins
    // for the pattern or that only the capitals would join. Glued to each other, so that an occurrence holds the start of the next.
    const prng = new Prng('surfaces that part in what stands around their runs');
    const pick = <T>(list: readonly T[]) => list[prng.next() % list.length]!;
    const marks = ['\u2500', '\u2501', '\u2500\u2501', '.', '..', ',', '-', ')', '(', '\u24b6', '\u24d0', '\u2260', '=\u0338', '=', '\u0301', '.\u0301', '\u0345', '\u0385', '\u00a8\u0301', '\u0385\u0316', '\u00a8\u0316\u0301', '\u{1d15e}', '\u0334', '\u{1f600}'];
    const runs = ['Zed', 'ZED', 'Zoe', 'Zo\u00eb', 'Zoe\u0308', 'Zo\u00eb\u0316', 'Zoe\u0316\u0308', 'Aaa', 'Sam', '\u017fam', 'SAM', 'K\u0131', 'Ki', 'KI', 'K\u0130', 'Ki\u0307', 'K\u00df', 'Kss', 'KSS', 'K\u1e9e', 'K\ufb01', 'Kfi', '\ufb05t', '\ufb06t', 'St', '\u1fb3', '\u1fbc', '\u03b1\u0345', '\u03b1\u03b9', '\u0391\u0399', '\u1fb3\u0316', '\u03b1\u0316\u0345', '\u00e0\u0316', 'a\u0316\u0300', '\u1e9b', '\u1e61', 's\u0307', '\u0391\u0316\u0345Zed', 'Zed\u1fb3\u0316', 'Zed \u1fb3\u0316', '\u0385\u0316Zed', '\u00a8\u0316\u0301Zed', '\u0385\u0316 Zed', '\u00a8\u0316\u0301 Zed', 'Zed \u1fb3\u0316 Zoe \u1fb3\u0316 Sam'];
    const word = (): string => {
        const shape = prng.next() % 8;
        const mark = pick(marks);
        const run = pick(runs);
        if (shape === 0) return `${mark}${run}`;
        if (shape === 1) return `${run}${mark}`;
        if (shape === 2) return `${run}${mark}${pick(runs)}`;
        if (shape === 3) return `${mark} ${run}`;
        if (shape === 4) return `${run} ${mark}`;
        if (shape === 5) return `${run}  ${pick(runs)}`;
        if (shape === 6) return `${mark}${run}${mark}`;
        return run;
    };
    let propagated = 0;
    for (let round = 0; round < 1_500; round++) {
        const surfaces = Array.from({ length: 1 + prng.next() % 6 }, word);
        const parts: string[] = [];
        const spans: Candidate[] = [];
        let at = 0;
        let spanned = 0;
        for (let i = 0, n = pick([3, 8, 20, 60]); i < n; i++) {
            const surface = pick(surfaces);
            const shown = prng.next() % 6 === 0 ? surface.replace(/ /g, pick(['  ', '\n', '\t ', '\u00a0'])) : prng.next() % 6 === 0 ? surface.normalize(pick(['NFC', 'NFD'] as const)) : prng.next() % 8 === 0 ? surface.toUpperCase() : surface;
            const before = pick(['', '', '', 'x', '\u0301', '(', '\u2500']);
            const after = pick(['', '', '', 'x', '\u0301', ')', '\u2500']);
            const gap = pick([' ', ' ', ' and ', '\n', '. ', '']);
            // A span stands on the whole stretch of a surface, spaced around, so that it is that surface the model gave.
            if ((spanned === 0 || prng.next() % 5 === 0) && before === '' && after === '' && gap !== '') {
                spans.push({ start: at, end: at + shown.length, type: pick(['PERSON', 'ORGANIZATION', 'LOCATION'] as const), source: 'ner', score: 0.9 });
                spanned += 1;
            }
            parts.push(before, shown, after, gap);
            at += before.length + shown.length + after.length + gap.length;
        }
        // Past one place for 64 characters a surface scans, and what its key says goes unread: half the time, a text long enough that its places are all tried.
        const text = `${parts.join('')}${prng.next() % 2 === 0 ? '' : ' then'.repeat(at)}`;
        const got = propagateNames(text, spans);
        assert.deepEqual(got, firstForm(text, spans), JSON.stringify({ text: text.slice(0, at), spans }));
        propagated += got.length;
    }
    assert.ok(propagated > 2_000, `what the comparison read: ${propagated} occurrences`);
});

test('surfaces that share their first words, a thousand of them and each with others of its first run: what is propagated is the first form\'s', () => {
    // Where each surface's places stood apart from the others', past the first run, the key is what says where it is tried.
    // A list long enough to pass mostTries reads as a scan, and one short of it by the sticky pattern: both against the first form.
    const prng = new Prng('surfaces that share their first words');
    const pick = <T>(list: readonly T[]) => list[prng.next() % list.length]!;
    const heads = ['St.', 'Dr.', "O'", 'Mary-Jane', 'Smith,', 'University of', 'John Ronald', 'Aaa Bbb Ccc Ddd', 'Aaa Bbb Ccc Ddd Eee Fff', '(St.', '"Dr.', '&', '-', '& -', '...', '(', '&&'];
    const tails = ['Zed', 'Zoe', 'ZED', 'Zo\u00eb', 'Zoe\u0308', 'Yan Zed', 'Zed.', 'Zed Zed', '\u017fam', 'Sam'];
    for (let round = 0; round < 300; round++) {
        const parts: string[] = [];
        const spans: Candidate[] = [];
        let at = 0;
        for (let i = 0, n = 20 + prng.next() % 200; i < n; i++) {
            const name = `${pick(heads)}${prng.next() % 2 === 0 ? ' ' : prng.next() % 2 === 0 ? '  ' : '\n'}${pick(tails)}`;
            const gap = pick([' ', ' and ', ', ', '. ', ' x ', '', '-']);
            if (prng.next() % 4 === 0) spans.push({ start: at, end: at + name.length, type: pick(['PERSON', 'ORGANIZATION', 'LOCATION'] as const), source: 'ner', score: 0.9 });
            parts.push(name, gap);
            at += name.length + gap.length;
        }
        // The same as in the test before, half the time.
        const text = `${parts.join('')}${prng.next() % 2 === 0 ? '' : ' then'.repeat(at)}`;
        assert.deepEqual(propagateNames(text, spans), firstForm(text, spans), JSON.stringify({ text: text.slice(0, at), spans }));
    }
});

const wide = (s: string) => [...s].map((ch) => (ch >= '!' && ch <= '~' ? String.fromCodePoint(ch.codePointAt(0)! + 0xfee0) : ch)).join('');
const FFI = String.fromCodePoint(0xfb03);
const RIGHT_QUOTE = String.fromCodePoint(0x2019);

test('@lesson a name goes to its occurrences in every writing its canonical reads as one -- full-width letters, a ligature, the other apostrophe, both ways -- under the same case rule', () => {
    // Red with a name keyed by its NFC form alone: masked in one writing and in clear in another, where the model did not read it.
    for (const [given, again] of [['Alice Walker', wide('Alice Walker')], [wide('Alice Walker'), 'Alice Walker'], ["Maeve O'Brien", `Maeve O${RIGHT_QUOTE}Brien`],
        [`Maeve O${RIGHT_QUOTE}Brien`, "Maeve O'Brien"], ['Griffin Shaw', `Gri${FFI}n Shaw`], [`Gri${FFI}n Shaw`, 'Griffin Shaw']]) {
        const text = `${given} signed the lease. Later ${again} paid the rent.`;
        assert.deepEqual(propagated(text, firstOnly(text, [[given, 'PERSON']])), [[again, 'PERSON']], text);
    }
    // The case rule, kept: a writing in lower case is no capitalized occurrence, in any form.
    for (const lower of [wide('alice walker'), `maeve o${RIGHT_QUOTE}brien`, `gri${FFI}n shaw`]) {
        const text = `Alice Walker, Maeve O'Brien and Griffin Shaw signed. Later ${lower} paid.`;
        const spans = firstOnly(text, [['Alice Walker', 'PERSON'], ["Maeve O'Brien", 'PERSON'], ['Griffin Shaw', 'PERSON']]);
        assert.deepEqual(propagated(text, spans), [], lower);
    }
    // The negative control: another name, in any form, is no occurrence (an organization, which has no components to carry).
    const other = `Brightwater O'Neill Trust signed. ${wide('Brightwater Trusts')} and Brightwater O${RIGHT_QUOTE}Neil Trust paid.`;
    assert.deepEqual(propagated(other, firstOnly(other, [["Brightwater O'Neill Trust", 'ORGANIZATION']])), []);
    // What is propagated is read back on the text: its offsets where it stands, a ligature's one unit for three letters.
    const back = `Gri${FFI}n Shaw signed. Griffin Shaw paid; Gri${FFI}n Shaw left.`;
    assert.deepEqual(propagateNames(back, firstOnly(back, [[`Gri${FFI}n Shaw`, 'PERSON']])).map((c) => [c.start, c.end]), [[19, 31], [38, 48]]);
});

test('@lesson through mask(), under the default: a name masked where the model read it is masked in its other writings, where it did not', async () => {
    // The model reads the first occurrence alone (the double's `first`); a ligature and the other apostrophe are what the model's own view
    // keeps (a full-width letter it reads as ASCII, ner/windows.ts, modelView).
    for (const [given, again] of [["Maeve O'Brien", `Maeve O${RIGHT_QUOTE}Brien`], [`Gri${FFI}n Shaw`, 'Griffin Shaw']] as const) {
        const ner = nerDouble({ names: [{ surface: given, category: 'person' }], occurrences: 'first' });
        const text = `${given} signed the lease. Later ${again} paid the rent.`;
        const result = await mask(text, {
            keys: TEST_KEYS, ner, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
            findNames: (p, t, signal) => detectWindowed(p, t, WINDOW_PLAN, signal),
        }, new AbortController().signal);
        // The whole name one tag: its first and last names alone, carried as components, left the other writing's part in clear.
        assert.match(result.masked, /^\[PERSON_[0-9a-f]{16}\] signed the lease\. Later \[PERSON_[0-9a-f]{16}\] paid the rent\.$/u);
    }
});

test('@lesson a name is carried beside a sign NFKC writes with letters, in an apostrophe NFKC writes, and in a canonical form whatever else the text holds', async () => {
    // Red with a sign folded whole: the trade mark sign ("TM" to NFKC) or the numero sign ("No") glued to a name's other occurrence makes it
    // no whole word in the view, carried no more; with a full-width grave accent folded to the grave accent, read as an apostrophe; and with
    // a Greek letter written with its accent's older code point folded only where a compatibility form stands elsewhere in the text.
    const masked = async (text: string, given: string, category: 'person' | 'organization') => {
        const ner = nerDouble({ names: [{ surface: given, category }], occurrences: 'first' });
        return (await mask(text, {
            keys: TEST_KEYS, ner, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
            findNames: (p, t, signal) => detectWindowed(p, t, WINDOW_PLAN, signal),
        }, new AbortController().signal)).masked;
    };
    const TM = String.fromCodePoint(0x2122);
    const SM = String.fromCodePoint(0x2120);
    const NUMERO = String.fromCodePoint(0x2116);
    for (const [text, given, category] of [
        [`Brightwater shipped release 4 on Monday. The Brightwater${TM} team wrote the notes.`, 'Brightwater', 'organization'],
        [`Brightwater shipped release 4 on Monday. The Brightwater${SM} team wrote the notes.`, 'Brightwater', 'organization'],
        [`Brightwater shipped release 4. Ask ${NUMERO}Brightwater for the notes.`, 'Brightwater', 'organization'],
        [`Ada Lovelace shipped release 4 on Monday. The Ada Lovelace${TM} team wrote the notes.`, 'Ada Lovelace', 'person'],
        // The control: the registered sign, which NFKC leaves as it is.
        [`Brightwater shipped release 4 on Monday. The Brightwater${String.fromCodePoint(0xae)} team wrote the notes.`, 'Brightwater', 'organization'],
    ] as const) {
        const out = await masked(text, given, category);
        assert.ok(!out.includes('Brightwater') && !out.includes('Lovelace'), out);
    }
    // An apostrophe NFKC writes: the full-width grave accent and the Greek varia, both the grave accent to NFKC, the straight one to a name.
    for (const apostrophe of [0xff40, 0x1fef]) {
        const out = await masked(`Maeve O'Brien signed the lease. Later Maeve O${String.fromCodePoint(apostrophe)}Brien paid the deposit.`, "Maeve O'Brien", 'person');
        assert.match(out, /^\[PERSON_[0-9a-f]{16}\] signed the lease\. Later \[PERSON_[0-9a-f]{16}\] paid the deposit\.$/u, out);
    }
    // A canonical singleton: epsilon with oxia is NFC's epsilon with tonos, whatever else the text holds.
    for (const tail of ['', ` Ref ${String.fromCodePoint(0xff21)}.`]) {
        const out = await masked(`Al${String.fromCodePoint(0x3ad)}xis Smith signed the lease on Monday. On Friday Al${String.fromCodePoint(0x1f73)}xis Smith paid the deposit.${tail}`,
            `Al${String.fromCodePoint(0x3ad)}xis Smith`, 'person');
        assert.ok(!out.includes('xis'), out);
    }
});

test('@lesson a titlecase letter is a capital to the case rule: a name written with a digraph\'s titlecase form is carried, and carries', async () => {
    // Red with the case rule reading a capital as an uppercase letter alone: a name opening with the titlecase digraph U+01C5 (a Croatian or
    // Serbian "Dz" with caron, as legacy text writes it) no capitalized occurrence, and one read so never carried.
    const masked = async (text: string, given: string) => {
        const ner = nerDouble({ names: [{ surface: given, category: 'person' }], occurrences: 'first' });
        return (await mask(text, {
            keys: TEST_KEYS, ner, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
            findNames: (p, t, signal) => detectWindowed(p, t, WINDOW_PLAN, signal),
        }, new AbortController().signal)).masked;
    };
    const apart = `D${String.fromCodePoint(0x17e)}emal Hod${String.fromCodePoint(0x17e)}i${String.fromCodePoint(0x107)}`;
    const digraph = `${String.fromCodePoint(0x1c5)}emal Hod${String.fromCodePoint(0x17e)}i${String.fromCodePoint(0x107)}`;
    for (const [first, again] of [[apart, digraph], [digraph, apart]]) {
        const out = await masked(`${first} signed the lease on Monday. On Friday ${again} paid the deposit.`, first);
        assert.match(out, /^\[PERSON_[0-9a-f]{16}\] signed the lease on Monday\. On Friday \[PERSON_[0-9a-f]{16}\] paid the deposit\.$/u, out);
    }
});

test('@lesson a name is carried to its full-width writing with its hyphen, period, ampersand or comma, to a letter NFKC writes with a mark of punctuation, and up to a zero-width joiner; a sign NFKC writes with a mark keeps its place', async () => {
    // Red with every sign that opens no word kept as written: a name holding a hyphen, a period, an ampersand or a comma not carried to its
    // full-width writing, nor a Catalan name written with the middle dot to its writing with the letter that holds it; and with a zero-width
    // joiner or non-joiner after a name's first occurrence joined to its last letter in one grapheme, the name remembered losing it.
    const masked = async (text: string, given: string, category: 'person' | 'organization') => {
        const ner = nerDouble({ names: [{ surface: given, category }], occurrences: 'first' });
        return (await mask(text, {
            keys: TEST_KEYS, ner, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
            findNames: (p, t, signal) => detectWindowed(p, t, WINDOW_PLAN, signal),
        }, new AbortController().signal)).masked;
    };
    const sign = (cp: number) => String.fromCodePoint(cp);
    const twice = /^\[([A-Z]+)_[0-9a-f]{16}\] signed the lease on Monday\. On Friday \[\1_[0-9a-f]{16}\] paid the deposit\.$/u;
    for (const [given, category] of [['Ada-Lou Quennell', 'person'], ['A. B. Quennell', 'person'], ['Quennell & Hartwick', 'organization'],
        ['Halq Inc.', 'organization'], ['Quennell, Hartwick and Co', 'organization']] as const) {
        const again = wide(given).replaceAll(' ', sign(0x3000));
        const out = await masked(`${given} signed the lease on Monday. On Friday ${again} paid the deposit.`, given, category);
        assert.match(out, twice, out);
    }
    // Catalan's geminate l: the middle dot between two l's, and the letter l with middle dot, NFKC's l and middle dot; both ways.
    const dotted = `Marcel${sign(0xb7)}l${sign(0xed)} Quennell`;
    const letter = `Marce${sign(0x140)}l${sign(0xed)} Quennell`;
    for (const [first, again] of [[dotted, letter], [letter, dotted]]) {
        const out = await masked(`${first} signed the lease on Monday. On Friday ${again} paid the deposit.`, first, 'person');
        assert.match(out, twice, out);
    }
    // A joiner after the first occurrence; the trade mark sign elsewhere asks for the view (any text NFKC changes).
    for (const joiner of [0x200c, 0x200d]) {
        const out = await masked(`Ada Lovelace${sign(joiner)} signed the lease on Monday. On Friday Ada Lovelace paid the deposit. Brand${sign(0x2122)}.`,
            'Ada Lovelace', 'person');
        assert.ok(!out.includes('Lovelace'), out);
    }
    // The guard: the forking sign, NFKC a sign and a combining long solidus, glued before the name and between its words, keeps its place;
    // its mark joins no word after it, the name and its last word masked.
    for (const text of [`Ada Lovelace signed the lease on Monday. On Friday ${sign(0x2adc)}Ada Lovelace paid the deposit.`,
        `Ada Lovelace signed the lease on Monday. On Friday Ada${sign(0x2adc)}Lovelace paid the deposit.`]) {
        const out = await masked(text, 'Ada Lovelace', 'person');
        assert.ok(!out.includes('Lovelace'), out);
    }
});

test('@lesson a name is carried to an occurrence where the model read only a shorter name inside it: the place read in a court\'s name never blocks the court', () => {
    // Red with the carry refusing every occurrence a span of the model touches: a body's name in part where its city is read alone as a city,
    // the same writing masked whole by the model elsewhere in the write.
    const text = 'The Essbury Regional Court heard the claim. On appeal the Essbury Regional Court ruled for her.';
    const first = text.indexOf('Essbury Regional Court');
    const second = text.lastIndexOf('Essbury');
    const read = (start: number, surface: string, type: 'ORGANIZATION' | 'LOCATION' | 'PERSON'): Candidate =>
        ({ start, end: start + surface.length, type, source: 'ner', score: 0.9 }) as Candidate;
    assert.deepEqual(propagated(text, [read(first, 'Essbury Regional Court', 'ORGANIZATION'), read(second, 'Essbury', 'LOCATION')]),
        [['Essbury Regional Court', 'ORGANIZATION']]);
    // A shorter reading at the occurrence's start, at its end, or two of them inside: the name is carried over each.
    const court = 'Essbury Regional Court';
    const at = text.lastIndexOf(court);
    for (const inner of [[read(at + 8, 'Regional', 'ORGANIZATION')], [read(at + 17, 'Court', 'ORGANIZATION')],
        [read(at, 'Essbury', 'LOCATION'), read(at + 17, 'Court', 'PERSON')]]) {
        assert.deepEqual(propagated(text, [read(first, court, 'ORGANIZATION'), ...inner]), [[court, 'ORGANIZATION']]);
    }
    // Never over a reading that crosses the occurrence's edge, nor over one that is the occurrence itself: those stay as they were.
    const crossed = 'The Essbury Regional Court heard it. The Essbury Regional Court Hearings Office wrote.';
    const c2 = crossed.lastIndexOf('Court Hearings Office');
    assert.deepEqual(propagated(crossed, [read(crossed.indexOf(court), court, 'ORGANIZATION'), read(c2, 'Court Hearings Office', 'ORGANIZATION')]), []);
    const before = 'The Essbury Regional Court heard it. Then North Essbury Regional Court ruled.';
    assert.deepEqual(propagated(before, [read(before.indexOf(court), court, 'ORGANIZATION'), read(before.indexOf('North Essbury'), 'North Essbury', 'LOCATION')]), []);
});

test('@lesson an organization\'s acronym defined beside it is carried with it: the model reads the name, not the letters it defines', () => {
    // Red with the name carried and never the letters it defines: an acronym in clear beside the organization the model masked, its expansion
    // right before it in a bracket ("... State Security Court (SSC)").
    const text = 'The Northfield State Security Court (“SSC”) heard the case. The SSC adjourned it, and later the SSC ruled.';
    assert.deepEqual(propagated(text, firstOnly(text, [['Northfield State Security Court', 'ORGANIZATION']])), [
        ['SSC', 'ORGANIZATION'], ['SSC', 'ORGANIZATION'], ['SSC', 'ORGANIZATION']]);
    // Every way a text defines it: plain, quoted, with an article, with "hereinafter".
    for (const definition of ['(BKC)', '("BKC")', '(the BKC)', '(hereinafter “the BKC”)', '(hereinafter referred to as “BKC”)']) {
        const t = `She wrote to the Bureau of Kestrel Canals ${definition}. The BKC answered.`;
        assert.deepEqual(propagated(t, firstOnly(t, [['Bureau of Kestrel Canals', 'ORGANIZATION']])).map(([s]) => s), ['BKC', 'BKC'], definition);
    }
    // The model's span that holds the bracket: the letters it defines are carried to their other occurrences.
    const whole = 'The Royal Kestrel Constabulary (RKC) opened an inquiry. The RKC closed it.';
    assert.deepEqual(propagated(whole, firstOnly(whole, [['Royal Kestrel Constabulary (RKC)', 'ORGANIZATION']])), [['RKC', 'ORGANIZATION']]);
});

test('@lesson an acronym in lower case is never carried: the case rule holds for the letters an organization defines', () => {
    const text = 'The Northfield State Security Court (SSC) heard it; the ssc file and the SSC record.';
    assert.deepEqual(propagated(text, firstOnly(text, [['Northfield State Security Court', 'ORGANIZATION']])), [
        ['SSC', 'ORGANIZATION'], ['SSC', 'ORGANIZATION']]);
});

test('@lesson an acronym is carried only where it is written in its own capitals: a pronoun or a word that opens a sentence is no acronym', () => {
    // Red with the case rule taking any capitalized occurrence: "(WHO)" carried to "Who answered?", "(IT)" to "It was late" -- masked, and
    // given back as the acronym. An acronym is its capitals.
    const text = 'The Westmoor Health Organisation (WHO) wrote. Who answered? WHO did, and who else.';
    assert.deepEqual(propagated(text, firstOnly(text, [['Westmoor Health Organisation', 'ORGANIZATION']])), [['WHO', 'ORGANIZATION'], ['WHO', 'ORGANIZATION']]);
    const it = 'The Kestrel Inland Transport (IT) board met. It was late; IT agreed.';
    assert.deepEqual(propagated(it, firstOnly(it, [['Kestrel Inland Transport', 'ORGANIZATION']])), [['IT', 'ORGANIZATION'], ['IT', 'ORGANIZATION']]);
});

test('an acronym is read by its letters, not by what they stand for: a currency\'s code that is the name\'s initials is carried with the name, declared', () => {
    // The rule checks the capitals alone, never what they stand for: its every occurrence written in those capitals is carried, the
    // currency's too.
    const text = 'Universal Savings Depository (USD) sets the account currency. Invoice currency USD.';
    assert.deepEqual(propagated(text, firstOnly(text, [['Universal Savings Depository', 'ORGANIZATION']])), [['USD', 'ORGANIZATION'], ['USD', 'ORGANIZATION']]);
});

test('@lesson a name carried over a shorter reading inside it never takes the place of a name carried across it: a given name stays masked', () => {
    // Red with one pass: the foundation, named after a surname, carried over the town read inside it refuses the person carried across it,
    // and "Will" stands in clear. Every occurrence nothing taken overlaps is taken first; one the model read only shorter names inside is
    // taken after, where nothing taken crosses it.
    const text = 'The Harrow Kestrelton Foundation paid. Will Harrow signed. Later the Will Harrow Kestrelton Foundation closed.';
    const at = (surface: string, from = 0) => text.indexOf(surface, from);
    const spans = [
        { start: at('Harrow Kestrelton Foundation'), end: at('Harrow Kestrelton Foundation') + 28, type: 'ORGANIZATION', source: 'ner', score: 0.9 },
        { start: at('Will Harrow'), end: at('Will Harrow') + 11, type: 'PERSON', source: 'ner', score: 0.9 },
        { start: text.lastIndexOf('Kestrelton'), end: text.lastIndexOf('Kestrelton') + 10, type: 'LOCATION', source: 'ner', score: 0.9 },
    ] as Candidate[];
    assert.deepEqual(propagated(text, spans), [['Will Harrow', 'PERSON']]);
});

test('@lesson an acronym defined with a capital article, or of a name a hyphen joins, is the name\'s: each word the hyphen joins gives its initial', () => {
    for (const [text, name, acronym] of [
        ['The Kestrel-Northfield Water Board (KNWB) met. The KNWB agreed.', 'Kestrel-Northfield Water Board', 'KNWB'],
        ['The Bureau of Kestrel Canals (The BKC) wrote. The BKC answered.', 'Bureau of Kestrel Canals', 'BKC'],
    ] as const) {
        assert.deepEqual(propagated(text, firstOnly(text, [[name, 'ORGANIZATION']])).map(([s]) => s), [acronym, acronym], text);
    }
});

test('letters that are not the initials of the name\'s last words are not its acronym: a currency, a law, a defined word', () => {
    for (const [text, name] of [
        ['Brightwater Holdings (EUR 4,000) paid. EUR was the currency.', 'Brightwater Holdings'],
        ['The Kestrel Trading Board (KTA) met. KTA was mentioned.', 'Kestrel Trading Board'],
        ['The Harbour Authority (the Authority) met. The Authority agreed.', 'Harbour Authority'],
        ['The Harbour Authority (HA 1990) met. HA was cited.', 'Harbour Authority'],
    ] as const) {
        assert.deepEqual(propagated(text, firstOnly(text, [[name, 'ORGANIZATION']])), [], text);
    }
    // A person's name defines no acronym the carry takes: only an organization's.
    const person = 'Dana Rowe Smith (DRS) wrote; DRS signed.';
    assert.deepEqual(propagated(person, firstOnly(person, [['Dana Rowe Smith', 'PERSON']])).map(([s]) => s).filter((s) => s === 'DRS'), []);
});
