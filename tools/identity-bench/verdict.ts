// The verdict of a run against a recorded base: line by line, in both orders, green while the head is no worse than the base by more
// than the line's threshold, red past it; the thresholds and their reasons in one file (thresholds.json). A line of items counts,
// mention by mention or item by item, what the base had and the head lost, joined or parted, so a loss a gain offsets is still red.
// A line measured on one side only is red, and so is a run on another corpus, by another bench or in another configuration than its base's,
// or against a base not measured at its branch point. What either side lacks of the form (form.ts), and what the lines leave unjudged of
// it, is red on a line of its own, by its name.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { invokedAsScript } from '../script.ts';
import { ITEMS, ORDERS, absences, projectsOf, unjudged, valueAt, type ItemsLine } from './form.ts';
import type { Items, OrderReport } from './report.ts';

export type { ItemsLine } from './form.ts';

export type Threshold = {
    readonly line: string; readonly path?: readonly string[]; readonly items?: ItemsLine; readonly worse: 'higher' | 'lower';
    readonly threshold: number; readonly points: boolean; readonly relative?: boolean; readonly reason: string;
};

export type Line = {
    readonly order: string; readonly line: string; readonly base: number | null; readonly head: number | null;
    readonly worse_by: number | null; readonly threshold: number; readonly verdict: 'green' | 'red'; readonly reason: string;
};

export type Verdict = { readonly green: boolean; readonly lines: readonly Line[] };

/** The configuration a run measured: the fingerprint of its judge's runtime and the threshold its step reads; null, a run with no judge. */
export type Configuration = { readonly fingerprint: string; readonly threshold: number };

/** A report as the verdict reads it: its corpus's hash, the hash of the bench that measured it and its configuration, and its orders. */
export type Judged = {
    readonly corpus?: { readonly sha256: string }; readonly head?: { readonly bench?: string; readonly judge?: Configuration | null };
    readonly orders: Readonly<Record<string, OrderReport | undefined>>;
};

/** Whether two sides say one configuration: the same judge, or none on both; a side that says none of it is no configuration. */
function sameConfiguration(a: Configuration | null | undefined, b: Configuration | null | undefined): boolean {
    if (a === undefined || b === undefined) return false;
    return a === null || b === null ? a === b : a.fingerprint === b.fingerprint && a.threshold === b.threshold;
}

/** The thresholds the bench judges by: this folder's file, unless a suite hands its own; refused, by name, where they leave the form unjudged. */
export function thresholds(path = join(import.meta.dirname, 'thresholds.json')): Threshold[] {
    const lines = (JSON.parse(readFileSync(path, 'utf8')) as { lines: Threshold[] }).lines;
    const lacking = unjudged(lines);
    if (lacking.length > 0) throw new Error(`the thresholds are refused: ${lacking.join('; ')}`);
    return lines;
}

const FORM = 'What the form declares (form.ts) and a side lacks is no zero and no value, and a line the thresholds lack judges nothing: refused, by its name.';

const minus = <T>(a: readonly T[], b: readonly T[]): T[] => {
    const other = new Set(b);
    return a.filter((x) => !other.has(x));
};

const pairs = (n: number): number => (n * (n - 1)) / 2;
const counted = (keys: Iterable<string>): number => {
    const n = new Map<string, number>();
    for (const k of keys) n.set(k, (n.get(k) ?? 0) + 1);
    let total = 0;
    for (const v of n.values()) total += pairs(v);
    return total;
};

/**
 * The pairs of mentions the head joins and the base kept apart -- two entities' mentions, one identity in the head, two in the base, a
 * mention the base did not measure kept apart from every other --, of every kind or with a person among them; and the pairs of one
 * person's mentions both runs measured that the head parts and the base kept under one identity. Counted by groups, never listed.
 */
