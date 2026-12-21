// What the class cases (cases.ts) read beyond the leaks: the writings of one value or one person, by the tags over them, and the
// letters and digits a masking takes beyond the entities of its page.
//
// A GROUP is the entities of one case that carry one `same` key: one value, or one person, written more than once. Written again (two
// writings or more) and every writing masked whole (`outcomeOf`), under one tag it is one counter or one identity; under more, two Tier 3
// counters when every tag is a Tier 3 one, else name tags of a value typed otherwise; a writing left in clear, or in part, makes the group
// not masked at every writing (a leak, counted as such by score.ts). A JOIN is two keys of one case, two values, sharing a tag.
// BEYOND is every letter or digit under a span and outside every entity of its page: what a reader loses to a span that takes too much.

import type { MaskedSpan } from '../../services/masker/src/pipeline/mask.ts';
import { outcomeOf, tagTypeOf } from '../../services/masker/src/testing/gold/score.ts';
import { parseTags } from '../../packages/gbtag/src/index.ts';
import type { CasePage, ClassCase } from './cases.ts';
import type { Difference } from './roundTrip.ts';

/** A page's masking by its id (`<case>/p<n>`): its final spans and its round trip's differences; null for a page the route refused. */
export type MaskingOf = (id: string) => { readonly spans: readonly MaskedSpan[]; readonly differences: readonly Difference[] } | null;

export type Writing = { readonly page: number; readonly surface: string; readonly type: string; readonly outcome: string; readonly tags: readonly string[]; readonly decodedAs: string | null };
export type Group = { readonly case: string; readonly key: string; readonly writings: readonly Writing[]; readonly tags: number; readonly tier3: boolean; readonly masked: boolean };
export type Join = { readonly case: string; readonly keys: readonly [string, string]; readonly tag: string };

/** The tags over a stretch: each span over any of it, once. */
function tagsOver(spans: readonly MaskedSpan[], start: number, end: number): string[] {
    return [...new Set(spans.filter((s) => s.start < end && start < s.end).map((s) => s.tag))];
}

/** Each case's groups and joins. */
export function groupsOf(cases: readonly ClassCase[], maskingOf: MaskingOf): { readonly groups: Group[]; readonly joins: Join[] } {
    const groups: Group[] = [];
    const joins: Join[] = [];
    for (const c of cases) {
        const byKey = new Map<string, Writing[]>();
        const tags = new Map<string, Set<string>>();
        const allMasked = new Map<string, boolean>();
        c.pages.forEach((page, k) => {
            const m = maskingOf(`${c.id}/p${k + 1}`);
            const keyed = page.entities.filter((e) => e.same !== undefined);
            // Each writing masked whole, in part or in clear, by the sets' own scorer: a writing in part is not masked.
            const outcomes = m === null || keyed.length === 0 ? [] : outcomeOf(
                { id: c.id, form: '', text: page.text, shapes: [], entities: keyed.map(({ start, end, type, surface }) => ({ start, end, type, surface })), controls: [] },
                { masked: rebuilt(page.text, m.spans), spans: m.spans },
            ).entities;
            keyed.forEach((e, i) => {
                const over = tagsOver(m?.spans ?? [], e.start, e.end);
                const outcome = outcomes[i]?.outcome ?? 'clear';
                const decoded = m?.differences.find((d) => d.start <= e.start && e.end <= d.end && d.kind !== 'literal');
                (byKey.get(e.same!) ?? byKey.set(e.same!, []).get(e.same!)!).push({ page: k + 1, surface: e.surface, type: e.type, outcome, tags: over, decodedAs: decoded?.decoded ?? null });
                const set = tags.get(e.same!) ?? tags.set(e.same!, new Set()).get(e.same!)!;
                for (const t of over) set.add(t);
                allMasked.set(e.same!, (allMasked.get(e.same!) ?? true) && outcome === 'masked');
            });
        });
        for (const [key, writings] of byKey) {
            const all = tags.get(key)!;
            groups.push({ case: c.id, key, writings, tags: all.size, tier3: all.size > 0 && [...all].every((tag) => parseTags(tag)[0]?.kind === 'tier3'), masked: allMasked.get(key)! });
        }
        const keys = [...tags.keys()];
        for (const [i, a] of keys.entries()) {
            for (const b of keys.slice(i + 1)) {
                const shared = [...tags.get(a)!].find((tag) => tags.get(b)!.has(tag));
                if (shared !== undefined) joins.push({ case: c.id, keys: [a, b], tag: shared });
            }
        }
    }
    return { groups, joins };
}

