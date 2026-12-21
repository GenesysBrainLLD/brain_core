// What several steps of the journey read the same way: a tool through the CLI, a page held to the words it was written in, the feed of a
// Space to its head, a document at rest at its third stage, its records type by type, what an answer rests on read down to its words, and
// the audit lines a reading in clear left. Each gives what the installation said, whole, for a step to hold to what the run wrote.

import { FINISHED_JOB_STATES } from '../../../packages/surface/src/schemas/jobs.ts';
import { FEED_HEAD_PAUSE_MS } from '../../../services/core/src/http/feedRoute.ts';
import { REDACTED } from '../../../packages/gbtag/src/index.ts';
import { behindTags, check, holdsWriting, pairsOf, sameJson, type Behind, type Check, type Conditions } from '../checks.ts';
import { asJson, listOf, texts, type Json } from '../contracts.ts';
import { ANSWER_MS } from '../doors.ts';
import { PAGES_MOST, STAGES_MS, type Own, type Rehearsal, type Released, type Written } from '../rehearsal.ts';

/** What a tool answered, beside how it was presented. */
export const dataOf = (reply: unknown): Json => asJson(asJson(reply).data);

/** A tool's call through the CLI, on a key, over some of the run's Spaces by their names: its whole reply. */
export async function tool(r: Rehearsal, key: string, command: string, call: Json, spaces: readonly string[], what: string, more: readonly string[] = []): Promise<Json> {
    return r.ok(await r.key(key, ['tools', command, '--file', r.json(`call-${command}`, call), '--spaces', spaces.map((s) => r.need(s)).join(','), ...more]), what);
}

/** Whether a tag may stand in the place of a writing: one the run does not know, an erased name's among them, or one it read for that writing, or for one whose words hold it or that holds them. */
const mayStandFor = (r: Rehearsal, { tag, writing }: Behind): boolean => r.known.get(tag)?.some((held) => holdsWriting(held, writing) || holdsWriting(writing, held)) ?? true;

/** A text read masked, held to the words it was written in: what stands behind each of its tags; null where it is another text, or a tag the run knows stands in it for another writing. */
export function readAs(r: Rehearsal, masked: unknown, words: string): readonly Behind[] | null {
    const behind = behindTags(String(masked), words);
    return behind?.every((b) => mayStandFor(r, b)) === true ? behind : null;
}

/** A page of a document of the run's, read in its Space and held to the words it was written in; a reading that holds is kept with the document (Own). */
export async function pageRead(r: Rehearsal, documentId: string, what: string, page = 1, words?: string): Promise<{ readonly data: Json; readonly text: string; readonly behind: readonly Behind[] | null }> {
    const own = r.made.own[documentId] as Own;
    const data = dataOf(await tool(r, 'writer', 'read', { doc: documentId, page }, [own.space], what));
    const passages = listOf(data.passages).map((p) => ({ ordinal: Number(p.passage), text: String(p.text) }));
    const text = passages.map((p) => p.text).join('\n');
    const behind = readAs(r, text, words ?? own.words);
    if (behind !== null && !own.pages.some((held) => held.text === text)) own.pages.push({ page, passages, text, behind });
    return { data, text, behind };
}

/** Whether a tool says the document it was asked for is none its reader may read, and gives nothing of it. */
export const readsNone = (data: Json): boolean => String(data.error).startsWith('"doc" names no document this reader may read') && data.passages === undefined;

/** What a session of the owner's on the data plane says of itself, beside its end. */
export const ownersSession = (r: Rehearsal): Json => ({ kind: 'session', subject: r.owner.subject, sessionUse: 'data', bound: true });

/** A job read until it ends, whatever its end. */
export async function jobEnded(r: Rehearsal, what: string, read: () => Promise<Json>): Promise<Json> {
    return r.until(what, async () => { const job = await read(); return (FINISHED_JOB_STATES as readonly unknown[]).includes(job.state) ? job : null; }, STAGES_MS);
}

/** What a write's job, read whole, says of it: its own, ended well, of the document it wrote, at its version. */
export const jobHolds = (job: Json, { jobId, documentId, version }: Written): Conditions => ({
    'its own job': job.jobId === jobId, 'ended well': job.state === 'succeeded', 'of the document it wrote, at its version': job.documentId === documentId && job.version === version,
});

