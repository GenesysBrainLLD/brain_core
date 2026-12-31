// The masking of a question: read as its project's documents are read -- the masking's stages 1 to 10 (pipeline/mask.ts, planMask), the
// registry read and never written, no session, no cache --, then two steps before any tag is minted. THE RECONCILIATION: each tag decided
// once over its spans, dropped only where every span is dropped by its rule on the entries the masker made for the project -- rule 1, an
// amount with no number every word of which the stores show; rule 2, any other reading whose tag the stores do not hold and whose whole
// surface they show --, never the floor, never where the drop would show a writing kept masked (exposes). THE TAGS THAT THE STORES HOLD, in
// the place of the words that they hide (heldTags.ts). THE WRITE, once, from what stays. Its first person stays as written: no name of the
// asker's is read. A question proposes nothing, gives no canonical, and leaves nothing behind; of its names it gives the keys of what they
// write alone, which reach the classes a generation publishes them for (identity/names.ts); it logs nothing.

import { createHash } from 'node:crypto';
import { VOCABULARY_MOST_IDS, escapeLiterals, parseTags, tier12Tag, tier3Tag, unescapeLiterals } from '../../../../packages/gbtag/src/index.ts';
import { DEFAULT_PROFILE, FLOOR, isCategory, isNameReading, TAG_TYPE } from '../categories.ts';
import type { DisplayForm, NameType, Tier12Type, Tier3Value } from '../entities.ts';
import { NAME_TYPES } from '../entities.ts';
import { maskedBy, type MaskedBy } from '../maskedBy.ts';
import { renderedParts, type KnownIdentity } from '../../../../packages/masker-wire/src/index.ts';
import { askedKey } from '../identity/names.ts';
import { identify, type Identity } from '../tags/identity.ts';
import { mintNamespace } from '../tags/namespace.ts';
import { canonicalName } from '../tags/normalize.ts';
import { type Around, entryOf, keyFieldEntry, linePhrase, phraseAt, type KeyField, keyTagEntry, keyWordEntry, type QuestionVocabulary, surfaceKey, vocabularyForm, vocabularyWords, wordRuns } from '../tags/vocabulary.ts';
import { holdsANumber } from './derived.ts';
import { foldText, unfolded } from './fold.ts';
import { byHeldTags, type HeldPlan, storesOf, VALUE_TYPES } from './heldTags.ts';
import { planMask, tagSpans, writeMasked, type MaskDeps, type MaskPlan, type Planned } from './mask.ts';
import { identitiesOf } from './recordKeys.ts';

/** The version of the question's rules: the reconciliation's two, and the tags the stores hold (heldTags.ts). Another version is another masker of questions. */
export const QUESTION_RULES = 'question/4';

export type QuestionCounts = {
    /** The spans the masking would mask. */
    readonly readings: number;
    /** Of them, masked in the question. */
    readonly masked: number;
    /** Of them, dropped by rule 1 (a value with no number) and by rule 2 (a surface the stores show in clear). */
    readonly droppedValueWords: number;
    readonly droppedSurface: number;
    /** Of them, kept because the stores hold their tag though they show the surface in clear. */
    readonly keptHeld: number;
    /** The tags the reconciliation kept whole because one of their spans was not droppable while another was. */
    readonly keptSplit: number;
    /** The tags kept because their stretches hold a reading of another identity or value that stays tagged, held, known, or of the floor. */
    readonly keptNested: number;
    /** The writings that took the tag the stores hold of them (heldTags.ts), words no reading covered, readings too, and readings whose own tag they do not hold. */
    readonly takenHeld: number;
    /** The vocabulary's size as handed in: its phrases' entries, its keys' and its ids. */
    readonly vocabularyEntries: number;
    readonly vocabularyKeys: number;
    readonly vocabularyIds: number;
};

export type QuestionResult = {
    readonly masked: string;
    /** The question's Tier 3 namespace. */
    readonly namespace: string;
    /** The Tier 1 and 2 tags of the masked question, each once, in the order they first stand. */
    readonly anchors: readonly string[];
    /** Its names' keys, each with its identity's id, each pair once: what each writes alone (identity/names.ts). */
    readonly nameKeys: ReadonlyArray<{ readonly id: string; readonly key: string }>;
    /** The question's dictionary, for the continuation alone (calls/questionMask.ts): never an answer's member in clear, never stored. */
    readonly dictionary: { readonly tier3: readonly Tier3Value[]; readonly forms: readonly DisplayForm[] };
    readonly counts: QuestionCounts;
    readonly maskedBy: MaskedBy;
};

