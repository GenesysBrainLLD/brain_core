// The stages that work on spans, for one text, in their order, and the one copy of that order: the readings, every one the rules and the
// model give of a piece, each with its category (categories.ts); the gates on the model's names (gates.ts); their propagation
// (propagation.ts); the extension of every name over its affixes (tags/extend.ts); the profile's decision, one per identity, with the
// containers that decide for what they hold by nature (decision.ts); the addresses, each its parts; the precedence over the masked
// readings, every loser keeping what no winner covers (readings.ts). A name the write masks or the registry knows is found inside a URL by
// its words and masked where it stands (urls.ts); what the model reads in the URLs' own text is taken after the precedence, where no span
// stands (ner/windows.ts). A name's tag takes the registry's type where it knows the name, else the vote of its identity's masked readings.
// What comes before -- the escape, the windows, the canonicals, the coreference, the tags -- is mask()'s (pipeline/mask.ts). No module
// logs: the counts returned are the hooks, never a surface.

import { ESCAPE, escapeAt, pinned, unescapeLiterals } from '../../../../packages/gbtag/src/index.ts';
import { type Category, DEFAULT_PROFILE, type DecidingContainer, isCategory, masks, NESTED_BY_NATURE, type Profile, type Reading, TAG_TYPE } from '../categories.ts';
import { isARate, numbersWhole, percentagesWritten } from '../detectors/amount.ts';
import { writtenAsABic } from '../detectors/identifiers.ts';
import { isMark, readDigits } from '../detectors/separators.ts';
import { DETECTOR_CATEGORY, type DetectorSpan } from '../detectors/types.ts';
import { type EntityType, NAME_TYPES, type NameType, TIER3_TYPES } from '../entities.ts';
import type { NerSpan } from '../ner/port.ts';
import { SealedSet } from '../sealed.ts';
import { extendNameSpanOfPinned } from '../tags/extend.ts';
import { canonicalName } from '../tags/normalize.ts';
import { addressesOf, knownRests, type Part, restOf, restUnder, wholeUnder } from './address.ts';
import { type Candidate, codePointAt, codePointBefore, fromDetector, fromNer, isModelName, type NameCandidate, type ValueCandidate } from './candidate.ts';
import { Bodies } from './bodies.ts';
import { decide, type Voter } from './decision.ts';
import { Dictionary, type Edges, marked, type Marked } from './dictionary.ts';
import { asFolded, type Folded, foldText, holdsAsFolded, pointView, unfolded } from './fold.ts';
import { failedGate, type GateName, gateNames } from './gates.ts';
import { Occupancy, reachOf } from './occupancy.ts';
import { holdsItsKind, holdsSpokenNumber, modelValueCanonical, openingAt } from './modelValues.ts';
import { choose, type Contender, firstWhere, surer, uncovered } from './readings.ts';
import { propagateNames } from './propagation.ts';
import { type Url, urlsOf, urlWords, urlWritingCanonical } from './urls.ts';

/** How the resolution reads the project: its profile, and the registry's saved type of a name's identity, by canonical. */
export type ResolveContext = {
    readonly profile: Profile;
    /** What MaskDeps.knownTypes says of the identity a name's canonical mints, or undefined (mask.ts). */
    readonly knownName: (canonical: string) => NameType | undefined;
    /**
     * The readings the second reading gave, by `start:end:category` (mask.ts): read out of a switched-off container's text alone, out of
     * context, they mask where they stand, and are no surface to carry nor a name to look up inside another released reading -- carried,
     * "LTD" and "LIMITED", read as persons in an organization's name alone, would be masked at every capitalized occurrence in a ledger.
     */
    readonly second?: ReadonlySet<string>;
    /**
     * Whether the registry holds names (mask.ts: a MaskDeps.knownTypes that is not empty): then a name is looked up inside a released reading
     * over as many words as the scan's bound, whatever this write masks (HELD_WORDS_MOST).
     */
    readonly knowsNames?: boolean;
    /** The stretches a contract writes around a typed write's values (calls/ingestMask.ts): read as any text, no reading's and no span's (besideWords). */
    readonly words?: ContractWords;
};

/** A contract's words by place: `all` of them, and those `between` its values, the marks inside a value aside. */
export type ContractWords = { readonly all: Occupancy; readonly between: Occupancy };

/** What a value of a typed write holds of a reading past its edge, a line of it at most, and what a text's masking holds of that reading there, `held` (lostParts). */
export type LostPart = { readonly start: number; readonly end: number; readonly held: { readonly start: number; readonly end: number } };

const NO_REGISTRY: ResolveContext = { profile: DEFAULT_PROFILE, knownName: () => undefined };

/** A span of the final masking: a winner of the precedence or a piece a loser kept, with the container it masks whole. */
export type FinalSpan = Candidate & {
    readonly whole?: 'address' | 'email' | 'organization';
    /** A span inside a URL: its own writing's identity where its identity is written another way too (mask.ts), so that the URL comes back as written. */
    readonly inUrl?: true;
    /** A name the scan found inside a URL: the coreference never reads it (mask.ts), so that nothing outside its URL moves with it. */
    readonly foundInUrl?: true;
    /** A reading of the URLs' own text (THE URLS' OWN TEXT): its writing's identity always, read by no coreference (mask.ts). */
    readonly fromUrl?: true;
};

/** A reading and its decision, for the measures (maskDetailed): where, as what, masked or not. */
export type DecidedReading = { readonly start: number; readonly end: number; readonly category: Reading; readonly on: boolean };

/**
 * A switched-off container, by place: the text the model reads again alone under a profile (mask.ts, the second reading) -- an
 * organization, an e-mail or a host a rule read, or the model's address read whole where the profile switches every part off.
 */
export type OffContainer = { readonly start: number; readonly end: number; readonly container: DecidingContainer | 'address' };

export type ResolvedSpans = {
    readonly spans: readonly FinalSpan[];
    /** Every reading, decided: what the measures read of the categories over a span. Never a product's output. */
    readonly readings: readonly DecidedReading[];
    /** The name readings of the URLs' own text the profile releases, off: what the keys read beside `readings` (pipeline/clearNames.ts). */
    readonly urlReleased: readonly DecidedReading[];
    readonly offContainers: readonly OffContainer[];
    /** A typed write's data read past a value's edge, by their parts: where one stays in clear, no tag can stand for it, and the write is refused. */
    readonly lost: readonly LostPart[];
    readonly counts: {
        readonly gated: Readonly<Record<GateName, number>>;
        /** The model's values that hold no character of their kind, dropped (modelValues.ts, holdsItsKind). */
        readonly valueless: number;
        /** The model's values a rule's value of their category stands over, dropped: the rule's span is the value. */
        readonly ruled: number;
        readonly propagated: number;
        readonly extended: number;
        readonly dropped: number;
        readonly remainders: number;
        readonly residue: number;
    };
};

/**
 * The positions of the second unit of each escape of two -- ⟦⟦, and ⟦ with a bracket's code --, and the escapes that
 * stand for a bracket, keyed by the offset right after them, read left to right as the escape wrote them.
 */
export function escapePositions(text: string): {
    readonly interior: ReadonlySet<number>;
    readonly brackets: ReadonlyMap<number, { readonly at: number; readonly bracket: string }>;
} {
    const interior = new Set<number>();
    const brackets = new Map<number, { readonly at: number; readonly bracket: string }>();
    for (let i = 0; i < text.length; i++) {
        const escape = escapeAt(text, i);
        if (escape === null) continue;
        if (escape.length === 2) interior.add(i + 1);
        if (escape.clear !== ESCAPE) brackets.set(i + escape.length, { at: i, bracket: escape.clear });
        i += escape.length - 1;
    }
    return { interior, brackets };
}

/**
 * Every border off an escape of two units, which stands for one clear character -- a U+27E6, or a bracket's code --: a span never
 * starts or ends between its halves. Done before the precedence, so that two spans that meet between the halves cannot overlap after it:
 * moved after, they would, both values would hold the U+27E6, and the decode would give it twice.
 */
export function snapToEscapes<T extends { readonly start: number; readonly end: number }>(text: string, candidates: readonly T[]): T[] {
    const { interior } = escapePositions(text);
    if (interior.size === 0) return [...candidates];
    return candidates.map((c) => {
        const start = interior.has(c.start) ? c.start - 1 : c.start;
        const end = interior.has(c.end) ? c.end + 1 : c.end;
        return start === c.start && end === c.end ? c : { ...c, start, end };
    });
}

/** A reading as the resolution carries it: the span the stages after read, its category, and its place at the precedence. */
type Read = Contender & {
    readonly candidate: Candidate;
    readonly category: Reading;
    /** Masked whatever the profile says: a piece of a masked reading, a name held inside a container, an address masked whole. */
    readonly masked?: boolean;
    /** The voter it is, or the one it is a piece of, or whose identity it holds; -1 for an address's reading of its own. */
    readonly voter: number;
    readonly whole?: 'address' | 'email' | 'organization';
};

