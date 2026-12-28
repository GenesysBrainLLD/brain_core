// An amount read as a number, for a computation (calls/compute.ts) and the comparison of a question's amounts with the rows' (calls/completion.ts,
// amountsFound): a Tier 3 value is stored as it was written -- "$1,250.75", "(1,234)", "£2.5 million", "300 pounds", "100p", "CHF 7'318.42",
// "12%", "12.50 CR", in any script's digits --, and its reader takes one number written whole, a sign, a scale and a unit, by the tables the
// rules read a sum by (detectors/amount.ts), so that each writing the rules hold as an amount it reads. Its number is the decimal it writes,
// its scale moving the point, so that two writings of one value read one double. A surface it cannot read so -- no number, two numbers, a
// word it does not know -- is unread: a value the result leaves out and counts, never an error, so that what a computation answers never
// depends on how a value was written. Nothing here logs: a value never leaves the masker but sealed.

import { CURRENCY_CODES, UNITS, unitPlace } from '../../../../packages/seal/src/units.ts';
import { AMOUNT_SCALES, CURRENCY_SIGNS, CURRENCY_WORDS, DOLLAR_COUNTRIES, LOWER_CASE_CODES, MINUS_SIGNS, NEGATIVE_BRACKETS, NUMBER_MARK, PENNY, RAISED_POINT, RATE_SHORT_FORMS, STATEMENT_MARKS } from '../detectors/amount.ts';
import { COMPACT_SCALES } from '../detectors/cldrTables.ts';
import { readDigits, SPACE } from '../detectors/separators.ts';

/**
 * A value as read: whether it was, its number, its sign and magnitude applied, and its unit -- '' for none, `%`, a currency's code, or a
 * sign that names several --; one not read 0 and none, every reading of one shape.
 */
export type AmountReading = { readonly read: boolean; readonly value: number; readonly unit: string };

// Of one shape with a read one, so not frozen: a computation reads a reading of another shape by a step the shape decides.
export const UNREAD: AmountReading = { read: false, value: 0, unit: '' };

/** A table's writings, the longest first, as one pattern read at a place, what follows them given. */
const alternatives = (writings: readonly string[]): string =>
    [...writings].sort((a, b) => b.length - a.length).map((w) => w.replace(/[\\^$.*+?()[\]{}|]/gu, '\\$&')).join('|');
const sticky = (writings: readonly string[], after: string): RegExp => new RegExp(`(?:${alternatives(writings)})${after}`, 'uy');
/** The power of ten a table's multiplier is, which moves a number's point. */
const powerOf = (by: number): number => Math.round(Math.log10(by));