/** The text with each span replaced by its tag: the masked text the spans give, which the scorer holds them to. */
function rebuilt(text: string, spans: readonly MaskedSpan[]): string {
    let out = '';
    let at = 0;
    for (const s of spans) {
        out += text.slice(at, s.start) + s.tag;
        at = s.end;
    }
    return out + text.slice(at);
}

/** The groups written again (two writings or more), by what their tags say: one tag; Tier 3 counters; name tags; a writing not masked whole. */
export function writtenAgain(groups: readonly Group[]): { readonly again: number; readonly oneTag: number; readonly moreTags: number; readonly counters: number; readonly nameTags: number; readonly notAllMasked: number } {
    const again = groups.filter((g) => g.writings.length > 1);
    return {
        again: again.length,
        oneTag: again.filter((g) => g.masked && g.tags === 1).length,
        moreTags: again.filter((g) => g.masked && g.tags > 1).length,
        counters: again.filter((g) => g.masked && g.tags > 1 && g.tier3).length,
        nameTags: again.filter((g) => g.masked && g.tags > 1 && !g.tier3).length,
        notAllMasked: again.filter((g) => !g.masked).length,
    };
}

/** A span over a letter or digit of two entities or more of its page: where, its tag's type, and the entities it runs over. */
export type SpanOverTwo = { readonly id: string; readonly span: string; readonly type: string; readonly entities: readonly string[]; readonly persons: number };

/** The spans of the pages that cover a letter or digit of two entities or more, each with the entities it covers. */
export function spansOverTwo(pages: ReadonlyArray<{ readonly id: string; readonly page: CasePage }>, maskingOf: MaskingOf): SpanOverTwo[] {
    const rows: SpanOverTwo[] = [];
    for (const { id, page } of pages) {
        const m = maskingOf(id);
        if (m === null) continue;
        for (const s of m.spans) {
            const hit = page.entities.filter((e) => [...page.text.slice(Math.max(e.start, s.start), Math.min(e.end, s.end))].some((ch) => LETTER_OR_DIGIT.test(ch)));
            if (hit.length > 1) rows.push({ id, span: page.text.slice(s.start, s.end), type: tagTypeOf(s.tag) ?? 'none', entities: hit.map((e) => `${e.surface} (${e.type})`), persons: hit.filter((e) => e.type === 'PERSON').length });
        }
    }
    return rows;
}

/** The spans of the pages that cover a letter or digit of two entities or more, and of two persons or more: one value or one name run over others. */
export function spansOverEntities(pages: ReadonlyArray<{ readonly id: string; readonly page: CasePage }>, maskingOf: MaskingOf) {
    let overTwo = 0;
    let overTwoPersons = 0;
    for (const row of spansOverTwo(pages, maskingOf)) {
        overTwo++;
        if (row.persons > 1) overTwoPersons++;
    }
    return { overTwo, overTwoPersons };
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** The letters and digits the masking of each page covers outside every entity of the page, and the entities' own. */
export function beyondOf(pages: ReadonlyArray<{ readonly id: string; readonly page: CasePage }>, maskingOf: MaskingOf) {
    let beyond = 0;
    let entityUnits = 0;
    const rows: Array<{ readonly id: string; readonly span: string; readonly type: string; readonly beyond: number }> = [];
    for (const { id, page } of pages) {
        const m = maskingOf(id);
        if (m === null) continue;
        const inEntity = new Uint8Array(page.text.length);
        for (const e of page.entities) inEntity.fill(1, e.start, e.end);
        for (const e of page.entities) for (const ch of page.text.slice(e.start, e.end)) if (LETTER_OR_DIGIT.test(ch)) entityUnits++;
        for (const s of m.spans) {
            let n = 0;
            for (let i = s.start; i < s.end;) {
                const ch = String.fromCodePoint(page.text.codePointAt(i)!);
                if (LETTER_OR_DIGIT.test(ch) && inEntity[i] === 0) n++;
                i += ch.length;
            }
            beyond += n;
            if (n > 0) rows.push({ id, span: page.text.slice(s.start, s.end), type: tagTypeOf(s.tag) ?? 'none', beyond: n });
        }
    }
    return { beyond, entityUnits, rows };
}