/** A reading of the question and what became of it: its span, its type and category, and the outcome the reconciliation gave it. */
export type QuestionReading = {
    readonly start: number;
    readonly end: number;
    readonly type: string;
    readonly category?: string;
    readonly outcome: 'masked' | 'dropped_value_words' | 'dropped_surface' | 'kept_held' | 'kept_floor' | 'kept_split' | 'kept_nested' | 'kept_unshown';
};

export type QuestionInput = {
    /** The project's clear vocabulary; null: nothing is dropped, the masker's own reading. */
    readonly vocabulary: QuestionVocabulary | null;
};

/** A tag's spans decided together: a name's identity, a Tier 3 value of a type, a card. */
type Group = { readonly key: string; readonly members: Planned[]; readonly id?: string };

const isName = (type: string): type is NameType => (NAME_TYPES as readonly string[]).includes(type);

/**
 * A question's masking's deps, a search's and a chat turn's alike, from the names the core hands: the keys of its persons' names' words
 * (MaskDeps.knownWords), and the project's vocabulary, a word of which its stores show in clear no known word is read as (ordinaryWord).
 */
export function questionDeps(deps: MaskDeps, known: readonly KnownIdentity[], vocabulary: QuestionVocabulary | null): MaskDeps {
    const words = new Set(known.flatMap((k) => (k.type === 'PERSON' ? k.words ?? [] : [])));
    return { ...deps, knownWords: words, ...(vocabulary === null ? {} : { ordinaryWord: (word: string) => vocabulary.entries.has(entryOf(deps.keys, vocabularyForm(word))) }) };
}

/** The masking of a question (the header's stages), its deps a question's (questionDeps). */
export async function maskQuestion(clear: string, deps: MaskDeps, input: QuestionInput, signal: AbortSignal): Promise<QuestionResult> {
    if (deps.secondary !== undefined) throw new Error('a question is no document\'s page: it reads no session\'s cache');
    return questionOfPlan(await askedPlan(await planMask(clear, deps, signal), deps, input, signal), deps, input);
}

/** What a text of a tool's call became, its readings and those of them masked, counted. */
export type MaskedText = { readonly masked: string; readonly readings: number; readonly tagged: number };

/** What a filter asks its value of: a field of a type, or a table's column; and whether of a part of what it holds. */
export type AskedField = KeyField & { readonly part?: true };

/**
 * A value that a filter asks of a field, as the field's rows write it: where their entries (recordKeys.ts, keyEntries) say one tag of it, or the
 * word and no tag, so; and, where the stores hold not all of the question's own, under one of two tags, or under one that the field holds of another
 * spelling: of the value's words, its outer signs around it, or of the whole of it. But not where a phrase of the stores shows the value beside: on
 * the field's line, `field: value`, which the rows that say their key count no more, or, for a part of a value under a tag, anywhere; nor the word
 * where a row of the field holds, around its one tag too, the very text that the question would ask by itself, another spelling's or a part's.
 * Then, as of rows that say nothing, those of a version before: where the stores hold a tag of the question's own, as a question
 * (heldTags.ts); else as it is where they show it as a phrase, alone or on its line; else, where they show neither it nor the words it begins
 * with, by a tag they hold of the whole of it, a name's or a value's; else as a question. A phrase ends with a word: a sum's sign after a number
 * that the stores show leaves it masked. Beside rows that were not told to the end an entry missing says nothing: what the stores show alone is
 * asked as it is, and the rest as a question. Of a summary cut before a line, the word is asked as a question and a tag as the entries say: of
 * lines of as many words, one that more of the stores' texts show is told first.
 */
