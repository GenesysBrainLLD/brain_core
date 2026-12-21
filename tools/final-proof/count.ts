// The final proof's count: for each value an answer should show, what the text its reader reads made of it -- shown as written, shown
// otherwise (in another case), partly shown (a part in clear, the rest a tag), a tag left, a tag withheld, left out, or the ask refused --
// and, for each one not shown, the protection it serves: a reader reads within their key; or none, a defect, with the check that ended
// it. A value stands in a text by its writing, an amount by its number read with its currency, sign and scale, a tag by what the run
// renders it as; and it counts only where a reading of the answer says it gives that value as its answer (readings.ts).

import { parseTags } from '../../packages/gbtag/src/index.ts';
import { HANDLES, NOT_HELD_WORDS } from '../../packages/client/src/rendering.ts';
import { readAmount, unitsAgree, unitStep, type AmountReading } from '../../services/masker/src/compute/amounts.ts';
import { writtenAsMoney } from '../../services/masker/src/detectors/amount.ts';
import type { Expected } from './questions.ts';
import type { Reading } from './readings.ts';

/** What a client gave back for one ask: its refusal, or the text its reader reads -- the answer's, each value in its tag's place. */
export type Read = { readonly refused: { readonly code: string; readonly issue: string | null } | null; readonly text: string };

export type Outcome = 'shown' | 'shown_otherwise' | 'partly_shown' | 'left_out' | 'tag_left' | 'withheld' | 'refused';

/** How a value stands in a text before a reading says whether the answer gives it: an outcome but left out and refused. */
export type Standing = Exclude<Outcome, 'left_out' | 'refused'>;

/** The protection an omission serves where the ask's own conditions make it the reason: the reader's key; else none. */
export type Protection = 'reader_within_key' | 'none';

/**
 * Who asked, as the count reads it: a key whose levels let the clear out, one whose levels mask, a key reading its cone at the cone's
 * default level, the hosted MCP from a host its project approved or from one it does not know.
 */
export type Reach = 'clear' | 'levels_mask' | 'cone_default' | 'host_approved' | 'host_unknown';

/** A text with its typography's variants read as one: white space runs, quotes, apostrophes and dashes. */
const plain = (text: string): string => text.normalize('NFC').replace(/[‘’ʼ]/gu, '\'').replace(/[“”]/gu, '"')
    .replace(/[‐-―−]/gu, '-').replace(/\s+/gu, ' ');

/** Whether `text` holds `form` with nothing of a word or a number joined to it on either side. */
export function standsIn(text: string, form: string): boolean {
    for (let at = text.indexOf(form); at !== -1; at = text.indexOf(form, at + 1)) {
        const before = text.slice(0, at).at(-1) ?? ' ';
        const after = text.at(at + form.length) ?? ' ';
        if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return true;
    }
    return false;
}

/** Each tag and each handle of a text, in order, with where it is: what a reader reads as a tag, never as words. */
function spansOf(text: string): Array<{ readonly start: number; readonly end: number; readonly text: string; readonly pending: boolean }> {
    return [
        ...parseTags(text).map((tag) => ({ start: tag.start, end: tag.end, text: text.slice(tag.start, tag.end), pending: tag.kind === 'pending' })),
        ...[...text.matchAll(HANDLES)].map((m) => ({ start: m.index, end: m.index + m[0].length, text: m[0], pending: false })),
    ].sort((a, b) => a.start - b.start);
}

/** A text with each of its tags and handles a space: the words its reader reads in clear, none of a tag's letters or digits. */
function inClear(text: string): string {
    let out = '';
    let from = 0;
    for (const span of spansOf(text)) {
        out += `${text.slice(from, span.start)} `;
        from = span.end;
    }
    return out + text.slice(from);
}

/** The readings of an expected amount's writings, each as the masking's reader of amounts reads it whole: what an answer's must equal. */
const readingsOf = (expected: Expected): AmountReading[] => [expected.value, ...expected.forms].map(readAmount).filter((reading) => reading.read);

/**
 * Whether an amount written is `expected`: one of its writings' numbers, sign and scale applied, to the fifteen significant digits a double
 * holds of a decimal writing; and its currency however written (unitsAgree: £ and GBP) -- any but `%` where the value's own writing names
 * none, else that one, written; a source's rendering (`rendered`) of none meets a currency, its column's or its page's.
 */
