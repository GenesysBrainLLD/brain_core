// A QUESTION BY THE TAGS THAT THE STORES HOLD. What a text writes as a tag another reading leaves a word, or tags as another kind of thing: a code read
// in a record beside its field's name, a name read as a person here and as a login there. So a question, once reconciled (question.ts), is read
// again by the memory: a writing of one to three words that the stores show nowhere in clear takes the tag they hold of it, whether no span
// covers it or spans of the model's do whose own tags the stores do not hold; a rule's span, a name the coreference linked and a URL's text stay.
// Words may be the question's own, and stay as it reads them where the stores cannot tell. A number that it reads as nothing, or as a sum or a
// day, is a count or a year as well as a key, but for one that a record's key writes with a sign, which the tag hides too and which makes no
// quantity of it: `#78938`. Of words that no span covers, so are a value's that a space parts, which its canonical joins: `in 2026` beside a
// code IN-2026; and one of letters with no word beside it that the stores show, a common word of another language: `to` beside a province's
// sign. Words become tags and one tag another, never a tag words: what the masking hides stays hidden. An identity takes its tag at every place
// that writes it, and in one writing, else it stays as it was everywhere: beside its tag the word would tell which one the tag hides; and read
// in clear, a tag gives back the first writing its text has of it (docs/architecture/formats/codec.md), so that a turn, which is stored as its
// question reads it, comes back as it was written. The names past the summary's first are read last, of what is left: a rare one that shares a word
// with a tag that is asked never takes its place, nor the words that such a tag was kept from. Where the summary was cut before what it would
// tell, or the ids stand at their bound, nothing is read by it.

import { VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, VOCABULARY_NAMES_FIRST, unescapeLiterals } from '../../../../packages/gbtag/src/index.ts';
import { MAX_ENTITY_ANCHORS } from '../../../../packages/masker-wire/src/index.ts';
import { type Reading, TAG_TYPE } from '../categories.ts';
import { readAmount } from '../compute/amounts.ts';
import { NAME_TYPES, type NameType, TIER12_TYPES, type Tier12Type } from '../entities.ts';
import { identify } from '../tags/identity.ts';
import type { TagKeys } from '../tags/keys.ts';
import { canonicalName } from '../tags/normalize.ts';
import { entryOf, PHRASE_MOST_UNITS, PHRASE_MOST_WORDS, type QuestionVocabulary, vocabularyForm, vocabularyWords, wordRuns } from '../tags/vocabulary.ts';
import type { MaskDeps, MaskPlan, Planned } from './mask.ts';
import { modelValueCanonical } from './modelValues.ts';
import { identitiesOf } from './recordKeys.ts';
import { COPIED_READING, type FinalSpan } from './spans.ts';
import { urlsOf } from './urls.ts';

/**
 * A tag that the stores hold, as a writing may take it: its type, the canonical of the writing that mints it, the reading that gives it, whether no context gave a
 * name's type, and whether it is a name's past the summary's first, read after every other.
 */
type HeldTag = { readonly type: Tier12Type; readonly id: string; readonly canonical: string; readonly category: Reading; readonly unsettled?: true; readonly rare?: true };

/** The stores as one question reads them: each phrase and each writing looked up once. */
export type Stores = {
    /** Whether they hold any tag and the summary tells every one: past their bound a writing's other tag may be left out, and none is read by them. */
    readonly told: boolean;
    /**
     * Whether the stores show a phrase in clear: `untold` where the summary was cut before it. The entries of one word come first, so that every one of
     * them is told where one of more words is, and a phrase is shown nowhere where one of its words is not.
     */
    readonly shows: (phrase: string) => 'shown' | 'nowhere' | 'untold';
    /**
     * The tags they hold of a writing, by any reading of it or, `named`, by a name's alone, a name's under the type the registry saved: a rare name's after
     * the others, and of either the one most texts show first; none where they hold none, or may, nor one of a name whose type nobody tells.
     */
    readonly holds: (writing: string, named?: true) => readonly HeldTag[];
    /** Whether they hold a name past the summary's first. */
    readonly rare: boolean;
    /** Whether a record's key holds an identity's tag, alone or beside words in clear, as the keys' entries say (tags/vocabulary.ts, keyTagEntry, keyFieldEntry). */
    readonly keyed: (id: string) => boolean;
};

