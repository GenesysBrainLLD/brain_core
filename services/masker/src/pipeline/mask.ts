// The composition: one clear text in; out, its masked form and what the core needs, nothing of it in clear but what the codec seals. No
// route and no custody: the keys and the randomness are handed in. The stages, in their order: the escape, before anything reads the text;
// the detectors, on the whole text; the NER, on windows, in one call; each number a span cuts made whole, the gates on the model's names,
// their propagation, then the extension of each over its affixes (tags/extend.ts), so that a surface is the model's and the canonical's
// rules never depend on where the model put its border; the profile's decision, the addresses, the second reading and the precedence
// (pipeline/spans.ts); a name or a value past 1,024 bytes redacted; the canonicals, the types and the coreference; the identities, the
// tags and the counters; the dictionary, the pairs, the anchors, the keys of the names in clear, the personal marks and masked_by. A text
// that is not well-formed UTF-16 is refused before the escape (MaskInputRefused). A failure of the model rejects, and no masked text is
// given with a name the model did not read. No module logs: counts are hooks.

import { cardTag, escapeAt, escapeLiterals, pinned, tagAt, tier12Tag, tier3Tag, unescapeLiterals } from '../../../../packages/gbtag/src/index.ts';
import { ADDRESS_PARTS, type Category, DEFAULT_PROFILE, isNameReading, masks, NESTED_BY_NATURE, PERSONAL, type Profile, type Reading, TAG_TYPE } from '../categories.ts';
import type { DisplayForm, EntityType, FamilyDictionary, HeldForm, NameType, Occurrence, TagClass, Tier12Type, Tier3Type, Tier3Value, UrlWriting } from '../entities.ts';
import { NAME_TYPES, REDACTED, TIER3_TYPES } from '../entities.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { NER_MODEL } from '../ner/model.ts';
import { MAX_MODEL_TOKENS, modelTokens } from '../ner/tokens.ts';
import { modelView } from '../ner/windows.ts';
import { detectAll, type DetectorSpan } from '../detectors/index.ts';
import { domainKey } from '../detectors/domain.ts';
import { publicSuffix } from '../detectors/publicSuffix.ts';
import { identify, type Identity } from '../tags/identity.ts';
import type { TagKeys } from '../tags/keys.ts';
import { lookupKey, mentionLookupPairs, nameWordKeys, nameWordsRange, wordKey, type MentionLookupPair } from '../tags/mentionLookup.ts';
import { shortPlaces, vetoGuard } from '../tags/vetoes.ts';
import type { ContractStretch, ConversationAnchor, Vetoes } from '../../../../packages/masker-wire/src/index.ts';
import { mintNamespace } from '../tags/namespace.ts';
import { canonicalName, softHyphensApart } from '../tags/normalize.ts';
import { CANONICAL_BYTES, capOf } from '../codec/content.ts';
import { maskedBy, type MaskedBy, type WindowPlan } from '../maskedBy.ts';
import type { Candidate, NameCandidate, ValueCandidate } from './candidate.ts';
import { corefer, lookupParts } from './coreference.ts';
import type { GateName } from './gates.ts';
import { utf8Length } from './largeValue.ts';
import { lastFourOf, modelValueCanonical } from './modelValues.ts';
import { clearNameKeys, releasedNames } from './clearNames.ts';
import { askedAlone, namesAlone, READ_ALONE, type AlsoAsked } from './alone.ts';
import type { SecondaryCache } from './secondaryCache.ts';
import { Occupancy } from './occupancy.ts';
import { keyWritings, staysAsRead, tagTypeOf, type KeysToWrite, type Writing, writingAt, writtenAgain } from './recordKeys.ts';
import { categoryOf, type CopiedSpan, escapePositions, type FinalSpan, knownNameOf, type OffContainer, type ResolveContext, resolveSpans, type ResolvedSpans, withCopies } from './spans.ts';
import { urlWritingCanonical } from './urls.ts';

/** A username's reading of letters alone, its words one space apart: a name's writing, which the registry may know. */
const LETTERS_ALONE = /^[\p{L}\p{M}]+(?: [\p{L}\p{M}]+)*$/u;
/** The reading a known name's saved type is read as: a person's, an organization's, a place's. */
const KNOWN_READING: Readonly<Record<NameType, Reading>> = Object.freeze({ PERSON: 'person', ORGANIZATION: 'organization', LOCATION: 'site' });

/**
 * A question's words no reading covers that a known person's name writes (MaskDeps.knownWords), each a person of its own, read by the model or
 * not, attributed to no one: every word as Unicode segments it, of any length, and one of a script that joins a clitic to the word after it
 * written as one letter before such a word; the second rule leaves in clear one the project's stores show so (question.ts).
 */
function knownWords(escaped: string, spans: ReadonlyArray<{ readonly start: number; readonly end: number }>, deps: MaskDeps): NerSpan[] {
    const known = deps.knownWords;
    if (known === undefined || known.size === 0) return [];
    const covered = new Uint8Array(escaped.length);
    for (const s of spans) covered.fill(1, s.start, s.end);
    const out: NerSpan[] = [];
    const isKnown = (written: string) => {
        const word = canonicalName(unescapeLiterals(written), 'PERSON');
        return word !== '' && known.has(wordKey(deps.keys, word));
    };
    for (const { segment, index, isWordLike } of WORD_SEGMENTS.segment(escaped)) {
        if (isWordLike !== true || covered.subarray(index, index + segment.length).includes(1)) continue;
        if (deps.ordinaryWord?.(canonicalName(unescapeLiterals(segment), 'PERSON')) === true) continue;
        if (isKnown(segment)) {
            out.push({ start: index, end: index + segment.length, type: 'PERSON', category: 'person', score: 1 });
            continue;
        }
        // A word of a script that joins its clitics to the word after them, its first letter before a known word ("بنور", "ודנה"): the
        // word whole, its clitic with it, as no gate cuts a word. A longer run before it is a word's own.
        if (!CLITIC_WORD.test(segment)) continue;
        if (isKnown(segment.slice(FIRST_LETTER.exec(segment)![0].length))) out.push({ start: index, end: index + segment.length, type: 'PERSON', category: 'person', score: 1 });
    }
    return out;
}
const WORD_SEGMENTS = new Intl.Segmenter('und', { granularity: 'word' });
/** A word of the letters, and their marks, of a script that writes a clitic joined to the word after it: Hebrew's, Arabic's. */
const CLITIC_WORD = /^(?:(?=\p{L})[\p{sc=Hebrew}\p{sc=Arabic}]\p{M}*)+$/u;
/** A word's first letter with its marks: the one clitic read before a known word. */
const FIRST_LETTER = /^\p{L}\p{M}*/u;

/**
 * Whether a value's reading of letters alone writes a person the model read in the same text as the text writes it: the name whole, one of
 * its words, its titles left out (tags/mentionLookup.ts, nameWordsRange), or its initials in capitals ("A.B.", "AMB") -- a form the text
 * recognized, read otherwise at this mention; a handle written otherwise ("velt" beside "Velt") is none. None where persons are left in clear.
 */
function personForms(escaped: string, spans: readonly NerSpan[], profile: Profile): (written: string) => boolean {
    if (!masks(profile, 'person')) return () => false;
    // Read at the first value's reading that asks, a page of names alone reading none.
    let read: ((written: string) => boolean) | null = null;
    return (written) => (read ??= formsOf(escaped, spans))(written);
}

/** The forms of the persons `spans` read of `escaped` (personForms), and whether a value's writing is one of them. */
function formsOf(escaped: string, spans: readonly NerSpan[]): (written: string) => boolean {
    const forms = new Set<string>();
    const initials = new Set<string>();
    for (const s of spans) {
        if (s.category !== 'person') continue;
        const surface = unescapeLiterals(escaped.slice(s.start, s.end)).normalize('NFC');
        const all = [...WORD_SEGMENTS.segment(surface)].filter((w) => w.isWordLike).map((w) => w.segment);
        const words = all.slice(...nameWordsRange(all.map((w) => w.toLowerCase())));
        forms.add(surface);
        for (const word of words) forms.add(word);
        if (words.length >= 2) for (const ws of [words, [words[0]!, words.at(-1)!]]) initials.add(ws.map((w) => [...w][0]!.toUpperCase()).join(''));
    }
    if (forms.size === 0) return () => false;
    return (written) => forms.has(written.normalize('NFC')) || initials.has(written.replace(/[^\p{L}]/gu, ''));
}
/**
 * The free labels a page asks of the model at most, the first it writes: the texts of as many requests as the runtime queues, its texts a
 * request times its queue (NER_MODEL.limits), sent with the call's other texts, a request after another; a label past them leaves its cells
 * to the context's reading.
 */
const LABELS_ASKED_MOST = NER_MODEL.limits.maxTexts * NER_MODEL.limits.maxQueued;
/** Initials written in capitals: two or more, each with a full stop or a space after it or neither. */
const INITIALS = /^(?:\p{Lu}\.? ?){2,}$/u;