function amountOf(expected: Expected, rendered: boolean): (written: WrittenAmount) => boolean {
    const readings = readingsOf(expected);
    const own = readAmount(expected.value).unit;
    // A count of a word is a value's only where the value is a count too: none of its writings names a unit or is written as money.
    const count = [expected.value, ...expected.forms].every((writing) => readAmount(writing).unit === '' && !writtenAsMoney(writing));
    const unit = (written: string): boolean => (own === '' ? written !== '%'
        : written === '' ? rendered && own !== '%' : unitsAgree(unitStep(own), unitStep(written)) === 1);
    return (written) => written.read && (!written.counts || count) && unit(written.unit)
        && readings.some((reading) => reading.value.toPrecision(15) === written.value.toPrecision(15));
}

/**
 * The words after a number that count nothing: a verb, an article, a preposition, a conjunction, a sum's own word ("The refund of 300 was paid",
 * "300 to the landlord", "300 net"); a number before one is no count.
 */
const COUNTS_NOTHING: ReadonlySet<string> = new Set(['a', 'an', 'the', 'is', 'was', 'were', 'are', 'be', 'been', 'has', 'have', 'had', 'will', 'would', 'shall',
    'should', 'can', 'could', 'may', 'might', 'must', 'do', 'does', 'did', 'and', 'or', 'but', 'nor', 'so', 'to', 'in', 'on', 'at', 'by', 'for', 'from',
    'of', 'with', 'as', 'per', 'into', 'via', 'than', 'then', 'that', 'which', 'paid', 'received', 'owed', 'due', 'plus', 'minus', 'net', 'gross', 'each',
    'only', 'back', 'now', 'today', 'when', 'while', 'after', 'before', 'since', 'until']);
/** An amount a text writes, as read; `counts` where it is a plain number that a word follows on its line, a count of that word (amountsIn). */
export type WrittenAmount = AmountReading & { readonly counts: boolean };

/** The currency a word or two name as the reader of amounts reads one after a number ("GBP", "£", "pounds"); null where they name none. */
function currencyNamed(words: string): string | null {
    const reading = readAmount(`1 ${words}`);
    return reading.read && reading.unit !== '' && reading.unit !== '%' ? reading.unit : null;
}

/**
 * Each amount a text writes, read whole: a number with what stands right beside it while the reader of amounts still reads it -- a sign
 * or a currency before, a magnitude, a currency, `%` or a statement's mark after --, so that «25 euros» is no 25 pounds, «3 months» no
 * 3%, and «£120» no «−£120»; in prose (not `rendered`), as its sentence writes it besides.
 */
export function amountsIn(text: string, rendered = false): WrittenAmount[] {
    const tokens = [...text.matchAll(/\p{Nd}(?:[\p{Nd}.,]*\p{Nd})?|\p{L}+|[^\s\p{L}\p{Nd}]/gu)]
        .map((m) => ({ start: m.index, end: m.index + m[0].length, text: m[0], number: /^\p{Nd}/u.test(m[0]), word: /^\p{L}/u.test(m[0]) }));
    const runs: Array<{ readonly at: number; readonly first: number; readonly last: number; readonly reading: AmountReading }> = [];
    for (let k = 0; k < tokens.length; k++) {
        if (!tokens[k]!.number) continue;
        // The widest run of tokens around the number that the reader reads as one amount, three on each side at the most.
        let best = { first: k, last: k, reading: readAmount(text.slice(tokens[k]!.start, tokens[k]!.end)) };
        for (let first = Math.max(0, k - 3); first <= k; first++) {
            for (let last = Math.min(tokens.length - 1, k + 3); last >= k; last--) {
                if (last - first <= best.last - best.first) continue;
                const reading = readAmount(text.slice(tokens[first]!.start, tokens[last]!.end));
                if (reading.read) best = { first, last, reading };
            }
        }
        runs.push({ at: k, ...best });
        k = best.last;
    }
    const taken = new Set(runs.flatMap((run) => Array.from({ length: run.last - run.first + 1 }, (_, i) => run.first + i)));
    const lineBetween = (a: number, b: number) => a < 0 || b >= tokens.length || text.slice(tokens[a]!.end, tokens[b]!.start).includes('\n');
    const ends = (i: number) => /^[.!?;]$/u.test(tokens[i]!.text) && !/\S/u.test(text.charAt(tokens[i]!.end));
    // The currency a run's sentence names on one side of it, words between: none past the sentence's end, a line's or another number.
    const named = (from: number, step: 1 | -1): string | null => {
        for (let i = from; i >= 0 && i < tokens.length && !taken.has(i) && !lineBetween(i - (step === 1 ? 1 : 0), i + (step === 1 ? 0 : 1)) && !ends(i); i += step) {
            const unit = currencyNamed(tokens[i]!.text) ?? (tokens[i + 1]?.word === true ? currencyNamed(`${tokens[i]!.text} ${tokens[i + 1]!.text}`) : null);
            if (unit !== null) return unit;
        }
        return null;
    };
    return runs.map(({ at, first, last, reading: whole }) => {
        let reading = whole;
        // In prose, brackets around a sum are an aside: a negative is an account's, in a row of cells or a source's own writing (`rendered`).
        const line = text.slice(text.lastIndexOf('\n', tokens[first]!.start) + 1, (text.indexOf('\n', tokens[last]!.end) + 1 || text.length + 1) - 1);
        if (!rendered && tokens[first]!.text === '(' && tokens[last]!.text === ')' && !/\t| \| /u.test(line)) reading = readAmount(text.slice(tokens[first + 1]!.start, tokens[last - 1]!.end));
        const wordAfter = tokens[last + 1]?.word === true && !lineBetween(last, last + 1);
        // A sum of no currency takes the one its sentence names after it, or before it where no word follows it: «318,507 (GBP)», «in GBP: 318,507».
        const unit = rendered || !reading.read || reading.unit !== '' ? null : named(last + 1, 1) ?? (wordAfter ? null : named(first - 1, -1));
        if (unit !== null) reading = { ...reading, unit };
        const counted = wordAfter && !COUNTS_NOTHING.has(tokens[last + 1]!.text.toLowerCase());
        return { ...reading, counts: reading.unit === '' && counted && !writtenAsMoney(tokens[at]!.text) };
    });
}

