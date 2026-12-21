// The INKWELL class: a surface the masker masked somewhere in a write, left in clear -- or in part -- at another of its occurrences there.
// The surfaces are the masker's own spans' stretches; their occurrences the benchmark's own search finds (occurrences.ts), any case, at
// word edges, each scored masked, partial or in clear (`outcomeOf`), grouped by their words in lower case; a surface is in the class when
// one occurrence is masked and another not.
// WHY, NEVER GUESSED: for each occurrence left, the masking's stages are read again on the model's spans with the product's functions
// (pipeline/spans.ts, resolveSpans), and the first that holds no span over it names the cause (CAUSES): partial, a gate, lost after the
// propagation, a detector's alone, a surface read in lower case alone, one read with a capital and written otherwise, not reached, a
// character the escape rewrites, or unverified where the stages read again do not end with the masker's spans.

import type { EntityType } from '../../services/masker/src/entities.ts';
import type { NerSpan } from '../../services/masker/src/ner/port.ts';
import { detectAll } from '../../services/masker/src/detectors/index.ts';
import { isNameReading } from '../../services/masker/src/categories.ts';
import { fromNer, isModelName, type Candidate } from '../../services/masker/src/pipeline/candidate.ts';
import { holdsItsKind } from '../../services/masker/src/pipeline/modelValues.ts';
import { failedGate, gateNames } from '../../services/masker/src/pipeline/gates.ts';
import type { MaskedSpan } from '../../services/masker/src/pipeline/mask.ts';
import { propagateNames } from '../../services/masker/src/pipeline/propagation.ts';
import { resolveSpans, snapToEscapes } from '../../services/masker/src/pipeline/spans.ts';
import { escapeLiterals, pinned } from '../../packages/gbtag/src/index.ts';
import { outcomeOf } from '../../services/masker/src/testing/gold/score.ts';
import { keyOf, occurrencesOf, type Occurrence } from './occurrences.ts';

export const CAUSES = ['partial', 'gate', 'lost-after-propagation', 'detector-only', 'lower-case-surface', 'other-case', 'not-reached', 'escaped', 'unverified'] as const;
export type Cause = (typeof CAUSES)[number];

/** What a masking of one text gives this module: its masked text and final spans, and the model's own spans. */
export type Masked = { readonly text: string; readonly masked: string; readonly spans: readonly MaskedSpan[]; readonly model: readonly NerSpan[] };

/** A stretch of ground truth the occurrence may fall on: an entity of the set, for telling a leak from a false positive's twin. */
export type Truth = { readonly start: number; readonly end: number; readonly type: EntityType };

export type Left = {
    readonly start: number;
    readonly end: number;
    readonly written: string;
    readonly outcome: 'partial' | 'clear';
    readonly cause: Cause;
    /** The gate, for the cause `gate`. */
    readonly gate?: string;
    /** Whether the occurrence lies over an entity of the set's ground truth; otherwise it is an inconsistency over no entity. */
    readonly entity: boolean;
    /** Whether a letter or digit of such an entity, inside the occurrence, is under no span: a leak, by the sets' own rule. */
    readonly leak: boolean;
    /** The types of the entities it leaks, the ground truth's (the surface's own type is the masker's). */
    readonly leakTypes: readonly string[];
    readonly context: string;
};

export type Surface = {
    /** The surface as the masker's first span over it wrote it. */
    readonly surface: string;
    /** The types of the final spans over its masked occurrences. */
    readonly types: readonly string[];
    /** What masked it: the sources of those spans. */
    readonly sources: readonly string[];
    readonly occurrences: number;
    readonly masked: number;
    readonly left: readonly Left[];
};

const LETTER = /\p{L}/u;
const capitalized = (word: string): boolean => /^\P{L}*\p{Lu}/u.test(word);
const lowerOnly = (word: string): boolean => LETTER.test(word) && word === word.toLowerCase();
const overlaps = (a: { readonly start: number; readonly end: number }, start: number, end: number) => a.start < end && start < a.end;

/**
 * The stages the masker ran on the model's spans, run again as the product runs them (pipeline/spans.ts, resolveSpans): the gates on the
 * model's names alone, a value the model read kept where it holds a character of its kind, never gated nor propagated as a name; what each
 * holds, and whether they end where the masking did.
 */
