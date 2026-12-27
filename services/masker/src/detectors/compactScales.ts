// What the masker reads of the runtime's CLDR in every language it formats numbers in, by a code of two letters or three (ISO 639): the
// scales a number's compact form writes after it (Intl.NumberFormat, notation 'compact', short and long), in every plural form its rules
// give (Intl.PluralRules) -- what "4 mil", "7 млн", "2 miliony" or "5 Cr" scale by --, with the few script and regional locales of those
// languages whose scales add to theirs; the words a percentage is written with; and the conjunctions a list writes between two items. Read
// here by the writer of cldrTables.ts (tools/cldr/tables.ts) and by the lessons that hold that table to the runtime, never as the masker
// starts. A joiner (\p{Cf}) is left out.

/** The script and regional locales whose compact scales add writings to their language's: the runtime's, held by compactScales.test.ts. */
export const MORE_LOCALES: readonly string[] = Object.freeze(['bs-Cyrl', 'en-IN', 'ff-Adlm', 'kk-Arab', 'kok-Latn', 'pt-AO', 'se-FI', 'uz-Cyrl', 'yo-BJ', 'yrl-CO']);

/** The powers of ten a compact form is asked at, the thousands to the quadrillions. */
const POWERS = Object.freeze([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
/**
 * The numbers a plural category is looked for among, the smallest first: the integers from 1 below a thousand, then a half past each of the
 * first nine -- none under 1, which a compact form writes in the magnitude below or as no scale.
 */
const SAMPLES = Object.freeze([...Array.from({ length: 999 }, (_, n) => n + 1), ...Array.from({ length: 9 }, (_, n) => n + 1.5)]);

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const CODES = [...LETTERS].flatMap((a) => [...LETTERS].flatMap((b) => [a + b, ...[...LETTERS].map((c) => a + b + c)]));

/** The languages the runtime names by a code of two letters or three and formats numbers in, each by its code alone. */
export function runtimeLanguages(): string[] {
    const names = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
    const codes = CODES.filter((code) => names.of(code) !== undefined);
    return [...new Set(Intl.NumberFormat.supportedLocalesOf(codes, { localeMatcher: 'lookup' }).map((locale) => new Intl.Locale(locale).language))];
}

/**
 * Numbers of each plural category the runtime's rules give `locale`, the smallest integer and the smallest of a half: what each plural form of
 * a scale is asked at, a form a language writes for one alone ("mille") and the category's other ("1,5 millier") both.
 */
export function pluralSamples(locale: string): number[] {
    const rules = new Intl.PluralRules(locale);
    const seen = new Set<string>();
    const out: number[] = [];
    for (const n of SAMPLES) {
        const at = `${rules.select(n)} ${Number.isInteger(n)}`;
        if (!seen.has(at)) {
            seen.add(at);
            out.push(n);
        }
    }
    return out;
}

/** Each scale `locale` writes after a number, short and long, in each plural form. */
export function scalesOf(locale: string): string[] {
    const out: string[] = [];
    const values = pluralSamples(locale);
    for (const compactDisplay of ['short', 'long'] as const) {
        const format = new Intl.NumberFormat(locale, { notation: 'compact', compactDisplay, maximumFractionDigits: 1, useGrouping: false, numberingSystem: 'latn' });
        for (const power of POWERS) {
            for (const value of values) {
                const writing = format.formatToParts(value * 10 ** power).filter((p) => p.type === 'compact').map((p) => p.value).join('').replace(/\p{Cf}/gu, '').trim();
                if (writing !== '') out.push(writing);
            }
        }
    }
    return out;
}

/** The compact scales of the runtime's CLDR, each writing once, in code point order. */
export function compactScales(): string[] {
    return [...new Set([...runtimeLanguages(), ...MORE_LOCALES].flatMap(scalesOf))].sort();
}

/** A percentage's words, those written after its number and those before it, each with the space its language parts them by: " percent", "y\u00fczde ". */
export type PercentWords = { readonly after: readonly string[]; readonly before: readonly string[] };

/**
 * The words the runtime's CLDR writes a percentage with, on the side of its number and with the space that each language of its numbers
 * writes, in each plural form (Intl.NumberFormat, unit percent, long), in small letters, each once, in code point order.
 */
export function percentWords(): PercentWords {
    const after = new Set<string>(), before = new Set<string>();
    for (const locale of [...runtimeLanguages(), ...MORE_LOCALES]) {
        const format = new Intl.NumberFormat(locale, { style: 'unit', unit: 'percent', unitDisplay: 'long' });
        for (const n of pluralSamples(locale)) {
            const parts = format.formatToParts(n);
            const written = (some: readonly Intl.NumberFormatPart[]) => some.filter((p) => p.type === 'unit' || p.type === 'literal').map((p) => p.value).join('')
                .replace(/\p{Cf}/gu, '').replace(/\p{Zs}/gu, ' ').toLowerCase();
            const number = parts.findIndex((p) => p.type === 'integer');
            before.add(written(parts.slice(0, number)));
            after.add(written(parts.slice(number)));
        }
    }
    const words = (some: ReadonlySet<string>) => [...some].filter((word) => /\p{L}/u.test(word)).sort();
    return { after: words(after), before: words(before) };
}

/**
 * The conjunctions the runtime's CLDR writes between a list's two items in every language of its numbers (Intl.ListFormat, long, short and
 * narrow), in small letters, each once, in code point order: what parts two names the context read apart ("Banco Ribera y Seguros Almendral").
 */
export function listConjunctions(): string[] {
    return [...new Set(runtimeLanguages().flatMap((language) => (['long', 'short', 'narrow'] as const).map((style) => new Intl.ListFormat(language,
        { type: 'conjunction', style }).formatToParts(['A', 'B']).filter((p) => p.type === 'literal').map((p) => p.value).join('').replace(/\p{Cf}/gu, '').trim().toLowerCase()))
        .filter((literal) => /[\p{L}&]/u.test(literal)))].sort();
}
