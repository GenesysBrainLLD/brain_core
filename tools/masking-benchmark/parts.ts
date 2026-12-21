// A class read by its parts: the row's own cases, the positive controls and the comparisons apart (cases.ts, `role`), each by type, by
// layout and by form; and, where a row's cases hold values beside the row's own, the row's value read inside them, each rule beside a
// control (controls.ts). THE ROW'S VALUE, read off the cases' own text and parts, never off the masker; a class not below is read by type:
//   - tab-table-header: a table is two lines or more holding a tab, on one page; the row's form is its header line's sum after a label (a
//     letter on that line before it), the first sum of such a page. A page of one such line holds no table, and a table whose first line
//     holds no label (a column of sums, the value first) is not the row's form: each is counted apart, never in the header's count;
//   - dob-other-calendar: a date of birth in a four-digit year or a long form, against a two-digit year with slashes or dots, and one with
//     hyphens, counted apart;
//   - malay-cycle-year: which part of a date of birth left is in clear or in part, the date before the parentheses or the cycle's name
//     inside them.

import { outcomeOf } from '../../services/masker/src/testing/gold/score.ts';
import type { MaskedSpan } from '../../services/masker/src/pipeline/mask.ts';
import { roleOf, type CaseEntity, type CasePage, type ClassCase } from './cases.ts';
import { beyondOf, spansOverEntities, spansOverTwo, type MaskingOf } from './groups.ts';
import { scoreSet } from './score.ts';

/** A page of a class, as the parts read it: its id (`<case>/p<n>`), its case and its page. */
export type PartPage = { readonly id: string; readonly case: ClassCase; readonly page: CasePage };

type Tally = { entities: number; leaked: number; mistyped: number };
const tally = (): Tally => ({ entities: 0, leaked: 0, mistyped: 0 });

/** One part of a class: its counts, by type, by layout and by form, and what its spans take beyond its entities. */
export type Part = {
    pages: number;
    entities: number;
    leaked: number;
    mistyped: number;
    falsePositives: number;
    controls: number;
    controlsMasked: number;
    byType: Record<string, Tally>;
    byLayout: Record<string, Tally>;
    byForm: Record<string, { pages: number; byType: Record<string, Tally>; controls: number; controlsMasked: number }>;
    beyond: number;
    entityUnits: number;
    overTwo: number;
    overTwoPersons: number;
};

const goldOf = (p: PartPage) => ({ id: p.id, form: '', text: p.page.text, shapes: [], entities: p.page.entities.map(({ start, end, type, surface }) => ({ start, end, type, surface })), controls: p.page.controls });

/** The text with each span replaced by its tag: the masking the sets' scorer holds the spans to. */
function rebuilt(text: string, spans: readonly MaskedSpan[]): string {
    let out = '';
    let at = 0;
    for (const s of spans) {
        out += text.slice(at, s.start) + s.tag;
        at = s.end;
    }
    return out + text.slice(at);
}

/** Each entity of a page masked, partial or in clear, and its tags' types, by the sets' own scorer. */
function outcomesOf(p: PartPage, spans: readonly MaskedSpan[]) {
    return outcomeOf(goldOf(p), { masked: rebuilt(p.page.text, spans), spans });
}

/** A class's pages read by part: the row's (no role), the controls' and the comparisons'. A page the route refused is read in none. */
export function partsOf(pages: readonly PartPage[], maskingOf: MaskingOf): Record<string, Part> {
    const out: Record<string, Part> = {};
    for (const role of ['row', 'control', 'comparison'] as const) {
        const mine = pages.filter((p) => roleOf(p.case) === role && maskingOf(p.id) !== null);
        if (mine.length === 0) continue;
        const score = scoreSet(mine.map(goldOf), new Map(mine.map((p) => [p.id, { masked: rebuilt(p.page.text, maskingOf(p.id)!.spans), spans: maskingOf(p.id)!.spans }])));
        const part: Part = {
            pages: mine.length, entities: score.total.entities, leaked: score.total.leaked, mistyped: score.total.mistyped, falsePositives: score.falsePositives.total,
            controls: score.falsePositives.controls, controlsMasked: score.falsePositives.controlsMasked, byType: {}, byLayout: {}, byForm: {}, beyond: 0, entityUnits: 0, overTwo: 0, overTwoPersons: 0,
        };
        for (const p of mine) {
            const got = outcomesOf(p, maskingOf(p.id)!.spans);
            const form = (part.byForm[p.case.form ?? '(none)'] ??= { pages: 0, byType: {}, controls: 0, controlsMasked: 0 });
            form.pages++;
            form.controls += p.page.controls.length;
            form.controlsMasked += got.controls.filter((c) => c.outcome === 'masked').length;
            p.page.entities.forEach((e, k) => {
                const o = got.entities[k]!;
                const leaked = o.outcome !== 'masked';
                const mistyped = o.outcome !== 'clear' && o.types.some((t) => t !== e.type && t !== 'REDACTED');
                for (const t of [(part.byType[e.type] ??= tally()), (part.byLayout[p.case.layout] ??= tally()), (form.byType[e.type] ??= tally())]) {
                    t.entities++;
                    if (leaked) t.leaked++;
                    if (mistyped) t.mistyped++;
                }
            });
        }
        const read = mine.map((p) => ({ id: p.id, page: p.page }));
        const beyond = beyondOf(read, maskingOf);
        const over = spansOverEntities(read, maskingOf);
        part.beyond = beyond.beyond;
        part.entityUnits = beyond.entityUnits;
        part.overTwo = over.overTwo;
        part.overTwoPersons = over.overTwoPersons;
        out[role] = part;
    }
    return out;
}

