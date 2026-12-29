// What a row says of who wrote it and when, the one copy every reply's rows take it from: its version's receipt, as its day, its place
// among that day's rows of the read and, on the reader's own rows alone, its instant; who spoke and what the write is, as its version's
// pages declared them; the reader's mark of its own; an agent's app, a host's digest, the version; and beside it the day its document
// states, or its receipt's as a bound. A version a reader sees holds each (documents_version_at_chk, documents_provenance_chk); a record
// whose document the reader does not read names none. Two forms: the client's, members of the row; the model's, labels, which name no app, client, instant or subject.

import { ownedBy, readerNamespace, type MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import type { SaidIn } from '../repositories/storeReads.ts';
import type { DOCUMENT_SOURCES, DOCUMENT_SPEAKERS } from '../schema/core-hierarchy.ts';

type DocumentSource = typeof DOCUMENT_SOURCES[number];
type DocumentSpeaker = typeof DOCUMENT_SPEAKERS[number];

/** A row's writing as its statement reads it beside the row, with the kernel's mark (storeReads.ts, readableRows). */
export type WrittenFacts = {
    /** Its version's receipt, the server's instant to the microsecond (instants.ts, instantOf); null on a record whose document the reader does not read. */
    readonly versionAt: string | null;
    readonly dayOrder: number | null;
    readonly speaker: string | null;
    readonly source: string | null;
    readonly host: string | null;
    readonly ownerKind: string;
    readonly ownerId: string;
    /** Its document's version; null for a record whose document the reader does not read. */
    readonly version: number | null;
    readonly mine: boolean;
};

/** A row's writing as a client reads it: the members of the search's row (SearchRow) and of the tools' rows. */
export type Written = {
    /** The instant of its version's receipt on the reader's own row, its day in UTC on another's; null on a record whose document the reader does not read. */
    readonly writtenAt: string | null;
    /** Its version's place among the versions of its day the read holds, from 1; null on a record whose document the reader does not read. */
    readonly order: number | null;
    readonly source: DocumentSource | null;
    readonly speaker: DocumentSpeaker | null;
    readonly mine: boolean;
    /** The app an agent's row was written by, its namespace's; null for a person's row, and on an end user's record whose document the reader does not read. */
    readonly app: string | null;
    /** The host that wrote it for its person: six hex digits of the digest of its OAuth client's id; null where none did. */
    readonly host: string | null;
    readonly version: number | null;
};

/** The app of a namespace an agent writes in: an app's own, or the app of its end user's namespace where its agent spoke; none of a subject's. */
function appOf(facts: Pick<WrittenFacts, 'ownerKind' | 'ownerId'>, speaker: Written['speaker']): string | null {
    if (facts.ownerKind === 'app') return facts.ownerId;
    return facts.ownerKind === 'app_end_user' && speaker === 'agent' ? facts.ownerId.slice(0, facts.ownerId.indexOf('/')) : null;
}

/** The host that wrote a row for its person, by six hex digits of its digest; none where its version's pages came through no host, a proven absence. */
const hostOf = (facts: Pick<WrittenFacts, 'host'>): string | null => (facts.host === null ? null : facts.host.slice(0, 6));

/** Who spoke a row's words: an app's namespace proves its agent spoke; any other, what its version's pages declared. */
const speakerOf = (facts: Pick<WrittenFacts, 'ownerKind' | 'speaker'>): Written['speaker'] => (facts.ownerKind === 'app' ? 'agent' : facts.speaker as Written['speaker']);

/** A row's writing in the client's form, its columns held to the schema's lists by their CHECKs. */
export function writtenOf(facts: WrittenFacts): Written {
    const speaker = speakerOf(facts);
    const at = facts.versionAt;
    return {
        writtenAt: at === null ? null : facts.mine ? at : at.slice(0, 10),
        order: at === null ? null : facts.dayOrder,
        source: facts.source as Written['source'],
        speaker,
        mine: facts.mine,
        app: appOf(facts, speaker),
        host: hostOf(facts),
        version: facts.version,
    };
}

/**
 * Who wrote a row, as the model reads it: yours, your agent, person, person's agent (via a host), agent and the last six hex digits of its
 * app's id; on a record whose document the reader does not read, which says no speaker, yours or your agent on the reader's own row, else writer unknown. An app's
 * own namespace is a key's, which writes as the agent it is: its own rows are its words, never its agent's.
 */
function writerLabel(written: Written, ownerKind: string): string {
    if (written.speaker === null) return written.mine ? 'yours or your agent' : 'writer unknown';
    if (written.mine) return written.speaker === 'agent' && ownerKind !== 'app' ? 'your agent' : 'yours';
    if (written.app !== null) return `agent ${written.app.slice(-6)}`;
    if (written.speaker === 'person') return 'person';
    return written.host === null ? "person's agent" : `person's agent via ${written.host}`;
}

/**
 * The class a write shows of its writer, as a row's writing reads it (writtenOf): an agent's app by its id, `person`, `person_agent`, or
 * `host_` and the six hex digits of the host that wrote for its person; never a subject's id. What a type's creator keeps of its write.
 */
export function creatorClassOf(facts: Pick<WrittenFacts, 'ownerKind' | 'ownerId' | 'speaker' | 'host'>): string {
    const written = writtenOf({ ...facts, versionAt: null, dayOrder: null, source: null, version: null, mine: false });
    if (written.app !== null) return written.app;
    if (written.speaker === 'person') return 'person';
    return written.host === null ? 'person_agent' : `host_${written.host}`;
}

/** Who wrote a fragment a model is shown, as the statement that read the fragment read its row: the namespace and the declared speaker. */
export type Writer = Pick<WrittenFacts, 'ownerKind' | 'ownerId' | 'speaker'>;
/**
 * A fragment a reply shows its model -- a passage, a record, a table's line or its first, a role, a form, a candidate, a day --, told once the reply is
 * written by where its words are written, which says who wrote them (storeReads.ts, SaidIn): what an answer that gives them falls with, and whether they are
 * an agent's text (agentWrote), so that no reply tells the one and leaves out the other. By a writer alone where no document says the words, as a type's, or
 * where another place than the one told says them too, as a role's.
 */
export type Fragment = SaidIn | Writer;
/** Where a row's words are written, as a reply that shows them tells it: its document at the version read, the write `write`, its writer. */
export const saidInOf = (row: Writer & { readonly documentId: string; readonly version: number }, write: string | null): SaidIn => [row.documentId, row.version, write, row.ownerKind, row.ownerId, row.speaker];
/** Who wrote a fragment told. */
export const writerIn = (fragment: Fragment): Writer => ('ownerKind' in fragment ? fragment : { ownerKind: fragment[3], ownerId: fragment[4], speaker: fragment[5] });
/** Where the words of fragments told are written, those told by a writer alone aside. */
export const placesIn = (fragments: readonly Fragment[]): SaidIn[] => fragments.flatMap((fragment) => ('ownerKind' in fragment ? [] : [fragment]));

/**
 * Whether a fragment `writer` wrote is an agent's text to `reader`: an agent spoke it, and it is not a key's own namespace's, whose words
 * are the key's own. A subject's own agent's words are an agent's text to her.
 */
export function agentWrote(writer: Writer, reader: MemoryReader): boolean {
    return speakerOf(writer) === 'agent' && !(reader.kind === 'delegated_namespace' && ownedBy(writer, readerNamespace(reader)));
}

/**
 * The writer of a type's version, as its row keeps the write that created it (creatorClassOf): the namespace, its id perhaps cleared, and
 * the speaker its class shows; none for a version no write created.
 */
export function creatorOf(version: { readonly createdByKind: string | null; readonly createdBy: string | null; readonly createdByClass: string | null }): Writer | null {
    if (version.createdByKind === null) return null;
    return { ownerKind: version.createdByKind, ownerId: version.createdBy ?? '', speaker: version.createdByClass === 'person' ? 'person' : 'agent' };
}

/** A type's creator as a model reads it, in a row's writer's words (writerLabel): an agent by the last six hex digits of its app's id. */
export function creatorForModel(creatorClass: string): string {
    if (creatorClass === 'person') return 'person';
    if (creatorClass === 'person_agent') return "person's agent";
    if (creatorClass.startsWith('host_')) return `person's agent via ${creatorClass.slice('host_'.length)}`;
    return `agent ${creatorClass.slice(-6)}`;
}

/** A row's writing as the model reads it, one text: its day and its place in the day, then who wrote it. */
export function writtenForModel(facts: WrittenFacts): string {
    const written = writtenOf(facts);
    const day = written.writtenAt === null ? 'day unknown' : `${written.writtenAt.slice(0, 10)} #${written.order}`;
    return `${day} by ${writerLabel(written, facts.ownerKind)}`;
}

/** Who wrote a row, as the model reads it (writerLabel): what a row displaced names of the writer that displaced it. */
export const writerForModel = (facts: WrittenFacts): string => writerLabel(writtenOf(facts), facts.ownerKind);

/**
 * The day a row's statements were made, beside its writing, as its document's row computes it (core.documents, stated_day and day_stated):
 * the day it says it was issued, a one-day period's, a memory said's in its speaker's zone, all stated; else its receipt's, which only
 * bounds it; none on a record whose document the reader does not read.
 */
export type DayFacts = { readonly day: string | null; readonly dayStated: boolean | null };
export type Day = { readonly day: string | null; readonly dayIs: 'stated' | 'bound' | null };
export const dayOf = (facts: DayFacts): Day => ({ day: facts.day, dayIs: facts.dayStated === null ? null : facts.dayStated ? 'stated' : 'bound' });

/** The day as the model reads it: a stated day bare, a bound "received" and its day, as a first context lists a document's; "day unknown" for none. */
export const dayForModel = (facts: DayFacts): string => (facts.day === null ? 'day unknown' : facts.dayStated === true ? facts.day : `received ${facts.day}`);

/** The day before one, each YYYY-MM-DD: the last a value held on, of the first it did not. */
export const dayBefore = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
