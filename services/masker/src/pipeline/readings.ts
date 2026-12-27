// The precedence over the masked readings: which of two that overlap writes the tag over a stretch. It decides only the tag, never what is
// masked: every reading the profile's decision masks (pipeline/decision.ts) is masked, and one that loses keeps what no winner covers of
// it. THE ORDER: a rule's value first, the longest of two rules, then the more specific (DETECTOR_PRIORITY); an address masked whole; then
// the readings by what they say -- a name reading that holds another whole, a name or a value written with no digit, before it, and one of
// the same words before a bank's or a State's number read there with no digit; a handle a name is written as, after any other; else the
// model's own reading of a stretch before a surface carried there, the surer, the earlier --, greedy over the whole set. WHAT A READING
// THAT LOSES KEEPS: each piece no winner covers, trimmed to a letter or digit at both edges, a value's opening where its caller's reader
// says (pipeline/modelValues.ts, openingAt), kept where it still is what its reading is, chosen among the other pieces by the same order,
// round after round. THE COST: each reading asked of an Occupancy, a loser reads the winners over it by halves, the residue in one sweep:
// linear in a text's readings but for a logarithm.

import type { DetectorName } from '../detectors/types.ts';
import { codePointAt, codePointBefore } from './candidate.ts';
import { asFolded } from './fold.ts';
import { Occupancy, reachOf } from './occupancy.ts';

/** On a tie of length, the rule whose span is the more specific wins: an e-mail over a domain, a card over an amount. */
export const DETECTOR_PRIORITY: Readonly<Record<DetectorName, number>> = Object.freeze({
    email: 100, iban: 90, card: 90, ssn: 85, nino: 85, vat: 85, routing: 80, sortcode: 80, bic: 80, account: 80, ip: 75, domain: 60, amount: 40,
});

/** What the precedence reads of a reading: where, its class, and what breaks a tie. */
export type Contender = {
    readonly start: number;
    readonly end: number;
    /** 0 a rule's value, 1 an address masked whole, 2 any other reading. */
    readonly rank: 0 | 1 | 2;
    readonly source: 'detector' | 'ner' | 'propagated';
    readonly detector?: DetectorName;
    readonly score?: number;
    /** The reading's category, the last tie's break: a deterministic order whatever the readings' order. */
    readonly category: string;
    /** A name's reading (a person, an organization, a place): it goes before a name or a value with no digit it holds whole. */
    readonly name?: boolean;
    /** Whether it holds a digit: a number is no word of the name that holds it. */
    readonly digit?: boolean;
    /** A username's reading of words a name writes -- letters alone, its words one space apart --: no handle, it goes after any other reading. */
    readonly handleAsName?: boolean;
    /** A reading of a bank's, a State's or a machine's number (spans.ts, IN_DIGITS): where it holds no digit, a name's reading of the same words goes before it. */
    readonly inDigits?: boolean;
    /** A name's reading of a category the profile leaves in clear, masked for what another reading makes of its words: it goes before none of the same words. */
    readonly released?: boolean;
};

const length = (c: { readonly start: number; readonly end: number }) => c.end - c.start;

const byName = (a: Contender, b: Contender): number => (a.category < b.category ? -1 : a.category > b.category ? 1 : 0);

/** The rules' and the addresses' order, and the pieces': the longest, the more specific rule, the model's own, the surer, the earlier. */
export function better(a: Contender, b: Contender): number {
    return a.rank - b.rank
        || length(b) - length(a)
        || (a.detector !== undefined && b.detector !== undefined ? DETECTOR_PRIORITY[b.detector] - DETECTOR_PRIORITY[a.detector] : 0)
        || (a.source === b.source ? 0 : a.source === 'ner' ? -1 : b.source === 'ner' ? 1 : 0)
        || (b.score ?? 0) - (a.score ?? 0)
        || a.start - b.start
        || byName(a, b);
}

/**
 * The readings' order past the rules and the addresses: the model's own reading of a stretch over another occurrence of a surface it read
 * elsewhere -- it read this occurrence, the occurrence carried is a guess --, then the surer, the earlier, the shorter end.
 */