export async function maskFieldValue(of: AskedField, value: string, deps: MaskDeps, vocabulary: QuestionVocabulary, signal: AbortSignal): Promise<MaskedText> {
    const input = { vocabulary };
    const plan = await reconciled(await planMask(value, deps, signal), deps, input, signal);
    const textOf = ({ masked, anchors, counts }: QuestionResult) => ({ anchors, text: { masked, readings: counts.readings, tagged: counts.masked } });
    const { anchors, text: asked } = textOf(questionOfPlan(plan, deps, input));
    const { keys, ids } = vocabulary;
    const stores = storesOf(deps, vocabulary);
    type Tag = { readonly type: Tier12Type; readonly id: string };
    const words = wordRuns(value), [from, to] = [words[0]?.start ?? 0, words.at(-1)?.end ?? value.length];
    const tagged = (tag: Tag, [before, after]: Around = ['', '']): MaskedText => ({ masked: `${escapeLiterals(before)}${tier12Tag(tag.type, tag.id)}${escapeLiterals(after)}`, readings: Math.max(1, asked.readings), tagged: 1 });
    const inClear = { ...asked, masked: escapeLiterals(value), tagged: 0 };
    const tagsOf = (text: string) => [...identitiesOf(deps.keys, text)].flatMap(([id, { category }]) => (category === undefined ? NAME_TYPES : [TAG_TYPE[category] as Tier12Type]).map((type): Tag => ({ type, id })));
    // The first tag that it takes by itself, and what stands around it: where nothing does, the whole value's.
    const [own] = parseTags(asked.masked), aroundOwn: Around = [unescapeLiterals(asked.masked.slice(0, own?.start)), unescapeLiterals(asked.masked.slice(own?.end ?? 0))];
    const candidates = [...(own?.kind === 'tier12' && aroundOwn.join('') === '' ? [own] : []), ...tagsOf(value)];
    const among = (tag: string) => { const id = tag.slice(tag.lastIndexOf('_') + 1, -1); return ids.has(id) || deps.knownTypes?.has(id) === true; };
    const untoldIds = ids.size >= VOCABULARY_MOST_IDS;
    // One tag held keeps the value from standing in clear; all of them held are a writing that a row may have.
    const [held, writing] = [untoldIds || anchors.some(among), untoldIds || (anchors.length > 0 && anchors.every(among))];
    const shows = (phrase: string | null) => (phrase === null ? 'shown' : stores.shows(phrase));
    const line = shows(linePhrase(of.field, renderedParts(value)[0]!));
    const [word, untold] = [true, false].map((whole) => keys.has(keyWordEntry(deps.keys, of, value, whole)));
    if (!untold) {
        const [alone, beside] = [true, false].map((one) => candidates.filter((tag) => keys.has(keyTagEntry(deps.keys, of, tag, value, one)))) as [Tag[], Tag[]];
        const [tag] = [...alone, ...beside];
        // A tag and what stands around it, as a row of the field holds them, of whichever value.
        const inField = (other: Tag, around?: Around) => keys.has(keyFieldEntry(deps.keys, of, other, around));
        if (word && tag === undefined && line === 'nowhere' && !(own?.kind === 'tier12' && inField(own, aroundOwn))) return inClear;
        if (!word && (of.part === true ? shows(phraseAt(value)) === 'nowhere' : line !== 'shown')) {
            if (tag !== undefined && (alone.length === 1 || !writing)) return tagged(tag);
            // Of another spelling: the value's words under a tag with the value's own signs, which show no letter, or all of it under one.
            const signs: Around = [value.slice(0, from), value.slice(to)];
            const signed = holdsAnUnreadWord(signs.join(' ')) ? undefined : tagsOf(value.slice(from, to)).find((other) => inField(other, signs));
            const other = tag === undefined && !writing ? signed ?? candidates.find((whole) => inField(whole)) : undefined;
            if (other !== undefined) return tagged(other, other === signed ? signs : undefined);
        }
    }
    if (!held) {
        if (word || untold || [surfaceKey(value), surfaceKey(`${of.field}: ${value}`)].some((phrase) => phrase !== null && stores.shows(phrase) === 'shown')) return inClear;
        const [whole] = shows(phraseAt(value)) === 'nowhere' ? stores.holds(value) : [];
        if (whole !== undefined) return tagged(whole);
    }
    return textOf(questionOfPlan(await heldPlan(plan, deps, input, signal), deps, input)).text;
}

/**
 * A write's tags, as a turn's question reads them (calls/turnMask.ts): the tag of each span its plan masked, the write's Tier 3 values and
 * identities, and its namespace, which a question copying them keeps, its values numbered as the write numbered them.
 */
export type WrittenTags = {
    readonly namespace: string;
    readonly tagOf: ReadonlyMap<Planned, string>;
    readonly identities: ReadonlyMap<string, Identity>;
    readonly tier3: readonly Tier3Value[];
};

/** The kept spans with the write's tags: its identities and its values those tags name, and each identity's surfaces as the spans write them. */
function keptOfWrite(kept: readonly Planned[], written: WrittenTags) {
    const tagged = kept.map((p) => ({ span: p.span, tag: written.tagOf.get(p)! }));
    const tags = new Set(tagged.map((t) => t.tag));
    const identities = new Map([...written.identities].filter(([, identity]) => tags.has(tier12Tag(identity.type, identity.id))));
    const tier3 = written.tier3.filter((v) => tags.has(tier3Tag(v.type, written.namespace, v.counter)));
    const forms: DisplayForm[] = [];
    const seen = new Set<string>();
    tagged.forEach(({ tag }, at) => {
        if (!TIER12.test(tag)) return;
        const { value } = kept[at]!;
        const id = tag.slice(tag.lastIndexOf('_') + 1, -1);
        if (seen.has(`${id}${value}`)) return;
        seen.add(`${id}${value}`);
        forms.push({ id, form: value });
    });
    return { namespace: written.namespace, tagged, identities, tier3, forms };
}

