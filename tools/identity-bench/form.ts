// The form of a report and of a base, declared once and read whenever either is judged: both orders; every measure a line of the
// thresholds names; every list of items the lines of items count from; and each project's numbers the paired intervals draw. What
// one side lacks refuses the run, by its name and its side; a share with nothing under it is null, which is no absence, and only a
// share may be. The lines themselves are held to it: a measure or a line of items no line judges, a line judging what the form does not
// declare, or one whose direction, unit, threshold or reason is not as declared, is refused, so a line taken out or weakened is red.

import type { Threshold } from './verdict.ts';

export const ORDERS = ['forward', 'reversed'] as const;

type How = { readonly worse: 'higher' | 'lower'; readonly points: boolean; readonly relative?: true };
const up: How = { worse: 'higher', points: false };
const down: How = { worse: 'lower', points: false };
const share: How = { worse: 'higher', points: true };

/** The measures the verdict reads, by their path in an order's report, each judged by one line of the thresholds as declared here. */
export const JUDGED: ReadonlyArray<{ readonly path: readonly string[] } & How> = [
    { path: ['read', 'stages not succeeded'], ...up }, { path: ['read', 'jobs left before the read'], ...up },
    { path: ['read', 'pages read'], ...down }, { path: ['read', 'documents read'], ...down },
    { path: ['excluded', 'scored'], ...down }, { path: ['excluded', 'multi_entity_span'], ...up },
    { path: ['measures', 'project', 'share_split'], ...share }, { path: ['measures', 'project', 'share_merged'], ...share },
    { path: ['measures', 'doc', 'share_split'], ...share }, { path: ['measures', 'doc', 'share_merged'], ...share },
    { path: ['measures', 'by_kind', 'PERSON', 'share_split'], ...share }, { path: ['measures', 'by_kind', 'ORGANIZATION', 'share_split'], ...share },
    { path: ['measures', 'by_kind', 'LOCATION', 'share_split'], ...share },
    { path: ['measures', 'project', 'persons_in_merged_class'], ...up }, { path: ['measures', 'project', 'pairs_merged_by_kind', 'PERSON'], ...up },
    { path: ['measures', 'project', 'pairs_split'], ...up, relative: true }, { path: ['measures', 'project', 'pairs_merged'], ...up },
    { path: ['questions', 'names'], ...down }, { path: ['questions', 'reaches_entity'], ...down },
    { path: ['questions', 'mean_share_reached'], worse: 'lower', points: true }, { path: ['questions', 'reaches_other_entity'], ...up },
    { path: ['replay', 'persons', 'any_step'], ...up }, { path: ['replay', 'persons', 'passing'], ...up },
    { path: ['replay', 'pairs_with_person', 'end'], ...up }, { path: ['replay', 'pairs_with_person', 'any_step'], ...up },
    { path: ['replay', 'pairs_with_person', 'passing'], ...up },
];
export const MEASURES: ReadonlyArray<readonly string[]> = JUDGED.map((j) => j.path);

/** The counters of what a run read that a line names: written by every report, zero where nothing was counted. */
export const COUNTERS = MEASURES.filter((p) => p[0] === 'read').map((p) => p[1]!);

/** The lines of items, each judged by one line of the thresholds. */
export const ITEM_LINES = ['pages lost', 'mentions lost', 'mention pairs joined', 'mention pairs joined with a person', 'person mention pairs parted',
    'mention pairs joined with a span of several entities', 'person identities of newly measured mentions alone',
    'mentions newly under a span of several entities', 'mentions newly under a tag of another type', 'questions lost', 'questions reaching less',
    'questions newly reaching another entity', 'persons newly merged at a step', 'pairs with a person newly merged at a step'] as const;
export type ItemsLine = (typeof ITEM_LINES)[number];

const isInt = (x: unknown): boolean => Number.isInteger(x);
const isList = (x: unknown, each: (y: unknown) => boolean): boolean => Array.isArray(x) && x.every(each);
const isTuple = (x: unknown, ...each: Array<(y: unknown) => boolean>): boolean => Array.isArray(x) && x.length === each.length && each.every((f, i) => f(x[i]));
const isString = (x: unknown): boolean => typeof x === 'string';

/** Each list of items the lines of items count from, with the form of its every element. */
export const ITEMS: Readonly<Record<string, (x: unknown) => boolean>> = {
    pages_read: (x) => isList(x, isString),
    not_measured: (x) => isList(x, isInt),
    multi_entity: (x) => isList(x, (m) => isTuple(m, isInt, isInt)),
    mistyped: (x) => isList(x, isInt),
    mentions: (x) => isList(x, (m) => isTuple(m, isInt, isInt, isString)),
    entities: (x) => x !== null && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every((e) => isTuple(e, isString, isInt)),
    questions_reached: (x) => isList(x, isInt),
    question_reach: (x) => isList(x, (q) => isTuple(q, isInt, isInt, (o) => isList(o, isString), isInt)),
    replay_persons: (x) => isList(x, isString),
    replay_pairs: (x) => isList(x, isString),
};