/**
 * The sums a column's free label may name (detectors/types.ts, ask), as the model read their texts: each kept where the model reads its text's
 * value as an amount -- the label's language the model's, no word list's --, no guess then, the column's sum over the context's reading of
 * another value ("Gehalt" over a postcode's); dropped elsewhere, a cell its context read as a sum that reading's, which covers it whole.
 */
function askedSums(spans: readonly DetectorSpan[], answers: ReadonlyMap<string, readonly NerSpan[]>, readAsASum: (s: DetectorSpan) => boolean): DetectorSpan[] {
    const out: DetectorSpan[] = [];
    for (const s of spans) {
        if (s.ask === undefined) {
            out.push(s);
            continue;
        }
        const { ask, guess, ...span } = s;
        if (!readAsASum(s) && (answers.get(modelView(ask.text)) ?? []).some((r) => r.category === 'amount' && r.end > ask.from)) out.push(span);
    }
    return out;
}

/** What a name or a value over 1,024 bytes is written as: the package's, outside the grammar, never a tag form, never an anchor. */
export { REDACTED };

/** The input itself is refused, before anything reads it: a text of no UTF-16. Not a failure of the model; the same input meets the same. */
export class MaskInputRefused extends Error {
    readonly code: 'ill_formed_utf16';
    constructor(code: 'ill_formed_utf16') {
        super(`mask_input_refused: ${code}`);
        this.name = 'MaskInputRefused';
        this.code = code;
    }
}
Object.freeze(MaskInputRefused.prototype);
Object.freeze(MaskInputRefused);

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** The names of a text as the model reads it, windows and all: the NER's detectWindowed with its plan. */
export type FindNames = (port: NerPort, text: string, signal: AbortSignal) => Promise<readonly NerSpan[]>;

export type MaskDeps = {
    readonly keys: TagKeys;
    readonly ner: NerPort;
    readonly findNames: FindNames;
    /** The window plan findNames cuts with, as masked_by names it. */
    readonly windowPlan: WindowPlan;
    /** node:crypto's randomBytes in production; a fixed source in a suite. */
    readonly random: (bytes: number) => Uint8Array;
    /** The generation of the root `keys` come from, the counter of the wrap the call opened: masked_by stamps it. */
    readonly rootGeneration: number;
    /** The registry's generation the request read (packages/masker-wire, RegistryGeneration): masked_by stamps it; none, null. */
    readonly registryGeneration?: number;
    /**
     * The cache of the document's session the write is a page of (calls/sessions.ts): the second reading asks it, which answers what the
     * document's pages read before and asks the model the rest. None, the model is asked every text.
     */
    readonly secondary?: SecondaryCache;
    /**
     * The types the registry has saved, by identity's id, asked under each canonical of the model's name readings: a known name stays masked
     * under its saved type, whatever this text reads it as; one read as a value is that value, a new IDENTIFIER identity, so one person may
     * carry two tags.
     */
    readonly knownTypes?: ReadonlyMap<string, NameType>;
    /**
     * A turn's (calls/turnMask.ts): the types that the stores' tags stand under of the names its asker's view shows and `knownTypes` lacks, those
     * whose type no context gave among them: what a word that takes such a tag is written as (heldTags.ts), and no name's type anywhere else.
     */
    readonly shownTypes?: ReadonlyMap<string, NameType>;
    /** The project's vetoes the core read beside the generation: no join of two names this masking makes crosses one (tags/vetoes.ts). None, every join. */
    readonly vetoes?: Vetoes;
    /**
     * Whether `findNames` keeps an amount it reads with no numeral only where it reads that span alone as one (calls/typeMask.ts): such a reading
     * is then a value in an identifier too, no list of number words asked (derived.ts, holdsItsReading). None: the words' list.
     */
    readonly amountsAlone?: boolean;
    /**
     * The project's privacy profile (categories.ts): the categories it switches off, never the floor. None: the default, every category
     * masked, a project's where its administrators set none.
     */
    readonly profile?: Profile;
    /** A clock for the measures of where the time goes; the suites and the product pass none, and nothing is timed. */
    readonly clock?: () => number;
    /** The text is identifiers read as words (pipeline/derived.ts), whose case is their writing's: no name's run is read alone (alone.ts). */
    readonly identifiersAsWords?: true;
    /**
     * A question's or a chat turn's (pipeline/question.ts, questionDeps): the keys of the words of the persons' names the masking is handed
     * (mw1_). A word of the text that is one is a person's name, read by the model or not, masked as a person of its own.
     */
    readonly knownWords?: ReadonlySet<string>;
    /**
     * Whether the project's stores show a word in clear, a question's (pipeline/question.ts, questionDeps): a known word they show so is read
     * by no rule, as the second rule would drop it, so that a question's counts tell nothing of the names the masking is handed.
     */
    readonly ordinaryWord?: (word: string) => boolean;
    /** The deterministic detectors; every one of them (detectAll) unless a measure leaves one out to weigh it. */
    readonly detect?: (text: string) => DetectorSpan[];
    /**
     * A chat turn's: the lookup pairs of the persons its conversation's last messages named. A partial name the text holds no full name of
     * takes the one person its part names among them, its own identity and one a veto keeps apart aside. None, a text is read alone.
     */
    readonly anchors?: readonly ConversationAnchor[];
};

/** Where one mask() spent its time, by stage, in the clock's unit: the cost measure reads it. */
export type MaskTimings = Readonly<Record<'escape' | 'detectors' | 'ner' | 'stages' | 'canonicals' | 'coreference' | 'types' | 'tags' | 'lookup', number>>;

/**
 * An identity the write proposes: the route claims it; its canonical is sealed by the codec, never sent; a person's name with the
 * keys of its words (tags/mentionLookup.ts, nameWordKeys), which the core keeps with it.
 */
export type IdentityProposal = {
    readonly id: string;
    readonly class: TagClass;
    readonly type: Tier12Type;
    readonly commitment: string;
    readonly canonical: string;
    readonly words?: readonly string[];
    /** A name whose type no reading in a context gives (pipeline/candidate.ts): the registry keeps it as one read in part. */
    readonly unsettled?: true;
};

export type MaskCounts = {
    readonly gated: Readonly<Record<GateName, number>>;
    /** The model's values that held no character of their kind, dropped (pipeline/modelValues.ts). */
    readonly valueless: number;
    /** The model's values a rule's value of their category stands over, dropped: the rule's span is the value. */
    readonly ruled: number;
    readonly propagated: number;
    readonly extended: number;
    readonly dropped: number;
    readonly remainders: number;
    readonly residue: number;
    readonly cards: number;
    readonly redactedLarge: number;
    readonly coreference: { readonly linked: number; readonly ambiguous: number; readonly unresolved: number; readonly later: number; readonly vetoed: number };
    /** The names whose canonical is empty, left in the text: they name nothing. */
    readonly emptyCanonical: number;
    /** How many distinct canonicals of names the registry does not know: this write proposes their types, each its reading's. */
    readonly proposed: number;
    /** The texts the second reading asked the model's reading of, and how many the model was sent: fewer where a session's cache held some. */
    readonly secondTexts: number;
    readonly secondSent: number;
    /** The texts the names read alone asked the model's reading of (pipeline/alone.ts), and how many the model was sent. */
    readonly aloneTexts: number;
    readonly aloneSent: number;
};

export type MaskResult = {
    /** The masked text: the escaped text with every span replaced by its tag, a lone escape right before a tag the bracket it stood for. */
    readonly masked: string;
    /** This write's Tier 3 namespace. */
    readonly namespace: string;
    /** The Tier 1 and 2 tags of the masked text, each once, in the order they first stand. */
    readonly anchors: readonly string[];
    readonly identities: readonly IdentityProposal[];
    readonly mentionLookup: readonly MentionLookupPair[];
    /**
     * The registry's pairs (registryOf) whose two identities the write mints, by the writing's id, then the other's. Never one in place of an
     * identity it tags nowhere -- a name it leaves in clear, a value only a URL writes --: that id would join the page to the name it shows in
     * clear (pipeline/clearNames.ts), or to another write's tag of the value.
     */
    readonly urlWritings: readonly UrlWriting[];
    /** The write's dictionary, a page's registry in it (registryOf). */
    readonly dictionary: FamilyDictionary;
    /**
     * The keys of the names the profile leaves in clear (pipeline/clearNames.ts), each once, in the order the names first stand: an erasure
     * key (`ek1_`) of each name wholly in clear, a piece's key (`ec1_`) of each of their words in clear. Never an identity's id: what the core
     * stores beside a row that holds such a name, so that an erasure finds it.
     */
    readonly erasureKeys: readonly string[];
    readonly pieceKeys: readonly string[];
    /** Each Tier 3 tag of the masked text once, in the order it first stands, and whether it is a person's by its category (tier3Marks). */
    readonly tier3Tags: readonly Tier3Mark[];
    readonly counts: MaskCounts;
    readonly maskedBy: MaskedBy;
};