const TIER3: readonly string[] = TIER3_TYPES;
const NAME_CATEGORY: Readonly<Record<NameType, Category>> = { PERSON: 'person', ORGANIZATION: 'organization', LOCATION: 'city' };

/** A candidate's category: a rule's, its own or its detector's; a name's, its reading's, or its type's where a surface carried none. */
export function categoryOf(c: Candidate): Reading {
    if (c.source === 'detector') return c.category ?? DETECTOR_CATEGORY[c.detector];
    return c.category ?? NAME_CATEGORY[c.type as NameType] ?? 'person';
}

/** A name's canonicals under the three name types, each once, the empty one none: the keys of its identity (decision.ts). */
function nameCanonicals(value: string): string[] {
    return [...new Set(NAME_TYPES.map((type) => canonicalName(value, type)))].filter((c) => c !== '');
}

/**
 * A name the registry knows, by the canonical it knows and the type it saved: asked under its own type's canonical first, then each name
 * type's; undefined where it knows none. What decides a name span's canonical and tag first (resolveSpans), and a part of a derived text's
 * reading's (pipeline/derived.ts).
 */
export function knownNameOf(value: string, type: NameType, knownName: (canonical: string) => NameType | undefined): { readonly type: NameType; readonly canonical: string } | undefined {
    for (const t of [type, ...NAME_TYPES]) {
        const k = canonicalName(value, t);
        const saved = k === '' ? undefined : knownName(k);
        if (saved !== undefined) return { type: saved, canonical: k };
    }
    return undefined;
}

/** The keys of a value's identity: its canonical under its tag type, a Tier 3 value its text; a card none, and an address read whole none. */
function valueKeys(c: Candidate, category: Reading, value: string): string[] {
    if (c.type === 'CARD' || category === 'address') return [];
    if (TIER3.includes(c.type)) return [`${c.type}|=${value}`];
    const canonical = c.source === 'detector' ? c.canonical : modelValueCanonical(category, value);
    return [...(canonical === undefined || canonical === '' ? [] : [`${c.type}|${canonical}`]), ...bodyKeys(category, value)];
}

/**
 * The identifiers whose value is its characters, whatever separates them: one number written "40308669" and "4030 8669", or read under two
 * categories whose canonicals' prefixes differ (an account's and a customer number's, a sort code's and an invoice's), is one identity. Keyed by
 * their canonicals and texts alone they would be two, and a profile that switches one category off would send the other's digits to clear.
 */
const BODY_KEYED: ReadonlySet<Reading> = new Set<Reading>(['bank_account', 'iban', 'bank_code', 'national_id', 'tax_id', 'passport', 'driving_licence',
    'case_number', 'invoice_number', 'customer_number', 'cheque_number', 'other_reference']);

/** An identifier's characters but for separators and case; none for a value of another kind. */
function bodyOf(category: Reading, value: string): string | undefined {
    if (!BODY_KEYED.has(category)) return undefined;
    const body = value.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
    return body === '' ? undefined : body;
}

/**
 * An identifier's key of its characters. A username's, the key of its text without its "@" and with its separators read as spaces: one
 * handle, "@quillonr", "quillon_r" or "quillon.r", and the person "quillonr" or "Quillon R" are one identity. Its "@" and its separators as
 * NFKC writes them, as its text's key reads it (textKeys): a full-width low line or commercial at, or a small full stop, are the handle's.
 */
function bodyKeys(category: Reading, value: string): string[] {
    if (category === 'username') {
        const read = value.normalize('NFKC');
        const bare = read.startsWith('@') ? read.slice(1) : read;
        const spaced = bare.replace(/[_.-]+/gu, ' ');
        return [...new Set([...(bare === read ? [] : textKeys(bare)), ...(spaced === bare ? [] : textKeys(spaced))])];
    }
    const body = bodyOf(category, value);
    return body === undefined ? [] : [`body|${body}`];
}


const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const LETTER = /\p{L}/u;
/** What stands inside a word to the scan of a released reading, as its fold reads it: a letter or a digit, the modifier letter apostrophe
 * an apostrophe (pipeline/fold.ts): else a value the fold finds before "ʼs" would be refused on the text. */
const IN_A_WORD = /(?!ʼ)[\p{L}\p{N}]/u;
const DIGIT = /\p{Nd}/u;

/**
 * The key of a reading's text, whatever its category: two readings of one text in one write are one identity, so one decision -- a bank
 * account read as one here and as a customer number there, a handle as a username and as a person. Keyed by its category's canonical alone, one
 * string of the floor would be two identities, and a profile that switches the other category off would send its digits to clear.
 */
function textKeys(value: string): string[] {
    const key = value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
    return key === '' ? [] : [`text|${key}`];
}
/**
 * Whether a reading is the second reading's (mask.ts): the model's, at a place and of a category the second reading gave and the first did
 * not. A rule's reading of the same stretch is the rule's: skipped with it, an account the rule read beside its label, which the second
 * reading read too inside an organization's name, would be looked up nowhere, and would stand in clear inside another.
 */
function outOfContext(ctx: ResolveContext, c: Candidate): boolean {
    return c.source === 'ner' && ctx.second?.has(`${c.start}:${c.end}:${categoryOf(c)}`) === true;
}

/** The fewest words a name this write masks is looked up by inside a released reading: the write's longest masked name's, if longer. */
const HELD_WORDS = 6;
/**
 * The most words a name is looked up by inside a released reading, and the words a name the registry knows is looked up by whatever this
 * write masks: the registry holds ids, not names, and bounded by the write's own longest name a longer known name would stand in clear. A
 * model's name of more is a stretch, no name (declared). Each released reading costs its words this many windows at most.
 */
const HELD_WORDS_MOST = 16;
/** The fewest words of a name taken from inside a URL: one word alone there may be a word ("news", a month), and the case cannot tell. */
const URL_NAME_WORDS_LEAST = 2;

/** Whether a stretch lies inside a URL the text writes: its host, its path, its query or its fragment. */
function insideUrl(urls: readonly Url[], s: { readonly start: number; readonly end: number }): boolean {
    let lo = 0;
    let hi = urls.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (urls[mid]!.end <= s.start) lo = mid + 1;
        else hi = mid;
    }
    return lo < urls.length && urls[lo]!.start <= s.start && s.end <= urls[lo]!.end;
}

/** Where a value may stand whole inside a released reading: after no letter or digit, and before none. */
const VALUE_EDGES: Edges = Object.freeze({ startsAfterNo: /[\p{L}\p{N}]/u, endsBeforeNo: /[\p{L}\p{N}]/u });

/** The text as the scan of a released reading reads it: folded, and marked for the dictionary of values. */
type ScanView = { readonly folded: Folded; readonly marked: Marked };
/** The fewest letters or digits a value of Tier 3 held inside a released reading holds. */
const HELD_LEAST = 3;
const HELD_CHARACTER = /[\p{L}\p{N}]/gu;
/** A letter or a digit a model's value holds beyond a rule's number: another cell's, or a name's. */
const ANOTHER_CHARACTER = /[\p{L}\p{N}]/u;
/**
 * The sums the model read that are the text's percentages, and are left as written: each can only be a percentage (detectors/amount.ts, isARate),
 * and nothing else is read over it, by the model or by a rule -- an age or a login that a percent sign follows stays what is read there. A text's
 * percentages go together: where any it writes is under another reading, or may be a sum, none is left, and no tag stands for one beside another
 * in clear.
 */
function percentagesOf(text: string, sums: readonly Candidate[], read: readonly NerSpan[], rules: readonly DetectorSpan[]): ReadonlySet<Candidate> {
    if (sums.length === 0) return new Set();
    const view = readDigits(text);
    const masked = new Occupancy(text.length);
    for (const span of read) if (span.category !== 'amount') masked.add(span);
    for (const span of rules) masked.add(span);
    const left = new Set(sums.filter((sum) => isARate(view, sum.start, sum.end) && !masked.overlaps(sum)));
    for (const sum of sums) if (!left.has(sum)) masked.add(sum);
    return percentagesWritten(view).some((at) => masked.covers(at)) ? new Set() : left;
}

/** The most rounds of the decision: each masks more than the one before, so they end long before. */
const ROUNDS = 8;