export function stagesOf(text: string, model: readonly NerSpan[], final: readonly MaskedSpan[]) {
    const read = model.map(fromNer);
    const { kept: given } = gateNames(text, read.filter(isModelName));
    const names = snapToEscapes(text, given);
    const values = read.filter((c) => !isModelName(c) && holdsItsKind(c.category, text, c));
    const propagated = propagateNames(text, names);
    const resolved = resolveSpans(text, detectAll(pinned(text)), model).spans;
    const held = final.every((f) => resolved.some((r) => r.start === f.start && r.end === f.end && r.type === f.type));
    const kept: Candidate[] = [...names, ...values];
    return { kept, candidates: [...kept, ...propagated] as Candidate[], held };
}

/** What the stages hold: the model's spans the gates kept, every candidate after the propagation, and whether they end where the masking did. */
export type Stages = ReturnType<typeof stagesOf>;

/** Where a surface stands in a text: the benchmark's own search unless a reading names its own (documents.ts). */
export type Search = (text: string, surface: string, spans: readonly MaskedSpan[]) => Occurrence[];
export const SEARCH: Search = (text, surface) => occurrencesOf(text, surface);

/** The surfaces of one masked text, each with its occurrences; `truth` the set's entities over the same text, when it has them. */
export function surfacesOf(m: Masked, truth: readonly Truth[] = [], search: Search = SEARCH): Surface[] {
    const { text } = m;
    const escaped = escapeLiterals(text) !== text;
    const stages = escaped ? null : stagesOf(text, m.model, m.spans);
    const groups = new Map<string, { surface: string; spans: MaskedSpan[] }>();
    for (const s of m.spans) {
        const surface = text.slice(s.start, s.end).trim();
        if (!/[\p{L}\p{N}]/u.test(surface) || s.tag === '[REDACTED]') continue;
        const key = keyOf(surface);
        const group = groups.get(key) ?? { surface, spans: [] };
        group.spans.push(s);
        groups.set(key, group);
    }
    const out: Surface[] = [];
    for (const { surface, spans } of groups.values()) {
        const found = search(text, surface, m.spans);
        if (found.length === 0) continue;
        const outcome = outcomeOf(
            { id: surface, form: '', text, shapes: [], entities: found.map((o) => ({ start: o.start, end: o.end, type: 'PERSON' as const, surface: text.slice(o.start, o.end) })), controls: [] },
            { masked: m.masked, spans: m.spans },
        );
        const sources = [...new Set(spans.map((s) => s.source))].sort();
        const left: Left[] = [];
        let masked = 0;
        found.forEach((o, k) => {
            const got = outcome.entities[k]!.outcome;
            if (got === 'masked') { masked++; return; }
            const written = text.slice(o.start, o.end);
            const touched = truth.filter((t) => overlaps(t, o.start, o.end));
            const over = touched.map((t) => ({ start: Math.max(t.start, o.start), end: Math.min(t.end, o.end) }));
            const outcomes = over.length === 0 ? [] : outcomeOf(
                { id: surface, form: '', text, shapes: [], entities: over.map((s) => ({ ...s, type: 'PERSON' as const, surface: text.slice(s.start, s.end) })), controls: [] },
                { masked: m.masked, spans: m.spans },
            ).entities;
            const leakTypes = [...new Set(touched.filter((_, i) => outcomes[i]!.outcome !== 'masked').map((t) => t.type))].sort();
            const base = { start: o.start, end: o.end, written, outcome: got, entity: over.length > 0, leak: leakTypes.length > 0, leakTypes, context: text.slice(Math.max(0, o.start - 40), o.end + 40) };
            left.push({ ...base, ...causeOf(surface, written, got, o, m, spans, stages) });
        });
        out.push({ surface, types: [...new Set(spans.map((s) => s.type))].sort(), sources, occurrences: found.length, masked, left });
    }
    return out;
}