/**
 * A Tier 3 tag and whether its value is a person's by the category it was read as (categories.ts, PERSONAL): true for a date of birth, a
 * personal date and an age; false for an amount and an address, whose reading does not say whose they are: the core's writer attributes those.
 */
export type Tier3Mark = { readonly tag: string; readonly personal: boolean };

/**
 * Each Tier 3 tag once, in the order it first stands, personal where any of its spans was read as a personal category, or where
 * `alsoPersonal` says a reading of one stands over the span at that index that another category won (personalOver): a value the model read
 * as an age and, surer, as an amount at one place is a person's too.
 */
export function tier3Marks(tagged: ReadonlyArray<{ readonly span: Candidate; readonly tag: string }>, alsoPersonal: (index: number) => boolean = () => false): Tier3Mark[] {
    const personal = new Map<string, boolean>();
    tagged.forEach(({ span, tag }, i) => {
        if (!TIER3.includes(span.type) || tag === REDACTED) return;
        const reading = categoryOf(span as unknown as Parameters<typeof categoryOf>[0]);
        personal.set(tag, (personal.get(tag) ?? false) || PERSONAL.has(reading) || alsoPersonal(i));
    });
    return [...personal].map(([tag, mark]) => ({ tag, personal: mark }));
}

/**
 * Whether a personal reading, a winner of the precedence or a loser, stands over each span by its index: the span inside it or it inside the
 * span, never one that only overlaps it -- a date read across a street's number is no person's address. The readings sorted once by start, a
 * span asks two bounds: asked of each reading, N ages or dates of birth would cost N times N. `work` (pipeline/derived.ts) counts the steps.
 */
export function personalOver(spans: ReadonlyArray<{ readonly start: number; readonly end: number }>,
    readings: ReadonlyArray<{ readonly start: number; readonly end: number; readonly category: Reading }>, work?: { steps: number }): (index: number) => boolean {
    const personal = readings.filter((r) => PERSONAL.has(r.category)).sort((a, b) => a.start - b.start);
    const n = personal.length;
    if (work !== undefined) work.steps += readings.length + 2 * n;
    if (n === 0) return () => false;
    const farthest = new Float64Array(n);
    const nearest = new Float64Array(n);
    for (let k = 0, most = -Infinity; k < n; k++) farthest[k] = most = Math.max(most, (personal[k] as { readonly end: number }).end);
    for (let k = n - 1, least = Infinity; k >= 0; k--) nearest[k] = least = Math.min(least, (personal[k] as { readonly end: number }).end);
    // How many personal readings start before `at`, or at it too where `inclusive`.
    const before = (at: number, inclusive: boolean): number => {
        let low = 0;
        let high = n;
        while (low < high) {
            if (work !== undefined) work.steps += 1;
            const middle = (low + high) >> 1;
            const start = (personal[middle] as { readonly start: number }).start;
            if (start < at || (inclusive && start === at)) low = middle + 1;
            else high = middle;
        }
        return low;
    };
    return (index) => {
        const span = spans[index];
        if (span === undefined) return false;
        // A reading over the span: of those that start at or before it, one ends at or after its end.
        const over = before(span.start, true);
        if (over > 0 && (farthest[over - 1] as number) >= span.end) return true;
        // A reading inside the span: of those that start at or after it, one ends at or before its end.
        const inside = before(span.start, false);
        return inside < n && (nearest[inside] as number) <= span.end;
    };
}

/** A span of the final masking, over the clear text, for the measures: where, as what, what found it, and what the model read it as. */
export type MaskedSpan = {
    readonly start: number;
    readonly end: number;
    readonly type: EntityType;
    readonly tag: string;
    readonly source: 'detector' | 'ner' | 'propagated';
    /** What it was read as: the model's reading, where one stands behind it (pipeline/candidate.ts), or its rule's category. */
    readonly category?: Reading;
    /** Every category a masked reading over it is of: what the measures credit it with (maskDetailed gives it; a span made by hand may not). */
    readonly cats?: readonly Category[];
    /** The container it masks whole: an address, an e-mail a rule read, an organization's name. */
    readonly whole?: 'address' | 'email' | 'organization';
};

const TIER3: readonly string[] = TIER3_TYPES;
const isName = (type: EntityType): type is NameType => (NAME_TYPES as readonly string[]).includes(type);

/** The offset in the clear text of each offset of the escaped text: an escape of two units is one clear character. */
export function toClearOffsets(escaped: string): number[] {
    const map = new Array<number>(escaped.length + 1);
    let clear = 0;
    for (let i = 0; i < escaped.length; i++) {
        map[i] = clear;
        if (escapeAt(escaped, i)?.length === 2) {
            map[i + 1] = clear;
            i++;
        }
        clear++;
    }
    map[escaped.length] = clear;
    return map;
}

/**
 * A span with its value, and its canonical unless it holds none or is to be redacted; where the coreference gave it another canonical,
 * linked; a writing inside a URL given an identity of its own in place of another, a name's or a value's, that identity's type and canonical.
 */
export type Planned = {
    readonly span: Candidate; readonly value: string; canonical?: string; redact?: boolean; linked?: true; inPlaceOf?: { readonly type: Tier12Type; readonly canonical: string };
    /** A partial name a conversation's anchor resolved: the person's id, whose tag it takes; no identity of its own, and no value. */
    anchoredTo?: string;
};

/**
 * Stage 11: each span's tag, the identities and the anchors by their first stand, the Tier 3 counters, every surface of each identity, its
 * first its form to show. One pass, each thing looked up in a set or a map, never in a list asked of every tag: that would cost the square
 * of a text's identities.
 */
export function tagSpans(planned: readonly Planned[], savedTypes: ReadonlyMap<string, NameType>, keys: TagKeys, namespace: string) {
    const identities = new Map<string, Identity>();
    const counters = new Map<string, Map<string, number>>();
    const tier3: Tier3Value[] = [];
    const forms: DisplayForm[] = [];
    // An identity's surface once: its id, 16 hex, then the surface, which no other pair of them writes.
    const formsSeen = new Set<string>();
    const anchors: string[] = [];
    const anchored = new Set<string>();
    let cards = 0;
    let redactedLarge = 0;
    const tagged = planned.map((p) => {
        const { span, value } = p;
        if (p.redact) { redactedLarge++; return { span, tag: REDACTED }; }
        if (span.type === 'CARD') {
            cards++;
            // A card the model read keeps its last four digits as the detectors read digits: in ASCII, whatever script wrote them.
            return { span, tag: cardTag((span.source === 'detector' ? span.last4 : undefined) ?? lastFourOf(value)) };
        }
        if (TIER3.includes(span.type)) {
            const type = span.type as Tier3Type;
            const byValue = counters.get(type) ?? new Map<string, number>();
            counters.set(type, byValue);
            let counter = byValue.get(value);
            if (counter === undefined) {
                counter = byValue.size + 1;
                byValue.set(value, counter);
                tier3.push({ type, counter, value });
            }
            return { span, tag: tier3Tag(type, namespace, counter) };
        }
        if (p.anchoredTo !== undefined) {
            const tag = tier12Tag('PERSON', p.anchoredTo);
            if (!formsSeen.has(`${p.anchoredTo}${value}`)) { formsSeen.add(`${p.anchoredTo}${value}`); forms.push({ id: p.anchoredTo, form: value }); }
            if (!anchored.has(tag)) { anchored.add(tag); anchors.push(tag); }
            return { span, tag };
        }
        const canonical = p.canonical!;
        const type: Tier12Type = isName(span.type) ? savedTypes.get(canonical)! : span.type as Tier12Type;
        const key = `${isName(type) ? 'name' : type}|${canonical}`;
        let identity = identities.get(key);
        if (identity === undefined) {
            identity = identify(keys, type, canonical);
            identities.set(key, identity);
        }
        const tag = tier12Tag(identity.type, identity.id);
        const surface = `${identity.id}${value}`;
        if (!formsSeen.has(surface)) {
            formsSeen.add(surface);
            forms.push({ id: identity.id, form: value });
        }
        if (!anchored.has(tag)) {
            anchored.add(tag);
            anchors.push(tag);
        }
        return { span, tag };
    });
    return { tagged, identities, tier3, forms, anchors, cards, redactedLarge };
}

export async function mask(clear: string, deps: MaskDeps, signal: AbortSignal): Promise<MaskResult> {
    return (await masking(clear, deps, signal)).result;
}