/**
 * Whether `read` shows the value `expected`: one of its writings as it stands, case and all, or, of an amount, an amount the text writes
 * that is it (amountOf) -- the words its reader reads, never a digit of a tag. An amount's writing the reader of amounts reads stands only
 * so; one it does not read -- a number in words, a quantity's -- stands as written. `rendered`: `read` a source's writing a tag renders.
 */
export function showsValue(expected: Expected, read: string, fold = false, rendered = false): boolean {
    const clear = inClear(read);
    const seen = fold ? plain(clear).toLowerCase() : plain(clear);
    const forms = [expected.value, ...expected.forms].filter((form) => expected.kind !== 'amount' || !readAmount(form).read)
        .map((form) => (fold ? plain(form).toLowerCase() : plain(form))).filter((form) => form !== '');
    if (forms.some((form) => standsIn(seen, form))) return true;
    return expected.kind === 'amount' && amountsIn(clear, rendered).some(amountOf(expected, rendered));
}

/** The writings a run's replies render each tag by, as a reader in clear reads them: what each tag stands for. */
export type Writings = ReadonlyMap<string, ReadonlySet<string>>;

/** Each tag beside its value in `replies`, the answer's and every row's: the writings a run renders it by. */
export function writingsOf(replies: Iterable<unknown>): Writings {
    const out = new Map<string, Set<string>>();
    const take = (list: unknown) => {
        if (!Array.isArray(list)) return;
        for (const v of list as Array<{ readonly tag?: unknown; readonly value?: unknown } | null>) {
            if (typeof v?.tag !== 'string' || typeof v.value !== 'string' || !/[\p{L}\p{N}]/u.test(v.value)) continue;
            out.set(v.tag, (out.get(v.tag) ?? new Set()).add(v.value));
        }
    };
    for (const reply of replies) {
        const r = (reply ?? {}) as { readonly answer?: { readonly values?: unknown }; readonly data?: unknown };
        take(r.answer?.values);
        if (Array.isArray(r.data)) {
            for (const row of r.data as Array<{ readonly values?: unknown; readonly briefValues?: unknown } | null>) {
                take(row?.values);
                take(row?.briefValues);
            }
        }
    }
    return out;
}

/**
 * Whether a tag's writing shows `expected`: one of its writings standing in it, or, of an amount, the amount it is, as its source wrote it
 * -- of no currency in a column that names one ("318507" for "£318,507"), never a number of something else ("3 months" for "3%").
 */
const writingShows = (expected: Expected, writing: string): boolean => showsValue(expected, writing, false, true);

/** The words and numbers of a text, each whole: what a value is read by, a word at a time. */
const wordsOf = (text: string): string[] => [...plain(text).matchAll(/[\p{L}\p{N}]+/gu)].map((m) => m[0]);

/** What a reader reads, in order: each word in clear, and each tag, the words of no rendering after it aside. */
type Item = { readonly word: string } | { readonly tag: string; readonly end: number };

function itemsOf(text: string): Item[] {
    const items: Item[] = [];
    let from = 0;
    for (const span of spansOf(text)) {
        for (const word of wordsOf(text.slice(from, span.start))) items.push({ word });
        items.push({ tag: span.text, end: span.end });
        from = text.startsWith(` ${NOT_HELD_WORDS}`, span.end) ? span.end + NOT_HELD_WORDS.length + 1 : span.end;
    }
    for (const word of wordsOf(text.slice(from))) items.push({ word });
    return items;
}

