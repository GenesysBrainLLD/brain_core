// The page's proposals: the model reads one rebuilt page and the list of the names standing on it, each
// by the form its write shows, and groups those the page itself shows to be one entity -- a short form defined beside a name, a former
// name, a person named in full and then by surname. A group proposes its pairs, which the judge reads as any other candidate: a proposal
// never links. A page is read to where its question still fits the runtime's bound with each Tier 1 or 2 value at a room of its own, a
// window and rooms that the masked text the core holds alone sets -- its plain text, its tags, their types and their count -- (WindowRoom,
// ProposalWindow; pages.ts walks the text), so that whether the question fits follows no value's length. A value stands whole where its
// room holds it, else as its first code points and its last, so that names alike at their start read apart by their end; a listed name
// not whole, written as another listed name is, or writing a number's mark itself carries its number -- whole only where its room holds
// the number too --, so that each occurrence says which name it is. A page with fewer than two names asks nothing.

import { TIER12_TYPES, tier12Tag } from '../../../../packages/gbtag/src/index.ts';

/** The most UTF-16 units of a text the judge's runtime reads, its manifest's `limits.maxChars` (judge-runtime/model.json). */
export const PROPOSAL_QUESTION_UNITS = 24_000;

/** The most code points of a page's own text a window holds, all of it but its Tier 1 and 2 values: the page the runtime warms at (model.json). */
export const PROPOSAL_CODE_POINTS = 6_000;

/** A value's least room in a window, in UTF-16 units: the shortest Tier 1 or 2 tag's, by the tags' grammar. */
export const LEAST_ROOM = Math.min(...TIER12_TYPES.map((type) => tier12Tag(type, '0'.repeat(16)).length));

/** A page's question: its clear text, then the list of its names, in the frame the proposer's instruction reads. */
const question = (page: string, listing: string): string => `PAGE:\n${page}\n\nNAMES:\n${listing}\n\nJSON:`;

/** The frame's own units: the question of no page and no list. */
const FRAME_UNITS = question('', '').length;

/**
 * A window's page and names, in code points: PROPOSAL_CODE_POINTS of clear text and its names standing there, no longer than it, in the
 * frame, the list's numbers and lines not counted. A question longer is asked before any other pass of its slice (step.ts).
 */
export const WINDOW_QUESTION_CODE_POINTS = 2 * PROPOSAL_CODE_POINTS + FRAME_UNITS;

/** Whether a question is longer than WINDOW_QUESTION_CODE_POINTS, counted in code points, read no further than one past them. */
export function longQuestion(question: PageQuestion): boolean {
    let points = 0;
    for (const _ of question.user) if (++points > WINDOW_QUESTION_CODE_POINTS) return true;
    return false;
}

/**
 * A window's room as a page's masked text goes by: its own text's code points and units, its Tier 1 and 2 values, its names and their
 * list's own units -- a number, its stop and space, the line between two. It takes a piece while its own text holds PROPOSAL_CODE_POINTS
 * at most and the question, each value at LEAST_ROOM, fits PROPOSAL_QUESTION_UNITS; `room` shares what is left by the values and names.
 */
export class WindowRoom {
    #points = 0;
    #units = 0;
    #values = 0;
    readonly #names = new Set<string>();
    #list = 0;

