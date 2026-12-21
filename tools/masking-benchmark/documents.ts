// The documents of many pages: what each holds, written apart from the masker, and what the sealed route made of each page, read against
// it (documents.real.ts sends them; the suite holds this reading on made-up maskings). THE GROUND TRUTH is each generator's own: the
// builder's three kinds declare their persons, forms, organisations and values, and what they write undeclared is listed here from their
// source; a document from a file (the five, whose prose holds Italian, which gate 8 keeps out) carries its own list. The report's revenue
// figures, bare numbers with no currency on them, are no entity and are counted apart. WHAT A PAGE GIVES: the route's masked text and
// sealed dictionary, no spans; so each page is masked again on the same runtime, under the route's root keys and with the identities it
// was handed, which type the names it already knows, and that masking is ALIGNED with the route's (alignmentOf). Then the k-th span is
// the k-th tag of the route's text, and every reading is of the route's masking: each known surface at every occurrence the benchmark's
// own search finds, masked, partial or in clear; each person's identities across the pages; the INKWELL class within a page and across
// them. A page that does not align is said, and none of it is read.

import type { EntityType } from '../../services/masker/src/entities.ts';
import type { MaskedSpan, MaskResult } from '../../services/masker/src/pipeline/mask.ts';
import type { NerSpan } from '../../services/masker/src/ner/port.ts';
import { parseTags, type ParsedTag } from '../../packages/gbtag/src/index.ts';
import { NAME_TYPES } from '../../services/masker/src/entities.ts';
import { outcomeOf, tagTypeOf } from '../../services/masker/src/testing/gold/score.ts';
import { writeDocument, type DocumentKind, type WrittenDocument } from '../sealed/testing/documents.ts';
import { SEARCH, surfacesOf, type Search, type Truth } from './inkwell.ts';
import { keyOf } from './occurrences.ts';
import { compared, sameBytes, wholeOf, type RoundTrip } from './roundTrip.ts';

/**
 * Where the documents' reading finds a surface: the benchmark's own search, never the masker's spans (a reading of the spans alone
 * finds no occurrence in clear, and every surface of the reading's control would go unfound).
 */
const find: Search = SEARCH;

/** A surface a document holds: its type, the person it names, and the title its form begins with. */
export type Known = { readonly surface: string; readonly type: EntityType; readonly person?: string; readonly title?: string };

export type DocumentTruth = {
    readonly name: string;
    readonly sourceDoc: string;
    readonly pages: readonly string[];
    readonly known: readonly Known[];
    /** A word no recognition takes, the search's positive control: found in clear. */
    readonly sentinel: string;
};

/** What the builder's kinds write and do not declare, read from tools/sealed/testing/documents.ts and typed here. */
const UNDECLARED: Readonly<Record<DocumentKind, readonly Known[]>> = {
    contract: [
        { surface: '14 Quayside Road, Aberdeen AB11 5PW', type: 'ADDRESS' },
        { surface: '900 Harbor Boulevard, Oakland, CA 94607', type: 'ADDRESS' },
        ...['Rotterdam', 'Felixstowe', 'London', 'England', 'Wales'].map((surface) => ({ surface, type: 'LOCATION' as const })),
    ],
    statement: [
        { surface: '27 Market Street, Leeds LS1 6DT', type: 'ADDRESS' },
        { surface: '60-16-13', type: 'IDENTIFIER' },
    ],
    report: ['Leeds', 'Rotterdam', 'Osaka', 'Toronto', 'Lyon', 'Melbourne', 'London'].map((surface) => ({ surface, type: 'LOCATION' as const })),
};

/** The types of the values the builder's kinds declare, by the value. */
const VALUE_TYPES: Readonly<Record<string, EntityType>> = {
    't.lindqvist@brightwater.example': 'EMAIL', '+1 415 555 0142': 'PHONE', 'GB82 WEST 1234 5698 7654 32': 'IDENTIFIER', '$1,250,000.00': 'AMOUNT',
    'GB29 NWBK 6016 1331 9268 19': 'IDENTIFIER', '31926819': 'IDENTIFIER', 'e.vance@example.test': 'EMAIL', '+44 20 7946 0958': 'PHONE',
    'investors@corvane.example': 'EMAIL', '+44 113 496 0716': 'PHONE',
};

