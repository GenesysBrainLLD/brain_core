// A name's keys, by which a question reaches a class whose documents wrote its name in another form: each an HMAC under K_lookup of the
// generation and a text, so that the core holds equalities, never a word, and no key outlives its generation. A class publishes what its
// names write: a person's surname -- its last written word, a hyphened one whole, after a first name or initials alone --, with its first
// initial and with all its initials; a body's letters, where every form writes them, which reach its long name where a document defines
// them so and the step holds the two as one (documents.ts), never a long name's initials. A key two classes give or claim reaches neither.
// Every class publishes CLASS_KEYS keys, those its names give first, the rest keys no question sends, each named by the class's root, so
// that its rows tell nothing of what its names write, and each of its nodes' own. A question's name sends one key, of its own construction
// on every path: of what it writes alone -- its initials, all of them, with its surname; a surname alone; a body's letters --, else its
// node's own, which a class publishes as it does the others; a key that meets no class, its tag a node, is a short text's.

import { createHmac } from 'node:crypto';
import { COMMON_FIRST_NAMES } from '../detectors/words.ts';
import type { TagKeys } from '../tags/keys.ts';
import { GENERATIONAL_SUFFIXES, TITLES } from '../tags/lexicon.ts';
import { nameWords } from '../tags/mentionLookup.ts';
import { canonicalName, joinedAtLineEnds, keptAtLineEnds } from '../tags/normalize.ts';
import { Units, mergeSorted, paced, type Work } from '../../../../packages/identity-classes/src/paced.ts';
import type { NameKeyRow } from '../../../../packages/masker-wire/src/index.ts';

/** The keys every class publishes: the most one name gives, a person's surname with its first initial, with all its initials, and alone. */
export const CLASS_KEYS = 3;

/** A node as the keys read it: its id, the type its mentions were read under, and its shape (shapeOf). */
type KeyedNode = { readonly id: string; readonly type: string; readonly shape: number };

const BODIES: Readonly<Record<string, string>> = { ORGANIZATION: 'O', LOCATION: 'L' };

const words = (c: string): string[] => c.split(' ').filter((w) => w !== '');
const first = (w: string): string => String.fromCodePoint(w.codePointAt(0)!);
const codePoints = (w: string): number => [...w].length;

/** A surface's letters and digits, as the canonical folds them: its other characters, its case and its marks aside. */
const lettersOf = (surface: string): string => surface.normalize('NFKC').toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');

/** The most letters a body's short form writes as one word, and the most a key of its letters holds. */
const LETTERS_MOST = 8;

/** A body's short form: one word of two to eight letters, or words of one letter each. */
export const isShort = (ws: readonly string[]): boolean =>
    (ws.length === 1 && codePoints(ws[0]!) >= 2 && codePoints(ws[0]!) <= LETTERS_MOST) || (ws.length >= 2 && ws.every((w) => codePoints(w) === 1));

/** A form's written words: what its spaces part, each with a letter or a digit. */
const writtenWords = (form: string): string[] => form.split(/\s+/u).filter((t) => lettersOf(t) !== '');

/** How many canonical words a form's surname holds: those its last written word gives, a suffix aside; 1 with none. */
function surnameWords(form: string): number {
    const ws = writtenWords(form);
    let i = ws.length - 1;
    while (i > 0 && GENERATIONAL_SUFFIXES.includes(lettersOf(ws[i]!))) i -= 1;
    return i >= 0 ? words(canonicalName(ws[i]!, 'PERSON')).length : 1;
}

/** How many words a form writes between its first word and its last, titles and suffixes aside, that are more than an initial. */
function middleWords(form: string): number {
    const ws = writtenWords(form);
    let [i, j] = [0, ws.length - 1];
    while (i < j && TITLES.includes(lettersOf(ws[i]!))) i += 1;
    while (j > i && GENERATIONAL_SUFFIXES.includes(lettersOf(ws[j]!))) j -= 1;
    return ws.slice(i + 1, j).filter((w) => codePoints(lettersOf(w)) > 1).length;
}

/**
 * What a name's forms tell its keys, one number and no word: of a person, its surname's words, the most its forms give, 0 where a form writes a
 * comma or a word between its first and its surname; of a body, 1 where every form writes its letters as they are. Each form read once, a unit
 * a code unit, a checkpoint at each: the step's state keeps it (step.ts), so that an operation's keys are a step's.
 */