    /** The units the window's own text may still take, each of its values and names at LEAST_ROOM. */
    #left(): number {
        return PROPOSAL_QUESTION_UNITS - FRAME_UNITS - this.#list - this.#units - LEAST_ROOM * (this.#values + this.#names.size);
    }

    /** How many units of a run of plain text the window takes, at a code point: fewer than its length where the window ends within it. */
    plain(run: string): number {
        const left = this.#left();
        let units = 0;
        while (units < run.length && this.#points < PROPOSAL_CODE_POINTS) {
            const high = run.charCodeAt(units);
            const width = high >= 0xd800 && high <= 0xdbff && units + 1 < run.length && (run.charCodeAt(units + 1) & 0xfc00) === 0xdc00 ? 2 : 1;
            if (units + width > left) break;
            units += width;
            this.#points += 1;
        }
        this.#units += units;
        return units;
    }

    /** Whether the window takes a text never split, whole: an escape's clear text, a Tier 3 value's type, a card's tag. */
    whole(text: string): boolean {
        const points = [...text].length;
        if (this.#points + points > PROPOSAL_CODE_POINTS || text.length > this.#left()) return false;
        this.#points += points;
        this.#units += text.length;
        return true;
    }

    /** Whether the window takes a Tier 1 or 2 value, `name` whether its type is a name's: its least room, and a line of the list for a name new to it. */
    value(id: string, name: boolean): boolean {
        const fresh = name && !this.#names.has(id);
        const line = fresh ? String(this.#names.size + 1).length + 2 + (this.#names.size > 0 ? 1 : 0) : 0;
        if (this.#left() < LEAST_ROOM * (fresh ? 2 : 1) + line) return false;
        this.#values += 1;
        if (fresh) {
            this.#names.add(id);
            this.#list += line;
        }
        return true;
    }

    /** Each value's room, in units: the bound less the frame, the window's own text and the list's own units, shared alike by values and names. */
    get room(): number {
        const shares = this.#values + this.#names.size;
        return shares === 0 ? PROPOSAL_QUESTION_UNITS : Math.floor((PROPOSAL_QUESTION_UNITS - FRAME_UNITS - this.#list - this.#units) / shares);
    }
}

/** `text` to its last code point within its first `units` UTF-16 units, a character outside the first plane never split. */
function firstOf(text: string, units: number): string {
    let n = 0;
    for (const c of text) {
        if (n + c.length > units) return text.slice(0, n);
        n += c.length;
    }
    return text;
}

/** `text` from its first code point within its last `units` UTF-16 units, a character outside the first plane never split. */
function lastOf(text: string, units: number): string {
    let at = text.length;
    while (at > 0) {
        const width = at > 1 && (text.charCodeAt(at - 1) & 0xfc00) === 0xdc00 && (text.charCodeAt(at - 2) & 0xfc00) === 0xd800 ? 2 : 1;
        if (text.length - at + width > units) break;
        at -= width;
    }
    return text.slice(at);
}

/** A value as it reads at `room` units: whole where they hold it, else its first code points within half what an ellipsis leaves, it, then its last. */
function atRoom(text: string, room: number): string {
    if (text.length <= room) return text;
    const first = firstOf(text, Math.ceil((room - 1) / 2));
    return `${first}…${lastOf(text, room - 1 - first.length)}`;
}

/** A number's mark as the question writes it: a name that writes one itself would read as the name it numbers. */
const MARK = /\[name \d+\]/u;

/** A name as the list writes it: on one line, its ends' white space left out. */
const oneLine = (text: string): string => text.trim().replaceAll('\n', ' ');

/** A page's window, which its masked text alone sets: where it ends, each value's room, and its Tier 1 and 2 values in their order. */
export type ProposalWindow = {
    readonly end: number; readonly room: number;
    readonly values: ReadonlyArray<{ readonly id: string; readonly start: number; readonly end: number; readonly name: boolean }>;
};

/** What the proposer reads of a rebuilt page (pages.ts, RebuiltPage): its text and its window. */
export type ProposalPage = { readonly text: string; readonly proposal: ProposalWindow };

/** A page's question to the proposer: its user text, and the nodes its list names, in the list's order. */
export type PageQuestion = { readonly user: string; readonly names: readonly string[] };

/** The question of a page, or null where fewer than two nodes stand in its window: each node of a name once, in the order it first stands. */
export function pageQuestion(page: ProposalPage, nodes: ReadonlySet<string>): PageQuestion | null {
    const { end, room, values } = page.proposal;
    const names: string[] = [];
    const number = new Map<string, number>();
    for (const v of values) {
        if (!v.name || !nodes.has(v.id) || number.has(v.id)) continue;
        names.push(v.id);
        number.set(v.id, names.length);
    }
    if (names.length < 2) return null;
    // Each value's text, the same at each of its occurrences, and how many listed names read alike at the room: the list's numbers are
    // theirs alone, so that a name another value writes too is no other name.
    const written = new Map<string, string>();
    for (const v of values) if (!written.has(v.id)) written.set(v.id, page.text.slice(v.start, v.end));
    const alike = new Map<string, number>();
    for (const id of names) {
        const read = atRoom(oneLine(written.get(id)!), room);
        alike.set(read, (alike.get(read) ?? 0) + 1);
    }
    const shown = new Map<string, string>();
    for (const [id, text] of written) {
        const k = number.get(id);
        const alone = text.length <= room && alike.get(atRoom(oneLine(text), room)) === 1 && !MARK.test(text);
        const mark = `[name ${k}]`;
        shown.set(id, k === undefined ? atRoom(text, room) : alone ? text : `${atRoom(text, room - mark.length)}${mark}`);
    }
    let body = '';
    let at = 0;
    for (const v of values) {
        body += page.text.slice(at, v.start) + shown.get(v.id)!;
        at = v.end;
    }
    body += page.text.slice(at, end);
    const listing = names.map((id, i) => `${i + 1}. ${atRoom(oneLine(written.get(id)!), room)}`).join('\n');
    return { user: question(body, listing), names };
}

/**
 * The pairs a reply proposes, each `[first, other]` of a group's nodes in its order: the reply's object from its first `{` to its last `}`,
 * its `groups` lists of the list's numbers, a number outside the list or not an integer left out; a reply of no such object proposes none.
 */
export function proposedPairs(reply: string, names: readonly string[]): Array<readonly [string, string]> {
    const [from, to] = [reply.indexOf('{'), reply.lastIndexOf('}')];
    if (from < 0 || to < from) return [];
    let groups: unknown;
    try {
        const parsed: unknown = JSON.parse(reply.slice(from, to + 1));
        groups = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as { readonly groups?: unknown }).groups : undefined;
    } catch {
        return [];
    }
    if (!Array.isArray(groups)) return [];
    const pairs: Array<readonly [string, string]> = [];
    for (const group of groups) {
        if (!Array.isArray(group)) continue;
        const nodes = new Set<string>();
        for (const k of group) {
            if (typeof k !== 'number' || !Number.isInteger(k) || k < 1 || k > names.length) continue;
            nodes.add(names[k - 1]!);
        }
        const [first, ...others] = nodes;
        for (const other of others) pairs.push([first!, other]);
    }
    return pairs;
}
