// The masking of a text a model generated from masked text -- a brief, a record, an agent's search, an answer -- as its source was masked:
// nothing read as a value leaves that did not leave with the source, and every name the source covers stays covered. The model reads the
// derived texts decoded, a name's tag as its first form, a Tier 3 tag as its type's placeholder (rule 0), after the caller's context. Then,
// in order: a tag already there is kept where the source shows it or the registry knows it, else REDACTED; rule 1, every form of a name the
// source tagged takes its tag, in any case -- a form two of its identities share a tag of its own (sharedPlanned); the pieces' rule, a
// piece of one person's name that person's tag; rule 2, a value the source shows in clear stays so; rule 3, the rest masked. A reading that
// reaches past a stretch kept leaves parts, each decided as a reading, a value's from the sign its reader reads as its start
// (pipeline/modelValues.ts, openingAt). Identifiers are read as words, in a masking of their own, never rewritten. What each rule leaves,
// and why: the lessons, pipeline/derived.test.ts. No module logs: the counts are the hooks.

import { REDACTED, TIER12_TYPES, escapeAt, escapeLiterals, tagAt, tagFormEnd, tier12Tag, type ParsedTag, type Tier12Type, type Tier3Type } from '../../../../packages/gbtag/src/index.ts';
import { RESULT_TAG } from '../../../../packages/masker-wire/src/answer.ts';
import { TYPE_READINGS_MOST, type ReadAs, type TypeReading } from '../../../../packages/masker-wire/src/typeReadings.ts';
import { NAME_TYPES, TIER3_TYPES, type DisplayForm, type EntityType, type FamilyDictionary, type NameType } from '../entities.ts';
import { maskedBy, type MaskedBy } from '../maskedBy.ts';
import { nameWordKeys, nameWords } from '../tags/mentionLookup.ts';
import { mintNamespace } from '../tags/namespace.ts';
import { GENERATIONAL_SUFFIXES, SURNAME_PARTICLES, TITLES } from '../tags/lexicon.ts';
import { identify } from '../tags/identity.ts';
import { vetoGuard, type VetoGuard } from '../tags/vetoes.ts';
import type { TagKeys } from '../tags/keys.ts';
import { canonicalName } from '../tags/normalize.ts';
import { CANONICAL_BYTES, shapeOf, type WriteShape } from '../codec/content.ts';
import { isMark } from '../detectors/separators.ts';
import { DEFAULT_PROFILE, isNameReading, nameTypeOf, type Reading as Category } from '../categories.ts';
import { codePointAt, codePointBefore, type Candidate, type NameCandidate } from './candidate.ts';
import { asFolded, foldText, holdsAsFolded, pointView } from './fold.ts';
import { personalOver, planMask, tagSpans, tier3Marks, toClearOffsets, writeMasked, type IdentityProposal, type MaskDeps, type MaskPlan, type Planned, type Tier3Mark } from './mask.ts';
import { clearNameKeys, type ClearKeys, type ClearReading } from './clearNames.ts';
import { personForm } from './coreference.ts';
import { failedGate } from './gates.ts';
import { holdsItsKind, lastFourOf, modelValueCanonical, openingAt } from './modelValues.ts';
import { Occupancy } from './occupancy.ts';
import { NUMBERS, categoryOf, knownNameOf } from './spans.ts';

/**
 * The version of these rules, in the stamp of every derived write: raised with every change of what they mask, so that the stamp tells two
 * maskers apart; a change made before its version reaches `main` keeps it.
 */
export const DERIVED_RULES = 'derived/12';

/**
 * What the masker's model reads in place of a tag with no form to read (RULE 0 for a Tier 3 value; a name the source opened no form of; a
 * pending person): one ordinary value of its type, the same whatever stands behind the tag, so that the words around it are read as they are
 * around such a value, and so that nothing the masking reads or writes depends on a value. Stamped (derivedStamp).
 */
export const PLACEHOLDERS = Object.freeze({
    AMOUNT: '$1,000.00',
    ADDRESS: '1 Main Street, Springfield',
    DOB: '1 January 1970',
    PERSON: 'Alex Doe',
    ORGANIZATION: 'Example Holdings Ltd',
    LOCATION: 'Springfield',
    EMAIL: 'someone@example.com',
    PHONE: '+1 555 0100',
    IDENTIFIER: 'ID-0000',
    DOMAIN: 'example.com',
} as const);
export type PlaceholderType = keyof typeof PLACEHOLDERS;

/** The canonicals of the names' placeholders: a reading the plan linked to one is a placeholder's, never a name's (maskDerivedDetailed). */
const PLACEHOLDER_CANONICALS: ReadonlySet<string> = new Set((['PERSON', 'ORGANIZATION', 'LOCATION'] as const).map((type) => canonicalName(PLACEHOLDERS[type], type)));

/** What a derived write's stamp holds besides the masker's: the rules' version and the placeholders its model read. */
export type DerivedStamp = { readonly rules: string; readonly placeholders: Readonly<Record<PlaceholderType, string>> };

export const DERIVED_STAMP: DerivedStamp = Object.freeze({ rules: DERIVED_RULES, placeholders: PLACEHOLDERS });

/** Between two derived texts of one write, in the one text the model reads: a blank line, which a value read across says it read two as one. */
const BETWEEN = '\n\n';

/** A derived text: prose, or a list of identifiers -- a type's name, its fields' names. */
export type DerivedText = { readonly text: string } | { readonly identifiers: readonly string[] };

/** The source of a derived write: the masked texts its generating call read, and every form its writes gave their names (their forms opened). */
export type DerivedSource = {
    readonly texts: readonly string[];
    /** A stretch of one of the texts the model reads before the derived texts; its readings decide nothing, none of it is written. */
    readonly context?: string;
    /** Every surface of each identity of the source's writes, an id once a surface, an id's in their order: its first its form to show. */
    readonly forms: readonly DisplayForm[];
};

export type DerivedCounts = {
    readonly texts: number;
    readonly identifiers: number;
    /** Tags of the derived texts kept, identical: the source shows them, or the registry knows a name's identity. */
    readonly kept: number;
    /** Tags no source shows and no registry knows, written REDACTED; and REDACTED already written, kept. */
    readonly invented: number;
    readonly redacted: number;
    /** Rule 1: names the source tagged, found by a form; and the stretches a form two identities share masks, under a tag of its own. */
    readonly matched: number;
    readonly sharedForms: number;
    /** The pieces' rule: readings that are a piece of one person's name; and of two persons' or more, masked under their own tag. */
    readonly pieces: number;
    readonly sharedPieces: number;
    /** Rule 2: readings and parts the source shows in clear, left so. */
    readonly sourceClear: number;
    /** Rule 3: readings and parts masked under a tag of their own. */
    readonly masked: number;
    /** Readings and parts of no value: an identifier's Tier 3 reading or part with no digit and no number word; a part with no character of its kind. */
    readonly noValue: number;
    /** Texts masked again alone, a reading having crossed into another. */
    readonly alone: number;
    readonly redactedLarge: number;
    /** Identifiers that hold masked material. */
    readonly holdsMasked: number;
    /** Identifiers that hold a name rule 2 keeps in clear. */
    readonly holdsClear: number;
    /** A request's handles kept as written (RequestMasking). */
    readonly handles: number;
    /** A model's values of rule 3 that are no data of the user's, left as it wrote them (RequestMasking). */
    readonly asWritten: number;
};

/**
 * The steps of the masking's own loops, counted: a step each element a loop visits -- a unit of a text a pass reads, a form, a word, a node of
 * rule 1's forms, a stretch kept, a reading, a decision, a token of rule 2's index, a probe of a search. What the lessons read of the work at
 * N and at 2N, never a time; the product reads nothing of it.
 */
export type DerivedWork = { steps: number };

/** The keys of the names a derived text keeps in clear (pipeline/clearNames.ts), each once: an erasure key a name wholly in clear, a piece's key a word. */
export type DerivedKeys = { readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[] };

/**
 * An identity the derived write proposes, and of a name whether no whole reading in a context made it -- only a reading's parts (THE PARTS), a
 * form two identities share, or a card's words alone (`unsettled`) --: the core decides whether its registry learns it. A value is never so marked.
 */
export type DerivedIdentity = IdentityProposal & { readonly partsOnly: boolean };

export type DerivedResult = {
    /**
     * Each derived text, in the order given, with the keys of the names it keeps in clear: prose masked; a list of identifiers, whether each holds
     * masked material and whether it holds a name kept in clear (packages/masker-wire).
     */
    readonly derived: ReadonlyArray<({ readonly masked: string } | { readonly identifiers: ReadonlyArray<{ readonly holdsMasked: boolean; readonly holdsClear: boolean }> }) & DerivedKeys>;
    /**
     * Each derived text as its vocabulary reads it (calls/derivedMask.ts), so that no entry comes of what only its source shows: prose, its
     * masked text with each reading and part rule 2 keeps on the source's word written REDACTED; a list of identifiers, whether each gives
     * entries -- one that holds neither masked material nor anything rule 2 keeps, a name or a value.
     */
    readonly vocabularyOf: ReadonlyArray<string | readonly boolean[]>;
    /** The derived write's own Tier 3 namespace. */
    readonly namespace: string;
    /** The Tier 1 and 2 tags of the masked texts, each once, in the order they first stand. */
    readonly anchors: readonly string[];
    /** The identities rule 3 masked, each with its canonical: what the write proposes. A name the source tagged is the project's already. */
    readonly identities: readonly DerivedIdentity[];
    /** The derived write's own Tier 3 tags, each once in the order it first stands, and whether its value is a person's by its category (mask.ts). */
    readonly tier3Tags: readonly Tier3Mark[];
    /**
     * The Tier 3 values rule 3 masked; every surface of each identity the masked texts tag, its own writings first, then its source's forms,
     * as many as the shape has room for.
     */
    readonly dictionary: FamilyDictionary;
    /** What sizes its dictionary: its masked texts' tags, a slot each standing there (codec/content.ts, WriteShape). */
    readonly shape: WriteShape;
    readonly maskedBy: MaskedBy & { readonly derived: DerivedStamp };
    readonly counts: DerivedCounts;
    /**
     * Of each prose text, by its index, what it wrote REDACTED in place of a form: each handle of another request and each tag no source
     * shows and the registry does not know, as written, and how many forms of a tag copied wrong; a list's, none.
     */
    readonly faults: ReadonlyArray<DerivedFaults | null>;
    /**
     * Of each prose text, by its index, each tag the masking wrote in place of words a model's text held in clear (RequestMasking, which
     * reads no piece) that the sources hold -- a form of a name they tag, the identity or the value of the same writing --, each once;
     * never one it held as a tag, nor one rule 3 mints for what they hold not. A list's, none.
     */
    readonly sourced: ReadonlyArray<readonly string[] | null>;
};

/** What a prose text's masking wrote REDACTED in place of a strict tag or a handle, as written, and of a form copied wrong, counted. */
export type DerivedFaults = { readonly handles: readonly string[]; readonly tags: readonly string[]; readonly forms: number };

// ---------------------------------------------------------------- words as rule 1 compares them

type Word = { readonly word: string; readonly start: number; readonly end: number };

