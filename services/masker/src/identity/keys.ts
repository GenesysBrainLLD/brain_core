// The step's candidates, by equality keys alone (the judge decides an identity, a rule of strings only the page's coreference before it,
// under the vetoes):
// of a name's canonical, its words, function words and titles aside; its letters joined; the initials of its words and of every run of
// two words or more, with and without the function words; a person's surname. Each key is an HMAC under K_judge, so that the index the
// core keeps sealed holds equalities and never a word. Two names are candidates where they share the heaviest words, weighed by their
// rarity in the project, each name keeping its 12 heaviest partners; where one's letters are the other's initials, or the same letters;
// where they are persons of one surname; where a short form is the initials of a run of the other. A key past its cap is never dropped:
// each name keeps its 12 partners of most affinity through it.

import { FUNCTION_WORDS } from '../detectors/words.ts';
import type { NameType } from '../entities.ts';
import type { TagKeys } from '../tags/keys.ts';
import { TITLES } from '../tags/lexicon.ts';
import { nameWords } from '../tags/mentionLookup.ts';
import { Units, ascending, mergeSorted, type Work } from '../../../../packages/identity-classes/src/paced.ts';
import { judgeMac } from './archives.ts';

/** The candidates' bounds: a name's heaviest partners by words, the least share of rare words, a surname's names and a short form's expansions before a cap, the partners kept past one. */
export const CANDIDATE_BOUNDS = Object.freeze({ heaviest: 12, containment: 0.34, surnameNames: 40, shortFormExpansions: 20, partnersPastCap: 12 });

/** A name's equality keys: its words with whether each has two code points or more, and each other key, all HMACs. */
export type NodeKeys = {
    readonly words: ReadonlyArray<readonly [string, boolean]>;
    readonly letters: string | null;
    /** Its letters are a short form to match against initials: two to eight of them, and one word. */
    readonly acronym: boolean;
    readonly initials: readonly string[];
    readonly runs: readonly string[];
    readonly surname: string | null;
    /** Its letters as a short form to match against a run's initials: two to ten of them, one word or every word one letter. */
    readonly shortForm: string | null;
};

const codePoints = (text: string): number => [...text].length;
const initialsOf = (words: readonly string[]): string => words.map((w) => String.fromCodePoint(w.codePointAt(0)!)).join('');

/**
 * A name's keys, of its canonical: the canonical is lowercase, its punctuation spaces (docs/architecture/formats/tags.md, rule 9). A unit
 * of `units` each run of its words' initials and each key of one: a name of w words has w² runs.
 */
export function* keysOf(keys: TagKeys, canonical: string, units: Units = new Units()): Work<NodeKeys> {
    const all = canonical.split(' ').filter((w) => w !== '');
    const content = all.filter((w) => !FUNCTION_WORDS.has(w) && !TITLES.includes(w));
    const letters = all.join('');
    const mac = (kind: string, text: string) => judgeMac(keys, kind, text);
    const lists = all.length === content.length ? [all] : [all, content];
    const initials = new Set<string>();
    const runs = new Set<string>();
    for (const list of lists) {
        if (list.length >= 2) initials.add(initialsOf(list));
        // Each run's initials a slice of the list's, by where each word's initial starts in them.
        const [every, at] = [initialsOf(list), [0]];
        for (const w of list) at.push(at.at(-1)! + String.fromCodePoint(w.codePointAt(0)!).length);
        for (let i = 0; i < list.length; i++) {
            for (let j = i + 2; j <= list.length; j++) {
                runs.add(every.slice(at[i], at[j]));
                if (units.spent(1)) yield;
            }
        }
    }
    const runKeys: string[] = [];
    for (const r of runs) {
        runKeys.push(mac('letters', r));
        if (units.spent(1)) yield;
    }
    const person = nameWords(canonical);
    const surname = person.length === 0 ? null : person[person.length - 1]!;
    const n = codePoints(letters);
    return {
        words: [...new Set(content)].map((w) => [mac('word', w), codePoints(w) >= 2] as const).sort(([a], [b]) => (a < b ? -1 : 1)),
        letters: n === 0 ? null : mac('letters', letters),
        acronym: n >= 2 && n <= 8 && new Set(content).size === 1,
        initials: [...initials].map((i) => mac('letters', i)).sort(),
        runs: yield* mergeSorted(runKeys, ascending, units),
        surname: surname !== null && codePoints(surname) >= 2 ? mac('surname', surname) : null,
        shortForm: n >= 2 && n <= 10 && (all.length === 1 || all.every((w) => codePoints(w) === 1)) ? mac('letters', letters) : null,
    };
}

/**
 * A node as the candidates read it: its id, its type, its keys, the documents it stands in, and its rank, a string of the documents' text
 * alone, which orders two of its partners where their weight or their affinity ties, so that the ids, a store's own, choose none.
 */