/**
 * The sums the builder's statement and contract write and do not declare -- a transaction, a balance, a salary, a liability's cap --, read off
 * the pages by the builder's own money format (`money` in tools/sealed/testing/documents.ts: a dollar sign, the whole dollars grouped by
 * commas, two decimals) with the sign a line writes before them. The format is the generator's, never the masker's.
 */
const MONEY = /[+-]?\$\d{1,3}(?:,\d{3})*\.\d{2}(?!\d)/g;

/** The titles the builder's forms begin with: "Ms. Okonkwo"; "M. Okonkwo" is an initial, no title. */
const TITLES = ['Ms.', 'Mr.', 'Dr.'];

/** A document of the builder's, with its truth. */
export function builderDocument(kind: DocumentKind, pages: number): DocumentTruth {
    const d: WrittenDocument = writeDocument(kind, pages);
    const known: Known[] = [
        ...d.persons.flatMap((p) => p.forms.map((surface) => {
            const title = TITLES.find((t) => surface.startsWith(`${t} `));
            return { surface, type: 'PERSON' as const, person: p.name, ...(title === undefined ? {} : { title }) };
        })),
        ...d.organizations.map((surface) => ({ surface, type: 'ORGANIZATION' as const })),
        ...d.values.map((surface) => {
            const type = VALUE_TYPES[surface];
            if (type === undefined) throw new Error(`${kind}: the value ${surface} has no type here`);
            return { surface, type };
        }),
        ...UNDECLARED[kind],
    ];
    const declared = new Set(known.map((k) => k.surface));
    const sums = kind === 'report' ? [] : [...new Set(d.pages.flatMap((page) => page.match(MONEY) ?? []))].filter((s) => !declared.has(s));
    return { name: `${kind}-${pages}`, sourceDoc: d.sourceDoc, pages: d.pages, known: [...known, ...sums.map((surface) => ({ surface, type: 'AMOUNT' as const }))], sentinel: d.sentinel };
}

/**
 * The reading's positive control, planted: the INKWELL class on purpose, in no defect of the masker's -- a company and a town, "Apple" and
 * "Reading", masked on its first page, and the fruit and the verb on its second left by the masker's own rules (no name read in "an apple"
 * nor in "after reading"; the propagation's case rule). A reading that misses either is no measure (run.ts, DOCUMENT_CONTROL).
 */
export function plantedDocument(): DocumentTruth {
    return {
        name: 'planted-case',
        sourceDoc: 'pdf_0000000000000043',
        pages: [
            'Apple Inc. announced its results today. Apple shares rose in early trading. The team moved to Reading in 2019 and works in the Reading office.',
            'At lunch she ate an apple and a pear. After reading the report twice, she signed it. Note: the quibblewick reference on a card payment is the merchant\'s own terminal label.',
        ],
        // No known surface: the fruit and the verb are homonyms of the company and the town, and a known "Apple" would count them, found in
        // any case, as the company left in clear -- two leaks of no entity in every reading. The control is the masker's own class, which
        // the reading finds from the route's spans alone.
        known: [],
        sentinel: 'quibblewick',
    };
}

/** The builder's nine: each kind at 10, 30 and 100 pages. */
export function builderDocuments(): DocumentTruth[] {
    return (['contract', 'statement', 'report'] as const).flatMap((kind) => [10, 30, 100].map((pages) => builderDocument(kind, pages)));
}

/** A masked text with every tag written as its type alone, a Tier 3 tag with its counter: what two maskings of one text under two roots share. */
export function structureOf(masked: string): string {
    let out = '';
    let at = 0;
    for (const tag of parseTags(masked)) {
        const shape = tag.kind === 'tier12' ? `[${tag.type}]` : tag.kind === 'tier3' ? `[${tag.type}_${tag.counter}]` : masked.slice(tag.start, tag.end);
        out += masked.slice(at, tag.start) + shape;
        at = tag.end;
    }
    return out + masked.slice(at);
}