const SIGN = sticky(CURRENCY_SIGNS.map(([sign]) => sign), '');
const SIGN_UNIT: ReadonlyMap<string, string> = new Map(CURRENCY_SIGNS);
/** A scale, a word of its own, and its power. */
const SCALE = sticky(AMOUNT_SCALES.map(([scale]) => scale), String.raw`(?![\p{L}\p{N}])`);
const SCALE_POWER: ReadonlyMap<string, number> = new Map(AMOUNT_SCALES.map(([scale, by]) => [scale, powerOf(by)]));
/** A currency's word, a country's dollar before it at most, and its unit and power. */
const WORD = new RegExp(String.raw`(?:(${alternatives(DOLLAR_COUNTRIES.map(([country]) => country))}) )?(${alternatives(CURRENCY_WORDS.map(([word]) => word))})(?![\p{L}])`, 'uy');
const WORD_OF: ReadonlyMap<string, { readonly unit: string; readonly power: number }> = new Map(CURRENCY_WORDS.map(([word, unit, by]) => [word, { unit, power: powerOf(by) }]));
const COUNTRY: ReadonlyMap<string, string> = new Map(DOLLAR_COUNTRIES);
/** A penny's letter glued after a number, and its power. */
const PENNY_AFTER = sticky([PENNY[0]], String.raw`(?![\p{L}\p{N}])`);
const PENNY_POWER = powerOf(PENNY[2]);
/** A rate's short form that ends a sum, glued on or not ("\u00a31,200pcm"): what the sum is paid by, no part of its value. */
const RATE_AT_THE_END = sticky(RATE_SHORT_FORMS, '$');
/** A number's writing: groups of digits, one of the detectors' marks between each two (NUMBER_MARK). */
const NUMBER = new RegExp(String.raw`\d+(?:${NUMBER_MARK}\d+)*`, 'uy');
const MARK = new RegExp(NUMBER_MARK, 'u');
const LETTERS = /\p{L}+/uy;
/** The currencies of ISO 4217 by their code in capitals, and the codes the rules read in lower case: each its code. */
const CODES: ReadonlyMap<string, string> = new Map([...CURRENCY_CODES.map((code) => [code, code] as const), ...LOWER_CASE_CODES.map((code) => [code, code.toUpperCase()] as const)]);
/** A statement's marks after a sum (detectors/amount.ts): a credit's keeps its sign, a debit's or an overdraft's makes it negative. */
const MARKS: ReadonlyMap<string, boolean> = new Map(STATEMENT_MARKS);
/** The marks a language's compact scale writes too, as written ("Cr", en-IN's crore; "D", Hausa's thousand): a sign or a scale, unread. */
const MARKS_AS_SCALES: ReadonlySet<string> = new Set(STATEMENT_MARKS.map(([mark]) => mark).filter((mark) => COMPACT_SCALES.includes(mark)));
const MINUS: ReadonlySet<string> = new Set(MINUS_SIGNS);
/** White space and every separator the rules read between a value's parts, one space to the reader. */
const SPACES = new RegExp(String.raw`(?:\s|${SPACE})+`, 'gu');

/** The surface cut in tokens: a number's writing; a currency -- its sign or code, or its word with its power --, a scale, a statement's mark, a minus, a bracket, `%`. */
type Token =
    | { readonly kind: 'number'; readonly written: string }
    | { readonly kind: 'unit'; readonly unit: string }
    | { readonly kind: 'word'; readonly unit: string; readonly power: number }
    | { readonly kind: 'scale'; readonly power: number }
    | { readonly kind: 'mark'; readonly negative: boolean }
    | { readonly kind: 'minus'; readonly printed: boolean }
    | { readonly kind: 'open' | 'close' | 'percent' };

/** The tokens of a surface, or null where it writes anything else: a word no table holds, a country's dollar no word's unit agrees with. */
function tokens(text: string): Token[] | null {
    const out: Token[] = [];
    const at = (pattern: RegExp, i: number): RegExpExecArray | null => {
        pattern.lastIndex = i;
        return pattern.exec(text);
    };
    for (let i = 0; i < text.length;) {
        const ch = text[i] as string;
        if (ch === ' ') {
            i += 1;
            continue;
        }
        const number = at(NUMBER, i)?.[0];
        if (number !== undefined) {
            out.push({ kind: 'number', written: number });
            i += number.length;
            if (at(RATE_AT_THE_END, i) !== null) break;
            // A penny's letter is one glued to its number alone: "3 p.m." is no sum.
            const penny = at(PENNY_AFTER, i)?.[0];
            if (penny !== undefined) {
                out.push({ kind: 'word', unit: PENNY[1], power: PENNY_POWER });
                i += penny.length;
            }
            continue;
        }
        if (out.some((t) => t.kind === 'number') && at(RATE_AT_THE_END, i) !== null) break;
        // A sign spelled with letters ("US$") is a sign before it is a word.
        const sign = at(SIGN, i)?.[0];
        const scale = sign === undefined ? at(SCALE, i)?.[0] : undefined;
        const word = sign === undefined && scale === undefined ? at(WORD, i) : null;
        const letters = sign === undefined && scale === undefined && word === null ? at(LETTERS, i)?.[0] : undefined;
        if (sign !== undefined) out.push({ kind: 'unit', unit: SIGN_UNIT.get(sign) as string });
        else if (scale !== undefined) out.push({ kind: 'scale', power: SCALE_POWER.get(scale) as number });
        else if (word !== null) {
            const its = WORD_OF.get(word[2] as string)!;
            const unit = word[1] === undefined ? its.unit : combinedUnit([unitStep(COUNTRY.get(word[1]) as string), unitStep(its.unit)]);
            if (unit === null) return null;
            out.push({ kind: 'word', unit, power: its.power });
        } else if (letters !== undefined) {
            const code = CODES.get(letters);
            const mark = MARKS.get(letters);
            if (code !== undefined) out.push({ kind: 'unit', unit: code });
            else if (mark !== undefined) {
                if (MARKS_AS_SCALES.has(letters)) return null;
                out.push({ kind: 'mark', negative: mark });
                // A mark's dot, as a statement prints one ("3,275.40 Dr.").
                if (text[i + letters.length] === '.') i++;
            } else return null;
        } else if (MINUS.has(ch)) out.push({ kind: 'minus', printed: ch === '-' });
        else if (ch === NEGATIVE_BRACKETS[0] || ch === NEGATIVE_BRACKETS[1]) out.push({ kind: ch === NEGATIVE_BRACKETS[0] ? 'open' : 'close' });
        else if (ch === '%') out.push({ kind: 'percent' });
        else return null;
        i += sign?.length ?? scale?.length ?? word?.[0].length ?? letters?.length ?? 1;
    }
    return out;
}

