import { test } from 'node:test';
import assert from 'node:assert/strict';
import { better, choose, type Contender, DETECTOR_PRIORITY } from './readings.ts';
import { codePointAt, codePointBefore } from './candidate.ts';
import { failedGate } from './gates.ts';
import { Prng } from '../testing/corpus/prng.ts';
import type { DetectorName } from '../detectors/types.ts';

// The precedence over the masked readings (pipeline/readings.ts), on readings made by hand: what writes a stretch's tag, and what a reading
// that loses keeps of it. The resolution's own lessons, through the decision and the profile, are pipeline/decision.test.ts's.

type R = Contender & { readonly value?: boolean };
const name = (start: number, end: number, score = 0.9, category = 'person', source: 'ner' | 'propagated' = 'ner'): R =>
    ({ start, end, rank: 2, source, score, category, name: true });
const value = (start: number, end: number, category: string, score = 0.9, digit = true): R =>
    ({ start, end, rank: 2, source: 'ner', score, category, name: false, digit, value: true });
const rule = (start: number, end: number, detector: DetectorName): R => ({ start, end, rank: 0, source: 'detector', detector, category: detector, name: false, digit: true, value: true });
/** As the resolution keeps a piece: a name's past the gates, a value's holding a letter or a digit (pipeline/spans.ts, keepsPiece). */
const run = (text: string, readings: readonly R[]) => choose(text, readings,
    (piece, loser) => (loser.name === true ? failedGate(text, piece) === undefined : /[\p{L}\p{N}]/u.test(text.slice(piece.start, piece.end))),
    (loser, piece) => ({ ...loser, ...piece }));
const shown = (text: string, spans: readonly R[]) => spans.map((s) => [text.slice(s.start, s.end), s.category]);

test('a rule\'s value wins over a reading of the model, whatever their lengths; the reading keeps what the rule leaves of it', () => {
    // A routing number the model took for a company is a routing number; "Acme", which no winner covers, stays masked: a name that lost to
    // a value and kept nothing would leave the company's name in clear.
    const text = 'Wire Acme 021000021 now';
    const result = run(text, [name(5, 19, 0.99, 'organization'), rule(10, 19, 'routing')]);
    assert.deepEqual(shown(text, result.spans), [['Acme', 'organization'], ['021000021', 'routing']]);
    assert.deepEqual([result.dropped, result.remainders, result.residue], [1, 1, 0]);
});

test('@lesson a reading that loses keeps what no winner covers, whatever its category: a value as a name does, a number\'s digits with it', () => {
    // A rule's span that runs past its own value into one the model read would leave, if the loser kept nothing, the rest of the model's
    // value in clear ("REF 0044718899 1,250.00": ",250.00").
    const text = 'REF 0044718899 1,250.00 paid';
    const result = run(text, [rule(4, 16, 'account'), value(15, 23, 'amount')]);
    assert.deepEqual(shown(text, result.spans), [['0044718899 1', 'account'], ['250.00', 'amount']]);
    assert.deepEqual([result.remainders, result.residue], [1, 0]);
    // A name's piece the gates drop is not kept, and counts as residue: "42", what a company leaves of "Ltd 42", holds no letter.
    const gated = 'Paid Acme Ltd 42 Bob';
    const kept = run(gated, [name(0, 13, 0.9, 'organization'), name(10, 16, 0.8, 'organization')]);
    assert.deepEqual(shown(gated, kept.spans), [['Paid Acme Ltd', 'organization']]);
    assert.deepEqual([kept.remainders, kept.residue], [0, 1]);
});

test('@lesson a name reading that holds another whole goes before it, whatever their scores: the name masked whole, never its rest left alone', () => {
    // On the real runtime, "Lincoln" read a city at 1.000 inside "Lincoln Burrows" read a person at 0.988, and "Marcus" a username at
    // 0.996 inside "Marcus Hallowell" a person at 0.98: chosen by score alone, the inner reading would take the stretch.
    const text = 'Lincoln Burrows logged in as Marcus Hallowell.';
    const result = run(text, [name(0, 7, 1, 'city'), name(0, 15, 0.988), value(29, 35, 'username', 0.996, false), name(29, 45, 0.98)]);
    assert.deepEqual(shown(text, result.spans), [['Lincoln Burrows', 'person'], ['Marcus Hallowell', 'person']]);
    assert.equal(result.remainders, 0);
});

