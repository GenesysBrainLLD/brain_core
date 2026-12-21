// The counts of a set whose cases hold their entities and controls -- the gold set, the detection set's two parts, the class
// cases -- per type, read with the sets' own scorer (services/masker/src/testing/gold/score.ts) and nothing restated:
//   - a LEAK is an entity of which a letter or digit lies under no span of the masking: partial or in clear, as `outcomeOf`
//     reads it (a letter or a digit is what a mask owes, punctuation and spaces nothing);
//   - a FALSE POSITIVE is a control masked (any letter or digit of it under a span), counted by the types of the tags over it,
//     or a span over no letter or digit of any entity (`spansOverNoEntity`), counted by its tag's type;
//   - a MISTYPED entity is one under a tag of a type not its own: the tags over it, as `outcomeOf` lists them, hold another
//     type. A redaction past 1,024 bytes is a type of its own here (REDACTED) and is counted apart, never as mistyped.
// Every listed leak, false positive and mistyped entity names its case and its surface, so that a number has its rows.

import type { EntityType } from '../../services/masker/src/entities.ts';
import type { GoldCase, TagType } from '../../services/masker/src/testing/gold/gold.ts';
import { outcomeOf, rebuild, spansOverNoEntity, tagTypeOf, type Masking } from '../../services/masker/src/testing/gold/score.ts';
import type { CorpusDocument, Prediction } from '../../services/masker/src/testing/corpus/corpus.ts';

export type TypeLine = {
    entities: number;
    masked: number;
    partial: number;
    clear: number;
    /** partial and clear: an entity with a letter or digit under no span. */
    leaked: number;
    /** Masked or partial under a tag of another type. */
    mistyped: number;
    /** Under a span that also covers a letter or digit of another entity. */
    joined: number;
    /** The types of the tags over each entity of the type, joined by `+`; `none` in clear. */
    tags: Record<string, number>;
};

export type FalsePositives = {
    controls: number;
    controlsMasked: number;
    /** A masked control's tag types, one count a type a control. */
    controlsMaskedBy: Record<string, number>;
    /** The spans over no entity, by their tag's type. */
    spansOverNoEntity: Record<string, number>;
    /** The spans over no entity, and the masked controls under a span that also covers an entity: each false positive once. */
    total: number;
    /** The same false positives by the surface each falls on, as the text writes it: the corpus's "VAT" 180. */
    bySurface: Record<string, number>;
};

export type Row = { readonly id: string; readonly surface: string; readonly type: string; readonly got: string };

export type SetScore = {
    cases: number;
    types: Record<string, TypeLine>;
    total: TypeLine;
    falsePositives: FalsePositives;
    leaks: Row[];
    falsePositiveRows: Row[];
    mistypedRows: Row[];
};

const line = (): TypeLine => ({ entities: 0, masked: 0, partial: 0, clear: 0, leaked: 0, mistyped: 0, joined: 0, tags: {} });
const bump = (record: Record<string, number>, key: string, by = 1) => { record[key] = (record[key] ?? 0) + by; };

/** Whether an entity is under a tag of another type than its own; a redaction is no type. */
export function isMistyped(type: EntityType, got: readonly TagType[]): boolean {
    return got.some((t) => t !== type && t !== 'REDACTED');
}

/** The tag types of the spans over [start, end): the spans sorted, each overlapping the stretch. */
function typesOver(m: Masking, start: number, end: number): string[] {
    return [...new Set(m.spans.filter((s) => s.start < end && start < s.end).map((s) => tagTypeOf(s.tag) ?? 'none'))].sort();
}

