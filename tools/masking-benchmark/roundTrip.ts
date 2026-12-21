// The codec's round trip of one text: the escape; mask(); the family's dictionary sealed for the commit (sealDictionary, gbc/1); the
// pieces read back; the masked text decoded with what they hold (decodeMasked). The decoding must give the text back byte for byte,
// never a normalised form of it (NFD given back in NFC differs); every difference is counted where it stands.
//
// A DIFFERENCE is read span by span: what the text held under a span, against what the decoding gave for its tag. By design: a card,
// given back as its tag, its last four digits; a value past 1,024 bytes, as [REDACTED]; a dictionary past its most pieces, refused
// before any job. Apart, in neither column: a value past its family's cap, too_long, given back as its tag where it stood whole. Any
// other is a defect, read against the value its write gave whole: a Tier 1 or 2 identity given back in its first form where another
// writing stood, which in a table's row moves its cells; a Tier 3 value given back as another; a literal the escape did not give back.

import { sealDictionary } from '../../services/masker/src/calls/ingestMask.ts';
import { MaskerRefused } from '../../services/masker/src/calls/refusal.ts';
import { openFamilyDictionary, systemRandom } from '../../services/masker/src/codec/gbc1.ts';
import { FAMILY, TEST_EPOCH_KEY } from '../../services/masker/src/codec/testing/raw.ts';
import type { FamilyDictionary } from '../../services/masker/src/entities.ts';
import type { MaskedSpan, MaskResult } from '../../services/masker/src/pipeline/mask.ts';
import { decodeMasked, escapeLiterals, unescapeLiterals, tagAt, type ParsedTag } from '../../packages/gbtag/src/index.ts';

export const BY_DESIGN = ['card', 'large-value', 'too-many-pieces'] as const;
export const DEFECTS = ['first-form', 'tier3-value', 'literal', 'escape'] as const;
export type DifferenceKind = (typeof BY_DESIGN)[number] | (typeof DEFECTS)[number] | 'too-long';

export type Difference = {
    readonly kind: DifferenceKind;
    readonly start: number;
    readonly end: number;
    /** What the text held there, and what the decoding gave: for a value held too_long, what its write gave whole where it differs. */
    readonly clear: string;
    readonly decoded: string;
    /** Their UTF-8 bytes: a layout counted in bytes moves by the difference. */
    readonly clearBytes: number;
    readonly decodedBytes: number;
};

export type RoundTrip = {
    /** The escape's own inverse gives the text back. */
    readonly escape: boolean;
    readonly pieces: number;
    /** The largest piece's bytes. */
    readonly largestPiece: number;
    /** The decoding is the text, byte for byte. */
    readonly identical: boolean;
    readonly differences: readonly Difference[];
};

/** Whether two strings are the same bytes of UTF-8: the one comparison of a round trip. */
export function sameBytes(a: string, b: string): boolean {
    return Buffer.from(a, 'utf8').equals(Buffer.from(b, 'utf8'));
}

const utf8 = (text: string) => Buffer.byteLength(text, 'utf8');

/** What decodeMasked resolves a tag to, from a dictionary read back: null for a value it holds past its family's cap, too_long. */
export function resolverOf(dictionary: FamilyDictionary, namespace: string): (tag: ParsedTag) => string | null | undefined {
    return (tag) => {
        if (tag.kind === 'tier12') return dictionary.forms.find((f) => f.id === tag.id)?.form;
        if (tag.kind === 'tier3' && tag.namespace === namespace) return dictionary.tier3.find((v) => v.type === tag.type && v.counter === tag.counter)?.value;
        return undefined;
    };
}

/** Each span's value as its masking's own dictionary holds it, before any seal: what its write gave, whole whatever its family's cap. */
export function wholeOf(result: MaskResult, spans: readonly MaskedSpan[]): Array<string | null | undefined> {
    const resolve = resolverOf(result.dictionary, result.namespace);
    return spans.map((s) => {
        const tag = tagAt(s.tag, 0);
        return tag === null ? undefined : resolve(tag);
    });
}

