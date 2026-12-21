// The identity measures: whether the mentions of one real entity carry one identity, and the mentions of two carry two, within a
// document and across a project. A true mention is measured when a span of the product's read covers it and that span's identity is
// one entity's; what is left out is counted by its reason, never hidden, so the shares are conditioned on the measured mentions and
// say nothing of the masking's coverage. A span over several entities' mentions, and a mention's other span, put their entities beside
// their identity's. Every count follows the order of the truth's rows, so two runs of one input agree to the bit.

import { PythonRandom } from './pythonRandom.ts';

export const KINDS = ['PERSON', 'ORGANIZATION', 'LOCATION'] as const;
export type Kind = (typeof KINDS)[number];

/** A true mention: its page (the document's and the page's labels), its clear UTF-16 offsets, end exclusive, its entity and kind. */
export type Mention = {
    readonly project: string; readonly doc: string; readonly page: string;
    readonly start: number; readonly end: number; readonly entity: string; readonly kind: Kind;
};

/**
 * A span of the product's read over a page's clear text, the identity the read gives it (null for a tag that carries none), its type, a
 * question's reach (identity.ts), and its tag's own id, its node, before any class.
 */
export type Span = {
    readonly start: number; readonly end: number; readonly identity: string | null; readonly type?: string; readonly reaches?: readonly string[];
    readonly node?: string | null;
};

/** One page as the product reads it back: the spans over its clear text, each with a key unique in the run. */
export type PageRead = {
    readonly project: string; readonly doc: string; readonly page: string;
    readonly spans: ReadonlyArray<Span & { readonly key: string }>;
};

/** A measured mention: its entity and kind, the identity it carries, the key and the node of the span it was measured under, and where it stands. */
export type Row = {
    readonly project: string; readonly doc: string; readonly entity: string; readonly kind: Kind;
    readonly identity: string; readonly type?: string; readonly reaches?: readonly string[]; readonly span: string; readonly node?: string | null;
    readonly index: number; readonly page: string; readonly start: number; readonly end: number;
};

export type Excluded = { truth: number; scored: number; not_read: number; unmasked: number; no_identity: number; multi_entity_span: number };

/** A mention under a span of several entities, or under a span of its own no mention is measured under, by its index in the truth's order: beside that span's identity, which a question may reach, and its node. */
export type Spanned = { readonly project: string; readonly identity: string; readonly entity: string; readonly kind: Kind; readonly index: number; readonly node?: string | null };

const placeOf = (project: string, doc: string, page: string): string => JSON.stringify([project, doc, page]);

/**
 * Each true mention to the span that overlaps it most on its page, the first by start at a tie. Left out: its page was not read; no span
 * overlaps it, by index too; its span's identity is null; its span covers mentions of two entities or more, an identity's absence read
 * first. And each span no mention is measured under, of an identity, to the mention it overlaps most, the first at a tie: a part of it.
 */