test('@lesson else the reading the model is surer of writes the stretch, and the other keeps its pieces: never the longer by its length alone', () => {
    // On dev (G08), the model read a supplier's name an organization at 0.77 and the name with the quantity before it a street at 0.41
    // around it: by its length alone the street would take the stretch and the company be written as an address.
    const text = 'Qty 12   ORVELLA HARBOUR GRANDE paid';
    const result = run(text, [value(4, 31, 'street', 0.41), name(9, 31, 0.77, 'organization')]);
    assert.deepEqual(shown(text, result.spans), [['12', 'street'], ['ORVELLA HARBOUR GRANDE', 'organization']]);
    // A number inside a name is no word of it: the score decides there too, "Lovelace 12345678" an organization at 0.6 and the account at 0.9.
    const account = 'Paid Lovelace 12345678 today.';
    const both = run(account, [name(5, 22, 0.6, 'organization'), value(14, 22, 'bank_account', 0.9)]);
    assert.deepEqual(shown(account, both.spans), [['Lovelace', 'organization'], ['12345678', 'bank_account']]);
});

test('@lesson a number that holds no digit goes after a name\'s reading of the same words, however sure, where the profile masks such a name; one that holds a digit, or is written in letters, by its score', () => {
    const text = 'HARWELL SAVINGS BANK statement';
    const number = (inDigits: boolean, digit = false): R => ({ ...value(0, 20, 'iban', 0.95, digit), ...(inDigits ? { inDigits } : {}) });
    const bank = name(0, 20, 0.4, 'organization');
    assert.deepEqual(shown(text, run(text, [number(true), bank]).spans), [['HARWELL SAVINGS BANK', 'organization']]);
    // A surface carried there from another place writes it too; the reading alone stays, and beside a name of a part of its words.
    assert.deepEqual(shown(text, run(text, [number(true), name(0, 20, 0.4, 'organization', 'propagated')]).spans), [['HARWELL SAVINGS BANK', 'organization']]);
    assert.deepEqual(shown(text, run(text, [number(true)]).spans), [['HARWELL SAVINGS BANK', 'iban']]);
    assert.deepEqual(shown(text, run(text, [number(true), name(0, 7, 0.4, 'city')]).spans), [['HARWELL SAVINGS BANK', 'iban']]);
    for (const stays of [number(false), number(true, true)]) assert.deepEqual(shown(text, run(text, [stays, bank]).spans), [['HARWELL SAVINGS BANK', 'iban']]);
    // A name the profile leaves in clear, masked for the number's sake alone, writes no tag over it.
    assert.deepEqual(shown(text, run(text, [number(true), { ...bank, released: true }]).spans), [['HARWELL SAVINGS BANK', 'iban']]);
});

test('the model\'s own reading of a stretch goes before another occurrence of a surface it read elsewhere', () => {
    // A propagated occurrence carries its source's score; the model read this occurrence, and its reading writes it (K03, a username read at
    // 0.06 where a person's surface was carried: the username stands).
    const text = 'Quillonne_Marsh joined.';
    const result = run(text, [name(0, 15, 0.97, 'person', 'propagated'), value(0, 15, 'username', 0.06, false)]);
    assert.deepEqual(shown(text, result.spans), [['Quillonne_Marsh', 'username']]);
});

test('among the rules the longest wins, then the more specific: an e-mail over its domain, a card over an amount of the same digits', () => {
    const text = 'x'.repeat(40);
    assert.deepEqual(shown(text, run(text, [rule(0, 20, 'email'), rule(9, 20, 'domain')]).spans), [[text.slice(0, 20), 'email']]);
    assert.deepEqual(shown(text, run(text, [rule(0, 19, 'amount'), rule(0, 19, 'card')]).spans), [[text.slice(0, 19), 'card']]);
    assert.ok(DETECTOR_PRIORITY.email > DETECTOR_PRIORITY.domain && DETECTOR_PRIORITY.card > DETECTOR_PRIORITY.amount);
});