export function storesOf({ keys, knownTypes }: Pick<MaskDeps, 'keys' | 'knownTypes'>, { entries, keys: ofKeys, ids, types }: QuestionVocabulary): Stores {
    const shown = new Map<string, boolean>();
    // The entry of a phrase of two words stands among the keys' once in 2^24, by how it begins (packages/gbtag, VOCABULARY_KEY_ENTRY).
    const has = (phrase: string) => {
        const entry = shown.has(phrase) ? '' : entryOf(keys, phrase);
        const known = shown.get(phrase) ?? (entries.has(entry) || ofKeys.has(entry));
        shown.set(phrase, known);
        return known;
    };
    let words: boolean | undefined;
    const everyWord = () => {
        if (words === undefined) { words = false; for (const entry of entries) if (!entry.startsWith('1')) { words = true; break; } }
        return words;
    };
    const told = ids.size > 0 && ids.size < VOCABULARY_MOST_IDS;
    const held = new Map<string, readonly HeldTag[]>();
    // The names in their ids' order, the most shown first, no more of them read than those that come first.
    const first = new Set<string>();
    for (const id of types?.keys() ?? []) { if (first.size === VOCABULARY_NAMES_FIRST) break; first.add(id); }
    // Each id's place in the summary, the most shown first, read once a question that has to choose.
    let places: ReadonlyMap<string, number> | undefined;
    let keyedIds: ReadonlySet<string> | undefined;
    const read = (writing: string, named?: true): readonly HeldTag[] => {
        const tags = [...identitiesOf(keys, writing, named)].flatMap(([id, { canonical, category }]): HeldTag[] => {
            const known = knownTypes?.get(id);
            const type = !ids.has(id) ? undefined : category === undefined ? known ?? types?.get(id) : TAG_TYPE[category] as Tier12Type;
            return type === undefined ? [] : [{ type, id, canonical, category: category ?? COPIED_READING[type]!,
                ...(category !== undefined || known !== undefined ? {} : first.has(id) ? { unsettled: true } : { unsettled: true, rare: true }) }];
        });
        if (tags.length < 2) return tags;
        const place = places ??= new Map([...ids].map((id, at) => [id, at]));
        return tags.sort((a, b) => Number(a.rare ?? false) - Number(b.rare ?? false) || place.get(a.id)! - place.get(b.id)!);
    };
    return {
        told,
        rare: (types?.size ?? 0) > first.size,
        shows(phrase) {
            if (has(phrase)) return 'shown';
            if (entries.size < VOCABULARY_MOST_ENTRIES) return 'nowhere';
            const said = vocabularyWords(phrase);
            return everyWord() && (said.length < 2 || !said.every(has)) ? 'nowhere' : 'untold';
        },
        holds(writing, named) {
            if (!told) return [];
            const asked = named === true ? `n${writing}` : `a${writing}`;
            if (!held.has(asked)) held.set(asked, read(writing, named));
            return held.get(asked)!;
        },
        keyed: (id) => (keyedIds ??= new Set(Array.from(ofKeys, (entry) => entry.slice(1, 17)))).has(id),
    };
}

/** A plan read by the tags the stores hold: itself, its spans kept in the question, what each reading that lost its tag gave it to, and how many words took one. */
export type HeldPlan<P> = { readonly plan: P; readonly kept: readonly Planned[]; readonly inPlace: ReadonlyMap<Planned, string>; readonly taken: number; readonly words: number };

const isName = (type: string): type is NameType => (NAME_TYPES as readonly string[]).includes(type);
const isTier12 = (type: string): type is Tier12Type => (TIER12_TYPES as readonly string[]).includes(type);
/** The types of a value that is nobody's name or number: a sum, a day. */
export const VALUE_TYPES: ReadonlySet<string> = new Set(['AMOUNT', 'DOB']);
/** The characters of a run no white space parts. */
const BLANK = /\s/u;
/** The steps between two yields to the budget's timer: a few milliseconds of the masker's thread. */
const YIELD_STEPS = 128;

/** The id of the identity a span would be tagged by; none of a value whose tag is its text's own. */
const idOf = (keys: TagKeys, p: Planned): string | undefined =>
    (p.anchoredTo ?? (p.redact === true || p.canonical === undefined || !isTier12(p.span.type) ? undefined : identify(keys, p.span.type, p.canonical).id));