export function resolveSpans(text: string, detected: readonly DetectorSpan[], modelled: readonly NerSpan[], ctx: ResolveContext = NO_REGISTRY): ResolvedSpans {
    const { rules: detectorSpans, read: nerSpans, cut: parted } = ctx.words === undefined ? { rules: detected, read: modelled, cut: [] } : besideWords(text, detected, modelled, ctx.words, ctx.profile);
    // A span of any family whose start or end falls inside a number's writing takes it whole (detectors/amount.ts, numbersWhole): a rule's and
    // a model's value here, a model's name once the gates have read it as the model gave it -- widened first, a name glued to a number's last
    // letter would fall on the sub-word gate, the number in clear with it. A model's value or name that cuts a sum stops at its edge, and the sum
    // is read as the rules read an amount: under another family's tag, a key releasing that family would show it.
    const whole = numbersWhole(text);
    const sums: Array<{ start: number; end: number }> = [];
    // The URLs' own text's readings stand apart until the precedence has spoken (THE URLS' OWN TEXT).
    const fromModel = nerSpans.filter((s) => s.fromUrl !== true).map(fromNer);
    // The model's values: each kept where it holds a character of its kind and is no percentage read as a sum, the others dropped and counted.
    const modelValues: ValueCandidate[] = [];
    let valueless = 0;
    const valuesRead = whole(fromModel.filter((c) => !isModelName(c)), sums);
    const percentages = percentagesOf(text, valuesRead.filter((c) => categoryOf(c) === 'amount'), nerSpans, detectorSpans);
    for (const c of valuesRead) {
        if (holdsItsKind(c.category, text, c) && !percentages.has(c)) modelValues.push(c as ValueCandidate);
        else valueless++;
    }
    // A sum a column reads by where a bare number stands is none where the model reads the number as a value of another family (detectors/
    // types.ts, guess): a code, as a money column's other number is. Read means whole: the model's value covers the number and holds no other
    // letter or digit -- across two cells it reads no cell's number. A family whose tag shows the number is no such reading (a card's keeps
    // its last four digits), nor one the profile leaves in clear, nor a place's part: the model's place over a sheet's sum is the sum read
    // with the next cell's words, as a name's is.
    const others = modelValues.filter((v) => !(['AMOUNT', 'ADDRESS', 'CARD'] as const).some((type) => TAG_TYPE[v.category] === type) && isCategory(v.category)
        && masks(ctx.profile, v.category));
    // Searched by halves: the others by start, each beside the furthest end of those before it, so that a guess asks the few that may cover it.
    others.sort((a, b) => a.start - b.start);
    const reach: number[] = [];
    for (const [i, v] of others.entries()) reach.push(Math.max(v.end, i > 0 ? reach[i - 1]! : 0));
    const readByAnother = (r: { start: number; end: number }) => {
        let lo = 0, hi = others.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (others[mid]!.start <= r.start) lo = mid + 1;
            else hi = mid;
        }
        for (let i = lo - 1; i >= 0 && reach[i]! >= r.end; i--) {
            const v = others[i]!;
            if (v.end >= r.end && !ANOTHER_CHARACTER.test(text.slice(v.start, r.start) + text.slice(r.end, v.end))) return true;
        }
        return false;
    };
    // The rules' values. Within one category the rule's span is the value: the model's reading of that category over it gives way there. It
    // stays a reading, which loses to the rule at the precedence and keeps, of a number, what the rule leaves of it holding a digit
    // ("12345678 / 87654321" read as one account, the rule's "12345678"), and of any other kind nothing (a URL read whole as a domain,
    // around the rule's host). Dropped whole, it would leave the rest of its digits in clear: a bank account beside the one the rule read.
    // The rules of a category are read by start, so each model value asks one search, not every rule.
    const rules = snapToEscapes(text, whole(detectorSpans).map(fromDetector)).filter((r) => r.source !== 'detector' || r.guess !== true || !readByAnother(r));
    const ruleSpans = new Map<Reading, Array<{ start: number; end: number }>>();
    for (const r of rules) {
        const category = categoryOf(r);
        const list = ruleSpans.get(category) ?? [];
        list.push(r);
        ruleSpans.set(category, list);
    }
    const ruledValues = new Set<Candidate>();
    for (const v of modelValues) if (overlapsOneOf(ruleSpans.get(v.category), v)) ruledValues.add(v);
    const ruled = ruledValues.size;
    const values = modelValues;
    // The gates read the model's names as it gave them. Then the spans come off a doubled escape before the propagation reads them, so that
    // a surface it carries is its clear text: started on a doubled escape's second half, "⟦Bob" would also be the escaped form of the
    // user's bracket before "Bob_Stone", and the propagation would take that bracket into a name. Snapped before the gates, a span glued
    // across the escape to a letter would fall on the sub-word gate, and its name would stay in clear.
    const { kept: given, dropped: gated } = gateNames(text, fromModel.filter(isModelName));
    const kept = snapToEscapes(text, given);
    // The surfaces propagated are those of the names whose reading writes its stretch, every reading read: the precedence over the rules'
    // and the model's readings, the names that win and the pieces they keep. A name reading that loses its stretch is a reading all the
    // same, which the decision reads, but no surface to carry: carried, "CITY" read as a city inside a city council's name would mask every
    // "City" of a contract, and a title with a number, read as a username and, lower, as an organization, would be carried as an
    // organization to a title.
    const carried = [...rules, ...values, ...kept].filter((c) => !outOfContext(ctx, c));
    const writing = writers(text, carried, DEFAULT_PROFILE, ruledValues);
    if (ctx.profile.off.size > 0) for (const i of writers(text, carried, ctx.profile, ruledValues)) writing.add(i);
    const propagated = propagateNames(text, [...writing].sort((a, b) => a - b).map((i) => carried[i]!));
    let extended = 0;
    // The affixes read on the text's code points as the fold reads them (pipeline/fold.ts, pointView), as rules 5 and 8 of the canonical read
    // them after NFKC: a title or a legal form in full-width, circled or mathematical letters, or one NFKC writes longer, joins the span and its
    // canonical as its ASCII spelling does, and a separator NFKC keeps -- the Arabic decimal separator -- is no full stop.
    const pinnedText = pinned(text);
    const affixes = pointView(pinnedText);
    const read = affixes === null ? pinnedText : affixes.text;
    const names = whole([...kept, ...propagated], sums).map((c): Candidate => {
        if (!isModelName(c)) return c;
        const from = affixes === null ? c.start : affixes.folded[c.start]!;
        const to = affixes === null ? c.end : affixes.folded[c.end]!;
        if (to <= from) return c;
        const span = extendNameSpanOfPinned(read, { start: from, end: to }, c.type);
        if (span.start === from && span.end === to) return c;
        extended++;
        // A border the extension moved is read back through the view's map; one it left stays where the reading put it.
        const start = span.start === from ? c.start : affixes === null ? span.start : affixes.start[span.start]!;
        const end = span.end === to ? c.end : affixes === null ? span.end : affixes.end[span.end]!;
        return { ...c, start, end };
    });
    const cut = sums.map((sum): Candidate => fromDetector({ ...sum, type: 'AMOUNT', detector: 'amount', category: 'amount' }));
    const readings = snapToEscapes(text, [...rules, ...cut, ...values, ...names]);

    // The voters: each reading with its identity's keys, the canonicals the registry is asked for, the container it is.
    const valueOf = (s: { readonly start: number; readonly end: number }) => unescapeLiterals(text.slice(s.start, s.end));
    const base: Voter[] = readings.map((c) => {
        const category = categoryOf(c);
        const value = valueOf(c);
        if (isModelName(c)) {
            const keys = nameCanonicals(value);
            return { start: c.start, end: c.end, category, keys: [...keys.map((k) => `name|${k}`), ...textKeys(value)], names: keys,
                ...(category === 'organization' ? { container: 'organization' as const } : {}) };
        }
        const container = c.source === 'detector' && (c.detector === 'email' || c.detector === 'domain') ? c.detector : undefined;
        const keys = category === 'address' ? [] : [...valueKeys(c, category, value), ...textKeys(value)];
        return { start: c.start, end: c.end, category, keys, names: [], ...(container === undefined ? {} : { container }) };
    });

    // The decision and what follows it, made again while a piece a loser keeps or a name held inside a container is of an identity it left
    // in clear: each round adds such readings as masked voters, so each masks more than the one before, and the rounds end.
    const extras: Array<{ readonly voter: Voter; readonly read: Read }> = [];
    // The text folded once, and only where a reading is released: under the default none is, and nothing is folded.
    let view: ScanView | undefined;
    const scanView = (): ScanView => {
        if (view === undefined) {
            const folded = foldText(text, true);
            view = { folded, marked: marked(folded.text, VALUE_EDGES) };
        }
        return view;
    };
    const urls = urlsOf(text);
    // The canonicals of a URL's stretches, made once a write whatever the rounds (attempt, the names inside URLs).
    const urlKeys = new Map<string, string[]>();
    let round = attempt(text, ctx, readings, base, extras, ruledValues, scanView, urls, urlKeys);
    for (let k = 1; round.fresh.length > 0 && k < ROUNDS; k++) {
        extras.push(...round.fresh);
        round = attempt(text, ctx, readings, base, extras, ruledValues, scanView, urls, urlKeys);
    }
    const { decision, reads, chosen, offContainers, ownReads } = round;

    // The type of each name's identity: the vote of its masked readings, the model's own, weighed by their scores.
    const votes = new Map<number, Map<NameType, number>>();
    const firstType = new Map<number, NameType>();
    reads.forEach((r, i) => {
        if (!isModelName(r.candidate)) return;
        const id = decision.identity[i]!;
        if (!firstType.has(id)) firstType.set(id, r.candidate.type);
        if (!decision.votes[i] || r.candidate.source !== 'ner') return;
        const tally = votes.get(id) ?? new Map<NameType, number>();
        tally.set(r.candidate.type, (tally.get(r.candidate.type) ?? 0) + r.candidate.score);
        votes.set(id, tally);
    });
    const typeOfIdentity = (id: number | undefined, fallback: NameType): NameType => {
        if (id === undefined) return fallback;
        const first = firstType.get(id) ?? fallback;
        const tally = votes.get(id);
        if (tally === undefined) return first;
        let best = first;
        let weight = tally.get(best) ?? -1;
        for (const type of NAME_TYPES) {
            const w = tally.get(type) ?? -1;
            if (w > weight) {
                best = type;
                weight = w;
            }
        }
        return best;
    };
    // A value masked by its identity alone -- its category switched off, no vote of its own -- where a name's vote masks the identity is
    // written as that name: the registry learns names alone, and a name the write masked under a value's tag would stand in clear in a
    // later write (with the domains switched off, a company's name the host rule read too, or a domain the model read as an organization
    // inside an e-mail). Under the default every reading votes, and none is.
    const namedBy = new Map<number, NameType>();
    reads.forEach((r, i) => {
        const id = decision.identity[i]!;
        if (decision.votes[i] && isModelName(r.candidate) && !namedBy.has(id)) namedBy.set(id, r.candidate.type);
    });
    const asName = (r: Read): NameType | undefined => {
        if (r.voter < 0 || r.voter >= decision.votes.length || decision.votes[r.voter] || !decision.on[r.voter]) return undefined;
        const id = decision.identity[r.voter]!;
        const type = namedBy.get(id);
        return type === undefined ? undefined : typeOfIdentity(id, type);
    };
    const finals: Array<Candidate & { whole?: FinalSpan['whole'] }> = chosen.spans.map((r) => {
        const read = r.candidate;
        const whole = r.whole ?? (read.source === 'detector' && read.detector === 'email' ? 'email' : isModelName(read) && read.category === 'organization' ? 'organization' : undefined);
        const shape = whole === undefined ? {} : { whole };
        const named = isModelName(read) || whole !== undefined ? undefined : asName(r);
        if (!isModelName(read) && named === undefined) return { ...read, start: r.start, end: r.end, ...shape };
        const c: NameCandidate = isModelName(read) ? read : { start: r.start, end: r.end, type: named!, source: 'propagated', score: 0, category: NAME_CATEGORY[named!] };
        const value = valueOf(r);
        const known = knownNameOf(value, c.type, ctx.knownName);
        const type = known?.type ?? typeOfIdentity(r.voter >= 0 ? decision.identity[r.voter] : undefined, c.type);
        const canonical = known?.canonical ?? canonicalName(value, type);
        // The span keeps the type its reading gives, the tag the type decided: what the measures credit a span with is both.
        const name: NameCandidate = { ...c, start: r.start, end: r.end, canonical, tagType: type };
        return { ...name, ...shape };
    });
    const { spans: fromUrls, released: urlReleased } = urlTextSpans(text, nerSpans, finals, offContainers, ctx, whole);
    const all: Array<Candidate & { whole?: FinalSpan['whole'] }> = fromUrls.length === 0 ? finals : [...finals, ...fromUrls].sort((a, b) => a.start - b.start);
    // A span inside a URL marked so (mask.ts reads the marks); a text with no URL keeps its spans as they are.
    const spans = all.map((f) => {
        if (urls.length === 0 || !insideUrl(urls, f)) return f as FinalSpan;
        const marks = (f as { readonly foundInUrl?: true }).foundInUrl === true ? { foundInUrl: true as const }
            : f.source === 'ner' && (f as { readonly fromUrl?: true }).fromUrl === true ? { fromUrl: true as const } : {};
        return { ...f, inUrl: true as const, ...marks } as FinalSpan;
    });
    const decided: DecidedReading[] = ownReads.map((r) => ({ start: r.start, end: r.end, category: r.category, on: r.on }));
    return {
        spans,
        readings: decided,
        urlReleased,
        offContainers,
        lost: lostParts(text, parted, spans, (reading) => overlapsOneOf(ruleSpans.get(categoryOf(reading)), reading)),
        counts: {
            gated, valueless, ruled, propagated: propagated.length, extended, dropped: chosen.dropped, remainders: chosen.remainders,
            residue: chosen.residue,
        },
    };
}