/**
 * A text masked once, each of its stretches as the masked text writes it (calls/ingestMask.ts), `copies` its copied values, each one span of
 * its tag's type where the readings over it allow (spans.ts, withCopies), `words` the stretches a contract writes, read and never masked
 * (spans.ts, besideWords), `keys` its records' keys (recordKeys.ts). A stretch, [start, end) in clear units, a tag's span crosses is null, no
 * part of the masked text alone; `within`, the tag whose span holds it whole, if one does; `crossed`, whether a span of the text's own masking
 * that reaches it stays in part in clear, no tag of the write's standing for that part (spans.ts, hiddenInValues).
 */
export async function maskInStretches(clear: string, stretches: ReadonlyArray<{ readonly start: number; readonly end: number }>, deps: MaskDeps,
    signal: AbortSignal, copies: readonly CopiedValue[] = [], words: readonly ContractStretch[] = [], keys?: KeysToWrite): Promise<{
    readonly result: MaskResult; readonly masked: ReadonlyArray<string | null>; readonly within: ReadonlyArray<string | null>; readonly crossed: readonly boolean[];
}> {
    const { result, tagged, escaped, resolved } = await masking(clear, deps, signal, copies, words, keys);
    const escapedAt = escapedOffsets(clear, escaped);
    const masked = stretches.map(({ start, end }) => {
        const from = escapedAt[start]!;
        const to = escapedAt[end]!;
        if (tagged.some(({ span }) => span.start < to && span.end > from && (span.start < from || span.end > to))) return null;
        const inside = tagged.filter(({ span }) => span.start >= from && span.end <= to);
        return writeMasked(escaped.slice(from, to), inside.map(({ span, tag }) => ({ tag, span: { start: span.start - from, end: span.end - from } })));
    });
    const within = stretches.map(({ start, end }) => tagged.find(({ span }) => span.start <= escapedAt[start]! && span.end >= escapedAt[end]!)?.tag ?? null);
    const covered = new Uint8Array(resolved.hidden.length === 0 ? 0 : escaped.length + 1);
    if (resolved.hidden.length > 0) for (const { span } of tagged) covered.fill(1, span.start, span.end);
    const inClear = resolved.hidden.filter((line) => openLetter(escaped, line, covered));
    const readOver = inClear.length === 0 ? undefined : new Occupancy(escaped.length);
    for (const { held } of inClear) readOver!.add(held);
    return { result, masked, within, crossed: stretches.map(({ start, end }) => readOver?.overlaps({ start: escapedAt[start]!, end: escapedAt[end]! }) === true) };
}

/**
 * A page's registry (docs/architecture/formats/codec.md, "A page's registry"), from its spans and their tags in their order: each Tier 1 and 2 tag's occurrences,
 * each the place of the surface that stood there among its identity's surfaces, whether the coreference linked it and a name's span's own type,
 * none where no context gave it (`unsettled`, the canonicals whose type none did); and each identity given a writing inside a URL in place of
 * another, with that one's id under its span's type. None where the write names no entity.
 */
export function registryOf(planned: readonly Planned[], tagged: ReadonlyArray<{ readonly tag: string }>, forms: readonly DisplayForm[], keys: TagKeys,
    unsettled: ReadonlySet<string> = new Set()): Pick<FamilyDictionary, 'occurrences' | 'urlWritings'> {
    const places = new Map<string, Map<string, number>>();
    for (const f of forms) {
        const surfaces = places.get(f.id) ?? new Map<string, number>();
        surfaces.set(f.form, surfaces.size);
        places.set(f.id, surfaces);
    }
    const occurrences: Occurrence[] = [];
    const pairs = new Map<string, UrlWriting>();
    tagged.forEach(({ tag }, i) => {
        const read = tagAt(tag, 0);
        if (read === null || read.kind !== 'tier12') return;
        const p = planned[i] as Planned;
        const guessed = (p.span as NameCandidate).ofCard === true || unsettled.has(p.canonical!);
        occurrences.push({ id: read.id, place: places.get(read.id)!.get(p.value)!, linked: p.linked === true, detected: isName(p.span.type) && !guessed ? p.span.type : null });
        if (p.inPlaceOf === undefined) return;
        const inPlaceOf = identify(keys, p.inPlaceOf.type, p.inPlaceOf.canonical).id;
        pairs.set(`${read.id}${inPlaceOf}`, { writing: read.id, inPlaceOf });
    });
    return { ...(occurrences.length === 0 ? {} : { occurrences }), ...(pairs.size === 0 ? {} : { urlWritings: [...pairs.values()] }) };
}

/**
 * A page's forms as its dictionary holds them: a name's past its family's cap with the places of its canonical's words it writes short,
 * which its slot keeps (docs/architecture/formats/codec.md, "The marks"), so that the persons' veto reads it as it reads a name within the cap.
 */
function heldForms(forms: readonly DisplayForm[], identities: readonly Identity[]): HeldForm[] {
    const of = new Map(identities.map((identity) => [identity.id, identity]));
    return forms.map((f) => {
        // A form of a person an anchor resolved is no identity of the write's: a partial name, held as written.
        const identity = of.get(f.id);
        if (identity === undefined || !isName(identity.type) || utf8Length(f.form) <= capOf(identity.type)) return f;
        const short = shortPlaces(f.form, identity.canonical);
        return short.length === 0 ? f : { ...f, short };
    });
}

/**
 * A name this write leaves in clear, for the measures of the identity's decision alone: the ids of its canonicals under the three name types,
 * and whether the decision masked it (a piece its reading lost that no gate passed) or left it in clear. These never leave the masker: the
 * ids are the tags' own, and beside the clear text they would undo them; the product's path computes none.
 */
export type ClearName = { readonly ids: readonly string[]; readonly masked: boolean };

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * Whether a name reading leaves a letter or a digit in clear: a code point of its stretch NFKC writes with one, none of whose units a span
 * covers -- read by code points, as the keys of the names in clear read them (pipeline/clearNames.ts, clearNameKeys), so that a name in
 * letters outside the BMP is in clear where it stands in clear.
 */
function openLetter(escaped: string, r: { readonly start: number; readonly end: number }, covered: Uint8Array): boolean {
    for (let i = r.start; i < r.end;) {
        const point = String.fromCodePoint(escaped.codePointAt(i)!);
        if (covered[i] === 0 && covered[i + point.length - 1] === 0 && LETTER_OR_DIGIT.test(point.normalize('NFKC'))) return true;
        i += point.length;
    }
    return false;
}

/**
 * mask() and the spans it masked, over the clear text: the measures read them, a caller of the masker never does. So their map of the clear
 * offsets is built here alone: on the product's path it would cost every call 33 to 61 ms and about 60 MiB on 7.8 million characters, to be
 * thrown away.
 */
export async function maskDetailed(clear: string, deps: MaskDeps, signal: AbortSignal): Promise<{ readonly result: MaskResult; readonly spans: readonly MaskedSpan[]; readonly timings: MaskTimings; readonly clearNames: readonly ClearName[] }> {
    const { result, tagged, escaped, timings, resolved } = await masking(clear, deps, signal);
    const covered = new Uint8Array(escaped.length + 1);
    for (const { span } of tagged) covered.fill(1, span.start, span.end);
    const clearNames: ClearName[] = [];
    for (const r of [...resolved.readings, ...resolved.urlReleased]) {
        if (!isNameReading(r.category)) continue;
        if (!openLetter(escaped, r, covered)) continue;
        const value = unescapeLiterals(escaped.slice(r.start, r.end));
        const ids = [...new Set(NAME_TYPES.map((t) => canonicalName(value, t)).filter((c) => c !== '').map((c) => identify(deps.keys, 'PERSON', c).id))];
        clearNames.push({ ids, masked: r.on });
    }
    const clearAt = toClearOffsets(escaped);
    // The categories over each span, read here alone: the product never reads them. The masked readings by start, each span the run of
    // them that starts before its end.
    const masked = resolved.readings.filter((r) => r.on && r.category !== 'address').sort((a, b) => a.start - b.start);
    const spans: MaskedSpan[] = tagged.map(({ span, tag }) => {
        const cats = new Set<Category>();
        for (const r of masked) {
            if (r.start >= span.end) break;
            if (r.end > span.start) cats.add(r.category as Category);
        }
        const whole = (span as { readonly whole?: MaskedSpan['whole'] }).whole;
        return {
            start: clearAt[span.start]!, end: clearAt[span.end]!, type: span.type, tag, source: span.source,
            ...(span.category !== undefined ? { category: span.category } : {}), cats: [...cats].sort(), ...(whole === undefined ? {} : { whole }),
        };
    });
    return { result, spans, timings, clearNames };
}

/** What separates the parts of a name in an e-mail's local part or a host's labels, read as the spaces between a name's words. */
const NAME_SEPARATORS = /[._+-]/gu;
const DOT = /\.|\[\.\]/gu;
/**
 * A defanged dot, "[.]": three spaces, one unit for one. The one form the e-mail and domain rules read: a local part ends at "(" and a
 * host's characters hold no parenthesis, so no container read here holds "(.)".
 */