/** A poll of the feed, from a cursor or from the start. */
export type Poll = (cursor: string | null) => Promise<Json>;

/** The feed of a Space of the run's as the CLI reads it on a key. */
export const cliFeed = (r: Rehearsal, key: string, space: string, more: readonly string[] = []): Poll => async (cursor) =>
    r.ok(await r.key(key, ['changes', '--spaces', r.need(space), ...more, ...(cursor === null ? [] : ['--cursor', cursor])]), `the feed of ${space}`);

/** A feed read to its head: each document at its last state, the first page, and the head's, whose cursor is polled again once its pause is over. */
export type FeedRead = { readonly items: ReadonlyMap<string, Json>; /** Whether each of its pages gave a document once. */ readonly once: boolean; readonly first: Json; readonly head: Json };

export async function feedRead(poll: Poll, from: string | null = null): Promise<FeedRead> {
    const items = new Map<string, Json>();
    const first = await poll(from);
    for (let page = first, once = true, read = 1; ; read += 1) {
        const told = new Map(listOf(page.items).map((item) => [String(item.documentId), item]));
        for (const [documentId, item] of told) items.set(documentId, item);
        once &&= told.size === listOf(page.items).length;
        if (page.nextPollMs !== 0) return { items, once, first, head: page };
        if (read === PAGES_MOST) throw new Error('the feed does not come to its head');
        page = await poll(String(page.cursor));
    }
}

/**
 * A feed read on from the head `from` came to, once the pause that head asks is over: before it, the installation answers from the cursor
 * alone. Each document at the last state told by then; and what it tells anew, for it may tell a state twice, the same each time.
 */
export async function readOn(r: Rehearsal, poll: Poll, from: FeedRead): Promise<FeedRead & { readonly anew: readonly Json[] }> {
    // The head's pause is the installation's own, two seconds at the most: a longer one is none the run waits out.
    const pause = Number(from.head.nextPollMs);
    if (!Number.isInteger(pause) || pause < 1 || pause > FEED_HEAD_PAUSE_MS) throw new Error(`the feed's head asks a pause of ${String(from.head.nextPollMs)} ms, past its ${FEED_HEAD_PAUSE_MS}`);
    await r.installed.clock.sleep(pause);
    const read = await feedRead(poll, String(from.head.cursor));
    return { ...read, items: new Map([...from.items, ...read.items]), anew: [...read.items.values()].filter((item) => !sameJson(item, from.items.get(String(item.documentId)))) };
}

/** A Space's feed once the installation has no more to do on what it holds: each document at its third stage, or deleted. */
export const settled = (r: Rehearsal, key: string, space: string): Promise<FeedRead> => r.until(`every document of ${space} at its third stage`, async () => {
    const read = await feedRead(cliFeed(r, key, space));
    return [...read.items.values()].every((item) => item.stage === 3 || item.change === 'deleted') ? read : null;
}, STAGES_MS);

/** Some documents of a Space's, each waited for to its third stage at the version it was written at: the feed's rows as they stand then, whatever they say. */
export async function atRest(r: Rehearsal, key: string, space: string, documents: readonly Written[]): Promise<ReadonlyMap<string, Json>> {
    let items: ReadonlyMap<string, Json> = new Map();
    await r.awaited(`the third stage of ${documents.map((d) => d.documentId).join(', ')}`, async () => {
        ({ items } = await feedRead(cliFeed(r, key, space)));
        return documents.every((d) => items.get(d.documentId)?.version === d.version && items.get(d.documentId)?.stage === 3) ? items : null;
    }, STAGES_MS);
    return items;
}

/** What a document's row of the feed says where it is the run's write, whole and standing: in its Space, at its version, its stages done. */
export const standsHolds = (r: Rehearsal, item: Json | undefined, document: Written, space: string): Conditions => ({
    'in its Space': item?.spaceId === r.need(space), 'at the version written': item?.version === document.version, 'at its third stage': item?.stage === 3, 'not deleted': item !== undefined && item.change !== 'deleted',
});