function mentionPairs(base: Items, head: Items): { joined: number; joinedWithPerson: number; partedPersons: number } {
    const inBase = new Map(base.mentions.map(([i, c]) => [i, c] as const));
    const kind = (e: string) => (head.entities[e] ?? base.entities[e])?.[0];
    const all = head.mentions.map(([i, h, e]) => ({ h: String(h), b: inBase.has(i) ? String(inBase.get(i)) : `new ${i}`, e, person: kind(e) === 'PERSON', both: inBase.has(i) }));
    const joinedAmong = (ms: typeof all): number => {
        const byHead = new Map<string, typeof all>();
        for (const m of ms) byHead.set(m.h, [...(byHead.get(m.h) ?? []), m]);
        let total = 0;
        for (const g of byHead.values()) {
            total += pairs(g.length) - counted(g.map((m) => m.e)) - counted(g.map((m) => m.b)) + counted(g.map((m) => `${m.e}\t${m.b}`));
        }
        return total;
    };
    const joined = joinedAmong(all);
    const parted = new Map<string, typeof all>();
    for (const m of all.filter((x) => x.person && x.both)) parted.set(`${m.e}\t${m.b}`, [...(parted.get(`${m.e}\t${m.b}`) ?? []), m]);
    let partedPersons = 0;
    for (const g of parted.values()) partedPersons += pairs(g.length) - counted(g.map((m) => m.h));
    return { joined, joinedWithPerson: joined - joinedAmong(all.filter((m) => !m.person)), partedPersons };
}

/**
 * The pairs of mentions the head puts under one identity with a mention under a span of several entities and the base kept apart: such a
 * span's mentions are measured nowhere, so a join that reaches its identity merges its entities unseen by the pairs above. A mention the
 * base held in neither list is kept apart from every other; a pair of two measured mentions is the pairs' above.
 */
function spanPairs(base: Items, head: Items): number {
    const inBase = new Map<number, string>([...base.mentions, ...base.multi_entity].map(([i, c]) => [i, String(c)]));
    const byHead = new Map<number, Array<{ b: string; spanned: boolean }>>();
    const put = (i: number, h: number, spanned: boolean): void => {
        const m = { b: inBase.get(i) ?? `new ${i}`, spanned };
        const g = byHead.get(h);
        if (g === undefined) byHead.set(h, [m]); else g.push(m);
    };
    for (const [i, h] of head.mentions) put(i, h, false);
    for (const [i, h] of head.multi_entity) put(i, h, true);
    const apart = (ms: ReadonlyArray<{ b: string }>): number => pairs(ms.length) - counted(ms.map((m) => m.b));
    let total = 0;
    for (const g of byHead.values()) total += apart(g) - apart(g.filter((m) => !m.spanned));
    return total;
}

/**
 * The identities a person's mentions the base did not measure carry in the head and none of its mentions both runs measured carries, the
 * first aside where the base measured none: each a split of the person, which the pairs above, over mentions both runs measured, leave out.
 */
function personSplits(base: Items, head: Items): number {
    const measured = new Set(base.mentions.map(([i]) => i));
    const kind = (e: string) => (head.entities[e] ?? base.entities[e])?.[0];
    const classes = new Map<string, { both: Set<number>; only: Set<number> }>();
    for (const [i, h, e] of head.mentions) {
        if (kind(e) !== 'PERSON') continue;
        const c = classes.get(e) ?? { both: new Set<number>(), only: new Set<number>() };
        classes.set(e, c);
        (measured.has(i) ? c.both : c.only).add(h);
    }
    let total = 0;
    for (const { both, only } of classes.values()) {
        const fresh = [...only].filter((h) => !both.has(h)).length;
        total += both.size === 0 ? fresh - 1 : fresh;
    }
    return total;
}

