// The Unicode version gbtag/1 reads, 17.0, and what makes the canonical, the span's extension and the escape a function of it on any
// runtime at or above it (docs/architecture/formats/tags.md, "Unicode"). WHY: the rules read the runtime's own tables -- NFKC, the
// lowercase, the categories, the default ignorable code points --, and a runtime reads a code point it does not assign as nothing at all:
// U+1CCD6 then "ster Labs" reads "ster labs" under Unicode 13 and "aster labs" under 17, two ids for one company. So the format names its
// version, and a code point 17.0 assigns to no character, or to private use, is read as a noncharacter, which no version will ever assign.
// Normalization of what 17.0 assigns is the same in every later version, by Unicode's Normalization Stability policy; no policy holds case
// or the categories, so a runtime of another version must read every character 17.0 assigns as 17.0 does, its reading hashed against one
// computed apart from this code from the UCD 17.0.0 files (vectors.json), or the module refuses to load; an older runtime is refused, what
// 17.0 added being nothing to it. This module's load is each service's check of its runtime, the masker's and the core's, which reads tags
// with the package too: nothing canonicalizes, escapes or reads a tag before it.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** The version every rule of gbtag/1 reads. */
export const UNICODE_VERSION = '17.0';

/** The sha256 of 17.0's reading of the characters it assigns (docs/architecture/formats/tags.md, "Unicode"), computed from the UCD's own files. */
export const READING_SHA256 = '679849009110048863309a0c4a3c60b777e25bea37960177af5be0b2f96914c5';

type Ranges = readonly (readonly [number, number])[];

/** Private use, a set of code points Unicode's stability policies keep as it is. */
const PRIVATE_USE: Ranges = [[0xe000, 0xf8ff], [0xf0000, 0xffffd], [0x100000, 0x10fffd]];

/** The code points 17.0 assigns to no character that its DerivedCoreProperties.txt lists as default ignorable. */
const IGNORABLE_UNASSIGNED: Ranges = [[0x2065, 0x2065], [0xfff0, 0xfff8], [0xe0000, 0xe0000], [0xe0002, 0xe001f],
    [0xe0080, 0xe00ff], [0xe01f0, 0xe0fff]];

/** The code points 17.0 assigns to no character (packages/gbtag/src/unicodeUnassigned.txt), private use merged in. */
const READ_AS_NONCHARACTER: Ranges = (() => {
    const unassigned = readFileSync(new URL('./unicodeUnassigned.txt', import.meta.url), 'utf8').split('\n')
        .filter((line) => line !== '' && !line.startsWith('#'))
        .map((line): [number, number] => {
            const [first, last] = line.split('..');
            return [parseInt(first, 16), parseInt(last ?? first, 16)];
        });
    const merged: [number, number][] = [];
    for (const [first, last] of [...unassigned, ...PRIVATE_USE].sort((a, b) => a[0] - b[0])) {
        const previous = merged.at(-1);
        if (previous !== undefined && first <= previous[1] + 1) previous[1] = Math.max(previous[1], last);
        else merged.push([first, last]);
    }
    return merged;
})();

function inRanges(ranges: Ranges, cp: number): boolean {
    let low = 0;
    let high = ranges.length - 1;
    while (low <= high) {
        const middle = (low + high) >> 1;
        if (cp < ranges[middle][0]) high = middle - 1;
        else if (cp > ranges[middle][1]) low = middle + 1;
        else return true;
    }
    return false;
}

/** Whether gbtag/1 reads this code point as a noncharacter: 17.0 assigns it to no character, or to private use. */
export function readsAsNoncharacter(cp: number): boolean {
    return inRanges(READ_AS_NONCHARACTER, cp);
}

/** Whether the escape's view leaves this code point out though 17.0 assigns it to nothing: it lists it as ignorable. */
export function ignoredUnassigned(cp: number): boolean {
    return inRanges(IGNORABLE_UNASSIGNED, cp);
}

const NONCHARACTER_CLASS = `[${READ_AS_NONCHARACTER.map(([first, last]) => (first === last ? String.fromCodePoint(first)
    : `${String.fromCodePoint(first)}-${String.fromCodePoint(last)}`)).join('')}]`;
const ANY_READ_AS_NONCHARACTER = new RegExp(NONCHARACTER_CLASS, 'u');
const EVERY_READ_AS_NONCHARACTER = new RegExp(NONCHARACTER_CLASS, 'gu');
const BMP_NONCHARACTER = String.fromCodePoint(0xffff);
const ASTRAL_NONCHARACTER = String.fromCodePoint(0x10ffff);

/**
 * The text as the canonical and the extension read it: each code point read as a noncharacter replaced by U+FFFF, or
 * by U+10FFFF outside the BMP, so that every offset stays.
 */
export function pinned(text: string): string {
    if (!ANY_READ_AS_NONCHARACTER.test(text)) return text;
    return text.replace(EVERY_READ_AS_NONCHARACTER, (c) => (c.length === 1 ? BMP_NONCHARACTER : ASTRAL_NONCHARACTER));
}