/** The project's catalog as a key reads it, every version of every type; and the newest of one type's, by its id. */
export async function catalog(r: Rehearsal): Promise<readonly Json[]> {
    const read = await r.pages(async (cursor) => r.ok(await r.key('writer', ['types', 'list', ...(cursor === null ? [] : ['--cursor', cursor])]), 'the catalog of types'));
    if (!read.whole) throw new Error('the catalog of types does not end');
    return read.items;
}
export const typeOf = (types: readonly Json[], typeId: string): Json | undefined => types.filter((t) => t.typeId === typeId).at(-1);

/** A tool's rows, every page -- `read` asked again with the cursor each page gives --, and whether the last page was reached. */
export async function units(read: (more: Json) => Promise<Json>): Promise<{ readonly rows: readonly Json[]; readonly whole: boolean; readonly replies: readonly Json[] }> {
    const replies: Json[] = [];
    for (let page = 1, more: Json = {}; page <= PAGES_MOST; page += 1) {
        const reply = await read(more);
        replies.push(reply);
        const { next_cursor: cursor } = dataOf(reply);
        if (cursor === undefined) break;
        more = { cursor };
    }
    return { replies, rows: replies.flatMap((reply) => listOf(dataOf(reply).rows)), whole: dataOf(replies.at(-1)).complete === true };
}

/** A type's units as the CLI reads them on the writer's key in a Space of the run's, under the filters `where` names. */
export const unitsOf = (r: Rehearsal, space: string, type: string, where: Json | null, what: string) =>
    units((more) => tool(r, 'writer', 'records', { type, ...(where === null ? {} : { where }), ...more }, [space], what));

/** The history of the unit a record states, the record named by its Space and its id, as the CLI reads it on the writer's key: what closed what in it kept. */
export async function historyOf(r: Rehearsal, space: string, record: unknown, what: string) {
    const history = await units((more) => tool(r, 'writer', 'unit-history', { record, ...more }, [space], what));
    for (const row of history.rows) {
        const by = asJson(row.closed_by).document;
        if (typeof by === 'string') r.made.closings.push(`${String(row.document)} ${by}`);
    }
    return history;
}

/** Whether a record a search found opens by its id: its unit's history holds it, of the same document, in the same words. */
export async function opensAsFound(r: Rehearsal, space: string, found: Json | undefined): Promise<boolean> {
    if (found === undefined) return false;
    const { rows } = await historyOf(r, space, found.id, "the history of a record found");
    return rows.some((row) => sameJson([row.id, row.document, row.statement], [found.id, found.document, found.statement]));
}

/** Every record a unit's row names -- those its values, its occurrence and its lists are said by --, each its Space and its id. */
export function recordsOf(unit: unknown): ReadonlyArray<readonly [string, string]> {
    const isId = (value: unknown): value is readonly [string, string] => Array.isArray(value) && value.length === 2 && value.every((x) => typeof x === 'string');
    if (unit === null || typeof unit !== 'object') return [];
    return Object.entries(unit).flatMap(([name, held]) => (name === 'id' && isId(held) ? [held] : name === 'newest' && Array.isArray(held) ? held.filter(isId) : recordsOf(held)));
}

/** What an answer rests on, as the installation shows it: a passage's text, or a record's statement, and the document it is of. */
export type Ground = { readonly kind: 'passage' | 'record'; readonly documentId: unknown; readonly version: unknown; readonly text: string };

/** Reads a tool of the installation's for what an answer cites, in the Space asked: a call by its tool's name, its data. */
export type Reads = (command: 'read' | 'unit-history', call: Json) => Promise<Json>;

/**
 * Each passage and each record `reply`'s answer rests on, opened as a reader opens it: a passage by its number, whatever a row beside the
 * answer shows of it; a record by its history's row. A document cited by its id alone is the ground of nothing it says.
 */
export async function groundsOf(reply: unknown, reads: Reads): Promise<readonly Ground[]> {
    const grounds: Ground[] = [];
    for (const cited of listOf(asJson(asJson(reply).answer).restsOn)) {
        if (cited.ordinal !== undefined) {
            const page = await reads('read', { doc: cited.documentId, passage: cited.ordinal });
            const passage = listOf(page.passages).find((p) => p.passage === cited.ordinal);
            if (passage !== undefined) grounds.push({ kind: 'passage', documentId: page.document, version: page.version, text: String(passage.text) });
        } else if (cited.recordId !== undefined) {
            const history = await reads('unit-history', { record: [cited.spaceId, cited.recordId] });
            const row = listOf(history.rows).find((x) => texts(x.id)[1] === cited.recordId);
            if (row !== undefined) grounds.push({ kind: 'record', documentId: row.document, version: row.version, text: String(row.statement) });
        }
    }
    return grounds;
}

