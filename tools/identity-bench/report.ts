// A run's report: per order, what the product gave back of the corpus and what it lost, by reason; what the truth left out, by
// reason; every measure by scope, type and project; the questions' reach; where it breaks, by kind and group; and each item's outcome,
// so that a loss a gain offsets is still seen. Counts, ids and hashes alone: no text of a document, a name or a question,
// and nothing that differs between two runs of one head, whose times are written apart.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { breaksOf, type BreakItems, type Breaks } from './breaks.ts';
import { readTruth, type Project, type Side } from './corpus.ts';
import type { Order, ProjectRun } from './drive.ts';
import { COUNTERS, INTERVAL, ITEMS, MEASURES, ORDERS, valueAt } from './form.ts';
import { align, fullStats, questionReach, type Excluded, type FullStats, type Mention, type Reach, type Row } from './score.ts';
import type { Configuration } from './verdict.ts';

/**
 * Each item's outcome, by id and by its index in the truth's order: pages, mentions left out by reason, each measured mention's class (the
 * least index under its identity, a span of several entities' mentions counted) and entity, each of those mentions with its class, entity
 * pairs and counts of identities, each question name's reach.
 */
export type Items = {
    readonly pages_read: string[]; readonly not_measured: number[]; readonly multi_entity: Array<[number, number]>; readonly mistyped: number[];
    readonly mentions: Array<[number, number, string]>; readonly merged_pairs: string[];
    readonly entities: Record<string, [string, number]>; readonly questions_reached: number[]; readonly question_reach: Array<[number, number, string[], number]>;
    /** The persons merged at any step and the pairs of entities with a person among them, by project and ids (replay.ts); those of the last step apart. */
    readonly replay_persons: string[]; readonly replay_pairs: string[]; readonly replay_end_persons: string[]; readonly replay_end_pairs: string[];
    /** Each break by its ids (breaks.ts), which no line judges. */
    readonly breaks: BreakItems;
};

/** Merges with a person in one unit, summed over an order's projects (replay.ts, Merges): at the last step, at any step, and passing. */
export type MergesCount = { readonly end: number; readonly any_step: number; readonly passing: number };

export type OrderReport = {
    readonly read: Record<string, number>;
    readonly lost: ReadonlyArray<{ readonly project: string; readonly id: string; readonly reason: string }>;
    readonly excluded: Excluded;
    readonly measures: FullStats;
    readonly questions: Reach;
    /** The persons merged with another entity and the pairs of entities with a person among them, each step replayed. */
    readonly replay: { readonly persons: MergesCount; readonly pairs_with_person: MergesCount };
    /** Where the run breaks, by kind and group (breaks.ts): counts no line of the thresholds judges. */
    readonly breaks: Breaks;
    readonly items: Items;
};

export type Report = {
    readonly head: { readonly commit: string; readonly clean: boolean; readonly bench: string; readonly judge: Configuration | null };
    readonly corpus: {
        readonly side: Side; readonly projects: number; readonly documents: number; readonly pages: number; readonly questions: number; readonly sha256: string;
    };
    readonly orders: Partial<Record<Order, OrderReport>>;
};

/** The corpus's files the bench reads, hashed whole in the order of their paths: the projects' views and maps, pass A's truth, the split, the groups. */
export function corpusHash(folder: string, projects: readonly string[]): string {
    const files: string[] = [join(folder, 'SPLIT.json'), join(folder, 'units.json')];
    for (const p of projects) {
        const dir = join(folder, 'views', p);
        for (const name of readdirSync(dir).sort()) if (/\.(view\.txt|map\.json)$/u.test(name) && statSync(join(dir, name)).isFile()) files.push(join(dir, name));
        const truth = join(folder, 'truth', 'A', `${p}.mentions.jsonl`);
        try { statSync(truth); files.push(truth); } catch { /* a project with no truth file has no mention to measure */ }
    }
    const h = createHash('sha256');
    for (const f of files) h.update(`${relative(folder, f)}\u0000${createHash('sha256').update(readFileSync(f)).digest('hex')}\n`);
    return h.digest('hex');
}

