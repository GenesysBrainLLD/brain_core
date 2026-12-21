// The corpus's scorer: a prediction against the gold, per split and per type. Strict before anything is counted: the
// gold and the prediction are read by corpus.ts, which refuses an unknown id, a document predicted twice, an offset
// out of range, overlapping predicted spans of one document, an unknown type, a failed document with spans; and here,
// a document of the scored split left without a prediction (a prediction outside the split is checked, not counted).
// An entity is matched by a span of its type exactly, at its core (covering the bare name of a name, all of any other
// entity, inside its span) or by overlap: each as tp, fn, fp, precision, recall and F1 per type, a span over two
// entities counted once in precision. Leaks, the privacy measure: an entity, or its core, with a letter or digit no
// predicted span of any type covers, under --types too. And the affixes inside a span, the spurious spans (over no
// gold entity of any type) by negative, kind and type, the counts per kind, the failed documents apart and in no other
// number. As a script: <gold.jsonl> <predictions.jsonl> [--types A,B] [--split dev|test], printing the score as JSON.

import { readFileSync } from 'node:fs';
import { invokedAsScript } from '../../../../../tools/script.ts';
import type { EntityType } from '../../entities.ts';
import {
    CorpusRefused, ENTITY_TYPES, SPLITS, checkCorpus, checkPredictions, parseJsonl, type CorpusDocument, type PredictedSpan,
    type Prediction, type Split,
} from './corpus.ts';

export type ScoreOptions = { readonly types?: readonly EntityType[]; readonly split?: Split };

export type Match = {
    readonly tp: number;
    readonly fn: number;
    readonly fp: number;
    readonly precision: number | null;
    readonly recall: number | null;
    readonly f1: number | null;
};

export type TypeScore = {
    readonly gold: number;
    readonly predicted: number;
    readonly exact: Match;
    readonly core: Match;
    readonly overlap: Match;
    readonly leaks: { readonly leaked: number; readonly rate: number | null; readonly coreLeaked: number; readonly coreRate: number | null };
};

export type AffixScore = {
    readonly total: number;
    /** Affixes of a name that a predicted span of its type overlaps at the core. */
    readonly found: number;
    readonly inside: number;
    readonly insideRate: number | null;
    readonly insideOfFoundRate: number | null;
};

export type KindTypeScore = {
    readonly gold: number;
    readonly predicted: number;
    readonly exactTp: number;
    readonly overlapTp: number;
    readonly overlapFp: number;
    readonly leaked: number;
    readonly exactRecall: number | null;
    readonly overlapRecall: number | null;
    readonly overlapPrecision: number | null;
    readonly leakRate: number | null;
};

export type NegativeScore = { readonly documents: number; readonly spurious: number; readonly byType: Readonly<Record<string, number>> };

export type SplitScore = {
    readonly documents: { readonly scored: number; readonly failed: number };
    /** Each type scored, and ALL, the sums over them. */
    readonly types: Readonly<Record<string, TypeScore>>;
    readonly affixes: Readonly<Record<string, Readonly<Record<string, AffixScore>>>>;
    readonly spurious: {
        readonly predicted: number;
        readonly byType: Readonly<Record<string, number>>;
        readonly byKind: Readonly<Record<string, number>>;
        readonly byNegative: Readonly<Record<string, NegativeScore>>;
    };
    /** Gold type -> each predicted type that overlaps an entity of it (once per entity and type), or none. */
    readonly confusion: Readonly<Record<string, Readonly<Record<string, number>>>>;
    readonly kinds: Readonly<Record<string, Readonly<Record<string, KindTypeScore>>>>;
    readonly failed: { readonly documents: number; readonly byReason: Readonly<Record<string, number>>; readonly entities: Readonly<Record<string, number>> };
};

export type Score = {
    readonly corpus: { readonly documents: number; readonly predictions: number };
    readonly options: { readonly split: Split | 'all'; readonly types: readonly EntityType[] };
    readonly splits: Readonly<Partial<Record<Split, SplitScore>>>;
};

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const CRITERIA = ['exact', 'core', 'overlap'] as const;
type Criterion = (typeof CRITERIA)[number];

function ratio(n: number, d: number): number | null {
    return d === 0 ? null : Math.round((n / d) * 1e6) / 1e6;
}

function match(tp: number, fn: number, fp: number, predicted: number): Match {
    const precision = ratio(predicted - fp, predicted);
    const recall = ratio(tp, tp + fn);
    let f1: number | null;
    if (tp + fn + predicted === 0) f1 = null;
    else if (precision === null || recall === null || precision + recall === 0) f1 = 0;
    else f1 = Math.round(((2 * precision * recall) / (precision + recall)) * 1e6) / 1e6;
    return { tp, fn, fp, precision, recall, f1 };
}