export function align(truth: readonly Mention[], pages: readonly PageRead[]): { rows: Row[]; excluded: Excluded; spanned: Spanned[]; parts: Spanned[]; uncovered: number[] } {
    const spans = new Map<string, Array<Span & { readonly key: string }>>();
    for (const p of pages) {
        const at = placeOf(p.project, p.doc, p.page);
        const list = spans.get(at) ?? [];
        list.push(...p.spans);
        spans.set(at, list);
    }
    for (const list of spans.values()) list.sort((a, b) => a.start - b.start);
    const paired: Array<{ m: Mention; s: Span & { readonly key: string }; index: number }> = [];
    const covered = new Map<string, Set<string>>();
    const onPage = new Map<string, Array<{ m: Mention; index: number }>>();
    const uncovered: number[] = [];
    let notRead = 0;
    for (const [index, m] of truth.entries()) {
        const page = spans.get(placeOf(m.project, m.doc, m.page));
        if (page === undefined) { notRead++; continue; }
        onPage.set(placeOf(m.project, m.doc, m.page), [...(onPage.get(placeOf(m.project, m.doc, m.page)) ?? []), { m, index }]);
        let best: (Span & { readonly key: string }) | undefined;
        let most = 0;
        for (const s of page) {
            if (s.start >= m.end) break;
            const overlap = Math.min(m.end, s.end) - Math.max(m.start, s.start);
            if (overlap > most) { best = s; most = overlap; }
        }
        if (best === undefined) { uncovered.push(index); continue; }
        const entities = covered.get(best.key) ?? new Set<string>();
        entities.add(m.entity);
        covered.set(best.key, entities);
        paired.push({ m, s: best, index });
    }
    const rows: Row[] = [];
    let noIdentity = 0;
    const spanned: Spanned[] = [];
    for (const { m, s, index } of paired) {
        if (s.identity === null) noIdentity++;
        else if (covered.get(s.key)!.size > 1) spanned.push({ project: m.project, identity: s.identity, entity: m.entity, kind: m.kind, index, node: s.node });
        else rows.push({ project: m.project, doc: m.doc, entity: m.entity, kind: m.kind, identity: s.identity, type: s.type, reaches: s.reaches, span: s.key, node: s.node, index, page: m.page, start: m.start, end: m.end });
    }
    const parts: Spanned[] = [];
    for (const [at, page] of spans) {
        const mentions = [...(onPage.get(at) ?? [])].sort((a, b) => a.m.start - b.m.start);
        for (const s of page) {
            if (s.identity === null || covered.has(s.key)) continue;
            let best: { m: Mention; index: number } | undefined;
            let most = 0;
            for (const x of mentions) {
                const overlap = Math.min(x.m.end, s.end) - Math.max(x.m.start, s.start);
                if (overlap > most) { best = x; most = overlap; }
            }
            if (best !== undefined) parts.push({ project: best.m.project, identity: s.identity, entity: best.m.entity, kind: best.m.kind, index: best.index, node: s.node });
        }
    }
    return {
        rows, excluded: { truth: truth.length, scored: rows.length, not_read: notRead, unmasked: uncovered.length, no_identity: noIdentity, multi_entity_span: spanned.length },
        spanned, parts, uncovered,
    };
}

/** An assignment moves a measured mention, by its span's key, to another identity; a span it does not name keeps its own. */
export function assign(rows: readonly Row[], identities: ReadonlyMap<string, string>): Row[] {
    return rows.map((r) => ({ ...r, identity: identities.get(r.span) ?? r.identity }));
}

export type WorstClass = { project: string; entities: number; mentions: number; pairs_merged: number; kinds: Kind[] };

export type Stats = {
    mentions: number; entities_2plus: number; entities_split: number; tags_2plus: number; tags_merged: number;
    tags_merged_across_types: number; tags_merged_missed_by_type_rows: number;
    share_split: number | null; share_merged: number | null; b3_precision: number | null; b3_recall: number | null;
    pairs_split: number; pairs_merged: number; pairs_merged_by_kind: Record<string, number>;
    /**
     * Every person with a measured mention under an identity that holds another entity, measured or beside (Spanned); of them, those of
     * two measured mentions or more.
     */
    persons_in_merged_class: number; recurring_persons_in_merged_class: number; worst_class: WorstClass | null;
};

const pairs = (n: number): number => (n * (n - 1)) / 2;

function bump<K>(map: Map<K, number>, key: K, by = 1): void {
    map.set(key, (map.get(key) ?? 0) + by);
}

function sum(values: Iterable<number>): number {
    let total = 0;
    for (const v of values) total += v;
    return total;
}

/**
 * The measures over a scope, a project or a document of it: duplicates (an entity of two measured mentions or more under more than one
 * identity), merges (an identity of two or more over more than one entity), B-cubed, the split and merged pairs, the merges across
 * types and those no row by type counts, the persons that share an identity with another entity, and the worst merged identity.
 */