/** The count of an items line: what the base had and the head lost, or what the head joined, parted or misplaced that the base had not. */
function itemsCount(kind: ItemsLine, base: Items, head: Items): number {
    switch (kind) {
        case 'pages lost': return minus(base.pages_read, head.pages_read).length;
        case 'mentions lost': return minus(head.not_measured, base.not_measured).length;
        case 'mention pairs joined': return mentionPairs(base, head).joined;
        case 'mention pairs joined with a person': return mentionPairs(base, head).joinedWithPerson;
        case 'person mention pairs parted': return mentionPairs(base, head).partedPersons;
        case 'mention pairs joined with a span of several entities': return spanPairs(base, head);
        case 'person identities of newly measured mentions alone': return personSplits(base, head);
        case 'mentions newly under a span of several entities': return minus(head.multi_entity.map(([i]) => i), base.multi_entity.map(([i]) => i)).length;
        case 'mentions newly under a tag of another type': return minus(head.mistyped, base.mistyped).length;
        case 'questions lost': return minus(base.questions_reached, head.questions_reached).length;
        case 'questions reaching less': {
            const was = new Map(base.question_reach.map(([i, right, , total]) => [i, [right, total] as const]));
            return head.question_reach.filter(([i, right, , total]) => was.has(i) && right * was.get(i)![1] < was.get(i)![0] * total).length;
        }
        case 'persons newly merged at a step': return minus(head.replay_persons, base.replay_persons).length;
        case 'pairs with a person newly merged at a step': return minus(head.replay_pairs, base.replay_pairs).length;
        case 'questions newly reaching another entity': {
            // By the truth's ids, not by how many mentions: a name counts when it reaches an entity, not its own, it did not reach in the base.
            const was = new Map(base.question_reach.map(([i, , others]) => [i, new Set(others)]));
            return head.question_reach.filter(([i, , others]) => others.some((e) => !(was.get(i)?.has(e) ?? false))).length;
        }
    }
}

/**
 * Each order of the base against the head's same order, each line of the thresholds; what the form declares and a side lacks, or the
 * lines leave unjudged, is red on a line of its own. `branch` says whether the base was measured at the head's branch point from main,
 * on a clean tree: false, or null when git could not tell, is red; none given, no line.
 */
export function verdictOf(base: Judged, head: Judged, lines: readonly Threshold[], branch?: boolean | null): Verdict {
    const out: Line[] = [];
    const projects = projectsOf(base, head);
    for (const name of [...unjudged(lines), ...absences('base', base, projects), ...absences('head', head, projects)]) {
        out.push({ order: 'form', line: name, base: null, head: null, worse_by: null, threshold: 0, verdict: 'red', reason: FORM });
    }
    if (base.corpus !== undefined || head.corpus !== undefined) {
        const same = base.corpus?.sha256 !== undefined && base.corpus.sha256 === head.corpus?.sha256;
        out.push({ order: 'run', line: 'the corpus measured', base: null, head: null, worse_by: null, threshold: 0, verdict: same ? 'green' : 'red',
            reason: 'A run on another corpus, or on the same corpus changed, is no comparison with the base: its truth is another.' });
    }
    if (base.head !== undefined || head.head !== undefined) {
        const same = typeof base.head?.bench === 'string' && base.head.bench === head.head?.bench;
        out.push({ order: 'run', line: 'the base measured by the head\'s bench', base: null, head: null, worse_by: null, threshold: 0, verdict: same ? 'green' : 'red',
            reason: 'A base another bench measured -- other reads, scores or lines -- nets the bench\'s changes against the unit\'s: it is recorded again with the head\'s bench, on the branch point\'s tree.' });
        out.push({ order: 'run', line: 'the base measured in the head\'s configuration', base: null, head: null, worse_by: null, threshold: 0,
            verdict: sameConfiguration(base.head?.judge, head.head?.judge) ? 'green' : 'red',
            reason: 'A base measured with another judge -- another runtime\'s fingerprint, another threshold, or none -- nets the configuration\'s changes against the unit\'s: it is recorded again with the head\'s judge, from a memo of its own.' });
    }
    if (branch !== undefined) {
        out.push({ order: 'run', line: 'the base measured at the head\'s branch point, on a clean tree', base: null, head: null, worse_by: null, threshold: 0,
            verdict: branch === true ? 'green' : 'red',
            reason: 'A base main has moved past, one of another line of commits, or one measured on changes of its own, nets a unit\'s changes against another\'s: it is recorded again at the branch point.' });
    }
    // Each order both sides hold, every line; an order one side lacks is red on its own line above.
    const formed = (o: OrderReport): boolean => Object.entries(ITEMS).every(([list, isOf]) => isOf(valueAt(o, ['items', list])));
    for (const order of ORDERS) {
        const b0 = base.orders[order];
        const h0 = head.orders[order];
        if (b0 === null || typeof b0 !== 'object' || h0 === null || typeof h0 !== 'object') continue;
        for (const t of lines) {
            let b: unknown;
            let h: unknown;
            if (t.items !== undefined) {
                b = 0;
                h = formed(b0) && formed(h0) ? itemsCount(t.items, b0.items, h0.items) : undefined;
            } else {
                b = valueAt(b0, t.path ?? []);
                h = valueAt(h0, t.path ?? []);
            }
            const scale = t.points ? 100 : 1;
            let worse: number | null = null;
            let red: boolean;
            if ((b !== null && typeof b !== 'number') || (h !== null && typeof h !== 'number')) red = true;
            else if (b === null && h === null) red = false;
            else if (b === null || h === null || Number.isNaN(b) || Number.isNaN(h)) red = true;
            else {
                worse = (t.worse === 'higher' ? h - b : b - h) * scale;
                if (t.relative === true) worse = b === 0 ? (worse > 0 ? Infinity : 0) : (100 * worse) / b;
                red = worse > t.threshold;
            }
            const num = (x: unknown): number | null => (typeof x === 'number' ? x : null);
            out.push({ order, line: t.line, base: num(b), head: num(h), worse_by: worse, threshold: t.threshold, verdict: red ? 'red' : 'green', reason: t.reason });
        }
    }
    return { green: out.every((l) => l.verdict === 'green'), lines: out };
}