export type CandidateNode = { readonly id: string; readonly type: NameType; readonly keys: NodeKeys; readonly documents: ReadonlySet<string>; readonly rank: string };

export const pairKey = (x: string, y: string): string => (x < y ? `${x}:${y}` : `${y}:${x}`);

/** The steps of the candidates' work between two of its paces: a member ranked against another, a key or a document of theirs read, a holder of a word read. */
export const PACE_STEPS = 4_096;

/** One of two nodes first: the smaller rank, then, two ranks alike, the smaller id. */
const before = (x: CandidateNode, y: CandidateNode): number => (x.rank < y.rank ? -1 : x.rank > y.rank ? 1 : x.id < y.id ? -1 : x.id > y.id ? 1 : 0);

/**
 * A name's words with their weights, the lightest first, `long` keeping those its keys mark long alone: each sum of a name's weights is
 * added in this order, never in the order of the words' keys, a store's own, whose sums differ in their last bits from one store to another.
 */
export function weighed(words: NodeKeys['words'], idf: ReadonlyMap<string, number>, long: boolean): Array<readonly [string, number]> {
    return words.filter(([, l]) => l || !long).map(([w]) => [w, idf.get(w)!] as const).sort(([, a], [, b]) => a - b);
}

/** The `k` first of `items` by `order`, without sorting them all: a group past its cap ranks each member's partners among its thousands. */
function first<T>(items: readonly T[], k: number, order: (a: T, b: T) => number): T[] {
    const kept: T[] = [];
    for (const item of items) {
        if (kept.length === k && order(item, kept[k - 1]!) >= 0) continue;
        let at = kept.length;
        while (at > 0 && order(item, kept[at - 1]!) < 0) at -= 1;
        kept.splice(at, 0, item);
        if (kept.length > k) kept.pop();
    }
    return kept;
}

/**
 * The candidate pairs of the nodes, each `a:b` with a < b. `pace` is awaited every PACE_STEPS steps of the work: on a key thousands of
 * names share it is the step's longest stretch, and the step yields there to the questions.
 */