export function* shapeWork(canonical: string, type: string, forms: readonly string[], units: Units): Work<number> {
    if (type === 'PERSON') {
        let [most, middle] = [1, false];
        for (const written of forms) {
            if (units.spent(written.length)) yield;
            // A form a line's break parts reads as the masking read it: joined where its joined writing is the name's, else a compound's
            // hyphen with no break after it (tags/normalize.ts).
            const joined = joinedAtLineEnds(written);
            const form = joined !== null && canonicalName(joined, 'PERSON') === canonical ? joined : keptAtLineEnds(written);
            if (form.includes(',')) return 0;
            most = Math.max(most, surnameWords(form));
            middle ||= middleWords(form) > 0;
        }
        const all = nameWords(canonical);
        const given = all.slice(0, Math.max(0, all.length - most));
        return (forms.length > 0 ? middle : given.slice(1).some((w) => codePoints(w) > 1)) ? 0 : most;
    }
    if (BODIES[type] === undefined || forms.length === 0) return 0;
    const letters = words(canonical).join('');
    for (const form of forms) {
        if (units.spent(form.length)) yield;
        if (lettersOf(form) !== letters) return 0;
    }
    return 1;
}

/** A name's shape (shapeWork) read at once: a question's own names, bounded by its text, and an answer's. */
export function shapeOf(canonical: string, type: string, forms: readonly string[]): number {
    const work = shapeWork(canonical, type, forms, new Units());
    for (let step = work.next(); ; step = work.next()) if (step.done === true) return step.value;
}

/** What a name writes, as the keys read it: a person's initials and surname, or surname alone; a body's letters. */
type Written =
    | { readonly kind: 'full' | 'initial'; readonly initials: readonly string[]; readonly surname: string }
    | { readonly kind: 'surname'; readonly surname: string } | { readonly kind: 'letters'; readonly type: string; readonly letters: string } | null;

/** A canonical under its type and its shape, as the keys read it: a bare word a surname unless a common first name; a body's letters as written. */
function written(canonical: string, type: string, shape: number): Written {
    if (type === 'PERSON') {
        if (shape === 0) return null;
        const all = nameWords(canonical);
        const k = Math.min(all.length, shape);
        const [given, surname] = [all.slice(0, all.length - k), all.slice(all.length - k).join(' ')];
        if (all.length === 0 || codePoints(surname) < 2) return null;
        if (given.length === 0) return TITLES.includes(canonical.split(' ')[0]!) || k > 1 || !COMMON_FIRST_NAMES.has(surname) ? { kind: 'surname', surname } : null;
        return { kind: codePoints(given[0]!) === 1 ? 'initial' : 'full', initials: given.map(first), surname };
    }
    const t = BODIES[type];
    if (t === undefined) return null;
    const all = words(canonical);
    return isShort(all) && all.length <= LETTERS_MOST && shape === 1 ? { kind: 'letters', type: t, letters: all.join('') } : null;
}

/** The texts of the keys a class's name gives, of its canonical under its type and its shape: what it writes, and what its full form implies. */
export function publishedTexts(canonical: string, type: string, shape: number): string[] {
    const w = written(canonical, type, shape);
    if (w === null) return [];
    switch (w.kind) {
        case 'full': case 'initial': return [...new Set([`P|s|${w.surname}`, `P|i|${w.initials[0]}|${w.surname}`, `P|i|${w.initials.join(' ')}|${w.surname}`])];
        case 'surname': return [`P|s|${w.surname}`];
        case 'letters': return [`${w.type}|a|${w.letters}`];
    }
}

/** A name's own text, of its id: every class publishes it for each of its nodes (publishedNames), a question's name sends it where it writes no other. */
export const ownText = (id: string): string => `I|${id}`;

/**
 * The text of the one key a question's name sends, of its id, its canonical under its type and its forms: what it writes alone, else its
 * own (ownText); null of a type no key reads.
 */
export function askedText(id: string, canonical: string, type: string, forms: readonly string[]): string | null {
    if (type !== 'PERSON' && BODIES[type] === undefined) return null;
    const w = written(canonical, type, shapeOf(canonical, type, forms));
    if (w === null) return ownText(id);
    switch (w.kind) {
        case 'full': return ownText(id);
        case 'initial': return `P|i|${w.initials.join(' ')}|${w.surname}`;
        case 'surname': return `P|s|${w.surname}`;
        case 'letters': return `${w.type}|a|${w.letters}`;
    }
}

/** A key as the core holds it: nk1_ and 64 lowercase hex, the HMAC of the generation it is published or read at and of its text. */
export const nameKey = (keys: TagKeys, generation: number, text: string): string =>
    `nk1_${createHmac('sha256', keys.lookup).update(`${generation}|${text}`, 'utf8').digest('hex')}`;

/** The one key a question's name sends under `generation`, of its id, its canonical under its type and its forms (askedText); null of a type no key reads. */
export function askedKey(keys: TagKeys, generation: number, id: string, canonical: string, type: string, forms: readonly string[]): string | null {
    const text = askedText(id, canonical, type, forms);
    return text === null ? null : nameKey(keys, generation, text);
}