/** The code points of the reading, ascending: every one whose category is not Cn, Co or Cs in 17.0. */
function readingDomain(): number[] {
    const domain: number[] = [];
    for (let cp = 0; cp <= 0x10ffff; cp++) {
        if (cp >= 0xd800 && cp <= 0xdfff) continue;
        if (!readsAsNoncharacter(cp)) domain.push(cp);
    }
    return domain;
}

const hex = (s: string): string => [...s].map((c) => (c.codePointAt(0) as number).toString(16).toUpperCase()).join(' ');

/**
 * The runtime's reading of the characters 17.0 assigns, in docs/architecture/formats/tags.md's form: each mapping read in one pass over the
 * whole domain, a noncharacter between two code points so that none composes with or reads its neighbour, and each
 * class one replacement over the domain with nothing between them.
 */
export function runtimeReading(): string {
    const domain = readingDomain();
    const chars = domain.map((cp) => String.fromCodePoint(cp));
    const joined = chars.join(BMP_NONCHARACTER);
    const each = (mapped: string) => mapped.split(BMP_NONCHARACTER);
    const nfd = each(joined.normalize('NFD'));
    const nfkc = each(joined.normalize('NFKC'));
    const nfc = each(joined.normalize('NFC'));
    const lower = each(joined.toLowerCase());
    const upper = each(joined.toUpperCase());
    const viewed = each(nfkc.join(BMP_NONCHARACTER).toUpperCase());
    const plain = chars.join('');
    const yes = BMP_NONCHARACTER;
    const no = String.fromCodePoint(0xfffe);
    const others = new RegExp(`[^${yes}]`, 'gu');
    const classes = [/\p{L}/gu, /\p{M}/gu, /\p{N}/gu, /\p{Pd}/gu, /\p{Lu}/gu, /\p{Ll}/gu, /\s/gu, /\p{Default_Ignorable_Code_Point}/gu,
        /\p{Cased}/gu, /\p{Case_Ignorable}/gu, /[\p{L}\p{M}\p{N}]/giu, /\p{Pd}/giu, /\p{Nd}/gu].map((re) => plain.replace(re, yes).replace(others, no));
    const leftOut = new Set<number>();
    domain.forEach((cp, i) => { if (classes[1][i] === yes || classes[7][i] === yes) leftOut.add(cp); });
    const ascii = new Map<number, string>();
    for (const c of plain.match(/[a-z]/giu) ?? []) {
        for (let letter = 97; letter <= 122; letter++) {
            if (new RegExp(String.fromCharCode(letter), 'iu').test(c)) {
                ascii.set(c.codePointAt(0) as number, String.fromCharCode(letter));
                break;
            }
        }
    }
    const lines: string[] = [];
    domain.forEach((cp, i) => {
        let view = '';
        if (!leftOut.has(cp)) {
            for (const x of viewed[i]) {
                const code = x.codePointAt(0) as number;
                if (leftOut.has(code)) continue;
                if ((code >= 0x41 && code <= 0x5a) || (code >= 0x30 && code <= 0x39)) {
                    view += x;
                    continue;
                }
                view += code === 0x5f ? '_' : '#';
                break;
            }
        }
        const capital = lower[i] !== chars[i] && upper[i] === chars[i] ? '1' : '0';
        const bits = classes.map((c) => (c[i] === yes ? '1' : '0')).join('');
        lines.push(`${cp.toString(16).toUpperCase()};${hex(nfd[i])};${hex(nfkc[i])};${hex(nfc[i])};${hex(lower[i])};${capital};${view};${bits};${ascii.get(cp) ?? ''}\n`);
    });
    return lines.join('');
}

/** A runtime whose Unicode tables would make gbtag/1 another format: older than 17.0, or reading it otherwise. */
export class UnicodeRuntimeRefused extends Error {
    override readonly name = 'UnicodeRuntimeRefused';
}
Object.freeze(UnicodeRuntimeRefused.prototype);
Object.freeze(UnicodeRuntimeRefused);

/**
 * Refuses a runtime older than 17.0, and one of another version whose reading does not hash to 17.0's. The reading is
 * asked for only then: a runtime that reports 17.0 reads what 17.0 defines.
 */
export function checkRuntime(version: string | undefined, reading: () => string): void {
    const parts = (version ?? '').split('.').map(Number);
    const [major, minor] = UNICODE_VERSION.split('.').map(Number);
    if (parts.length < 2 || !parts.every(Number.isInteger) || parts[0] < major || (parts[0] === major && parts[1] < minor)) {
        throw new UnicodeRuntimeRefused(`gbtag/1 reads Unicode ${UNICODE_VERSION}; this runtime's is ${String(version)}`);
    }
    if (version === UNICODE_VERSION) return;
    if (createHash('sha256').update(reading(), 'utf8').digest('hex') !== READING_SHA256) {
        throw new UnicodeRuntimeRefused(`this runtime's Unicode ${String(version)} reads a character of ${UNICODE_VERSION} otherwise than ${UNICODE_VERSION} does`);
    }
}

checkRuntime(process.versions.unicode, runtimeReading);