/** One case's counts, added to `into`. */
export function addCase(into: SetScore, c: GoldCase, m: Masking): void {
    const outcome = outcomeOf(c, m);
    into.cases++;
    c.entities.forEach((e, k) => {
        const got = outcome.entities[k]!;
        for (const target of [into.total, (into.types[e.type] ??= line())]) {
            target.entities++;
            target[got.outcome]++;
            if (got.outcome !== 'masked') target.leaked++;
            if (got.joined === true) target.joined++;
            if (got.outcome !== 'clear' && isMistyped(e.type, got.types)) target.mistyped++;
            bump(target.tags, got.types.length === 0 ? 'none' : got.types.join('+'));
        }
        if (got.outcome !== 'masked') into.leaks.push({ id: c.id, surface: e.surface, type: e.type, got: got.outcome });
        if (got.outcome !== 'clear' && isMistyped(e.type, got.types)) into.mistypedRows.push({ id: c.id, surface: e.surface, type: e.type, got: got.types.join('+') });
    });
    // The spans over no entity, each asked of the set's rule alone and counted once, by its tag's type; their number is the set's
    // own (spansOverNoEntity over the whole masking). A masked control is one of them, unless the span over it also covers an
    // entity -- one value run on over its neighbour --, which is then a false positive of its own.
    const fp = into.falsePositives;
    const overNone = m.spans.filter((s) => spansOverNoEntity(c, { masked: rebuild(c.text, [s]), spans: [s] }).length > 0);
    if (overNone.length !== spansOverNoEntity(c, m).length) throw new Error(`${c.id}: the spans over no entity, read alone, are not the set's`);
    for (const s of overNone) {
        const type = tagTypeOf(s.tag) ?? 'none';
        bump(fp.spansOverNoEntity, type);
        bump(fp.bySurface, c.text.slice(s.start, s.end));
        fp.total++;
        into.falsePositiveRows.push({ id: c.id, surface: c.text.slice(s.start, s.end), type: 'span', got: type });
    }
    c.controls.forEach((k, i) => {
        fp.controls++;
        if (outcome.controls[i]!.outcome !== 'masked') return;
        fp.controlsMasked++;
        const types = typesOver(m, k.start, k.end);
        for (const t of types) bump(fp.controlsMaskedBy, t);
        if (overNone.some((s) => s.start < k.end && k.start < s.end)) return;
        bump(fp.bySurface, k.surface);
        fp.total++;
        into.falsePositiveRows.push({ id: c.id, surface: k.surface, type: 'control', got: types.join('+') });
    });
}

export function emptyScore(): SetScore {
    return { cases: 0, types: {}, total: line(), falsePositives: { controls: 0, controlsMasked: 0, controlsMaskedBy: {}, spansOverNoEntity: {}, total: 0, bySurface: {} }, leaks: [], falsePositiveRows: [], mistypedRows: [] };
}

/** The counts of the cases under their maskings, in the cases' order. */
export function scoreSet(cases: readonly GoldCase[], maskings: ReadonlyMap<string, Masking>): SetScore {
    const score = emptyScore();
    for (const c of cases) {
        const m = maskings.get(c.id);
        if (m === undefined) throw new Error(`${c.id}: no masking`);
        addCase(score, c, m);
    }
    return score;
}

/** A stored masking as the corpus's scorer reads it: its id, the route's refusal, its spans with their tags (run.ts, Line). */
export type StoredSpans = { readonly id: string; readonly refused: string | null; readonly spans: ReadonlyArray<readonly [number, number, string, string, string]> };

/**
 * The corpus's own scorer's predictions from stored maskings (services/masker/src/testing/corpus/score.ts): a span's predicted type is its
 * tag's, a redaction past 1,024 bytes its span's own; a refused text a failed prediction, counted apart by that scorer.
 */
export function corpusPredictions(docs: readonly CorpusDocument[], lines: ReadonlyMap<string, StoredSpans>): Prediction[] {
    return docs.map((d) => {
        const line = lines.get(d.id);
        if (line === undefined) throw new Error(`${d.id}: no masking`);
        if (line.refused !== null) return { id: d.id, spans: [], failed: line.refused };
        return { id: d.id, spans: line.spans.map(([start, end, type, tag]) => ({ start, end, type: (tag === '[REDACTED]' ? type : tagTypeOf(tag)) as EntityType })) };
    });
}