/** A plan as its question asks it: reconciled, then read by the tags the stores hold (heldTags.ts), and what the reconciliation counted. */
export type AskedPlan<P extends MaskPlan = MaskPlan> = HeldPlan<P> & Pick<Decision, 'readings' | 'counted'>;

/** A plan reconciled alone, no tag taken from the stores. */
async function reconciled<P extends MaskPlan>(plan: P, deps: MaskDeps, { vocabulary }: QuestionInput, signal: AbortSignal): Promise<AskedPlan<P>> {
    const { kept, readings, counted } = await reconcile(plan, deps, vocabulary, scanOf(plan.escaped, deps), signal);
    return { plan, kept, inPlace: new Map(), taken: 0, words: 0, readings, counted };
}

/** A plan reconciled, by the tags the stores hold. */
async function heldPlan<P extends MaskPlan>(asked: AskedPlan<P>, deps: MaskDeps, { vocabulary }: QuestionInput, signal: AbortSignal): Promise<AskedPlan<P>> {
    const read = await byHeldTags(asked.plan, asked.kept, deps, vocabulary, signal);
    return { ...asked, ...read, readings: asked.readings + read.words };
}

/** The plan a question is written from, and a turn its question and its write alike (calls/turnMask.ts), so that the two hold one tag of each writing. */
export async function askedPlan<P extends MaskPlan>(plan: P, deps: MaskDeps, input: QuestionInput, signal: AbortSignal): Promise<AskedPlan<P>> {
    return heldPlan(await reconciled(plan, deps, input, signal), deps, input, signal);
}

/**
 * The question of a plan it asks (askedPlan): its tags, minted under a namespace of its own, or, where `ofWrite` holds a write's of the same
 * plan (a turn's), that write's for every span the question keeps.
 */
export function questionOfPlan(asked: AskedPlan, deps: MaskDeps, input: QuestionInput, ofWrite?: WrittenTags): QuestionResult {
    const { plan: { escaped, savedTypes }, kept, counted } = asked;
    const { namespace, tagged, identities, tier3, forms } = ofWrite === undefined
        ? (() => { const minted = mintNamespace(deps.random); return { namespace: minted, ...tagSpans(kept, savedTypes, deps.keys, minted) }; })()
        : keptOfWrite(kept, ofWrite);
    const all = tagged.map(({ span, tag }) => ({ span: { start: span.start, end: span.end }, tag })).sort((a, b) => a.span.start - b.span.start);
    const masked = writeMasked(escaped, all);
    const anchors: string[] = [];
    const anchored = new Set<string>();
    for (const { tag } of all) {
        if (!TIER12.test(tag) || anchored.has(tag)) continue;
        anchored.add(tag);
        anchors.push(tag);
    }
    const written = new Map<string, string[]>();
    for (const f of forms) {
        const list = written.get(f.id);
        if (list === undefined) written.set(f.id, [f.form]);
        else list.push(f.form);
    }
    // Under the generation the question's search reads: with none, no class holds a key. One key a name, of its own construction alone
    // (identity/names.ts, askedKey), so that how many keys a question sends follows its names' count, and none depends on another name. A name
    // whose place a held tag took sends its key beside that tag: the class it reaches may be the one asked.
    const generation = deps.registryGeneration;
    const names = [...identities.values()].map((identity) => ({ ...identity, tag: identity.id, written: written.get(identity.id) ?? [] }));
    for (const [{ span, canonical, value }, tag] of asked.inPlace) {
        if (!isName(span.type)) continue;
        const identity = identify(deps.keys, savedTypes.get(canonical!)!, canonical!);
        const known = names.find(({ id }) => id === identity.id);
        if (known === undefined) names.push({ ...identity, tag, written: [value] });
        else if (!known.written.includes(value)) known.written.push(value);
    }
    const nameKeys: Array<{ readonly id: string; readonly key: string }> = [];
    for (const name of generation === undefined || generation < 1 ? [] : names) {
        const key = askedKey(deps.keys, generation!, name.id, name.canonical, name.type, name.written);
        if (key !== null && !nameKeys.some((k) => k.id === name.tag && k.key === key)) nameKeys.push({ id: name.tag, key });
    }
    const counts: QuestionCounts = {
        readings: asked.readings, masked: tagged.length, ...counted, takenHeld: asked.taken,
        vocabularyEntries: input.vocabulary?.entries.size ?? 0, vocabularyKeys: input.vocabulary?.keys.size ?? 0, vocabularyIds: input.vocabulary?.ids.size ?? 0,
    };
    return {
        masked, namespace, anchors, nameKeys, dictionary: { tier3, forms: [...forms] }, counts,
        // Made where it is read: a tool's words and a filter's value are stamped nowhere, and the digest of a summary at its bounds takes milliseconds.
        get maskedBy(): MaskedBy {
            return {
                ...maskedBy(deps.ner.identity, null, deps.windowPlan, deps.rootGeneration, deps.registryGeneration ?? null, deps.profile ?? DEFAULT_PROFILE),
                question: { rules: QUESTION_RULES, summary: summaryDigest(input.vocabulary) },
            };
        },
    };
}

