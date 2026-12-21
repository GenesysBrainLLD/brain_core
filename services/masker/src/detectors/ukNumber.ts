// Whether a UK telephone number begins at a position of a text: the one question the account rule asks of a phone, where an
// account's run ends (identifiers.ts, opensPhone). A run of digits and a phone's separators from the position on is read whole
// where it reads as a number, else by its leading groups, else by its row's cells, with no trigger word before it -- the run
// is read from the position itself -- and the number is a UK one where its canonical opens with "+44". No span comes of it:
// the model reads a phone.

import { cellsOf, hasSpace, isSpace, NEXT_NUMBER, SPACE } from './separators.ts';

/** NANP's ten digits, an optional leading 1, no 0 or 1 at the head of the area code or of the exchange. */
const isNanpShape = (digits: string) => /^1?[2-9]\d{2}[2-9]\d{6}$/.test(digits);
/** The UK's trunk 0 and a national number of nine or ten digits, never 04 or 06. */
const isUkShape = (digits: string) => /^0[1235789]\d{8,9}$/.test(digits);

/** Between two groups of a phone, one separator: a SPACE, a dot or a hyphen. */
const SEPARATOR = `(?:${SPACE}|[.-])`;
/** A phone-like run from the position: digits and a phone's separators, 6 to 41 digits, never running on into another number. */
const CANDIDATE = new RegExp(String.raw`^(?:\(\d{1,5}\)${SEPARATOR}?)?\d(?:${SEPARATOR}?(?:\(0\)|\(\d{1,5}\)|\d)){5,40}(?![\p{L}\p{N}_]|[.-]\d|${NEXT_NUMBER})`, 'u');
const DATE_WRITTEN = /^(?:\d{4}[-.]\d{1,2}[-.]\d{1,2}|\d{1,2}[-.]\d{1,2}[-.]\d{2,4})$/;
/** Another value a run may open with, written with hyphens or dots -- a date, an SSN, a sort code --, a space after it. */
const ANOTHER_VALUE = new RegExp(String.raw`^(?:\d{4}[-.]\d{1,2}[-.]\d{1,2}|\d{3}-\d{2}-\d{4}|\d{1,2}[-.]\d{1,2}[-.]\d{2,4})(?=${SPACE})`, 'u');
/** A group of a run: what stands between two of its separators. */
const GROUP = new RegExp(String.raw`(?:(?!${SEPARATOR})[\s\S])+`, 'gu');

/** The canonical of a national number's digits: NANP to +1, the UK to +44, neither "noregion". */
function nationalCanonical(digits: string): string {
    if (isNanpShape(digits)) return `+1${digits.slice(-10)}`;
    if (isUkShape(digits)) return `+44${digits.slice(1)}`;
    return NO_REGION;
}

/** What a reading of no region is: a national number neither shape takes. */
const NO_REGION = 'noregion';
/** A trunk 0 and 8 to 11 digits after it: the national form of a country whose numbers neither shape takes. */
const isTrunkZeroNational = (digits: string) => /^0[1-9]\d{7,10}$/.test(digits);
const hasSeparator = (raw: string) => hasSpace(raw) || /[.()-]/.test(raw);

/** A run's canonical where it reads as a phone with no trigger word before it, as the phone rule read one; undefined where it is none. */
function readPhone(raw: string): string | undefined {
    const digits = raw.replace(/\D/g, '');
    if (digits.startsWith('00')) {
        const rest = digits.slice(2);
        return rest.length >= 7 && rest.length <= 15 && hasSeparator(raw) ? `+${rest}` : undefined;
    }
    if (digits.length < 7 || digits.length > 15) return undefined;
    const canonical = nationalCanonical(digits);
    if (hasSeparator(raw) && (canonical !== NO_REGION || isTrunkZeroNational(digits))) return canonical;
    if (canonical.startsWith('+44') && /^07\d{9}$/.test(digits)) return canonical;
    return undefined;
}

/** Whether a canonical is a number of the two regions: +1 and NANP's shape, or +44 and the UK's. */
const ofRegion = (canonical: string) => (canonical.startsWith('+1') ? isNanpShape(canonical.slice(2)) : canonical.startsWith('+44') && isUkShape(`0${canonical.slice(3)}`));