export const surer = (a: Contender, b: Contender): number => Number(a.handleAsName === true) - Number(b.handleAsName === true)
    || (a.source === b.source ? 0 : a.source === 'ner' ? -1 : b.source === 'ner' ? 1 : 0)
    || (b.score ?? 0) - (a.score ?? 0)
    || a.start - b.start || a.end - b.end || byName(a, b);

/**
 * The holders of a reading among the name readings: those that start at it or before, end at its end or after, and are longer, or as long
 * as a number's (inDigits) where the profile masks such a name; a reading with a digit is asked for none (choose). The names by start, and a
 * tree over them holding the latest end of each run, so that a reading's holders are found by descending only where an end reaches its own:
 * some log n steps a holder, never a scan of every earlier name.
 */
function holdersOf<T extends Contender>(names: readonly T[]): (span: T) => T[] {
    const sorted = [...names].sort((a, b) => a.start - b.start || b.end - a.end);
    const leaves = Math.max(1, 2 ** Math.ceil(Math.log2(Math.max(1, sorted.length))));
    const latest = new Array<number>(2 * leaves).fill(-1);
    sorted.forEach((n, i) => { latest[leaves + i] = n.end; });
    for (let i = leaves - 1; i >= 1; i--) latest[i] = Math.max(latest[2 * i]!, latest[2 * i + 1]!);
    return (span) => {
        let lo = 0;
        let hi = sorted.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (sorted[mid]!.start <= span.start) lo = mid + 1;
            else hi = mid;
        }
        const out: T[] = [];
        const visit = (node: number, from: number, to: number): void => {
            if (from >= lo || latest[node]! < span.end) return;
            if (node >= leaves) {
                const n = sorted[node - leaves]!;
                if (n !== span && (length(n) > length(span) || (span.inDigits === true && n.released !== true && length(n) === length(span)))) out.push(n);
                return;
            }
            const middle = (from + to) >> 1;
            visit(2 * node, from, middle);
            visit(2 * node + 1, middle, to);
        };
        visit(1, 0, leaves);
        return out.sort(surer);
    };
}

function greedy<T extends Contender>(readings: readonly T[], taken: readonly { readonly start: number; readonly end: number }[]): T[] {
    const occupied = new Occupancy(Math.max(reachOf(readings), reachOf(taken)));
    for (const span of taken) occupied.add(span);
    const accepted: T[] = [];
    for (const r of [...readings].sort(better)) {
        if (occupied.overlaps(r)) continue;
        occupied.add(r);
        accepted.push(r);
    }
    return accepted;
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** The first index of an ascending list that `past` holds of, by halves. */
export function firstWhere<T>(list: readonly T[], past: (item: T) => boolean): number {
    let low = 0;
    let high = list.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (past(list[middle]!)) high = middle;
        else low = middle + 1;
    }
    return low;
}

/** The pieces of `loser` that no winner covers, each trimmed to a letter or digit at both edges, by code points, with where it was cut from. */
export function uncovered(text: string, loser: { readonly start: number; readonly end: number }, ordered: readonly { readonly start: number; readonly end: number }[]): Array<{ start: number; end: number; floor: number }> {
    const from = firstWhere(ordered, (w) => w.end > loser.start);
    const to = firstWhere(ordered, (w) => w.start >= loser.end);
    const pieces: Array<{ start: number; end: number }> = [];
    let at = loser.start;
    for (let i = from; i < to; i++) {
        const w = ordered[i]!;
        if (w.start > at) pieces.push({ start: at, end: w.start });
        at = Math.max(at, w.end);
    }
    if (at < loser.end) pieces.push({ start: at, end: loser.end });
    // By code points, each as the fold reads it (pipeline/fold.ts, asFolded): a letter outside the BMP, or a circled letter, at a piece's edge
    // is a letter, and the piece keeps it.
    return pieces.map((p) => {
        let { start, end } = p;
        end = Math.min(end, text.length);
        while (start < end && !LETTER_OR_DIGIT.test(asFolded(codePointAt(text, start)))) start += Math.max(1, codePointAt(text, start).length);
        while (end > start && !LETTER_OR_DIGIT.test(asFolded(codePointBefore(text, end)))) end -= Math.max(1, codePointBefore(text, end).length);
        return { start, end, floor: p.start };
    }).filter((p) => p.end > p.start);
}