export function stats(rows: readonly Row[], scope: 'project' | 'doc' = 'project', spanned: readonly Spanned[] = []): Stats {
    const unit = (r: Row): string => (scope === 'doc' ? JSON.stringify([r.project, r.doc]) : JSON.stringify([r.project]));
    const es = new Map<string, Map<string, number>>();
    const cs = new Map<string, Map<string, number>>();
    const kindOf = new Map<string, Kind>();
    const projectOf = new Map<string, string>();
    for (const r of rows) {
        const u = unit(r);
        const ek = JSON.stringify([u, r.entity]);
        const ck = JSON.stringify([u, r.identity]);
        if (!es.has(ek)) es.set(ek, new Map());
        bump(es.get(ek)!, r.identity);
        if (!cs.has(ck)) cs.set(ck, new Map());
        bump(cs.get(ck)!, r.entity);
        kindOf.set(ek, r.kind);
        projectOf.set(ck, r.project);
    }
    const kind = (ck: string, entity: string): Kind => kindOf.get(JSON.stringify([JSON.parse(ck)[0], entity]))!;
    const total = (m: Map<string, number>): number => sum(m.values());
    const recurring = [...es.values()].filter((m) => total(m) >= 2);
    const classes2 = [...cs.entries()].filter(([, m]) => total(m) >= 2);
    const merged = classes2.filter(([, m]) => m.size > 1);
    let across = 0;
    let missed = 0;
    for (const [ck, m] of merged) {
        const kinds = new Map<Kind, number>();
        const mentions = new Map<Kind, number>();
        for (const [e, z] of m) { bump(kinds, kind(ck, e)); bump(mentions, kind(ck, e), z); }
        if (kinds.size > 1) {
            across++;
            if (![...kinds.keys()].some((k) => kinds.get(k)! >= 2 && mentions.get(k)! >= 2)) missed++;
        }
    }
    const n = rows.length;
    const pairsE = sum([...es.values()].map((m) => pairs(total(m))));
    const pairsC = sum([...cs.values()].map((m) => pairs(total(m))));
    const pairsBoth = sum([...es.values()].flatMap((m) => [...m.values()].map(pairs)));
    let bp = 0;
    for (const m of cs.values()) bp += sum([...m.values()].map((z) => z * z)) / total(m);
    let br = 0;
    for (const m of es.values()) br += sum([...m.values()].map((z) => z * z)) / total(m);
    const byKind: Record<string, number> = Object.fromEntries([...KINDS, 'across'].map((k) => [k, 0]));
    for (const [ck, m] of cs) {
        const ents = [...m.entries()];
        for (let i = 0; i < ents.length; i++) {
            for (let j = i + 1; j < ents.length; j++) {
                const ka = kind(ck, ents[i]![0]);
                const kb = kind(ck, ents[j]![0]);
                const key = ka === kb ? ka : 'across';
                byKind[key] = (byKind[key] ?? 0) + ents[i]![1] * ents[j]![1];
            }
        }
    }
    // The entities a span of several entities or a mention's other span puts under an identity, in a project's scope: beside the measured ones.
    const beside = new Map<string, Set<string>>();
    if (scope === 'project') for (const s of spanned) {
        const ck = JSON.stringify([JSON.stringify([s.project]), s.identity]);
        if (!beside.has(ck)) beside.set(ck, new Set());
        beside.get(ck)!.add(s.entity);
    }
    const persons = new Set<string>();
    for (const [ck, m] of cs) {
        if (m.size < 2 && ![...(beside.get(ck) ?? [])].some((e) => !m.has(e))) continue;
        const u = JSON.parse(ck)[0] as string;
        for (const e of m.keys()) {
            const ek = JSON.stringify([u, e]);
            if (kindOf.get(ek) === 'PERSON') persons.add(ek);
        }
    }
    const recurringPersons = [...persons].filter((ek) => total(es.get(ek)!) >= 2).length;
    let worst: WorstClass | null = null;
    for (const [ck, m] of cs) {
        if (m.size < 2) continue;
        const tot = total(m);
        const w = pairs(tot) - sum([...m.values()].map(pairs));
        if (worst === null || w > worst.pairs_merged || (w === worst.pairs_merged && m.size > worst.entities)) {
            const kinds = [...new Set([...m.keys()].map((e) => kind(ck, e)))].sort();
            worst = { project: projectOf.get(ck)!, entities: m.size, mentions: tot, pairs_merged: w, kinds };
        }
    }
    const split = recurring.filter((m) => m.size > 1).length;
    return {
        mentions: n, entities_2plus: recurring.length, entities_split: split, tags_2plus: classes2.length, tags_merged: merged.length,
        tags_merged_across_types: across, tags_merged_missed_by_type_rows: missed,
        share_split: recurring.length ? split / recurring.length : null, share_merged: classes2.length ? merged.length / classes2.length : null,
        b3_precision: n ? bp / n : null, b3_recall: n ? br / n : null,
        pairs_split: pairsE - pairsBoth, pairs_merged: pairsC - pairsBoth, pairs_merged_by_kind: byKind,
        persons_in_merged_class: persons.size, recurring_persons_in_merged_class: recurringPersons, worst_class: worst,
    };
}

