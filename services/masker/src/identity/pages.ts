// A project's pages as the identity step reads them, rebuilt inside the masker from what the core keeps: each page's passages in their
// order, its Tier 1 and 2 tags given back as their forms to show in its write, a name's held too_long as its identity's canonical and the
// words its marks say it writes short, its Tier 3 values written as their types -- the judge reads names, never an amount, an address or a
// date of birth --, and each name's mention placed where its form stands, with the surface the page wrote there and the type read there,
// both from the write's register of its occurrences. Nothing of it is kept: a page is rebuilt at each step from the passages and the
// registry, and forgotten with the call. A page's passages are cut at its lines' ends
// (services/core/src/ingest/document/cut.ts), so they are joined by a line's end. The rebuild paces itself as the step's views do
// (nodes.ts), in the call that opens what it reads: a project's pages grow to tens of thousands of mentions. It also says where the
// proposer's window ends and each value's room there, read on the masked text the core holds (proposals.ts, WindowRoom).

import { ESCAPE, escapeAt, tagAt } from '../../../../packages/gbtag/src/index.ts';
import { NAME_TYPES, type HeldForm, type NameType, type Occurrence } from '../entities.ts';
import { PACE_MENTIONS, pacedSort } from './pace.ts';
import { WindowRoom, type ProposalWindow } from './proposals.ts';

/** A passage as the step reads it: its document, its page, its place in the document, the namespace of its page's write, its masked text. */
export type StepPassage = {
    readonly document: string; readonly version: number; readonly page: number; readonly ordinal: number; readonly write: string; readonly text: string;
};

/**
 * What a page's write registers of its Tier 1 and 2 entities: every surface, the first its form to show, null one past its family's cap,
 * and each occurrence in order.
 */
export type WriteRegistry = { readonly forms: readonly HeldForm[]; readonly occurrences: readonly Occurrence[] };

/**
 * A name's mention on a rebuilt page: where its form to show stands, in UTF-16 units, the surface the page wrote and the type read there, its
 * tag's where no context gave one there (`unsettled`: a card's words alone, pipeline/candidate.ts).
 */
export type Mention = {
    readonly id: string; readonly document: string; readonly page: number; readonly start: number; readonly end: number;
    readonly surface: string; readonly detected: NameType; readonly unsettled?: true;
};

/**
 * A page rebuilt: its write, its text, where each of its passages lies in it, its names' mentions, each name's surfaces in its write, the
 * places of its canonical's words its forms past their cap write short, by their marks (docs/architecture/formats/codec.md, "The marks"), and its proposal.
 */
export type RebuiltPage = {
    readonly document: string; readonly version: number; readonly page: number; readonly write: string; readonly text: string;
    readonly passages: ReadonlyArray<{ readonly ordinal: number; readonly start: number; readonly end: number }>;
    readonly mentions: readonly Mention[]; readonly surfaces: ReadonlyMap<string, readonly string[]>; readonly short: ReadonlyMap<string, ReadonlySet<number>>;
    readonly proposal: ProposalWindow;
};

/**
 * The proposer's window of a page, read on its masked text, its passages joined by a line's end (proposals.ts, WindowRoom): its text to
 * `end`, in UTF-16 units; each Tier 1 or 2 value standing within it, by id, place in the page's text and whether its type is a name's, in
 * order; and the room of each in the question, in units -- an end and a room that its plain text, its tags, their types and count set.
 */
const NAMES: ReadonlySet<string> = new Set(NAME_TYPES);

/** Where a run of a passage's plain text ends: the escape character or a bracket, the two characters the rebuild reads one by one. */
const RUN_END = new RegExp(`[[${ESCAPE}]`, 'g');

/** `item` put last in `key`'s list, the list never copied: a name of thousands of occurrences in one write, or a page of thousands of passages, read once. */
function put<T>(lists: Map<string, T[]>, key: string, item: T): void {
    const held = lists.get(key);
    if (held === undefined) lists.set(key, [item]);
    else held.push(item);
}

/**
 * A registry's surfaces and occurrences by identity, each in its write's order, and the places its marks hold, of all its forms past their
 * cap; `pace` awaited every PACE_MENTIONS of them.
 */
async function byIdentity(registry: WriteRegistry, pace: () => Promise<void>): Promise<{
    readonly forms: Map<string, Array<string | null>>; readonly occurrences: Map<string, Occurrence[]>; readonly short: Map<string, Set<number>>;
}> {
    const forms = new Map<string, Array<string | null>>();
    const occurrences = new Map<string, Occurrence[]>();
    const short = new Map<string, Set<number>>();
    let read = 0;
    for (const f of registry.forms) {
        put(forms, f.id, f.form);
        if (f.short !== undefined) {
            const places = short.get(f.id) ?? new Set<number>();
            for (const k of f.short) places.add(k);
            short.set(f.id, places);
        }
        if ((read += 1) % PACE_MENTIONS === 0) await pace();
    }
    for (const o of registry.occurrences) {
        put(occurrences, o.id, o);
        if ((read += 1) % PACE_MENTIONS === 0) await pace();
    }
    return { forms, occurrences, short };
}

/**
 * One page from its passages, in their order, and its write's registry: the text with each escape undone and each Tier 1 or 2 tag its form to
 * show, the k-th tag of an identity its k-th occurrence; one held too_long its identity's canonical, so that a name past its cap is read as
 * any other; a Tier 3 tag, or one with neither, written as its type alone: the page names no write's namespace nor identity.
 */
