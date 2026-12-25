// The memory of the installation in memory: a write taken, a page of a whole version or a memory written again among them; its document
// brought through its three stages after the answer; its job; the feed of what changed; a page read back, with the passages of a name;
// and a document's deletion, which retires the answers shown it. What a document's third stage draws from it is records.ts's.

import { RETIRED_NOTES, type RetiredBecause } from '../../../services/core/src/repositories/derivedAnswers.ts';
import { asJson, listOf, type Json } from '../contracts.ts';
import { documentsRead, isHeld, isOwn, mayRead, presentedTo, replied, served, writingOf } from './clear.ts';
import { Refused, texts, type Answers, type Asked, type Caller } from './core.ts';
import { registered, stepAsked } from './identities.ts';
import { classOf } from './identities.ts';
import { masked, tagsOf, unmasked, valuesOf } from './masking.ts';
import { drawnFrom, statementOf, typeNamed } from './records.ts';
import { minted, writtenAt, type Document, type Passage, type Project, type Row, type State, type Writer } from './state.ts';

/** How long after a write's answer each of its stages is done; and the pause the feed asks of a reader who came to its head. */
const STAGES_MS = [1_500, 4_000, 7_000];
const PAUSE_MS = 2_000;

/** A text's passages: each run of lines between two blank ones, numbered on from those before it. */
const passagesOf = (text: string, page: number, before: number): Passage[] => text.split(/\n\s*\n/).map((run, i) => ({ ordinal: before + i + 1, page, text: run }));

/** How many pages a version of a document says it has: "1-2" is two. */
const pagesIn = (pages: string): number => pages.split(',').map((run) => run.split('-').map(Number)).reduce((sum, [from = 0, to = from]) => sum + to - from + 1, 0);

/** Whoever writes: an app's agent, or a person, herself or through an MCP host of hers. */
export function writerOf({ key, subject, host }: Caller, input: Json, source: Writer['source']): Writer {
    const speaker = key !== null || host !== null ? 'agent' : ((input.speaker ?? 'person') as Writer['speaker']);
    return { app: key?.appId ?? null, subject: key?.lineageId ?? subject, host: host === null ? null : 'a1b2c3', source: (input.source ?? source) as Writer['source'], speaker };
}

/** A write's text masked again where it copies a tag, each of them one its writer reads in clear somewhere. */
function copied(asked: Asked, text: string): string {
    const { project, caller } = asked;
    const read = documentsRead(project, caller, project.spaces.map((s) => s.spaceId)).filter((d) => isHeld(caller, d.writer, d.spaceId));
    const holds = (tag: string) => read.some((d) => d.passages.some((p) => p.text.includes(tag)));
    if (tagsOf(text).some((tag) => !holds(tag))) throw new Refused('tag_not_readable');
    return unmasked(project, text);
}

/** A document nothing is in yet, its id the write its texts are masked under. */
export const drafted = (state: State, of: Pick<Document, 'spaceId' | 'writer' | 'published' | 'memoryId'> & Partial<Pick<Document, 'replaces' | 'open'>>): Document => ({
    documentId: minted(state, 'doc_', 32), replaces: null, open: null, next: null, ...of, written: writtenAt(state), version: 1, stage: 0, change: 'version', changes: 0, ticket: 0, typeIds: [], passages: [], brief: null, records: [],
});

/** A document whole, its stages due. */
export function written(state: State, project: Project, document: Document): void {
    if (!project.documents.includes(document)) project.documents.push(document);
    for (const [i, after] of STAGES_MS.entries()) state.due.push({ at: state.now + after, work: `stage ${i + 1}`, project: project.projectId, id: document.documentId });
}

/** A document changed, its place in the feed after every other. */
export function changed(project: Project, document: Document, change: string): void {
    project.tickets += 1;
    Object.assign(document, { change, changes: document.changes + 1, ticket: project.tickets });
}