/** What the reconciliation decided: the readings kept, every span's outcome, and the counts of its rules. */
type Decision = {
    readonly readings: number;
    readonly kept: readonly Planned[];
    readonly decided: Array<Omit<QuestionReading, 'start' | 'end'> & { readonly start: number; readonly end: number }>;
    readonly counted: Pick<QuestionCounts, 'droppedValueWords' | 'droppedSurface' | 'keptHeld' | 'keptSplit' | 'keptNested'>;
};

/** The reconciliation: each tag decided once, over every span that would take it. */
async function reconcile(plan: MaskPlan, deps: MaskDeps, vocabulary: QuestionVocabulary | null, scan: Scan, signal: AbortSignal): Promise<Decision> {
    const { escaped, planned: readings, savedTypes, resolved } = plan;
    const surfaceOf = (span: { readonly start: number; readonly end: number }) => unescapeLiterals(escaped.slice(span.start, span.end));
    const decided: Decision['decided'] = [];
    const groups = groupsOf(readings, savedTypes, deps);
    const floorAt = (span: { readonly start: number; readonly end: number; readonly category?: string }) => (isCategory(span.category) && FLOOR.has(span.category))
        || resolved.readings.some((r) => r.on && isCategory(r.category) && FLOOR.has(r.category) && r.start < span.end && span.start < r.end);
    const verdicts = new Map(groups.map((group) => [group, group.members.map((p) => verdictOf(p, group, vocabulary, surfaceOf(p.span), floorAt, deps))]));
    const droppable = (vs: readonly Verdict[]) => vs.every((v) => v === 'dropped_value_words' || v === 'dropped_surface');
    // A group whose drop would leave in clear, in the run the drop joins, the writing of a name the question tags, the stores hold or the
    // registry knows, or of a value it keeps or of the floor, stays masked (exposes): decided to a fixpoint in rounds, each only keeping more
    // masked, so it ends. After the first, a round reads only the groups a group kept in the round before reaches: keeping adds identities
    // and values and takes windows away, so no other verdict can change, and a chain costs a reading a group. The work yields to the budget's
    // timer every YIELD_STEPS steps: a budget run out while reconciling is deadline_passed.
    const dropping = new Set(groups.filter((g) => droppable(verdicts.get(g)!)));
    const nested = new Set<Group>();
    const tagged = new Set<string>();
    const keptValues = new Set<string>();
    const tags = spanIndex(escaped.length);
    const keep = (g: Group) => {
        tagged.add(g.key);
        if (!g.key.startsWith('name|')) for (const p of g.members) keptValues.add(valueKey(surfaceOf(p.span)));
        for (const p of g.members) tags.add(p.span);
    };
    for (const g of groups) if (!dropping.has(g)) keep(g);
    const over = readingsOver([...dropping], resolved, surfaceOf);
    const reach = new Map<string, Set<Group>>();
    let round = [...dropping];
    let yielded = scan.steps();
    while (round.length > 0) {
        const exposed: Group[] = [];
        for (const g of round) {
            if (scan.steps() - yielded >= YIELD_STEPS) {
                await new Promise((resolve) => setImmediate(resolve));
                signal.throwIfAborted();
                yielded = scan.steps();
            }
            const reached = (key: string) => {
                let set = reach.get(key);
                if (set === undefined) reach.set(key, set = new Set());
                set.add(g);
            };
            if (exposes(g, escaped, tags, over.get(g)!, tagged, keptValues, vocabulary, deps, scan, reached)) exposed.push(g);
        }
        for (const g of exposed) {
            dropping.delete(g);
            nested.add(g);
            keep(g);
        }
        const next = new Set<Group>();
        for (const g of exposed) {
            const keys = g.key.startsWith('name|') ? [`id:${g.id!}`] : g.members.map((p) => `value:${valueKey(surfaceOf(p.span))}`);
            for (const key of keys) for (const h of reach.get(key) ?? []) if (dropping.has(h)) next.add(h);
        }
        round = [...next];
    }
    signal.throwIfAborted();
    let droppedValueWords = 0;
    let droppedSurface = 0;
    let keptHeld = 0;
    let keptSplit = 0;
    let keptNested = 0;
    const dropped = new Set<Planned>();
    for (const group of groups) {
        const vs = verdicts.get(group)!;
        if (dropping.has(group)) {
            group.members.forEach((p, i) => {
                dropped.add(p);
                if (vs[i] === 'dropped_value_words') droppedValueWords++;
                else droppedSurface++;
                decided.push({ start: p.span.start, end: p.span.end, type: p.span.type, ...(p.span.category === undefined ? {} : { category: p.span.category }), outcome: vs[i]! });
            });
            continue;
        }
        if (nested.has(group)) keptNested++;
        else if (vs.some((v) => v === 'dropped_value_words' || v === 'dropped_surface')) keptSplit++;
        if (vs.includes('kept_held')) keptHeld++;
        group.members.forEach((p, i) => {
            const v = vs[i]!;
            const outcome = nested.has(group) ? 'kept_nested' : v === 'dropped_value_words' || v === 'dropped_surface' ? 'kept_split' : v === 'masked' ? 'masked' : v;
            decided.push({ start: p.span.start, end: p.span.end, type: p.span.type, ...(p.span.category === undefined ? {} : { category: p.span.category }), outcome });
        });
    }
    const kept = readings.filter((p) => !dropped.has(p));
    return { readings: readings.length, kept, decided, counted: { droppedValueWords, droppedSurface, keptHeld, keptSplit, keptNested } };
}