/** `plan` with the writings that take a tag the stores hold (the header), `kept` the spans its question tags: by every tag but the rare names', then by theirs. */
export async function byHeldTags<P extends MaskPlan>(plan: P, kept: readonly Planned[], deps: Pick<MaskDeps, 'keys' | 'knownTypes'>,
    vocabulary: QuestionVocabulary | null, signal: AbortSignal): Promise<HeldPlan<P>> {
    if (vocabulary === null) return { plan, kept, inPlace: new Map(), taken: 0, words: 0 };
    const stores = storesOf(deps, vocabulary);
    const first = await taking(plan, kept, deps.keys, vocabulary.ids, stores, false, new Set(), signal);
    if (!stores.rare) return first;
    const then = await taking(first.plan, first.kept, deps.keys, vocabulary.ids, stores, true, first.left, signal);
    return { plan: then.plan, kept: then.kept, inPlace: new Map([...first.inPlace, ...then.inPlace]), taken: first.taken + then.taken, words: first.words + then.words };
}

/**
 * The same by the `rare` tags alone, or by the others alone. The longest writing from each word, its words alone, then with the signs glued to them; a span
 * under it goes with it whole, or the writing stays: one that the question shows in clear too, which a turn's write tags. `left` is what the words that were kept
 * from a tag share with other writings of them, which no other tag takes.
 */