const ascending = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The items of the measured mentions: the pairs of entities under one identity, and each entity's kind and count of identities. */
function itemsOf(rows: readonly Row[]): Pick<Items, 'merged_pairs' | 'entities'> {
    const byIdentity = new Map<string, Set<string>>();
    const byEntity = new Map<string, Set<string>>();
    const kinds = new Map<string, string>();
    for (const r of rows) {
        const id = `${r.project}\t${r.identity}`;
        const e = `${r.project}\t${r.entity}`;
        if (!byIdentity.has(id)) byIdentity.set(id, new Set());
        byIdentity.get(id)!.add(r.entity);
        if (!byEntity.has(e)) byEntity.set(e, new Set());
        byEntity.get(e)!.add(r.identity);
        kinds.set(e, r.kind);
    }
    const pairs = new Set<string>();
    for (const [id, entities] of byIdentity) {
        const project = id.split('\t')[0]!;
        const list = [...entities].sort(ascending);
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) pairs.add(`${project}\t${list[i]}\t${list[j]}`);
    }
    const entities: Record<string, [string, number]> = {};
    for (const e of [...byEntity.keys()].sort(ascending)) entities[e] = [kinds.get(e)!, byEntity.get(e)!.size];
    return { merged_pairs: [...pairs].sort(ascending), entities };
}

/** One order's report from its projects' runs, and the truth of the same projects, on their pages and on their questions. */
export function orderReport(ids: readonly string[], truth: readonly Mention[], questionTruth: readonly Mention[], runs: readonly ProjectRun[]): OrderReport {
    const { rows, excluded, spanned, parts, uncovered } = align(truth, runs.flatMap((r) => r.pages));
    const beside = [...spanned, ...parts];
    const q = align(questionTruth, runs.flatMap((r) => r.questions));
    // Every counter a line of the thresholds names is written, zero where nothing was counted: an absent one is refused (form.ts).
    const read: Record<string, number> = Object.fromEntries(COUNTERS.map((k) => [k, 0]));
    for (const r of runs) for (const [k, v] of Object.entries(r.counts)) read[k] = (read[k] ?? 0) + v;
    const sorted = Object.fromEntries(Object.entries(read).sort(([a], [b]) => ascending(a, b)));
    // The documents' identities a question's reaches are identity.ts's answer, carried on its span.
    const questions = questionReach(rows, q.rows, q.excluded, (_project, _identity, reaches) => {
        if (reaches === undefined) throw new Error('a question\'s identity without the documents\' identities it reaches');
        return new Set(reaches);
    }, beside);
    const summed = (of: (r: ProjectRun) => { readonly end: number; readonly anyStep: number; readonly passing: number }): MergesCount => ({
        end: runs.reduce((n, r) => n + of(r).end, 0), any_step: runs.reduce((n, r) => n + of(r).anyStep, 0), passing: runs.reduce((n, r) => n + of(r).passing, 0),
    });
    const measured = new Set(rows.map((r) => r.index));
    // An identity's class over its measured mentions and those under a span of several entities, so that the two lists name it alike.
    const least = new Map<string, number>();
    for (const r of [...rows, ...spanned]) {
        const k = `${r.project}\t${r.identity}`;
        least.set(k, Math.min(least.get(k) ?? r.index, r.index));
    }
    const breaks = breaksOf({ truth, questionTruth, rows, beside, uncovered, reach: questions.per, runs, classOf: (project, identity) => least.get(`${project}\t${identity}`)! });
    return {
        read: sorted, lost: runs.flatMap((r) => r.lost.map((l) => ({ project: r.project, ...l }))), excluded, measures: fullStats(rows, ids, beside),
        questions, replay: { persons: summed((r) => r.replay.persons), pairs_with_person: summed((r) => r.replay.pairsWithPerson) }, breaks: breaks.counts,
        items: {
            pages_read: runs.flatMap((r) => r.pages.map((p) => `${p.project}\t${p.doc}\t${p.page}`)).sort(ascending),
            not_measured: truth.map((_, i) => i).filter((i) => !measured.has(i)),
            multi_entity: spanned.map((m) => [m.index, least.get(`${m.project}\t${m.identity}`)!] as [number, number]),
            mistyped: rows.filter((r) => r.type !== r.kind).map((r) => r.index),
            mentions: rows.map((r) => [r.index, least.get(`${r.project}\t${r.identity}`)!, `${r.project}\t${r.entity}`] as [number, number, string]),
            ...itemsOf(rows),
            questions_reached: questions.reached, question_reach: questions.per,
            replay_persons: runs.flatMap((r) => r.replay.anyStep.persons.map((e) => `${r.project}\t${e}`)).sort(ascending),
            replay_pairs: runs.flatMap((r) => r.replay.anyStep.pairs.map((e) => `${r.project}\t${e}`)).sort(ascending),
            replay_end_persons: runs.flatMap((r) => r.replay.end.persons.map((e) => `${r.project}\t${e}`)).sort(ascending),
            replay_end_pairs: runs.flatMap((r) => r.replay.end.pairs.map((e) => `${r.project}\t${e}`)).sort(ascending),
            breaks: breaks.items,
        },
    };
}

