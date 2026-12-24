// What a brief's names come to, and what the agent's first completion carries of the writes its shown briefs name, the measurement on
// derived text. A name a brief writes is aligned as a page's true mention is (score.ts, align): in clear where no span of
// its brief's read covers it, of no identity under a card or a value, under a span of several entities, or under an identity, which joins
// its entity where a measured mention of that entity's pages holds it, merges it with another where only another entity's do, and where
// none does parts it -- a duplicate, an error as much as a merge --, or stands for an entity no page measures; and apart from that, each
// identity its spans carry reaches its entity, or another, on any span of the pages, a span of several entities and a part among them. Of
// the rows an answer shows before its agent's first step, what the core keeps of their source within its bound is replayed as it keeps it
// (services/core/src/answer/source.ts, sourceWithin): the writes it names and leaves out, each by why, and the forms only those hold.

import { MAX_CONTINUATION_CHARS, type DerivedSourceWrite } from '../../packages/masker-wire/src/index.ts';
import { showFound } from '../../services/core/src/answer/tools.ts';
import { ShownRows, type ShownRow } from '../../services/core/src/answer/reads.ts';
import { SOURCE_BOUNDS, sourceWithin, type SourceBounds, type SourceText } from '../../services/core/src/answer/source.ts';
import { KINDS, align, type Kind, type Mention, type PageRead, type Row, type Spanned } from './score.ts';

/**
 * The rows an agent's first search is read beside, as the answer shows them before its first step (services/core/src/answer/serve.ts):
 * the rows its question found, each passage and its document's brief, then the brief of each document of its first context, the newest.
 */
export function firstShown(found: Parameters<typeof showFound>[0], context: readonly string[]): ShownRows {
    const shown = new ShownRows();
    // A recorded run's row that names nothing displacing it is displaced by none, and one that names no copy or value beside it holds none.
    showFound(found.map((row) => ({ ...row, displaced: row.displaced ?? null, alsoSaid: row.alsoSaid ?? [], beside: row.beside ?? [], moved: row.moved ?? [] })), shown);
    for (const documentId of context) shown.list({ kind: 'brief', documentId });
    return shown;
}

export const BRIEF_OUTCOMES = ['unread', 'clear', 'no_identity', 'several', 'joined', 'merged', 'absent', 'parted'] as const;
export type BriefOutcome = (typeof BRIEF_OUTCOMES)[number];

/**
 * A name of a brief, by its place in the brief's text: its entity, its kind, what it came to and the identity it carries, if any; whether
 * an identity its spans carry holds a span of its entity's pages, and the other entities whose spans one holds.
 */
export type BriefItem = {
    readonly project: string; readonly doc: string; readonly start: number; readonly end: number; readonly entity: string; readonly kind: Kind;
    readonly outcome: BriefOutcome; readonly identity: string | null; readonly right: boolean; readonly others: readonly string[];
};

export type BriefCounts = Record<Kind | 'all', Record<BriefOutcome, number>>;

/** Of a kind's names, and of all: those whose identity reaches their entity, those that reach another, and the other entities reached. */
export type BriefLinks = Record<Kind | 'all', { right: number; other: number; others: number }>;

const zero = (): Record<BriefOutcome, number> => Object.fromEntries(BRIEF_OUTCOMES.map((o) => [o, 0])) as Record<BriefOutcome, number>;

/**
 * Each true mention of the briefs, `truth` on the page `brief` of its document, against the briefs' spans and the measured mentions of the
 * same project's pages (`pageRows`, align's rows): its outcome, counted by kind and in all; and against every span of the pages, `beside`
 * the measured ones -- align's spans of several entities and parts --, the entities each identity it carries reaches, counted alike.
 */
