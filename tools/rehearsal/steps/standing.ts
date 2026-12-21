// What stands of all the run wrote in its project, read whole before something goes and again after it: the feed's rows, each document by
// its pages as its owner reads them, each unit their records state, and each thread of the writer's key. A deletion that reaches past what
// it names is seen so wherever it reaches; one that falls short of it, by what is asked for what went, and by every reply after it.

import { RETIRED_NOTES, type RetiredBecause } from '../../../services/core/src/repositories/derivedAnswers.ts';
import { sameJson, sameSet, type Conditions } from '../checks.ts';
import { asJson, texts, type Json } from '../contracts.ts';
import type { Rehearsal } from '../rehearsal.ts';
import { catalog, dataOf, recordsOf, settled, typeOf, units } from './readings.ts';

/** The Spaces the run's documents stand in, and the writer's threads, each by the name its step gave it. */
const SPACES = ['alpha', 'beta'] as const;
const THREADS = { conversation: 'alpha', sdkConversation: 'alpha', pyConversation: 'alpha', elsewhere: 'beta' } as const;
type Thread = keyof typeof THREADS;

type Held = ReadonlyMap<string, unknown>;
export type Standing = {
    readonly feed: ReadonlyMap<string, Json>; readonly pages: Held; readonly units: Held; readonly threads: ReadonlyMap<string, readonly Json[]>;
    /** The units the records of the one document told apart state, which alone may go or change with it. */
    readonly its: readonly string[];
};

/** A reading without the place it gives a thing among the day's its reader reads, which moves as another of them goes. */
const unplaced = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (name, held: unknown) => (name === 'order' ? undefined : held)));

/** The units of some types in both Spaces, or of one document's records alone, as the owner's session reads them: each by its type and its key, one of none by its record. */
async function unitsHeld(r: Rehearsal, types: readonly string[], where: Json = {}): Promise<Held> {
    const held = new Map<string, unknown>();
    for (const type of types) {
        const { rows } = await units((more) => r.owned('toolRecords', { type, ...where, spaces: SPACES.map((space) => r.need(space)), ...more }));
        for (const row of rows) held.set(JSON.stringify([type, Object.keys(asJson(row.unit)).length > 0 ? row.unit : recordsOf(row)[0]]), unplaced(row));
    }
    return held;
}

/** Every page of a document, as the owner's session reads it in its Space; of one its writer alone reads, what it says instead. */
async function pagesHeld(r: Rehearsal, doc: string, space: string): Promise<readonly unknown[]> {
    const pages: Json[] = [];
    do pages.push(dataOf(await r.owned('toolRead', { doc, page: pages.length + 1, spaces: [r.need(space)] }))); while (pages.length < Number(pages[0]?.last_page ?? 0));
    return pages.map(unplaced);
}

/** A thread of the writer's, whole and masked. */
async function threadHeld(r: Rehearsal, thread: Thread): Promise<readonly Json[]> {
    const key = await r.keyCredential('writer');
    const of = { projectId: r.project, spaceId: r.need(THREADS[thread]), conversationId: r.need(thread) };
    const { items, whole } = await r.pages(async (cursor) => r.value(await r.sdk.call(key, 'readMaskedHistory', { ...of, ...(cursor === null ? {} : { cursor }) }), `the thread ${thread}`));
    if (!whole) throw new Error(`the thread ${thread}: its pages do not end`);
    return items;
}

/** What stands once the installation has no more to do on any of it, the units of one document told apart. */
export async function standing(r: Rehearsal, document: string | null = null): Promise<Standing> {
    const feed = new Map<string, Json>();
    for (const space of SPACES) for (const [id, row] of (await settled(r, 'writer', space)).items) feed.set(id, row);
    const types = await catalog(r);
    const named = (rows: ReadonlyArray<Json | undefined>): readonly string[] => [...new Set(rows.flatMap((row) => texts(row?.typeIds)))].map((id) => String(typeOf(types, String(id))?.name));
    const pages = new Map<string, unknown>();
    for (const [id, own] of r.standing) pages.set(id, await pagesHeld(r, id, own.space));
    const threads = new Map<string, readonly Json[]>();
    for (const thread of Object.keys(THREADS) as Thread[]) threads.set(thread, await threadHeld(r, thread));
    return {
        feed, pages, threads, units: await unitsHeld(r, named([...feed.values()])), its: document === null ? [] : [...(await unitsHeld(r, named([feed.get(document)]), { where: { doc: document } })).keys()],
    };
}

/** Whether a message is an answer retired since it was `before`: its place kept, its words and its member gone, the note of why `because` says. */
const isRetired = (before: Json, after: Json | undefined, because: RetiredBecause): boolean => before.role === 'answer' && after?.text === RETIRED_NOTES[because] && after.answer === undefined
    && sameJson([after.position, after.role, after.writtenAt], [before.position, before.role, before.writtenAt]);

/** The last answer of a thread, there before something went and retired with it, `because` its note. */
export const lastRetired = (before: Standing, after: Standing, thread: Thread, because: RetiredBecause): Conditions => {
    const last = before.threads.get(thread)?.at(-1) ?? {};
    return { 'an answer there before': last.answer !== undefined, 'its answer retired': isRetired(last, after.threads.get(thread)?.at(-1), because) };
};

/** Whether two readings hold the same things, each as it was, but for those named. */
function sameBut(before: Held, after: Held, but: readonly string[]): boolean {
    const others = (held: Held): readonly string[] => [...held.keys()].filter((name) => !but.includes(name));
    return sameSet(others(after), others(before)) && others(before).every((name) => sameJson(after.get(name), before.get(name)));
}

/** The writer's threads in alpha, where every document the run takes stood before their first turn: those whose answers may have been shown one. */
const OF_ALPHA = (Object.keys(THREADS) as Thread[]).filter((thread) => THREADS[thread] === 'alpha');

/** What went, as a check past it names it: its document, and why the answers shown it are retired (derivedAnswers.ts, RETIRED_NOTES). */
export type Gone = { readonly document: string; readonly because: RetiredBecause };

/**
 * What must stand past a deletion or an erasure: all but `gone`'s document, the units its records stated, and in the threads `shown` the answers that may
 * have been shown it, retired with its note.
 */
export function standsPast(before: Standing, after: Standing, gone: Gone | null = null, shown: readonly string[] = gone === null ? [] : OF_ALPHA): Conditions {
    const taken = gone === null ? [] : [gone.document];
    const stands = (thread: string, messages: readonly Json[]): boolean => {
        const left = after.threads.get(thread) ?? [];
        const mayGo = shown.includes(thread);
        return messages.length > 0 && left.length === messages.length && messages.every((message, i) => sameJson(left[i], message) || (mayGo && gone !== null && isRetired(message, left[i], gone.because)));
    };
    return {
        'every other document as it was in the feed': sameSet([...after.feed.keys()], [...before.feed.keys()]) && sameBut(before.feed, after.feed, taken),
        'every other that stands as its pages read': after.pages.size > 1 && [...after.pages].every(([id, pages]) => id === gone?.document || sameJson(pages, before.pages.get(id))),
        'every unit that is none of its records\'': before.units.size > 1 && sameBut(before.units, after.units, [...before.its, ...after.its]), 'every turn as it was, and every answer not shown it': [...before.threads].every(([thread, messages]) => stands(thread, messages)),
    };
}