export type FullStats = {
    project: Stats; doc: Stats; by_kind: Record<Kind, Stats>; doc_by_kind: Record<Kind, Stats>;
    by_project: Record<string, Stats>; worst_project_split: string; worst_project_merged_pairs: string;
};

/** Every scope at once: the project and the document, each by type, and each project alone, with the worst project by two counts. */
export function fullStats(rows: readonly Row[], projects: readonly string[], spanned: readonly Spanned[] = []): FullStats {
    const ofKind = (k: Kind) => rows.filter((r) => r.kind === k);
    const byProject: Record<string, Stats> = {};
    for (const p of projects) byProject[p] = stats(rows.filter((r) => r.project === p), 'project', spanned.filter((s) => s.project === p));
    const worstBy = (value: (s: Stats) => number): string =>
        projects.reduce((best, p) => {
            const a = value(byProject[p]!);
            const b = value(byProject[best]!);
            return a > b || (a === b && p > best) ? p : best;
        }, projects[0]!);
    return {
        project: stats(rows, 'project', spanned), doc: stats(rows, 'doc'),
        by_kind: Object.fromEntries(KINDS.map((k) => [k, stats(ofKind(k))])) as Record<Kind, Stats>,
        doc_by_kind: Object.fromEntries(KINDS.map((k) => [k, stats(ofKind(k), 'doc')])) as Record<Kind, Stats>,
        by_project: byProject,
        worst_project_split: worstBy((s) => s.entities_split),
        worst_project_merged_pairs: worstBy((s) => s.pairs_merged),
    };
}

export type Reach = {
    names: number; reaches_entity: number; reaches_other_entity: number; entity_absent: number;
    mean_share_reached: number | null; alignment: Excluded; reached: number[];
    /** Each name by its index in the questions' truth: its entity's measured mentions it reaches, the other entities it reaches (below), its entity's measured. */
    per: Array<[number, number, string[], number]>;
};

/**
 * The questions' names: whether a name's identity, widened to the documents' identities `joined` gives (handed its span's reach),
 * reaches a measured mention of its entity, for what share, and another entity's; each name's item lists, by the truth's ids, every
 * other entity it reaches, beside its identity too (Spanned), a name whose entity has no measured mention kept as well.
 */