export function briefOutcomes(truth: readonly Mention[], briefs: readonly PageRead[], pageRows: readonly Row[], beside: readonly Spanned[] = []): {
    readonly items: BriefItem[]; readonly counts: BriefCounts; readonly links: BriefLinks;
} {
    const aligned = align(truth, briefs);
    const of = new Map<number, { outcome: BriefOutcome; identity: string | null }>();
    for (const i of aligned.uncovered) of.set(i, { outcome: 'clear', identity: null });
    for (const s of aligned.spanned) of.set(s.index, { outcome: 'several', identity: s.identity });
    // The identities each entity's pages hold, and the entities each identity's pages hold, in the brief's project.
    const holds = new Map<string, Set<string>>();
    const owners = new Map<string, Set<string>>();
    const at = (p: string, x: string) => `${p}\u0000${x}`;
    for (const r of pageRows) {
        (holds.get(at(r.project, r.entity)) ?? holds.set(at(r.project, r.entity), new Set()).get(at(r.project, r.entity))!).add(r.identity);
        (owners.get(at(r.project, r.identity)) ?? owners.set(at(r.project, r.identity), new Set()).get(at(r.project, r.identity))!).add(r.entity);
    }
    for (const r of aligned.rows) {
        const mine = holds.get(at(r.project, r.entity))?.has(r.identity) === true;
        const others = [...(owners.get(at(r.project, r.identity)) ?? [])].some((e) => e !== r.entity);
        const measured = holds.has(at(r.project, r.entity));
        of.set(r.index, { outcome: mine ? 'joined' : others ? 'merged' : measured ? 'parted' : 'absent', identity: r.identity });
    }
    // The entities each identity holds a span of, on the pages; and the identities each name's spans carry, its own and its parts'.
    const reach = new Map<string, Set<string>>();
    for (const r of [...pageRows, ...beside]) (reach.get(at(r.project, r.identity)) ?? reach.set(at(r.project, r.identity), new Set()).get(at(r.project, r.identity))!).add(r.entity);
    const carried = new Map<number, Set<string>>();
    for (const s of [...aligned.rows, ...aligned.spanned, ...aligned.parts]) (carried.get(s.index) ?? carried.set(s.index, new Set()).get(s.index)!).add(s.identity);
    const read = new Set(briefs.map((b) => at(b.project, b.doc)));
    const items = truth.map((m, i) => {
        const o = of.get(i) ?? (read.has(at(m.project, m.doc)) ? { outcome: 'no_identity' as const, identity: null } : { outcome: 'unread' as const, identity: null });
        const reached = new Set([...(carried.get(i) ?? [])].flatMap((id) => [...(reach.get(at(m.project, id)) ?? [])]));
        return { project: m.project, doc: m.doc, start: m.start, end: m.end, entity: m.entity, kind: m.kind, outcome: o.outcome, identity: o.identity,
            right: reached.has(m.entity), others: [...reached].filter((e) => e !== m.entity).sort() };
    });
    const counts = Object.fromEntries([...KINDS, 'all'].map((k) => [k, zero()])) as BriefCounts;
    for (const x of items) { counts[x.kind][x.outcome] += 1; counts.all[x.outcome] += 1; }
    const links = Object.fromEntries([...KINDS, 'all'].map((k) => [k, { right: 0, other: 0, others: 0 }])) as BriefLinks;
    for (const x of items) {
        for (const k of [x.kind, 'all'] as const) {
            links[k].right += x.right ? 1 : 0;
            links[k].other += x.others.length > 0 ? 1 : 0;
            links[k].others += x.others.length;
        }
    }
    return { items, counts, links };
}

/** The briefs' names measured against the pages' every span: `pageTruth` aligned on `pages`, its measured mentions and beside them the rest. */
export function briefsOf(truth: readonly Mention[], briefs: readonly PageRead[], pageTruth: readonly Mention[], pages: readonly PageRead[]) {
    const page = align(pageTruth, pages);
    return briefOutcomes(truth, briefs, page.rows, [...page.spanned, ...page.parts]);
}

/**
 * What a completion's source left out: the writes its texts name, those kept, those left out and why -- the writes' cap, the bounds on its
 * units and bytes, or neither, left with every bound lifted --, the forms and classes only those left out hold, and only those the cap did.
 */