/**
 * Whether the groups a mark parts are an integer's: in threes after one to three digits, the first no zero; or, by a comma, in lakhs --
 * one or two digits, twos, then three ("12,00,000").
 */
function grouped(groups: readonly string[], mark: string): boolean {
    const [first, ...rest] = groups as readonly [string, ...string[]];
    if (first.length > 3 || first.startsWith('0')) return false;
    if (rest.every((group) => group.length === 3)) return true;
    return mark === ',' && first.length <= 2 && rest.length >= 2 && rest.at(-1)!.length === 3 && rest.slice(0, -1).every((group) => group.length === 2);
}

/**
 * The decimal a number's writing holds by its marks: one throughout groups an integer (grouped); a point, raised or not, or a comma of its own,
 * last, parts the decimals. One mark alone: a comma the thousands' where it groups, else the decimals' beside a unit or a scale ("€95,00"); a
 * point the decimals', as English reads it, but before three digits beside a currency of no scale ("€1.000"), Europe's thousands: neither.
 */
function decimalOf(written: string, beside: boolean, money: boolean): string | null {
    const groups = written.split(MARK);
    if (groups.length === 1) return written;
    const marks: string[] = [];
    for (let at = 0, g = 0; g < groups.length - 1; g++) {
        at += (groups[g] as string).length;
        marks.push(written[at] as string);
        at += 1;
    }
    const last = marks.at(-1) as string;
    const tail = groups.at(-1) as string;
    if (marks.length === 1) {
        if (last === '.' || last === RAISED_POINT) return money && tail.length === 3 ? null : `${groups[0]}.${tail}`;
        if (grouped(groups, last)) return groups.join('');
        return last === ',' && beside ? `${groups[0]}.${tail}` : null;
    }
    const head = groups.slice(0, -1);
    const others = new Set(marks.slice(0, -1));
    if ((last === '.' || last === RAISED_POINT || last === ',') && others.size === 1 && !others.has(last) && grouped(head, marks[0] as string)) return `${head.join('')}.${tail}`;
    return new Set(marks).size === 1 && grouped(groups, last) ? groups.join('') : null;
}

/** The currencies `$` writes, and those `¥` writes: a code among them makes the sign precise. */
const DOLLARS: ReadonlySet<string> = new Set(['USD', 'CAD', 'AUD', 'NZD', 'HKD', 'SGD', 'TWD', 'MXN', 'BSD', 'BBD', 'BZD', 'BMD', 'BND', 'KYD',
    'FJD', 'GYD', 'JMD', 'LRD', 'NAD', 'SBD', 'SRD', 'TTD', 'XCD', 'ARS', 'CLP', 'COP', 'CUP', 'DOP', 'UYU']);