/**
 * The benchmark's masking of a page beside the route's masked text of it, and, where the reading holds them, the route's own value of each
 * of its tags, in order (documents.real.ts decodes them with the Space's key; null where the route's dictionary holds none: a card, a
 * redaction, a value past its family's cap), and the places of those it holds too_long: what proves a border no text stands on.
 */
export type PageMasking = {
    readonly text: string; readonly route: string; readonly masked: string; readonly spans: readonly MaskedSpan[]; readonly model: readonly NerSpan[];
    readonly routeValues?: ReadonlyArray<string | null>;
    readonly routePastCap?: readonly number[];
};

/** A page's two maskings: one masking; not; or not proven one for a border only values held past their family's cap stand on. */
export type Alignment = 'aligned' | 'unaligned' | 'past-cap';

/**
 * Whether the benchmark's masking of a page and the route's are one masking: one text, each tag written as its type (a Tier 3 tag with
 * its counter); and where two spans touch, a border the structure cannot see move, each side the route holds proving it by its own value,
 * the text under the benchmark's span byte for byte; a side held past its cap proves nothing. An unaligned page is refused, never misread.
 */
export function alignmentOf(m: PageMasking): Alignment {
    if (structureOf(m.masked) !== structureOf(m.route)) return 'unaligned';
    const pastCap = new Set(m.routePastCap ?? []);
    let unproven = false;
    for (let k = 0; k + 1 < m.spans.length; k++) {
        if (m.spans[k]!.end !== m.spans[k + 1]!.start) continue;
        const held = [k, k + 1].filter((j) => !pastCap.has(j));
        if (held.length === 0) unproven = true;
        for (const j of held) {
            const value = m.routeValues?.[j];
            if (value === undefined || value === null || !sameBytes(value, m.text.slice(m.spans[j]!.start, m.spans[j]!.end))) return 'unaligned';
        }
    }
    return unproven ? 'past-cap' : 'aligned';
}

/**
 * A page as the reading keeps it, from the route's masked text, its value of each tag (`resolve`, opened with the Space's key) and the
 * benchmark's own masking: the route's values, those held too_long apart, and its round trip on the benchmark's spans unless a border is
 * disproven, a value held too_long read against the benchmark's own (wholeOf); a border past-cap values alone stand on moves no difference.
 */
export function routePageOf(text: string, route: string, resolve: (tag: ParsedTag) => string | null | undefined,
    own: { readonly result: MaskResult | null; readonly spans: readonly MaskedSpan[]; readonly model: readonly NerSpan[] }): { readonly page: PageMasking; readonly trip: Omit<RoundTrip, 'pieces' | 'largestPiece'> & { readonly aligned: boolean } } {
    const parsed = parseTags(route);
    const page: PageMasking = {
        text, route, masked: own.result?.masked ?? '', spans: own.spans, model: own.model,
        routeValues: parsed.map((tag) => resolve(tag) ?? null), routePastCap: parsed.flatMap((tag, j) => (resolve(tag) === null ? [j] : [])),
    };
    const alignment = own.result === null ? 'unaligned' : alignmentOf(page);
    const spans = alignment === 'unaligned' ? [] : own.spans.map((s, j) => ({ ...s, tag: route.slice(parsed[j]!.start, parsed[j]!.end) }));
    return { page, trip: { ...compared(text, route, resolve, spans, own.result === null ? [] : wholeOf(own.result, own.spans)), aligned: alignment === 'aligned' } };
}

export type Occurrence = { readonly page: number; readonly start: number; readonly end: number; readonly written: string; readonly outcome: 'masked' | 'partial' | 'clear'; readonly tags: readonly string[] };

/** A surface of the masker's in the document: how it was written, and every occurrence of it on every page. */
export type DocumentSurface = {
    readonly surface: string;
    readonly written: readonly string[];
    readonly types: readonly string[];
    readonly maskedPages: number;
    readonly occurrences: number;
    readonly masked: number;
    /** Left in clear or in part: on a page where the masker masked the surface too, and on a page where it masked it nowhere. */
    readonly leftOnItsPage: number;
    readonly leftElsewhere: number;
    readonly overEntities: number;
    /** Left occurrences that leave a letter or digit of a known surface, inside them, under no span: the leaks among them. */
    readonly leaking: number;
    readonly causes: Readonly<Record<string, number>>;
    readonly rows: ReadonlyArray<Occurrence & { readonly cause: string; readonly entity: boolean; readonly leak: boolean }>;
};