test('@lesson a reading that lost to a winner later dropped comes back: the selection is greedy over the whole set', () => {
    // A routing number [14,24), an amount [14,30), an IBAN [28,47): the IBAN wins and drops the amount; the routing number overlapped only
    // the amount, so it comes back.
    const text = 'x'.repeat(50);
    const result = run(text, [rule(14, 24, 'routing'), rule(14, 30, 'amount'), rule(28, 47, 'iban')]);
    assert.deepEqual(result.spans.map((s) => [s.start, s.end]).filter((s) => s[1] - s[0] > 5), [[14, 24], [28, 47]]);
});

test('an address masked whole goes before the readings it crosses, which keep what it leaves: a person beside a building\'s line', () => {
    // The corpus's test split: the model's organization over "MX A ADEBAYO", a line break and "UNIT" lost to the address that begins at
    // "UNIT"; it keeps the person.
    const text = 'MX A ADEBAYO\nUNIT 20\n130 CENTER HILL\nHARROGATE\nHG1 7NU';
    const address: R = { start: 13, end: text.length, rank: 1, source: 'ner', score: 1, category: 'address', name: false };
    const result = run(text, [name(0, 17, 0.9, 'organization'), address]);
    assert.deepEqual(shown(text, result.spans), [['MX A ADEBAYO', 'organization'], [text.slice(13), 'address']]);
    assert.deepEqual([result.remainders, result.residue], [1, 0]);
});

test('a piece is read by code points: a styled city past a company is kept and masked, never trimmed as punctuation; the residue reads them too', () => {
    // Mathematical bold letters are outside the BMP, two UTF-16 units each: trimmed unit by unit, the piece would go whole as punctuation.
    const bold = String.fromCodePoint(0x1d40b, 0x1d418, 0x1d40e, 0x1d40d);
    const card = `CARD PAYMENT REDWOOD TEXTILES LTD ${bold}`;
    const kept = run(card, [name(0, 33, 0.9, 'organization'), name(13, card.length, 0.8, 'organization')]);
    assert.deepEqual(kept.spans.map((s) => card.slice(s.start, s.end)), ['CARD PAYMENT REDWOOD TEXTILES LTD', bold]);
    assert.deepEqual([kept.remainders, kept.residue], [1, 0]);
    const glued = `Paid Acme Ltd ${String.fromCodePoint(0x1d41b)}x`;
    const lost = run(glued, [name(0, 13, 0.9, 'organization'), name(10, 16, 0.8, 'organization')]);
    assert.deepEqual(lost.spans.map((s) => glued.slice(s.start, s.end)), ['Paid Acme Ltd']);
    assert.deepEqual([lost.remainders, lost.residue], [0, 1]);
});

test('@lesson a loser\'s piece is trimmed, and the residue read, as the fold reads each code point: a piece in circled letters is kept as its NFKC spelling is, and left in clear it is residue; a sign alone is neither', () => {
    // Read as written, the circled piece of a username the person beside it beats is trimmed away whole and stands in clear, and the residue
    // counts none: the measure would miss it too.
    const c = (cp: number) => String.fromCodePoint(cp);
    const circled = (s: string) => [...s].map((ch) => (/[a-z]/.test(ch) ? c(0x24d0 + ch.charCodeAt(0) - 97) : ch)).join('');
    const piece = (loser: R, p: { start: number; end: number }) => ({ ...loser, ...p });
    for (const word of [circled('velt'), 'velt']) {
        const text = `Ask Quenr ${word} for the keys.`;
        const readings = [name(4, 9, 0.95), value(4, 10 + word.length, 'username', 0.9, false)];
        // The person wins "Quenr"; the username keeps the piece after it.
        const kept = choose(text, readings, () => true, piece);
        assert.deepEqual(shown(text, kept.spans), [['Quenr', 'person'], [word, 'username']], word);
        assert.deepEqual([kept.remainders, kept.residue], [1, 0], word);
        // A piece no reading keeps is a letter left in clear: residue.
        const lost = choose(text, readings, () => false, piece);
        assert.deepEqual([lost.remainders, lost.residue], [0, 1], word);
    }
    // The control: a sign NFKC writes with letters is no letter of a piece (pipeline/fold.ts, A SIGN KEEPS ITS PLACE): trimmed away, no residue.
    const signed = `Ask Quenr ${c(0x2122)} for the keys.`;
    const sign = choose(signed, [name(4, 9, 0.95), value(4, 11, 'username', 0.9, false)], () => true, piece);
    assert.deepEqual([sign.remainders, sign.residue], [0, 0]);
});