export type Chosen<T> = {
    /** The winners and the pieces kept, never overlapping, by start. */
    readonly spans: readonly T[];
    /** Of the readings given, how many lost. */
    readonly dropped: number;
    /** How many pieces of losers were kept as spans of their own. */
    readonly remainders: number;
    /** How many losers still leave a letter or digit no span covers: what stays in clear of a masked reading. */
    readonly residue: number;
};

/** The most rounds of pieces: each round's pieces are strictly shorter than the losers they come from, so the rounds end before. */
const ROUNDS = 64;

/**
 * The precedence over the readings, every loser keeping each piece no winner covers where `keeps` says the piece is still what its reading
 * is; a piece is the loser with the piece's offsets (`pieceOf`), opening where `open` says, from the start of what it was cut from.
 */
export function choose<T extends Contender>(text: string, readings: readonly T[], keeps: (piece: { start: number; end: number }, loser: T) => boolean,
    pieceOf: (loser: T, piece: { start: number; end: number }) => T, open?: (loser: T, floor: number, start: number, end: number) => number): Chosen<T> {
    // The rules and the addresses whole first, then the readings: each after the names that hold it, when it is a name or a value with no
    // digit, else by how sure the model is.
    const winners: T[] = greedy(readings.filter((r) => r.rank < 2), []);
    const rest = readings.filter((r) => r.rank === 2).sort(surer);
    const occupied = new Occupancy(Math.max(reachOf(readings), reachOf(winners)));
    for (const w of winners) occupied.add(w);
    const holders = holdersOf(rest.filter((r) => r.name === true));
    const decided = new Set<T>();
    const consider = (r: T): void => {
        if (decided.has(r)) return;
        decided.add(r);
        if (r.name === true || r.digit !== true) for (const h of holders(r)) consider(h);
        if (occupied.overlaps(r)) return;
        occupied.add(r);
        winners.push(r);
    };
    for (const r of rest) consider(r);
    const won = new Set<T>(winners);
    const losers = readings.filter((r) => !won.has(r));
    let pool: readonly T[] = losers;
    let remainders = 0;
    for (let round = 0; round < ROUNDS && pool.length > 0; round++) {
        const ordered = [...winners].sort((a, b) => a.start - b.start);
        const pieces: T[] = [];
        for (const loser of pool) {
            for (const cut of uncovered(text, loser, ordered)) {
                const piece = { start: open === undefined ? cut.start : open(loser, cut.floor, cut.start, cut.end), end: cut.end };
                if (keeps(piece, loser)) pieces.push(pieceOf(loser, piece));
            }
        }
        if (pieces.length === 0) break;
        const chosen = greedy(pieces, winners);
        winners.push(...chosen);
        remainders += chosen.length;
        const taken = new Set<T>(chosen);
        pool = pieces.filter((p) => !taken.has(p));
    }
    const spans = [...winners].sort((a, b) => a.start - b.start);
    return { spans, dropped: losers.length, remainders, residue: residueOf(text, losers, spans) };
}

/**
 * How many losers still leave a letter or digit no span covers, each code point read as the fold reads it (asFolded), as the pieces are
 * trimmed: the losers by start, one sweep over the text. The sweep stands at the first such character at or after the loser it reads: a loser
 * that starts before it finds it there, and its end says whether that one is its own.
 */
function residueOf(text: string, losers: readonly { readonly start: number; readonly end: number }[], spans: readonly { readonly start: number; readonly end: number }[]): number {
    let residue = 0;
    let at = 0;
    let next = 0;
    for (const loser of [...losers].sort((a, b) => a.start - b.start)) {
        if (at < loser.start) at = loser.start;
        while (at < text.length) {
            while (next < spans.length && spans[next]!.end <= at) next++;
            if (next < spans.length && spans[next]!.start <= at) {
                at = spans[next]!.end;
                continue;
            }
            const point = codePointAt(text, at);
            if (LETTER_OR_DIGIT.test(asFolded(point))) break;
            at += Math.max(1, point.length);
        }
        if (at < Math.min(loser.end, text.length)) residue++;
    }
    return residue;
}