/** The cause of one occurrence left, read on the stages run again (its controls plant each cause on stages of their own: `Stages`). */
export function causeOf(surface: string, written: string, got: 'partial' | 'clear', o: { readonly start: number; readonly end: number }, m: Masked, spans: readonly MaskedSpan[],
    stages: ReturnType<typeof stagesOf> | null): { readonly cause: Cause; readonly gate?: string } {
    if (stages === null) return { cause: 'escaped' };
    if (!stages.held) return { cause: 'unverified' };
    if (got === 'partial') return { cause: 'partial' };
    const read = m.model.filter((s) => overlaps(s, o.start, o.end));
    if (read.length > 0 && !stages.kept.some((s) => overlaps(s, o.start, o.end))) {
        // A name the gates dropped names its gate; a value the model read that holds nothing of its kind is the product's valueless.
        const name = read.find((s) => isNameReading(s.category));
        return { cause: 'gate', gate: name === undefined ? 'valueless' : failedGate(m.text, name) ?? 'none' };
    }
    if (stages.candidates.some((s) => overlaps(s, o.start, o.end))) return { cause: 'lost-after-propagation' };
    if (spans.every((s) => s.source === 'detector')) return { cause: 'detector-only' };
    const given = stages.kept.filter((s) => keyOf(m.text.slice(s.start, s.end)) === keyOf(surface)).map((s) => m.text.slice(s.start, s.end));
    if (given.length > 0 && given.every(lowerOnly)) return { cause: 'lower-case-surface' };
    if (!capitalized(written) && (given.length === 0 ? capitalized(surface) : given.some(capitalized))) return { cause: 'other-case' };
    return { cause: 'not-reached' };
}

/** The class alone: the surfaces masked at one occurrence and left at another. */
export function inkwellOf(surfaces: readonly Surface[]): Surface[] {
    return surfaces.filter((s) => s.masked > 0 && s.left.length > 0);
}

export type InkwellCounts = {
    /** Surfaces of the class; those with a left occurrence over an entity of the set; those with one that leaks a letter or digit of it. */
    surfaces: number;
    surfacesOverEntities: number;
    surfacesLeaking: number;
    /** The occurrences left, in clear or in part, by the type of the surface's spans and by cause. */
    left: number;
    leftOverEntities: number;
    leftLeaking: number;
    byCauseLeaking: Record<string, number>;
    /** The same, each stretch of a text once: two surfaces, one inside the other, leave one stretch. */
    leftStretches: number;
    leakingStretches: number;
    /** The leaking stretches by the type of the entity they leak, the ground truth's. */
    leakingByGoldType: Record<string, number>;
    /** Beside the class: a word of a masked name of two words or more found alone and not masked whole (partsLeftOf). */
    partsLeft: number;
    partsLeaking: number;
    partsLeakingByGoldType: Record<string, number>;
    byType: Record<string, number>;
    byCause: Record<string, number>;
    byTypeAndCause: Record<string, Record<string, number>>;
    /** Every surface the masker masked, and every occurrence of them the search found: the class's denominators. */
    surfacesMasked: number;
    occurrences: number;
};

export function emptyInkwell(): InkwellCounts {
    return {
        surfaces: 0, surfacesOverEntities: 0, surfacesLeaking: 0, left: 0, leftOverEntities: 0, leftLeaking: 0, byCauseLeaking: {}, leftStretches: 0, leakingStretches: 0,
        leakingByGoldType: {}, partsLeft: 0, partsLeaking: 0, partsLeakingByGoldType: {}, byType: {}, byCause: {}, byTypeAndCause: {}, surfacesMasked: 0, occurrences: 0,
    };
}

/** Stretches that overlap, merged: each once, leaking when any of them leaks, its leak's types the union of theirs. */
export function stretchesOf(lefts: ReadonlyArray<{ readonly start: number; readonly end: number; readonly leak: boolean; readonly leakTypes: readonly string[] }>) {
    const merged: Array<{ start: number; end: number; leak: boolean; leakTypes: Set<string> }> = [];
    for (const l of [...lefts].sort((a, b) => a.start - b.start || b.end - a.end)) {
        const last = merged[merged.length - 1];
        if (last !== undefined && l.start < last.end) {
            last.end = Math.max(last.end, l.end);
            last.leak ||= l.leak;
            for (const type of l.leakTypes) last.leakTypes.add(type);
        } else {
            merged.push({ start: l.start, end: l.end, leak: l.leak, leakTypes: new Set(l.leakTypes) });
        }
    }
    return merged;
}

