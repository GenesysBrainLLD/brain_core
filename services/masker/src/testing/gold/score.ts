// The gold set's scorer: from a case and what maskDetailed() gave for its text, the case's outcome (each entity masked,
// partial or in clear, with the types of the tags over it; each control in clear or masked); from an outcome and the
// pinned one, whether the case changed; per class -- each form, each shape, each gold type -- the outcomes counted.
//
// A letter or a digit is what a mask owes: an entity is masked when every letter and digit of it lies under a span, in
// clear when none does, partial otherwise -- a leak either way, as the corpus's scorer reads one; punctuation and
// spaces are owed nothing. A control is masked when any letter or digit of it is. An entity is joined when a span over
// one of its letters or digits also covers one of another entity's: two values masked as one, under one identity,
// which coverage alone cannot see. The spans, as maskDetailed() returns them with their tags, are trusted only whole:
// the text with each span replaced by its tag must be the masked text, or the result is not scored.

import { parseTags } from '../../../../../packages/gbtag/src/index.ts';
import type { EntityType } from '../../entities.ts';
import {
    ENTITY_TYPES, FORMS, REDACTED, SHAPE_NAMES, type CaseOutcome, type EntityOutcome, type GoldCase, type PinnedCase,
    type ShapeName, type TagType,
} from './gold.ts';

/** A span as maskDetailed() returns it: UTF-16 offsets on the text masked, end exclusive, and the tag written for it. */
export type MaskedSpan = { readonly start: number; readonly end: number; readonly tag: string };
export type Masking = { readonly masked: string; readonly spans: readonly MaskedSpan[] };

/** A masking the scorer cannot read whole: the case is not scored, and the runner stops. */
export class GoldUnscorable extends Error {
    constructor(id: string, reason: string) {
        super(`${id}: ${reason}`);
        this.name = 'GoldUnscorable';
    }
}

/** The type a tag carries: its prefix in the strict grammar, or REDACTED; null for anything else. */
export function tagTypeOf(tag: string): TagType | null {
    if (tag === REDACTED) return 'REDACTED';
    const parsed = parseTags(tag);
    if (parsed.length !== 1 || parsed[0].start !== 0 || parsed[0].end !== tag.length) return null;
    const t = parsed[0];
    return t.kind === 'card' ? 'CARD' : t.kind === 'pending' ? 'PERSON' : t.type;
}