type Tally = { gold: number; predicted: number; tp: Record<Criterion, number>; fp: Record<Criterion, number>; leaked: number; coreLeaked: number };
const zero = (): Record<Criterion, number> => ({ exact: 0, core: 0, overlap: 0 });
const tally = (): Tally => ({ gold: 0, predicted: 0, tp: zero(), fp: zero(), leaked: 0, coreLeaked: 0 });

type KindTally = { gold: number; predicted: number; exactTp: number; overlapTp: number; overlapFp: number; leaked: number };

function bump(map: Map<string, number>, key: string, by = 1): void {
    map.set(key, (map.get(key) ?? 0) + by);
}

class SplitAccumulator {
    scored = 0;
    readonly types = new Map<EntityType, Tally>();
    readonly affixes = new Map<string, { total: number; found: number; inside: number }>();
    spurious = 0;
    readonly spuriousByType = new Map<string, number>();
    readonly spuriousByKind = new Map<string, number>();
    readonly byNegative = new Map<string, { documents: number; spurious: number; byType: Map<string, number> }>();
    readonly confusion = new Map<string, Map<string, number>>();
    readonly kinds = new Map<string, Map<EntityType, KindTally>>();
    failed = 0;
    readonly failedReasons = new Map<string, number>();
    readonly failedEntities = new Map<string, number>();

    constructor(types: readonly EntityType[]) {
        for (const t of types) this.types.set(t, tally());
        if (types.includes('PERSON')) for (const k of ['title', 'suffix']) this.affixes.set(`PERSON:${k}`, { total: 0, found: 0, inside: 0 });
        if (types.includes('ORGANIZATION')) this.affixes.set('ORGANIZATION:legal', { total: 0, found: 0, inside: 0 });
    }

    kind(kind: string, type: EntityType): KindTally {
        let byType = this.kinds.get(kind);
        if (byType === undefined) this.kinds.set(kind, (byType = new Map()));
        let k = byType.get(type);
        if (k === undefined) byType.set(type, (k = { gold: 0, predicted: 0, exactTp: 0, overlapTp: 0, overlapFp: 0, leaked: 0 }));
        return k;
    }
}