const APOSTROPHE = "'";
const WORDLIKE = /[\p{L}\p{N}\p{M}']/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const MARKS = /\p{M}/gu;
const HYPHENS = new Set(['-', String.fromCodePoint(0x2010), String.fromCodePoint(0x2011), String.fromCodePoint(0xfe63), String.fromCodePoint(0xff0d)]);

/**
 * A text's words as rule 1 compares them, each with its stretch: the text folded as the masker folds a name (pipeline/fold.ts: NFKC cluster
 * by cluster, the apostrophes the straight one, lower case), each run of letters, digits, marks and apostrophes a word without its marks and
 * apostrophes, as a canonical drops them (tags/normalize.ts, rules 6 and 10), a final possessive apart.
 */
export function wordsOf(text: string): Word[] {
    // By code points: a letter outside the BMP that NFKC keeps -- Adlam, Osage, an ideograph of an extension -- is a word's.
    const view = foldText(text, true);
    const folded = view.text;
    const out: Word[] = [];
    const pointAt = (k: number): string => String.fromCodePoint(folded.codePointAt(k) as number);
    let i = 0;
    while (i < folded.length) {
        const first = pointAt(i);
        if (!WORDLIKE.test(first)) {
            i += first.length;
            continue;
        }
        let j = i;
        while (j < folded.length) {
            const point = pointAt(j);
            if (!WORDLIKE.test(point)) break;
            j += point.length;
        }
        let end = j;
        // A final possessive is no part of the name: "Vandrell's" is the word "vandrell".
        if (end - i > 2 && folded[end - 2] === APOSTROPHE && folded[end - 1] === 's') end -= 2;
        const word = folded.slice(i, end).normalize('NFD').replace(MARKS, '').split(APOSTROPHE).join('').normalize('NFC');
        if (LETTER_OR_DIGIT.test(word)) out.push({ word, start: view.start[i] as number, end: view.end[end] as number });
        i = j;
    }
    return out;
}

/**
 * What stands between two words, as the forms compare it: nothing but spaces and hyphens is "joined"; anything else is its marks without the
 * spaces -- a comma, an ampersand, a full stop -- which the form must have there too. A full stop after an initial is a join ("J. Smith").
 */
function joinOf(between: string, initial: boolean): string {
    const marks = (pointView(between)?.text ?? between).replace(/\s+/gu, '');
    if ([...marks].every((c) => HYPHENS.has(c))) return '';
    if (initial && marks === '.') return '';
    return marks;
}

const letterCount = (s: string): number => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;

/** The words of a form and what joins them, as they are matched: a key per form. */
type Pattern = { readonly words: readonly string[]; readonly joins: readonly string[] };

function patternOf(text: string): Pattern | null {
    const words = wordsOf(text);
    if (words.length === 0) return null;
    const joins = words.slice(1).map((w, k) => joinOf(text.slice((words[k] as Word).end, w.start), letterCount((words[k] as Word).word) === 1));
    return { words: words.map((w) => w.word), joins };
}

const TITLE_WORDS: ReadonlySet<string> = new Set(TITLES);
const SUFFIX_WORDS: ReadonlySet<string> = new Set(GENERATIONAL_SUFFIXES);
const PARTICLE_WORDS: ReadonlySet<string> = new Set(SURNAME_PARTICLES);

/** A person's words without the lexicon's titles before them and its generational suffixes after: the name a title stood with. */
function bareName(words: readonly string[]): [number, number] {
    let first = 0;
    let last = words.length;
    while (first < last - 1 && TITLE_WORDS.has(words[first] as string)) first += 1;
    while (last > first + 1 && SUFFIX_WORDS.has(words[last - 1] as string)) last -= 1;
    return [first, last];
}

// ---------------------------------------------------------------- the source

type Name = { readonly tag: string; readonly id: string; readonly type: Tier12Type; readonly forms: readonly string[] };

/**
 * Rule 1's forms as a tree of their words: from a form's first word, each next word by what joins it to the one before ("join", U+0000, the
 * word), and at each node the names whose form ends there, in the order of the forms. A text's word is matched by walking from it, never by
 * trying each form that begins with it: forms sharing a first word cost each of its occurrences once each.
 */
type FormNode = { readonly next: Map<string, FormNode>; readonly ends: Array<{ readonly tag: string; readonly person: boolean }> };
const formNode = (): FormNode => ({ next: new Map(), ends: [] });

/** A Tier 1 or 2 tag's type. */
const typeOfTag = (tag: string): Tier12Type => /^\[([A-Z]+)_/u.exec(tag)?.[1] as Tier12Type;

/** A type's place in the tags' order (TIER12_TYPES): a person's, an organization's, a place's, then a value's. */
const rankOf = (type: Tier12Type): number => TIER12_TYPES.indexOf(type);

/** Of the identities a form ends at, the one it stands for when they are two or more: one of the first type in the tags' order, whatever the source's order. */
const sharedEnd = (ends: FormNode['ends']): FormNode['ends'][number] => ends.reduce((a, b) => (rankOf(typeOfTag(b.tag)) < rankOf(typeOfTag(a.tag)) ? b : a));

/** What the rules read of the source: the tags it shows, its words in clear, the names its writes tagged with every form, the persons' pieces. */
type Source = {
    readonly shown: ReadonlySet<string>;
    /** The source's text outside its tags, its escapes read, a tag a mark no word goes through, its spaces one: rule 2's text. */
    readonly clear: string;
    readonly names: ReadonlyMap<string, Name>;
    readonly formsById: ReadonlyMap<string, readonly string[]>;
    /** Rule 1's forms, from their first word. */
    readonly firstWords: ReadonlyMap<string, FormNode>;
    /**
     * Rule 1's forms in an identifier, each also as an identifier writes it (identifierPatternsOf), parted at its boundaries and apostrophes,
     * joined by nothing: "DeVorn", "Area51" or "O'Varra" is found where an identifier parts it ("De Vorn", "Area 51", "O Varra"). Built at
     * the first identifier, once.
     */
    readonly identifierWords: () => ReadonlyMap<string, FormNode>;
    /** Each piece of a person's name, and the persons' tags whose names hold it. */
    readonly pieces: ReadonlyMap<string, ReadonlySet<string>>;
    /** Every word of the names' forms, in prose and parted: a word the source covers, which no part is left as written for its shape alone. */
    readonly formWords: ReadonlySet<string>;
};

/** A masked text as it decodes, a tag a mark: its escapes read (packages/gbtag, decodeMasked), every strict tag the mark. */
function decodedWithMarks(masked: string, mark: string): string {
    let out = '';
    for (let i = 0; i < masked.length;) {
        const escape = escapeAt(masked, i);
        if (escape !== null) {
            out += escape.clear;
            i += escape.length;
            continue;
        }
        const tag = masked[i] === '[' ? tagAt(masked, i) : null;
        if (tag !== null) {
            out += mark;
            i = tag.end;
            continue;
        }
        out += masked[i];
        i += 1;
    }
    return out;
}

const NAME_TYPE_SET: ReadonlySet<string> = new Set(NAME_TYPES);

function sourceOf(source: DerivedSource, knownTypes: ReadonlyMap<string, NameType>, work: DerivedWork, guard: VetoGuard, request = false): Source {
    const shown = new Set<string>();
    const shownTypes = new Map<string, Tier12Type>();
    for (const text of source.texts) {
        // Two passes over the text, its tags and its clear words.
        work.steps += 2 * text.length;
        for (let i = text.indexOf('['); i >= 0; i = text.indexOf('[', i + 1)) {
            const tag = tagAt(text, i);
            if (tag === null) continue;
            shown.add(text.slice(i, tag.end));
            if (tag.kind === 'tier12' && !shownTypes.has(tag.id)) shownTypes.set(tag.id, tag.type);
        }
    }
    // A tag is a mark of no word, so that the words on its two sides are never one (U+0000, which no text of the masker's holds).
    const clear = ` ${source.texts.map((t) => decodedWithMarks(t, ' \u0000 ')).join(' \u0000 ').replace(/\s+/gu, ' ')} `;
    const formsById = new Map<string, string[]>();
    // An identity's surface once: its id, 16 hex, then the surface, which no other pair of them writes.
    const formSeen = new Set<string>();
    for (const f of source.forms) {
        work.steps += 1;
        if (formSeen.has(`${f.id}${f.form}`)) continue;
        formSeen.add(`${f.id}${f.form}`);
        const list = formsById.get(f.id) ?? [];
        list.push(f.form);
        formsById.set(f.id, list);
    }
    const names = new Map<string, Name>();
    const firstWords = new Map<string, FormNode>();
    const pieces = new Map<string, Set<string>>();
    // Every pattern of rule 1, in the order of the forms, and those an identifier's parting of a form adds.
    const entries: Array<{ readonly pattern: Pattern; readonly tag: string; readonly person: boolean }> = [];
    const identifierOnly: Array<{ readonly pattern: Pattern; readonly tag: string; readonly person: boolean }> = [];
    for (const [id, forms] of formsById) {
        // A name the source shows, by the type it shows it under; one of its writes it does not show, by the type the registry saved.
        const type = shownTypes.get(id) ?? knownTypes.get(id);
        if (type === undefined) continue;
        const tag = tier12Tag(type, id);
        names.set(tag, { tag, id, type, forms });
        const person = type === 'PERSON';
        const seen = new Set<string>();
        const seenParted = new Set<string>();
        const partedOf: Pattern[] = [];
        for (const form of forms) {
            work.steps += form.length;
            // A form whose own identity a veto keeps apart from the name's -- a partial name a write's coreference joined before the veto --
            // is no form of the name's: rule 1 never gives it the name's tag (tags/vetoes.ts).
            if (!guard.none && vetoedForm(guard, form, type, id)) continue;
            const pattern = patternOf(form);
            if (pattern === null) continue;
            const own: Pattern[] = [pattern];
            if (person) {
                const [first, last] = bareName(pattern.words);
                if (last - first >= 2 && (first > 0 || last < pattern.words.length)) own.push({ words: pattern.words.slice(first, last), joins: pattern.joins.slice(first, last - 1) });
                // The pieces: each word of two letters or more of the bare name, never a particle; none in a model's text (RequestMasking), where
                // a word two names share is no evidence that they are one identity.
                for (const word of request ? [] : pattern.words.slice(first, last)) {
                    if (letterCount(word) < 2 || PARTICLE_WORDS.has(word) || TITLE_WORDS.has(word) || SUFFIX_WORDS.has(word)) continue;
                    const owners = pieces.get(word) ?? new Set<string>();
                    owners.add(tag);
                    pieces.set(word, owners);
                }
            }
            for (const p of own) {
                // A person's form at any length; another name's from two letters or digits. In a model's text (RequestMasking) a name's one
                // word is no form: a word two names share tells no identity inside a name of the model's; written alone, or in an address beside
                // a street or a postcode, the NER's reading of it whole is the user's (usersTag, holdsWhole).
                if (letterCount(p.words.join('')) < (person ? 1 : 2) || request && NAME_TYPE_SET.has(type) && p.words.length === 1) continue;
                const key = `${p.words.join(' ')}|${p.joins.join('|')}`;
                if (seen.has(key)) continue;
                seen.add(key);
                insertForm(firstWords, p, tag, person, work);
                entries.push({ pattern: p, tag, person });
            }
            // The form as an identifier writes it (identifierPatternsOf): patterns of its own for identifiers alone.
            for (const parted of identifierPatternsOf(form)) {
                partedOf.push(parted);
                if (person) {
                    const [first, last] = bareName(parted.words);
                    if (last - first >= 2 && (first > 0 || last < parted.words.length)) partedOf.push({ words: parted.words.slice(first, last), joins: parted.joins.slice(first, last - 1) });
                }
            }
        }
        // After every form of the name: a parted pattern another of its forms has in prose is that form's, and never shadows it there ("Mr. A."
        // parted is "Mr A", which "Mr A." is in prose: counted as seen before it, the prose's own pattern would be skipped).
        for (const p of partedOf) {
            work.steps += 1;
            if (letterCount(p.words.join('')) < (person ? 1 : 2) || request && NAME_TYPE_SET.has(type) && p.words.length === 1) continue;
            const key = `${p.words.join(' ')}|${p.joins.join('|')}`;
            if (seen.has(key) || seenParted.has(key)) continue;
            seenParted.add(key);
            identifierOnly.push({ pattern: p, tag, person });
        }
    }
    // The names' words alone: a value's form holds its top-level domain ("com" of a tagged "info@quintara.com"), which is no one's.
    const formWords = new Set<string>();
    for (const e of [...entries, ...identifierOnly]) {
        work.steps += 1;
        if (!NAME_TAG.test(e.tag)) continue;
        work.steps += e.pattern.words.length;
        for (const word of e.pattern.words) formWords.add(word);
    }
    let identifierWords: Map<string, FormNode> | undefined;
    const identifierTrie = (): ReadonlyMap<string, FormNode> => {
        if (identifierWords === undefined) {
            identifierWords = new Map<string, FormNode>();
            for (const e of [...entries, ...identifierOnly]) insertForm(identifierWords, e.pattern, e.tag, e.person, work);
        }
        return identifierWords;
    };
    return { shown, clear, names, formsById, firstWords, identifierWords: identifierTrie, pieces, formWords };
}

/** The apostrophes a name is written with (pipeline/fold.ts): an identifier's words part where a form's word holds one. */
const NAME_APOSTROPHE_SIGNS = /['\u2019\u2018\u02BC`]/gu;

/**
 * A form as an identifier writes it: its words parted as an identifier's are (wordsOfIdentifier) and at its apostrophes ("O'Varra" "o varra",
 * as "oVarra" and "o_varra" read), joined by nothing, as an identifier holds no mark between two words ("Quint & Harlow" "quint harlow"),
 * and an ampersand also the word ("quint and harlow"): parted at the boundaries alone, neither "O'Varra" nor "Quint & Harlow" is found in one.
 */
function identifierPatternsOf(form: string): Pattern[] {
    const p = patternOf(wordsOfIdentifier(form.normalize('NFKC')).replace(NAME_APOSTROPHE_SIGNS, ' '));
    if (p === null) return [];
    const out: Pattern[] = [{ words: p.words, joins: p.joins.map(() => '') }];
    if (p.joins.includes('&')) {
        const words: string[] = [p.words[0] as string];
        p.joins.forEach((join, k) => {
            if (join === '&') words.push('and');
            words.push(p.words[k + 1] as string);
        });
        out.push({ words, joins: words.slice(1).map(() => '') });
    }
    return out;
}

/** A form's pattern put in a tree of forms: from its first word, each next word by what joins it, the name at the node where it ends. */
function insertForm(trie: Map<string, FormNode>, p: Pattern, tag: string, person: boolean, work: DerivedWork): void {
    let node = trie.get(p.words[0] as string);
    if (node === undefined) trie.set(p.words[0] as string, node = formNode());
    for (let k = 1; k < p.words.length; k++) {
        work.steps += 1;
        const edge = `${p.joins[k - 1] as string}\u0000${p.words[k] as string}`;
        let child: FormNode | undefined = node.next.get(edge);
        if (child === undefined) node.next.set(edge, child = formNode());
        node = child;
    }
    node.ends.push({ tag, person });
}

/** The tokens rule 2 compares: a run of letters, digits and marks a word, any other code point alone -- a space, a mark, the tag's mark. */
const TOKENS = /[\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}]/gu;

/**
 * Which of these wanted texts a text shows between word borders (rule 2), all at once: each the same characters, the spaces one already. A
 * combining mark is part of its word (a decomposed "Renée" does not show "Rene"), and so is a letter beyond the BMP; a wanted text holding
 * U+0000, the mark a tag of the source stands as, shows nothing.
 */
function shownAll(text: string, wanted: readonly string[], work: DerivedWork): boolean[] {
    // Read as words and marks, a text shows a wanted text exactly where the wanted tokens stand in its own in a row, a word whole, so that
    // its borders are words' borders: each wanted text a path of an automaton (Aho-Corasick), the text read token by token once, each node's
    // wanted texts reported once. Asked of each reading in turn, rule 2 would read the source again for each: a derived text's readings times
    // the source's length.
    const shown = new Array<boolean>(wanted.length).fill(false);
    const ids = new Map<string, number>();
    const next: Array<Map<number, number>> = [new Map()];
    const ends: number[][] = [[]];
    wanted.forEach((w, q) => {
        if (w === '' || w.includes('\u0000')) return;
        let node = 0;
        for (const m of w.matchAll(TOKENS)) {
            work.steps += 1;
            let id = ids.get(m[0]);
            if (id === undefined) ids.set(m[0], id = ids.size);
            let child = (next[node] as Map<number, number>).get(id);
            if (child === undefined) {
                child = next.length;
                next.push(new Map());
                ends.push([]);
                (next[node] as Map<number, number>).set(id, child);
            }
            node = child;
        }
        (ends[node] as number[]).push(q);
    });
    if (next.length === 1) return shown;
    // Each node's failure, the longest of its paths' ends that is a path from the root, and the nearest of those that ends a wanted text.
    const fail = new Int32Array(next.length);
    const out = new Int32Array(next.length).fill(-1);
    const queue: number[] = [...(next[0] as Map<number, number>).values()];
    for (let h = 0; h < queue.length; h++) {
        const u = queue[h] as number;
        const f = fail[u] as number;
        out[u] = (ends[f] as number[]).length > 0 ? f : out[f] as number;
        for (const [id, v] of next[u] as Map<number, number>) {
            work.steps += 1;
            let g = f;
            while (g !== 0 && !(next[g] as Map<number, number>).has(id)) {
                work.steps += 1;
                g = fail[g] as number;
            }
            fail[v] = (next[g] as Map<number, number>).get(id) ?? 0;
            queue.push(v);
        }
    }
    const reported = new Uint8Array(next.length);
    let state = 0;
    for (const m of text.matchAll(TOKENS)) {
        work.steps += 1;
        const id = ids.get(m[0]);
        if (id === undefined) {
            state = 0;
            continue;
        }
        while (state !== 0 && !(next[state] as Map<number, number>).has(id)) {
            work.steps += 1;
            state = fail[state] as number;
        }
        state = (next[state] as Map<number, number>).get(id) ?? 0;
        for (let u = (ends[state] as number[]).length > 0 ? state : out[state] as number; u > 0 && reported[u] === 0; u = out[u] as number) {
            work.steps += 1;
            reported[u] = 1;
            for (const q of ends[u] as number[]) shown[q] = true;
        }
    }
    return shown;
}

const collapsed = (s: string): string => s.replace(/\s+/gu, ' ').trim();

// ---------------------------------------------------------------- one text of the derived write, as the model reads it

/** A stretch of the read text the masking keeps, and what is written in its place; a part a hyphen joins to a person's name, decided by the rules. */
type Kept = { start: number; end: number; readonly output: string; readonly kind: 'kept' | 'invented' | 'redacted' | 'matched' | 'part' | 'handle'; readonly tag?: string; readonly person?: boolean;
    /** What an invented stretch was as written: a strict tag or a handle, whose grammar holds no text; any other form, copied wrong, by its kind alone. */
    readonly fault?: { readonly kind: 'tag' | 'handle'; readonly text: string } | { readonly kind: 'form' };
    /** A stretch rule 1 matched by a form a value's identity has too. */
    readonly valueForm?: boolean;
    /** A stretch rule 1 matched by a form two identities of the source share: a tag of its own, minted (sharedPlanned). */
    readonly shared?: true;
    /** The tags the source gives the identities that share it. */
    readonly sharers?: ReadonlyArray<{ readonly tag: string }> };

type Segment = {
    /** The text the model reads of this derived text. */
    readonly read: string;
    /** Where it starts in the one text all are read in. */
    from: number;
    readonly kept: Kept[];
    /** An identifier's segment: its index in its list. */
    readonly identifier: boolean;
    /** Where `read` departs from the text as it was sent: after each escape and each tag, an offset of `read` and the same one in the text (sentAt). */
    readonly shifts: ReadonlyArray<readonly [read: number, sent: number]>;
};

/** Where an offset of what the model reads of a text stands in the text as it was sent. */
function sentAt({ shifts }: Segment, at: number): number {
    const last = shifts.findLast(([read]) => read <= at);
    return last === undefined ? at : last[1] + at - last[0];
}

const READING_OF_REDACTED = REDACTED;

/** What the model reads for a tag: a name's first form, or its type's placeholder; a Tier 3 value's placeholder (rule 0); a card itself. */
function readingOf(tag: ParsedTag, text: string, source: Source): string {
    switch (tag.kind) {
        case 'tier12': return source.formsById.get(tag.id)?.[0] ?? PLACEHOLDERS[tag.type];
        case 'tier3': return PLACEHOLDERS[tag.type];
        case 'pending': return PLACEHOLDERS.PERSON;
        case 'card': return text;
    }
}

/** Whether a tag of a derived text keeps itself: the source shows it, or it is a name's whose identity the registry knows under that type. */
function keeps(tag: ParsedTag, text: string, source: Source, knownTypes: ReadonlyMap<string, NameType>): boolean {
    if (source.shown.has(text)) return true;
    return tag.kind === 'tier12' && NAME_TYPE_SET.has(tag.type) && knownTypes.get(tag.id) === tag.type;
}

/** A bracket a tag or a tag form may open with (packages/gbtag, BRACKET_ESCAPE_PAIRS): where an identifier may hold one. */
const TAG_BRACKET = /[[\uff3b\u3014\ufe47\ufe5d\ufe39]/u;

/** A computation's handle (packages/masker-wire, RESULT_TAG) where it begins, read in its own length. */
const HANDLE_AT = new RegExp(RESULT_TAG.source.replace(/^\^/u, '').replace(/\$$/u, ''), 'y');

/** A computation's handle that begins at `at`, as written, and its results namespace; null where none does. */
function handleAt(masked: string, at: number): { readonly text: string; readonly namespace: string } | null {
    HANDLE_AT.lastIndex = at;
    const m = HANDLE_AT.exec(masked);
    return m === null ? null : { text: m[0], namespace: m[1] as string };
}

/**
 * A derived text decoded as the model reads it, each of its tags, each REDACTED, each handle and each tag form that is no strict tag a
 * stretch kept: a handle of the request's results (`results`) as written, any other as an invented tag is.
 */
function segmentOf(masked: string, source: Source, knownTypes: ReadonlyMap<string, NameType>, identifier: boolean, work: DerivedWork, results: string | null): Segment {
    work.steps += masked.length;
    let read = '';
    const kept: Kept[] = [];
    const shifts: Array<readonly [number, number]> = [];
    for (let i = 0; i < masked.length;) {
        const escape = escapeAt(masked, i);
        if (escape !== null) {
            read += escape.clear;
            i += escape.length;
            shifts.push([read.length, i]);
            continue;
        }
        if (masked[i] === '[') {
            const tag = tagAt(masked, i);
            if (tag !== null) {
                const text = masked.slice(i, tag.end);
                const reading = readingOf(tag, text, source);
                const keep = keeps(tag, text, source, knownTypes);
                kept.push({ start: read.length, end: read.length + reading.length, output: keep ? text : REDACTED, kind: keep ? 'kept' : 'invented',
                    ...(keep && tag.kind === 'tier12' ? { tag: text, person: tag.type === 'PERSON' } : {}), ...(keep ? {} : { fault: { kind: 'tag', text } as const }) });
                read += reading;
                i = tag.end;
                shifts.push([read.length, i]);
                continue;
            }
            if (masked.startsWith(REDACTED, i)) {
                kept.push({ start: read.length, end: read.length + READING_OF_REDACTED.length, output: REDACTED, kind: 'redacted' });
                read += READING_OF_REDACTED;
                i += REDACTED.length;
                shifts.push([read.length, i]);
                continue;
            }
            // A computation's handle, read as REDACTED is: the request's results' kept as written, which a value's tag is not.
            const handle = handleAt(masked, i);
            if (handle !== null) {
                const keep = results !== null && handle.namespace === results;
                kept.push({ start: read.length, end: read.length + READING_OF_REDACTED.length, output: keep ? handle.text : REDACTED, kind: keep ? 'handle' : 'invented',
                    ...(keep ? {} : { fault: { kind: 'handle', text: handle.text } as const }) });
                read += READING_OF_REDACTED;
                i += handle.text.length;
                shifts.push([read.length, i]);
                continue;
            }
        }
        // A tag form that is no strict tag -- a tag a model copied wrong, a bracket of another form --, its closing bracket with it: an invented
        // tag, written REDACTED as far as the form goes, and read as REDACTED is. A run broken after twelve hexadecimal digits is a form up to the break
        // (packages/gbtag, tagFormEnd), and what follows the break stays as written: "[PERSON_0123456789ab.cdef]" is "[REDACTED].cdef]".
        const form = tagFormEnd(masked, i);
        if (form > i) {
            kept.push({ start: read.length, end: read.length + READING_OF_REDACTED.length, output: REDACTED, kind: 'invented', fault: { kind: 'form' } });
            read += READING_OF_REDACTED;
            i = form;
            shifts.push([read.length, i]);
            continue;
        }
        read += masked[i];
        i += 1;
    }
    return { read, from: 0, kept, identifier, shifts };
}

/**
 * Rule 1 on a segment: every name of the source found by one of its forms, outside what is kept, the longest first; then a person's
 * hyphenated continuation and prefix, a double-barrelled name, a part of its own beside the tag (joinHyphenated), never into another stretch
 * kept. Each word's forms walked from it in their tree.
 */
function matchNames(segment: Segment, source: Source, work: DerivedWork): number {
    work.steps += segment.read.length;
    const words = wordsOf(segment.read);
    const trie = segment.identifier ? source.identifierWords() : source.firstWords;
    const found: Array<{ readonly start: number; readonly end: number; readonly tag: string; readonly person: boolean; readonly valueForm: boolean; readonly sharers?: FormNode['ends'] }> = [];
    for (let i = 0; i < words.length; i++) {
        work.steps += 1;
        let node = trie.get((words[i] as Word).word);
        for (let k = i; node !== undefined; k++) {
            work.steps += 1;
            // Whether a value's identity has this form too ("Q.R." a person's and an identifier's): a value read whole never takes it in.
            let valueForm = false;
            for (const end of node.ends) {
                work.steps += 1;
                if (!NAME_TAG.test(end.tag)) valueForm = true;
            }
            // A form two identities share is neither's: one stretch, a tag of its own, of the first of their types in the tags' order.
            const ends = node.ends;
            const shared = ends.some((end) => end.tag !== ends[0]?.tag);
            for (const end of shared ? [sharedEnd(ends)] : ends) {
                work.steps += 1;
                found.push({ start: (words[i] as Word).start, end: (words[k] as Word).end, tag: end.tag, person: end.person, valueForm, ...(shared ? { sharers: node.ends } : {}) });
            }
            if (k + 1 >= words.length) break;
            const before = words[k] as Word;
            const w = words[k + 1] as Word;
            node = node.next.get(`${joinOf(segment.read.slice(before.end, w.start), letterCount(before.word) === 1)}\u0000${w.word}`);
        }
    }
    found.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
    // Each found asked of the stretches taken as an occupancy: asked of every stretch kept, N occurrences of one form cost N(N-1)/2.
    const taken = new Occupancy(segment.read.length);
    for (const k of segment.kept) taken.add(k);
    let matched = 0;
    for (const f of found) {
        work.steps += 1;
        if (taken.overlaps(f)) continue;
        taken.add(f);
        segment.kept.push({ start: f.start, end: f.end, output: f.tag, kind: 'matched', tag: f.tag, person: f.person, valueForm: f.valueForm, ...(f.sharers === undefined ? {} : { shared: true as const, sharers: f.sharers }) });
        matched += 1;
    }
    segment.kept.sort((a, b) => a.start - b.start);
    joinHyphenated(segment, work);
    return matched;
}

const NAME_LETTER = /[\p{L}\p{M}]/u;
const NAME_CHARACTER = /^[\p{L}\p{M}]$/u;
/**
 * A letter or a mark of a name's part: a code point whose fold holds one (pipeline/fold.ts, asFolded), as a name's canonical reads it after
 * NFKC -- a circled, a full-width, an outlined or a parenthesized letter is one, and so is "ŀ", a letter and a middle dot; a sign NFKC writes
 * with two letters or more, or with a letter beside another sign, keeps its place.
 */
const isNameLetter = (point: string): boolean => NAME_LETTER.test(asFolded(point));
/**
 * The apostrophes inside a name's part ("O'Neil"), each unit read as the fold reads it (asFolded), as the part's letters and what touches it
 * are: a full-width apostrophe is the straight one, so that a part a hyphen joins to a name, before it or after it, is never cut at one.
 */
const NAME_APOSTROPHES: ReadonlySet<string> = new Set(["'", '’']);
const isNameApostrophe = (unit: string): boolean => NAME_APOSTROPHES.has(asFolded(unit));
const CAPITAL_OR_UNCASED = /^[\p{Lu}\p{Lt}\p{Lo}]/u;
const CAPITAL = /[\p{Lu}\p{Lt}]/u;
const DIGIT_FIRST = /^\p{N}/u;
const MARK_FIRST = /^\p{M}/u;

/**
 * The parts of a name joined by hyphens that end right before `end`, each with the hyphen after it, given from left to right: a part a run of
 * letters and marks, one apostrophe and a run after it at most ("O'Neil"); the first of them none with a letter, a mark, a digit or an
 * apostrophe right before it -- a word's end, never a word ("rd" of "3rd-person") --, which the part after it stands in place of.
 */
function partsBefore(text: string, floor: number, end: number, work: DerivedWork): Array<{ readonly start: number; readonly end: number }> {
    const parts: Array<{ readonly start: number; readonly end: number }> = [];
    const letterBefore = (at: number) => at > floor && isNameLetter(codePointBefore(text, at));
    // Read back once, from `end` to `floor`: a pattern anchored at the text's end would read the run again from each of its starts, the
    // square of a run of parts and hyphens that ends otherwise.
    for (let at = end; at > floor && HYPHENS.has(text[at - 1] as string);) {
        const hyphen = at - 1;
        let start = hyphen;
        while (letterBefore(start)) {
            work.steps += 1;
            start -= codePointBefore(text, start).length;
        }
        if (start === hyphen) break;
        if (start - 1 > floor && isNameApostrophe(text[start - 1] as string) && letterBefore(start - 1)) {
            start -= 1;
            while (letterBefore(start)) {
                work.steps += 1;
                start -= codePointBefore(text, start).length;
            }
        }
        parts.unshift({ start, end: hyphen });
        at = start;
    }
    // The first part has no letter, mark, digit or apostrophe before it in the stretch -- the last character of the code point there as the fold
    // reads it, what touches the part: "⒈" a full stop, "⑴" a bracket, as "1." and "(1)" --; one that has is no part, the next one stands
    // after a hyphen.
    if (parts.length > 0) {
        const first = parts[0] as { readonly start: number };
        const before = first.start > floor ? [...asFolded(codePointBefore(text, first.start))].at(-1) ?? '' : '';
        if (NAME_CHARACTER.test(before) || NAME_APOSTROPHES.has(before) || /^\p{N}$/u.test(before)) parts.shift();
    }
    return parts;
}

/**
 * The parts of a name joined by hyphens that start right at `from`, each after its hyphen, up to `limit`: a part a run of letters and marks,
 * one apostrophe and a run after it at most ("O'Neil"), each code point and the apostrophe read as the fold reads them (isNameLetter,
 * isNameApostrophe); the run ends before a hyphen no part follows.
 */
function partsAfter(text: string, from: number, limit: number): Array<{ readonly start: number; readonly end: number }> {
    const lettersFrom = (at: number): number => {
        let j = at;
        while (j < limit) {
            const point = codePointAt(text, j);
            if (!isNameLetter(point)) break;
            j += point.length;
        }
        return j;
    };
    const parts: Array<{ readonly start: number; readonly end: number }> = [];
    for (let at = from; at < limit && HYPHENS.has(text[at] as string);) {
        const start = at + 1;
        let end = lettersFrom(start);
        if (end === start) break;
        if (end + 1 < limit && isNameApostrophe(text[end] as string)) {
            const further = lettersFrom(end + 1);
            if (further > end + 1) end = further;
        }
        parts.push({ start, end });
        at = end;
    }
    return parts;
}
/** The words a hyphen joins to a name that are no part of it, in any case: the usual prefixes and suffixes ("pro-", "-led", "-based"). */
const HYPHEN_AFFIXES: ReadonlySet<string> = new Set(['pro', 'anti', 'ex', 'non', 'co', 'pre', 'post', 'neo', 'pseudo', 'mid', 'self', 'led', 'based',
    'backed', 'era', 'style', 'like', 'type', 'owned', 'run', 'funded', 'linked', 'related', 'free', 'wide', 'born', 'made', 'centred', 'centered']);

/**
 * A part of a double-barrelled name, joined to a person's by a hyphen: a word that begins with a capital or with a letter of a script that
 * has none ("Quint", "O'Neil", "לוי"), or any word where the name is written in lower case; never one of the usual affixes, in any case. Its
 * first letter and its words as NFKC writes them: a circled capital is a capital, a full-width affix an affix.
 */
function namePart(part: string, lower: boolean): boolean {
    if (HYPHEN_AFFIXES.has(part.normalize('NFKC').toLowerCase())) return false;
    return lower || CAPITAL_OR_UNCASED.test(asFolded(codePointAt(part, 0)));
}

/**
 * The parts of a name a hyphen joins to a person's stretch kept, after it and before it, the nearest first, up to the first that is none,
 * never into the stretch next to it nor into the part the stretch before it took: each run of them a stretch of its own beside the name's
 * (kind 'part'), which the rules decide as a reading's part.
 */
function joinHyphenated(segment: Segment, work: DerivedWork): void {
    const kept = segment.kept;
    // Taken into the name's stretch, a part would come back from no form of the write where the stretch is a tag: the codec gives an identity
    // back as its first form, and a form saved with the part would give every other occurrence of the tag the part too.
    const parts: Kept[] = [];
    let floor = 0;
    for (let k = 0; k < kept.length; k++) {
        const s = kept[k] as Kept;
        work.steps += 1;
        if (s.person !== true) {
            floor = s.end;
            continue;
        }
        work.steps += s.end - s.start;
        const lower = !holdsAsFolded(segment.read.slice(s.start, s.end), CAPITAL);
        const before = partsBefore(segment.read, floor, s.start, work);
        let start = s.start;
        for (let i = before.length - 1; i >= 0; i--) {
            const part = before[i] as { readonly start: number; readonly end: number };
            if (!namePart(segment.read.slice(part.start, part.end), lower)) break;
            start = part.start;
        }
        if (start < s.start) parts.push({ start, end: (before[before.length - 1] as { readonly end: number }).end, output: '', kind: 'part' });
        const limit = k + 1 < kept.length ? (kept[k + 1] as Kept).start : segment.read.length;
        const after = partsAfter(segment.read, s.end, limit);
        let end = s.end;
        if (after.length > 0) {
            work.steps += (after[after.length - 1] as { readonly end: number }).end - s.end;
            let first = -1;
            for (const part of after) {
                // A part a digit follows is a word's start, never a word ("b" of "-b2831910"): the run ends before it.
                if (!namePart(segment.read.slice(part.start, part.end), lower) || DIGIT_FIRST.test(asFolded(codePointAt(segment.read, part.end)))) break;
                if (first < 0) first = part.start;
                end = part.end;
            }
            if (first >= 0) parts.push({ start: first, end, output: '', kind: 'part' });
        }
        floor = end;
    }
    if (parts.length === 0) return;
    kept.push(...parts);
    kept.sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------- the rules on the masker's readings

/** The words a number is written with: an identifier's reading that holds none of them, and no digit, holds no value. */
const NUMBER_WORDS: ReadonlySet<string> = new Set(['zero', 'nil', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty',
    'ninety', 'hundred', 'thousand', 'million', 'billion', 'trillion', 'half', 'quarter', 'dozen']);
/**
 * Whether a text holds a number as the masker reads one: a number in any script (\p{N}: a digit of any script, a fraction, a numeral), or one of
 * NUMBER_WORDS among its words as the masker's normalization reads them (wordsOf). The one reading of "a value with no number" for a derived
 * text's identifiers and for a question's reconciliation (pipeline/question.ts, rule 1).
 */
export const holdsANumber = (s: string): boolean => /\p{N}/u.test(s) || wordsOf(s).some((w) => NUMBER_WORDS.has(w.word));

const TIER3_SET: ReadonlySet<string> = new Set(TIER3_TYPES);

/**
 * The person whose name a writing is a piece of: their tag; null where its words are as much another person's, or no one's together;
 * undefined where it is none. Asked once a distinct set of words, each step counted: the persons who own its word with the fewest owners,
 * each asked of its other words, the asking stopped at the second person who owns them all.
 */
function pieceOwners(source: Source, work: DerivedWork, guard: VetoGuard, keys: TagKeys): (writing: string) => string | null | undefined {
    // The answer is the set's, whatever its words' order and repetition. A copy of every word's owners for each reading would make N persons
    // sharing a given name and N readings of it cost N times N, uncounted; asked once a writing, M writings of two given names N persons each
    // share ("Ann Bob", "Bob Ann", "Ann Ann Bob") would cost M times N.
    const answers = new Map<string, string | null | undefined>();
    const owner = (writing: string): string | null | undefined => {
        if (source.pieces.size === 0) return undefined;
        const words = wordsOf(writing).map((w) => w.word);
        work.steps += words.length;
        const [first, last] = bareName(words);
        const bare = [...new Set(words.slice(first, last))].sort();
        work.steps += bare.length;
        if (bare.length === 0) return undefined;
        const key = bare.join(' ');
        if (answers.has(key)) return answers.get(key);
        let answer: string | null | undefined = undefined;
        const owners: Array<ReadonlySet<string>> = [];
        for (const w of bare) {
            const of = source.pieces.get(w);
            if (of === undefined) break;
            owners.push(of);
        }
        if (owners.length === bare.length) {
            let fewest = owners[0] as ReadonlySet<string>;
            for (const o of owners) if (o.size < fewest.size) fewest = o;
            let found: string | undefined;
            let all = 0;
            for (const person of fewest) {
                work.steps += owners.length;
                if (!owners.every((o) => o.has(person))) continue;
                all += 1;
                found = person;
                if (all > 1) break;
            }
            answer = all === 1 ? found : null;
        }
        answers.set(key, answer);
        return answer;
    };
    // The person a writing's identity a veto keeps apart from is no owner of it, nor the person whose tag a full name does not take
    // (claimsOf): its own name then, as rule 2 or rule 3 decide it.
    const takes = claimsOf(source, work, keys);
    return (writing) => {
        const found = owner(writing);
        if (typeof found !== 'string') return found;
        return (!guard.none && vetoedForm(guard, writing, 'PERSON', idOfTag(found))) || !takes(found, writing) ? undefined : found;
    };
}

/**
 * Whether a writing the pieces' rule gives a person's tag takes it: a name of fewer than two words, its titles and suffixes aside, always;
 * a full name only where one of its words is her surname, the coreference's, of the name her tag stands for (pipeline/coreference.ts,
 * personForm), read on the canonicals. Every full name that takes her tag then holds it, as an initial and her surname the page links do.
 */
function claimsOf(source: Source, work: DerivedWork, keys: TagKeys): (tag: string, writing: string) => boolean {
    // Her surname, read once a tag: on the form whose canonical is the identity her tag stands for; none where no form of hers is.
    const surnames = new Map<string, string | null>();
    const surnameOf = (tag: string): string | null => {
        if (!surnames.has(tag)) {
            const name = source.names.get(tag);
            let surname: string | null = null;
            for (const form of name?.forms ?? []) {
                work.steps += form.length;
                const canonical = canonicalName(form, 'PERSON');
                if (canonical === '' || identify(keys, 'PERSON', canonical).id !== name!.id) continue;
                const read = personForm(canonical);
                surname = read.kind === 'full' || read.kind === 'initial' ? read.surname : read.kind === 'word' ? read.word : null;
                break;
            }
            surnames.set(tag, surname);
        }
        return surnames.get(tag)!;
    };
    const answers = new Map<string, boolean>();
    return (tag, writing) => {
        const key = `${tag}\u0000${writing}`;
        let answer = answers.get(key);
        if (answer === undefined) {
            work.steps += writing.length;
            const words = nameWords(canonicalName(writing, 'PERSON'));
            const surname = words.length < 2 ? null : surnameOf(tag);
            answer = words.length < 2 || (surname !== null && words.includes(surname));
            answers.set(key, answer);
        }
        return answer;
    };
}

/** Whether a veto keeps the identity of a form, read as a name of `type`, apart from the identity `id`: a canonical of nothing is no join. */
function vetoedForm(guard: VetoGuard, form: string, type: Tier12Type, id: string): boolean {
    if (!(NAME_TYPES as readonly string[]).includes(type)) return false;
    const canonical = canonicalName(form, type as NameType);
    return canonical !== '' && guard.nameAndId(canonical, id);
}

/**
 * A part's fate. THE PARTS: a reading that reaches past a stretch kept, or between two, leaves its parts, nothing a derived text writes
 * deleted; each, from the sign its reader reads as its value's start (trimmedPart), is decided whole: a piece of one person's name, her tag;
 * shown by the source, so left; no value of its kind (holdsItsReading), so left; or masked by rule 3, as planned.
 */
type PartDecision = { readonly start: number; readonly end: number; readonly rule: 'piece' | 'sourceClear' | 'noValue' | 'masked'; readonly planned?: Planned; readonly tag?: string;
    /** A reading of a personal category stood over the reading the part is of: its Tier 3 tag is a person's (pipeline/mask.ts, tier3Marks). */
    readonly personal?: true };

/** A reading's fate, decided once: a reading that touches a stretch kept, its parts'. */
type Decision =
    | { readonly rule: 'parts'; readonly parts: readonly PartDecision[] }
    | { readonly rule: 'piece'; readonly tag: string }
    | { readonly rule: 'sourceClear' | 'noValue' }
    | { readonly rule: 'masked' | 'sharedPiece' };

/** A name the registry knows, asked by its canonical once (pipeline/mask.ts asks so): the type it saved, or undefined. */
type KnownName = (canonical: string) => NameType | undefined;

/**
 * A possessive right after a stretch kept, in any of a name's apostrophes (tags/normalize.ts, 6a) or a sign written for one -- an acute accent,
 * a prime, the Armenian and Hebrew apostrophes, the full-width one, a turned comma --: the kept name's, never a part ("Zelra's").
 */
const POSSESSIVE_AFTER = /^['\u2019\u2018\u02BC`\u00B4\u2032\u055A\u05F3\uFF07\u02BB][sS](?![\p{L}\p{N}\p{M}])/u;
/** Past a possessive at `at`, its apostrophe and its "s" read as the fold reads each code point (a full-width "s" is one); else `at`. */
function pastPossessive(read: string, at: number): number {
    const [mark = '', s = '', next = ''] = [...read.slice(at, at + 6)];
    return POSSESSIVE_AFTER.test(`${asFolded(mark)}${asFolded(s)}${asFolded(next)}`) ? at + mark.length + s.length : at;
}

/**
 * Whether a name's part is no name of its own: its words all the lexicon's titles and generational suffixes ("Dr.", "Prof. Dr.", "Jr."), which
 * name no one. Masked as a name, each would be one identity for every write that writes it ("dr", "jr").
 */
function noNameOfItsOwn(text: string): boolean {
    // Nothing else: a particle, an initial, a legal form alone may be a name -- "Ben", "Das", "J. K.", "H&M", "SAS" (left as written, each
    // would stand in clear where the source never shows it) --, and is decided as any other name's part, as the ingest keeps any piece of a
    // name's reading past the gates (pipeline/spans.ts, keepsPiece).
    const words = wordsOf(text).map((w) => w.word);
    return words.length > 0 && words.every((w) => TITLE_WORDS.has(w) || SUFFIX_WORDS.has(w));
}

/**
 * Whether an e-mail's or a domain's last part is its top-level domain, a value of no one: letters alone right after a dot ("com" of
 * "info@[ORGANIZATION_...].com", "[ORGANIZATION_...].com/contact"), never a word of the source's names' forms, which the source covers.
 * Masked as a value of its own, it would be one identity for every address of every write that a tag or a value of the source stands inside.
 */
function topLevelDomain(read: string, stretch: { readonly start: number; readonly end: number }, source: Source): boolean {
    // Its dot and its letters as the fold reads each code point: a full-width dot is a dot, a circled letter a letter.
    if (asFolded(codePointBefore(read, stretch.start)) !== '.') return false;
    const text = read.slice(stretch.start, stretch.end);
    if (![...text].every(isNameLetter)) return false;
    const words = wordsOf(text);
    return words.length === 1 && !source.formWords.has((words[0] as Word).word);
}

/**
 * The stretch of a part a reading leaves between two places: from its first letter or digit -- a value's, from its sign (modelValues.ts,
 * openingAt) -- to its last and the marks after it; none without one. Each code point read as the fold reads it (pipeline/fold.ts, asFolded).
 */
function trimmedPart(read: string, from: number, to: number, category: Category): { readonly start: number; readonly end: number } | null {
    let start = -1;
    let end = -1;
    for (let i = from; i < to;) {
        const point = codePointAt(read, i);
        if (end === i && MARK_FIRST.test(point)) end = i + point.length;
        else if (LETTER_OR_DIGIT.test(asFolded(point))) {
            if (start < 0) start = i;
            end = i + point.length;
        }
        i += point.length;
    }
    return start < 0 ? null : { start: openingAt(category, read, from, start, end), end };
}

/**
 * Whether a part is still a value of its reading by its form, as a piece that lost (pipeline/spans.ts, keepsPiece): never a mark alone (isMark);
 * an identifier's Tier 3 part, a number; an address's, any; a name's, past the gates (pipeline/gates.ts), never titles or suffixes alone; a
 * number's, a digit; any other's, a character of its kind (pipeline/modelValues.ts, holdsItsKind: a phone's digit, a card's four).
 */
function holdsItsReading(read: string, stretch: { readonly start: number; readonly end: number }, type: EntityType, category: Category, identifier: boolean,
    amountsAlone = false): boolean {
    const text = read.slice(stretch.start, stretch.end);
    if (isMark(read, stretch.start, stretch.end)) return false;
    if (identifier && TIER3_SET.has(type)) return holdsANumber(text) || (amountsAlone && category === 'amount');
    if (category === 'address') return true;
    if (NAME_TYPE_SET.has(type)) return failedGate(read, stretch) === undefined && !noNameOfItsOwn(text);
    if (NUMBERS.has(category) && !/\p{N}/u.test(text)) return false;
    return holdsItsKind(category, read, stretch);
}

/**
 * A part as rule 3 masks it (THE PARTS), under the canonical the masker gives that value anywhere: a Tier 3 value its text, at any length; a
 * name the registry's, with the type it saved, else its type's; a value its category's key; a card its last four digits. Null for no value
 * of its reading (holdsItsReading) or an empty canonical, a piece the masker keeps; a name or a value past 1,024 bytes redacted.
 */
function partPlanned(read: string, stretch: { readonly start: number; readonly end: number }, type: EntityType, category: Category, identifier: boolean, knownName: KnownName,
    amountsAlone = false): { readonly planned: Planned; readonly savedType?: NameType } | null {
    if (!holdsItsReading(read, stretch, type, category, identifier, amountsAlone)) return null;
    const value = read.slice(stretch.start, stretch.end);
    const span = { start: 0, end: 0, type, source: 'ner', score: 0, category } as unknown as Candidate;
    const large = (text: string) => new TextEncoder().encode(text).length > CANONICAL_BYTES;
    if (TIER3_SET.has(type)) return { planned: { span, value } };
    if (type === 'CARD') return lastFourOf(value).length === 4 ? { planned: { span, value } } : null;
    if (NAME_TYPE_SET.has(type)) {
        const known = knownNameOf(value, type as NameType, knownName);
        const savedType = known?.type ?? type as NameType;
        const canonical = known?.canonical ?? canonicalName(value, savedType);
        if (canonical === '') return null;
        return { planned: { span, value, ...(large(value) || large(canonical) ? { redact: true } : { canonical }) }, savedType };
    }
    const canonical = modelValueCanonical(category, value);
    if (canonical === '') return null;
    return { planned: { span, value, ...(large(value) || large(canonical) ? { redact: true } : { canonical }) } };
}

/**
 * A reading of the derived texts, its plan's span; `personal` where a reading of a personal category stands over it (mask.ts, personalOver);
 * `names`, a Tier 3 value's in a request's masking, where the names the NER read whole inside it stand, from its start, and their types.
 */
type Reading = { readonly start: number; readonly end: number; readonly planned: Planned; readonly segment: number; readonly personal: boolean;
    readonly names: ReadonlyArray<Stretch & { readonly type: NameType }> };

type Decided = { readonly reading: Reading; readonly decision: Decision };

/**
 * The stretches kept of a segment that a stretch of it overlaps, in their order: the stretches kept are in order and never overlap, so the
 * first is found by halves and the rest follow it. Filtered from every stretch kept, a reading would cost its segment's stretches, the square
 * of a text of tags and readings.
 */
function touchingOf(kept: readonly Kept[], local: { readonly start: number; readonly end: number }, work: DerivedWork): Kept[] {
    let lo = 0;
    let hi = kept.length;
    while (lo < hi) {
        work.steps += 1;
        const mid = (lo + hi) >> 1;
        if ((kept[mid] as Kept).end <= local.start) lo = mid + 1;
        else hi = mid;
    }
    const touching: Kept[] = [];
    for (let k = lo; k < kept.length && (kept[k] as Kept).start < local.end; k++) {
        work.steps += 1;
        touching.push(kept[k] as Kept);
    }
    return touching;
}

/** What the rules decided: each reading's fate, each part a hyphen joins to a name, and the type each part's name is saved under. */
type Decisions = {
    readonly decided: Decided[];
    readonly joined: ReadonlyMap<Kept, PartDecision>;
    readonly partTypes: ReadonlyMap<string, NameType>;
};

/**
 * Each reading decided, the rules in order, rule 2 asked of the source at once (shownAll). A reading touching a stretch kept leaves its parts
 * (THE PARTS), each decided alone: shown, left; else masked as a value of its type, or left with no character of its kind; a part a hyphen
 * joins to a name, a person's name of its own. Else a piece of a person's name, rule 2, an identifier's Tier 3 reading with no number, rule 3.
 */
function decideAll(readings: readonly Reading[], segments: readonly Segment[], source: Source, knownName: KnownName, work: DerivedWork, guard: VetoGuard,
    keys: TagKeys, amountsAlone = false): Decisions {
    // What the source must show, in prose and in an identifier's lower case.
    const wanted: string[] = [];
    const wantedLower: string[] = [];
    type Question = { readonly lower: boolean; readonly at: number };
    const ask = (identifier: boolean, text: string): Question => {
        const list = identifier ? wantedLower : wanted;
        list.push(identifier ? text.toLowerCase() : text);
        return { lower: identifier, at: list.length - 1 };
    };
    const pieceOwner = pieceOwners(source, work, guard, keys);
    type PendingPart = { readonly start: number; readonly end: number; readonly q: Question; readonly value: ReturnType<typeof partPlanned>; readonly piece: string | null | undefined; readonly personal: boolean };
    const partsTypes = new Map<string, NameType>();
    const pendingPart = (segment: Segment, from: number, to: number, type: EntityType, category: Category, last = false, personal = false): PendingPart | null => {
        const stretch = trimmedPart(segment.read, from, to, category);
        work.steps += to - from;
        if (stretch === null) return null;
        const text = segment.read.slice(stretch.start, stretch.end);
        // The pieces' rule asked of a part as of a reading (a card's and a Tier 3 value's parts are no pieces, as such readings are none).
        const piece = type !== 'CARD' && !TIER3_SET.has(type) ? pieceOwner(text) : undefined;
        const value = last && (type === 'EMAIL' || type === 'DOMAIN') && topLevelDomain(segment.read, stretch, source) ? null
            : partPlanned(segment.read, stretch, type, category, segment.identifier, knownName, amountsAlone);
        return { ...stretch, q: ask(segment.identifier, collapsed(text)), value, piece, personal };
    };
    // The stretches a value masked whole takes into it: rule 1's names inside an e-mail, a domain, a phone, an identifier.
    const absorbed = new Set<Kept>();
    type Pending =
        | { readonly kind: 'parts'; readonly parts: readonly PendingPart[] }
        | { readonly kind: 'whole'; readonly q: Question; readonly parts: readonly PendingPart[]; readonly touching: readonly Kept[] }
        | { readonly kind: 'decided'; readonly decision: Decision }
        | { readonly kind: 'rule2'; readonly q: Question; readonly noValue: boolean };
    const pending: Pending[] = readings.map((r) => {
        work.steps += 1;
        const segment = segments[r.segment] as Segment;
        const local = { start: r.start - segment.from, end: r.end - segment.from };
        const touching = touchingOf(segment.kept, local, work);
        if (touching.length > 0) {
            const type = r.planned.span.type;
            const category = categoryOf(r.planned.span);
            // Before the first stretch it touches, between two, after the last: each a part, its separators staying as written.
            const parts: PendingPart[] = [];
            let at = local.start;
            for (const k of touching) {
                if (at < k.start) {
                    const part = pendingPart(segment, at, k.start, type, category, false, r.personal);
                    if (part !== null) parts.push(part);
                }
                if (k.end > at) at = pastPossessive(segment.read, k.end);
            }
            if (at < local.end) {
                const part = pendingPart(segment, at, local.end, type, category, true, r.personal);
                if (part !== null) parts.push(part);
            }
            // A value read as one token -- an e-mail, a domain, a phone, an identifier -- holding only names rule 1 found inside it: masked
            // whole by rule 3, the names inside it under the value's tag, as the ingest masks it. Parted, its mailbox and its top-level
            // domain would be values of their own, "com" one identity for every address of every write. Never a value's own form rule 1
            // found, nor a name that is the whole token, nor a form a value's identity has too: that stretch keeps the source's tag, as
            // rule 1 gives it.
            const whole = segment.read.slice(local.start, local.end);
            if (WHOLE_VALUES.has(type) && !/\s/u.test(whole) && touching.every((k) => (k.kind === 'part' || k.kind === 'matched' && NAME_TAG.test(k.output) && k.valueForm !== true)
                && k.start >= local.start && k.end <= local.end && k.end - k.start < local.end - local.start)) {
                work.steps += whole.length;
                return { kind: 'whole', q: ask(segment.identifier, collapsed(whole)), parts, touching };
            }
            return { kind: 'parts', parts };
        }
        const text = segment.read.slice(local.start, local.end);
        work.steps += text.length;
        if (r.planned.span.type !== 'CARD' && !TIER3_SET.has(r.planned.span.type)) {
            const owner = pieceOwner(text);
            if (owner === null) return { kind: 'decided', decision: { rule: 'sharedPiece' } };
            if (owner !== undefined) return { kind: 'decided', decision: { rule: 'piece', tag: owner } };
        }
        return { kind: 'rule2', q: ask(segment.identifier, collapsed(text)), noValue: segment.identifier && TIER3_SET.has(r.planned.span.type) && !holdsANumber(text)
            && !(amountsAlone && r.planned.span.category === 'amount') };
    });
    // The parts a hyphen joins to a name: a person's name each.
    const joinedPending = new Map<Kept, PendingPart>();
    for (const segment of segments) {
        for (const k of segment.kept) {
            work.steps += 1;
            if (k.kind !== 'part') continue;
            const part = pendingPart(segment, k.start, k.end, 'PERSON', 'person');
            if (part !== null) joinedPending.set(k, part);
        }
    }
    const shown = shownAll(source.clear, wanted, work);
    const shownLower = wantedLower.length === 0 ? [] : shownAll(source.clear.toLowerCase(), wantedLower, work);
    const isShown = (q: Question) => (q.lower ? shownLower : shown)[q.at] === true;
    const partOf = (p: PendingPart): PartDecision => {
        // The pieces' rule before rule 2, as for a reading: a piece of one person's name takes her tag, one two persons share is masked under
        // a tag of its own, wherever the source shows the word (decided by rule 2 and rule 3 alone, the same word inside a reading would
        // stand in clear or take a new identity, where alone it takes her tag).
        if (typeof p.piece === 'string') return { start: p.start, end: p.end, rule: 'piece', tag: p.piece };
        if (p.piece !== null && isShown(p.q)) return { start: p.start, end: p.end, rule: 'sourceClear' };
        if (p.value === null) return { start: p.start, end: p.end, rule: 'noValue' };
        const { planned, savedType } = p.value;
        if (savedType !== undefined && planned.canonical !== undefined && !partsTypes.has(planned.canonical)) partsTypes.set(planned.canonical, savedType);
        return { start: p.start, end: p.end, rule: 'masked', planned, ...(p.personal ? { personal: true as const } : {}) };
    };
    const decided = readings.map((reading, i): Decided => {
        const p = pending[i] as Pending;
        if (p.kind === 'decided') return { reading, decision: p.decision };
        if (p.kind === 'parts') return { reading, decision: { rule: 'parts', parts: p.parts.map(partOf) } };
        if (p.kind === 'whole') {
            // Never by rule 2: where the source shows the token, the names inside it keep their tags and its parts are decided each on its
            // own (taken in and left in clear, a name the source tagged would stand in clear, and a surface a person's and an identifier's
            // would take a new identity).
            if (isShown(p.q)) return { reading, decision: { rule: 'parts', parts: p.parts.map(partOf) } };
            for (const k of p.touching) absorbed.add(k);
            return { reading, decision: { rule: 'masked' } };
        }
        if (isShown(p.q)) return { reading, decision: { rule: 'sourceClear' } };
        return { reading, decision: { rule: p.noValue ? 'noValue' : 'masked' } };
    });
    const joined = new Map<Kept, PartDecision>();
    for (const [k, p] of joinedPending) if (!absorbed.has(k)) joined.set(k, partOf(p));
    // A value read whole wrote its names into it: they are no stretches kept of their segments now.
    if (absorbed.size > 0) {
        for (const segment of segments) {
            work.steps += segment.kept.length;
            const kept = segment.kept.filter((k) => !absorbed.has(k));
            segment.kept.splice(0, segment.kept.length, ...kept);
        }
    }
    return { decided, joined, partTypes: partsTypes };
}

/** Whether `words` hold `run`, its words one after the other. */
function holdsRun(words: readonly string[], run: readonly string[]): boolean {
    for (let i = 0; i + run.length <= words.length; i += 1) if (run.every((word, k) => words[i + k] === word)) return true;
    return false;
}

/**
 * What a model's value is read against: every form of two words or more the sources' writes hold, whose words a value holding them in a run
 * holds the user's data by; and each form the sources' writes hold, whole, by its identity, which a value written as that form is.
 */
type HeldNames = { readonly forms: ReadonlyArray<readonly string[]>; readonly whole: ReadonlyMap<string, string>; readonly types: ReadonlyMap<string, Tier12Type> };

function heldNames(src: Source, work: DerivedWork, guard: VetoGuard): HeldNames {
    const forms: string[][] = [];
    const whole = new Map<string, string>();
    const types = new Map<string, Tier12Type>([...src.names.values()].map((n) => [n.id, n.type]));
    for (const [id, list] of src.formsById) {
        const type = types.get(id);
        for (const form of list) {
            work.steps += form.length;
            if (type !== undefined && !guard.none && vetoedForm(guard, form, type, id)) continue;
            const words = wordsOf(form).map((w) => w.word);
            // One word two names may share -- a given name, a surname, a place's word -- tells no identity inside another value.
            if (words.length > 1) forms.push(words);
            const key = words.join(' ');
            if (key !== '' && !whole.has(key)) whole.set(key, id);
        }
    }
    return { forms, whole, types };
}

/** A name's tag: a person's, an organization's, a place's. */
const NAME_TAG = /^\[(?:PERSON|ORGANIZATION|LOCATION)_/u;

/**
 * A form two identities of the source share, as an identity of its own: its type's canonical after a space and a bar, which no name's or
 * value's canonical begins with -- a name's holds no bar, a value's begins with no blank --, so that its tag is never a name's or a value's
 * and meets neither named identity the form is cut from. A source that is itself a derived write gives such a form this same tag again.
 */
const SHARED = ' |';

/** An identity's canonical as its name's words read it: a shared form's after its bar, which is no word of it. */
export const nameCanonical = (canonical: string): string => (canonical.startsWith(SHARED) ? canonical.slice(SHARED.length) : canonical);

function sharedPlanned(form: string, type: Tier12Type): Planned {
    const own = NAME_TYPE_SET.has(type) ? canonicalName(form, type as NameType) : form.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
    const canonical = `${SHARED}${own === '' ? form.toLowerCase() : own}`;
    const span = { start: 0, end: 0, type, source: 'ner', score: 0 } as unknown as Candidate;
    const large = (text: string) => new TextEncoder().encode(text).length > CANONICAL_BYTES;
    return { span, value: form, ...(large(form) || large(canonical) ? { redact: true } : { canonical }) };
}

/**
 * The tag a derived write gives a form two names of a type share (rule 1, sharedPlanned): a rendering knows it again by a form a page the
 * reader reads writes (edge/render.ts); none where its canonical is past a canonical's bytes.
 */
export function sharedTagOf(keys: TagKeys, type: Tier12Type, form: string): string | null {
    const { canonical } = sharedPlanned(form, type);
    if (canonical === undefined) return null;
    const identity = identify(keys, type, canonical);
    return tier12Tag(identity.type, identity.id);
}

/** The values the masker reads as one token, which a name rule 1 finds inside is part of: an e-mail, a domain, a phone, an identifier. */
const WHOLE_VALUES: ReadonlySet<string> = new Set(['EMAIL', 'DOMAIN', 'PHONE', 'IDENTIFIER']);

// ---------------------------------------------------------------- one masking of segments

/** The segment a place of the text read holds: the last that starts at or before it, by halves (segments stand in their order). */
function segmentAt(segments: readonly Segment[], at: number, work: DerivedWork): number {
    let lo = 0;
    let hi = segments.length - 1;
    while (lo < hi) {
        work.steps += 1;
        const mid = (lo + hi + 1) >> 1;
        if ((segments[mid] as Segment).from <= at) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}

/** Where a stretch of a text stands, its end exclusive. */
type Stretch = { readonly start: number; readonly end: number };

/**
 * The names the NER read whole inside each span, by its index: its readings of a person, an organization or a place inside the span that no
 * longer name reading holds -- a word of a longer name is that name's, as the precedence reads it (pipeline/readings.ts). The names sorted
 * once by start, a span asks one bound and reads its own: asked of every name, N addresses would cost N times N.
 */
function namesInside(spans: readonly Stretch[], readings: ReadonlyArray<Stretch & { readonly category: Category }>, work: DerivedWork):
    (index: number) => Array<Stretch & { readonly category: Category }> {
    const names = readings.filter((r) => isNameReading(r.category)).sort((a, b) => a.start - b.start || b.end - a.end);
    work.steps += readings.length + names.length;
    // Held by a longer name: one that starts before it and ends at its end or past it, or starts with it and ends past it -- the farthest end
    // of the names that start before it, and the first of those that start with it, the longest.
    const held = new Uint8Array(names.length);
    for (let k = 0, first = 0, before = -1; k < names.length; k++) {
        const name = names[k]!;
        if (name.start !== names[first]!.start) {
            before = Math.max(before, names[first]!.end);
            first = k;
        }
        held[k] = before >= name.end || names[first]!.end > name.end ? 1 : 0;
    }
    return (index) => {
        const span = spans[index]!;
        let lo = 0;
        let hi = names.length;
        while (lo < hi) {
            work.steps += 1;
            const mid = (lo + hi) >> 1;
            if (names[mid]!.start < span.start) lo = mid + 1;
            else hi = mid;
        }
        const inside: Array<Stretch & { readonly category: Category }> = [];
        for (let k = lo; k < names.length && names[k]!.start < span.end; k++) {
            work.steps += 1;
            if (names[k]!.end <= span.end && held[k] === 0) inside.push(names[k]!);
        }
        return inside;
    };
}

/**
 * The plan of a text of segments, the context's reading first where there is one: each reading in it placed in its segment; a reading across
 * two segments, or from the context into the first, placed in neither; a reading of the context alone, in none. Each reading's segment found
 * by halves: found by trying each segment in turn, N texts of a reading each cost N(N+1)/2. A Tier 3 value's names inside it read `inside`.
 */
async function readSegments(segments: Segment[], deps: MaskDeps, signal: AbortSignal, work: DerivedWork, inside: boolean, context?: string): Promise<{ readonly plan: MaskPlan; readonly readings: Reading[]; readonly crossing: Set<number> }> {
    let text = context === undefined ? '' : `${context}${BETWEEN}`;
    const base = text.length;
    segments.forEach((s, i) => {
        work.steps += 1;
        if (i > 0) text += BETWEEN;
        s.from = text.length;
        text += s.read;
    });
    const plan = await planMask(text, deps, signal);
    work.steps += text.length;
    const clearAt = toClearOffsets(plan.escaped);
    const readings: Reading[] = [];
    const crossing = new Set<number>();
    const spans = plan.planned.map((p) => p.span);
    const personalAt = personalOver(spans, plan.resolved.readings, work);
    const namesAt = inside ? namesInside(spans, plan.resolved.readings, work) : null;
    for (const [j, planned] of plan.planned.entries()) {
        work.steps += 1;
        const start = clearAt[planned.span.start] as number;
        const end = clearAt[planned.span.end] as number;
        if (start < base) {
            for (let k = 0; k < segments.length && (segments[k] as Segment).from < end; k++) {
                work.steps += 1;
                crossing.add(k);
            }
            continue;
        }
        const at = segmentAt(segments, start, work);
        const segment = segments[at] as Segment;
        if (end > segment.from + segment.read.length) {
            crossing.add(at);
            for (let k = at + 1; k < segments.length && (segments[k] as Segment).from < end; k++) {
                work.steps += 1;
                crossing.add(k);
            }
            continue;
        }
        const names = namesAt === null || !TIER3_SET.has(planned.span.type) ? []
            : namesAt(j).map((n) => ({ start: clearAt[n.start]! - start, end: clearAt[n.end]! - start, type: nameTypeOf(n.category) }));
        readings.push({ start, end, planned, segment: at, personal: personalAt(j), names });
    }
    return { plan, readings, crossing };
}

type Masking = Decisions & { readonly savedTypes: Map<string, NameType> };

/**
 * The masker's readings of these segments, the context read before them, each decided; the segments a reading crossed read again, each
 * alone. A Tier 3 value's names inside it read `inside`: a request's masking alone asks them (holdsWhole).
 */
async function decideSegments(segments: Segment[], source: Source, deps: MaskDeps, signal: AbortSignal, counts: { alone: number }, knownName: KnownName, guard: VetoGuard,
    work: DerivedWork, inside: boolean, context?: string): Promise<Masking> {
    const savedTypes = new Map<string, NameType>();
    const readings: Reading[] = [];
    const take = (plan: MaskPlan, read: readonly Reading[], only: ReadonlySet<number> | null) => {
        for (const [canonical, type] of plan.savedTypes) {
            work.steps += 1;
            if (!savedTypes.has(canonical)) savedTypes.set(canonical, type);
        }
        for (const reading of read) {
            work.steps += 1;
            if (only !== null && !only.has(reading.segment)) continue;
            readings.push(reading);
        }
    };
    if (segments.length === 0) return { decided: [], joined: new Map(), partTypes: new Map(), savedTypes };
    const first = await readSegments(segments, deps, signal, work, inside, context);
    const together = new Set(segments.map((_, i) => i).filter((i) => !first.crossing.has(i)));
    take(first.plan, first.readings, together);
    for (const i of [...first.crossing].sort((a, b) => a - b)) {
        counts.alone += 1;
        const segment = segments[i] as Segment;
        const from = segment.from;
        const alone = await readSegments([segment], deps, signal, work, inside);
        segment.from = from;
        take(alone.plan, alone.readings.map((r) => ({ ...r, start: r.start + from, end: r.end + from, segment: i })), null);
    }
    const decisions = decideAll(readings, segments, source, knownName, work, guard, deps.keys, deps.amountsAlone === true);
    decisions.decided.sort((a, b) => a.reading.start - b.reading.start);
    return { ...decisions, savedTypes };
}

/** The decisions of each segment, in the order given: read once, so that each segment's are its own and no other's are visited. */
function bySegment(decided: readonly Decided[], segments: number, work: DerivedWork): Decided[][] {
    const out: Decided[][] = Array.from({ length: segments }, () => []);
    for (const d of decided) {
        work.steps += 1;
        (out[d.reading.segment] as Decided[]).push(d);
    }
    return out;
}

// ---------------------------------------------------------------- the derived write

/** What is written in place of a stretch of a segment, and what the stretch was read as where a reading of this text's own says it (readAs). */
type Replacement = { readonly start: number; readonly end: number; readonly text: string; readonly as?: ReadAs };

/**
 * What a stretch was read as: as this text's own reading says; of one read by none, by the tag written in its place. Never by that tag where a
 * reading says it: its type is the one that the project holds the name under, in whichever of its Spaces, and whoever is told what their text was
 * read as is not to learn that (calls/typeMask.ts).
 */
function readAs({ text, as }: Pick<Replacement, 'text' | 'as'>): ReadAs {
    const tag = as === undefined ? tagAt(text, 0) : null;
    return as ?? (tag === null || tag.kind === 'pending' ? 'TAG' : tag.kind === 'card' ? 'CARD' : tag.type);
}

/** What an identifier that holds masked material was read as: the first of its stretches matched, masked or taken as a piece; null where none is. */
function identifierReadAs(segment: Segment, decided: readonly Decided[]): ReadAs | null {
    const matched = segment.kept[0];
    if (matched !== undefined) return readAs({ text: matched.output });
    for (const { reading, decision } of decided) {
        if (decision.rule === 'masked' || decision.rule === 'sharedPiece') return reading.planned.span.type;
        if (decision.rule === 'piece') return readAs({ text: decision.tag });
        const part = decision.rule === 'parts' ? decision.parts.find((one) => one.rule === 'masked' || one.rule === 'piece') : undefined;
        if (part !== undefined) return part.planned?.span.type ?? readAs({ text: part.tag as string });
    }
    return null;
}

/** A segment written back: its escaped text, each stretch kept and each reading decided in its place (pipeline/mask.ts, writeMasked). */
function writeSegment(segment: Segment, replacements: readonly Replacement[]): string {
    const escaped = escapeLiterals(segment.read);
    const clearAt = toClearOffsets(escaped);
    // The first escaped offset of each clear offset: an escape of two units stands for one clear character.
    const escapedAt = new Array<number>(segment.read.length + 1);
    for (let e = clearAt.length - 1; e >= 0; e--) escapedAt[clearAt[e] as number] = e;
    const tagged = [...replacements].sort((a, b) => a.start - b.start).map((r) => ({ span: { start: escapedAt[r.start] as number, end: escapedAt[r.end] as number }, tag: r.text }));
    return writeMasked(escaped, tagged);
}

/**
 * Every surface of each identity a masked text tags: the write's own writings, in the order they stand in its texts, then its source's
 * forms, an id's once each and as many as its own texts stand it, so that the dictionary's width is its own tags': a tag that stands as
 * written in a source takes its source's first forms. Every form stays in its source's own write, which a later masking reads beside it.
 */
function formsOfWrite(order: readonly string[], own: ReadonlyMap<string, string[]>, source: Source, shape: WriteShape): DisplayForm[] {
    const stands = new Map(shape.names.map((n) => [n.id, n.stands]));
    const forms: DisplayForm[] = [];
    const seen = new Set<string>();
    const held = new Map<string, number>();
    const add = (id: string, form: string) => {
        const key = `${id}${form}`;
        if (form === '' || seen.has(key) || (held.get(id) ?? 0) >= (stands.get(id) ?? 0)) return;
        seen.add(key);
        held.set(id, (held.get(id) ?? 0) + 1);
        forms.push({ id, form });
    };
    for (const id of order) {
        for (const form of own.get(id) ?? []) add(id, form);
        for (const form of source.formsById.get(id) ?? []) add(id, form);
    }
    return forms;
}

const idOfTag = (tag: string): string => tag.slice(tag.lastIndexOf('_') + 1, -1);

/** A tag of a Tier 1 or 2 entity: an anchor of the write. */
const TIER12_TAG = /^\[(PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]$/u;

/**
 * Where an identifier's words part, each a boundary of no width, so that two next to each other both part: a lower-case letter and a capital
 * ("accountZelra"), an acronym and the capital that opens a word ("ACCTZelra"), a letter and a digit, a digit and a letter; a letter's
 * combining marks its own ("cafe\u0301Zelra"). Each boundary's lookahead first, so that a run of marks is read back from one place only.
 */
const IDENTIFIER_BOUNDARY = /(?=\p{Lu})(?<=\p{Ll}\p{M}*)|(?=\p{Lu}\p{M}*\p{Ll})(?<=\p{Lu}\p{M}*)|(?=\p{N})(?<=\p{L}\p{M}*)|(?=\p{L})(?<=\p{N}\p{M}*)/gu;
/** The separators of an identifier's words. */
const IDENTIFIER_SEPARATORS = /[_\-.:/\\]+/gu;

/** An identifier as the words a reader of names reads: "AshcombeFreightSupply" "Ashcombe Freight Supply", "ilse_vandrell_fee" "ilse vandrell fee". */
export function wordsOfIdentifier(name: string): string {
    // A pattern that takes the two characters around a boundary would take the one the next boundary needs: "account1zelra" would read
    // "account 1zelra", the name after the digit unfound.
    return collapsed(name.replace(IDENTIFIER_BOUNDARY, ' ').replace(IDENTIFIER_SEPARATORS, ' '));
}

/**
 * The keys of the names a segment keeps in clear (pipeline/clearNames.ts, over the text the model read): each name reading rule 2 kept whole,
 * and of a reading that touches a stretch kept, the words of its parts in clear -- the stretch kept is a tag there, so the reading takes no
 * erasure key --; a part a hyphen joins to a person's name, its pieces alone. `covered` is where the segment's tags and REDACTED stand.
 */
function clearKeysOf(segment: Segment, decided: readonly Decided[], covered: ReadonlyArray<{ readonly start: number; readonly end: number }>,
    joined: ReadonlyMap<Kept, PartDecision>, deps: MaskDeps, work: DerivedWork, tagIds: ReadonlySet<string> = new Set()): ClearKeys {
    const names: ClearReading[] = [];
    work.steps += decided.length + segment.kept.length;
    for (const { reading, decision } of decided) {
        const type = reading.planned.span.type;
        if (!NAME_TYPE_SET.has(type)) continue;
        if (decision.rule === 'sourceClear' || (decision.rule === 'parts' && decision.parts.some((p) => p.rule === 'sourceClear'))) {
            names.push({ start: reading.start - segment.from, end: reading.end - segment.from, type: type as NameType });
        }
    }
    for (const k of segment.kept) if (k.kind === 'part' && joined.get(k)?.rule === 'sourceClear') names.push({ start: k.start, end: k.end, type: 'PERSON', piecesOnly: true });
    // `tagIds`, the identities whose tags the text writes: a name rule 2 keeps beside the tag of the identity it would mint -- the source
    // tagged one writing of it and shows another in clear ("Ltd" and "Limited"), or the model copied the tag beside the name -- takes no
    // erasure key, whatever type it was read as, only its words': its key would be the imprint of the tag's identity, beside it.
    const tagged = tagIds.size === 0 ? undefined : (surface: string) => NAME_TYPES.some((type) => {
        const canonical = canonicalName(surface, type);
        return canonical !== '' && tagIds.has(identify(deps.keys, type, canonical).id);
    });
    return clearNameKeys(segment.read, names, covered, deps.keys, (start, end) => segment.read.slice(start, end), tagged, work);
}

/** Where an identifier's segment holds masked material, as a prose text's tags would stand: rule 1's names, and every reading or part masked or taken as a piece. */
function identifierCover(segment: Segment, decided: readonly Decided[], work: DerivedWork): Array<{ readonly start: number; readonly end: number }> {
    const out: Array<{ readonly start: number; readonly end: number }> = segment.kept.map((k) => ({ start: k.start, end: k.end }));
    work.steps += segment.kept.length + decided.length;
    for (const { reading, decision } of decided) {
        if (decision.rule === 'parts') {
            for (const p of decision.parts) if (p.rule === 'masked' || p.rule === 'piece') out.push({ start: p.start, end: p.end });
        } else if (decision.rule === 'masked' || decision.rule === 'sharedPiece' || decision.rule === 'piece') {
            out.push({ start: reading.start - segment.from, end: reading.end - segment.from });
        }
    }
    return out;
}

/** One derived text's keys from its segments', each once, in order: a step each segment and each key. */
function keysOfText(parts: ReadonlyArray<ClearKeys | undefined>, work: DerivedWork): DerivedKeys {
    const erasure = new Set<string>();
    const pieces = new Set<string>();
    for (const p of parts) {
        work.steps += 1 + (p?.erasureKeys.length ?? 0) + (p?.pieceKeys.length ?? 0);
        for (const k of p?.erasureKeys ?? []) erasure.add(k);
        for (const k of p?.pieceKeys ?? []) pieces.add(k);
    }
    return { erasureKeys: [...erasure], pieceKeys: [...pieces] };
}

/**
 * A completion's masking (calls/completion.ts): its request's results, whose handles stay handles; and texts a model wrote, where what rule 3
 * would mint stays as written unless it is the user's data: a tag a source shows or the registry knows, a form a source's name has, a value
 * holding a form of the sources' of two words or more, a Tier 3 value holding one the NER read whole as a name, one `held` gives its tag, or a
 * card, but one read in the digits of an id its prompt shows (`ids`, each id's digits).
 */
export type RequestMasking = { readonly results?: string; readonly held: (type: Tier3Type, written: string) => string | null; readonly ids?: ReadonlySet<string> };

/** The most digits an id holds, as the core draws one: hexadecimal, in lower case. */
const ID_DIGITS_MOST = 32;
const NO_IDS: ReadonlySet<string> = new Set();

/** Whether a stretch of a text stands in the digits of one of `ids`, whole there: an id cut, or longer by a digit, is another. */
function inAnId(text: string, start: number, end: number, ids: ReadonlySet<string>): boolean {
    const isDigit = (at: number) => /^[0-9a-f]$/.test(text[at] ?? '');
    let [from, to] = [start, end];
    while (to - from <= ID_DIGITS_MOST && isDigit(from - 1)) from -= 1;
    while (to - from <= ID_DIGITS_MOST && isDigit(to)) to += 1;
    return ids.has(text.slice(from, to));
}

/**
 * The derived texts of one write masked as their source was. The model reads the prose in one call and the identifiers in another; the
 * write's tags are minted for what rule 3 masks alone, under a namespace of its own.
 */
export async function maskDerived(source: DerivedSource, derived: readonly DerivedText[], deps: MaskDeps, signal: AbortSignal, request?: RequestMasking): Promise<DerivedResult> {
    return (await masking(source, derived, deps, signal, false, request)).result;
}

/** A part as the measures read it: where it stands in the text read, the rule that decided it, and what it is written as -- its tag, or itself. */
export type DerivedPartDetail = { readonly start: number; readonly end: number; readonly rule: PartDecision['rule']; readonly output: string };

/**
 * A prose text as the measures read its masking: the text the model read, what was kept in it -- a part a hyphen joins to a name with its rule
 * and what it is written as --, and each reading with the rule that decided it, a reading that touches a stretch kept with its parts.
 */
export type DerivedDetail = {
    readonly index: number;
    readonly read: string;
    readonly kept: ReadonlyArray<{ readonly start: number; readonly end: number; readonly kind: string; readonly output: string; readonly part?: DerivedPartDetail }>;
    readonly readings: ReadonlyArray<{ readonly start: number; readonly end: number; readonly rule: Decision['rule']; readonly type: string; readonly output?: string; readonly parts?: readonly DerivedPartDetail[] }>;
};

/**
 * maskDerived() and, for the measures, each prose text's readings and the rule that decided each, over the text the model read, and the steps
 * the masking's loops took: a caller of the masker never reads them, as maskDetailed()'s spans (pipeline/mask.ts). Built only here: built on
 * every call, the details read every decision once for each text.
 */
export async function maskDerivedDetailed(source: DerivedSource, derived: readonly DerivedText[], deps: MaskDeps, signal: AbortSignal): Promise<{ readonly result: DerivedResult; readonly details: readonly DerivedDetail[]; readonly work: DerivedWork }> {
    const { result, details, work } = await masking(source, derived, deps, signal, true);
    return { result, details: details ?? [], work };
}

/**
 * maskDerived() of texts of no source whose writer is told what was read in them, a declared type's (calls/typeMask.ts): beside its result,
 * each stretch it wrote a tag in place of, by where it stands in the text as it was sent, and each identifier that holds one, by its place in
 * its list; in the order they stand, the first TYPE_READINGS_MOST.
 */
export async function maskDeclared(derived: readonly DerivedText[], deps: MaskDeps, signal: AbortSignal): Promise<{ readonly result: DerivedResult; readonly read: readonly TypeReading[] }> {
    const { result, read } = await masking({ texts: [], forms: [] }, derived, deps, signal, false);
    return { result, read: read() };
}

async function masking(source: DerivedSource, derived: readonly DerivedText[], deps: MaskDeps, signal: AbortSignal, detailed: boolean, request?: RequestMasking): Promise<{
    readonly result: DerivedResult; readonly details: readonly DerivedDetail[] | null; readonly work: DerivedWork; readonly read: () => readonly TypeReading[];
}> {
    signal.throwIfAborted();
    const work: DerivedWork = { steps: 0 };
    const knownTypes = deps.knownTypes ?? new Map<string, NameType>();
    const guard = vetoGuard(deps.keys, deps.vetoes);
    const src = sourceOf(source, knownTypes, work, guard, request !== undefined);
    // The context as the model reads it: decoded as a derived text is, each of its tags its reading, in whole code points -- a stretch cut in
    // UTF-16 units can end in half a pair, which no masking reads.
    const whole = source.context === undefined ? '' : source.context.replace(/^[\uDC00-\uDFFF]/u, '').replace(/[\uD800-\uDBFF]$/u, '');
    const results = request?.results ?? null;
    const context = whole === '' ? undefined : segmentOf(whole, src, knownTypes, false, work, results).read;
    const counts = { texts: 0, identifiers: 0, kept: 0, invented: 0, redacted: 0, matched: 0, pieces: 0, sharedPieces: 0, sharedForms: 0, sourceClear: 0, masked: 0, noValue: 0, alone: 0,
        redactedLarge: 0, holdsMasked: 0, holdsClear: 0, handles: 0, asWritten: 0 };
    // The registry asked once a canonical, as the masking of a write asks it (pipeline/mask.ts): a part's name it knows keeps its identity.
    const asked = new Map<string, NameType | undefined>();
    const knownName: KnownName = (canonical) => {
        if (knownTypes.size === 0 || canonical === '') return undefined;
        if (!asked.has(canonical)) asked.set(canonical, knownTypes.get(identify(deps.keys, 'PERSON', canonical).id));
        return asked.get(canonical);
    };

    // The prose, one segment a text; the identifiers, one segment each, a masking of their own. An identifier that holds a tag, or REDACTED, names
    // a value by itself, and is read by no model.
    const prose: Array<{ readonly index: number; readonly segment: Segment }> = [];
    const names: Array<{ readonly index: number; readonly item: number; readonly segment: Segment }> = [];
    const heldTag = new Map<string, boolean>();
    derived.forEach((d, index) => {
        if ('text' in d) {
            counts.texts += 1;
            prose.push({ index, segment: segmentOf(d.text, src, knownTypes, false, work, results) });
            return;
        }
        d.identifiers.forEach((name, item) => {
            counts.identifiers += 1;
            work.steps += name.length;
            const holds = name.includes(REDACTED) || TAG_BRACKET.test(name) && segmentOf(name, src, knownTypes, true, work, results).kept.length > 0;
            heldTag.set(`${index}:${item}`, holds);
            // Read after NFKC, as the forms it is compared with are (identifierPatternsOf): a full-width low line or a small full stop parts its
            // words. An identifier is never rewritten: nothing of it is read back.
            if (!holds) names.push({ index, item, segment: { read: wordsOfIdentifier(name.normalize('NFKC')), from: 0, kept: [], identifier: true, shifts: [] } });
        });
    });
    for (const { segment } of [...prose, ...names]) counts.matched += matchNames(segment, src, work);
    for (const { segment } of prose) {
        for (const k of segment.kept) {
            work.steps += 1;
            if (k.kind === 'kept') counts.kept += 1;
            else if (k.kind === 'invented') counts.invented += 1;
            else if (k.kind === 'redacted') counts.redacted += 1;
            else if (k.kind === 'handle') counts.handles += 1;
        }
    }

    const proseSegments = prose.map((p) => p.segment);
    const nameSegments = names.map((n) => n.segment);
    const proseMasking = await decideSegments(proseSegments, src, deps, signal, counts, knownName, guard, work, request !== undefined, context);
    // Identifiers read as words: their capitals are their writing's convention, which the names read alone never read (pipeline/alone.ts).
    const nameMasking = await decideSegments(nameSegments, src, { ...deps, identifiersAsWords: true }, signal, counts, knownName, guard, work, request !== undefined);
    const proseDecided = bySegment(proseMasking.decided, proseSegments.length, work);
    const nameDecided = bySegment(nameMasking.decided, nameSegments.length, work);

    // Rule 3's readings, one write: their tags minted under its namespace, its counters, its identities.
    const namespace = mintNamespace(deps.random);
    const toMint = [...proseMasking.decided.filter((d) => d.decision.rule === 'masked' || d.decision.rule === 'sharedPiece')];
    // Two links of the plan undone, each reading put back under its own writing's canonical, the plan's before the link and the one its
    // saved type is keyed by: to a placeholder the derived texts never write out, which would make every real name beside it one identity
    // in every write; and, for a piece two persons of the source share, to one of them, the one full name the text reads. Every other link
    // stays as the ingest's coreference makes it, to a full name the texts or their context write; the prose's types alone, the
    // identifiers masked apart.
    const ownCanonical = (planned: Planned): string => (planned.span as { readonly canonical?: string }).canonical ?? canonicalName(planned.value, planned.span.type as NameType);
    const written = new Set(proseMasking.decided.filter((d) => d.decision.rule !== 'parts' && d.reading.planned.redact !== true && NAME_TYPE_SET.has(d.reading.planned.span.type))
        .map((d) => ownCanonical(d.reading.planned)));
    const sourcePersons = new Set([...src.names.values()].filter((n) => n.type === 'PERSON').flatMap((n) => n.forms.map((f) => canonicalName(f, 'PERSON'))));
    for (const { reading, decision } of toMint) {
        const planned = reading.planned;
        if (planned.redact === true || planned.canonical === undefined || !NAME_TYPE_SET.has(planned.span.type)) continue;
        const own = ownCanonical(planned);
        if (own === '' || own === planned.canonical || !proseMasking.savedTypes.has(own)) continue;
        const toPlaceholder = PLACEHOLDER_CANONICALS.has(planned.canonical) && !written.has(planned.canonical);
        const sharedToSource = decision.rule === 'sharedPiece' && sourcePersons.has(planned.canonical);
        if (toPlaceholder || sharedToSource) planned.canonical = own;
    }
    // With them, the parts rule 3 masks (THE PARTS): each a value of its own, minted in the order every masked stretch stands in the texts, so
    // that the Tier 3 counters run as they are written; a part's name under the type it is saved under, the write's where the plan saved one.
    const savedTypes = new Map(proseMasking.savedTypes);
    for (const [canonical, type] of proseMasking.partTypes) if (!savedTypes.has(canonical)) savedTypes.set(canonical, type);
    type Minted = { readonly at: number; readonly planned: Planned; readonly key: Reading | PartDecision | Kept; readonly part: boolean; readonly personal: boolean;
        /** Rule 3's: a reading or a part masked under a tag of its own, never a piece's nor a form two identities share. */
        readonly own: boolean;
        /** The prose segment it stands in. */
        readonly segment: number;
        /** A Tier 3 value's: the names the NER read whole inside it, as written, and their types (namesInside). */
        readonly names?: ReadonlyArray<{ readonly text: string; readonly type: NameType }> };
    // A reading's names as written, each read once: a call gives those inside a stretch from `from` to `to`, both from the reading's start,
    // each stretch after the one before -- the reading whole, or its parts in their order, as its names stand.
    const namesIn = (reading: Reading) => {
        let next = 0;
        return (from: number, to: number): Array<{ readonly text: string; readonly type: NameType }> => {
            const inside: Array<{ readonly text: string; readonly type: NameType }> = [];
            for (; next < reading.names.length && reading.names[next]!.start < to; next++) {
                work.steps += 1;
                const name = reading.names[next]!;
                if (name.start >= from && name.end <= to) inside.push({ text: reading.planned.value.slice(name.start, name.end), type: name.type });
            }
            return inside;
        };
    };
    const mint: Minted[] = toMint.map((d) => ({ at: d.reading.start, planned: d.reading.planned, key: d.reading, part: false, personal: d.reading.personal, own: d.decision.rule === 'masked',
        segment: d.reading.segment, ...(request === undefined ? {} : { names: namesIn(d.reading)(0, d.reading.end - d.reading.start) }) }));
    proseSegments.forEach((segment, i) => {
        for (const k of segment.kept) {
            const part = k.kind === 'part' ? proseMasking.joined.get(k) : undefined;
            if (part?.planned !== undefined) {
                mint.push({ at: segment.from + part.start, planned: part.planned, key: part, part: true, personal: part.personal === true, own: part.rule === 'masked', segment: i });
            }
            if (k.shared !== true) continue;
            const form = segment.read.slice(k.start, k.end);
            const sharers = new Set((k.sharers ?? []).map((s) => s.tag));
            work.steps += sharers.size;
            // Of its identities' types in the tags' order, the first whose shared tag of the form the source writes, as a derived write gives
            // it: that tag again; else the first type. Neither follows the order the source lists its identities in.
            const types = [...new Set([...sharers].map(typeOfTag))].sort((a, b) => rankOf(a) - rankOf(b));
            const again = types.find((type) => {
                const canonical = sharedPlanned(form, type).canonical;
                if (canonical === undefined || /\p{Cs}/u.test(canonical)) return false;
                const identity = identify(deps.keys, type, canonical);
                return sharers.has(tier12Tag(identity.type, identity.id));
            });
            const type = again ?? types[0]!;
            const planned = sharedPlanned(form, type);
            if (planned.canonical !== undefined && NAME_TYPE_SET.has(type)) savedTypes.set(planned.canonical, type as NameType);
            mint.push({ at: segment.from + k.start, planned, key: k, part: true, personal: false, own: false, segment: i });
        }
        for (const { reading, decision } of proseDecided[i] as Decided[]) {
            if (decision.rule !== 'parts') continue;
            const from = reading.start - segment.from;
            const names = request === undefined ? null : namesIn(reading);
            for (const part of decision.parts) {
                if (part.planned === undefined) continue;
                mint.push({ at: segment.from + part.start, planned: part.planned, key: part, part: true, personal: part.personal === true, own: part.rule === 'masked',
                    segment: i, ...(names === null ? {} : { names: names(part.start - from, part.end - from) }) });
            }
        }
    });
    mint.sort((a, b) => a.at - b.at);
    const minted = tagSpans(mint.map((m) => m.planned), savedTypes, deps.keys, namespace);
    const tagOf = new Map<Reading | PartDecision | Kept, string>();
    // The identities a whole reading made: any other the write proposes, only parts made; and those of them whose type a context gave.
    const ofReadings = new Set<string>();
    const settled = new Set<string>();
    // Every writing the write gives an identity, by where it stands in its texts: a tag gives back the first (formsOfWrite).
    const writings: Array<{ readonly at: number; readonly tag: string; readonly form: string }> = [];
    // A model's value of rule 3 (RequestMasking) that is no data of the user's: no tag in its place and no identity of the write's.
    const asWritten = new Set<string>();
    // A value is the user's on evidence of the identity alone: a form a name of the sources has, whole, takes its tag; a minted tag a source
    // shows, whose identity a source's dictionary holds or the registry knows, is kept -- the same canonical, "Varrow, Elspeth" among them --;
    // and a value holding a form of two words or more of the sources' -- joined by anything, or by nothing in a value of one token, never a
    // longer word's start -- holds the user's data, as does a Tier 3 value holding a name the NER read whole that is a form of the sources',
    // whole. One word two names share is no other evidence. A card is masked whatever the evidence, but one that an id the prompt shows holds
    // by chance (inAnId).
    let held: HeldNames | undefined;
    const namesHeld = (): HeldNames => (held ??= heldNames(src, work, guard));
    const holdsUsers = (written: string): boolean => {
        const words = wordsOf(written).map((w) => w.word);
        work.steps += words.length + namesHeld().forms.length;
        const token = !/\s/u.test(written.trim());
        return namesHeld().forms.some((form) => holdsRun(words, form) || token && form.every((w) => letterCount(w) > 1) && words.includes(form.join('')));
    };
    // A name the NER read whole inside a value the masking composes of its readings is the same evidence as written alone (usersTag): a form
    // the sources hold whole, or an identity a source shows, its dictionary holds or the registry knows -- her town beside a street or a postcode.
    const holdsWhole = (names: ReadonlyArray<{ readonly text: string; readonly type: NameType }> = []): boolean => {
        work.steps += names.length;
        return names.some(({ text, type }) => {
            if (namesHeld().whole.has(wordsOf(text).map((w) => w.word).join(' '))) return true;
            const canonical = canonicalName(text, type);
            if (canonical === '' || /\p{Cs}/u.test(canonical)) return false;
            const id = identify(deps.keys, type, canonical).id;
            return src.shown.has(tier12Tag(type, id)) || src.formsById.has(id) || knownTypes.has(id);
        });
    };
    const usersTag = (tag: string, written: string, type: string): string | null => {
        const parsed = tagAt(tag, 0);
        // A form of the sources' written whole: its identity's tag, of the type a source shows or the registry knows it by, else the reading's.
        const named = namesHeld().whole.get(wordsOf(written).map((w) => w.word).join(' '));
        if (named !== undefined) return tier12Tag(namesHeld().types.get(named) ?? (type as Tier12Type), named);
        if (holdsUsers(written)) return tag;
        return parsed?.kind === 'tier12' && (src.shown.has(tag) || src.formsById.has(parsed.id) || knownTypes.has(parsed.id)) ? tag : null;
    };
    // Of each prose segment, the tags rule 3 wrote that are the sources' after all: another than the one minted, or one of an identity they
    // hold or the registry knows.
    const ofSources = new Map<number, Set<string>>();
    const heldName = (tag: string): boolean => TIER12_TAG.test(tag) && (src.shown.has(tag) || src.formsById.has(idOfTag(tag)) || knownTypes.has(idOfTag(tag)));
    mint.forEach((m, i) => {
        work.steps += 1;
        let tag = (minted.tagged[i] as { readonly tag: string }).tag;
        if (request !== undefined && m.own) {
            const parsed = tagAt(tag, 0);
            const value = m.planned.value;
            const segment = proseSegments[m.segment]!;
            // A value past the bounds of a canonical (tagSpans) is REDACTED where it holds the user's data, nothing of it stored; the bound is
            // the user's stored data's, never the model's text: one that holds none stays as the model wrote it.
            const users = tag === REDACTED ? (holdsUsers(value) ? REDACTED : null)
                : parsed?.kind === 'tier3' ? (holdsUsers(value) || holdsWhole(m.names) ? tag : request.held(parsed.type, value))
                : parsed?.kind === 'card' ? (inAnId(segment.read, m.at - segment.from, m.at - segment.from + value.length, request.ids ?? NO_IDS) ? null : tag)
                : usersTag(tag, value, m.planned.span.type);
            if (users === null) {
                if (TIER12_TAG.test(tag)) asWritten.add(idOfTag(tag));
                counts.asWritten += 1;
                return;
            }
            if (users !== tag || heldName(users)) ofSources.set(m.segment, (ofSources.get(m.segment) ?? new Set()).add(users));
            tag = users;
        }
        tagOf.set(m.key, tag);
        if (!m.part && TIER12_TAG.test(tag)) {
            ofReadings.add(idOfTag(tag));
            if ((m.planned.span as NameCandidate).unsettled !== true) settled.add(idOfTag(tag));
        }
        if (TIER12_TAG.test(tag)) writings.push({ at: m.at, tag, form: m.planned.value });
    });
    counts.redactedLarge = minted.redactedLarge;

    // Each prose text written back: what is kept, what each reading decided.
    let ownTooLong = 0;
    const own = new Map<string, string[]>();
    const ownSeen = new Set<string>();
    const writeOwn = (tag: string, form: string) => {
        if (tag === REDACTED || !tag.startsWith('[')) return;
        // A writing past a value's bytes (rule 1 joins a form's words across any run of spaces, a hyphen takes its parts) is no form of the
        // write, as the ingest redacts a value past them: its tag stands, the source's forms show it; counted.
        if (new TextEncoder().encode(form).length > CANONICAL_BYTES) {
            ownTooLong += 1;
            return;
        }
        const id = idOfTag(tag);
        if (ownSeen.has(`${id}${form}`)) return;
        ownSeen.add(`${id}${form}`);
        const list = own.get(id) ?? [];
        list.push(form);
        own.set(id, list);
    };
    const anchors: string[] = [];
    const anchored = new Set<string>();
    const outputs = new Map<number, string>();
    const vocabularyTexts = new Map<number, string>();
    // The keys of the names each derived text keeps in clear, by its index: a prose text's, and an identifiers' list's, each once.
    const keysOf = new Map<number, ClearKeys>();
    const sourcedOf = new Map<number, readonly string[]>();
    const replacedOf = new Map<number, { readonly segment: Segment; readonly replacements: readonly Replacement[] }>();
    prose.forEach(({ index, segment }, i) => {
        const replacements: Replacement[] = [];
        replacedOf.set(index, { segment, replacements });
        const sourced = new Set<string>(ofSources.get(i));
        // What rule 2 keeps on the source's word, a reading or a part: no vocabulary entry of its own.
        const shownBySource: Array<{ readonly start: number; readonly end: number; readonly text: string }> = [];
        const tagsInOrder: Array<{ readonly at: number; readonly tag: string }> = [];
        // A part's tag where rule 3 masked it, or the person's whose name it is a piece of; one the source shows, or of no value, stays as written.
        const writePart = (part: PartDecision) => {
            if (part.rule === 'sourceClear') {
                counts.sourceClear += 1;
                shownBySource.push({ start: part.start, end: part.end, text: REDACTED });
            } else if (part.rule === 'noValue') counts.noValue += 1;
            if (part.rule === 'piece') {
                counts.pieces += 1;
                replacements.push({ start: part.start, end: part.end, text: part.tag as string });
                tagsInOrder.push({ at: part.start, tag: part.tag as string });
                writings.push({ at: segment.from + part.start, tag: part.tag as string, form: segment.read.slice(part.start, part.end) });
                return;
            }
            const tag = part.rule === 'masked' ? tagOf.get(part) : undefined;
            if (tag === undefined) return;
            counts.masked += 1;
            replacements.push({ start: part.start, end: part.end, text: tag, ...(part.planned === undefined ? {} : { as: part.planned.span.type }) });
            if (TIER12_TAG.test(tag)) tagsInOrder.push({ at: part.start, tag });
        };
        for (const k of segment.kept) {
            work.steps += 1;
            if (k.kind === 'part') {
                const part = proseMasking.joined.get(k);
                if (part !== undefined) writePart(part);
                continue;
            }
            const output = k.shared === true ? tagOf.get(k) as string : k.output;
            if (k.shared === true) counts.sharedForms += 1;
            replacements.push({ start: k.start, end: k.end, text: output, ...(k.kind === 'matched' ? {} : { as: 'TAG' }) });
            if (k.kind === 'kept' || k.kind === 'matched') tagsInOrder.push({ at: k.start, tag: output });
            if (k.kind === 'matched') {
                writings.push({ at: segment.from + k.start, tag: output, form: segment.read.slice(k.start, k.end) });
                sourced.add(output);
            }
        }
        for (const { reading, decision } of proseDecided[i] as Decided[]) {
            work.steps += 1;
            const start = reading.start - segment.from;
            const end = reading.end - segment.from;
            switch (decision.rule) {
                case 'parts':
                    for (const part of decision.parts) writePart(part);
                    break;
                case 'piece':
                    counts.pieces += 1;
                    replacements.push({ start, end, text: decision.tag });
                    tagsInOrder.push({ at: start, tag: decision.tag });
                    writings.push({ at: reading.start, tag: decision.tag, form: reading.planned.value });
                    break;
                case 'sourceClear':
                    counts.sourceClear += 1;
                    shownBySource.push({ start, end, text: REDACTED });
                    break;
                case 'noValue':
                    counts.noValue += 1;
                    break;
                case 'masked':
                case 'sharedPiece': {
                    // A model's value left as written stands as it is: no tag in its place.
                    const tag = tagOf.get(reading);
                    if (tag === undefined) break;
                    if (decision.rule === 'masked') counts.masked += 1;
                    else counts.sharedPieces += 1;
                    replacements.push({ start, end, text: tag, as: reading.planned.span.type });
                    if (TIER12_TAG.test(tag)) tagsInOrder.push({ at: start, tag });
                    break;
                }
            }
        }
        for (const { tag } of tagsInOrder.sort((a, b) => a.at - b.at)) {
            if (TIER12_TAG.test(tag) && !anchored.has(tag)) {
                anchored.add(tag);
                anchors.push(tag);
            }
        }
        work.steps += segment.read.length;
        outputs.set(index, writeSegment(segment, replacements));
        sourcedOf.set(index, [...sourced].filter((tag) => tag !== REDACTED));
        if (shownBySource.length > 0) vocabularyTexts.set(index, writeSegment(segment, [...replacements, ...shownBySource]));
        work.steps += tagsInOrder.length;
        const tagIds = new Set(tagsInOrder.filter((t) => TIER12_TAG.test(t.tag)).map((t) => idOfTag(t.tag)));
        keysOf.set(index, clearKeysOf(segment, proseDecided[i] as Decided[], replacements, proseMasking.joined, deps, work, tagIds));
    });
    for (const { tag, form } of writings.sort((a, b) => a.at - b.at)) writeOwn(tag, form);
    counts.redactedLarge += ownTooLong;

    // Each identifier: it holds masked material where rule 1 found a name in it, or a reading in it was masked or taken as a piece; it holds a
    // name in clear where rule 2 kept one, whole or in part, its keys its list's.
    const heldOf = new Map<string, boolean>();
    const clearOf = new Map<string, boolean>();
    // Whether rule 2 kept a reading or a part of an identifier on its source's word, a name or a value: the identifier gives no entry.
    const shownOf = new Map<string, boolean>();
    // The keys of each list's identifiers, gathered in one buffer a list: each identifier's put in once, a step. Copied with the list's
    // earlier keys at each identifier, they would cost the square of the list, uncounted.
    const listKeys = new Map<number, ClearKeys[]>();
    names.forEach(({ index, item, segment }, i) => {
        const keys = clearKeysOf(segment, nameDecided[i] as Decided[], identifierCover(segment, nameDecided[i] as Decided[], work), new Map(), deps, work);
        clearOf.set(`${index}:${item}`, keys.names > 0);
        let list = listKeys.get(index);
        if (list === undefined) listKeys.set(index, (list = []));
        list.push(keys);
        work.steps += 1;
        let masked = segment.kept.length > 0;
        let shown = false;
        for (const { decision } of nameDecided[i] as Decided[]) {
            work.steps += 1;
            if (decision.rule === 'parts') {
                for (const part of decision.parts) {
                    if (part.rule === 'masked' || part.rule === 'piece') masked = true;
                    else if (part.rule === 'sourceClear') {
                        counts.sourceClear += 1;
                        shown = true;
                    } else counts.noValue += 1;
                }
            } else if (decision.rule === 'sourceClear') {
                counts.sourceClear += 1;
                shown = true;
            } else if (decision.rule === 'noValue') counts.noValue += 1;
            else masked = true;
        }
        heldOf.set(`${index}:${item}`, masked);
        shownOf.set(`${index}:${item}`, shown);
    });

    const result = derived.map((d, index) => {
        if ('text' in d) return { masked: outputs.get(index) as string, ...keysOfText([keysOf.get(index)], work) };
        return {
            identifiers: d.identifiers.map((_, item) => {
                const holdsMasked = heldTag.get(`${index}:${item}`) === true || heldOf.get(`${index}:${item}`) === true;
                const holdsClear = clearOf.get(`${index}:${item}`) === true;
                if (holdsMasked) counts.holdsMasked += 1;
                if (holdsClear) counts.holdsClear += 1;
                return { holdsMasked, holdsClear };
            }),
            ...keysOfText(listKeys.get(index) ?? [], work),
        };
    });

    // Each tag as many slots as it stands in the derived texts: its own writings, then its source's forms.
    const shape: WriteShape = shapeOf(result.flatMap((d) => ('masked' in d ? [d.masked] : [])), namespace, false);

    const partDetail = (part: PartDecision, read: string): DerivedPartDetail => ({ start: part.start, end: part.end, rule: part.rule,
        output: part.rule === 'masked' ? tagOf.get(part) as string : part.rule === 'piece' ? part.tag as string : read.slice(part.start, part.end) });
    const details: DerivedDetail[] | null = !detailed ? null : prose.map(({ index, segment }, i) => ({
        index, read: segment.read,
        kept: segment.kept.map((k) => {
            const part = k.kind === 'part' ? proseMasking.joined.get(k) : undefined;
            return { start: k.start, end: k.end, kind: k.kind, output: k.shared === true ? tagOf.get(k) as string : k.output, ...(part === undefined ? {} : { part: partDetail(part, segment.read) }) };
        }),
        readings: (proseDecided[i] as Decided[]).map((d) => ({ start: d.reading.start - segment.from, end: d.reading.end - segment.from, rule: d.decision.rule, type: d.reading.planned.span.type,
            ...(d.decision.rule === 'piece' ? { output: d.decision.tag } : tagOf.has(d.reading) ? { output: tagOf.get(d.reading) as string } : {}),
            ...(d.decision.rule === 'parts' ? { parts: d.decision.parts.map((part) => partDetail(part, segment.read)) } : {}) })),
    }));
    const identities = [...minted.identities.values()].filter((i) => !asWritten.has(i.id));
    work.steps += minted.tagged.length;
    const faultsOf = (segment: Segment): DerivedFaults => {
        const handles: string[] = [];
        const tags: string[] = [];
        let forms = 0;
        for (const k of segment.kept) {
            work.steps += 1;
            if (k.fault?.kind === 'handle') handles.push(k.fault.text);
            else if (k.fault?.kind === 'tag') tags.push(k.fault.text);
            else if (k.fault?.kind === 'form') forms += 1;
        }
        return { handles: [...new Set(handles)], tags: [...new Set(tags)], forms };
    };
    const faultOfText = new Map<number, DerivedFaults>();
    for (const { index, segment } of prose) faultOfText.set(index, faultsOf(segment));
    const tier3Tags = tier3Marks(minted.tagged, (i) => (mint[i] as Minted).personal);
    const read = (): readonly TypeReading[] => {
        const nameAt = new Map(names.map(({ index, item }, i) => [`${index}:${item}`, i] as const));
        const readings = derived.flatMap((d, at): Array<() => TypeReading> => {
            if ('text' in d) {
                const { segment, replacements } = replacedOf.get(at)!;
                return [...replacements].sort((a, b) => a.start - b.start).map((r) => () => ({ at, as: readAs(r), start: sentAt(segment, r.start), end: sentAt(segment, r.end) }));
            }
            return d.identifiers.flatMap((_, item) => {
                const i = nameAt.get(`${at}:${item}`);
                const as = i === undefined ? 'TAG' : identifierReadAs(nameSegments[i]!, nameDecided[i] as Decided[]);
                return as === null ? [] : [() => ({ at, as, item })];
            });
        });
        return readings.slice(0, TYPE_READINGS_MOST).map((reading) => reading());
    };
    return { details, work, read, result: {
        derived: result,
        vocabularyOf: derived.map((d, index) => ('text' in d ? vocabularyTexts.get(index) ?? outputs.get(index) as string
            : d.identifiers.map((_, item) => heldTag.get(`${index}:${item}`) !== true && heldOf.get(`${index}:${item}`) !== true
                && shownOf.get(`${index}:${item}`) !== true))),
        namespace,
        anchors,
        // A whole person's name with its words' keys, as a page's is proposed (mask.ts, writeOfPlan); one born of its parts, none.
        identities: identities.map((i) => ({ id: i.id, class: i.class, type: i.type, commitment: i.commitment, canonical: i.canonical, partsOnly: i.class === 'name' && !settled.has(i.id),
            ...(i.class === 'name' && ofReadings.has(i.id) && !settled.has(i.id) ? { unsettled: true as const } : {}),
            ...(i.class === 'name' && i.type === 'PERSON' && ofReadings.has(i.id) ? { words: nameWordKeys(deps.keys, i) } : {}) })),
        dictionary: { tier3: minted.tier3, forms: formsOfWrite(anchors.map(idOfTag), own, src, shape) },
        shape,
        tier3Tags,
        maskedBy: { ...maskedBy(deps.ner.identity, null, deps.windowPlan, deps.rootGeneration, deps.registryGeneration ?? null, deps.profile ?? DEFAULT_PROFILE), derived: DERIVED_STAMP },
        counts,
        faults: derived.map((_, index) => faultOfText.get(index) ?? null),
        sourced: derived.map((_, index) => sourcedOf.get(index) ?? null),
    } };
}