export type DocumentReading = {
    readonly pages: number;
    /** The pages read nowhere, unaligned; and among them, apart, those a border only values held past their family's cap stand on left so. */
    readonly unaligned: readonly number[];
    readonly pastCap: readonly number[];
    /** Per known surface: its occurrences, how many masked, partial and in clear, and those left. */
    readonly known: ReadonlyArray<{ readonly surface: string; readonly type: string; readonly occurrences: number; readonly masked: number; readonly partial: number; readonly clear: number; readonly left: readonly Occurrence[]; readonly tagTypes: Readonly<Record<string, number>> }>;
    /** Per person: the identities of a name its occurrences carry -- a tag of a name's type, never an e-mail's over a first name inside the
     * person's own address --, and each identity's type, forms and pages. */
    readonly persons: ReadonlyArray<{ readonly person: string; readonly identities: number; readonly byIdentity: ReadonlyArray<{ readonly id: string; readonly type: string; readonly forms: readonly string[]; readonly pages: number; readonly first: number; readonly last: number }> }>;
    /** The INKWELL class over the document: each surface the masker masked on a page, left at an occurrence of any page. */
    readonly inkwell: readonly DocumentSurface[];
    /** The masker's surfaces in the document, and those masked at every occurrence of every page: each surface as written once, a surface in
     * another case another one. */
    readonly surfaces: number;
    readonly maskedEverywhere: number;
    /** The same surfaces never whole in clear at any occurrence, one masked in part allowed: the route's masked text searched for the surface
     * whole. */
    readonly neverWholeInClear: number;
    /** The report's revenue figures, cell by cell (`revenueOf`): no entity, counted apart. */
    readonly revenue: Revenue;
};

/**
 * A row of the revenue table the builder's report writes (tools/sealed/testing/documents.ts, its report: "<region> | Q1 | Q2 | Q3 |
 * Headcount" under "Revenue by region, in thousands of dollars"): three quarters' figures and a headcount, bare numbers.
 */
const REVENUE_ROW = /^[^|\n]+ \| (\d+) \| (\d+) \| (\d+) \| (\d+)$/dgm;

/** The revenue figures of a document's pages: the rows, the figures (three a row) masked, in part or in clear, and the headcounts in clear. */
export type Revenue = { readonly rows: number; readonly cells: number; readonly masked: number; readonly partial: number; readonly clear: number; readonly headcountsInClear: number };

/**
 * The revenue figures, read on each page's text by the generator's own row format and held to the route's masking of the page: no leaks
 * but the per-project masking profile's, so the reading counts them apart, never among the known surfaces.
 */
function revenueOf(pages: ReadonlyArray<{ readonly m: PageMasking }>): Revenue {
    let rows = 0;
    const got: Array<'masked' | 'partial' | 'clear'> = [];
    let headcountsInClear = 0;
    for (const { m } of pages) {
        for (const row of m.text.matchAll(REVENUE_ROW)) {
            rows++;
            const at = row.indices!;
            const cells = [1, 2, 3].map((g) => ({ start: at[g]![0], end: at[g]![1] }));
            got.push(...outcomesOver(m.text, m, cells));
            if (outcomesOver(m.text, m, [{ start: at[4]![0], end: at[4]![1] }])[0] === 'clear') headcountsInClear++;
        }
    }
    return { rows, cells: got.length, masked: got.filter((o) => o === 'masked').length, partial: got.filter((o) => o === 'partial').length, clear: got.filter((o) => o === 'clear').length, headcountsInClear };
}

/** The stretch of an occurrence a reader masks: the form less its title. */
function owedOf(text: string, start: number, end: number, k: Known): { readonly start: number; readonly end: number } {
    if (k.title === undefined) return { start, end };
    let at = start + k.title.length;
    while (at < end && /\s/u.test(text[at]!)) at++;
    return { start: at, end };
}