async function taking<P extends MaskPlan>(plan: P, kept: readonly Planned[], keys: TagKeys, ids: ReadonlySet<string>, stores: Stores, rare: boolean, left: ReadonlySet<string>,
    signal: AbortSignal): Promise<HeldPlan<P> & { readonly left: ReadonlySet<string> }> {
    const { escaped } = plan;
    const none = { plan, kept, inPlace: new Map<Planned, string>(), taken: 0, words: 0, left };
    if (!stores.told) return none;
    // What covers each character: nothing, a span that stays, or, by its number, one that a held tag may replace.
    const under = new Int32Array(escaped.length);
    const idsOf = new Map(plan.planned.map((p) => [p, idOf(keys, p)]));
    plan.planned.forEach((p, i) => {
        const { source, inUrl } = p.span as FinalSpan;
        const id = idsOf.get(p);
        const stays = source === 'detector' || p.redact === true || p.linked === true || inUrl === true || (id !== undefined && ids.has(id));
        under.fill(stays ? -1 : i + 1, p.span.start, p.span.end);
    });
    for (const url of urlsOf(escaped)) under.fill(-1, url.start, url.end);
    const runs = wordRuns(escaped);
    const written = (start: number, end: number) => unescapeLiterals(escaped.slice(start, end));

    type Place = { readonly start: number; readonly end: number; readonly over: readonly Planned[] };
    type Found = Place & { readonly tag: HeldTag };
    const found: Found[] = [];
    /** The writing of the words from `first` to `last` with the spans over it whole; none where one of them stays, or holds a word more. */
    const placeOf = (first: number, last: number): Place | undefined => {
        let { start } = runs[first]!, { end } = runs[last]!;
        const over = new Set<Planned>();
        for (let at = start; at < end; at++) {
            if (under[at] === -1) return undefined;
            if (under[at]! > 0) over.add(plan.planned[under[at]! - 1]!);
        }
        for (const { span } of over) [start, end] = [Math.min(start, span.start), Math.max(end, span.end)];
        return (first > 0 && runs[first - 1]!.end > start) || (last + 1 < runs.length && runs[last + 1]!.start < end) ? undefined : { start, end, over: [...over] };
    };
    /** A place with the signs glued to it, up to a blank or another span; itself where a sign ties it to another word, whose writing would be cut. */
    const glued = (first: number, last: number, place: Place): Place => {
        const [before, after] = [runs[first - 1]?.end, runs[last + 1]?.start];
        const sign = (at: number) => under[at] === 0 && !BLANK.test(escaped[at]!);
        let { start, end } = place;
        while (start > 0 && start !== before && sign(start - 1)) start--;
        while (end < escaped.length && end !== after && sign(end)) end++;
        return start === before || end === after || (start === place.start && end === place.end) ? place : { start, end, over: place.over };
    };
    const wordsOf = (first: number, last: number) => written(runs[first]!.start, runs[last]!.end);
    /** Whether the stores show a word that stands beside this one; true of a word alone. */
    const amongShown = (at: number): boolean => {
        const beside = [at - 1, at + 1].filter((i) => runs[i] !== undefined);
        return beside.length === 0 || beside.some((i) => stores.shows(vocabularyForm(wordsOf(i, i))) === 'shown');
    };
    /** Whether the words hold more, at an end, than the tag's identity: its canonical leaves them out, as a phone's the `in` of `in 2026`, and they are the text's own. */
    const holdsAWordMore = (first: number, last: number, { start, end }: Place, id: string): boolean =>
        runs.slice(first, last).some((run, i) => [written(run.end, end), written(start, runs[first + i + 1]!.start)].some((shorter) => stores.holds(shorter).some((tag) => tag.id === id)));
    /** Whether a number is written as a quantity: a sign beside it makes a sum, a negative or a percentage of it (compute/amounts.ts), or is a symbol, a currency's, a unit's or of mathematics. */
    const isQuantity = (first: number, last: number, { start, end }: Place): boolean => {
        const [before, after] = [runs[first]!.start - 1, runs[last]!.end].map((at) => (escaped[at] ?? '').normalize('NFKC').trim()) as [string, string];
        const words = wordsOf(first, last);
        return /\p{S}/u.test(before + after) || [before + words, words + after, written(start, end)].some((writing) => writing !== words && readAmount(writing).read);
    };
    /** The tags held of the writing at `place`, rare names' or not, that its words may take: none where they may be the question's own, and not what the tag hides (the header). */
    const heldAt = (first: number, last: number, place: Place): readonly HeldTag[] => ofWords(first, last, place).filter((tag) => (tag.rare === true) === rare);
    const ofWords = (first: number, last: number, place: Place): readonly HeldTag[] => {
        const [words, writing] = [wordsOf(first, last), written(place.start, place.end)];
        if (!/\p{L}/u.test(words) && place.over.every(({ span }) => VALUE_TYPES.has(span.type))) {
            if (writing === words || isQuantity(first, last, place)) return [];
            return stores.holds(writing).filter(({ id }) => stores.keyed(id) && !stores.holds(words).some((tag) => tag.id === id));
        }
        if (place.over.length > 0) return stores.holds(writing);
        if (first < last) return stores.holds(writing, BLANK.test(words) || undefined);
        return /\p{N}/u.test(words) || amongShown(first) ? stores.holds(writing) : [];
    };
    let steps = 0;
    const step = async () => {
        if (++steps % YIELD_STEPS !== 0) return;
        await new Promise((resolve) => setImmediate(resolve));
        signal.throwIfAborted();
    };
    for (let first = 0; first < runs.length;) {
        let next = first + 1;
        for (let last = Math.min(first + PHRASE_MOST_WORDS, runs.length) - 1; last >= first; last--) {
            await step();
            const place = placeOf(first, last);
            if (place === undefined) continue;
            const phrase = vocabularyForm(wordsOf(first, last));
            if (phrase.length > PHRASE_MOST_UNITS || stores.shows(phrase) !== 'nowhere') continue;
            const [taken] = [...new Set([place, glued(first, last, place)])].flatMap((at) =>
                heldAt(first, last, at).filter(({ id }) => !holdsAWordMore(first, last, at, id)).map((tag): Found => ({ ...at, tag })));
            if (taken === undefined) continue;
            found.push(taken);
            next = last + 1;
            break;
        }
        first = next;
    }
    if (found.length === 0) return none;

    // An identity written two ways in the text stays as it was, and so does one whose words would stand in clear at another place: that place takes
    // the tag too, or none does. And the text's identities stay within what a question and a write hold.
    const readings = new Set(found.map(({ tag }) => (isName(tag.type) ? undefined : tag.category)));
    /** What two writings of one identity share: their words as one, whatever parts them, or what keys them by a reading of the tags found, as a name with its title and without. */
    const sharedBy = (writing: string): string[] => [vocabularyWords(writing).join(''), ...[...readings].flatMap((reading) => (
        reading === undefined ? NAME_TYPES.map((type) => `name ${canonicalName(writing, type)}`) : [`${reading} ${modelValueCanonical(reading, writing)}`]))];
    const writings = new Map<string, Set<string>>();
    const write = (id: string, writing: string) => writings.set(id, (writings.get(id) ?? new Set()).add(writing));
    for (const p of plan.planned) { const id = idsOf.get(p); if (id !== undefined) write(id, p.value); }
    for (const { tag, start, end } of found) write(tag.id, written(start, end));
    const hidden = new Uint8Array(escaped.length);
    for (const { start, end } of [...kept.map(({ span }) => span), ...found]) hidden.fill(1, start, end);
    // Each identity once, in its order.
    const sharing = new Map<string, Map<string, HeldTag>>();
    for (const { tag, start, end } of found) for (const key of sharedBy(written(start, end))) {
        const tags = sharing.get(key) ?? new Map<string, HeldTag>();
        if (!tags.has(tag.id)) sharing.set(key, tags.set(tag.id, tag));
    }
    for (let first = 0; first < runs.length; first++) for (let last = first; last < Math.min(first + PHRASE_MOST_WORDS, runs.length); last++) {
        if (hidden.subarray(runs[first]!.start, runs[last]!.end).includes(1)) break;
        await step();
        const tags = sharedBy(wordsOf(first, last)).flatMap((key) => [...sharing.get(key)?.values() ?? []]);
        if (tags.length === 0) continue;
        const place = placeOf(first, last);
        const [taken] = place === undefined ? [] : [place, glued(first, last, place)].flatMap((at) =>
            tags.filter(({ id }) => writings.get(id)!.has(written(at.start, at.end))).map((tag): Found => ({ ...at, tag })));
        if (taken === undefined) { for (const { id } of tags) write(id, ''); continue; }
        found.push(taken);
        hidden.fill(1, taken.start, taken.end);
    }
    const twice = new Set([...writings].flatMap(([id, by]) => (by.size > 1 ? [id] : [])).concat([...sharing].flatMap(([key, tags]) => (left.has(key) ? [...tags.keys()] : []))));
    // Where one stays as it was, so does another that its words write too.
    for (let size = -1; size !== twice.size;) {
        size = twice.size;
        for (const tags of sharing.values()) if ([...tags.keys()].some((id) => twice.has(id))) for (const id of tags.keys()) twice.add(id);
    }
    const held = new Set([...idsOf.values()].filter((id) => id !== undefined));
    const taken = found.filter(({ tag }) => {
        if (twice.has(tag.id) || (!held.has(tag.id) && held.size >= MAX_ENTITY_ANCHORS)) return false;
        held.add(tag.id);
        return true;
    });
    const more = new Set([...left, ...[...sharing].flatMap(([key, tags]) => ([...tags.keys()].some((id) => twice.has(id)) ? [key] : []))]);
    if (taken.length === 0) return { ...none, left: more };
    const gone = new Map(taken.flatMap(({ over, tag }) => over.map((p): [Planned, string] => [p, tag.id])));
    const inPlace = new Map(kept.flatMap((p): Array<[Planned, string]> => { const id = gone.get(p); return id === undefined ? [] : [[p, id]]; }));
    const added = taken.map(({ start, end, tag }): Planned => {
        const place = { start, end, source: 'ner' as const, score: 1, category: tag.category };
        return { span: isName(tag.type) ? { ...place, type: tag.type, canonical: tag.canonical, tagType: tag.type, ...(tag.unsettled === true ? { unsettled: true as const } : {}) } : { ...place, type: tag.type as Exclude<Tier12Type, NameType> }, value: written(start, end), canonical: tag.canonical };
    });
    const read = (spans: readonly Planned[]) => [...spans.filter((p) => !gone.has(p)), ...added].sort((a, b) => a.span.start - b.span.start);
    const savedTypes = new Map([...plan.savedTypes, ...taken.flatMap(({ tag }): Array<[string, NameType]> => (isName(tag.type) ? [[tag.canonical, tag.type]] : []))]);
    return { plan: { ...plan, planned: read(plan.planned), savedTypes }, kept: read(kept), inPlace, taken: added.length, words: taken.filter(({ over }) => !over.some((p) => inPlace.has(p))).length, left: more };
}