/**
 * The readings of the URLs' own text, after the precedence, where no span stands (THE URLS' OWN TEXT), and the pieces a span leaves of one:
 * masked where the registry knows its writing or a name's canonical, or its category is and no switched-off container holding it decides
 * for it, one decision a writing. A name it releases comes back decided off, or it would stand in clear with no key (clearNames.ts).
 */
function urlTextSpans(text: string, nerSpans: readonly NerSpan[], taken: readonly Candidate[], off: readonly OffContainer[], ctx: ResolveContext,
    whole: ReturnType<typeof numbersWhole>): { readonly spans: Candidate[]; readonly released: DecidedReading[] } {
    const fromUrl = nerSpans.filter((s) => s.fromUrl === true);
    if (fromUrl.length === 0) return { spans: [], released: [] };
    // Off a doubled escape first, as every reading is (snapToEscapes): a border between its halves would leave one before the tag. Only
    // after the test above: a write with no reading of its URLs' text reads its escapes once.
    const read = snapToEscapes(text, whole(fromUrl.map(fromNer)));
    const valueOf = (s: { readonly start: number; readonly end: number }) => unescapeLiterals(text.slice(s.start, s.end));
    const knownType = (c: Candidate, value: string): NameType | undefined => {
        if (!isModelName(c)) return undefined;
        const writing = ctx.knownName(urlWritingCanonical(value));
        if (writing !== undefined) return writing;
        for (const k of nameCanonicals(value)) {
            const type = ctx.knownName(k);
            if (type !== undefined) return type;
        }
        return undefined;
    };
    const masked = new Map<string, boolean>();
    for (const c of read) {
        const value = valueOf(c);
        const category = categoryOf(c) as Category;
        const decides = off.some((o) => o.container !== 'address' && o.start <= c.start && c.end <= o.end && NESTED_BY_NATURE[o.container].has(category));
        masked.set(value, (masked.get(value) ?? false) || knownType(c, value) !== undefined || (!decides && masks(ctx.profile, category)));
    }
    const occupied = new Occupancy(Math.max(text.length, reachOf(taken), reachOf(read)));
    for (const t of taken) occupied.add(t);
    const isMasked = (c: Candidate) => masked.get(valueOf(c)) === true;
    const free = read.filter((c) => isMasked(c) && !occupied.overlaps(c)).map((c) => readOf(text, c, -1));
    const blocked = read.filter((c) => isMasked(c) && occupied.overlaps(c));
    const chosen = choose(text, free, () => false, (loser) => loser).spans;
    // A reading a span holds in part keeps its pieces where no span stands, nor any reading taken above, as a loser of the precedence keeps
    // them -- after the whole readings, so that it moves none of them. Dropped whole, where a name the registry learned masks a URL's last
    // word, the rest of the stretch the URLs' text read as a longer name would stand in clear.
    let pieces: readonly Read[] = [];
    if (blocked.length > 0) {
        for (const r of chosen) occupied.add(r);
        pieces = choose(text, blocked.flatMap((c) => freePieces(text, c, occupied)).map((c) => readOf(text, c, -1)), () => false, (loser) => loser).spans;
    }
    const spans = [...chosen, ...pieces].map((r) => {
        const c = r.candidate;
        if (!isModelName(c)) return c;
        const value = valueOf(c);
        const tagType = knownType(c, value) ?? c.type;
        return { ...c, canonical: nameCanonicals(value).find((k) => ctx.knownName(k) !== undefined) ?? canonicalName(value, tagType), tagType };
    });
    const released = read.filter((c) => isModelName(c) && !isMasked(c)).map((c): DecidedReading => ({ start: c.start, end: c.end, category: categoryOf(c), on: false }));
    return { spans, released };
}

/** A letter, a digit or a mark: what a piece of a reading begins and ends with, each code point as the fold reads it (pipeline/fold.ts, asFolded). */
const PIECE_EDGE = /[\p{L}\p{N}\p{M}]/u;

type Stretch = { readonly start: number; readonly end: number };