/**
 * Whether the base was measured at the head's branch point from main on a clean tree: its commit is the merge base of the head and main
 * (GB_IDENTITY_MAIN names main's ref, origin/main by default), and its tree held no change of its own; null when git cannot tell.
 */
export function atBranchPoint(root: string, base: { readonly commit: string; readonly clean: boolean }, head: string): boolean | null {
    const main = process.env.GB_IDENTITY_MAIN ?? 'origin/main';
    try {
        const point = execFileSync('git', ['-C', root, 'merge-base', head, main], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        return base.clean && point === base.commit;
    } catch {
        return null;
    }
}

/** The verdict as lines of text: each line's order, name, base, head, and its colour; the reasons stay in the thresholds' file. */
export function verdictText(v: Verdict): string {
    const num = (x: number | null): string => (x === null ? 'none' : Number.isInteger(x) ? String(x) : x.toFixed(6));
    const rows = v.lines.map((l) => `${l.verdict.toUpperCase().padEnd(5)} ${l.order.padEnd(8)} ${l.line}: base ${num(l.base)}, head ${num(l.head)}`
        + (l.worse_by === null ? '' : `, worse by ${l.worse_by.toFixed(3)} against ${l.threshold}`));
    return `${rows.join('\n')}\nverdict: ${v.green ? 'green' : 'red'}\n`;
}

// A run's report judged again without the run: ./tools/node tools/identity-bench/verdict.ts <report.json> [<base.json>]; exit 1 when red.
if (invokedAsScript(import.meta.filename)) {
    const [reportPath, basePath = join(import.meta.dirname, 'base.json')] = process.argv.slice(2);
    if (reportPath === undefined) throw new Error('verdict.ts <report.json> [<base.json>]');
    type Recorded = Judged & { readonly head: { readonly commit: string; readonly clean: boolean } };
    const head = JSON.parse(readFileSync(reportPath, 'utf8')) as Recorded;
    const base = JSON.parse(readFileSync(basePath, 'utf8')) as Recorded;
    // A report and a base are judged with their corpus and their head, which every run writes: one without either is refused.
    for (const [side, r] of [['report', head], ['base', base]] as const) {
        if (typeof r.corpus?.sha256 !== 'string' || typeof r.head?.commit !== 'string') throw new Error(`the ${side} has no corpus or no head: refused`);
    }
    const v = verdictOf(base, head, thresholds(), atBranchPoint(join(import.meta.dirname, '..', '..'), base.head, head.head.commit));
    process.stdout.write(verdictText(v));
    process.exitCode = v.green ? 0 : 1;
}
