// A project's identity classes, one function of the scores given, the types, the vetoes, the manual links, the pairs of names apart, the
// short forms and the parameters, and of nothing else: the manual links first, in the state's order, as unions already made; the closure's
// pairs named; step A, each union along an accepted pair checked against the two whole classes; step B, each bridge choosing one class by
// the margin, or none; the root of a class its smallest id. A veto is never crossed; two types only by a manual link, which names the
// class's; two persons' full names with no word in common, nor a pair read as not the same, only within what was linked by hand; a
// person's short form accepted with two names it may stand for, read apart, is accepted with none. Its output is sorted whole, so the same
// inputs in any order give the same bytes. classes.test.ts holds each rule, each on its own lesson. The work is written once with a
// checkpoint every PACE_UNITS of its units (paced.ts), and the masker's identity step runs it paced.

import { CLASS_IDENTITIES_MOST, type IdentityLink } from '../../masker-wire/src/index.ts';
import { Units, ascending, mergeSorted, type Work } from './paced.ts';

/**
 * The bounds of the algorithm, the threshold apart: the bridge's margin and its tolerance, a hub's partners, a union's pairs, a class's
 * identities, and the pairs one run names for the closure, past which it names no more: the step judges those, and its next round names
 * the rest, so that what a run holds of them is bounded whatever the classes and their bridges.
 */
export const CLASS_BOUNDS = { margin: 0.2, tolerance: 1e-9, hubPartners: 8, unionPairs: 256, classSize: CLASS_IDENTITIES_MOST, needsMost: 65_536 } as const;

/** A score above the threshold accepts a pair; at it or below, the pair is read as not the same. */
export type ClassParameters = { readonly [K in keyof typeof CLASS_BOUNDS]: number } & { readonly threshold: number };

/**
 * The step of the grid, 0.3 to 0.7, the judge's threshold is calibrated on: a score the grid's thresholds a step on either side of the
 * threshold decide otherwise than it does is one its calibration leaves undecided.
 */
export const CALIBRATION_STEP = 0.1;

/** A threshold and a step summed as the grid writes the sum: binary64's read back at the 15 significant digits it holds of any decimal (DBL_DIG). */
const onTheGrid = (sum: number): number => Number(sum.toPrecision(15));

/**
 * Whether the judge is unsure of a pair at `threshold`: accepted a step below the threshold and not a step above, a score read as the
 * classes read it, each step's end on the grid; the band read once for every score.
 */
export function unsureAt(threshold: number): (score: number) => boolean {
    const [below, above] = [onTheGrid(threshold - CALIBRATION_STEP), onTheGrid(threshold + CALIBRATION_STEP)];
    return (score) => score > below && !(score > above);
}

/** A pair the judge read, its score the lower of its two orders; of one read again with what is told of it, the better of the two (services/masker/src/identity/step.ts). */
export type JudgedPair = { readonly a: string; readonly b: string; readonly score: number };

/** An administrator's input on a pair, at the version of the project's inputs it was written at; a link names the class's type across two. */
export type PairInput = { readonly a: string; readonly b: string; readonly version: number };
export type ManualLink = PairInput & { readonly type: string | null };

export type ClassInputs = {
    /** Each identity named, with the type the registry saved. */
    readonly types: ReadonlyMap<string, string>;
    readonly scores: readonly JudgedPair[];
    readonly vetoes: readonly PairInput[];
    readonly links: readonly ManualLink[];
    /**
     * The pairs of two full names with no word in common (services/masker/src/tags/vetoes.ts), each whatever types it was read under:
     * never one class where the two are persons, at any union, but within what was linked by hand.
     */
    readonly apart: ReadonlyArray<readonly [string, string]>;
    /**
     * The short forms, each with the names it may stand for, whatever their types (services/masker/src/identity/shortForms.ts): one read as
     * a person's accepted with two of them the judge reads apart, or two full names with no word in common, stands for two persons, and is
     * accepted with no name, but where an administrator linked it by hand to any name.
     */
    readonly shortForms?: ReadonlyArray<ShortFormInput>;
};

/** A short form and the names it may stand for, each an identity. */
export type ShortFormInput = { readonly id: string; readonly names: readonly string[] };

/** The type of a person's identity, as the registry saves it: the type under which a pair of names apart is never one class. */
const PERSON = 'PERSON';


/** Why a manual link stands in no class: it would hold a vetoed pair, pass a class's bound, or join two types without naming one of them. */
export type Refusal = { readonly a: string; readonly b: string; readonly version: number; readonly why: 'veto' | 'size' | 'type' };