/** Each project's numbers the paired intervals read, under `measures.by_project`. */
export const INTERVAL = ['entities_split', 'entities_2plus', 'tags_merged', 'tags_2plus', 'pairs_split', 'pairs_merged'] as const;

/** What a path reaches in a report: undefined where it reaches nothing, which is an absence. */
export function valueAt(report: unknown, path: readonly string[]): unknown {
    let v: unknown = report;
    for (const key of path) v = v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>)[key] : undefined;
    return v;
}

const isOrder = (x: unknown): boolean => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * What a side lacks of the form, each by its name: an order; a measure, which is a number or null; a list of items, or one not of its
 * form; a project's numbers for the intervals, for each of `projects`. None when it holds the form whole.
 */
export function absences(side: 'base' | 'head', report: unknown, projects: readonly string[]): string[] {
    const out: string[] = [];
    for (const order of ORDERS) {
        const o = valueAt(report, ['orders', order]);
        if (!isOrder(o)) { out.push(`the ${side} has no order ${order}`); continue; }
        for (const { path, points } of JUDGED) {
            const v = valueAt(o, path);
            if (v === undefined) out.push(`the ${side} has no ${path.join('.')} in ${order}`);
            else if (v === null ? !points : typeof v !== 'number') out.push(`the ${side}'s ${path.join('.')} in ${order} is ${v === null ? 'null, which only a share may be' : 'no number'}`);
        }
        for (const [list, formed] of Object.entries(ITEMS)) {
            const v = valueAt(o, ['items', list]);
            if (v === undefined) out.push(`the ${side} has no items.${list} in ${order}`);
            else if (!formed(v)) out.push(`the ${side}'s items.${list} in ${order} is not of its form`);
        }
        if (!isOrder(valueAt(o, ['measures', 'by_project']))) out.push(`the ${side} has no measures.by_project in ${order}`);
        for (const p of projects) {
            if (!isOrder(valueAt(o, ['measures', 'by_project', p]))) { out.push(`the ${side} has no measures.by_project.${p} in ${order}`); continue; }
            for (const n of INTERVAL) if (typeof valueAt(o, ['measures', 'by_project', p, n]) !== 'number') out.push(`the ${side} has no measures.by_project.${p}.${n} in ${order}`);
        }
    }
    return out;
}

/** The projects either side holds numbers of, in either order: each must be held by both. */
export function projectsOf(...reports: unknown[]): string[] {
    const all = new Set<string>();
    for (const r of reports) for (const order of ORDERS) {
        const by = valueAt(r, ['orders', order, 'measures', 'by_project']);
        if (isOrder(by)) for (const p of Object.keys(by as object)) all.add(p);
    }
    return [...all].sort();
}

/** What the lines leave unjudged of the form, or judge beyond it, each by its name: none when they judge it whole, each thing once. */
export function unjudged(lines: readonly Threshold[]): string[] {
    const out: string[] = [];
    const named = (t: Threshold): string => (t.path !== undefined ? t.path.join('.') : `the items line "${t.items ?? ''}"`);
    for (const path of MEASURES) {
        const n = lines.filter((t) => t.path !== undefined && t.path.join('\u0000') === path.join('\u0000')).length;
        if (n !== 1) out.push(n === 0 ? `no line of the thresholds judges ${path.join('.')}` : `${n} lines of the thresholds judge ${path.join('.')}`);
    }
    for (const kind of ITEM_LINES) {
        const n = lines.filter((t) => t.items === kind).length;
        if (n !== 1) out.push(n === 0 ? `no line of the thresholds judges the items line "${kind}"` : `${n} lines of the thresholds judge the items line "${kind}"`);
    }
    for (const t of lines) {
        const declared = (t.path === undefined) !== (t.items === undefined)
            && (t.path === undefined || MEASURES.some((p) => p.join('\u0000') === t.path!.join('\u0000')))
            && (t.items === undefined || (ITEM_LINES as readonly string[]).includes(t.items));
        if (!declared) { out.push(`the thresholds' line "${t.line}" judges ${named(t)}, which the form does not declare`); continue; }
        // As the form declares the measure judged: its direction, its unit, whether relative; a line of items in units, higher worse.
        const how: How = t.path !== undefined ? JUDGED.find((j) => j.path.join('\u0000') === t.path!.join('\u0000'))! : up;
        const wrong = [t.worse !== how.worse ? `worse "${String(t.worse)}", not "${how.worse}"` : '', t.points !== how.points ? `points ${String(t.points)}, not ${how.points}` : '',
            (t.relative ?? false) !== (how.relative ?? false) ? `relative ${String(t.relative)}` : '',
            typeof t.threshold !== 'number' || !Number.isFinite(t.threshold) || t.threshold < 0 ? 'no threshold of zero or more' : '',
            typeof t.reason !== 'string' || t.reason.trim() === '' ? 'no reason' : ''].filter(Boolean);
        if (wrong.length > 0) out.push(`the thresholds' line "${t.line}" judges ${named(t)} with ${wrong.join(', ')}`);
    }
    return out;
}