/** The index of the first of `spans` (sorted by start, never overlapping) that ends past `at`. */
function firstEndingAfter(spans: readonly { readonly end: number }[], at: number): number {
    let lo = 0;
    let hi = spans.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (spans[mid].end <= at) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

/** The spans of `spans` (sorted by start, never overlapping) that overlap [start, end). */
function overlapping<T extends { readonly start: number; readonly end: number }>(spans: readonly T[], start: number, end: number): T[] {
    const out: T[] = [];
    for (let i = firstEndingAfter(spans, start); i < spans.length && spans[i].start < end; i++) out.push(spans[i]);
    return out;
}

/** Whether a letter or a digit of [start, end) is covered by no predicted span: a character outside the BMP counts by both halves. */
function leaks(text: string, covered: Uint8Array, start: number, end: number): boolean {
    for (let i = start; i < end;) {
        const cp = text.codePointAt(i) as number;
        const width = cp > 0xffff ? 2 : 1;
        if (LETTER_OR_DIGIT.test(String.fromCodePoint(cp))) {
            for (let j = i; j < i + width && j < end; j++) if (covered[j] === 0) return true;
        }
        i += width;
    }
    return false;
}

function scoreDocument(acc: SplitAccumulator, doc: CorpusDocument, prediction: Prediction, types: ReadonlySet<EntityType>): void {
    if (prediction.failed !== undefined) {
        acc.failed++;
        bump(acc.failedReasons, prediction.failed);
        for (const e of doc.entities) if (types.has(e.type)) bump(acc.failedEntities, e.type);
        return;
    }
    acc.scored++;
    const all = prediction.spans;
    const spans = all.filter((s) => types.has(s.type));
    const covered = new Uint8Array(doc.text.length);
    for (const s of all) covered.fill(1, s.start, s.end);
    const matched: Record<Criterion, Set<PredictedSpan>> = { exact: new Set(), core: new Set(), overlap: new Set() };
    for (const g of doc.entities) {
        if (!types.has(g.type)) continue;
        const t = acc.types.get(g.type) as Tally;
        const k = acc.kind(doc.kind, g.type);
        t.gold++;
        k.gold++;
        const [c0, c1] = g.core ?? [g.start, g.end];
        const hit: Record<Criterion, boolean> = { exact: false, core: false, overlap: false };
        const seen = new Set<string>();
        for (const p of overlapping(all, g.start, g.end)) {
            seen.add(p.type);
            if (p.type !== g.type) continue;
            hit.overlap = true;
            matched.overlap.add(p);
            if (p.start <= c0 && p.end >= c1 && p.start >= g.start && p.end <= g.end) {
                hit.core = true;
                matched.core.add(p);
            }
            if (p.start === g.start && p.end === g.end) {
                hit.exact = true;
                matched.exact.add(p);
            }
        }
        for (const c of CRITERIA) if (hit[c]) t.tp[c]++;
        if (hit.exact) k.exactTp++;
        if (hit.overlap) k.overlapTp++;
        if (leaks(doc.text, covered, g.start, g.end)) {
            t.leaked++;
            k.leaked++;
        }
        if (leaks(doc.text, covered, c0, c1)) t.coreLeaked++;
        let row = acc.confusion.get(g.type);
        if (row === undefined) acc.confusion.set(g.type, (row = new Map()));
        if (seen.size === 0) bump(row, 'none');
        for (const type of seen) bump(row, type);
        for (const a of g.affixes ?? []) {
            const slot = acc.affixes.get(`${g.type}:${a.kind}`);
            if (slot === undefined) continue;
            slot.total++;
            const around = overlapping(spans, c0, c1).filter((p) => p.type === g.type);
            if (around.length > 0) slot.found++;
            if (around.some((p) => p.start <= a.start && p.end >= a.end)) slot.inside++;
        }
    }
    let docSpurious = 0;
    const docSpuriousByType = new Map<string, number>();
    for (const p of spans) {
        const t = acc.types.get(p.type) as Tally;
        const k = acc.kind(doc.kind, p.type);
        t.predicted++;
        k.predicted++;
        for (const c of CRITERIA) if (!matched[c].has(p)) t.fp[c]++;
        if (!matched.overlap.has(p)) k.overlapFp++;
        if (overlapping(doc.entities, p.start, p.end).length === 0) {
            docSpurious++;
            bump(docSpuriousByType, p.type);
        }
    }
    acc.spurious += docSpurious;
    for (const [type, n] of docSpuriousByType) bump(acc.spuriousByType, type, n);
    if (docSpurious > 0) bump(acc.spuriousByKind, doc.kind, docSpurious);
    for (const neg of doc.phenomena) {
        if (!neg.startsWith('neg-')) continue;
        let slot = acc.byNegative.get(neg);
        if (slot === undefined) acc.byNegative.set(neg, (slot = { documents: 0, spurious: 0, byType: new Map() }));
        slot.documents++;
        slot.spurious += docSpurious;
        for (const [type, n] of docSpuriousByType) bump(slot.byType, type, n);
    }
}

const record = (map: ReadonlyMap<string, number>): Record<string, number> => Object.fromEntries(map);

function typeScore(t: Tally): TypeScore {
    const m = (c: Criterion): Match => match(t.tp[c], t.gold - t.tp[c], t.fp[c], t.predicted);
    return {
        gold: t.gold, predicted: t.predicted, exact: m('exact'), core: m('core'), overlap: m('overlap'),
        leaks: { leaked: t.leaked, rate: ratio(t.leaked, t.gold), coreLeaked: t.coreLeaked, coreRate: ratio(t.coreLeaked, t.gold) },
    };
}

function finish(acc: SplitAccumulator): SplitScore {
    const types: Record<string, TypeScore> = {};
    const sum = tally();
    for (const [type, t] of acc.types) {
        types[type] = typeScore(t);
        sum.gold += t.gold;
        sum.predicted += t.predicted;
        sum.leaked += t.leaked;
        sum.coreLeaked += t.coreLeaked;
        for (const c of CRITERIA) {
            sum.tp[c] += t.tp[c];
            sum.fp[c] += t.fp[c];
        }
    }
    types.ALL = typeScore(sum);
    const affixes: Record<string, Record<string, AffixScore>> = {};
    for (const [key, a] of acc.affixes) {
        const [type, kind] = key.split(':');
        (affixes[type] ??= {})[kind] = {
            total: a.total, found: a.found, inside: a.inside, insideRate: ratio(a.inside, a.total), insideOfFoundRate: ratio(a.inside, a.found),
        };
    }
    const kinds: Record<string, Record<string, KindTypeScore>> = {};
    for (const [kind, byType] of acc.kinds) {
        kinds[kind] = {};
        for (const [type, k] of byType) {
            kinds[kind][type] = {
                ...k, exactRecall: ratio(k.exactTp, k.gold), overlapRecall: ratio(k.overlapTp, k.gold),
                overlapPrecision: ratio(k.predicted - k.overlapFp, k.predicted), leakRate: ratio(k.leaked, k.gold),
            };
        }
    }
    const byNegative: Record<string, NegativeScore> = {};
    for (const [neg, n] of acc.byNegative) byNegative[neg] = { documents: n.documents, spurious: n.spurious, byType: record(n.byType) };
    const confusion: Record<string, Record<string, number>> = {};
    for (const [type, row] of acc.confusion) confusion[type] = record(row);
    return {
        documents: { scored: acc.scored, failed: acc.failed },
        types, affixes,
        spurious: { predicted: acc.spurious, byType: record(acc.spuriousByType), byKind: record(acc.spuriousByKind), byNegative },
        confusion, kinds,
        failed: { documents: acc.failed, byReason: record(acc.failedReasons), entities: record(acc.failedEntities) },
    };
}

/** Throws CorpusRefused when a type named is not of the closed set, or one is named twice. */
function checkTypes(types: readonly unknown[]): EntityType[] {
    const out: EntityType[] = [];
    for (const t of types) {
        if (typeof t !== 'string' || !(ENTITY_TYPES as readonly string[]).includes(t)) throw new CorpusRefused('bad_option', `--types: ${JSON.stringify(t)} is no type`);
        if (out.includes(t as EntityType)) throw new CorpusRefused('bad_option', `--types: ${t} twice`);
        out.push(t as EntityType);
    }
    if (out.length === 0) throw new CorpusRefused('bad_option', '--types: no type');
    return out;
}

/**
 * The score of `predictions` against the corpus `gold`, both as read from their files (they are checked here, strictly,
 * whatever their declared types say). Throws CorpusRefused on anything the header lists.
 */
export function score(gold: readonly unknown[], predictions: readonly unknown[], options: ScoreOptions = {}): Score {
    const corpus = checkCorpus(gold);
    const byId = new Map(corpus.map((d) => [d.id, d]));
    const predicted = checkPredictions(predictions, byId);
    if (options.split !== undefined && !(SPLITS as readonly unknown[]).includes(options.split)) {
        throw new CorpusRefused('bad_option', `--split: ${JSON.stringify(options.split)} is no split`);
    }
    const types = options.types === undefined ? [...ENTITY_TYPES] : checkTypes(options.types);
    const typeSet = new Set(types);
    const splits = options.split === undefined ? [...SPLITS] : [options.split];
    const predictionOf = new Map(predicted.map((p) => [p.id, p]));
    const out: Partial<Record<Split, SplitScore>> = {};
    for (const split of splits) {
        const acc = new SplitAccumulator(types);
        for (const doc of corpus) {
            if (doc.split !== split) continue;
            const p = predictionOf.get(doc.id);
            if (p === undefined) throw new CorpusRefused('missing_prediction', `${doc.id} (${split}) has no prediction`);
            scoreDocument(acc, doc, p, typeSet);
        }
        out[split] = finish(acc);
    }
    return { corpus: { documents: corpus.length, predictions: predicted.length }, options: { split: options.split ?? 'all', types }, splits: out };
}

/** A value with every object's keys sorted, recursively: the same score is the same text. */
export function sortedKeys(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(sortedKeys);
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortedKeys((value as Record<string, unknown>)[k])]));
    }
    return value;
}