export type LeftOut = {
    readonly named: number; readonly kept: number; readonly left: number; readonly cap: number; readonly size: number; readonly sameText: number;
    readonly forms: number; readonly classes: number; readonly capForms: number; readonly capClasses: number;
};

/**
 * Of the writes `named` a completion's shown texts name, own or through a derived write, the `kept` its source carries: those left out, by
 * whether the source keeps them with the writes' cap lifted (`capless`), or only with every bound lifted (`unbounded`), or never; and the
 * forms of a class, by `classOf`, that a write left out holds and no kept one does, and the classes none of whose forms a kept write holds.
 */
export function leftOut(named: readonly string[], kept: ReadonlySet<string>, capless: ReadonlySet<string>, unbounded: ReadonlySet<string>,
    formsOf: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>, classOf: (id: string) => string): LeftOut {
    const keptForms = new Set<string>();
    const keptClasses = new Set<string>();
    const all = [...new Set(named)];
    for (const ns of all.filter((n) => kept.has(n))) {
        for (const [id, forms] of formsOf.get(ns) ?? []) {
            keptClasses.add(classOf(id));
            for (const f of forms) keptForms.add(`${classOf(id)}\u0000${f}`);
        }
    }
    const lost = (out: readonly string[]) => {
        const forms = new Set<string>();
        const classes = new Set<string>();
        for (const ns of out) {
            for (const [id, list] of formsOf.get(ns) ?? []) {
                for (const f of list) if (!keptForms.has(`${classOf(id)}\u0000${f}`)) forms.add(`${classOf(id)}\u0000${f}`);
                if (!keptClasses.has(classOf(id))) classes.add(classOf(id));
            }
        }
        return { forms: forms.size, classes: classes.size };
    };
    const left = all.filter((n) => !kept.has(n));
    const capped = left.filter((n) => capless.has(n));
    const [any, cap] = [lost(left), lost(capped)];
    return {
        named: all.length, kept: all.length - left.length, left: left.length, cap: capped.length, size: left.filter((n) => !capless.has(n) && unbounded.has(n)).length,
        sameText: left.filter((n) => !unbounded.has(n)).length, forms: any.forms, classes: any.classes, capForms: cap.forms, capClasses: cap.classes,
    };
}

/**
 * The bound of the agent's first completion's source: the masker's, less what a completion takes off the body's bound (answer/source.ts) --
 * the continuation at its most; its binding, every wrap read, its model's call and its catalog left on it, met only past tens of megabytes.
 */
export const FIRST_COMPLETION_BOUNDS: SourceBounds = Object.freeze({ ...SOURCE_BOUNDS, bodyBytes: SOURCE_BOUNDS.bodyBytes - MAX_CONTINUATION_CHARS });

/** The writes shown texts name, own or through a derived write, each once. */
export const namedIn = (texts: ReadonlyMap<string, readonly SourceText[]>): string[] =>
    [...new Set([...texts.values()].flatMap((list) => list.flatMap((t) => [...t.namespaces, ...(t.named ?? [])])))];

/**
 * What the agent's first completion carries of the writes its shown `texts` name, of those `writes` holds, within FIRST_COMPLETION_BOUNDS as
 * the core packs it (sourceWithin), and what it leaves out, each write by why (leftOut): the same rows packed with the writes' cap lifted,
 * and with every bound lifted.
 */
export function firstCompletion(rows: readonly ShownRow[], texts: ReadonlyMap<string, readonly SourceText[]>, writes: ReadonlyMap<string, DerivedSourceWrite>, question: string,
    formsOf: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>, classOf: (id: string) => string): LeftOut {
    const keptWithin = (bounds: SourceBounds) => new Set(sourceWithin(rows, texts, writes, [], question, bounds).writes.map((w) => w.namespace));
    return leftOut(namedIn(texts).filter((ns) => writes.has(ns)), keptWithin(FIRST_COMPLETION_BOUNDS), keptWithin({ ...FIRST_COMPLETION_BOUNDS, writes: Infinity }),
        keptWithin({ units: Infinity, writes: Infinity, bodyBytes: Infinity }), formsOf, classOf);
}