export type IdentityClass = { readonly root: string; readonly type: string; readonly members: readonly string[] };

export type Classes = {
    /** The classes of two identities or more, by root, each member in order. */
    readonly classes: readonly IdentityClass[];
    /** What a generation publishes: each identity not its own root, by id. */
    readonly links: readonly IdentityLink[];
    /** The pairs the closure needs judged before its classes are final, in order. */
    readonly needs: ReadonlyArray<readonly [string, string]>;
    /** The manual links refused, in the state's order. */
    readonly refused: readonly Refusal[];
};

const ID = /^[0-9a-f]{16}$/u;
const pairKey = (x: string, y: string): string => (x < y ? `${x}:${y}` : `${y}:${x}`);

/** A union-find over ids: each set's root, size, members and fixed type, a type a manual link named. */
class Sets {
    readonly #parent = new Map<string, string>();
    readonly #members = new Map<string, string[]>();
    readonly #fixed = new Map<string, string>();

    /** An identity in a set of its own. */
    add(id: string): void { this.#parent.set(id, id); this.#members.set(id, [id]); }

    find(id: string): string {
        let at = id;
        while (this.#parent.get(at) !== at) at = this.#parent.get(at)!;
        this.#parent.set(id, at);
        return at;
    }

    members(root: string): readonly string[] { return this.#members.get(root)!; }
    fixed(root: string): string | undefined { return this.#fixed.get(root); }

    union(x: string, y: string, fixed: string | undefined): void {
        const [big, small] = this.#members.get(x)!.length >= this.#members.get(y)!.length ? [x, y] : [y, x];
        this.#parent.set(small, big);
        this.#members.get(big)!.push(...this.#members.get(small)!);
        this.#members.delete(small);
        this.#fixed.delete(small);
        if (fixed === undefined) this.#fixed.delete(big); else this.#fixed.set(big, fixed);
    }

    roots(): string[] { return [...this.#members.keys()]; }

    /** A copy of the sets, a unit an entry copied. */
    *copy(units: Units): Work<Sets> {
        const out = new Sets();
        for (const [k, v] of this.#parent) { out.#parent.set(k, v); if (units.spent(1)) yield; }
        for (const [k, v] of this.#members) { out.#members.set(k, [...v]); if (units.spent(1)) yield; }
        for (const [k, v] of this.#fixed) { out.#fixed.set(k, v); if (units.spent(1)) yield; }
        return out;
    }
}

/** The inputs checked first of all, a TypeError for the first that is not of the state's form; a unit an input read. */
function* checked(input: ClassInputs, p: ClassParameters, units: Units): Work<void> {
    if (!Number.isFinite(p.threshold)) throw new TypeError('the threshold is a finite number');
    for (const [id, type] of input.types) {
        if (!ID.test(id) || typeof type !== 'string' || type === '') throw new TypeError('a type is an identity\'s, 16 lowercase hex');
        if (units.spent(1)) yield;
    }
    const named = (x: string, y: string) => {
        if (!input.types.has(x) || !input.types.has(y)) throw new TypeError('every identity a pair names has its type');
        if (x === y) throw new TypeError('a pair names two identities');
    };
    for (const s of input.scores) {
        named(s.a, s.b);
        if (!Number.isFinite(s.score)) throw new TypeError('a score is a finite number');
        if (units.spent(1)) yield;
    }
    for (const v of [...input.vetoes, ...input.links]) {
        named(v.a, v.b);
        if (!Number.isSafeInteger(v.version) || v.version < 1) throw new TypeError('a version counts from 1');
        if (units.spent(1)) yield;
    }
    for (const [a, b] of input.apart) {
        named(a, b);
        if (units.spent(1)) yield;
    }
    for (const l of input.links) {
        if (l.type !== null && (typeof l.type !== 'string' || l.type === '')) throw new TypeError('a link names a type or none');
        if (units.spent(1)) yield;
    }
}

/** An unmerge's vetoes: one between every pair of its two parts, one identity from each, in order; a RangeError for parts that overlap or are empty. */
export function unmergeVetoes(part: readonly string[], rest: readonly string[]): Array<[string, string]> {
    const mine = new Set(part);
    if (mine.size === 0 || rest.length === 0 || rest.some((x) => mine.has(x))) throw new RangeError('an unmerge takes two parts, neither empty, apart');
    const out: Array<[string, string]> = [];
    for (const x of mine) for (const y of new Set(rest)) out.push(x < y ? [x, y] : [y, x]);
    return out.sort(([a, b], [c, d]) => ascending(a, c) || ascending(b, d));
}

/** The classes of a project's identities, see the head of this file: a checkpoint each time `units` counts PACE_UNITS of their work. */
export function* classesWork(input: ClassInputs, p: ClassParameters, units: Units = new Units()): Work<Classes> {
    yield* checked(input, p, units);
    const ids = yield* mergeSorted([...input.types.keys()], ascending, units);
    const saved = input.types;
    // The state: on each pair the newest of a veto and a link -- its version, then the veto, then the type a link names --, in the
    // state's order: version, then id.
    const newest = new Map<string, { kind: 'veto' | 'link'; input: PairInput | ManualLink }>();
    const rank = (kind: 'veto' | 'link', x: PairInput | ManualLink) => [x.version, kind === 'veto' ? 1 : 0, kind === 'link' ? (x as ManualLink).type ?? '' : ''] as const;
    const later = (x: ReturnType<typeof rank>, y: ReturnType<typeof rank>) => x[0] - y[0] || x[1] - y[1] || ascending(x[2], y[2]);
    for (const [kind, list] of [['link', input.links], ['veto', input.vetoes]] as const) {
        for (const x of list) {
            const k = pairKey(x.a, x.b);
            const was = newest.get(k);
            if (was === undefined || later(rank(kind, x), rank(was.kind, was.input)) > 0) newest.set(k, { kind, input: x });
            if (units.spent(1)) yield;
        }
    }
    const vetoed = new Set<string>();
    const vetoesOf = new Map<string, string[]>();
    for (const id of ids) { vetoesOf.set(id, []); if (units.spent(1)) yield; }
    const stated: ManualLink[] = [];
    for (const [k, { kind, input: x }] of newest) {
        if (kind === 'link') {
            stated.push(x as ManualLink);
        } else {
            vetoed.add(k);
            vetoesOf.get(x.a)!.push(x.b);
            vetoesOf.get(x.b)!.push(x.a);
        }
        if (units.spent(1)) yield;
    }
    const lo = (x: PairInput) => (x.a < x.b ? x.a : x.b);
    const hi = (x: PairInput) => (x.a < x.b ? x.b : x.a);
    const links = yield* mergeSorted(stated, (x, y) => x.version - y.version || ascending(lo(x), lo(y)) || ascending(hi(x), hi(y)), units);

    // The manual links, before step A: each a union already made, never across a veto nor past a class's bound; across two types, the
    // class takes the type the link names, one of the two; where its two sides are of one type, theirs, whatever the link named.
    const sets = new Sets();
    for (const id of ids) { sets.add(id); if (units.spent(1)) yield; }
    const typeOfSet = (root: string): string => sets.fixed(root) ?? saved.get(root)!;
    const crossesVeto = (x: string, y: string): boolean => {
        const [from, to] = sets.members(x).length <= sets.members(y).length ? [x, y] : [y, x];
        return sets.members(from).some((u) => {
            units.count(1 + vetoesOf.get(u)!.length);
            return vetoesOf.get(u)!.some((v) => sets.find(v) === to);
        });
    };
    const refused: Refusal[] = [];
    for (const link of links) {
        if (units.spent(1)) yield;
        const x = sets.find(link.a);
        const y = sets.find(link.b);
        const refuse = (why: Refusal['why']) => refused.push({ a: lo(link), b: hi(link), version: link.version, why });
        if (x === y) continue;
        if (crossesVeto(x, y)) { refuse('veto'); continue; }
        if (sets.members(x).length + sets.members(y).length > p.classSize) { refuse('size'); continue; }
        const [tx, ty] = [typeOfSet(x), typeOfSet(y)];
        if (tx !== ty && (link.type === null || (link.type !== tx && link.type !== ty))) { refuse('type'); continue; }
        const fixed = tx !== ty ? link.type! : (sets.fixed(x) ?? sets.fixed(y));
        units.count(Math.min(sets.members(x).length, sets.members(y).length));
        sets.union(x, y, fixed);
    }

    // The words of the algorithm, on the classes the manual links made: a pair under a hard prohibition (a veto, two types, the class's
    // type read where a link fixed it, two persons' full names apart), judged, accepted (above the threshold, never a tie), incompatible
    // (hard, or read as not the same).
    const manual = yield* sets.copy(units);
    const handRoot = new Map<string, string>();
    const typeOf = new Map<string, string>();
    for (const id of ids) {
        const root = manual.find(id);
        handRoot.set(id, root);
        typeOf.set(id, manual.fixed(root) ?? saved.get(id)!);
        if (units.spent(1)) yield;
    }
    const byHand = (x: string, y: string) => handRoot.get(x) === handRoot.get(y);
    const scores = new Map<string, number>();
    for (const s of input.scores) {
        const k = pairKey(s.a, s.b);
        scores.set(k, Math.min(scores.get(k) ?? Number.POSITIVE_INFINITY, s.score));
        if (units.spent(1)) yield;
    }
    const apart = new Set<string>();
    for (const [a, b] of input.apart) {
        apart.add(pairKey(a, b));
        if (units.spent(1)) yield;
    }
    const hard = (x: string, y: string) => vetoed.has(pairKey(x, y)) || typeOf.get(x) !== typeOf.get(y) || (typeOf.get(x) === PERSON && apart.has(pairKey(x, y)));
    const judged = (x: string, y: string) => scores.has(pairKey(x, y));
    const read = (x: string, y: string) => !byHand(x, y) && !hard(x, y) && (scores.get(pairKey(x, y)) ?? Number.NEGATIVE_INFINITY) > p.threshold;
    const incompatible = (x: string, y: string) => !byHand(x, y) && (hard(x, y) || (judged(x, y) && scores.get(pairKey(x, y))! <= p.threshold));
    // A short form read as the same as two names it may stand for that the judge reads apart, or two persons' full names with no word in
    // common, is no one's: accepted with no name, so that no class takes it and no name read as the same as it and as one of them is a bridge
    // between them for it; read on the types read here, a person's alone. One an administrator linked by hand to any name stays the link's,
    // and a veto parts the two it names alone: a whole name may be read as a short form, which no administrator's input makes no one's.
    // Its search ends at its first pair so read.
    const parted = (x: string, y: string) => !byHand(x, y) && ((typeOf.get(x) === PERSON && apart.has(pairKey(x, y))) || (judged(x, y) && scores.get(pairKey(x, y))! <= p.threshold));
    const noOne = new Set<string>();
    for (const f of input.shortForms ?? []) {
        if (units.spent(1)) yield;
        if (typeOf.get(f.id) !== PERSON || manual.members(handRoot.get(f.id)!).length > 1) continue;
        const same: string[] = [];
        for (const h of f.names) {
            if (typeOf.has(h) && read(f.id, h)) same.push(h);
            if (units.spent(1)) yield;
        }
        let two = false;
        for (let i = 0; i < same.length && !two; i++) {
            for (let j = i + 1; j < same.length && !two; j++) two = parted(same[i]!, same[j]!);
            if (units.spent(same.length - 1 - i)) yield;
        }
        if (two) noOne.add(f.id);
    }
    const accepted = (x: string, y: string) => read(x, y) && !noOne.has(x) && !noOne.has(y);
    const needs = new Set<string>();
    const need = (x: string, y: string) => { if (needs.size < p.needsMost && !byHand(x, y) && !hard(x, y) && !judged(x, y)) needs.add(pairKey(x, y)); };

    // The partners of each identity; a hub has more than hubPartners. A bridge is accepted with two identities incompatible with each
    // other; a hub, and an identity linked by hand, are never tried as one: their unions are checked in step A against whole classes.
    const partners = new Map<string, string[]>();
    for (const id of ids) { partners.set(id, []); if (units.spent(1)) yield; }
    const edges: Array<{ x: string; y: string; score: number }> = [];
    for (const k of yield* mergeSorted([...scores.keys()], ascending, units)) {
        if (units.spent(1)) yield;
        const [x, y] = k.split(':') as [string, string];
        if (!accepted(x, y)) continue;
        partners.get(x)!.push(y);
        partners.get(y)!.push(x);
        edges.push({ x, y, score: scores.get(k)! });
    }
    const bridges = new Set<string>();
    for (const id of ids) {
        const mine = yield* mergeSorted(partners.get(id)!, ascending, units);
        partners.set(id, mine);
        if (units.spent(1)) yield;
        if (mine.length > p.hubPartners || manual.members(handRoot.get(id)!).length > 1) continue;
        let bridge = false;
        for (let i = 0; i < mine.length; i++) {
            for (let j = i + 1; j < mine.length; j++) {
                need(mine[i]!, mine[j]!);
                if (incompatible(mine[i]!, mine[j]!)) bridge = true;
            }
        }
        units.count((mine.length * (mine.length - 1)) / 2);
        if (bridge) bridges.add(id);
    }

    // Step A: the identities that are no bridge, united along accepted pairs from the highest score, at a tie by id; a union holding
    // more than unionPairs pairs refused, one with a single incompatible pair between the two classes refused.
    const cross = (xs: readonly string[], ys: readonly string[]): boolean => {
        units.count(xs.length * ys.length);
        const unjudged: Array<[string, string]> = [];
        for (const u of xs) {
            for (const v of ys) {
                if (incompatible(u, v)) return false;
                if (!judged(u, v) && !byHand(u, v)) unjudged.push([u, v]);
            }
        }
        for (const [u, v] of unjudged) need(u, v);
        return true;
    };
    const ordered = yield* mergeSorted(edges, (e, f) => f.score - e.score || ascending(e.x, f.x) || ascending(e.y, f.y), units);
    for (const e of ordered) {
        if (units.spent(1)) yield;
        if (bridges.has(e.x) || bridges.has(e.y)) continue;
        const x = sets.find(e.x);
        const y = sets.find(e.y);
        if (x === y) continue;
        if (sets.members(x).length * sets.members(y).length > p.unionPairs) continue;
        if (cross(sets.members(x), sets.members(y))) sets.union(x, y, sets.fixed(x) ?? sets.fixed(y));
    }

    // Step B: each bridge chooses among the classes of step A it is accepted with that hold no identity incompatible with it: the only
    // one, or the best by a class's best score where it leads the second by the margin; else it stays alone. Two bridges incompatible
    // with each other that chose one class stay alone, and a class takes its bridges in order while it holds no more than unionPairs; the
    // bridges of a class whose pairs among them pass unionPairs all stay alone, refused as a union of step A's is.
    const chose = new Map<string, string[]>();
    for (const b of yield* mergeSorted([...bridges], ascending, units)) {
        if (units.spent(1 + partners.get(b)!.length)) yield;
        const best = new Map<string, number>();
        for (const m of partners.get(b)!) {
            if (bridges.has(m)) continue;
            const c = sets.find(m);
            best.set(c, Math.max(best.get(c) ?? Number.NEGATIVE_INFINITY, scores.get(pairKey(b, m))!));
        }
        const open = [...best].filter(([c]) => cross([b], sets.members(c)));
        open.sort(([c, s], [d, t]) => t - s || ascending(c, d));
        if (open.length === 0) continue;
        if (open.length > 1 && open[0]![1] - open[1]![1] < p.margin - p.tolerance) continue;
        const c = open[0]![0];
        if (!chose.has(c)) chose.set(c, []);
        chose.get(c)!.push(b);
    }
    for (const c of yield* mergeSorted([...chose.keys()], ascending, units)) {
        const mine = chose.get(c)!;
        if (units.spent(1)) yield;
        if ((mine.length * (mine.length - 1)) / 2 > p.unionPairs) continue;
        const alone = new Set<string>();
        for (let i = 0; i < mine.length; i++) {
            for (let j = i + 1; j < mine.length; j++) {
                need(mine[i]!, mine[j]!);
                if (incompatible(mine[i]!, mine[j]!)) { alone.add(mine[i]!); alone.add(mine[j]!); }
                if (units.spent(1)) yield;
            }
        }
        let root = c;
        for (const b of mine) {
            if (units.spent(1)) yield;
            if (alone.has(b)) continue;
            if (sets.members(root).length > p.unionPairs) continue;
            sets.union(root, b, sets.fixed(root));
            root = sets.find(c);
        }
    }

    // The classes, each by its smallest id, and what the publication takes: every identity under its class's root.
    const found: IdentityClass[] = [];
    for (const r of sets.roots()) {
        if (units.spent(1)) yield;
        if (sets.members(r).length < 2) continue;
        const members = yield* mergeSorted(sets.members(r), ascending, units);
        found.push({ root: members[0]!, type: typeOfSet(r), members });
    }
    const classes = yield* mergeSorted(found, (x, y) => ascending(x.root, y.root), units);
    const rooted: IdentityLink[] = [];
    for (const c of classes) {
        for (const id of c.members.slice(1)) rooted.push({ id, root: c.root });
        if (units.spent(c.members.length)) yield;
    }
    const published = yield* mergeSorted(rooted, (x, y) => ascending(x.id, y.id), units);
    const asked: Array<[string, string]> = [];
    for (const k of yield* mergeSorted([...needs], ascending, units)) {
        asked.push(k.split(':') as [string, string]);
        if (units.spent(1)) yield;
    }
    return { classes, links: published, refused, needs: asked };
}