/** Each stretch's outcome under a page's masking, by the sets' own scorer. */
function outcomesOver(text: string, m: PageMasking, stretches: ReadonlyArray<{ readonly start: number; readonly end: number }>): Array<'masked' | 'partial' | 'clear'> {
    if (stretches.length === 0) return [];
    return outcomeOf(
        { id: 'page', form: '', text, shapes: [], entities: stretches.map((s) => ({ start: s.start, end: s.end, type: 'PERSON' as const, surface: text.slice(s.start, s.end) })), controls: [] },
        { masked: m.masked, spans: m.spans },
    ).entities.map((e) => e.outcome);
}

/** A document read from its pages' maskings, page k of `maskings` the document's page k + 1. */
export function readDocument(doc: DocumentTruth, maskings: readonly PageMasking[]): DocumentReading {
    const pages = maskings.map((m, k) => {
        const alignment = alignmentOf(m);
        const aligned = alignment === 'aligned';
        const routeTags = aligned ? parseTags(m.route).map((t) => m.route.slice(t.start, t.end)) : [];
        if (aligned && routeTags.length !== m.spans.length) throw new Error(`page ${k + 1}: ${routeTags.length} tags for ${m.spans.length} spans`);
        return { page: k + 1, m, alignment, aligned, routeTags };
    });
    const read = pages.filter((p) => p.aligned);
    // The known surfaces, at every occurrence the search finds, with the route's tags over the stretch a reader masks.
    const knownOccurrences = doc.known.map((k) => read.flatMap((p) => {
        const found = find(p.m.text, k.surface, p.m.spans).map((o) => ({ ...o, owed: owedOf(p.m.text, o.start, o.end, k) }));
        const got = outcomesOver(p.m.text, p.m, found.map((o) => o.owed));
        return found.map((o, i): Occurrence => ({
            page: p.page, start: o.start, end: o.end, written: p.m.text.slice(o.start, o.end), outcome: got[i]!,
            tags: p.m.spans.flatMap((s, j) => (s.start < o.owed.end && o.owed.start < s.end ? [p.routeTags[j]!] : [])),
        }));
    }));
    const known = doc.known.map((k, i) => {
        const all = knownOccurrences[i]!;
        // The types of the route's tags over each occurrence, one count an occurrence: a form under another type's tag is mistyped there.
        const tagTypes: Record<string, number> = {};
        for (const o of all) {
            const types = [...new Set(o.tags.map((tag) => tagTypeOf(tag) ?? 'none'))].sort().join('+') || 'none';
            tagTypes[types] = (tagTypes[types] ?? 0) + 1;
        }
        return {
            surface: k.surface, type: k.type, occurrences: all.length, masked: all.filter((o) => o.outcome === 'masked').length,
            partial: all.filter((o) => o.outcome === 'partial').length, clear: all.filter((o) => o.outcome === 'clear').length,
            left: all.filter((o) => o.outcome !== 'masked'), tagTypes,
        };
    });
    const persons = [...new Set(doc.known.flatMap((k) => (k.person === undefined ? [] : [k.person])))].map((person) => {
        const ids = new Map<string, { type: string; forms: Set<string>; pages: Set<number> }>();
        doc.known.forEach((k, i) => {
            if (k.person !== person) return;
            for (const o of knownOccurrences[i]!) {
                for (const tag of o.tags) {
                    const parsed = parseTags(tag)[0];
                    if (parsed?.kind !== 'tier12' || !(NAME_TYPES as readonly string[]).includes(parsed.type)) continue;
                    const entry = ids.get(parsed.id) ?? { type: parsed.type, forms: new Set<string>(), pages: new Set<number>() };
                    entry.forms.add(k.surface);
                    entry.pages.add(o.page);
                    ids.set(parsed.id, entry);
                }
            }
        });
        const byIdentity = [...ids].map(([id, e]) => ({ id, type: e.type, forms: [...e.forms].sort(), pages: e.pages.size, first: Math.min(...e.pages), last: Math.max(...e.pages) }));
        return { person, identities: ids.size, byIdentity };
    });
    // Each page's own surfaces, the causes read on the page that masked them; then every surface of the document on every page.
    const truthOf = (page: number): Truth[] => doc.known.flatMap((k, i) => knownOccurrences[i]!.filter((o) => o.page === page)
        .map((o) => ({ ...owedOf(pages[page - 1]!.m.text, o.start, o.end, k), type: k.type })));
    const own = new Map(read.map((p) => [p.page, surfacesOf({ text: p.m.text, masked: p.m.masked, spans: p.m.spans, model: p.m.model }, truthOf(p.page), find)]));
    const surfaces = new Map<string, { written: Set<string>; types: Set<string>; maskedPages: Set<number> }>();
    for (const [page, list] of own) {
        for (const s of list) {
            if (s.masked === 0) continue;
            const key = keyOf(s.surface);
            const entry = surfaces.get(key) ?? { written: new Set<string>(), types: new Set<string>(), maskedPages: new Set<number>() };
            for (const span of pages[page - 1]!.m.spans) {
                const written = pages[page - 1]!.m.text.slice(span.start, span.end).trim();
                if (keyOf(written) === key) entry.written.add(written);
            }
            for (const t of s.types) entry.types.add(t);
            entry.maskedPages.add(page);
            surfaces.set(key, entry);
        }
    }
    const inkwell: DocumentSurface[] = [];
    const everywhere = new Map<string, boolean>();
    const whole = new Map<string, boolean>();
    for (const [key, entry] of surfaces) {
        let occurrences = 0;
        let masked = 0;
        const rows: Array<Occurrence & { readonly cause: string; readonly entity: boolean; readonly leak: boolean }> = [];
        for (const p of read) {
            const mine = own.get(p.page)!.find((s) => keyOf(s.surface) === key && s.masked > 0);
            if (mine !== undefined) {
                occurrences += mine.occurrences;
                masked += mine.masked;
                for (const l of mine.left) rows.push({ page: p.page, start: l.start, end: l.end, written: l.written, outcome: l.outcome, tags: [], cause: l.gate === undefined ? l.cause : `${l.cause}:${l.gate}`, entity: l.entity, leak: l.leak });
                continue;
            }
            const found = find(p.m.text, key, p.m.spans);
            const got = outcomesOver(p.m.text, p.m, found);
            const truth = truthOf(p.page);
            found.forEach((o, i) => {
                occurrences++;
                if (got[i] === 'masked') { masked++; return; }
                const over = truth.filter((t) => t.start < o.end && o.start < t.end).map((t) => ({ start: Math.max(t.start, o.start), end: Math.min(t.end, o.end) }));
                const leak = outcomesOver(p.m.text, p.m, over).some((x) => x !== 'masked');
                rows.push({ page: p.page, start: o.start, end: o.end, written: p.m.text.slice(o.start, o.end), outcome: got[i]!, tags: [], cause: 'masked-on-another-page', entity: over.length > 0, leak });
            });
        }
        for (const written of entry.written) {
            everywhere.set(written, rows.length === 0);
            whole.set(written, !rows.some((r) => r.outcome === 'clear'));
        }
        if (rows.length === 0) continue;
        const causes: Record<string, number> = {};
        for (const r of rows) causes[r.cause] = (causes[r.cause] ?? 0) + 1;
        inkwell.push({
            surface: [...entry.written][0] ?? key, written: [...entry.written].sort(), types: [...entry.types].sort(), maskedPages: entry.maskedPages.size, occurrences, masked,
            leftOnItsPage: rows.filter((r) => r.cause !== 'masked-on-another-page').length, leftElsewhere: rows.filter((r) => r.cause === 'masked-on-another-page').length,
            overEntities: rows.filter((r) => r.entity).length, leaking: rows.filter((r) => r.leak).length, causes, rows,
        });
    }
    return {
        pages: pages.length, unaligned: pages.filter((p) => !p.aligned).map((p) => p.page), pastCap: pages.filter((p) => p.alignment === 'past-cap').map((p) => p.page),
        known, persons, inkwell,
        surfaces: everywhere.size, maskedEverywhere: [...everywhere.values()].filter(Boolean).length, neverWholeInClear: [...whole.values()].filter(Boolean).length,
        revenue: revenueOf(read),
    };
}