/** The steps a person's claims take, and a long body's walk of its initials, for each person or body a publication reads: past what names
 * take, a project dense with letters at the step's most names among them; past them every class's surnames, or letters, are claimed. */
export const CLAIM_STEPS = 32;
export const WALK_STEPS = 64;

/** What a walk's step claims where it reaches nothing: a text no class gives, held apart, so that every try makes one claim. */
export const SINK = '\u0000';

// The surnames a person's name claims of those a class gives: each run of its own words a surname given, alone, after the first and after
// all the initials of its other words, whatever its order and its hyphens, but a common first name written alone, which the keys read as
// none. A key another class claims reaches neither: a question may mean either (a homonym, a second given name, a surname written first, a
// half of a hyphened one). In `steps` steps exactly, a person's words read in one, each run in one, the steps left passing as a run does, so
// that its steps and checkpoints follow the count of persons alone; `claim` takes each text claimed with its root. Whether all were read.
function* claimedWork(persons: ReadonlyArray<readonly [string, string]>, surnames: ReadonlySet<string>, steps: number,
    claim: (text: string, root: string) => void, units: Units): Work<boolean> {
    let [read, all, i, j, run] = [0, null as string[] | null, 0, 0, ''];
    for (let step = 0; step < steps; step++) {
        if (units.spent(1)) yield;
        if (read === persons.length) {
            surnames.has(`${run} ${step}`);
            continue;
        }
        const [root, canonical] = persons[read]!;
        if (all === null) {
            all = nameWords(canonical);
            [i, j, run] = [0, 0, ''];
            if (all.length === 1 && !TITLES.includes(canonical.split(' ')[0]!) && COMMON_FIRST_NAMES.has(all[0]!)) all = [];
        } else if (i < all.length) {
            run = j === i ? all[i]! : `${run} ${all[j]!}`;
            if (surnames.has(run)) {
                const outside = [...all.slice(0, i), ...all.slice(j + 1)].map(first);
                claim(`P|s|${run}`, root);
                if (outside.length > 0) {
                    claim(`P|i|${outside[0]}|${run}`, root);
                    claim(`P|i|${outside.join(' ')}|${run}`, root);
                }
            }
            [i, j] = j + 1 < all.length ? [i, j + 1] : [i + 1, i + 1];
        } else {
            [read, all] = [read + 1, null];
        }
    }
    return read === persons.length;
}

/**
 * The letters each long body's initials spell, any of them left out: every body's LETTERS_MOST prefixes laid, its letters' then fillers of
 * its own; then WALK_STEPS steps a body, each long body's initials walked, a prefix once at its earliest place, each try with a claim and a
 * place in a queue, SINK's and a spill's where it reaches nothing; past them, the walk again, reaching nothing. Whether all were walked.
 */
function* spelledWork(bodies: ReadonlyArray<readonly [string, readonly string[], readonly string[]]>, claim: (prefix: string, root: string) => void,
    units: Units): Work<boolean> {
    const prefixes = new Set<string>();
    for (const [b, [, letters]] of bodies.entries()) {
        for (let k = 0; k < LETTERS_MOST; k++) {
            if (units.spent(1)) yield;
            prefixes.add(k < letters.length ? letters.slice(0, k + 1).join('') : `\u0000${b}|${k}`);
        }
    }
    const longs = bodies.filter(([, , initials]) => initials.length > 0);
    // With no long body, the walk again is of the bodies' letters, or of a letter no body writes.
    const walks = longs.length > 0 ? longs : bodies.map(([root, letters]) => [root, letters, letters.length > 0 ? letters : [SINK]] as const);
    let [walked, queue, at, next, tried] = [0, [['', 0]] as Array<readonly [string, number]>, 0, 0, new Set<string>()];
    const spill: Array<readonly [string, number]> = [];
    for (let step = 0; step < WALK_STEPS * bodies.length; step++) {
        if (units.spent(1)) yield;
        const [root, , initials] = walks[walked % walks.length]!;
        if (next < initials.length) {
            const c = initials[next]!;
            next += 1;
            const prefix = queue[at]![0] + c;
            const [known, seen] = [prefixes.has(prefix), tried.has(c)];
            const fresh = known && !seen && walked < longs.length;
            tried.add(c);
            claim(fresh ? prefix : SINK, root);
            (fresh ? queue : spill).push([prefix, next]);
            spill.length = 0;
        } else if (at + 1 < queue.length) {
            [at, next, tried] = [at + 1, queue[at + 1]![1], new Set()];
        } else {
            [walked, queue, at, next, tried] = [walked + 1, [['', 0]], 0, 0, new Set()];
        }
    }
    return walked >= longs.length;
}