/**
 * What the scan of a question reads, once a question: its words on the fold (fold.ts, foldText), each with where it starts and ends in the
 * text, so that a clear run's words are found by their offsets and cut at its edges; the identities a writing names under each name type,
 * each looked up once; and the steps the reconciliation takes, which its lessons count.
 */
type Scan = {
    readonly starts: Int32Array;
    readonly ends: Int32Array;
    readonly namesOf: (writing: string) => readonly string[];
    readonly step: () => void;
    readonly steps: () => number;
};

function scanOf(escaped: string, deps: MaskDeps): Scan {
    const view = foldText(escaped, true);
    const starts: number[] = [];
    const ends: number[] = [];
    for (const m of view.text.matchAll(NESTED_WORD)) {
        const back = unfolded(view, m.index!, m.index! + m[0].length);
        starts.push(back.start);
        ends.push(back.end);
    }
    const writings = new Map<string, readonly string[]>();
    const ids = new Map<string, string>();
    let steps = 0;
    return {
        starts: Int32Array.from(starts),
        ends: Int32Array.from(ends),
        namesOf(writing) {
            let names = writings.get(writing);
            if (names === undefined) {
                const found = new Set<string>();
                for (const type of NAME_TYPES) {
                    const canonical = canonicalName(writing, type);
                    if (canonical === '') continue;
                    let id = ids.get(canonical);
                    if (id === undefined) {
                        id = identify(deps.keys, 'PERSON', canonical).id;
                        ids.set(canonical, id);
                    }
                    found.add(id);
                }
                names = [...found];
                writings.set(writing, names);
            }
            return names;
        },
        step() {
            steps += 1;
        },
        steps: () => steps,
    };
}

/** The steps of the reconciliation between two yields to the budget's timer: a few milliseconds of the masker's thread. */
const YIELD_STEPS = 2048;

/** The first index whose value is above `at`, in values sorted from the lowest: where the words that end after an offset start. */
function firstAbove(values: ArrayLike<number>, at: number): number {
    let lo = 0;
    let hi = values.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (values[mid]! > at) hi = mid;
        else lo = mid + 1;
    }
    return lo;
}

/** The first index whose value is `at` or above, in values sorted from the lowest: where the words that start at an offset or after it start. */
function firstFrom(values: ArrayLike<number>, at: number): number {
    let lo = 0;
    let hi = values.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (values[mid]! >= at) hi = mid;
        else lo = mid + 1;
    }
    return lo;
}

/** The tags that stay, sorted by their starts: no two overlap, the kept readings being the plan's, so that their ends are sorted as their starts are. */
type SpanIndex = {
    readonly add: (span: { readonly start: number; readonly end: number }) => void;
    /** The clear run around a span no tag overlaps: from the end of the last tag before it to the start of the first tag after it. */
    readonly around: (span: { readonly start: number; readonly end: number }) => { readonly from: number; readonly to: number };
};

