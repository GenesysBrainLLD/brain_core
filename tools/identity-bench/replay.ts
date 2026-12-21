// The identity step replayed after each document: what a request between two documents could read.
// After each document the bench keeps the generation the step published -- none on a tree without a step, whose identities are its tags --;
// here, for each, the pages of the documents sent so far read under that generation's classes, the pairs of entities a measured mention of
// one shares a class with, the other's measured or beside it (score.ts, Spanned), and the persons among them measured under such a class.
// Each merge with a person is counted in its unit, persons or pairs of
// entities: at the last step, at any step, and passing, at a step but not the last, where a request would have read another entity's
// facts as hers. The last step's state is also compared, mention by mention, with the step computed again from scratch on the same
// documents, its cache emptied, to hold that the state is a function of the documents present and of no history. Counts and ids alone.

import { align, type Mention, type PageRead } from './score.ts';

/** A generation's classes as the bench read them: each identity under its root, an identity of no row its own. */
export type Snapshot = { readonly generation: number; readonly roots: ReadonlyMap<string, string> };

/**
 * One step: how many documents were in, the generation it published, the entity pairs it merged, those with a person, and the persons
 * with a measured mention under a class that holds another entity.
 */
export type StepMeasure = { readonly documents: number; readonly generation: number; readonly merged: number; readonly withPerson: number; readonly persons: number };

/** Merges with a person in one unit: at the last step, at any step, the last among them, and at a step but not the last. */
export type Merges = { readonly end: number; readonly anyStep: number; readonly passing: number };

/**
 * A project's replay: each step; the persons merged with another entity and the pairs of entities with a person among them, each as
 * Merges, and those of any step and of the last by their ids; the pairs merged at a step but not the last, of every kind; and the mentions
 * whose class the step from scratch moves.
 */
export type Replay = {
    readonly steps: readonly StepMeasure[];
    readonly persons: Merges; readonly pairsWithPerson: Merges;
    readonly anyStep: { readonly persons: readonly string[]; readonly pairs: readonly string[] };
    readonly end: { readonly persons: readonly string[]; readonly pairs: readonly string[] };
    readonly transient: number; readonly transientPairs: readonly string[];
    readonly fromScratch: { readonly measured: number; readonly moved: number } | null;
};

/** The pages read under a snapshot: each span's tag id put under its root there. */
const under = (pages: readonly PageRead[], snapshot: Snapshot | null): PageRead[] => pages.map((p) => ({
    ...p, spans: p.spans.map((s) => ({ ...s, identity: s.identity === null ? null : (snapshot?.roots.get(s.identity) ?? s.identity) })),
}));

/**
 * The pairs of entities, `a|b` with a < b, a measured mention of one standing under one identity with the other's, measured or beside it;
 * the kind of each entity; and the entities measured under an identity that holds another, as score.ts's stats counts persons.
 */
function mergedPairs(truth: readonly Mention[], pages: readonly PageRead[]): { readonly pairs: Set<string>; readonly kinds: Map<string, string>; readonly measured: Set<string> } {
    const { rows, spanned, parts } = align(truth, pages);
    const byIdentity = new Map<string, Set<string>>();
    const beside = new Map<string, Set<string>>();
    const kinds = new Map<string, string>();
    for (const [list, of] of [[rows, byIdentity], [[...spanned, ...parts], beside]] as const) {
        for (const r of list) {
            const entities = of.get(r.identity) ?? new Set<string>();
            entities.add(r.entity);
            of.set(r.identity, entities);
            kinds.set(r.entity, r.kind);
        }
    }
    const pairs = new Set<string>();
    const measured = new Set<string>();
    const pair = (a: string, b: string) => { if (a !== b) pairs.add(a < b ? `${a}|${b}` : `${b}|${a}`); };
    for (const [identity, entities] of byIdentity) {
        const list = [...entities];
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) pair(list[i]!, list[j]!);
        for (const a of list) for (const b of beside.get(identity) ?? []) pair(a, b);
        if (new Set([...list, ...(beside.get(identity) ?? [])]).size > 1) for (const a of list) measured.add(a);
    }
    return { pairs, kinds, measured };
}

/** Of `pairs`, those with a person among their two entities, and the persons in them `measured` holds, each once. */
function withPersons(pairs: Iterable<string>, kindOf: (entity: string) => string | undefined, measured: ReadonlySet<string>):
    { readonly pairs: Set<string>; readonly persons: Set<string> } {
    const out = { pairs: new Set<string>(), persons: new Set<string>() };
    for (const p of pairs) {
        const persons = p.split('|').filter((e) => kindOf(e) === 'PERSON');
        if (persons.length === 0) continue;
        out.pairs.add(p);
        for (const e of persons) if (measured.has(e)) out.persons.add(e);
    }
    return out;
}

/** A step's sets as Merges: the last step's, every step's, and every step's the last does not hold. */
const merges = (end: ReadonlySet<string>, any: ReadonlySet<string>): Merges => ({ end: end.size, anyStep: any.size, passing: [...any].filter((x) => !end.has(x)).length });

/**
 * The replay of one project in one order: `pages` its pages each span's identity its tag's own id, `documents` in the order sent,
 * `steps[k]` the snapshot after the k-th of them, null where no step published one, `again` the snapshot of the step from scratch after
 * the last, or null where none ran.
 */
export function replayOf(truth: readonly Mention[], pages: readonly PageRead[], documents: readonly string[], steps: ReadonlyArray<Snapshot | null>,
    again: Snapshot | null): Replay {
    const measures: StepMeasure[] = [];
    const merged = new Set<string>();
    const any = { pairs: new Set<string>(), persons: new Set<string>() };
    let last = new Set<string>();
    let end = { pairs: new Set<string>(), persons: new Set<string>() };
    for (let k = 0; k < documents.length; k++) {
        const sent = new Set(documents.slice(0, k + 1));
        const mine = pages.filter((p) => sent.has(p.doc));
        const { pairs, kinds, measured } = mergedPairs(truth.filter((m) => sent.has(m.doc)), under(mine, steps[k] ?? null));
        const now = withPersons(pairs, (e) => kinds.get(e), measured);
        measures.push({ documents: k + 1, generation: steps[k]?.generation ?? 0, merged: pairs.size, withPerson: now.pairs.size, persons: now.persons.size });
        for (const p of now.pairs) any.pairs.add(p);
        for (const e of now.persons) any.persons.add(e);
        if (k === documents.length - 1) { last = pairs; end = now; }
        for (const p of pairs) merged.add(p);
    }
    const transient = [...merged].filter((p) => !last.has(p)).sort();
    let fromScratch: Replay['fromScratch'] = null;
    if (again !== null && documents.length > 0) {
        const final = align(truth, under(pages, steps[documents.length - 1] ?? null)).rows;
        const scratch = align(truth, under(pages, again)).rows;
        const at = new Map(scratch.map((r) => [`${r.project}/${r.doc}/${r.page}/${r.index}`, r.identity]));
        fromScratch = { measured: final.length, moved: final.filter((r) => at.get(`${r.project}/${r.doc}/${r.page}/${r.index}`) !== r.identity).length };
    }
    return {
        steps: measures, persons: merges(end.persons, any.persons), pairsWithPerson: merges(end.pairs, any.pairs),
        anyStep: { persons: [...any.persons].sort(), pairs: [...any.pairs].sort() }, end: { persons: [...end.persons].sort(), pairs: [...end.pairs].sort() },
        transient: transient.length, transientPairs: transient, fromScratch,
    };
}