/** The truth of a corpus's projects in the order of their ids: pass A's, on the pages and on the questions. */
export function corpusTruth(folder: string, projects: readonly Project[]): { readonly truth: Mention[]; readonly questionTruth: Mention[] } {
    return { truth: projects.flatMap((p) => readTruth(folder, 'A', p, false)), questionTruth: projects.flatMap((p) => readTruth(folder, 'A', p, true)) };
}

/** The report's text: its keys in the order they were built, two spaces of indent, one line at its end. */
export const reportText = (report: unknown): string => `${JSON.stringify(report, null, 2)}\n`;

/** What a base keeps of a report: its head and corpus, and of each order what the verdict and the intervals read, as the form declares it. */
export function baseOf(report: { readonly head?: unknown; readonly corpus?: unknown; readonly orders: Partial<Record<Order, OrderReport>> }): Record<string, unknown> {
    const orders: Record<string, unknown> = {};
    for (const order of ORDERS) {
        const r = report.orders[order];
        if (r === undefined) continue;
        const kept: Record<string, unknown> = {};
        const put = (path: readonly string[], value: unknown): void => {
            let at = kept;
            for (const key of path.slice(0, -1)) at = (at[key] ??= {}) as Record<string, unknown>;
            at[path.at(-1)!] = value;
        };
        for (const path of MEASURES) put(path, valueAt(r, path));
        for (const p of Object.keys(r.measures.by_project).sort(ascending)) for (const n of INTERVAL) put(['measures', 'by_project', p, n], r.measures.by_project[p]![n]);
        for (const list of Object.keys(ITEMS)) put(['items', list], valueAt(r, ['items', list]));
        orders[order] = kept;
    }
    return { ...(report.head === undefined ? {} : { head: report.head }), ...(report.corpus === undefined ? {} : { corpus: report.corpus }), orders };
}

/** A base's text: broken where an object holds orders, an order's parts, its measures, its projects or its items; each value below on a line of its own. */
export function baseText(base: unknown): string {
    const BROKEN = new Set<string>(['orders', ...ORDERS, 'measures', 'by_project', 'items']);
    const write = (key: string | null, v: unknown, depth: number): string => {
        const object = v !== null && typeof v === 'object' && !Array.isArray(v);
        const holdsOrders = object && depth === 1 && ORDERS.some((o) => o in (v as object));
        if (!object || !(depth === 0 || holdsOrders || (key !== null && BROKEN.has(key)))) return JSON.stringify(v);
        const lines = Object.entries(v as Record<string, unknown>).map(([k, x]) => `${' '.repeat(depth + 1)}${JSON.stringify(k)}: ${write(k, x, depth + 1)}`);
        return `{\n${lines.join(',\n')}\n${' '.repeat(depth)}}`;
    };
    return `${write(null, base, 0)}\n`;
}