function spanIndex(length: number): SpanIndex {
    const starts: number[] = [];
    const ends: number[] = [];
    return {
        add(span) {
            const at = firstFrom(starts, span.start);
            starts.splice(at, 0, span.start);
            ends.splice(at, 0, span.end);
        },
        around(span) {
            const before = firstAbove(ends, span.start);
            const after = firstFrom(starts, span.end);
            return { from: before > 0 ? ends[before - 1]! : 0, to: after < starts.length ? starts[after]! : length };
        },
    };
}

/**
 * For each group, what the readings over its spans say -- a winner or a loser, decided on or off, the URLs' own text's too, but a reading of
 * one of its own spans --: whether one is of the floor, and the keys of the values that those that are no name's write (valueKey). Read
 * once a question, the readings and the spans swept together in their order.
 */
function readingsOver(groups: readonly Group[], resolved: MaskPlan['resolved'],
    surfaceOf: (s: { readonly start: number; readonly end: number }) => string): Map<Group, ReadingsOver> {
    const out = new Map<Group, { floor: boolean; readonly values: string[] }>(groups.map((g) => [g, { floor: false, values: [] }]));
    const readings = [...resolved.readings, ...resolved.urlReleased].sort((a, b) => a.start - b.start);
    const members = groups.flatMap((g) => g.members.map((p) => ({ g, span: p.span }))).sort((a, b) => a.span.start - b.span.start);
    let next = 0;
    let open: typeof readings = [];
    for (const { g, span } of members) {
        while (next < readings.length && readings[next]!.start < span.end) open.push(readings[next++]!);
        open = open.filter((r) => r.end > span.start);
        const said = out.get(g)!;
        for (const r of open) {
            if (r.start === span.start && r.end === span.end) continue;
            if (isCategory(r.category) && FLOOR.has(r.category)) said.floor = true;
            else if (!isNameReading(r.category)) said.values.push(valueKey(surfaceOf(r)));
        }
    }
    return out;
}

type ReadingsOver = { readonly floor: boolean; readonly values: readonly string[] };

/** A value's writing as the ingest compares two writings of one text (spans.ts, textKeys): NFKC, lower case, every run of white space one space. */
const valueKey = (value: string): string => value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();

/**
 * The digest of the summary a question was read against: SHA-256 of its three lists in their order, each name's id with its type, 'none' where none
 * came. The stamp names it, so that what decided a question's tags can be told afterwards.
 */
function summaryDigest(vocabulary: QuestionVocabulary | null): string {
    if (vocabulary === null) return 'none';
    const hash = createHash('sha256');
    const { entries, keys, ids, names } = vocabulary;
    for (const [name, list] of Object.entries({ entries: [...entries], keys: [...keys], ids: Array.from(ids, (id) => (names?.types.has(id) === true ? `${id} ${names.types.get(id)!}` : id)) })) {
        hash.update(`${name} ${list.length}\n${[...list, ''].join('\n')}`);
    }
    return `sha256:${hash.digest('hex')}`;
}