/** The round trip of `text`, masked as `result` with `spans` over it: its dictionary sealed as the commit writes it, read back, compared. */
export function roundTrip(text: string, result: MaskResult, spans: readonly MaskedSpan[]): RoundTrip {
    let pieces: Uint8Array[];
    try {
        pieces = sealDictionary(result, TEST_EPOCH_KEY, 0, { workspace: FAMILY.workspace, space: FAMILY.space, family: FAMILY.family }, systemRandom);
    } catch (error) {
        if (error instanceof MaskerRefused && error.code === 'dictionary_too_large') {
            const escape = sameBytes(unescapeLiterals(escapeLiterals(text)), text);
            return { escape, pieces: 0, largestPiece: 0, identical: false, differences: [{ kind: 'too-many-pieces', start: 0, end: text.length, clear: '', decoded: '', clearBytes: utf8(text), decodedBytes: 0 }] };
        }
        throw error;
    }
    const dictionary = openFamilyDictionary(TEST_EPOCH_KEY, { ...FAMILY, namespace: result.namespace }, pieces);
    const trip = compared(text, result.masked, resolverOf(dictionary, result.namespace), spans, wholeOf(result, spans));
    return { ...trip, pieces: pieces.length, largestPiece: Math.max(0, ...pieces.map((p) => p.length)) };
}

/** The escape and its inverse the comparison reads: the product's, or a pair a control plants to see the escape's difference counted. */
export type EscapePair = { readonly escape: (text: string) => string; readonly unescape: (text: string) => string };
const PRODUCT_ESCAPE: EscapePair = { escape: escapeLiterals, unescape: unescapeLiterals };

/**
 * A masked text decoded with a resolver and compared with its clear text byte for byte, each difference read span by span: the comparison
 * of the round trip, for a dictionary the benchmark sealed or the route sealed (documents.real.ts), whose tags the spans then carry; a
 * value held too_long read against `whole`, each span's value as its masking gave it (wholeOf), the cap's alone where none is given.
 */
export function compared(text: string, masked: string, resolve: (tag: ParsedTag) => string | null | undefined, spans: readonly MaskedSpan[], whole: ReadonlyArray<string | null | undefined> = [], pair: EscapePair = PRODUCT_ESCAPE): Omit<RoundTrip, 'pieces' | 'largestPiece'> {
    const unescaped = pair.unescape(pair.escape(text));
    const escape = sameBytes(unescaped, text);
    const decoded = decodeMasked(masked, (tag) => resolve(tag) ?? undefined);
    const differences: Difference[] = [];
    if (!escape) differences.push({ kind: 'escape', start: 0, end: text.length, clear: text, decoded: unescaped, clearBytes: utf8(text), decodedBytes: 0 });
    // The decoding rebuilt span by span: the text's own literals, each span as the decoding gives its tag.
    let rebuilt = '';
    let at = 0;
    for (const [j, s] of spans.entries()) {
        const clear = text.slice(s.start, s.end);
        const tag = tagAt(s.tag, 0);
        const resolved = tag === null ? s.tag : resolve(tag);
        const given = resolved ?? s.tag;
        rebuilt += text.slice(at, s.start) + given;
        at = s.end;
        if (sameBytes(clear, given)) continue;
        // A value held too_long is read against what its write gave whole: lost to its cap alone where it stood so, else the difference
        // that value makes there. Any other is read against what the decoding gave.
        const source = resolved === null ? whole[j] ?? null : given;
        const against = source === null || sameBytes(clear, source) ? null : source;
        const kind: DifferenceKind = s.tag === '[REDACTED]' ? 'large-value' : against === null ? 'too-long' : tag?.kind === 'card' ? 'card' : tag?.kind === 'tier3' ? 'tier3-value' : 'first-form';
        differences.push({ kind, start: s.start, end: s.end, clear, decoded: against ?? given, clearBytes: utf8(clear), decodedBytes: utf8(against ?? given) });
    }
    rebuilt += text.slice(at);
    if (!sameBytes(rebuilt, decoded)) {
        let k = 0;
        while (k < rebuilt.length && rebuilt[k] === decoded[k]) k++;
        differences.push({ kind: 'literal', start: k, end: k, clear: rebuilt.slice(k, k + 60), decoded: decoded.slice(k, k + 60), clearBytes: utf8(rebuilt), decodedBytes: utf8(decoded) });
    }
    const identical = sameBytes(decoded, text);
    if (!identical && differences.length === 0) {
        let k = 0;
        while (k < text.length && text[k] === decoded[k]) k++;
        differences.push({ kind: 'literal', start: k, end: k, clear: text.slice(k, k + 60), decoded: decoded.slice(k, k + 60), clearBytes: utf8(text), decodedBytes: utf8(decoded) });
    }
    return { escape, identical, differences };
}