/** The spans of a class's pages over two entities or more, by part: where, and over which. */
export function overTwoRowsOf(pages: readonly PartPage[], maskingOf: MaskingOf) {
    return spansOverTwo(pages.map((p) => ({ id: p.id, page: p.page })), maskingOf).map((row) => ({ ...row, role: roleOf(pages.find((p) => p.id === row.id)!.case) }));
}

/** The row's value of a class whose row's cases hold other values (the module's header), on the row's own cases; null for a class read by type. */
export function rowValuesOf(cls: string, pages: readonly PartPage[], maskingOf: MaskingOf): Record<string, Tally> | Record<string, number> | null {
    const rows = pages.filter((p) => roleOf(p.case) === 'row' && maskingOf(p.id) !== null);
    const count = (pick: (e: CaseEntity, p: PartPage) => string | null) => {
        const t: Record<string, Tally> = {};
        for (const p of rows) {
            const got = outcomesOf(p, maskingOf(p.id)!.spans);
            p.page.entities.forEach((e, k) => {
                const key = pick(e, p);
                if (key === null) return;
                const slot = (t[key] ??= tally());
                slot.entities++;
                if (got.entities[k]!.outcome !== 'masked') slot.leaked++;
            });
        }
        return t;
    };
    if (cls === 'tab-table-header') return count((e, p) => headerSumOf(e, p.page));
    if (cls === 'dob-other-calendar') return count((e) => calendarFormOf(e));
    if (cls === 'malay-cycle-year') {
        const which: Record<string, number> = {};
        for (const p of rows) {
            const spans = maskingOf(p.id)!.spans;
            const got = outcomesOf(p, spans);
            p.page.entities.forEach((e, k) => {
                if (e.type !== 'DOB' || got.entities[k]!.outcome === 'masked') return;
                const key = cyclePartLeft(p, e, spans);
                which[key] = (which[key] ?? 0) + 1;
            });
        }
        return which;
    }
    return null;
}

/** A sum's place in a tab table's page: the header's sum, another sum of the table, or out of the row's form (the header of tab-table-header). */
export function headerSumOf(e: CaseEntity, page: CasePage): string | null {
    if (e.type !== 'AMOUNT') return null;
    if (page.text.split(/\r?\n/).filter((line) => line.includes('\t')).length < 2) return 'out of the row\'s form: no table on the page';
    const first = page.entities.filter((y) => y.type === 'AMOUNT')[0]!;
    const lineStart = page.text.lastIndexOf('\n', first.start - 1) + 1;
    if (!/\p{L}/u.test(page.text.slice(lineStart, first.start))) return 'out of the row\'s form: a header with no label';
    return first === e ? 'the header\'s sum' : 'another sum of the table';
}

/** A date of birth's form in another calendar's row: a four-digit year or a long form, or one of the two-digit forms. */
export function calendarFormOf(e: CaseEntity): string {
    if (e.type !== 'DOB') return 'not a date of birth';
    if (/^\d{1,2}-\d{1,2}-\d{2}$/.test(e.surface)) return 'a two-digit year with hyphens (another row\'s gap)';
    if (/^\d{1,2}[/.]\d{1,2}[/.]\d{2}$/.test(e.surface)) return 'a two-digit year with slashes or dots (the row: masked)';
    return 'a four-digit year or a long form';
}

/** Which part of a Malay lunar date of birth is left: the date before the parentheses, the cycle's name inside them, both, or no cycle. */
export function cyclePartLeft(p: PartPage, e: CaseEntity, spans: readonly MaskedSpan[]): string {
    const cut = e.surface.indexOf('(');
    if (cut < 0) return 'no cycle';
    const halves = [[e.start, e.start + cut], [e.start + cut, e.end]] as const;
    const left = outcomeOf({ id: p.id, form: '', text: p.page.text, shapes: [], entities: halves.map(([s, t]) => ({ start: s, end: t, type: 'DOB' as const, surface: p.page.text.slice(s, t) })), controls: [] },
        { masked: rebuilt(p.page.text, spans), spans }).entities.map((y) => y.outcome !== 'masked');
    return left[0] && left[1] ? 'both' : left[0] ? 'the date' : 'the cycle\'s name';
}