const YEN: ReadonlySet<string> = new Set(['JPY', 'CNY']);

/** Whether a sign that names several currencies names this code. */
const names = (sign: string, code: string): boolean => (sign === '$' && DOLLARS.has(code)) || (sign === '¥' && YEN.has(code));

/** The unit of values so far, `held`, and one more: the same where it writes none or the same; it where none was held or it makes `held` precise. */
function nextUnit(held: string, unit: string): string | null {
    if (unit === '' || unit === held) return held;
    if (held === '' || names(held, unit)) return unit;
    return names(unit, held) ? held : null;
}

/** Past every unit's place in UNITS: two units that do not agree, or a text that is no unit. */
export const CONFLICT = UNITS.length;
const WIDTH = UNITS.length + 1;
/** nextUnit as a table, by the places of the unit held and of the next: every step one read, whatever the units. */
const STEPS = new Uint16Array(WIDTH * WIDTH).fill(CONFLICT);
UNITS.forEach((held, h) => UNITS.forEach((unit, u) => {
    const next = nextUnit(held, unit);
    STEPS[h * WIDTH + u] = next === null ? CONFLICT : unitPlace(next);
}));
/** Each step's unit: its text in UNITS, null at CONFLICT. */
const UNIT_OF: readonly (string | null)[] = Object.freeze([...UNITS, null]);

/** A unit's place as the table steps by it: its place in UNITS, or CONFLICT for a text that is none of them, -1 moved there by its sign bit. */
export function unitStep(unit: string): number {
    const place = unitPlace(unit);
    return place + (place >>> 31) * (CONFLICT + 1);
}

/** The step of a percent, a change's unit. */
export const PERCENT = unitStep('%');

/** 1 where two units, by their steps (unitStep), agree -- combinedUnit of the two is no null --, 0 where not. */
export const unitsAgree = (a: number, b: number): number => +(STEPS[(STEPS[a] as number) * WIDTH + b] !== CONFLICT);

/** The step of values taken together, by their steps: none's, 0, where none writes one, CONFLICT where two do not agree. One read a unit. */
export function combinedStep(steps: ArrayLike<number>): number {
    let held = 0;
    for (let at = 0; at < steps.length; at++) held = STEPS[held * WIDTH + (steps[at] as number)] as number;
    return held;
}

/** A step's unit, by one read of a table: its text, null at CONFLICT. */
export const unitOfStep = (step: number): string | null => UNIT_OF[step] as string | null;

/** 1 where the units of values taken together agree, combinedUnit no null, 0 where not. */
export const agreeing = (steps: ArrayLike<number>): number => +(combinedStep(steps) !== CONFLICT);

/**
 * Whether two amounts read are one value: both read, one number -- the decimal each writes, compared as a computation's `eq` compares two
 * (evaluate.ts) -- and units that meet: the same; a sign that names several and a code it names; a currency on one side alone, either side.
 * A percentage meets a percentage alone: a number of no unit is none.
 */
export function sameAmount(a: AmountReading, b: AmountReading): boolean {
    return a.read && b.read && a.value === b.value && (a.unit === b.unit || (a.unit !== '%' && b.unit !== '%' && unitsAgree(unitStep(a.unit), unitStep(b.unit)) === 1));
}

/**
 * The one unit of values taken together, by their steps (unitStep): '' where none writes one; the unit they write, a code making `$` or `¥`
 * precise; null where two currencies, `%` and a currency, or a sign and a code it does not name meet -- a computation across them is
 * undefined.
 */
export function combinedUnit(steps: ArrayLike<number>): string | null {
    return unitOfStep(combinedStep(steps));
}