// ---------------------------------------------------------------- a first form of the same rules, against random readings

/**
 * The same rules, each reading asked of every other: what the precedence must give, reading for reading, on any readings. The cost is the
 * only thing the precedence adds to it (pipeline/readings.ts, THE COST).
 */
function firstForm(text: string, readings: readonly R[]) {
    const LD = /[\p{L}\p{N}]/u;
    const overlap = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;
    const winners: R[] = [];
    for (const r of readings.filter((x) => x.rank < 2).sort(better)) if (!winners.some((w) => overlap(w, r))) winners.push(r);
    const rest = readings.filter((x) => x.rank === 2).sort((a, b) => (a.source === b.source ? 0 : a.source === 'ner' ? -1 : 1)
        || (b.score ?? 0) - (a.score ?? 0) || a.start - b.start || a.end - b.end || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
    const decided = new Set<R>();
    const consider = (r: R): void => {
        if (decided.has(r)) return;
        decided.add(r);
        if (r.name === true || r.digit !== true) {
            const holders = rest.filter((h) => h !== r && h.name === true && h.start <= r.start && h.end >= r.end
                && ((r.inDigits === true && h.released !== true) || h.end - h.start > r.end - r.start));
            for (const h of holders) consider(h);
        }
        if (!winners.some((w) => overlap(w, r))) winners.push(r);
    };
    for (const r of rest) consider(r);
    const losers = readings.filter((r) => !winners.includes(r));
    let pool = losers;
    let remainders = 0;
    for (let round = 0; round < 64 && pool.length > 0; round++) {
        const pieces: R[] = [];
        for (const loser of pool) {
            let at = loser.start;
            const raw: Array<{ start: number; end: number }> = [];
            for (const w of winners.filter((x) => overlap(x, loser)).sort((a, b) => a.start - b.start)) {
                if (w.start > at) raw.push({ start: at, end: w.start });
                at = Math.max(at, w.end);
            }
            if (at < loser.end) raw.push({ start: at, end: loser.end });
            for (const p of raw) {
                let { start, end } = p;
                end = Math.min(end, text.length);
                while (start < end && !LD.test(codePointAt(text, start))) start += Math.max(1, codePointAt(text, start).length);
                while (end > start && !LD.test(codePointBefore(text, end))) end -= Math.max(1, codePointBefore(text, end).length);
                if (end <= start) continue;
                const keeps = loser.name === true ? failedGate(text, { start, end }) === undefined : LD.test(text.slice(start, end));
                if (keeps) pieces.push({ ...loser, start, end });
            }
        }
        if (pieces.length === 0) break;
        const chosen: R[] = [];
        for (const p of [...pieces].sort(better)) if (!winners.some((w) => overlap(w, p)) && !chosen.some((c) => overlap(c, p))) chosen.push(p);
        winners.push(...chosen);
        remainders += chosen.length;
        pool = pieces.filter((p) => !chosen.includes(p));
    }
    const spans = [...winners].sort((a, b) => a.start - b.start);
    let residue = 0;
    for (const loser of losers) {
        for (let i = loser.start; i < Math.min(loser.end, text.length); i += Math.max(1, codePointAt(text, i).length)) {
            if (LD.test(codePointAt(text, i)) && !spans.some((s) => s.start <= i && i < s.end)) {
                residue++;
                break;
            }
        }
    }
    return { spans, dropped: losers.length, remainders, residue };
}

test('@lesson the precedence is its first form\'s, reading for reading, on random readings over random text: overlapping, nested, cut through a pair', () => {
    const prng = new Prng('the precedence by readings against its first form');
    const pick = <T>(list: readonly T[]) => list[prng.next() % list.length]!;
    const units = ['a', 'B', 'c', '7', ' ', ' ', '.', '-', '\n', String.fromCodePoint(0x1d41b), String.fromCodePoint(0x1d7d9), 'and', 'the', 'Ltd'];
    const detectors: readonly DetectorName[] = ['routing', 'email', 'amount', 'iban', 'card', 'domain'];
    const categories = ['person', 'organization', 'city', 'amount', 'username', 'phone', 'iban'];
    let spans = 0;
    let losers = 0;
    let pieces = 0;
    for (let round = 0; round < 3_000; round++) {
        const text = Array.from({ length: 4 + prng.next() % 60 }, () => pick(units)).join('');
        const readings: R[] = Array.from({ length: prng.next() % 14 }, () => {
            const start = prng.next() % text.length;
            const end = Math.min(text.length, start + 1 + prng.next() % 24);
            const kind = prng.next() % 5;
            if (kind === 0) return rule(start, end, pick(detectors));
            if (kind === 1 && prng.next() % 3 === 0) return { start, end, rank: 1 as const, source: 'ner' as const, score: 1, category: 'address', name: false };
            const category = pick(categories);
            const isName = category === 'person' || category === 'organization' || category === 'city';
            const digit = /\p{Nd}/u.test(text.slice(start, end));
            return { start, end, rank: 2 as const, source: prng.next() % 4 === 0 ? 'propagated' as const : 'ner' as const, score: (prng.next() % 5) / 4, category,
                name: isName, digit, ...(category === 'iban' ? { inDigits: true } : {}) };
        });
        // Half the time a name's reading of a number's own words.
        for (const r of readings.filter((x) => x.inDigits === true && prng.next() % 2 === 0)) {
            readings.push({ start: r.start, end: r.end, rank: 2, source: 'ner', score: (prng.next() % 5) / 4, category: 'organization', name: true, digit: false,
                ...(prng.next() % 3 === 0 ? { released: true } : {}) });
        }
        const got = run(text, readings);
        const first = firstForm(text, readings);
        assert.deepEqual(got, first, JSON.stringify({ text, readings }));
        spans += got.spans.length;
        losers += got.dropped;
        pieces += got.remainders;
    }
    assert.ok(spans > 5_000 && losers > 5_000 && pieces > 500, `what the comparison read: ${JSON.stringify({ spans, losers, pieces })}`);
});

test('@lesson a loser\'s piece opens where the caller says, from no further back than what it was cut from: the end of the winner before it', () => {
    // A phone read across a person keeps its number from its "+"; the caller's reader says where (pipeline/modelValues.ts, openingAt).
    const text = 'Call +1 555 0100 Zelra ext';
    const opened = choose(text, [value(5, 26, 'phone', 0.9), name(17, 22, 0.99)], (piece) => /\p{N}/u.test(text.slice(piece.start, piece.end)),
        (loser, piece) => ({ ...loser, ...piece }), (_loser, floor, start) => (text[start - 1] === '+' && start - 1 >= floor ? start - 1 : start));
    assert.deepEqual(shown(text, opened.spans), [['+1 555 0100', 'phone'], ['Zelra', 'person']]);
    // A winner's end bounds the opening: a sign it covers stays its.
    const bounded = choose(text, [value(5, 26, 'phone', 0.9), name(5, 6, 0.99, 'other'), name(17, 22, 0.99)], (piece) => /\p{N}/u.test(text.slice(piece.start, piece.end)),
        (loser, piece) => ({ ...loser, ...piece }), (_loser, floor, start) => (start - 1 >= floor ? start - 1 : start));
    assert.deepEqual(shown(text, bounded.spans), [['+', 'other'], ['1 555 0100', 'phone'], ['Zelra', 'person']]);
});