const DEFANGED = /\[\.\]/gu;

/** A local part or a host's labels as words: its defanged dots and its separators read as spaces, one unit for one. */
const asWords = (piece: string) => piece.replace(DEFANGED, '   ').replace(NAME_SEPARATORS, ' ');

/**
 * A host's labels before its public suffix, as words, where they stand in the text; none where nothing is left before the suffix. Read in the
 * model's view (ner/windows.ts, modelView: one unit for one), as the domain rule reads a host and the model reads the text sent.
 */
function hostLabels(escaped: string, start: number, end: number): { readonly start: number; readonly text: string } | null {
    const whole = modelView(escaped.slice(start, end));
    const labels = domainKey(whole)?.labels;
    const own = labels === undefined ? 0 : labels.length - publicSuffix(labels).suffixLabels;
    if (own <= 0) return null;
    const dot = [...whole.matchAll(DOT)][own - 1];
    return dot === undefined ? null : { start, text: asWords(whole.slice(0, dot.index)) };
}

/**
 * What the second reading reads of a switched-off container, one unit for one, so that a reading stands where it stands: an organization's
 * name and an address whole; a host its labels before the public suffix; an e-mail its local part and its host's, whose domain it decides
 * for. Separators are read as spaces: read whole, "first.last" gives the model no person. None where nothing is left to read.
 */
function secondTexts(escaped: string, c: OffContainer): Array<{ readonly start: number; readonly text: string }> {
    // In the model's view (ner/windows.ts, modelView), one unit for one, as the e-mail rule reads an address: a full-width "@" or full stop is
    // the "@" or the full stop that parts the local part the model reads.
    const whole = modelView(escaped.slice(c.start, c.end));
    if (c.container === 'organization' || c.container === 'address') return [{ start: c.start, text: whole }];
    if (c.container === 'email') {
        const at = whole.lastIndexOf('@');
        const form = at > 0 ? null : /^(.*?)\s+at\s+/isu.exec(whole);
        const local = at > 0 ? whole.slice(0, at) : (form?.[1] ?? '');
        const hostAt = at > 0 ? at + 1 : form !== null ? form[0].length : -1;
        const host = hostAt > 0 ? hostLabels(escaped, c.start + hostAt, c.end) : null;
        return [...(local === '' ? [] : [{ start: c.start, text: asWords(local) }]), ...(host === null ? [] : [host])];
    }
    const host = hostLabels(escaped, c.start, c.end);
    return host === null ? [] : [host];
}

/**
 * The second reading: the model reads again, alone, in one call, every category asked, what a switched-off container holds (secondTexts),
 * which decides for no person or username the model missed in it; what it decides for by nature (NESTED_BY_NATURE) and its own kind are left
 * out. Each container switched off is read, one inside another too, a text once; only a profile that switches one off pays the call.
 */
