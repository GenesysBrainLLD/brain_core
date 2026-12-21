// The payment card: redacted to its last four digits, never an identity, so that two cards sharing their last four are two values and
// nothing keeps a number whole: the detector hands on the last four alone, no canonical, nothing to register. A card is 13 to 19 digits,
// compact or in groups, that pass Luhn's check and open with a range a scheme issues (Visa, Mastercard, American Express, Discover, Diners
// Club, JCB, UnionPay, Maestro), its groups joined by one separator character throughout: a space of any kind a pasted text writes
// (separators.ts), a hyphen, an en dash or a dot. Two spaces, or a hyphen with spaces around it, are a table's cells, a card read over them
// two of a client's cells; without Luhn's check a German mobile in international form, thirteen digits from 4, would read as a Visa,
// redacted for good. A minus no digit precedes is a sign, the card after it read. No digit of a card is logged: a hook of the central
// logger would count cards.

import { SPACE } from './separators.ts';
import type { DetectorSpan } from './types.ts';
import { luhnValid } from './checksums.ts';

/** The issuers' ranges and lengths, the first digits read as a number of as many digits as each range is written with. */
const SCHEMES: ReadonlyArray<{ readonly from: number; readonly to: number; readonly lengths: readonly number[] }> = [
    { from: 4, to: 4, lengths: [13, 16, 19] },                    // Visa
    { from: 51, to: 55, lengths: [16] },                          // Mastercard
    { from: 2221, to: 2720, lengths: [16] },                      // Mastercard's 2-series
    { from: 34, to: 34, lengths: [15] }, { from: 37, to: 37, lengths: [15] }, // American Express
    { from: 6011, to: 6011, lengths: [16, 17, 18, 19] },          // Discover
    { from: 644, to: 649, lengths: [16, 17, 18, 19] },
    { from: 65, to: 65, lengths: [16, 17, 18, 19] },
    { from: 300, to: 305, lengths: [14, 15, 16, 17, 18, 19] },    // Diners Club
    { from: 36, to: 36, lengths: [14, 15, 16, 17, 18, 19] },
    { from: 38, to: 39, lengths: [14, 15, 16, 17, 18, 19] },
    { from: 3528, to: 3589, lengths: [16, 17, 18, 19] },          // JCB
    { from: 62, to: 62, lengths: [16, 17, 18, 19] },              // UnionPay
    { from: 50, to: 50, lengths: [13, 14, 15, 16, 17, 18, 19] },  // Maestro
    { from: 56, to: 58, lengths: [13, 14, 15, 16, 17, 18, 19] },
    { from: 63, to: 63, lengths: [13, 14, 15, 16, 17, 18, 19] },
    { from: 67, to: 67, lengths: [13, 14, 15, 16, 17, 18, 19] },
];

export function issuedRange(digits: string): boolean {
    return SCHEMES.some(({ from, to, lengths }) => {
        if (!lengths.includes(digits.length)) return false;
        const head = Number(digits.slice(0, String(from).length));
        return head >= from && head <= to;
    });
}

/**
 * How a card's groups may be joined, each separator one of three kinds; a run starts at no digit, a dash between digits its separator, and a
 * minus or a plus before it a sign: a card written signed, or after a phone's "+", is read as any card, a phone of its shape and its check
 * masked as a card rather than its digits left in clear.
 */
const RUN = new RegExp(String.raw`(?<!\d)\d+(?:(?:${SPACE}{1,3}|${SPACE}?[-\u2013]${SPACE}?|\.)\d+)*(?!\d)`, 'gu');

/**
 * The candidates of a run, as [first group, last group], every start in order and for each the longest first. A card is at most 19 digits
 * and a group at least one, so a candidate spans at most 19 groups: G groups give at most 19 G candidates, where every pair of groups would
 * cost G^3 on a run of numbers (a list of years, a table) and hold the event loop for minutes.
 */
export function cardCandidates(groupLengths: readonly number[]): Array<readonly [number, number]> {
    const candidates: Array<readonly [number, number]> = [];
    for (let i = 0; i < groupLengths.length; i++) {
        let last = i;
        let digits = groupLengths[i]!;
        while (last + 1 < groupLengths.length && digits + groupLengths[last + 1]! <= 19) digits += groupLengths[++last]!;
        for (let j = last; j >= i; j--) candidates.push([i, j]);
    }
    return candidates;
}

/** Whether a card's groups are joined by one separator character, the same between every two groups. */
function oneSeparator(card: string): boolean {
    const separators = card.match(/[^\p{Nd}]+/gu) ?? [];
    return separators.every((x) => x.length === 1 && x === separators[0]);
}

export function detectCards(text: string): DetectorSpan[] {
    const spans: DetectorSpan[] = [];
    // A run of digit groups and their separators; a card is some of its consecutive groups, joined by one separator
    // character throughout. Every start group is tried, the longest card first, so a group of something else before or
    // after the card does not hide it.
    for (const run of text.matchAll(RUN)) {
        const groups = [...run[0].matchAll(/\d+/g)].map((g) => ({ start: run.index + g.index, end: run.index + g.index + g[0].length, digits: g[0] }));
        let covered = -1;
        // How many digits stand before each group: a candidate too short for a card, most of them on a run of short groups,
        // costs nothing, and its checks go cheapest first ("1 " repeated cost 4 ms a thousand characters, the most of any
        // detector's, though linear).
        const before = [0];
        for (const g of groups) before.push(before.at(-1)! + g.digits.length);
        for (const [i, j] of cardCandidates(groups.map((g) => g.digits.length))) {
            if (i <= covered) continue;
            const count = before[j + 1]! - before[i]!;
            if (count < 13 || count > 19) continue;
            const slice = groups.slice(i, j + 1);
            const digits = slice.map((g) => g.digits).join('');
            if (!issuedRange(digits) || !luhnValid(digits)) continue;
            if (!oneSeparator(text.slice(slice[0]!.start, slice[slice.length - 1]!.end))) continue;
            spans.push({ start: slice[0]!.start, end: slice[slice.length - 1]!.end, type: 'CARD', detector: 'card', last4: digits.slice(-4) });
            covered = j;
        }
    }
    return spans;
}