/** A project's audit lines as the operator's reader prints them, held at the step's end as any reply is. */
export async function auditsOf(r: Rehearsal, project: string): Promise<readonly Json[]> {
    const printed = await r.installed.audits(project, { ms: ANSWER_MS, signal: r.halt.hold() });
    const lines = printed.split('\n').filter((line) => line.trim() !== '').map((line) => asJson(JSON.parse(line)));
    r.reached.replies.push({ call: "the operator's reader of the audits", by: null, clear: false, marks: [], spaces: null, held: lines });
    return lines;
}

/** The lines the operator's reader gives since it was last read: what each reading in clear let out, and each name a model was shown; whether it gives still every line it gave before, as it was, null where it gave none; and when it was read, by the run's clock. */
export type Audited = { readonly served: readonly Json[]; readonly released: readonly Json[]; readonly kept: boolean | null; readonly at: number };

/** The audits read on, each line once; a release is kept, for the erasure of whom it named. */
export async function audited(r: Rehearsal): Promise<Audited> {
    const [lines, before] = [await auditsOf(r, r.project), [...r.made.audits]];
    const added = lines.filter((line) => !before.some((held) => held.id === line.id));
    r.made.audits.push(...added);
    const released = added.filter((line) => line.table === 'release_audits');
    for (const line of released) r.made.releases.push({ destination: String(line.destination), day: String(line.occurred_at).slice(0, 10), tags: texts(line.tags).map(String) } satisfies Released);
    return { served: added.filter((line) => line.table === 'audit_logs'), released, kept: before.length === 0 ? null : before.every((held) => lines.some((line) => sameJson(line, held))), at: r.installed.clock.now() };
}

/** What the audits say once a person is erased of the releases that named her: her tag no more, the mark of an erased name after every other. */
export function struckInAudits({ made }: Rehearsal, tag: string): void {
    for (const [i, line] of made.audits.entries()) {
        const tags = texts(line.tags);
        if (tags.includes(tag)) made.audits[i] = { ...line, tags: [...tags.filter((held) => held !== tag && held !== REDACTED), REDACTED] };
    }
}

/** The identity a person's tag names, as the identities' operations name it. */
export function identityOf(tag: string): string {
    const id = /^\[PERSON_([0-9a-f]{16})\]$/.exec(tag)?.[1];
    if (id === undefined) throw new Error(`${tag} is no person's tag`);
    return id;
}

/** Who a reading in clear was for: a key that replaces none by its id, or a person by her subject, on her session or through a host at the edge. */
export type Reader = { readonly kind: 'api_key' | 'subject'; readonly id: string; readonly path: RegExp };

export const readerKey = (r: Rehearsal, key: string): Reader => ({ kind: 'api_key', id: r.need(`key_${key}`), path: new RegExp(`^key:${r.need(`key_${key}`)}$`) });
export const readerSession = (subject: string): Reader => ({ kind: 'subject', id: subject, path: /^session:[0-9a-f-]{36}$/ });
export const readerHost = (subject: string): Reader => ({ kind: 'subject', id: subject, path: /^edge-mcp$/ });

/** A number a line of the audits gives: that one, or one no less. */
type Count = number | { readonly atLeast: number };
const isCount = (given: number, due: Count): boolean => (typeof due === 'number' ? given === due : given >= due.atLeast);

/** What a reading in clear leaves: its collection and what it asked, the rows it gave, the writes it opened, its results, and the tag of a name a model was shown for it. */
export type Due = { readonly reader: Reader; readonly collection: string; readonly want: string; readonly rows: Count; readonly writings: Count; readonly results: number; readonly released?: string };

/** The writes some rows read in clear opened, at the least: one for each document a value of which they show. */
export const openedFor = (rows: readonly Json[]): Count => ({ atLeast: Math.max(1, new Set(rows.filter((row) => pairsOf(row).some((pair) => pair.value !== null)).map((row) => row.documentId)).size) });