/** What the occupancy leaves free of a stretch: each run of its positions no span covers, trimmed to a letter, a digit or a mark at its ends. */
function freeStretches(text: string, of: Stretch, occupied: Occupancy): Stretch[] {
    const out: Stretch[] = [];
    for (let at = of.start; at < of.end;) {
        while (at < of.end && occupied.covers(at)) at++;
        let end = at;
        while (end < of.end && !occupied.covers(end)) end++;
        const piece = trimmedPiece(text, at, end);
        if (piece !== undefined) out.push(piece);
        at = end;
    }
    return out;
}

/** Whether a piece of a reading is still what its reading is: a name's through the gates -- no edge cut through a word, a letter --, a value's holding a character of its kind. */
const isStill = (text: string, c: Candidate, piece: Stretch): boolean =>
    (isModelName(c) ? failedGate(text, piece) === undefined : holdsItsKind(categoryOf(c), text, piece));

/** The pieces of a reading the occupancy leaves free, each kept as the precedence keeps a loser's (keepsPiece): where it is still what its reading is. */
const freePieces = (text: string, c: Candidate, occupied: Occupancy): Candidate[] =>
    freeStretches(text, c, occupied).filter((piece) => isStill(text, c, piece)).map((piece) => ({ ...c, ...piece } as Candidate));

/** A model's reading that a contract's words cut, of what the profile masks, and what it holds of each line of the values beside them. */
type CutReading = { readonly reading: Candidate; readonly parts: readonly Stretch[] };

/**
 * The rules' and the model's readings of a text that writes a contract's words around its values, past those words, which are nobody's data:
 * a reading of a word alone is none, and a model's that runs over a word is its pieces in the values beside it. A value's lines are a piece
 * each, where each is still what the reading is; else, and a card always, whose tag says four digits, the value is one, from its first line's
 * edge to its last one's. A piece that is not -- three digits of a card, a number a name ends by --, or a card's in two values, no tag stands
 * for (lostParts). A rule's value runs over no word, a colon, a line's end or a mark at each edge of one. The words are read all the same: a
 * label says what stands beside it.
 */
function besideWords(text: string, rules: readonly DetectorSpan[], read: readonly NerSpan[], words: ContractWords, profile: Profile): {
    readonly rules: readonly DetectorSpan[]; readonly read: readonly NerSpan[]; readonly cut: readonly CutReading[];
} {
    const cut: CutReading[] = [];
    const inValues = (s: NerSpan): NerSpan[] => {
        const reading = fromNer(s);
        const card = s.category === 'card';
        const values = freeStretches(text, s, words.between).map((value) => freeStretches(text, value, words.all)).filter((lines) => lines.length > 0);
        if (isStill(text, reading, s) && isCategory(s.category) && masks(profile, s.category)) cut.push({ reading, parts: values.flat() });
        const still = (piece: Stretch) => isStill(text, reading, piece) && !(card && values.length > 1);
        return values.flatMap((lines) => {
            const whole = { start: lines[0]!.start, end: lines.at(-1)!.end };
            return still(whole) && (card || !lines.every(still)) ? [whole] : lines.filter(still);
        }).map((piece): NerSpan => ({ ...s, ...piece }));
    };
    return { rules: rules.filter((r) => !words.all.overlaps(r)), read: read.flatMap((s) => (words.all.overlaps(s) ? inValues(s) : [s])), cut };
}

/**
 * The lines of the values that a text's masking holds under a reading a contract's words cut: the reading whole, or, where a span that goes
 * before it (readings.ts) stands over it, each piece a loser keeps (keepsPiece), the words between with it. `spans` by start, none over
 * another; `ruled`, whether a rule of its category read some of it. None of these lines may stand in clear (mask.ts, maskInStretches).
 */
function lostParts(text: string, cut: readonly CutReading[], spans: readonly FinalSpan[], ruled: (reading: Candidate) => boolean): LostPart[] {
    return cut.flatMap(({ reading, parts }) => {
        const over: FinalSpan[] = [];
        for (let i = firstWhere(spans, (s) => s.end > reading.start); i < spans.length && spans[i]!.start < reading.end; i++) over.push(spans[i]!);
        // The reading's own spans in the values beside the words go before it nowhere.
        const others = over.filter((s) => s.source === 'detector' || categoryOf(s) !== categoryOf(reading));
        const loser = readOf(text, reading, -1);
        const loses = others.some((s) => s.source === 'detector' || surer(readOf(text, s, -1), loser) < 0);
        const kept = loses ? uncovered(text, reading, others).filter((piece) => keepsPiece(text, piece, loser, ruled(reading) ? new Set([reading]) : NONE_RULED)) : [reading];
        return parts.flatMap((part) => kept.filter((piece) => piece.start < part.end && piece.end > part.start).map((held) => ({ ...part, held })));
    });
}

/** The stretch [from, to) trimmed to a letter, a digit or a mark at its ends (PIECE_EDGE); undefined where none is left. */
function trimmedPiece(text: string, from: number, to: number): { readonly start: number; readonly end: number } | undefined {
    let s = from;
    let e = to;
    while (s < e && !PIECE_EDGE.test(asFolded(codePointAt(text, s)))) s += Math.max(1, codePointAt(text, s).length);
    while (e > s && !PIECE_EDGE.test(asFolded(codePointBefore(text, e)))) e -= Math.max(1, codePointBefore(text, e).length);
    return e > s ? { start: s, end: e } : undefined;
}

/**
 * A copied value's interval in the text the resolution reads, and its tag's type (pipeline/mask.ts, maskInStretches); an identifier's
 * reading where its tag's identity proves one, which keys it.
 */
export type CopiedSpan = { readonly start: number; readonly end: number; readonly type: EntityType; readonly category?: Reading | undefined };

/** The reading a copied value is taken as, by its tag's type, one whose canonical its type decides; an identifier's its proved one alone. */
const COPIED_READING: Readonly<Partial<Record<EntityType, Reading>>> = {
    PERSON: 'person', ORGANIZATION: 'organization', LOCATION: 'city', EMAIL: 'email', PHONE: 'phone', DOMAIN: 'domain', AMOUNT: 'amount', ADDRESS: 'address', DOB: 'dob',
};

/**
 * The final spans with each copied value's interval (calls/copies.ts) one span of its tag's type, a span inside it its own, one across or over
 * it keeping each piece outside it a loser keeps (keepsPiece), a name's any with a letter. As read: a name of its type holding it whole (tags/extend.ts);
 * to be refused (calls/ingestMask.ts), an identifier of no proved reading, and one a rule's value or a card crosses with a piece of its kind.
 */
export function withCopies(text: string, spans: readonly FinalSpan[], copies: readonly CopiedSpan[], ctx: ResolveContext): FinalSpan[] {
    let out = [...spans];
    for (const copy of copies) {
        const category = copy.category ?? COPIED_READING[copy.type];
        const over = out.filter((s) => s.start < copy.end && s.end > copy.start);
        if (category === undefined) continue;
        const one = over.length === 1 && over[0]!.start <= copy.start && over[0]!.end >= copy.end ? over[0]! : undefined;
        if (one !== undefined && ((one as NameCandidate).tagType ?? one.type) === copy.type && (isModelName(one) || (one.start === copy.start && one.end === copy.end))) continue;
        const pieces: FinalSpan[] = [];
        let crossed = false;
        for (const s of over) {
            for (const [from, to] of [[s.start, copy.start], [copy.end, s.end]] as const) {
                const piece = trimmedPiece(text, from, to);
                if (piece === undefined) continue;
                if (isModelName(s)) {
                    if (holdsAsFolded(text.slice(piece.start, piece.end), LETTER)) pieces.push(namedAs(text, { ...s, ...piece }, s.tagType ?? s.type, ctx));
                } else if (keepsPiece(text, piece, readOf(text, s, -1), NONE_RULED)) {
                    if (s.source === 'detector' || categoryOf(s) === 'card') crossed = true;
                    else pieces.push({ ...s, ...piece });
                }
            }
        }
        if (crossed) continue;
        const span: FinalSpan = (NAME_TYPES as readonly string[]).includes(copy.type)
            ? namedAs(text, { start: copy.start, end: copy.end, type: copy.type as NameType, source: 'ner', score: 1, category }, copy.type as NameType, ctx)
            : { start: copy.start, end: copy.end, type: copy.type as ValueCandidate['type'], source: 'ner', score: 1, category };
        out = [...out.filter((s) => !over.includes(s)), ...pieces, span].sort((a, b) => a.start - b.start || a.end - b.end);
    }
    return out;
}

/** No model value a rule read: what a copy's pieces are judged beside (keepsPiece), the rule's own spans being kept or crossed whole. */
const NONE_RULED: ReadonlySet<Candidate> = new Set<Candidate>();

