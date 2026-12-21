// Where one order's run breaks, counts alone, each by the kind of the true mention or of the entity it counts and by its project's
// group: a true mention no span covers; an entity under more than one identity, each pair of its classes by why the generation the
// identities come from keeps them apart -- no pair of their nodes judged, every pair judged at or below the step's threshold, or one
// above it and the classes' rules --; a person under one identity with another entity, by whether one node holds them both or the
// step's classes joined two; a question name that reaches none of its entity's measured mentions. Each break by its ids too, for a
// development run's diagnosis. A run with no judge keeps no state: its every split is never judged, and its identities are its nodes.

import { GROUPS, type Group } from './corpus.ts';
import { KINDS, type Kind, type Mention, type Reach, type Row, type Spanned } from './score.ts';

/** The generation a run's identities come from: each identity under its root, an identity of no row its own; its step's threshold and scores. */
export type Generation = {
    readonly roots: ReadonlyMap<string, string>; readonly threshold: number; readonly scores: ReadonlyArray<readonly [string, string, number]>;
};

/** A project's run as the breaks read it: its group, and the generation its identities come from, none where no step kept a state. */
export type Run = { readonly project: string; readonly group: Group; readonly generation: Generation | null };

/** A count by kind and by group, every cell written, zero where nothing falls. */
export type Tally = Record<Kind, Record<Group, number>>;

export type Split = 'never_judged' | 'judge_parted' | 'apart_above';
export type Merge = 'one_node' | 'judge_linked';

/** An entity is counted once under each reason one of its pairs has, a person once under each way one of its merges goes. */
export type Breaks = {
    readonly not_detected: Tally; readonly split_pairs: Record<Split, Tally>; readonly split_entities: Record<Split, Tally>;
    readonly merged_persons: Record<Merge, Tally>; readonly question_not_reached: Tally;
};

/**
 * Each break by its ids: a true mention, a question name, by its index in its truth's order; an entity's pair of classes, a person's
 * merge with another entity, each class by the least index under its identity (report.ts, the items).
 */
export type BreakItems = {
    readonly not_detected: number[]; readonly split_pairs: Array<[string, number, number, Split]>;
    readonly merged_persons: Array<[string, string, number, Merge]>; readonly question_not_reached: number[];
};

export type BreaksInput = {
    readonly truth: readonly Mention[]; readonly questionTruth: readonly Mention[];
    /** The measured mentions, those beside an identity (score.ts, Spanned), and the true mentions no span covers, by index. */
    readonly rows: readonly Row[]; readonly beside: readonly Spanned[]; readonly uncovered: readonly number[];
    readonly reach: Reach['per']; readonly runs: readonly Run[]; readonly classOf: (project: string, identity: string) => number;
};

const tally = (): Tally => Object.fromEntries(KINDS.map((k) => [k, Object.fromEntries(GROUPS.map((g) => [g, 0]))])) as Tally;
const splits = (): Record<Split, Tally> => ({ never_judged: tally(), judge_parted: tally(), apart_above: tally() });
const pairKey = (a: string, b: string): string => (a < b ? `${a}:${b}` : `${b}:${a}`);

type Classes = { readonly threshold: number; readonly members: (identity: string) => readonly string[]; readonly scores: ReadonlyMap<string, number> };

/** A generation's classes, each root with its members, and its pairs' scores, a pair scored twice at its lower, as the classes read it. */
function classesIn(g: Generation): Classes {
    const held = new Map<string, string[]>();
    for (const [id, root] of g.roots) held.set(root, [...(held.get(root) ?? []), id]);
    const scores = new Map<string, number>();
    for (const [a, b, s] of g.scores) scores.set(pairKey(a, b), Math.min(scores.get(pairKey(a, b)) ?? Number.POSITIVE_INFINITY, s));
    return { threshold: g.threshold, members: (identity) => [identity, ...(held.get(identity) ?? [])], scores };
}

/** Why two classes of one entity stand apart: no pair of a node of each judged, every such pair at or below the threshold, or one above. */
function apart(classes: Classes | null, a: string, b: string): Split {
    if (classes === null) return 'never_judged';
    let scored = false;
    for (const x of classes.members(a)) {
        for (const y of classes.members(b)) {
            const score = classes.scores.get(pairKey(x, y));
            if (score === undefined) continue;
            if (score > classes.threshold) return 'apart_above';
            scored = true;
        }
    }
    return scored ? 'judge_parted' : 'never_judged';
}