/** A Tier 1 or 2 tag of the strict grammar: an anchor. */
const TIER12 = /^\[(?:PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]$/u;

/** The most words a name the scan looks up inside a dropped stretch holds: the ingest's own bound inside a released reading (spans.ts). */
const NESTED_WORDS_MOST = 16;
const NESTED_WORD = /[\p{L}\p{M}\p{N}]+/gu;

/**
 * Whether dropping a group would show, in the run the drop joins, a writing kept masked: 1 to NESTED_WORDS_MOST words read as another name
 * the question tags, the stores hold or the registry knows, or as a kept value; or a reading over a span of the floor or of a kept value.
 * What it reads is `reached`, so that the fixpoint reads the group again when one of them is kept.
 */
function exposes(group: Group, escaped: string, tags: SpanIndex, over: ReadingsOver, tagged: ReadonlySet<string>, keptValues: ReadonlySet<string>,
    vocabulary: QuestionVocabulary | null, deps: MaskDeps, scan: Scan, reached: (key: string) => void): boolean {
    scan.step();
    if (over.floor) return true;
    const masked = (id: string) => id !== group.id && (tagged.has(`name|${id}`) || vocabulary?.ids.has(id) === true || deps.knownTypes?.has(id) === true);
    for (const p of group.members) {
        // The clear run around the span, and its words: those that overlap it, the first and the last cut at its edges.
        const { from, to } = tags.around(p.span);
        const lo = firstAbove(scan.ends, from);
        const hi = firstFrom(scan.starts, to);
        const firstIn = Math.max(lo, firstAbove(scan.ends, p.span.start));
        const lastIn = Math.min(hi, firstFrom(scan.starts, p.span.end)) - 1;
        if (firstIn > lastIn) continue;
        for (let first = Math.max(lo, firstIn - NESTED_WORDS_MOST + 1); first <= lastIn; first++) {
            const start = Math.max(scan.starts[first]!, from);
            for (let last = Math.max(first, firstIn); last < Math.min(hi, first + NESTED_WORDS_MOST); last++) {
                scan.step();
                const writing = unescapeLiterals(escaped.slice(start, Math.min(scan.ends[last]!, to)));
                const key = valueKey(writing);
                reached(`value:${key}`);
                if (keptValues.has(key)) return true;
                for (const id of scan.namesOf(writing)) {
                    reached(`id:${id}`);
                    if (masked(id)) return true;
                }
            }
        }
    }
    for (const key of over.values) {
        reached(`value:${key}`);
        if (keptValues.has(key)) return true;
    }
    return false;
}

/** Each tag the kept readings would take, with its spans: a name's identity once over its canonicals' class, a Tier 3 value by type and value. */
function groupsOf(readings: readonly Planned[], savedTypes: ReadonlyMap<string, NameType>, deps: MaskDeps): Group[] {
    const groups = new Map<string, { key: string; members: Planned[]; id?: string }>();
    for (const p of readings) {
        let key: string;
        let id: string | undefined;
        if (p.redact === true) key = `redacted|${p.span.start}`;
        else if (p.span.type === 'CARD') key = `card|${p.span.start}`;
        else if (VALUE_TYPES.has(p.span.type) || p.span.type === 'ADDRESS') key = `${p.span.type}|${p.value}`;
        else {
            const type = isName(p.span.type) ? savedTypes.get(p.canonical!)! : p.span.type;
            const identity = identify(deps.keys, type as Identity['type'], p.canonical!);
            id = identity.id;
            key = `${identity.class}|${identity.id}`;
        }
        const group = groups.get(key) ?? { key, members: [], ...(id === undefined ? {} : { id }) };
        group.members.push(p);
        groups.set(key, group);
    }
    return [...groups.values()];
}

type Verdict = 'dropped_value_words' | 'dropped_surface' | 'kept_held' | 'kept_floor' | 'kept_unshown' | 'masked';

/** One span's verdict under the reconciliation's rules; 'masked' where there is no vocabulary to read. */
function verdictOf(p: Planned, group: Group, vocabulary: QuestionVocabulary | null, surface: string,
    floorAt: (span: { readonly start: number; readonly end: number; readonly category?: string }) => boolean, deps: MaskDeps): Verdict {
    if (vocabulary === null) return 'masked';
    if (p.redact === true || p.span.type === 'CARD' || floorAt(p.span)) return 'kept_floor';
    // Rule 1: an amount with no number, every word of which the stores show ("donations", "expense categories"). Never an age, a date of
    // birth or a personal date: in words ("the fifth of May", "her late forties") they hold no number as the masker reads one, while each of
    // their common words stands somewhere in the stores; they drop by rule 2 alone. A word the vocabulary reads as no word (a circled or a
    // parenthesized letter) is a word no store shows: the value stays masked.
    if (p.span.type === 'AMOUNT' && p.span.category === 'amount' && !holdsANumber(surface)) {
        const words = vocabularyWords(surface);
        if (holdsAnUnreadWord(surface)) return 'kept_unshown';
        return words.length > 0 && words.every((w) => shown(vocabulary, deps, w)) ? 'dropped_value_words' : 'kept_unshown';
    }
    // Rule 2: the stores do not hold its tag, and show its whole surface in clear. A name the registry knows is held, whatever the summary's
    // ids say; and where the ids stand at their bound, any Tier 1 or 2 tag may be among those cut, so none is dropped.
    if (group.id !== undefined) {
        if (vocabulary.ids.has(group.id)) return 'kept_held';
        if (group.key.startsWith('name|') && deps.knownTypes?.has(group.id) === true) return 'kept_held';
        if (vocabulary.ids.size >= VOCABULARY_MOST_IDS) return 'kept_held';
    }
    return shown(vocabulary, deps, surface) ? 'dropped_surface' : 'kept_unshown';
}

/** Whether the stores show a surface whole: its phrase's entry, under the project's key, is in the summary. An entry made otherwise finds nothing. */
function shown(vocabulary: QuestionVocabulary, deps: MaskDeps, surface: string): boolean {
    const key = surfaceKey(surface);
    return key !== null && vocabulary.entries.has(entryOf(deps.keys, key));
}

/** Whether a value holds, outside the words the vocabulary reads, a code point NFKC writes with a letter or a digit: a word the stores never show. */
function holdsAnUnreadWord(surface: string): boolean {
    for (const point of surface.replace(NESTED_WORD, ' ')) if (/[\p{L}\p{N}]/u.test(point.normalize('NFKC'))) return true;
    return false;
}