/** A name span with its canonical and its tag's type as the resolution gives a final one's: the registry's where it knows the name. */
function namedAs(text: string, c: NameCandidate, type: NameType, ctx: ResolveContext): NameCandidate {
    const value = unescapeLiterals(text.slice(c.start, c.end));
    const known = knownNameOf(value, type, ctx.knownName);
    const tagType = known?.type ?? type;
    return { ...c, canonical: known?.canonical ?? canonicalName(value, tagType), tagType };
}

/**
 * The names whose reading writes its stretch, or a piece of it, every reading read: what the propagation carries, each surface whole. A
 * piece is no surface of its own: "Bob", what a doubled escape's neighbour leaves of "⟦⟦Bob", carried to the user's "[Bob_Stone]", would
 * mask the user's text.
 */
function writers(text: string, readings: readonly Candidate[], profile: Profile, ruled: ReadonlySet<Candidate>): Set<number> {
    // Among the readings the profile masks: asked once over every reading (the default) and, under a profile that switches a category off,
    // once more without that category's readings, so that a name such a reading holds writes its stretch and is carried -- else a person
    // inside an organization's name, masked with the organizations switched off, would stand in clear where it is written again -- while
    // the organization still writes its own, carried in case the write masks it all the same. Nor what a switched-off container holds by
    // nature, which takes its decision: carried, a town in an organization's name would mask the place there and the word elsewhere.
    const held = profile.off.size === 0 ? new Set<number>() : heldByOff(readings, profile);
    const reads = readings.flatMap((c, i) => (masks(profile, categoryOf(c) as Category) && !held.has(i) ? [readOf(text, c, i)] : []));
    const chosen = choose(text, reads, (piece, loser) => keepsPiece(text, piece, loser, ruled), (loser, piece) => ({ ...loser, ...piece }));
    const writing = new Set<number>();
    for (const r of chosen.spans) if (isModelName(r.candidate)) writing.add(r.voter);
    return writing;
}

/**
 * The readings a container of a switched-off category holds by nature -- strictly inside it, shorter, of a category it decides for
 * (categories.ts, NESTED_BY_NATURE) --, as the decision reads them (decision.ts, heldBy), each container reading those that start inside it.
 */
function heldByOff(readings: readonly Candidate[], profile: Profile): Set<number> {
    const containerOf = (c: Candidate): DecidingContainer | undefined => (c.source === 'detector'
        ? (c.detector === 'email' || c.detector === 'domain' ? c.detector : undefined)
        : isModelName(c) && categoryOf(c) === 'organization' ? 'organization' : undefined);
    const byStart = readings.map((_, i) => i).sort((a, b) => readings[a]!.start - readings[b]!.start || readings[a]!.end - readings[b]!.end);
    const held = new Set<number>();
    for (const [i, outer] of readings.entries()) {
        const container = containerOf(outer);
        if (container === undefined || masks(profile, categoryOf(outer) as Category)) continue;
        const nests = NESTED_BY_NATURE[container];
        let lo = 0;
        let hi = byStart.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (readings[byStart[mid]!]!.start < outer.start) lo = mid + 1;
            else hi = mid;
        }
        for (let k = lo; k < byStart.length && readings[byStart[k]!]!.start < outer.end; k++) {
            const j = byStart[k]!;
            const inner = readings[j]!;
            if (j === i || inner.end > outer.end || inner.end - inner.start >= outer.end - outer.start) continue;
            const category = categoryOf(inner);
            if (category !== 'address' && nests.has(category)) held.add(j);
        }
    }
    return held;
}

/** Whether a piece of a reading that lost is still what its reading is (readings.ts). */
function keepsPiece(text: string, piece: { readonly start: number; readonly end: number }, loser: Read, ruled: ReadonlySet<Candidate>): boolean {
    // A footnote's mark alone is no value of any reading, an address's too (detectors/separators.ts, isMark).
    if (isMark(text, piece.start, piece.end)) return false;
    if (loser.category === 'address') return true;
    if (isModelName(loser.candidate)) return failedGate(text, piece) === undefined;
    if (NUMBERS.has(loser.category) && !holdsAsFolded(text.slice(piece.start, piece.end), DIGIT)) return false;
    // A model value a rule of its category read keeps a number's digits alone: of any other kind it is the rule's value read worse. A card
    // keeps nothing: its tag is one way, and a piece of the model's card past the rule's -- an expiry, an order's number -- written as a
    // card would be lost from the memory.
    if (ruled.has(loser.candidate) && (!NUMBERS.has(loser.category) || loser.category === 'card')) return false;
    return holdsItsKind(loser.category, text, piece);
}

/** Whether a span overlaps one of these spans, as given; read by start once per list. */
function overlapsOneOf(spans: Array<{ start: number; end: number }> | undefined, v: { readonly start: number; readonly end: number }): boolean {
    if (spans === undefined || spans.length === 0) return false;
    let index = SORTED.get(spans);
    if (index === undefined) {
        const sorted = [...spans].sort((a, b) => a.start - b.start);
        const reach: number[] = [];
        sorted.forEach((r, i) => { reach.push(Math.max(i > 0 ? reach[i - 1]! : -1, r.end)); });
        index = { sorted, reach };
        SORTED.set(spans, index);
    }
    // The spans that start before v ends: does the latest end among them pass v's start?
    let lo = 0;
    let hi = index.sorted.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (index.sorted[mid]!.start < v.end) lo = mid + 1;
        else hi = mid;
    }
    return lo > 0 && index.reach[lo - 1]! > v.start;
}
const SORTED = new WeakMap<object, { readonly sorted: ReadonlyArray<{ start: number; end: number }>; readonly reach: readonly number[] }>();

/**
 * The categories whose value is a number, written with digits: a piece of one with no digit is a label's words, no part of the value -- of
 * a reading that lost here, of a reading a derived text's stretch kept parts (pipeline/derived.ts, THE PARTS). Exported, so sealed: no
 * caller changes what a masking decision reads (sealed.ts, THE BOUNDARY).
 */
export const NUMBERS: SealedSet<Reading> = new SealedSet<Reading>(['amount', 'age', 'dob', 'card', 'bank_account', 'iban', 'bank_code', 'national_id', 'tax_id',
    'ip_address', 'postcode']);

/**
 * The numbers of a bank, a State or a machine, which a text writes in digits: a reading of one that holds none is of a name's words ("Harwell
 * Savings Bank" read as an IBAN), and goes after a name's reading of the same words (readings.ts). One read out in English
 * (modelValues.ts, holdsSpokenNumber) and a bank's code in letters alone (ISO 9362; detectors/identifiers.ts, writtenAsABic) stay as they are
 * read, and so do a sum, an age and a date, which are written in words too. One read out in another language beside a bank's name stays hidden,
 * and may take the name's tag.
 */
const IN_DIGITS: ReadonlySet<Reading> = new Set<Reading>(['bank_account', 'iban', 'bank_code', 'national_id', 'tax_id', 'passport', 'driving_licence', 'ip_address']);

const isPartCategory = (category: Reading): boolean => category === 'street' || category === 'postcode' || category === 'city' || category === 'region' || category === 'country';

/** A read of a candidate: its place at the precedence and the voter it belongs to. */
function readOf(text: string, c: Candidate, voter: number, extra: Partial<Read> = {}): Read {
    const category = categoryOf(c);
    const surface = text.slice(c.start, c.end);
    return {
        start: c.start, end: c.end, candidate: c, category, voter, source: c.source, rank: c.source === 'detector' ? 0 : 2,
        name: isModelName(c), digit: holdsAsFolded(surface, DIGIT),
        ...(c.source !== 'detector' && category === 'username' && HANDLE_AS_NAME.test(surface) ? { handleAsName: true } : {}),
        ...(IN_DIGITS.has(category) && !writtenAsABic(surface) && !holdsSpokenNumber(surface) ? { inDigits: true } : {}),
        ...(c.source === 'detector' ? { detector: c.detector } : { score: c.score }), ...extra,
    } as Read;
}

/** A username's reading that a name writes, no handle: letters and their marks alone, its words one space of a line apart ("Joe Brandt"). */
const HANDLE_AS_NAME = /^[\p{L}\p{M}]+(?:[^\S\n\r\u2028\u2029][\p{L}\p{M}]+)*$/u;