/** Adds one text's surfaces, and the parts of its masked names left alone, to the counts. */
export function addInkwell(into: InkwellCounts, surfaces: readonly Surface[], parts: readonly PartLeft[] = []): void {
    const inClass = inkwellOf(surfaces);
    for (const s of stretchesOf(inClass.flatMap((x) => x.left))) {
        into.leftStretches++;
        if (!s.leak) continue;
        into.leakingStretches++;
        const type = [...s.leakTypes].sort().join('+');
        into.leakingByGoldType[type] = (into.leakingByGoldType[type] ?? 0) + 1;
    }
    for (const s of stretchesOf(parts)) {
        into.partsLeft++;
        if (!s.leak) continue;
        into.partsLeaking++;
        const type = [...s.leakTypes].sort().join('+');
        into.partsLeakingByGoldType[type] = (into.partsLeakingByGoldType[type] ?? 0) + 1;
    }
    into.surfacesMasked += surfaces.length;
    for (const s of surfaces) into.occurrences += s.occurrences;
    for (const s of inClass) {
        into.surfaces++;
        if (s.left.some((l) => l.entity)) into.surfacesOverEntities++;
        if (s.left.some((l) => l.leak)) into.surfacesLeaking++;
        const type = s.types.join('+');
        for (const l of s.left) {
            into.left++;
            if (l.entity) into.leftOverEntities++;
            const cause = l.gate === undefined ? l.cause : `${l.cause}:${l.gate}`;
            if (l.leak) {
                into.leftLeaking++;
                into.byCauseLeaking[cause] = (into.byCauseLeaking[cause] ?? 0) + 1;
            }
            into.byType[type] = (into.byType[type] ?? 0) + 1;
            into.byCause[cause] = (into.byCause[cause] ?? 0) + 1;
            const row = (into.byTypeAndCause[type] ??= {});
            row[cause] = (row[cause] ?? 0) + 1;
        }
    }
}

/** A word of a masked name found alone and not masked whole: where, whether it leaks an entity, and the name it is a word of. */
export type PartLeft = { readonly start: number; readonly end: number; readonly written: string; readonly of: string; readonly leak: boolean; readonly leakTypes: readonly string[] };

const NAMES: readonly string[] = ['PERSON', 'ORGANIZATION', 'LOCATION'];

/**
 * Beside the class, never in it: each word of three letters or more of a name of two words or more the masker masked whole, found alone by the
 * benchmark's search and not masked whole there ("Elmstead" after "Elmstead Recruitment"), and whether it leaves a letter of the ground
 * truth's; alone: inside no such name's occurrence, on no stretch the class leaves, and no surface the masker masked by itself somewhere.
 */
export function partsLeftOf(m: Masked, truth: readonly Truth[] = [], classLeft: ReadonlyArray<{ readonly start: number; readonly end: number }> = []): PartLeft[] {
    const { text } = m;
    const names = new Map<string, string>();
    const surfaces = new Set<string>();
    for (const s of m.spans) {
        const surface = text.slice(s.start, s.end).trim();
        if (!/[\p{L}\p{N}]/u.test(surface) || s.tag === '[REDACTED]') continue;
        surfaces.add(keyOf(surface));
        if (NAMES.includes(s.type) && keyOf(surface).split(' ').length > 1) names.set(keyOf(surface), surface);
    }
    const inNames = [...names.values()].flatMap((surface) => occurrencesOf(text, surface));
    const words = new Map<string, string>();
    for (const [key, surface] of names) for (const word of key.split(' ')) if ((word.match(/\p{L}/gu) ?? []).length >= 3 && !surfaces.has(word)) words.set(word, surface);
    const found = [...words].flatMap(([word, of]) => occurrencesOf(text, word).map((o) => ({ ...o, of })))
        .filter((o) => !inNames.some((n) => n.start <= o.start && o.end <= n.end) && !classLeft.some((l) => overlaps(l, o.start, o.end)));
    if (found.length === 0) return [];
    const got = outcomeOf(
        { id: 'parts', form: '', text, shapes: [], entities: found.map((o) => ({ start: o.start, end: o.end, type: 'PERSON' as const, surface: text.slice(o.start, o.end) })), controls: [] },
        { masked: m.masked, spans: m.spans },
    ).entities;
    return found.flatMap((o, i) => {
        if (got[i]!.outcome === 'masked') return [];
        const touched = truth.filter((t) => overlaps(t, o.start, o.end));
        const over = touched.map((t) => ({ start: Math.max(t.start, o.start), end: Math.min(t.end, o.end) }));
        const outcomes = over.length === 0 ? [] : outcomeOf(
            { id: 'parts', form: '', text, shapes: [], entities: over.map((s) => ({ ...s, type: 'PERSON' as const, surface: text.slice(s.start, s.end) })), controls: [] },
            { masked: m.masked, spans: m.spans },
        ).entities;
        const leakTypes = [...new Set(touched.filter((_, k) => outcomes[k]!.outcome !== 'masked').map((t) => t.type))].sort();
        return [{ start: o.start, end: o.end, written: text.slice(o.start, o.end), of: o.of, leak: leakTypes.length > 0, leakTypes }];
    });
}