async function secondReading(port: NerPort, escaped: string, all: readonly OffContainer[], seen: readonly NerSpan[], signal: AbortSignal,
    secondary: SecondaryCache | undefined, count: { texts: number; sent: number }): Promise<NerSpan[]> {
    const pieces = [...all].sort((a, b) => a.start - b.start || b.end - a.end).flatMap((c) => secondTexts(escaped, c).map((piece) => ({ container: c.container, ...piece })));
    if (pieces.length === 0) return [];
    // A text past the tokens of one (ner/tokens.ts), which the model would not read whole, is not read: a container on a page past them.
    const texts = [...new Set(pieces.map((p) => p.text))].filter((t) => modelTokens(modelView(t)) <= MAX_MODEL_TOKENS);
    const views = texts.map(modelView);
    count.texts += texts.length;
    let answers: readonly (readonly NerSpan[])[];
    if (secondary === undefined) {
        answers = await port.detect(views, signal);
        count.sent += texts.length;
    } else {
        // The session's cache: the model's spans of each text, as the model would give them, the texts the document read before answered.
        const before = secondary.counts().sent;
        answers = await secondary.read(port, views, signal);
        count.sent += secondary.counts().sent - before;
    }
    const byText = new Map(texts.map((t, i) => [t, answers[i] ?? []]));
    const known = new Set(seen.map((s) => `${s.start}:${s.end}:${s.category}`));
    const out: NerSpan[] = [];
    for (const p of pieces) {
        for (const s of byText.get(p.text) ?? []) {
            if (p.container === 'address' ? s.category === 'address' || ADDRESS_PARTS.has(s.category as Category)
                : s.category === p.container || (s.category !== 'address' && NESTED_BY_NATURE[p.container].has(s.category))) continue;
            const at = { ...s, start: s.start + p.start, end: s.end + p.start };
            const key = `${at.start}:${at.end}:${at.category}`;
            if (known.has(key)) continue;
            known.add(key);
            out.push(at);
        }
    }
    return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * What a masking decides before any tag is minted, stages 1 to 10: the escaped text, every span it masks with its value and its canonical (a
 * value too large marked to redact), and the type each name's canonical is saved under. mask() mints this write's tags from it; a derived
 * text's masking (pipeline/derived.ts) reads in it what its source's masking decided, span by span, and mints tags for what it masks alone.
 */
export type MaskPlan = {
    readonly escaped: string;
    /** The spans to mask, in their order, over the escaped text. */
    readonly planned: readonly Planned[];
    readonly savedTypes: ReadonlyMap<string, NameType>;
    readonly resolved: ResolvedSpans;
};

/** Stages 1 to 10 of a masking, as MaskPlan has them. */
export async function planMask(clear: string, deps: MaskDeps, signal: AbortSignal): Promise<MaskPlan> {
    const { escaped, planned, savedTypes, resolved } = await plan(clear, deps, signal);
    return { escaped, planned, savedTypes, resolved };
}

/**
 * A masked text from the escaped text and its tagged spans, in their order: every span replaced by its tag, a bracket's escape standing right
 * before a span, uncovered, written back as the bracket (stage 12).
 */
export function writeMasked(escaped: string, tagged: ReadonlyArray<{ readonly span: { readonly start: number; readonly end: number }; readonly tag: string }>): string {
    let masked = '';
    let at = 0;
    const { brackets } = escapePositions(escaped);
    for (const { span, tag } of tagged) {
        const before = escaped.slice(at, span.start);
        // Only a bracket's escape standing between two spans, uncovered: one the span before covers is that span's value.
        // Not reachable through the gates today (that span is glued to the next one's letter, a sub-word), kept as a guard.
        const bracket = brackets.get(span.start);
        masked += (bracket !== undefined && bracket.at >= at ? `${before.slice(0, bracket.at - at)}${bracket.bracket}` : before) + tag;
        at = span.end;
    }
    return masked + escaped.slice(at);
}

/** A copied value in a write's clear text (calls/copies.ts): its interval, its tag's type, and a Tier 1 or 2 tag's identity. */
export type CopiedValue = { readonly start: number; readonly end: number; readonly type: EntityType; readonly id?: string };

/** The readings of an identifier's tag, each its canonical (pipeline/modelValues.ts, modelValueCanonical), which keys its identity. */
const IDENTIFIER_READINGS = (Object.keys(TAG_TYPE) as Reading[]).filter((r) => TAG_TYPE[r] === 'IDENTIFIER');

/** A copied identifier's reading, the one whose canonical mints its tag's identity, which proves it; undefined where none does. */
function provedReading(keys: TagKeys, value: string, id: string): Reading | undefined {
    return IDENTIFIER_READINGS.find((r) => {
        const canonical = modelValueCanonical(r, value);
        return canonical !== '' && identify(keys, 'IDENTIFIER', canonical).id === id;
    });
}

/** The escaped text's offset of each clear offset: an escape of two units stands for one clear character, its first unit its offset. */
function escapedOffsets(clear: string, escaped: string): number[] {
    const escapedAt = new Array<number>(clear.length + 1);
    const clearAt = toClearOffsets(escaped);
    for (let e = escaped.length; e >= 0; e--) escapedAt[clearAt[e]!] = e;
    return escapedAt;
}

/** The whole composition: the result, and what mask() leaves behind and maskDetailed() reads. */
async function masking(clear: string, deps: MaskDeps, signal: AbortSignal, copies: readonly CopiedValue[] = [], words: readonly ContractStretch[] = [], keys?: KeysToWrite) {
    return writeOfPlan(await plan(clear, deps, signal, copies, words, keys), deps);
}

/** Stages 1 to 10 whole, as a write's tags are minted from them: a turn's (calls/turnMask.ts) reads one plan for its write and its question. */
export type WholePlan = Awaited<ReturnType<typeof plan>>;

/** Stages 1 to 10 of a text, read once: the plan a turn writes its tags from (writeOfPlan) and reconciles its question on (question.ts, questionOfPlan). */
export function planWhole(clear: string, deps: MaskDeps, signal: AbortSignal): Promise<WholePlan> {
    return plan(clear, deps, signal);
}

/** A write of a plan read: its namespace minted, its tags, its masked text, its registry, its lookup pairs and its keys; what mask() answers. */
export function writeOfPlan(planned_: WholePlan, deps: MaskDeps) {
    const { escaped, planned, savedTypes, resolved, coreference, emptyCanonical, proposed, second, alone, timings, lap } = planned_;
    const namespace = mintNamespace(deps.random);
    const { tagged, identities, tier3, forms, anchors, cards, redactedLarge } = tagSpans(planned, savedTypes, deps.keys, namespace);
    const masked = writeMasked(escaped, tagged);
    // The names whose type no context gives, at no place of the text.
    const names = planned.filter((p) => isName(p.span.type));
    const settled = new Set(names.filter((p) => (p.span as NameCandidate).unsettled !== true).map((p) => p.canonical));
    const unsettled = new Set(names.map((p) => p.canonical!).filter((canonical) => !settled.has(canonical)));
    const registry = registryOf(planned, tagged, forms, deps.keys, unsettled);
    lap('tags');

    const all = [...identities.values()];
    const mentionLookup = all.flatMap((identity) => mentionLookupPairs(deps.keys, identity));
    // The names the profile left in clear, read over the escaped text where the tags stand -- the windows' readings, and those the model gave
    // of the URLs' own text alone --: none under the default. A name beside the tag of the identity it would mint, under any of the three
    // name types, takes its words' keys alone: the windows decide one identity once, but the URLs' own text is decided apart from them,
    // and a name the windows mask may be read there under a category the profile releases.
    const minted = new Set(all.map((i) => i.id));
    const besideItsTag = (surface: string) => NAME_TYPES.some((type) => {
        const canonical = canonicalName(surface, type);
        return canonical !== '' && minted.has(identify(deps.keys, type, canonical).id);
    });
    const clearKeys = clearNameKeys(escaped, releasedNames([...resolved.readings, ...resolved.urlReleased]), tagged.map((t) => t.span), deps.keys,
        (start, end) => unescapeLiterals(escaped.slice(start, end)), besideItsTag);
    // A writing is a tag of the masked text, minted always; the identity in its place may be none of the write's. In the codec's order.
    const pairKey = (w: UrlWriting) => `${w.writing}${w.inPlaceOf}`;
    const urlWritings = (registry.urlWritings ?? []).filter((w) => minted.has(w.inPlaceOf)).sort((a, b) => (pairKey(a) < pairKey(b) ? -1 : 1));
    lap('lookup');
    const result: MaskResult = {
        masked,
        namespace,
        anchors,
        identities: all.map((i) => ({ id: i.id, class: i.class, type: i.type, commitment: i.commitment, canonical: i.canonical,
            ...(i.class === 'name' && i.type === 'PERSON' ? { words: nameWordKeys(deps.keys, i) } : {}), ...(i.class === 'name' && unsettled.has(i.canonical) ? { unsettled: true as const } : {}) })),
        mentionLookup,
        urlWritings,
        dictionary: { tier3, forms: heldForms(forms, all), ...registry },
        erasureKeys: clearKeys.erasureKeys,
        pieceKeys: clearKeys.pieceKeys,
        tier3Tags: tier3Marks(tagged, personalOver(tagged.map((t) => t.span), resolved.readings)),
        counts: {
            gated: resolved.counts.gated, valueless: resolved.counts.valueless, ruled: resolved.counts.ruled, propagated: resolved.counts.propagated, extended: resolved.counts.extended,
            dropped: resolved.counts.dropped, remainders: resolved.counts.remainders, residue: resolved.counts.residue, cards, redactedLarge,
            coreference, emptyCanonical, proposed, secondTexts: second.texts, secondSent: second.sent, aloneTexts: alone.texts, aloneSent: alone.sent,
        },
        maskedBy: maskedBy(deps.ner.identity, null, deps.windowPlan, deps.rootGeneration, deps.registryGeneration ?? null, deps.profile ?? DEFAULT_PROFILE),
    };
    return { result, tagged, tier3, escaped, timings, resolved };
}

/**
 * The spans of a typed write with each value of its key in its one writing (recordKeys.ts), in every record of it. The text is resolved `again`
 * with what these hide past the records' readings, so that no word stands in clear beside its tag: a name, a reading as any other, carried to its
 * other occurrences; and what a key hides wherever else the values write it (writtenAgain), as a copied value is. But a value that stays as its
 * records read it (staysAsRead) does so in every field of the key that the write has it in, whatever another key hides.
 */
function keysWritten(escaped: string, first: ResolvedSpans, keys: KeysToWrite, at: (clear: number) => number,
    again: (named: readonly NerSpan[], copies: readonly CopiedSpan[]) => ResolvedSpans, deps: MaskDeps): ResolvedSpans {
    type Value = { readonly field: string; readonly value: string; readonly at: readonly number[] };
    type Place = { readonly start: number; readonly end: number; readonly own: Writing; readonly writing: Writing };
    const values = keys.values.map((key): Value => ({ ...key, at: key.at.map(at).filter((start) => escaped.startsWith(key.value, start)) }));
    const read = (spans: readonly FinalSpan[], { value, at: starts }: Value) => starts.map((start) => ({ start, end: start + value.length, own: writingAt(spans, start, start + value.length) }));
    const stays = staysAsRead(values, keys.rows);
    const asRead = values.filter(({ value }) => stays(value)).flatMap((key) => read(first.spans, key).flatMap(({ own, ...place }): Place[] => (own === null ? [] : [{ ...place, own, writing: own }])));
    const written = (spans: readonly FinalSpan[], before: ReadonlyMap<Value, Writing>) => {
        const places: Place[] = [], writings = new Map<Value, Writing>();
        for (const key of values.filter(({ value }) => !stays(value))) {
            const of = read(spans, key), own = of.map((place) => place.own);
            const taken = own.every((one) => one !== null) ? keyWritings(key.value, own, keys.rows.get(key.field)!, before.get(key)) : null;
            if (taken?.[0] === undefined) continue;
            writings.set(key, taken[0]);
            places.push(...of.map((place, i) => ({ ...place, own: place.own!, writing: taken[i]! })));
        }
        return { places, writings };
    };
    const spansOf = (places: readonly Place[]) => places.flatMap(({ start, writing }) => writing.map((s): FinalSpan => ({ ...s, start: start + s.start, end: start + s.end })));
    const takenBy = (places: readonly Place[]) => {
        const taken = new Occupancy(escaped.length);
        for (const place of places) taken.add(place);
        return taken;
    };
    const kept = takenBy(asRead);
    let resolved = first;
    let { places, writings } = written(resolved.spans, new Map());
    const named = places.flatMap(({ start, own, writing }) => writing.flatMap((s): NerSpan[] => (isName(s.type) && !own.some((o) => o.start === s.start && o.end === s.end)
        ? [{ start: start + s.start, end: start + s.end, type: s.type, category: KNOWN_READING[s.type], score: 1, ...((s as NameCandidate).unsettled === true ? { ofCard: true as const } : {}) }] : [])));
    const keyed = takenBy(places);
    const others = keys.words.map((s) => ({ ...s, start: at(s.start), end: at(s.end) })).filter((s) => !keyed.overlaps(s));
    const copies = writtenAgain(escaped, spansOf(places), resolved.spans, others)
        .map((s): CopiedSpan => ({ start: s.start, end: s.end, type: tagTypeOf(s), category: isName(s.type) ? undefined : categoryOf(s) }));
    if (named.length + copies.length > 0) {
        resolved = again(named, copies);
        places = written(resolved.spans, writings).places;
    }
    const taken = takenBy(places);
    return {
        ...resolved, hidden: [...resolved.hidden.filter((line) => !kept.overlaps(line)), ...first.hidden.filter((line) => kept.overlaps(line))],
        spans: [...resolved.spans.filter((s) => !taken.overlaps(s) && !kept.overlaps(s)), ...spansOf([...asRead, ...places])].sort((a, b) => a.start - b.start || a.end - b.end),
    };
}

/**
 * Stages 1 to 10, and their clock: what masking() and planMask() share; a write's copied values' intervals (maskInStretches) taken after the
 * precedence, a contract's words out of every reading before it, and its records' keys written after both.
 */
async function plan(clear: string, deps: MaskDeps, signal: AbortSignal, copies: readonly CopiedValue[] = [], words: readonly ContractStretch[] = [], keys?: KeysToWrite) {
    signal.throwIfAborted();
    if (LONE_SURROGATE.test(clear)) throw new MaskInputRefused('ill_formed_utf16');
    const now = deps.clock ?? (() => 0);
    const timings = { escape: 0, detectors: 0, ner: 0, stages: 0, canonicals: 0, coreference: 0, types: 0, tags: 0, lookup: 0 };
    let mark = now();
    const lap = (stage: keyof typeof timings) => { const t = now(); timings[stage] += t - mark; mark = t; };
    const escaped = escapeLiterals(clear);
    lap('escape');
    // The detectors read the text as gbtag/1's rules read it (packages/gbtag/src/unicode.ts), every offset kept: a code point 17.0 does not
    // assign is a noncharacter on any runtime, so an e-mail's and a domain's span and canonical, which is an identity, are 17.0's, and a
    // runtime of 18.0 moves none of them.
    const detected = deps.detect === undefined ? detectAll(pinned(escaped), undefined, true) : deps.detect(pinned(escaped));
    lap('detectors');
    const read = escaped === '' ? [] : await deps.findNames(deps.ner, escaped, signal);
    // The names read alone (pipeline/alone.ts): a name's longer run read whole, and the words the model took for a card; neither where the profile
    // leaves every name it adds in clear and the registry knows no name, which would keep one masked. The sums a free label may name asked in
    // the same call (askedSums).
    const alone = { texts: 0, sent: 0 };
    // A sum the model read in its context is one, unasked; one it read as another value, or as none, is asked (askedSums).
    const amountAt = new Uint8Array(escaped.length + 1);
    for (const r of read) if (r.category === 'amount') amountAt.fill(1, r.start, r.end);
    const readAsASum = (s: DetectorSpan): boolean => amountAt.subarray(s.start, s.end).includes(1);
    // Each within the tokens of one text, as every text the model reads: a label past them, on a page past them, is not asked.
    const labels = [...new Set(detected.flatMap((s) => (s.ask === undefined || readAsASum(s) ? [] : [modelView(s.ask.text)])))].filter((t) => modelTokens(t) <= MAX_MODEL_TOKENS);
    const sums: AlsoAsked = { texts: labels.slice(0, LABELS_ASKED_MOST), answers: new Map() };
    const releases = (names: readonly Reading[]) => names.every((c) => (deps.profile ?? DEFAULT_PROFILE).off.has(c as Category)) && (deps.knownTypes === undefined || deps.knownTypes.size === 0);
    let aloneSpans: readonly NerSpan[] = read;
    if (deps.identifiersAsWords === true || releases([...READ_ALONE, 'person'])) {
        for (const [text, spans] of await askedAlone(deps.ner, sums.texts, signal, deps.secondary, alone)) sums.answers.set(text, spans);
    } else aloneSpans = await namesAlone(deps.ner, escaped, read, signal, deps.secondary, alone, sums, !releases(READ_ALONE));
    const detectorSpans = askedSums(detected, sums.answers, readAsASum);
    const escapedAt = copies.length === 0 && words.length === 0 ? [] : escapedOffsets(clear, escaped);
    const inEscaped = (s: { readonly start: number; readonly end: number }) => ({ start: escapedAt[s.start]!, end: escapedAt[s.end]! });
    const contract = words.length === 0 ? undefined : { all: new Occupancy(escaped.length), between: new Occupancy(escaped.length) };
    for (const word of words) for (const taken of word.inValue === true ? [contract!.all] : [contract!.all, contract!.between]) taken.add(inEscaped(word));
    lap('ner');
    // The registry, asked once a canonical: a name it knows was masked, and stays masked, under its saved type.
    const asked = new Map<string, NameType | undefined>();
    const knownName = (canonical: string): NameType | undefined => {
        if (deps.knownTypes === undefined || deps.knownTypes.size === 0 || canonical === '') return undefined;
        if (!asked.has(canonical)) asked.set(canonical, deps.knownTypes.get(identify(deps.keys, 'PERSON', canonical).id));
        return asked.get(canonical);
    };
    // A value's reading of letters alone -- a handle, a code the model guessed --, of a name the registry knows, is that name: its identity and
    // its saved type, as a name's reading of it would take them, so that one person is one identity whichever way the model reads the name;
    // and one a person the model read in this text writes -- the name, a word of it, its initials --, that person (personForms).
    const ofPersons = personForms(escaped, read, deps.profile ?? DEFAULT_PROFILE);
    const mapped = aloneSpans.map((s) => {
        if (isNameReading(s.category) || s.category === 'address') return s;
        const written = unescapeLiterals(escaped.slice(s.start, s.end));
        const letters = LETTERS_ALONE.test(escaped.slice(s.start, s.end));
        if ((letters || INITIALS.test(written)) && ofPersons(written)) return { ...s, type: 'PERSON' as const, category: 'person' as const };
        if (!letters) return s;
        const known = knownNameOf(written, 'PERSON', knownName);
        return known === undefined ? s : { ...s, type: known.type, category: KNOWN_READING[known.type] };
    });
    const nerSpans = deps.knownWords === undefined ? mapped : [...mapped, ...knownWords(escaped, [...detectorSpans, ...mapped], deps)];
    // A registry that holds names: a name is looked up inside a released reading over the scan's whole bound (pipeline/spans.ts).
    const context = { profile: deps.profile ?? DEFAULT_PROFILE, knownName, knowsNames: deps.knownTypes !== undefined && deps.knownTypes.size > 0,
        ...(contract === undefined ? {} : { words: contract }) };
    let readings: readonly NerSpan[] = nerSpans;
    let resolving: ResolveContext = context;
    let resolved: ResolvedSpans = resolveSpans(escaped, detectorSpans, readings, resolving);
    lap('stages');
    const second = { texts: 0, sent: 0 };
    if (resolved.offContainers.length > 0) {
        // The URLs' own text's readings are no reading of a container's text (pipeline/spans.ts, THE URLS' OWN TEXT).
        const read = await secondReading(deps.ner, escaped, resolved.offContainers, nerSpans.filter((s) => s.fromUrl !== true), signal, deps.secondary, second);
        lap('ner');
        if (read.length > 0) {
            readings = [...nerSpans, ...read].sort((a, b) => a.start - b.start || a.end - b.end);
            resolving = { ...context, second: new Set(read.map((s) => `${s.start}:${s.end}:${s.category}`)) };
            resolved = resolveSpans(escaped, detectorSpans, readings, resolving);
        }
        lap('stages');
    }
    // Each copied value as the masker made it, its interval one span of its tag's type, whatever the words glued to it read as.
    const copiedSpans = copies.map((c): CopiedSpan => ({ ...inEscaped(c), type: c.type,
        category: c.type === 'IDENTIFIER' && c.id !== undefined ? provedReading(deps.keys, clear.slice(c.start, c.end), c.id) : undefined }));
    const copied = (of: ResolvedSpans, more: readonly CopiedSpan[]): ResolvedSpans => (copies.length + more.length === 0 ? of
        : { ...of, spans: withCopies(escaped, of.spans, [...copiedSpans, ...more], context) });
    resolved = copied(resolved, []);
    if (keys !== undefined && keys.values.length > 0) {
        // What the keys hide is hidden whatever the profile leaves in clear, as a copied value is.
        resolved = keysWritten(escaped, resolved, keys, (at) => escapedAt[at]!,
            (named, more) => copied(resolveSpans(escaped, detectorSpans, [...readings, ...named].sort((a, b) => a.start - b.start || a.end - b.end), resolving), more), deps);
        lap('stages');
    }
    const spans = resolved.spans;

    // The values and the canonicals; a value or a canonical over the limit is redacted -- a Tier 3 value, of no canonical, held whatever its
    // length, its tag standing and the codec holding it past its family's cap as too_long.
    const valued: Planned[] = spans.map((span) => ({ span, value: unescapeLiterals(escaped.slice(span.start, span.end)) }));
    const isFromUrl = (p: Planned) => (p.span as { readonly fromUrl?: true }).fromUrl === true;
    // The names a window's reading leaves in clear in the write, a letter or digit of its stretch under no span, by their canonicals under
    // the three name types: a reading of the URLs' own text of one of them takes its writing's identity, so that one identity has one
    // decision -- taking the name's own, masked in a URL and in clear in the prose, it would be the tag a later write gives the clear name.
    // Read only where that text read something.
    const inClear = new Set<string>();
    if (valued.some(isFromUrl)) {
        const covered = new Uint8Array(escaped.length + 1);
        for (const s of spans) covered.fill(1, s.start, s.end);
        for (const r of resolved.readings) {
            if (!isNameReading(r.category)) continue;
            if (!openLetter(escaped, r, covered)) continue;
            const value = unescapeLiterals(escaped.slice(r.start, r.end));
            for (const type of NAME_TYPES) {
                const k = canonicalName(value, type);
                if (k !== '') inClear.add(k);
            }
        }
    }
    let emptyCanonical = 0;
    const planned = valued.filter((p) => {
        if (TIER3.includes(p.span.type)) return true;
        if (utf8Length(p.value) > CANONICAL_BYTES) { p.redact = true; return true; }
        if (p.span.type === 'CARD') return true;
        // A name's canonical is the resolution's: the one the registry knows, or the one under the type its identity is decided -- a reading of
        // the URLs' own text's too, whose identity is decided below (pipeline/spans.ts, THE URLS' OWN TEXT), else its writing's where a window's
        // reading leaves the name in clear. A value that text reads is its writing's identity.
        const named = isName(p.span.type) ? ((p.span as { readonly canonical?: string }).canonical ?? canonicalName(p.value, p.span.type)) : undefined;
        const own = named ?? (p.span.source === 'detector' ? p.span.canonical : modelValueCanonical((p.span as ValueCandidate).category, p.value));
        const canonical = isFromUrl(p) && (named === undefined || inClear.has(named)) ? urlWritingCanonical(p.value) : own;
        // A name whose canonical is empty names nothing: its text stays, counted. A detector's span always carries one, and a value the
        // model read holds a letter or digit of its kind (pipeline/modelValues.ts).
        if (canonical === '' && isName(p.span.type)) { emptyCanonical++; return false; }
        if (canonical === undefined || canonical === '') throw new Error('mask: a span with no canonical');
        if (utf8Length(canonical) > CANONICAL_BYTES) { p.redact = true; return true; }
        // Its writing's identity in place of its own canonical's: a name's whatever its length, the bound a tag's and a name in clear taking none;
        // a value's where a tag could take it, not empty and within the bound.
        if (own && canonical !== own && (named !== undefined || utf8Length(own) <= CANONICAL_BYTES)) p.inPlaceOf = { type: p.span.type as Tier12Type, canonical: own };
        p.canonical = canonical;
        return true;
    });
    // A name a hyphen at a line's end breaks is read as written, a compound's, as an erasure reads it (pipeline/clearNames.ts), the judge reading it
    // beside its whole writing: joined, her erasure, which no registry tells another's compound from hyphenation, misses that writing in clear. A soft
    // hyphen's writing, which the canonical reads joined, takes the identity pipeline/8 gave it (tags/normalize.ts, softHyphensApart) wherever that one is
    // known, the registry's under any type (pipeline/spans.ts, knownNameOf) or one the write's names written with none write; the joined one's else. A
    // name minted so is one identity in every write, a question's too.
    const plainly = new Set(planned.filter((p) => !p.redact && isName(p.span.type) && !p.value.includes('\u00AD')).map((p) => p.canonical!));
    for (const p of planned) {
        if (p.redact || !isName(p.span.type) || !p.value.includes('\u00AD')) continue;
        const value = softHyphensApart(p.value);
        const known = knownNameOf(value, p.span.type as NameType, knownName)?.canonical;
        const spaced = known ?? canonicalName(value, p.span.type as NameType);
        if (spaced !== '' && spaced !== p.canonical && (known !== undefined || plainly.has(spaced))) p.canonical = spaced;
    }
    lap('canonicals');
    // The registry's saved type of each name's canonical it knows: the identity is one under any name's type, its class `name`
    // (tags/identity.ts), and it keeps the first type that a reading in a context gave it in the project.
    const known = new Map<string, NameType>();
    const nameCanonicals = [...new Set(planned.filter((p) => !p.redact && isName(p.span.type)).map((p) => p.canonical!))].filter((canonical) => {
        const saved = deps.knownTypes === undefined ? undefined : deps.knownTypes.get(identify(deps.keys, 'PERSON', canonical).id);
        if (saved !== undefined) known.set(canonical, saved);
        return saved === undefined;
    });
    // Each canonical's saved type, decided once and before the coreference rewrites any canonical, so that a full name keeps its own
    // reading's type, never a partial name's linked to it: the registry's, or the type its identity's readings vote for in their context
    // (pipeline/spans.ts). The windows' readings first, a copied tag's or a card's words' after those a context gave: a reading of the URLs'
    // own text, read out of the text's context, types only an identity none of theirs holds.
    const savedTypes = new Map<string, NameType>();
    // Asked of a name's span alone (isName below).
    const typeOf = (p: Planned): NameType => known.get(p.canonical!) ?? (p.span as { readonly tagType?: NameType }).tagType ?? p.span.type as NameType;
    const urlTexts: Planned[] = [];
    const unsettled: Planned[] = [];
    for (const p of planned) {
        if (p.redact || !isName(p.span.type)) continue;
        if (isFromUrl(p)) urlTexts.push(p);
        else if ((p.span as NameCandidate).unsettled === true) unsettled.push(p);
        else if (!savedTypes.has(p.canonical!)) savedTypes.set(p.canonical!, typeOf(p));
    }
    for (const p of [...unsettled, ...urlTexts]) if (!savedTypes.has(p.canonical!)) savedTypes.set(p.canonical!, typeOf(p));
    lap('types');
    // The coreference of persons (coreference.ts), by the type each identity is saved under, in the text's order. A name the scan found
    // inside a URL is read by none, so that a full name the registry knows, found there, moves no surname of the prose; nor a reading of
    // the URLs' own text, read out of the text's context.
    const persons = planned.filter((p) => !p.redact && isName(p.span.type) && savedTypes.get(p.canonical!) === 'PERSON'
        && (p.span as { readonly foundInUrl?: true }).foundInUrl !== true && (p.span as { readonly fromUrl?: true }).fromUrl !== true);
    const vetoed = vetoGuard(deps.keys, deps.vetoes);
    const coreference = corefer(persons.map((p) => p.canonical!), vetoed.names);
    persons.forEach((p, i) => {
        if (coreference.canonicals[i] !== p.canonical) p.linked = true;
        p.canonical = coreference.canonicals[i];
    });
    // A partial name the text holds no full name of: the one person of the conversation its part names (MaskDeps.anchors), if one alone.
    const anchors = new Map<string, Set<string>>();
    for (const a of deps.anchors ?? []) anchors.set(a.key, (anchors.get(a.key) ?? new Set<string>()).add(a.id));
    persons.forEach((p, i) => {
        const keys = anchors.size > 0 && coreference.open[i] ? lookupParts(p.canonical!).flatMap((part) => lookupKey(deps.keys, part.component, part.word) ?? []) : [];
        if (keys.length === 0) return;
        const own = identify(deps.keys, 'PERSON', p.canonical!).id;
        const ids = new Set(keys.flatMap((key) => [...anchors.get(key) ?? []]).filter((id) => id !== own && !vetoed.nameAndId(p.canonical!, id)));
        if (ids.size === 1) { p.anchoredTo = [...ids][0]!; p.linked = true; }
    });
    // Then a span inside a URL whose identity the write writes another way too -- the name written otherwise in another URL, a surname the
    // coreference linked to it, a handle written with its "@" in the prose -- takes an identity of its own writing, a name's with its
    // identity's saved type, since the codec gives an identity back as its first form; the first of its spans keeps the identity, so that the
    // registry learns it and a later write looks it up. A reading of the URLs' own text keeps an identity the windows' readings hold only in
    // the writing that keeps it, else takes its writing's, and moves none of their identities nor their types. A text with no URL, none of it.
    if (planned.some((p) => (p.span as { readonly inUrl?: true }).inUrl === true)) {
        const identityOf = (p: Planned) => `${isName(p.span.type) ? 'name' : p.span.type}|${p.canonical}`;
        const writingsOf = new Map<string, { readonly values: Set<string>; readonly first: string; outside: boolean; readonly fromUrl: boolean }>();
        for (const fromUrl of [false, true]) {
            for (const p of planned) {
                if (p.redact || p.canonical === undefined || isFromUrl(p) !== fromUrl) continue;
                const key = identityOf(p);
                const seen = writingsOf.get(key) ?? { values: new Set<string>(), first: p.value, outside: false, fromUrl };
                if (seen.fromUrl !== fromUrl) continue;
                seen.values.add(p.value);
                if ((p.span as { readonly inUrl?: true }).inUrl !== true) seen.outside = true;
                writingsOf.set(key, seen);
            }
        }
        for (const fromUrl of [false, true]) {
            for (const p of planned) {
                if (p.redact || p.canonical === undefined || isFromUrl(p) !== fromUrl || (p.span as { readonly inUrl?: true }).inUrl !== true) continue;
                const seen = writingsOf.get(identityOf(p))!;
                if (p.value === seen.first && (seen.values.size < 2 || !seen.outside)) continue;
                const writing = urlWritingCanonical(p.value);
                if (utf8Length(writing) > CANONICAL_BYTES) continue;
                if (isName(p.span.type) && !savedTypes.has(writing)) {
                    const saved = deps.knownTypes === undefined ? undefined : deps.knownTypes.get(identify(deps.keys, 'PERSON', writing).id);
                    savedTypes.set(writing, saved ?? savedTypes.get(p.canonical)!);
                }
                p.inPlaceOf = { type: p.span.type as Tier12Type, canonical: p.canonical };
                p.canonical = writing;
            }
        }
    }
    lap('coreference');
    return { escaped, planned, savedTypes, resolved, coreference: coreference.counts, emptyCanonical, proposed: nameCanonicals.length, second, alone, timings, lap };
}
