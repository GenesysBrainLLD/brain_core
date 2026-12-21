// The coreference of a page's persons: which identity a partial name takes -- a first name, a surname, a titled surname, an
// initial and a surname. It takes the identity of the write's one full name of a person holding the part it names, where that full
// name stands before the page first names any part the partial name names, in any form, an initial its surname too: a person a page
// names by a part before it names anyone in full is not known to be the one it names later ("Mr Whitfield came with his daughter
// Dana Whitfield"); and never where an administrator vetoed the two identities (tags/vetoes.ts). Two such full names leave it its own,
// counted ambiguous. A titled surname is read as a surname, an initial and a surname as a full name whose first word opens with that
// initial, a bare word one way only -- as a first name where it is a common one (detectors/words.ts), else as a surname --, so that a
// bare word of an office or a rank before a surname is no first name. The parts are read by nameWords alone, never canonicalizing a
// canonical again, which is not idempotent ("MR TOM JONES" gives "mr tom jones", whose own canonical is "tom jones"). It logs nothing:
// its counts are the hooks. Who is who across pages is the identity step's.

import { COMMON_FIRST_NAMES } from '../detectors/words.ts';
import { TITLES } from '../tags/lexicon.ts';
import { nameWords } from '../tags/mentionLookup.ts';

/** What a PERSON canonical is, for the coreference. */
export type PersonForm =
    | { readonly kind: 'full'; readonly first: string; readonly surname: string }
    | { readonly kind: 'initial'; readonly initial: string; readonly surname: string }
    | { readonly kind: 'word'; readonly word: string; readonly titled: boolean }
    | { readonly kind: 'none' };

/** The form of a PERSON canonical: a full name, an initial and a surname, one word (titled or not), or nothing. */
export function personForm(canonical: string): PersonForm {
    const words = nameWords(canonical);
    if (words.length === 0) return { kind: 'none' };
    if (words.length === 1) {
        const all = canonical.split(' ').filter((w) => w !== '');
        return { kind: 'word', word: words[0]!, titled: TITLES.includes(all[0]!) };
    }
    const first = words[0]!;
    const surname = words[words.length - 1]!;
    if ([...first].length === 1) return { kind: 'initial', initial: first, surname };
    return { kind: 'full', first, surname };
}

type Resolution =
    | { readonly outcome: 'full' }
    | { readonly outcome: 'linked'; readonly target: string }
    | { readonly outcome: 'ambiguous'; readonly candidates: number }
    | { readonly outcome: 'unresolved' };