export function scoreJson(s: Score): string {
    return `${JSON.stringify(sortedKeys(s), null, 2)}\n`;
}

/** The command line, read strictly: two files, then --types and --split at most once each. Throws CorpusRefused. */
export function parseArguments(argv: readonly string[]): { readonly gold: string; readonly predictions: string; readonly options: ScoreOptions } {
    const positional: string[] = [];
    let types: EntityType[] | undefined;
    let split: Split | undefined;
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--types' || a === '--split') {
            const v = argv[i + 1];
            if (v === undefined) throw new CorpusRefused('bad_option', `${a} has no value`);
            i++;
            if (a === '--types') {
                if (types !== undefined) throw new CorpusRefused('bad_option', '--types twice');
                types = checkTypes(v.split(','));
            } else {
                if (split !== undefined) throw new CorpusRefused('bad_option', '--split twice');
                if (!(SPLITS as readonly string[]).includes(v)) throw new CorpusRefused('bad_option', `--split: ${JSON.stringify(v)} is no split`);
                split = v as Split;
            }
        } else if (a.startsWith('-')) {
            throw new CorpusRefused('bad_option', `${JSON.stringify(a)} is no option`);
        } else {
            positional.push(a);
        }
    }
    if (positional.length !== 2) throw new CorpusRefused('bad_option', `two files, the gold and the predictions; ${positional.length} given`);
    return { gold: positional[0], predictions: positional[1], options: { ...(types === undefined ? {} : { types }), ...(split === undefined ? {} : { split }) } };
}

if (invokedAsScript(import.meta.filename)) {
    try {
        const args = parseArguments(process.argv.slice(2));
        const gold = parseJsonl(readFileSync(args.gold, 'utf8'), args.gold);
        const predictions = parseJsonl(readFileSync(args.predictions, 'utf8'), args.predictions);
        process.stdout.write(scoreJson(score(gold, predictions, args.options)));
    } catch (error) {
        if (!(error instanceof CorpusRefused)) throw error;
        process.stderr.write(`score: refused, ${error.message}\n`);
        process.exit(2);
    }
}