type Held = { readonly project: string; readonly identity: string; readonly measured: Map<string, Kind>; readonly nodes: Map<string, Set<Row['node']>> };

/** Where one order's run breaks, by kind and group, and each break by its ids: see the head of this file. */
export function breaksOf(input: BreaksInput): { readonly counts: Breaks; readonly items: BreakItems } {
    const runs = new Map(input.runs.map((r) => [r.project, { group: r.group, classes: r.generation === null ? null : classesIn(r.generation) }]));
    const count = (t: Tally, kind: Kind, project: string): void => {
        t[kind][runs.get(project)!.group] += 1;
    };
    const counts: Breaks = {
        not_detected: tally(), split_pairs: splits(), split_entities: splits(), merged_persons: { one_node: tally(), judge_linked: tally() }, question_not_reached: tally(),
    };
    const items: BreakItems = { not_detected: [], split_pairs: [], merged_persons: [], question_not_reached: [] };
    for (const i of input.uncovered) {
        count(counts.not_detected, input.truth[i]!.kind, input.truth[i]!.project);
        items.not_detected.push(i);
    }

    // Each entity's identities over its measured mentions; each identity's entities, measured or beside it, and the nodes that hold them.
    const entities = new Map<string, { readonly project: string; readonly kind: Kind; readonly identities: Set<string> }>();
    const classes = new Map<string, Held>();
    const held = (m: Row | Spanned): Held => {
        const c: Held = classes.get(`${m.project}\t${m.identity}`) ?? { project: m.project, identity: m.identity, measured: new Map(), nodes: new Map() };
        classes.set(`${m.project}\t${m.identity}`, c);
        c.nodes.set(m.entity, (c.nodes.get(m.entity) ?? new Set<Row['node']>()).add(m.node));
        return c;
    };
    for (const r of input.rows) {
        const e = entities.get(`${r.project}\t${r.entity}`) ?? { project: r.project, kind: r.kind, identities: new Set<string>() };
        entities.set(`${r.project}\t${r.entity}`, e);
        e.identities.add(r.identity);
        held(r).measured.set(r.entity, r.kind);
    }
    for (const s of input.beside) held(s);

    for (const [key, { project, kind, identities }] of entities) {
        const named = [...identities].map((id) => [input.classOf(project, id), id] as const).sort((x, y) => x[0] - y[0]);
        const reasons = new Set<Split>();
        for (let i = 0; i < named.length; i++) {
            for (let j = i + 1; j < named.length; j++) {
                const why = apart(runs.get(project)!.classes, named[i]![1], named[j]![1]);
                count(counts.split_pairs[why], kind, project);
                reasons.add(why);
                items.split_pairs.push([key, named[i]![0], named[j]![0], why]);
            }
        }
        for (const why of reasons) count(counts.split_entities[why], kind, project);
    }

    // Each person measured under an identity with another entity, by whether a node holds a mention of each, or the classes joined two.
    const persons = new Map<string, { readonly project: string; readonly ways: Set<Merge> }>();
    for (const c of classes.values()) {
        for (const [person, kind] of c.measured) {
            if (kind !== 'PERSON') continue;
            const mine = c.nodes.get(person)!;
            for (const [other, theirs] of c.nodes) {
                if (other === person) continue;
                const way: Merge = [...mine].some((n) => theirs.has(n)) ? 'one_node' : 'judge_linked';
                const p = persons.get(`${c.project}\t${person}`) ?? { project: c.project, ways: new Set<Merge>() };
                persons.set(`${c.project}\t${person}`, p);
                p.ways.add(way);
                items.merged_persons.push([`${c.project}\t${person}`, `${c.project}\t${other}`, input.classOf(c.project, c.identity), way]);
            }
        }
    }
    for (const { project, ways } of persons.values()) for (const way of ways) count(counts.merged_persons[way], 'PERSON', project);

    for (const [i, right, , total] of input.reach) {
        if (total === 0 || right > 0) continue;
        count(counts.question_not_reached, input.questionTruth[i]!.kind, input.questionTruth[i]!.project);
        items.question_not_reached.push(i);
    }
    return { counts, items };
}