/** How long a line of the audits is kept, at the least. */
const KEPT_MS = 365 * 86_400_000;
const keptAYear = (line: Json | undefined): boolean => Date.parse(String(line?.expires_at)) - Date.parse(String(line?.occurred_at)) >= KEPT_MS;
/** How long before the audits are read a reading left its line, at the most: an answer's time, and what the two clocks differ by. */
const SINCE_MS = 10 * 60_000;

/** The audit lines a reading left in a project, held to the one due of it, or to none where it let nothing out; the lines before it all there still. */
export function auditHolds({ served, released, kept, at }: Audited, due: Due | null, project: string): Conditions {
    const shown = due?.released;
    const [line] = served;
    const [release] = released;
    const before: Conditions = kept === null ? {} : { 'every line before it there still': kept };
    const named: Conditions = shown === undefined ? { 'no name shown a model': released.length === 0 } : {
        'one release, of her name': released.length === 1 && texts(release?.tags).includes(shown), 'to a destination, for that request': typeof release?.destination === 'string' && release.destination !== ''
            && release.actor_id === due?.reader.id && release.released_to === line?.target_doc_path, 'of the project, kept a year': release?.project_ref === project && keptAYear(release),
    };
    if (due === null) return { 'no audit line': served.length === 0, ...before, ...named };
    const path = String(line?.target_doc_path);
    const [rows = -1, writings = -1, results = -1] = /^rows (\d+) writings (\d+) results (\d+)$/.exec(String(line?.after_state))?.slice(1).map(Number) ?? [];
    return {
        'one audit line, no other': served.length === 1, ...before, 'a reading in clear, of the project, kept a year': line?.action === 'served_in_clear' && line.project_id === project && keptAYear(line),
        'of its time': Math.abs(at - Date.parse(String(line?.occurred_at))) <= SINCE_MS, 'of its reader': line?.actor_kind === due.reader.kind && line.actor_id === due.reader.id,
        'of what it asked': line?.target_collection === due.collection && path.endsWith(`:${due.want}`) && due.reader.path.test(path.slice(0, -due.want.length - 1)),
        'as many rows as it gave': isCount(rows, due.rows), 'the writes it opened': isCount(writings, due.writings), 'its results': results === due.results,
        ...named,
    };
}

/** What some readings held, each alike, as one check says it: true where it was so of every one of them. */
export const ofEvery = ([first = {}, ...others]: readonly Conditions[]): Conditions => Object.fromEntries(Object.entries(first).map(([name, ok]) => [name, ok && others.every((one) => one[name] === true)]));

/** What was found in the audits, as a check says it. */
export const linesOf = ({ served, released }: Audited): readonly string[] =>
    [...served.map((l) => `${String(l.actor_kind)} ${String(l.target_collection)} ${String(l.target_doc_path)} ${String(l.after_state)}`), ...released.map((l) => `released to ${String(l.destination)}`)];

/** The audits read after a reading, held to what it leaves: a check of its own. */
export async function leaves(r: Rehearsal, checks: Check[], what: string, due: Due | null): Promise<void> {
    const read = await audited(r);
    checks.push(check(`${what} leaves ${due === null ? 'no audit line' : 'its audit line, one'}`, auditHolds(read, due, r.project), linesOf(read)));
}

/** A thread read in clear by `reader`, every page of it, each a reading of its own held to the line it leaves, one of no name opening no write; its pages, and its messages. */
export async function threadInClear(r: Rehearsal, checks: Check[], what: string, reader: Reader, read: (cursor: string | null) => Promise<Json>): Promise<{ readonly pages: readonly Json[]; readonly items: readonly Json[]; readonly whole: boolean }> {
    const pages: Array<{ readonly page: Json; readonly left: Audited }> = [];
    const { items, whole } = await r.pages(async (cursor) => {
        const page = await read(cursor);
        pages.push({ page, left: await audited(r) });
        return page;
    });
    const held = pages.map(({ page, left }) => auditHolds(left, { reader, collection: 'history', want: 'history', rows: listOf(page.data).length, writings: openedFor(listOf(page.data)), results: 0 }, r.project));
    checks.push(check(`${what} read in clear leaves its audit line, one a page`, { ...ofEvery(held), 'the writes it opened': held.some((one) => one['the writes it opened'] === true) }, pages.flatMap(({ left }) => linesOf(left))));
    return { pages: pages.map(({ page }) => page), items, whole };
}