/**
 * The occurrence of a value the masking cut, in one place: items one after another that write the value's words in their order, each a
 * word in clear or a tag whose writing is a run of them -- never words of tags apart, nor one beside none of the value's other words.
 */
function cutOccurrence(words: readonly string[], items: readonly Item[], writings: Writings): Item[] | null {
    const runOf = (tag: string, from: number): number[] => [...(writings.get(tag) ?? [])].map(wordsOf)
        .filter((run) => run.length > 0 && run.every((word, i) => words[from + i] === word)).map((run) => run.length);
    for (let start = 0; start < items.length; start++) {
        const matched: Item[] = [];
        let at = 0;
        for (let i = start; i < items.length && at < words.length; i++) {
            const item = items[i]!;
            const step = 'word' in item ? (item.word === words[at] ? 1 : 0) : Math.max(0, ...runOf(item.tag, at));
            if (step === 0) break;
            matched.push(item);
            at += step;
        }
        if (at === words.length && matched.some((item) => 'tag' in item)) return matched;
    }
    return null;
}

/**
 * How `expected` stands in a read text, or null where it does not: in clear, as written or in another case; else by a tag a writing of
 * which shows it -- whatever family the masking typed it under --, withheld where the words of no rendering follow it; else, of a value
 * the masking cut, by one occurrence that writes its words in order, partly shown where a part is in clear -- an amount's in two items.
 */
export function standing(expected: Expected, text: string, writings: Writings = new Map()): Standing | null {
    if (showsValue(expected, text)) return 'shown';
    if (showsValue(expected, text, true)) return 'shown_otherwise';
    const tags = spansOf(text).filter((span) => !span.pending && !span.text.startsWith('[RESULT_'));
    const whole = tags.filter((tag) => [...(writings.get(tag.text) ?? [])].some((writing) => writingShows(expected, writing)));
    const held = (end: number) => text.startsWith(` ${NOT_HELD_WORDS}`, end);
    if (whole.length > 0) return whole.some((tag) => held(tag.end)) ? 'withheld' : 'tag_left';
    const items = itemsOf(text);
    for (const form of [expected.value, ...expected.forms]) {
        const words = wordsOf(form);
        if (words.length < 2) continue;
        const occurrence = cutOccurrence(words, items, writings);
        // An amount in one tag is no cut: its writing's reading tells it (writingShows), never its digits' groups.
        if (occurrence === null || (expected.kind === 'amount' && occurrence.length === 1)) continue;
        if (occurrence.some((item) => 'word' in item)) return 'partly_shown';
        return occurrence.some((item) => 'tag' in item && held(item.end)) ? 'withheld' : 'tag_left';
    }
    return null;
}

/**
 * What one read text made of one value it should show: refused; left out where it does not stand, or where the reading of the answer
 * says it does not give that value as its answer; else how it stands. A value that stands with no reading is refused to be counted.
 */
export function outcomeOf(expected: Expected, read: Read, writings: Writings, reading: (standing: Standing) => Reading): Outcome {
    if (read.refused !== null) return 'refused';
    const stands = standing(expected, read.text, writings);
    if (stands === null) return 'left_out';
    return reading(stands) === 'given' ? stands : 'left_out';
}

/** Whether a reach lets a family's value out to its reader: the clear's keys and an approved host's alone. */
export const readsTheClear = (reach: Reach): boolean => reach === 'clear' || reach === 'host_approved';

/**
 * The protection a value not shown serves, by the ask's own conditions: a tag or the words of no rendering where the reach lets no
 * value out is the reader's key's; anything else none. No comparison of two calls to the model is a protection's cause.
 */
export function protectionOf(outcome: Exclude<Outcome, 'shown'>, reach: Reach): Protection {
    return (outcome === 'tag_left' || outcome === 'withheld') && !readsTheClear(reach) ? 'reader_within_key' : 'none';
}

/**
 * The tags and handles a read text still holds where its reader may read their values: what a readable answer never shows. A pending
 * tag, of a person no identity holds yet, has no value to read.
 */
export function tagsLeft(read: Read, reach: Reach): number {
    if (read.refused !== null || !readsTheClear(reach)) return 0;
    return spansOf(read.text).filter((span) => !span.pending && !read.text.startsWith(` ${NOT_HELD_WORDS}`, span.end)).length;
}

/**
 * Whether an ask reads right, as a person reads its answer: not refused, no tag or handle left where its reader may read the value, and
 * every value it should show given and shown as written, a date's as much as a name's or an amount's.
 */
export function readsRight(read: Read, reach: Reach, outcomes: ReadonlyArray<{ readonly outcome: Outcome }>): boolean {
    return read.refused === null && tagsLeft(read, reach) === 0 && outcomes.every(({ outcome }) => outcome === 'shown');
}