async function rebuilt(document: string, page: number, passages: readonly StepPassage[], registry: WriteRegistry, canonicals: ReadonlyMap<string, string>,
    pace: () => Promise<void>): Promise<RebuiltPage> {
    const { forms, occurrences, short } = await byIdentity(registry, pace);
    const seen = new Map<string, number>();
    const mentions: Mention[] = [];
    const ranges: Array<{ readonly ordinal: number; readonly start: number; readonly end: number }> = [];
    let text = '';
    // The proposer's window, read as the masked text goes by: a plain run, the same in both texts, ends it at a code point; an escape's
    // clear text, a Tier 3 value's type or a card's tag, or a Tier 1 or 2 value it cannot take ends it before them. Once it ends, nothing.
    const room = new WindowRoom();
    let windowEnd = -1;
    const values: Array<ProposalWindow['values'][number]> = [];
    const plain = (run: string) => {
        if (windowEnd >= 0) return;
        const taken = room.plain(run);
        if (taken < run.length) windowEnd = text.length + taken;
    };
    const whole = (written: string) => {
        if (windowEnd >= 0) return;
        if (!room.whole(written)) windowEnd = text.length;
    };
    const value = (id: string, type: string): boolean => {
        if (windowEnd >= 0) return false;
        if (room.value(id, NAMES.has(type))) return true;
        windowEnd = text.length;
        return false;
    };
    for (const [n, passage] of passages.entries()) {
        if (n > 0) { plain('\n'); text += '\n'; }
        const from = text.length;
        const masked = passage.text;
        for (let i = 0; i < masked.length;) {
            // A run of plain text is appended whole: a page built a character at a time is a rope of as many strings, which the
            // collector copies at each scavenge, 5 to 14 ms each at 40,000 mentions, where no pace can cut it.
            RUN_END.lastIndex = i;
            const end = RUN_END.exec(masked)?.index ?? masked.length;
            if (end > i) { const run = masked.slice(i, end); plain(run); text += run; i = end; continue; }
            const escape = escapeAt(masked, i);
            if (escape !== null) { whole(escape.clear); text += escape.clear; i += escape.length; continue; }
            const tag = masked[i] === '[' ? tagAt(masked, i) : null;
            if (tag === null) { plain(masked[i]!); text += masked[i]; i += 1; continue; }
            const shown = tag.kind === 'tier12' ? forms.get(tag.id) : undefined;
            const form = tag.kind !== 'tier12' || shown === undefined ? undefined : shown[0] ?? canonicals.get(tag.id);
            if (tag.kind !== 'tier12' || shown === undefined || form === undefined) {
                // A Tier 1 or 2 tag of no form takes a value's room, as any: the masked text does not say which tags have none.
                const written = tag.kind === 'tier12' || tag.kind === 'tier3' ? `[${tag.type}]` : masked.slice(i, tag.end);
                if (tag.kind === 'tier12') value(tag.id, tag.type);
                else whole(written);
                text += written;
                i = tag.end;
                continue;
            }
            const windowed = value(tag.id, tag.type);
            const k = seen.get(tag.id) ?? 0;
            seen.set(tag.id, k + 1);
            const at = occurrences.get(tag.id)?.[k];
            const start = text.length;
            text += form;
            if (windowed) values.push({ id: tag.id, start, end: text.length, name: NAMES.has(tag.type) });
            if (NAMES.has(tag.type)) {
                const detected = at?.detected ?? (tag.type as NameType);
                mentions.push({ id: tag.id, document, page, start, end: text.length, surface: shown[at?.place ?? 0] ?? form, detected, ...(at?.detected === null ? { unsettled: true as const } : {}) });
            }
            i = tag.end;
        }
        ranges.push({ ordinal: passage.ordinal, start: from, end: text.length });
        await pace();
    }
    const surfaces = new Map<string, readonly string[]>();
    for (const m of mentions) {
        if (surfaces.has(m.id)) continue;
        const held = forms.get(m.id)!.filter((form): form is string => form !== null);
        surfaces.set(m.id, held.length > 0 ? held : [m.surface]);
    }
    const proposal = { end: windowEnd < 0 ? text.length : windowEnd, room: room.room, values };
    return { document, version: passages[0]!.version, page, write: passages[0]!.write, text, passages: ranges, mentions, surfaces, short, proposal };
}

/**
 * Every page of the passages, each its document's and its number's, its passages in their order: a page is the passages of one write,
 * and a passage whose write has no registry among `registries` leaves its page out, counted; `canonicals` each name identity's, by id.
 * `pace` is awaited every PACE_MENTIONS passages grouped and entries of a registry read, after each passage, every PACE_PLACED items sorted.
 */
export async function rebuiltPages(passages: readonly StepPassage[], registries: ReadonlyMap<string, WriteRegistry>,
    pace: () => Promise<void> = async () => {}, canonicals: ReadonlyMap<string, string> = new Map()): Promise<{ readonly pages: RebuiltPage[]; readonly unread: number }> {
    const groups = new Map<string, StepPassage[]>();
    let grouped = 0;
    for (const p of passages) {
        put(groups, `${p.document}\u0000${p.version}\u0000${p.page}\u0000${p.write}`, p);
        if ((grouped += 1) % PACE_MENTIONS === 0) await pace();
    }
    const pages: RebuiltPage[] = [];
    let unread = 0;
    for (const group of groups.values()) {
        const first = group[0]!;
        const registry = registries.get(first.write);
        if (registry === undefined) { unread += 1; continue; }
        pages.push(await rebuilt(first.document, first.page, await pacedSort(group, (a, b) => a.ordinal - b.ordinal, pace), registry, canonicals, pace));
    }
    const order = (a: RebuiltPage, b: RebuiltPage) => (a.document < b.document ? -1 : a.document > b.document ? 1 : a.page - b.page || (a.write < b.write ? -1 : a.write > b.write ? 1 : 0));
    return { pages: await pacedSort(pages, order, pace), unread };
}