/** Each answer whose completion was shown a passage of one of some documents, whatever it cites, and every later one of its thread, retired: its words gone, `because`'s note in their place. */
export function retired(project: Project, documents: readonly Document[], because: RetiredBecause): void {
    for (const { messages } of project.conversations) {
        const first = messages.findIndex(({ shown = [] }) => documents.some((d) => shown.includes(d.documentId)));
        for (const [i, { turn, position, role, writtenAt: when, answer }] of messages.entries()) {
            if (first < 0 || i < first || answer === undefined) continue;
            messages[i] = { turn, position, role, writtenAt: when, text: RETIRED_NOTES[because] };
        }
    }
}

/** A document deleted: its words and its records gone, the answers shown it retired, its row of the feed saying so. */
export function deleted(state: State, project: Project, document: Document): void {
    retired(project, [document], 'deleted');
    Object.assign(document, { passages: [], records: [], brief: null });
    changed(project, document, 'deleted');
    stepAsked(state, project);
}

/** A stage of a document's done: its first, its words, in the place of the version's before; its second, its brief; its third, its records and their types. */
export function staged(stage: number) {
    return (state: State, project: Project, documentId: string): void => {
        const document = project.documents.find((d) => d.documentId === documentId);
        if (document === undefined || document.change === 'deleted') return;
        document.stage = stage;
        if (stage === 1) {
            Object.assign(document, document.next, { next: null, brief: null, typeIds: [] });
            registered(project, document);
            stepAsked(state, project);
        }
        if (stage === 2 && document.writer.source === 'document') document.brief = `Of ${tagsOf(document.passages.map((p) => p.text).join(' '))[0] ?? 'no one named'}.`;
        if (stage === 3) {
            if (document.records.length === 0) document.records = drawnFrom(state, project, document);
            document.typeIds = [...new Set(document.records.map((r) => r.typeId))];
        }
        changed(project, document, stage === 1 ? 'version' : 'stage');
    };
}

const CURSOR = 'gbfc1.';