export async function candidatesOf(nodes: readonly CandidateNode[], pace: () => Promise<void> = async () => {}): Promise<{ readonly pairs: ReadonlySet<string> }> {
    const ids = nodes.map((n) => n.id).sort();
    const of = new Map(nodes.map((n) => [n.id, n]));
    // Every loop counts its steps, the pace awaited once PACE_STEPS of them are counted; a loop over every entry tests the count itself, so
    // that it awaits nothing in between.
    let steps = 0;
    const stepped = async (n: number) => {
        steps += n;
        if (steps < PACE_STEPS) return;
        steps = 0;
        await pace();
    };
    const weight = new Map<string, number>();
    const add = (x: string, y: string, w: number) => {
        if (x === y) return;
        const k = pairKey(x, y);
        weight.set(k, Math.max(weight.get(k) ?? Number.NEGATIVE_INFINITY, w));
    };
    const index = async (keysOf: (n: CandidateNode) => Iterable<string>) => {
        const out = new Map<string, string[]>();
        for (const id of ids) {
            for (const k of new Set(keysOf(of.get(id)!))) {
                const holders = out.get(k);
                if (holders === undefined) out.set(k, [id]);
                else holders.push(id);
                if ((steps += 1) >= PACE_STEPS) await stepped(0);
            }
        }
        return out;
    };
    // Words, by their rarity: a pair shares a third of its lighter name's weight at least, and is weighed by how much of both it shares;
    // each sum is added in the order of its terms, never of the words' keys, a store's own (weighed).
    const byWord = await index((n) => n.keys.words.map(([w]) => w));
    const idf = new Map([...byWord].map(([w, holders]) => [w, Math.log(1 + ids.length / holders.length)]));
    const ascending = (n: CandidateNode, long: boolean) => weighed(n.keys.words, idf, long);
    const total = new Map<string, number>();
    for (const n of nodes) {
        total.set(n.id, ascending(n, false).reduce((s, [, x]) => s + x, 0) || 1);
        if ((steps += n.keys.words.length) >= PACE_STEPS) await stepped(0);
    }
    for (const id of ids) {
        const shared = new Map<string, number>();
        for (const [w, x] of ascending(of.get(id)!, true)) {
            const holders = byWord.get(w)!;
            for (const other of holders) if (other !== id) shared.set(other, (shared.get(other) ?? 0) + x);
            await stepped(holders.length);
        }
        const wi = total.get(id)!;
        for (const [other, s] of shared) {
            const wj = total.get(other)!;
            const containment = s / Math.min(wi, wj);
            if (containment >= CANDIDATE_BOUNDS.containment) add(id, other, containment * (s / Math.max(wi, wj)) ** 0.25);
        }
        if ((steps += shared.size) >= PACE_STEPS) await stepped(0);
    }
    const byInitials = await index((n) => n.keys.initials);
    const byLetters = await index((n) => (n.keys.letters === null ? [] : [n.keys.letters]));
    for (const id of ids) {
        const { keys } = of.get(id)!;
        if (keys.letters === null) continue;
        const initials = keys.acronym ? byInitials.get(keys.letters) ?? [] : [];
        for (const other of initials) add(id, other, 0.9);
        const same = byLetters.get(keys.letters)!;
        for (const other of same) add(id, other, 1);
        if ((steps += initials.length + same.length) >= PACE_STEPS) await stepped(0);
    }
    // Each name keeps its heaviest partners of these, at a tie the first by rank, and a pair stands where either of its names keeps it.
    const partners = new Map<string, Array<readonly [number, CandidateNode]>>(ids.map((id) => [id, []]));
    for (const [k, w] of weight) {
        const [x, y] = k.split(':') as [string, string];
        partners.get(x)!.push([w, of.get(y)!]);
        partners.get(y)!.push([w, of.get(x)!]);
        if ((steps += 1) >= PACE_STEPS) await stepped(0);
    }
    const pairs = new Set<string>();
    for (const [id, list] of partners) {
        for (const [, other] of first(list, CANDIDATE_BOUNDS.heaviest, ([w, x], [v, y]) => v - w || before(x, y))) pairs.add(pairKey(id, other.id));
        await stepped(list.length);
    }
    // A surname's persons and a short form's expansions: every pair under the cap; past it, each name's partners of most affinity, at a
    // tie the first by rank.
    const keySets = new Map<string, Set<string>>();
    for (const n of nodes) {
        const own = new Set(everyKey(n.keys));
        keySets.set(n.id, own);
        if ((steps += own.size) >= PACE_STEPS) await stepped(0);
    }
    const affinity = (x: CandidateNode, y: CandidateNode): readonly [number, number] => {
        const own = keySets.get(x.id)!;
        let keys = 0;
        for (const k of keySets.get(y.id)!) if (own.has(k)) keys += 1;
        const [few, many] = x.documents.size <= y.documents.size ? [x.documents, y.documents] : [y.documents, x.documents];
        let documents = 0;
        for (const d of few) if (many.has(d)) documents += 1;
        return [keys, documents];
    };
    const ranked = async (id: string, others: readonly string[]): Promise<string[]> => {
        const me = of.get(id)!;
        const scored: Array<readonly [CandidateNode, readonly [number, number]]> = [];
        for (const o of others) {
            if (o === id) continue;
            const other = of.get(o)!;
            scored.push([other, affinity(me, other)]);
            // An affinity's steps: the other's keys looked up, and the fewer of the two's documents walked through the other's.
            if ((steps += 1 + keySets.get(o)!.size + Math.min(me.documents.size, other.documents.size)) >= PACE_STEPS) await stepped(0);
        }
        return first(scored, CANDIDATE_BOUNDS.partnersPastCap, ([x, [k, d]], [y, [l, e]]) => l - k || e - d || before(x, y)).map(([n]) => n.id);
    };
    const bySurname = await index((n) => (n.type === 'PERSON' && n.keys.surname !== null ? [n.keys.surname] : []));
    for (const group of bySurname.values()) {
        if (group.length <= CANDIDATE_BOUNDS.surnameNames) {
            for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) pairs.add(pairKey(group[i]!, group[j]!));
            if ((steps += (group.length * (group.length - 1)) / 2) >= PACE_STEPS) await stepped(0);
            continue;
        }
        for (const id of group) for (const other of await ranked(id, group)) pairs.add(pairKey(id, other));
    }
    const byRun = await index((n) => n.keys.runs);
    for (const id of ids) {
        const form = of.get(id)!.keys.shortForm;
        if (form === null) continue;
        const hits = (byRun.get(form) ?? []).filter((o) => o !== id);
        if ((steps += 1 + hits.length) >= PACE_STEPS) await stepped(0);
        if (hits.length <= CANDIDATE_BOUNDS.shortFormExpansions) { for (const other of hits) pairs.add(pairKey(id, other)); continue; }
        for (const other of await ranked(id, hits)) pairs.add(pairKey(id, other));
    }
    return { pairs };
}

/** Every key of a name, each once, for the affinity of two names: how many keys of any kind they share. */
function everyKey(keys: NodeKeys): string[] {
    return [...new Set([...keys.words.map(([w]) => w), ...(keys.letters === null ? [] : [keys.letters]), ...keys.initials, ...keys.runs,
        ...(keys.surname === null ? [] : [keys.surname])])];
}