/** The full names among a write's persons' canonicals, each once, in the order of their code units. */
export function fullNames(canonicals: readonly string[]): string[] {
    return [...new Set(canonicals.filter((c) => personForm(c).kind === 'full'))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** One reading of a mention: the unique candidate, or why there is none. */
function reading(candidates: readonly string[]): Resolution {
    if (candidates.length === 1) return { outcome: 'linked', target: candidates[0]! };
    if (candidates.length > 1) return { outcome: 'ambiguous', candidates: candidates.length };
    return { outcome: 'unresolved' };
}

/**
 * A write's full names by what a partial name names of them: its first name, its surname, and the first code point of its first
 * name with its surname. Made once a write, so that its partial names cost a lookup each, never a sort each (pipeline/cost.test.ts).
 */
type FullNameIndex = {
    readonly byFirst: ReadonlyMap<string, readonly string[]>;
    readonly bySurname: ReadonlyMap<string, readonly string[]>;
    readonly byInitialAndSurname: ReadonlyMap<string, readonly string[]>;
};

/** A first name's initial with a surname, in one text that reads one way: an initial is one code point, the surname its words. */
const initialAndSurname = (initial: string, surname: string) => `${initial} ${surname}`;

function indexOf(canonicals: readonly string[]): FullNameIndex {
    const byFirst = new Map<string, string[]>();
    const bySurname = new Map<string, string[]>();
    const byInitialAndSurname = new Map<string, string[]>();
    const push = (index: Map<string, string[]>, key: string, full: string) => {
        const list = index.get(key);
        if (list === undefined) index.set(key, [full]);
        else list.push(full);
    };
    for (const full of fullNames(canonicals)) {
        const form = personForm(full) as Extract<PersonForm, { kind: 'full' }>;
        push(byFirst, form.first, full);
        push(bySurname, form.surname, full);
        push(byInitialAndSurname, initialAndSurname(String.fromCodePoint(form.first.codePointAt(0)!), form.surname), full);
    }
    return { byFirst, bySurname, byInitialAndSurname };
}

/** A partial name's reading: an initial and a surname, a titled surname, or a bare word read one way, as the head of this file says. */
function resolveIn(index: FullNameIndex, canonical: string): Resolution {
    const form = personForm(canonical);
    if (form.kind === 'full' || form.kind === 'none') return { outcome: 'full' };
    if (form.kind === 'initial') return reading(index.byInitialAndSurname.get(initialAndSurname(form.initial, form.surname)) ?? []);
    const asFirst = () => reading(index.byFirst.get(form.word) ?? []);
    const asSurname = () => reading(index.bySurname.get(form.word) ?? []);
    if (form.titled) return asSurname();
    return COMMON_FIRST_NAMES.has(form.word) ? asFirst() : asSurname();
}

export type Coreference = {
    /** For each mention, in the order given, the canonical its identity is minted from. */
    readonly canonicals: readonly string[];
    /** For each mention, whether it is a partial name no full name of the page holds a part of, read either way: what a conversation's anchors may resolve. */
    readonly open: readonly boolean[];
    /**
     * The partial mentions linked, ambiguous, of no full name, of one full name written only after the page first named their part, and
     * of one whose identity a veto keeps apart from theirs.
     */
    readonly counts: { readonly linked: number; readonly ambiguous: number; readonly unresolved: number; readonly later: number; readonly vetoed: number };
};

/** The parts a partial name names on its page -- its initial and surname and its surname, its surname, its first name --; null for a full name or none. */
function partsOf(canonical: string): { readonly names: readonly string[] } | null {
    const form = personForm(canonical);
    if (form.kind === 'full' || form.kind === 'none') return null;
    if (form.kind === 'initial') return { names: [`i ${form.initial} ${form.surname}`, `s ${form.surname}`] };
    return { names: [!form.titled && COMMON_FIRST_NAMES.has(form.word) ? `f ${form.word}` : `s ${form.word}`] };
}

/**
 * The canonicals of a write's PERSON mentions, in the text's order, after the coreference: a full name keeps its own, a partial mention
 * takes its full name's where the write holds exactly one, it stands before the page first named any part the mention names, and
 * `forbids` does not forbid the two canonicals' join.
 */
export function corefer(mentions: readonly string[], forbids: (partial: string, full: string) => boolean = () => false): Coreference {
    const index = indexOf(mentions);
    const parts = new Map(mentions.map((canonical) => [canonical, partsOf(canonical)] as const));
    const firstAt = new Map<string, number>();
    const partAt = new Map<string, number>();
    mentions.forEach((canonical, i) => {
        if (!firstAt.has(canonical)) firstAt.set(canonical, i);
        for (const part of parts.get(canonical)?.names ?? []) if (!partAt.has(part)) partAt.set(part, i);
    });
    let linked = 0;
    let ambiguous = 0;
    let unresolved = 0;
    let later = 0;
    let vetoed = 0;
    const open: boolean[] = [];
    // Where the page first named any part a partial mention names: an initial and a surname, its surname too.
    const named = (canonical: string) => Math.min(...parts.get(canonical)!.names.map((part) => partAt.get(part)!));
    const canonicals = mentions.map((canonical) => {
        const r = resolveIn(index, canonical);
        open.push(r.outcome === 'unresolved' && lookupParts(canonical).every((part) => !(part.component === 'first' ? index.byFirst : index.bySurname).has(part.word)));
        if (r.outcome === 'linked' && firstAt.get(r.target)! >= named(canonical)) later++;
        else if (r.outcome === 'linked' && forbids(canonical, r.target)) vetoed++;
        else if (r.outcome === 'linked') { linked++; return r.target; }
        if (r.outcome === 'ambiguous') ambiguous++;
        if (r.outcome === 'unresolved') unresolved++;
        return canonical;
    });
    return { canonicals, open, counts: { linked, ambiguous, unresolved, later, vetoed } };
}

/**
 * The parts of a partial name a conversation's lookup pairs may hold: a bare word's first name and its surname alike, the pairs being the
 * few persons of one conversation, of whom one alone may answer; a titled surname's surname; none for a full name, nothing, or an initial
 * and a surname, whose initial no pair holds.
 */
export function lookupParts(canonical: string): ReadonlyArray<{ readonly component: 'first' | 'surname'; readonly word: string }> {
    const form = personForm(canonical);
    if (form.kind !== 'word') return [];
    return form.titled ? [{ component: 'surname', word: form.word }] : [{ component: 'first', word: form.word }, { component: 'surname', word: form.word }];
}