export function questionReach(
    rows: readonly Row[], questionRows: readonly Row[], questionExcluded: Excluded,
    joined: (project: string, identity: string, reaches?: readonly string[]) => ReadonlySet<string>, spanned: readonly Spanned[] = [],
): Reach {
    const entityTotals = new Map<string, number>();
    const identityEntities = new Map<string, Map<string, number>>();
    for (const r of rows) {
        bump(entityTotals, JSON.stringify([r.project, r.entity]));
        const k = JSON.stringify([r.project, r.identity]);
        if (!identityEntities.has(k)) identityEntities.set(k, new Map());
        bump(identityEntities.get(k)!, r.entity);
    }
    const spannedEntities = new Map<string, Set<string>>();
    for (const m of spanned) {
        const k = JSON.stringify([m.project, m.identity]);
        if (!spannedEntities.has(k)) spannedEntities.set(k, new Set());
        spannedEntities.get(k)!.add(m.entity);
    }
    let names = 0;
    let reached = 0;
    let other = 0;
    let absent = 0;
    const shares: number[] = [];
    const which: number[] = [];
    const per: Array<[number, number, string[], number]> = [];
    const ascending = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
    for (const q of questionRows) {
        const totalOf = entityTotals.get(JSON.stringify([q.project, q.entity])) ?? 0;
        let right = 0;
        let measuredOther = false;
        const others = new Set<string>();
        for (const u of joined(q.project, q.identity, q.reaches)) {
            const k = JSON.stringify([q.project, u]);
            for (const [e, z] of identityEntities.get(k) ?? []) {
                if (e === q.entity) right += z; else { others.add(e); measuredOther = true; }
            }
            for (const e of spannedEntities.get(k) ?? []) if (e !== q.entity) others.add(e);
        }
        per.push([q.index, right, [...others].sort(ascending), totalOf]);
        if (!totalOf) { absent++; continue; }
        names++;
        if (right > 0) { reached++; which.push(q.index); }
        if (measuredOther) other++;
        shares.push(right / totalOf);
    }
    return {
        names, reaches_entity: reached, reaches_other_entity: other, entity_absent: absent,
        mean_share_reached: shares.length ? sum(shares) / shares.length : null, alignment: questionExcluded, reached: which, per,
    };
}

export type Interval = [number, number];
export type Paired = { split: Interval; merged: Interval; pairs_split: Interval; pairs_merged: Interval; draws: number; seed: number };

/**
 * A paired bootstrap by project, b minus a: the projects drawn with replacement as Python's random.Random(seed).choices draws them,
 * the same draw for both; the shares in points, the pairs in counts; the 95% interval from the 251st to the 9,750th sorted value.
 */
export function pairedBoot(
    byA: Readonly<Record<string, Stats>>, byB: Readonly<Record<string, Stats>>, projects: readonly string[], draws = 10_000, seed = 215,
): Paired {
    const rng = new PythonRandom(seed);
    const xs = { split: [] as number[], merged: [] as number[], pairs_split: [] as number[], pairs_merged: [] as number[] };
    const share = (by: Readonly<Record<string, Stats>>, sample: readonly string[], num: keyof Stats, den: keyof Stats): number => {
        const d = sum(sample.map((p) => by[p]![den] as number));
        return d ? sum(sample.map((p) => by[p]![num] as number)) / d : 0;
    };
    for (let i = 0; i < draws; i++) {
        const sample = rng.choices(projects, projects.length);
        xs.split.push(100 * (share(byB, sample, 'entities_split', 'entities_2plus') - share(byA, sample, 'entities_split', 'entities_2plus')));
        xs.merged.push(100 * (share(byB, sample, 'tags_merged', 'tags_2plus') - share(byA, sample, 'tags_merged', 'tags_2plus')));
        xs.pairs_split.push(sum(sample.map((p) => byB[p]!.pairs_split - byA[p]!.pairs_split)));
        xs.pairs_merged.push(sum(sample.map((p) => byB[p]!.pairs_merged - byA[p]!.pairs_merged)));
    }
    const interval = (v: number[]): Interval => {
        v.sort((a, b) => a - b);
        return [v[Math.floor(0.025 * draws)]!, v[Math.floor(0.975 * draws) - 1]!];
    };
    return {
        split: interval(xs.split), merged: interval(xs.merged), pairs_split: interval(xs.pairs_split),
        pairs_merged: interval(xs.pairs_merged), draws, seed,
    };
}