/** The text with each span replaced by its tag, the spans in order and apart. */
export function rebuild(text: string, spans: readonly MaskedSpan[]): string {
    let out = '';
    let at = 0;
    for (const s of spans) {
        out += text.slice(at, s.start) + s.tag;
        at = s.end;
    }
    return out + text.slice(at);
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** The UTF-16 offset of every letter and digit in [start, end): what a mask over the stretch owes. */
function owed(text: string, start: number, end: number): number[] {
    const out: number[] = [];
    let i = start;
    while (i < end) {
        const ch = String.fromCodePoint(text.codePointAt(i)!);
        if (LETTER_OR_DIGIT.test(ch)) out.push(i);
        i += ch.length;
    }
    return out;
}

function checkedSpans(c: GoldCase, m: Masking): { start: number; end: number; type: TagType }[] {
    const spans = [...m.spans].sort((a, b) => a.start - b.start);
    const typed = spans.map((s, k) => {
        if (!(Number.isInteger(s.start) && Number.isInteger(s.end) && s.start >= 0 && s.start < s.end && s.end <= c.text.length)) {
            throw new GoldUnscorable(c.id, `span ${s.start}-${s.end} outside the text`);
        }
        if (k > 0 && s.start < spans[k - 1].end) throw new GoldUnscorable(c.id, `two spans overlap at ${s.start}`);
        const type = tagTypeOf(s.tag);
        if (type === null) throw new GoldUnscorable(c.id, `${JSON.stringify(s.tag)} is not a tag`);
        return { start: s.start, end: s.end, type };
    });
    if (rebuild(c.text, spans) !== m.masked) throw new GoldUnscorable(c.id, 'its spans do not give its masked text');
    return typed;
}

/** A case's outcome under a masking of its text. */
export function outcomeOf(c: GoldCase, m: Masking): CaseOutcome {
    const spans = checkedSpans(c, m);
    const over = (i: number) => spans.find((s) => s.start <= i && i < s.end);
    const owedBy = c.entities.map((e) => owed(c.text, e.start, e.end));
    // The entities each span covers a letter or digit of: a span over two makes each of them joined.
    const joined = new Set<number>();
    for (const s of spans) {
        const hit = owedBy.flatMap((units, k) => (units.some((i) => s.start <= i && i < s.end) ? [k] : []));
        if (hit.length > 1) for (const k of hit) joined.add(k);
    }
    const entities = c.entities.map((_, k) => {
        const covering = owedBy[k].map(over);
        const covered = covering.filter((s) => s !== undefined).length;
        const outcome: EntityOutcome = covered === owedBy[k].length ? 'masked' : covered === 0 ? 'clear' : 'partial';
        const types = [...new Set(covering.flatMap((s) => (s === undefined ? [] : [s.type])))].sort();
        return joined.has(k) ? { outcome, types, joined: true as const } : { outcome, types };
    });
    const controls = c.controls.map((k) => ({ outcome: owed(c.text, k.start, k.end).some((i) => over(i) !== undefined) ? 'masked' as const : 'clear' as const }));
    return { entities, controls, overNoEntity: spansOverNoEntity(c, m) };
}

/** The tag types of the spans over no letter or digit of any entity of the case, sorted: the set's spurious spans. */
export function spansOverNoEntity(c: GoldCase, m: Masking): TagType[] {
    const owedUnits = new Set(c.entities.flatMap((e) => owed(c.text, e.start, e.end)));
    return checkedSpans(c, m).filter((s) => !owed(c.text, s.start, s.end).some((i) => owedUnits.has(i))).map((s) => s.type).sort();
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * Whether a case's outcome differs from the pinned one: a coverage, a join, a control, a type where it is pinned, or the
 * spans over no entity where the set pins them.
 */
export function changedFrom(pinned: PinnedCase, got: CaseOutcome): boolean {
    return pinned.entities.some((p, k) => p.outcome !== got.entities[k].outcome || (p.joined === true) !== (got.entities[k].joined === true)
        || (p.typePinned && !sameList(p.types, got.entities[k].types)))
        || pinned.controls.some((p, k) => p.outcome !== got.controls[k].outcome)
        || (pinned.overNoEntity !== undefined && !sameList(pinned.overNoEntity, got.overNoEntity));
}

export type ClassCounts = {
    cases: number;
    entities: number;
    masked: number;
    partial: number;
    clear: number;
    /** partial and in clear: an entity of which a letter or digit no span covers. */
    leaked: number;
    /** Entities a span ran on into another entity. */
    joined: number;
    controls: number;
    controlsMasked: number;
    spansOverNoEntity: Partial<Record<TagType, number>>;
};
export type TypeCounts = {
    entities: number;
    masked: number;
    partial: number;
    clear: number;
    leaked: number;
    /** The types of the tags over each entity of the type, joined by `+`; `none` for one in clear. */
    tags: Record<string, number>;
};
export type Classes = {
    total: ClassCounts;
    forms: Partial<Record<string, ClassCounts>>;
    shapes: Partial<Record<ShapeName, ClassCounts>>;
    types: Partial<Record<EntityType, TypeCounts>>;
};

export type Scored = { readonly case: GoldCase; readonly outcome: CaseOutcome; readonly overNoEntity: readonly TagType[] };

function emptyCounts(): ClassCounts {
    return { cases: 0, entities: 0, masked: 0, partial: 0, clear: 0, leaked: 0, joined: 0, controls: 0, controlsMasked: 0, spansOverNoEntity: {} };
}

function addTo(counts: ClassCounts, s: Scored): void {
    counts.cases++;
    for (const e of s.outcome.entities) {
        counts.entities++;
        counts[e.outcome]++;
        if (e.outcome !== 'masked') counts.leaked++;
        if (e.joined === true) counts.joined++;
    }
    for (const k of s.outcome.controls) {
        counts.controls++;
        if (k.outcome === 'masked') counts.controlsMasked++;
    }
    for (const t of s.overNoEntity) counts.spansOverNoEntity[t] = (counts.spansOverNoEntity[t] ?? 0) + 1;
}

/** The counts per class, each class in a fixed order so that two reports of one set compare as text; `forms` the set's. */
export function classesOf(scored: readonly Scored[], setForms: readonly string[] = FORMS): Classes {
    const total = emptyCounts();
    const forms: Partial<Record<string, ClassCounts>> = {};
    const shapes: Partial<Record<ShapeName, ClassCounts>> = {};
    const types: Partial<Record<EntityType, TypeCounts>> = {};
    for (const form of setForms) for (const s of scored) if (s.case.form === form) addTo((forms[form] ??= emptyCounts()), s);
    for (const shape of SHAPE_NAMES) for (const s of scored) if (s.case.shapes.includes(shape)) addTo((shapes[shape] ??= emptyCounts()), s);
    for (const s of scored) addTo(total, s);
    for (const type of ENTITY_TYPES) {
        for (const s of scored) {
            s.case.entities.forEach((e, k) => {
                if (e.type !== type) return;
                const counts = (types[type] ??= { entities: 0, masked: 0, partial: 0, clear: 0, leaked: 0, tags: {} });
                const got = s.outcome.entities[k];
                counts.entities++;
                counts[got.outcome]++;
                if (got.outcome !== 'masked') counts.leaked++;
                const key = got.types.length === 0 ? 'none' : got.types.join('+');
                counts.tags[key] = (counts.tags[key] ?? 0) + 1;
            });
        }
        const counts = types[type];
        if (counts) counts.tags = Object.fromEntries(Object.entries(counts.tags).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return { total, forms, shapes, types };
}