/** The titles a first form's comparison sets aside, the benchmark's own list: "Prof. Garcia" given back as "Valeria Garcia" is a part of the name. */
const TITLE_WORDS = new Set(['dr', 'prof', 'mr', 'mrs', 'ms', 'mx', 'miss', 'sir', 'dame']);

export const FIRST_FORM_KINDS = ['case', 'separators', 'digit-script', 'width', 'partial-name', 'another-part-of-the-name', 'other'] as const;
export type FirstFormKind = (typeof FIRST_FORM_KINDS)[number];

/**
 * What a first form given back for another writing changed, read from the two alone, the first that holds: its letters' case; what stands
 * between its letters and digits; its digits' script; its letters' width (NFKC); a part of the name for the whole, or the reverse, titles
 * aside; another part of the name, no word in common (a surname given back as the first name the write named first); anything else.
 */
export function firstFormKind(clear: string, decoded: string): FirstFormKind {
    const lower = (s: string) => s.toLowerCase();
    if (lower(clear) === lower(decoded)) return 'case';
    const kept = (s: string) => lower(s).replace(/[^\p{L}\p{N}]/gu, '');
    if (kept(clear) === kept(decoded)) return 'separators';
    const digits = (s: string) => kept(s).replace(/\p{Nd}/gu, (d) => {
        let start = d.codePointAt(0)!;
        while (start > 0 && /\p{Nd}/u.test(String.fromCodePoint(start - 1))) start--;
        return String((d.codePointAt(0)! - start) % 10);
    });
    if (digits(clear) === digits(decoded)) return 'digit-script';
    if (kept(clear.normalize('NFKC')) === kept(decoded.normalize('NFKC'))) return 'width';
    const words = (s: string): string[] => [...(lower(s).match(/[\p{L}\p{N}]+/gu) ?? [])].filter((w) => !TITLE_WORDS.has(w));
    const [a, b] = [words(clear), words(decoded)];
    if (a.length === 0 || b.length === 0) return 'other';
    if (a.every((w) => b.includes(w)) || b.every((w) => a.includes(w))) return 'partial-name';
    if (!a.some((w) => b.includes(w)) && /^[\p{L}\p{M}.' -]+$/u.test(clear) && /^[\p{L}\p{M}.' -]+$/u.test(decoded)) return 'another-part-of-the-name';
    return 'other';
}

export function isByDesign(kind: DifferenceKind): boolean {
    return (BY_DESIGN as readonly string[]).includes(kind);
}

/**
 * The differences of round trips in the columns the results publish: by kind, the first forms by what they changed, by design or a defect,
 * and a value past its family's cap apart from both.
 */
export type DifferenceTally = { byKind: Record<string, number>; byFirstForm: Record<string, number>; byDesign: number; defects: number; pastCap: number };

export function emptyTally(): DifferenceTally {
    return { byKind: {}, byFirstForm: {}, byDesign: 0, defects: 0, pastCap: 0 };
}

/**
 * Adds differences to a tally: the one reading of the sets' round trips and of the documents' route (run.ts), so that a published column
 * and its control read the same function.
 */
export function tallyDifferences(into: DifferenceTally, differences: readonly Difference[]): void {
    for (const d of differences) {
        into.byKind[d.kind] = (into.byKind[d.kind] ?? 0) + 1;
        if (d.kind === 'first-form') {
            const kind = firstFormKind(d.clear, d.decoded);
            into.byFirstForm[kind] = (into.byFirstForm[kind] ?? 0) + 1;
        }
        if (isByDesign(d.kind)) into.byDesign++;
        else if (d.kind === 'too-long') into.pastCap++;
        else into.defects++;
    }
}