/**
 * A stored amount read: one number written whole, a minus (one) -- of any writing before it, a print's hyphen after it -- or brackets
 * around the number or the whole, or a debit's mark, negative; a scale after it; a currency's sign or code before it, or after it its sign,
 * its code or its word, or `%`. Its digits in any script (readDigits, after NFKC); its value the decimal it writes, powers moving its point.
 */
export function readAmount(surface: string): AmountReading {
    const all = tokens(readDigits(surface.normalize('NFKC')).replace(SPACES, ' ').trim());
    if (all === null) return UNREAD;
    // Brackets: none, or one pair around the number (with what writes it), the whole value or a part of it.
    const opens = all.filter((t) => t.kind === 'open').length;
    const closes = all.filter((t) => t.kind === 'close').length;
    if (opens !== closes || opens > 1) return UNREAD;
    const at = (kind: Token['kind']) => all.findIndex((t) => t.kind === kind);
    const numbers = all.filter((t) => t.kind === 'number');
    if (numbers.length !== 1) return UNREAD;
    const where = at('number');
    if (opens === 1 && !(at('open') < where && at('close') > where)) return UNREAD;
    const rest = all.filter((t) => t.kind !== 'open' && t.kind !== 'close');
    const n = rest.findIndex((t) => t.kind === 'number');
    let negative = opens === 1;
    let minuses = 0;
    // Before the number: a minus and a currency's sign or code, in either order, each once.
    let before: string | null = null;
    for (const t of rest.slice(0, n)) {
        if (t.kind === 'minus') minuses += 1;
        else if (before === null && t.kind === 'unit') before = t.unit;
        else return UNREAD;
    }
    // After it: a scale, then a currency's sign, code or word, or `%`, then a statement's minus as its print writes it ("5.00-"), or its mark.
    const after = rest.slice(n + 1);
    let k = 0;
    let power = 0;
    const scale = after[k];
    if (scale?.kind === 'scale') {
        power += scale.power;
        k += 1;
    }
    let unitAfter: string | null = null;
    let percent = false;
    const next = after[k];
    if (next?.kind === 'percent') percent = true;
    else if (next?.kind === 'unit' || next?.kind === 'word') {
        unitAfter = next.unit;
        power += next.kind === 'word' ? next.power : 0;
    }
    if (percent || unitAfter !== null) k += 1;
    for (; k < after.length; k++) {
        const t = after[k] as Token;
        if (t.kind === 'minus' && t.printed) minuses += 1;
        else if (t.kind === 'mark' && k === after.length - 1) negative ||= t.negative;
        else return UNREAD;
    }
    if (minuses > 1) return UNREAD;
    negative ||= minuses === 1;
    const unit = combinedUnit([unitStep(before ?? ''), unitStep(unitAfter ?? '')]);
    if (unit === null || (percent && unit !== '')) return UNREAD;
    const written = (numbers[0] as Extract<Token, { kind: 'number' }>).written;
    const scaled = scale?.kind === 'scale';
    const decimal = decimalOf(written, before !== null || unitAfter !== null || percent || scaled, (before !== null || unitAfter !== null) && !scaled);
    if (decimal === null) return UNREAD;
    const value = Number(`${decimal}e${power}`);
    if (!Number.isFinite(value)) return UNREAD;
    return { read: true, value: negative && value !== 0 ? -value : value, unit: percent ? '%' : unit };
}

/** From a surface's first digit to its last, whatever its script: a number's writing, its marks with it. */
const NUMBER_WRITTEN = /\p{N}(?:.*\p{N})?/su;

/**
 * The number a percentage writes, as it stands in the surface: "4.5" of "4.5%", of "(4.5 %)" and of "-4.5%"; null where the surface is no
 * percentage as readAmount reads one. A percent sign is no word's, so a text's words show a percentage by its number alone.
 */
export const percentNumber = (surface: string): string | null => (readAmount(surface).unit === '%' ? NUMBER_WRITTEN.exec(surface)![0] : null);