export const MEMORY: Answers = {
    /** A write taken: a text, a page of a version among them, or typed records; a page sent alone while a version of its document waits for others is refused. */
    ingestMemory(asked) {
        const { state, project, caller, input } = asked;
        if (caller.key !== null && !caller.key.spaces.includes(String(input.spaceId))) throw new Refused('not_a_member');
        const type = input.type === undefined ? null : typeNamed(project, input.type as Json);
        const memoryId = String(input.memoryId ?? minted(state, '1', 31));
        if (!/^[0-9a-f]{32}$/.test(memoryId)) throw new Refused('invalid_request');
        if (/^[89a-f]/.test(memoryId)) throw new Refused('memory_id_reserved');
        const { sourceDoc, version, pages, pageNumber = 1 } = asJson(input.provenance);
        const waiting = project.documents.find((d) => d.open !== null && d.open.source === sourceDoc);
        if (waiting !== undefined && waiting.open?.version !== version) throw new Refused('version_open');
        const named = input.replaces as (NonNullable<Document['replaces']> & { readonly version?: number }) | undefined;
        const replaces = named !== undefined && documentsRead(project, caller, [input.spaceId]).some((d) => d.documentId === named.document && [undefined, d.version].includes(named.version)) ? named : null;
        if (named?.version !== undefined && replaces === null) throw new Refused('replaces_version_moved');
        const document = waiting ?? drafted(state, {
            spaceId: String(input.spaceId), writer: writerOf(caller, input, type === null && caller.host === null ? 'document' : 'said'), published: input.publishToSpace === true, memoryId, replaces,
            open: version === undefined ? null : { source: String(sourceDoc), version: String(version), left: pagesIn(String(pages)) },
        });
        const kept = (text: unknown): string => masked(project, copied(asked, String(text)), document.documentId);
        if (type !== null) {
            document.records = listOf(input.records).map((record) => Object.fromEntries(Object.entries(record).map(([name, value]) => [name, kept(value)])))
                .map((fields) => ({ recordId: minted(state, '', 32), typeId: String(type.typeId), fields, statement: statementOf(fields) }));
        }
        const text = type === null ? kept(input.content) : document.records.map((r, i) => `${String(type.name)} ${i + 1}\n${r.statement}`).join('\n\n');
        document.passages.push(...passagesOf(text, Number(pageNumber), document.passages.length));
        if (document.open !== null) document.open = document.open.left > 1 ? { ...document.open, left: document.open.left - 1 } : null;
        // A memory its writer writes again under its id is a version more of its document, read at the one before until its own first stage.
        const before = project.documents.find((d) => d !== document && d.memoryId === memoryId && d.spaceId === document.spaceId && d.change !== 'deleted' && isOwn(caller, d.writer, d.spaceId));
        const wrote = { documentId: (before ?? document).documentId, version: (before?.version ?? 0) + 1 };
        if (before !== undefined) before.next = { version: wrote.version, written: document.written, writer: document.writer, replaces, passages: document.passages, records: document.records };
        if (document.open === null) written(state, project, before ?? document);
        else project.documents.push(document);
        const jobId = minted(state, 'job_', 32);
        project.jobs[jobId] = wrote;
        return { status: 'Accepted', jobId, state: 'queued', repeated: false, ...wrote, ...(named === undefined ? {} : { replacement: replaces === null ? 'unbound' : 'bound' }) };
    },
    /** What a job says of its write, or of it what is asked: queued until its document's first stage is done. */
    getJob({ project, input }) {
        const wrote = project.jobs[String(input.jobId)];
        const document = project.documents.find((d) => d.documentId === wrote?.documentId);
        if (wrote === undefined || document === undefined) throw new Refused('job_not_found');
        const done = document.stage > 0 && document.version >= wrote.version;
        const job = {
            jobId: input.jobId, kind: 'ingest', state: done ? 'succeeded' : 'queued', ...wrote, attempts: done ? 1 : 0, ...(done ? { outcome: { written: Math.max(document.passages.length, 1) } } : {}),
        };
        const fields = input.fields === undefined ? null : ['jobId', 'state', ...String(input.fields).split(',')];
        return Object.fromEntries(Object.entries(job).filter(([name]) => fields === null || fields.includes(name)));
    },
    deleteDocument({ state, project, input }) {
        const document = project.documents.find((d) => d.documentId === input.documentId && d.spaceId === input.spaceId && d.change !== 'deleted');
        if (document === undefined) throw new Refused('document_not_found');
        deleted(state, project, document);
        return null;
    },
    /** The documents changed past a cursor of the same reader's, in the order they changed; from the start on another's, which says so; none before the pause of the head it came to is over. */
    readChanges({ state, project, caller, input }) {
        const reader = JSON.stringify([caller.key?.appId ?? caller.subject, input.spaces, input.source ?? null]);
        const pause = (project.waits[`${reader} ${String(input.cursor)}`] ?? 0) - state.now;
        if (pause > 0) return { items: [], cursor: input.cursor, nextPollMs: pause, truncated: false, narrowed: false, reread: false, fromStart: false };
        const held = input.cursor === undefined ? null : JSON.parse(Buffer.from(String(input.cursor).slice(CURSOR.length), 'base64url').toString()) as Row;
        const truncated = held !== null && held.reader !== reader;
        const from = held === null || truncated ? 0 : Number(held.ticket);
        const read = new Set(documentsRead(project, caller, texts(input.spaces)).map((d) => d.documentId));
        const items = project.documents.filter((d) => d.ticket > from && texts(input.spaces).includes(d.spaceId) && mayRead(caller, d) && (input.source ?? d.writer.source) === d.writer.source)
            .sort((a, b) => a.ticket - b.ticket);
        const cursor = `${CURSOR}${Buffer.from(JSON.stringify({ reader, ticket: project.tickets, generation: project.generation })).toString('base64url')}`;
        project.waits[`${reader} ${cursor}`] = state.now + PAUSE_MS;
        return {
            items: items.map((d) => ({
                documentId: d.documentId, spaceId: d.spaceId, version: d.version, stage: d.stage, change: d.change, changes: d.changes, writer: d.writer.app ?? (d.writer.host === null ? 'person' : `host_${d.writer.host}`), source: d.writer.source,
                written: writingOf(project, caller, d).written_at, typeIds: d.typeIds, replaces: d.replaces !== null && read.has(d.replaces.document) ? d.replaces.document : null,
            })),
            cursor, nextPollMs: PAUSE_MS, truncated, narrowed: false, reread: held !== null && !truncated && held.generation !== project.generation, fromStart: from === 0,
        };
    },
    /** A page whole, by its number or by that of a passage it holds. */
    toolRead(asked) {
        const { project, caller, input } = asked;
        const document = documentsRead(project, caller, texts(input.spaces)).find((d) => d.documentId === input.doc);
        if (document === undefined) return replied(asked, { error: '"doc" names no document this reader may read: give a document\'s id as a search\'s row or a tool\'s reply names it' }, true);
        const page = input.passage === undefined ? input.page : document.passages.find((p) => p.ordinal === input.passage)?.page;
        const passages = document.passages.filter((p) => p.page === page).map((p) => ({ passage: p.ordinal, text: p.text }));
        const starts = passages[0]?.passage === 1;
        const data = {
            document: document.documentId, page, last_page: document.passages.at(-1)?.page, complete: true,
            ...(starts ? { brief: document.brief === null ? null : { summary: document.brief }, period: null } : {}), passages, ...writingOf(project, caller, document), order: 1,
        };
        const { presentation, families } = presentedTo(asked);
        const text = [...(starts ? [document.brief ?? ''] : []), ...passages.map((p) => p.text)].join('\n');
        if (families === null || tagsOf(text).length === 0) return { data, presentation };
        const held = isHeld(caller, document.writer, document.spaceId);
        served(asked, 'tools', 'read', passages.length + (starts ? 1 : 0), held ? passages.length + (starts && document.brief !== null ? 1 : 0) : 0);
        return { data: { ...data, values: valuesOf(project, families, held, text) }, presentation };
    },
    /** A name's tag, however it is asked, and where the memory holds it or one of its class, by document, or nowhere; or the passages that hold one, ten a page. */
    toolEntity(asked) {
        const { state, project, caller, input } = asked;
        const tag = /^\[/.test(String(input.tag)) ? String(input.tag) : masked(project, String(input.tag), `asked ${state.count}`);
        const read = documentsRead(project, caller, texts(input.spaces));
        const [identity] = Object.entries(project.identities).find(([, held]) => held === tag) ?? [];
        const its = identity === undefined ? [tag] : classOf(project, identity).map((id) => String(project.identities[id]));
        const names = (text: string): boolean => its.some((one) => text.includes(one));
        if (input.list === undefined) {
            const places = read.map((d) => ({ document: d.documentId, passages: d.passages.filter((p) => names(p.text)).length, records: d.records.filter((x) => names(x.statement)).length }))
                .filter((place) => place.passages + place.records > 0).sort((a, b) => (a.document < b.document ? -1 : 1));
            const found = places.length > 0;
            return replied(asked, {
                tag, found, places, places_total: places.length, roles: [], roles_total: 0, ...(found ? {} : { empty: 'the memory holds this tag in no passage and no record: it may stand under another form' }),
                note: 'written_as_one_with: the other identities of its class, each by its tag',
            });
        }
        const all = read.flatMap((d) => d.passages.filter((p) => names(p.text)).map((p) => ({ document: d.documentId, passage: p.ordinal, page: p.page, text: p.text, ...writingOf(project, caller, d) })));
        const after = texts(input.cursor);
        const from = after.length === 0 ? 0 : all.findIndex((p) => p.document === after[0] && p.passage === Number(after[1])) + 1;
        const passages = all.slice(from, from + 10);
        const left = from + passages.length < all.length;
        return replied(asked, { tag, list: 'passages', total: all.length, returned: passages.length, complete: !left, ...(left ? { next_cursor: [passages.at(-1)?.document, passages.at(-1)?.passage] } : {}), passages });
    },
};