/** A key as its holders are counted: an organization's and a place's alike, so that letters two types' names give reach neither. */
const untyped = (text: string): string => text.replace(/^[OL]\|/u, 'B|');

/** Which of a class's keys it publishes first: a surname alone, a body's letters, a surname with one initial, then one with all its initials. */
const RANK: ReadonlyArray<(text: string) => boolean> = [
    (t) => t.startsWith('P|s|'), (t) => /^[OL]\|a\|/u.test(t), (t) => /^P\|i\|[^ |]+\|/u.test(t), (t) => t.startsWith('P|i|'),
];
const rankOf = (text: string): number => {
    const r = RANK.findIndex((holds) => holds(text));
    return r === -1 ? RANK.length : r;
};

/**
 * The keys `generation` publishes of the nodes present, by their classes' roots, as the head of this file says: each class's CLASS_KEYS,
 * its texts by RANK then keys no question sends, and each node's own (ownText), every one named by its root. Sorted; paced every PACE_UNITS
 * of steps counted by the nodes, their types and their classes alone, so that its passes and its yields follow nothing its names write.
 */
export async function publishedNames(keys: TagKeys, generation: number, nodes: Iterable<KeyedNode>, canonicals: ReadonlyMap<string, string>,
    rootOf: (id: string) => string, pace: () => Promise<void> = async () => {}): Promise<NameKeyRow[]> {
    const units = new Units();
    // Each node's CLASS_KEYS slots, by its class's root: the texts its names give, then fillers of its own that no other node gives and no
    // class publishes, so that every node takes as many slots whatever its names write; each text held by the roots of the classes that
    // give it, an organization's and a place's alike, then by those whose names claim it.
    const slots = new Map<string, string[]>();
    const holders = new Map<string, Set<string>>();
    const persons: Array<readonly [string, string]> = [];
    const bodies: Array<readonly [string, readonly string[], readonly string[]]> = [];
    const surnames = new Set<string>();
    const owned: Array<readonly [string, string]> = [];
    for (const n of nodes) {
        if (units.spent(1)) await pace();
        const root = rootOf(n.id);
        owned.push([n.id, root]);
        const canonical = canonicals.get(n.id) ?? '';
        const given = canonical === '' ? [] : publishedTexts(canonical, n.type, n.shape);
        const own = slots.get(root) ?? [];
        slots.set(root, own);
        for (let k = 0; k < CLASS_KEYS; k++) {
            const text = given[k] ?? `F|${n.id}|${k}`;
            own.push(text);
            const held = holders.get(untyped(text));
            if (held === undefined) holders.set(untyped(text), new Set([root]));
            else held.add(root);
        }
        if (n.type === 'PERSON') {
            persons.push([root, canonical]);
            if (given[0]?.startsWith('P|s|') === true) surnames.add(given[0].slice(4));
        } else if (BODIES[n.type] !== undefined) {
            const ws = words(canonical);
            const initials = ws.map(first);
            bodies.push([root, /^[OL]\|a\|/u.test(given[0] ?? '') ? [...given[0]!.slice(4)] : [], ws.length >= 2 && !isShort(ws) ? initials : []]);
        }
    }
    // A walk's claim of nothing reads a holder as one of a text does.
    holders.set(`B|a|${SINK}`, new Set());
    const read = await paced(claimedWork(persons, surnames, CLAIM_STEPS * persons.length, (text, root) => holders.get(text)?.add(root), units), pace);
    const walked = await paced(spelledWork(bodies, (prefix, root) => holders.get(`B|a|${prefix}`)?.add(root), units), pace);
    // Past their steps, no class's surnames, or no class's letters, are its own: a person or a long body unread could be the one asked.
    const open = (text: string): boolean => holders.get(untyped(text))!.size === 1 && !text.startsWith('F|') && (read || !text.startsWith('P|'))
        && (walked || !/^[OL]\|a\|/u.test(text));
    const out: NameKeyRow[] = [];
    for (const [root, own] of slots) {
        const first = [...new Set(own)].sort((x, y) => Number(!open(x)) - Number(!open(y)) || rankOf(x) - rankOf(y) || (x < y ? -1 : x > y ? 1 : 0));
        for (let slot = 0; slot < CLASS_KEYS; slot++) {
            const text = first[slot] !== undefined && open(first[slot]!) ? first[slot]! : `X|${root}|${slot}`;
            out.push({ key: nameKey(keys, generation, text), entity: root });
        }
        if (units.spent(own.length)) await pace();
    }
    for (const [id, root] of owned) {
        out.push({ key: nameKey(keys, generation, ownText(id)), entity: root });
        if (units.spent(1)) await pace();
    }
    return paced(mergeSorted(out, (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0), units), pace);
}