/** One round: the decision, the addresses, the names held inside switched-off containers, the precedence, and what they leave to decide. */
function attempt(text: string, ctx: ResolveContext, readings: readonly Candidate[], base: readonly Voter[], extras: ReadonlyArray<{ readonly voter: Voter; readonly read: Read }>,
    ruled: ReadonlySet<Candidate>, scanView: () => ScanView, urls: readonly Url[], urlKeys: Map<string, string[]>) {
    const { profile } = ctx;
    const voters = [...base, ...extras.map((e) => e.voter)];
    const decision = decide(voters, profile, ctx.knownName);
    // A name of a category left in clear, masked for a value its words are elsewhere, writes no name's tag over that value's reading.
    const leftClear = (c: Candidate) => { const category = categoryOf(c); return isModelName(c) && isCategory(category) && !masks(profile, category); };
    const reads: Read[] = [...readings.map((c, i) => readOf(text, c, i, leftClear(c) ? { released: true } : {})), ...extras.map((e, k) => ({ ...e.read, voter: base.length + k }))];
    const onOf = (i: number) => reads[i]!.masked === true || decision.on[i]!;

    // The identities the decision leaves in clear, by key: a key no voter holds is of an identity new to the write.
    const onByKey = new Map<string, boolean>();
    voters.forEach((v, i) => { for (const k of v.keys) onByKey.set(k, (onByKey.get(k) ?? false) || decision.on[i]!); });

    // The addresses: every reading of a part, masked or not, and the known rests of the addresses the model read whole.
    const parts: Part[] = reads.filter((r) => r.voter < base.length && (r.category === 'address' || isPartCategory(r.category)))
        .map((r) => ({ start: r.start, end: r.end, category: r.category, ...(r.score === undefined ? {} : { score: r.score }) }));
    const allParts = [...parts, ...knownRests(text, parts, ctx.words?.all)];
    const addressReads: Read[] = [];
    const whole = wholeUnder(profile);
    const rest = restUnder(profile);
    // The switched-off containers the second reading reads again (mask.ts): an organization, an e-mail or a host the profile releases, and
    // the model's address read whole where the profile switches every part off, released whole with what the model read only inside it --
    // a person in "c/o Elena Hartwick". Under a profile that keeps a part, the address is its parts, and is read again nowhere. A container
    // a masked reading covers whole is masked whatever it holds, and is not read again: a host inside a masked e-mail.
    const depth = new Int32Array(text.length + 1);
    reads.forEach((r, i) => { if (onOf(i)) { depth[r.start]! += 1; depth[r.end]! -= 1; } });
    const masked = new Int32Array(text.length + 1);
    for (let p = 0, d = 0; p < text.length; p++) {
        d += depth[p]!;
        masked[p + 1] = masked[p]! + (d > 0 ? 1 : 0);
    }
    const coveredWhole = (s: { readonly start: number; readonly end: number }) => masked[s.end]! - masked[s.start]! === s.end - s.start;
    const offContainers: OffContainer[] = base.flatMap((v, i): OffContainer[] => (decision.on[i] || coveredWhole(v) ? []
        : v.container !== undefined ? [{ start: v.start, end: v.end, container: v.container }]
        : !rest && v.category === 'address' ? [{ start: v.start, end: v.end, container: 'address' as const }] : []));
    // The names of another kind, which may hold a part as a word of theirs: an organization, a person, a site the model read.
    const otherNames = reads.filter((r) => r.voter < base.length && isModelName(r.candidate) && !isPartCategory(r.category));
    for (const a of addressesOf(text, allParts, otherNames)) {
        const span: ValueCandidate = { start: a.start, end: a.end, type: 'ADDRESS', source: 'ner', score: 1, category: 'address' };
        if (whole) {
            addressReads.push({ ...readOf(text, span, -1, { masked: true, whole: 'address' }), rank: 1, name: false });
            continue;
        }
        if (!rest) continue;
        // What explains a letter is a part: the model's address read whole explains none, a known rest none either.
        const inside = a.members.map((i) => allParts[i]!).filter((p) => p.rest !== true && p.category !== 'address');
        for (const piece of restOf(text, a, inside)) addressReads.push(readOf(text, { ...span, ...piece }, -1, { masked: true }));
    }

    // What a released reading holds that this write masks elsewhere, or the registry knows, stays masked where it stands inside it, in a
    // switched-off container or any reading left in clear, so that no clear twin of a masked identity stands beside its tag: the model did
    // not read it there, and the propagation enters no span the model took. A value is found on the text folded once (pipeline/fold.ts), an
    // identifier also by its characters, a name by its canonicals or the registry's, the longest first. Linear in the released readings but
    // for the sorts, the occupancy's logarithm and a periodic value's overlapping occurrences, square inside a window alone.
    const held: Array<{ readonly voter: Voter; readonly read: Read }> = [];
    // The model's address read whole is released where the profile switches every part off; else its parts decide, and it is no reading
    // of its own to look inside.
    const released = reads.flatMap((r, i) => (i < base.length && !onOf(i) && (r.category !== 'address' || !rest) ? [i] : []));
    if (released.length > 0) {
        // Where the masked readings already stand (coveredWhole, above): a stretch inside them is masked whatever is held.
        const found = new Occupancy(text.length);
        // The names found apart from the values: a value the write masks may be one of a name's words ("ada" a username inside "Ada
        // Beatrice Quennell"), and the name is found whole over it -- the precedence puts a name before a value with no digit it holds
        // (readings.ts). In the values' occupancy, its windows would pass over every stretch a value holds, and the rest of the name would
        // stand in clear.
        const named = new Occupancy(text.length);
        const { folded: view, marked: viewMarked } = scanView();
        const maskedName = new Map<string, number>();
        // A name this write masks is looked up over as many words as its longest masked name, six at least; a name the registry knows over
        // HELD_WORDS_MOST, whatever this write masks.
        let nameWords = HELD_WORDS;
        // The values, each by its folded text once; the identifiers by their characters (pipeline/bodies.ts).
        const valueStrings: string[] = [];
        const valueFrom: number[] = [];
        const valueSeen = new Set<string>();
        const bodies: Array<readonly [string, number]> = [];
        reads.forEach((r, i) => {
            if (!onOf(i) || r.category === 'address' || outOfContext(ctx, r.candidate)) return;
            if (isModelName(r.candidate)) {
                for (const k of voters[i]!.names) if (!maskedName.has(k)) maskedName.set(k, i);
                // Its words as the scan reads a released reading's (below), on the fold.
                nameWords = Math.min(HELD_WORDS_MOST, Math.max(nameWords, [...view.text.slice(view.folded[r.start]!, view.folded[r.end]!).matchAll(WORD)].length));
                return;
            }
            // A value of Tier 3 -- an amount, an address's piece, a date --, whose identity is its type and text, three letters or digits
            // at least: looked up, a house number's "9" kept of an address would mask every "9" of a ledger's released amounts. Its letters
            // and digits counted on the fold, as it is looked up: a value in circled letters holds them.
            const surface = text.slice(r.start, r.end);
            const folded = view.text.slice(view.folded[r.start]!, view.folded[r.end]!);
            if (TIER3.includes(r.candidate.type) && (folded.match(HELD_CHARACTER) ?? []).length < HELD_LEAST) return;
            if (!LETTER_OR_DIGIT.test(folded)) return;
            if (folded !== '' && !valueSeen.has(folded)) {
                valueSeen.add(folded);
                valueStrings.push(folded);
                valueFrom.push(i);
            }
            const body = bodyOf(r.category, surface);
            if (body !== undefined) bodies.push([body, i]);
        });
        if (ctx.knowsNames === true) nameWords = HELD_WORDS_MOST;
        const values = valueStrings.length === 0 ? null : new Dictionary(valueStrings, VALUE_EDGES);
        const identifiers = new Bodies(bodies);
        const taken = new Set<string>();
        for (const i of released) {
            const c = reads[i]!;
            const from = view.folded[c.start]!;
            const to = view.folded[c.end]!;
            const matches: Array<{ readonly start: number; readonly end: number; readonly from: number }> = [];
            // The values: at each place of the released reading where one ends whole, the longest, the reading itself aside.
            values?.find(viewMarked, from, to, (start, end, index) => {
                if (start === from && end === to) return true;
                matches.push({ ...unfolded(view, start, end), from: valueFrom[index]! });
                return false;
            });
            // An identifier by its characters, whatever separates its groups: from each word, the longest a masked one is.
            for (const b of identifiers.within(view.text, from, to)) matches.push({ ...unfolded(view, b.start, b.end), from: b.source });
            // Each masked where it stands, the longest first, which takes its stretch and its tag. One that overlaps a stretch taken goes
            // to the precedence all the same, below every reading, so that it keeps what it holds past the one that took the overlap:
            // dropped, what it holds past it would stand in clear where no other value ends (the dictionary gives each place its longest
            // alone).
            matches.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
            for (const v of matches) {
                const stretch = { start: v.start, end: v.end };
                if (stretch.start === c.start && stretch.end === c.end) continue;
                // Whole on the fold, where it was found: a circled letter beside it is a letter there.
                const foldedStart = view.folded[stretch.start]!;
                const foldedEnd = view.folded[stretch.end]!;
                if (foldedStart > 0 && IN_A_WORD.test(codePointBefore(view.text, foldedStart))) continue;
                if (foldedEnd < view.text.length && IN_A_WORD.test(codePointAt(view.text, foldedEnd))) continue;
                const key = `${stretch.start}:${stretch.end}`;
                if (coveredWhole(stretch) || taken.has(key)) continue;
                taken.add(key);
                const first = !found.overlaps(stretch);
                if (first) found.add(stretch);
                const source = reads[v.from]!;
                const sc = source.candidate;
                const candidate: Candidate = sc.source === 'detector' && sc.type !== 'CARD' && !TIER3.includes(sc.type)
                    ? { ...stretch, type: sc.type, source: 'ner', score: 1, category: categoryOf(sc) } as ValueCandidate
                    : { ...sc, ...stretch } as Candidate;
                held.push({
                    voter: { ...stretch, category: source.category, keys: voters[v.from]!.keys, names: [], masked: true },
                    read: readOf(text, candidate, v.from, { masked: true, ...(first ? {} : { score: -1 }) }),
                });
            }
            // The words of the released reading on the fold, each mapped back to where it stands, as the values are found: a masked name in
            // circled letters inside it is a word.
            const words = [...view.text.slice(from, to).matchAll(WORD)].map((m) => ({ ...unfolded(view, from + m.index!, from + m.index! + m[0].length), word: m[0] }));
            // Then the names: a masked name's canonicals, or the registry's, the longest stretch of words first. Inside a released URL too,
            // a name of one word: refusing it there would free a surname or an organization's one-word name the write masks elsewhere, and
            // a handle of the prose its raw writing joins; a common word the write masks elsewhere is taken with them, a declared limit.
            // The scan of a URL's words, below, takes two words at least.
            for (let n = Math.min(nameWords, words.length); n >= 1; n--) {
                for (let w = 0; w + n <= words.length; w++) {
                    const stretch = { start: words[w]!.start, end: words[w + n - 1]!.end };
                    if (stretch.start === c.start && stretch.end === c.end) continue;
                    if (coveredWhole(stretch) || named.overlaps(stretch)) continue;
                    const value = unescapeLiterals(text.slice(stretch.start, stretch.end));
                    const keys = nameCanonicals(value);
                    let from: number | undefined;
                    let type: NameType | undefined;
                    for (const k of keys) {
                        from = maskedName.get(k);
                        if (from !== undefined) {
                            type = (reads[from]!.candidate as NameCandidate).type;
                            break;
                        }
                        type = ctx.knownName(k);
                        if (type !== undefined) break;
                    }
                    if (type === undefined) continue;
                    found.add(stretch);
                    named.add(stretch);
                    const category = from !== undefined ? reads[from]!.category : NAME_CATEGORY[type];
                    const candidate: NameCandidate = { ...stretch, type, source: 'propagated', score: 0, category };
                    held.push({
                        voter: { ...stretch, category, keys: [...keys.map((k) => `name|${k}`), ...textKeys(value)], names: keys, masked: true },
                        read: readOf(text, candidate, from ?? -1, { masked: true }),
                    });
                }
            }
        }
    }

    // The names inside URLs: a masked name's canonicals, read outside URLs, or the registry's, over two words or more of a URL's stretch,
    // the longest first; never where a masked reading already covers the stretch (a host the domain rule masks whole). Only where one can
    // be found there -- a name this write masks outside its URLs, or a registry that holds names --, and each stretch's canonicals made
    // once a write: made for every stretch of every URL in every round, they would cost a write with URLs about a millisecond.
    const seeds = new Map<string, number>();
    if (urls.length > 0) reads.forEach((r, i) => {
        if (!onOf(i) || !isModelName(r.candidate) || outOfContext(ctx, r.candidate) || insideUrl(urls, r)) return;
        for (const k of voters[i]!.names) if (!seeds.has(k)) seeds.set(k, i);
    });
    if (urls.length > 0 && (seeds.size > 0 || ctx.knowsNames === true)) {
        const inUrls = new Occupancy(text.length);
        for (const url of urls) {
            const words = urlWords(text, url);
            for (let n = Math.min(HELD_WORDS_MOST, words.length); n >= URL_NAME_WORDS_LEAST; n--) {
                for (let w = 0; w + n <= words.length; w++) {
                    if (words[w]!.stretch !== words[w + n - 1]!.stretch) continue;
                    const stretch = { start: words[w]!.start, end: words[w + n - 1]!.end };
                    if (coveredWhole(stretch) || inUrls.overlaps(stretch)) continue;
                    const value = words.slice(w, w + n).map((x) => x.word).join(' ');
                    let keys = urlKeys.get(value);
                    if (keys === undefined) urlKeys.set(value, keys = nameCanonicals(value));
                    let from: number | undefined;
                    let type: NameType | undefined;
                    for (const k of keys) {
                        from = seeds.get(k);
                        if (from !== undefined) {
                            type = (reads[from]!.candidate as NameCandidate).type;
                            break;
                        }
                        type = ctx.knownName(k);
                        if (type !== undefined) break;
                    }
                    if (type === undefined) continue;
                    inUrls.add(stretch);
                    const category = from !== undefined ? reads[from]!.category : NAME_CATEGORY[type];
                    const candidate = { ...stretch, type, source: 'propagated', score: 0, category, foundInUrl: true } as NameCandidate;
                    held.push({
                        voter: { ...stretch, category, keys: keys.map((k) => `name|${k}`), names: keys, masked: true },
                        read: readOf(text, candidate, from ?? -1, { masked: true }),
                    });
                }
            }
        }
    }

    // The precedence over the masked readings; a loser keeps each piece no winner covers that is still what its reading is.
    const pool = [...reads.filter((_, i) => onOf(i)), ...held.map((h) => h.read), ...addressReads];
    // What one keeps of a value it took whole starts and ends at no mark of the value's lines, which stand in the masked text as written.
    const inAMark = (piece: Stretch) => ctx.words !== undefined && (ctx.words.all.covers(piece.start) || ctx.words.all.covers(piece.end - 1));
    const chosen = choose(text, pool, (piece, loser) => !inAMark(piece) && keepsPiece(text, piece, loser, ruled), (loser, piece) => {
        const c = loser.candidate;
        // A rule's value cut to a piece is no longer the value the rule read, nor its canonical: the piece's is its own text's, as the
        // model's value's would be.
        const candidate: Candidate = c.source === 'detector' && c.type !== 'CARD' && !TIER3.includes(c.type)
            ? { ...piece, type: c.type, source: 'ner', score: 1, category: categoryOf(c) } as ValueCandidate
            : { ...c, ...piece } as Candidate;
        return { ...loser, ...piece, candidate, source: candidate.source, ...(candidate.source === 'detector' ? {} : { detector: undefined }) } as Read;
    }, (loser, floor, start, end) => (isModelName(loser.candidate) ? start : openingAt(loser.category, text, floor, start, end)));

    // The pieces kept and the names held of an identity the decision leaves in clear: masked from here on, voters of the next round.
    const fresh: Array<{ readonly voter: Voter; readonly read: Read }> = [];
    const seen = new Set<string>();
    const consider = (r: Read) => {
        const c = r.candidate;
        if (r.voter < 0 && r.category === 'address') return;
        const value = unescapeLiterals(text.slice(r.start, r.end));
        const names = isModelName(c) ? nameCanonicals(value) : [];
        // A name the scan found inside a URL joins by the name's canonicals alone: its raw writing's text is a handle's of the prose too.
        const raw = r.category === 'address' || (c as { readonly foundInUrl?: true }).foundInUrl === true ? [] : textKeys(value);
        const keys = [...(isModelName(c) ? names.map((k) => `name|${k}`) : valueKeys(c, r.category, value)), ...raw];
        // Of an identity the decision left in clear; or, under a profile, of one new to the write, which the next round's scan of the
        // released readings must know: else "87654321", kept of an account read over two numbers, would stand in clear inside a
        // switched-off organization's name.
        const due = keys.some((k) => onByKey.get(k) === false) || (profile.off.size > 0 && keys.length > 0 && keys.every((k) => !onByKey.has(k)));
        if (!due) return;
        const id = `${r.start}:${r.end}:${keys.join(' ')}`;
        if (seen.has(id)) return;
        seen.add(id);
        fresh.push({ voter: { start: r.start, end: r.end, category: r.category, keys, names, masked: true }, read: { ...r, masked: true } });
    };
    for (const r of chosen.spans) {
        const own = r.voter >= 0 && r.voter < voters.length && voters[r.voter]!.start === r.start && voters[r.voter]!.end === r.end;
        if (!own) consider(r);
    }
    for (const h of held) consider(h.read);
    const ownReads = [
        ...reads.map((r, i) => ({ start: r.start, end: r.end, category: r.category, on: onOf(i) })),
        ...addressReads.map((r) => ({ start: r.start, end: r.end, category: r.category, on: true })),
        ...held.map((h) => ({ start: h.read.start, end: h.read.end, category: h.read.category, on: true })),
    ];
    return { decision, reads, chosen, offContainers, fresh, ownReads };
}