type Part = { readonly start: number; readonly end: number; readonly canonical: string };

/**
 * The phones a run's groups read as, from its first group, the whole run already read: its longest leading groups that read as a number
 * of the two regions, and, where none does and the run may hold two values, its longest trailing ones -- the phone rule's reading
 * (phonesOfGroups), of which a phone at the run's start is the one this module asks for.
 */
function partsOfGroups(raw: string, trailing: boolean): Part[] {
    const groups = [...raw.matchAll(GROUP)].map((g) => ({ start: g.index, end: g.index + g[0].length, digits: g[0].replace(/\D/g, '').length }));
    const before = [0];
    for (const g of groups) before.push(before.at(-1)! + g.digits);
    const spacedAt = (k: number) => k === 0 || k === groups.length || isSpace(raw[groups[k]!.start - 1]!);
    const nanpGrouping = (i: number, j: number) => {
        const sizes = groups.slice(i, j + 1).map((g) => g.digits).join(',');
        return sizes === '3,3,4' || sizes === '1,3,3,4';
    };
    const readOf = (i: number, j: number): Part | undefined => {
        if (!spacedAt(i) || !spacedAt(j + 1)) return undefined;
        const digits = before[j + 1]! - before[i]!;
        const sub = raw.slice(groups[i]!.start, groups[j]!.end);
        const international = sub.replace(/\D/g, '').startsWith('00');
        if ((i === 0 && j === groups.length - 1) || (international ? digits < 7 || digits > 17 : digits < 10 || digits > 11)) return undefined;
        const read = readPhone(sub);
        if (read === undefined || !ofRegion(read)) return undefined;
        if (read.startsWith('+1') && !international && !nanpGrouping(i, j)) return undefined;
        return { start: groups[i]!.start, end: groups[j]!.end, canonical: read };
    };
    for (let j = groups.length - 1; j >= 0; j--) {
        const part = readOf(0, j);
        if (part !== undefined) return [part];
    }
    for (let k = 1; trailing && k < groups.length; k++) {
        const part = readOf(k, groups.length - 1);
        if (part !== undefined) return [part];
    }
    return [];
}

/**
 * The canonical of the phone a run reads as at its start, or undefined: the phone rule's reading of a run (readRun) -- whole where it reads
 * as a number, a region's or another country's; else by its groups; else its first cell alone, where no phone of the groups stands over
 * it -- of which only a phone that begins at the run's start answers.
 */
function numberAtStart(raw: string): string | undefined {
    if (DATE_WRITTEN.test(raw)) return undefined;
    const opening = ANOTHER_VALUE.exec(raw)?.[0].length ?? 0;
    const read = opening === 0 ? readPhone(raw) : undefined;
    if (read !== undefined && (ofRegion(read) || !(read === NO_REGION || read.startsWith('+1') || read.startsWith('+44')))) return read;
    const cells = opening > 0 ? [] : cellsOf(raw);
    if (read !== undefined && cells.length < 2) return read;
    // A run that opens with another value is read by its groups after that value: no phone of them begins at its start.
    if (opening > 0) return undefined;
    const parts = partsOfGroups(raw, raw.replace(/\D/g, '').length > 15);
    const atStart = parts.find((p) => p.start === 0);
    if (atStart !== undefined) return atStart.canonical;
    const first = cells.length < 2 ? undefined : cells[0]!;
    if (first === undefined || first.start !== 0 || parts.some((p) => p.start < first.end && first.start < p.end)) return undefined;
    return numberAtStart(raw.slice(first.start, first.end));
}

/** Whether a UK number -- a reading whose canonical opens with "+44", as the account rule asked of the phone rule -- begins at `at` with its trunk zero. */
export function ukNumberAt(text: string, at: number): boolean {
    if (text[at] !== '0') return false;
    const run = CANDIDATE.exec(text.slice(at, at + 48));
    if (run === null) return false;
    return numberAtStart(run[0])?.startsWith('+44') === true;
}
